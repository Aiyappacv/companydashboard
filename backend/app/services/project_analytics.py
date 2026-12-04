from __future__ import annotations

from collections import defaultdict
from datetime import date
from typing import Any

from sqlalchemy import String, and_, case, func, or_, select
from sqlalchemy.orm import Session

from app.models import Project

# Lifecycle stage KPI categories. Mutually exclusive, derived from
# project_current_stage_raw (normalized). Unknown/unmapped stages are preserved
# as their normalized raw value and counted separately; they do not inflate the
# named stage KPIs.
STAGE_CATEGORIES = ("RFI/RFP", "Pilot", "Production", "Not Started")
STAGE_ALIASES = {
    "rfi/rfp": "RFI/RFP",
    "rfi": "RFI/RFP",
    "rfp": "RFI/RFP",
    "pilot": "Pilot",
    "production": "Production",
    "not started": "Not Started",
    "not_started": "Not Started",
}

# Status/health categories for pivot columns and KPI cards. Lifecycle stage and
# project health are different dimensions: a project can be in Production and
# also Delayed/At Risk.
STATUS_CATEGORIES = ("Active", "Completed", "On Hold", "Delayed", "At Risk", "Not Started")
STATUS_ALIASES = {
    "active": "Active",
    "wip": "Active",
    "in progress": "Active",
    "in_progress": "Active",
    "on track": "Active",
    "completed": "Completed",
    "complete": "Completed",
    "final delivered": "Completed",
    "delivered": "Completed",
    "closed": "Completed",
    "on hold": "On Hold",
    "on_hold": "On Hold",
    "hold": "On Hold",
    "delayed": "Delayed",
    "delayed red": "Delayed",
    "delayed amber": "At Risk",
    "at risk": "At Risk",
    "at_risk": "At Risk",
    "amber": "At Risk",
    "not started": "Not Started",
    "not_started": "Not Started",
    "not applicable": "Not Started",
}

EXCLUDED_REVIEW_REASONS = ("%action_item_or_note%",)


def _norm(value: str | None) -> str:
    return " ".join((value or "").strip().lower().split())


def canonical_stage(raw: str | None) -> str:
    key = _norm(raw)
    if not key:
        return "Not Started"
    mapped = STAGE_ALIASES.get(key)
    if mapped:
        return mapped
    # Heuristic for common workbook variants.
    if "rfi" in key or "rfp" in key:
        return "RFI/RFP"
    if "pilot" in key:
        return "Pilot"
    if "production" in key or "prod" == key:
        return "Production"
    if "not start" in key:
        return "Not Started"
    # Preserve unknown stage as a readable label rather than fabricating a bucket.
    return (raw or "Unknown").strip()


def canonical_status(project: Project, today: date | None = None) -> str:
    today = today or date.today()
    raw = _norm(project.project_status_raw)
    lifecycle = _norm(project.lifecycle_status.value if project.lifecycle_status else None)

    if raw in STATUS_ALIASES:
        mapped = STATUS_ALIASES[raw]
    elif "delayed" in raw or "overdue" in raw or "red" in raw:
        mapped = "Delayed"
    elif "amber" in raw or "risk" in raw:
        mapped = "At Risk"
    elif "hold" in raw:
        mapped = "On Hold"
    elif "complete" in raw or "deliver" in raw or "closed" in raw:
        mapped = "Completed"
    elif "wip" in raw or "active" in raw or "track" in raw:
        mapped = "Active"
    elif lifecycle in {"completed", "complete"}:
        mapped = "Completed"
    elif lifecycle in {"on_hold", "hold"}:
        mapped = "On Hold"
    elif lifecycle in {"cancelled", "canceled"}:
        mapped = "On Hold"
    elif raw in {"", "not applicable", "na", "n/a"}:
        mapped = "Not Started"
    else:
        mapped = (project.project_status_raw or "Unknown").strip() or "Unknown"

    # Overdue active work is delayed/at-risk health. Completion takes precedence.
    if mapped != "Completed":
        due = (
            project.project_actual_closure_date
            or project.production_eta_date
            or project.pilot_eta_date
            or project.eta_date
            or project.end_date
        )
        if due and due < today and mapped not in {"Completed", "On Hold"}:
            mapped = "Delayed"
    return mapped


def is_delayed_or_at_risk(project: Project, today: date | None = None) -> bool:
    status = canonical_status(project, today=today)
    return status in {"Delayed", "At Risk"}


def base_project_query(db: Session):
    """Canonical project scope.

    Active Projects is the only worksheet that creates canonical project
    records. Supporting worksheets enrich/link existing canonical projects and
    must not inflate portfolio totals.
    """
    filters = [
        Project.deleted_at.is_(None),
        Project.source_worksheet == "Active Projects",
        or_(
            Project.review_reason.is_(None),
            ~Project.review_reason.ilike("%action_item_or_note%"),
        ),
    ]
    return db.query(Project).filter(*filters)


def _apply_filters(query, filters: dict[str, Any]):
    if stage := filters.get("stage"):
        # stage filter applied after canonicalization in Python for correctness
        pass
    if status := filters.get("status"):
        pass
    if client := filters.get("client"):
        query = query.filter(func.coalesce(Project.client_name_raw, "") == client)
    if vendor := filters.get("vendor"):
        query = query.filter(func.coalesce(Project.inhouse_vendor_raw, "") == vendor)
    if manager := filters.get("manager"):
        query = query.filter(func.coalesce(Project.hd_manager_raw, "") == manager)
    if work_type := filters.get("workType"):
        query = query.filter(func.coalesce(Project.work_type_raw, "") == work_type)
    if search := (filters.get("search") or "").strip().lower():
        like = f"%{search}%"
        query = query.filter(
            or_(
                func.lower(func.coalesce(Project.name, "")).like(like),
                func.lower(func.coalesce(Project.client_name_raw, "")).like(like),
                func.lower(func.coalesce(Project.project_code, "")).like(like),
                func.lower(func.coalesce(Project.hd_manager_raw, "")).like(like),
            )
        )
    return query


def _filtered_projects(db: Session, filters: dict[str, Any]) -> list[Project]:
    query = _apply_filters(base_project_query(db), filters)
    projects = query.order_by(Project.source_row_number.asc().nullslast(), Project.created_at.asc()).all()

    stage_filter = filters.get("stage")
    status_filter = filters.get("status")
    health_filter = filters.get("health")
    if stage_filter:
        projects = [
            p for p in projects
            if canonical_stage(p.project_current_stage_raw) == stage_filter
            or (p.project_current_stage_raw or "").strip() == stage_filter
        ]
    if status_filter:
        projects = [
            p for p in projects
            if canonical_status(p) == status_filter
            or (p.project_status_raw or "").strip() == status_filter
        ]
    if health_filter == "delayed_at_risk":
        projects = [p for p in projects if is_delayed_or_at_risk(p)]
    return projects


def overview(db: Session, filters: dict[str, Any]) -> dict[str, Any]:
    projects = _filtered_projects(db, filters)
    today = date.today()

    stage_counts: dict[str, int] = defaultdict(int)
    status_counts: dict[str, int] = defaultdict(int)
    delayed_at_risk = 0
    for project in projects:
        stage = canonical_stage(project.project_current_stage_raw)
        status = canonical_status(project, today=today)
        stage_counts[stage] += 1
        status_counts[status] += 1
        if is_delayed_or_at_risk(project, today=today):
            delayed_at_risk += 1

    # Mutually exclusive lifecycle-stage KPI counts.
    stage_kpis = {name: stage_counts.get(name, 0) for name in STAGE_CATEGORIES}
    unknown_stage_count = sum(
        count for name, count in stage_counts.items() if name not in STAGE_CATEGORIES
    )

    total = len(projects)
    completed = status_counts.get("Completed", 0)
    on_hold = status_counts.get("On Hold", 0)
    not_started = stage_kpis["Not Started"]

    kpis = [
        {"key": "total", "label": "Total Projects", "value": total, "filter": {}},
        {"key": "rfi_rfp", "label": "RFI/RFP", "value": stage_kpis["RFI/RFP"], "filter": {"stage": "RFI/RFP"}},
        {"key": "pilot", "label": "Pilot", "value": stage_kpis["Pilot"], "filter": {"stage": "Pilot"}},
        {"key": "production", "label": "Production", "value": stage_kpis["Production"], "filter": {"stage": "Production"}},
        {"key": "completed", "label": "Completed", "value": completed, "filter": {"status": "Completed"}},
        {"key": "on_hold", "label": "On Hold", "value": on_hold, "filter": {"status": "On Hold"}},
        {"key": "delayed_at_risk", "label": "Delayed / At Risk", "value": delayed_at_risk, "filter": {"health": "delayed_at_risk"}},
        {"key": "not_started", "label": "Not Started", "value": not_started, "filter": {"stage": "Not Started"}},
    ]

    return {
        "totalProjects": total,
        "kpis": kpis,
        "stageCounts": stage_counts,
        "statusCounts": status_counts,
        "unknownStageCount": unknown_stage_count,
        "definitions": {
            "stageCategories": list(STAGE_CATEGORIES),
            "statusCategories": list(STATUS_CATEGORIES),
            "mutuallyExclusiveStages": list(STAGE_CATEGORIES),
            "notes": [
                "Stage KPIs are mutually exclusive and derived from Project Current Stage.",
                "Completed, On Hold, and Delayed / At Risk are status/health KPIs derived from Project Status, lifecycle, and due dates.",
                "A project may appear in a lifecycle stage KPI and also in Delayed / At Risk.",
                "Unknown/unmapped stage values are preserved and reported, not silently reassigned.",
            ],
        },
    }


def pivot(db: Session, filters: dict[str, Any], row_field: str = "stage", column_field: str = "status") -> dict[str, Any]:
    projects = _filtered_projects(db, filters)
    row_getter = {
        "stage": lambda p: canonical_stage(p.project_current_stage_raw),
        "client": lambda p: (p.client_name_raw or "Unassigned").strip() or "Unassigned",
        "vendor": lambda p: (p.inhouse_vendor_raw or "Unassigned").strip() or "Unassigned",
        "manager": lambda p: (p.hd_manager_raw or "Unassigned").strip() or "Unassigned",
        "workType": lambda p: (p.work_type_raw or "Unassigned").strip() or "Unassigned",
    }.get(row_field, lambda p: canonical_stage(p.project_current_stage_raw))
    col_getter = {
        "status": lambda p: canonical_status(p),
        "stage": lambda p: canonical_stage(p.project_current_stage_raw),
        "client": lambda p: (p.client_name_raw or "Unassigned").strip() or "Unassigned",
        "vendor": lambda p: (p.inhouse_vendor_raw or "Unassigned").strip() or "Unassigned",
        "manager": lambda p: (p.hd_manager_raw or "Unassigned").strip() or "Unassigned",
        "workType": lambda p: (p.work_type_raw or "Unassigned").strip() or "Unassigned",
    }.get(column_field, lambda p: canonical_status(p))

    matrix: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    row_totals: dict[str, int] = defaultdict(int)
    col_totals: dict[str, int] = defaultdict(int)
    grand_total = 0

    for project in projects:
        row = row_getter(project)
        col = col_getter(project)
        matrix[row][col] += 1
        row_totals[row] += 1
        col_totals[col] += 1
        grand_total += 1

    # Stable ordering: known categories first, then others alpha.
    def order(values: list[str], known: tuple[str, ...]) -> list[str]:
        known_set = set(known)
        head = [v for v in known if v in values]
        tail = sorted([v for v in values if v not in known_set])
        return head + tail

    rows = order(list(matrix.keys()), STAGE_CATEGORIES if row_field == "stage" else ())
    cols = order(list(col_totals.keys()), STATUS_CATEGORIES if column_field == "status" else ())

    return {
        "rowField": row_field,
        "columnField": column_field,
        "rows": rows,
        "columns": cols,
        "cells": {row: {col: matrix[row].get(col, 0) for col in cols} for row in rows},
        "rowTotals": {row: row_totals.get(row, 0) for row in rows},
        "columnTotals": {col: col_totals.get(col, 0) for col in cols},
        "grandTotal": grand_total,
    }


def drilldown(db: Session, filters: dict[str, Any]) -> dict[str, Any]:
    projects = _filtered_projects(db, filters)
    health = filters.get("health")
    if health == "delayed_at_risk":
        projects = [p for p in projects if is_delayed_or_at_risk(p)]
    return {
        "total": len(projects),
        "projectIds": [p.legacy_id for p in projects],
    }


def stage_distribution(db: Session, filters: dict[str, Any]) -> dict[str, Any]:
    """Stage distribution for the canonical project portfolio.

    Counts unique canonical projects grouped by canonicalized Project Current
    Stage. Uses the same filter scope as overview/pivot/drilldown.
    """
    projects = _filtered_projects(db, filters)
    total = len(projects)
    counts: dict[str, int] = defaultdict(int)
    for project in projects:
        counts[canonical_stage(project.project_current_stage_raw)] += 1

    # Stable ordering: known stage categories first, then others by count desc.
    known_order = list(STAGE_CATEGORIES)
    def sort_key(item: tuple[str, int]) -> tuple[int, int, str]:
        name, count = item
        if name in known_order:
            return (0, known_order.index(name), name)
        return (1, -count, name.lower())

    stages = []
    for name, count in sorted(counts.items(), key=sort_key):
        pct = (count / total * 100.0) if total else 0.0
        stages.append({
            "stage": name,
            "count": count,
            "percent": round(pct, 1),
            "percentExact": pct,
        })

    top = max(stages, key=lambda s: s["count"]) if stages else None
    return {
        "totalProjects": total,
        "stages": stages,
        "topStage": top["stage"] if top else None,
        "topStageCount": top["count"] if top else 0,
        "unknownStageCount": sum(s["count"] for s in stages if s["stage"] not in STAGE_CATEGORIES),
        "filterContext": {k: v for k, v in filters.items() if v},
    }
