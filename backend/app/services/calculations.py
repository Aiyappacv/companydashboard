from __future__ import annotations

import math
from typing import Any

from app.services.date_utils import (
    DATA_AS_OF_ISO,
    add_days,
    clamp,
    diff_days,
    format_date,
    format_month,
    parse_date,
    period_ends,
    week_number,
    working_days_between,
)
from app.services.employment import lifecycle_for_dates
from app.services.formatting import format_aht, format_hours, format_number

DEFAULT_CAPACITY_ASSUMPTIONS = {
    "hoursPerDay": 8,
    "targetUtilization": 0.85,
    "contractFteFactor": 0.85,
    "addThreshold": 1.2,
    "reduceThreshold": 1.2,
    "ahtTolerance": 0.08,
}

RAG_LABEL = {"on_track": "On track", "at_risk": "At risk", "delayed": "Delayed"}
SEVERITY_RANK = {"critical": 0, "high": 1, "medium": 2, "low": 3}


def totals(projects: list[dict]) -> dict:
    acc = {
        "planned": 0,
        "actual": 0,
        "plannedHours": 0.0,
        "actualHours": 0.0,
        "plannedAHT": 0.0,
        "actualAHT": 0.0,
    }
    for p in projects:
        acc["planned"] += p["plannedProduction"]
        acc["actual"] += p["actualProduction"]
        acc["plannedHours"] += (p["plannedProduction"] * p["projectAHT"]) / 3600
        acc["actualHours"] += (p["actualProduction"] * p["actualAHT"]) / 3600
        acc["plannedAHT"] += p["plannedProduction"] * p["projectAHT"]
        acc["actualAHT"] += p["actualProduction"] * p["actualAHT"]
    return acc


def weighted_aht(projects: list[dict]) -> dict:
    s = totals(projects)
    return {
        "expected": (s["plannedAHT"] / s["planned"]) if s["planned"] else 0,
        "actual": (s["actualAHT"] / s["actual"]) if s["actual"] else 0,
    }


def schedule_fraction(project: dict, at_iso: str) -> float:
    start = project.get("startDate") or ""
    end = project.get("endDate") or ""
    if not start or not end:
        return 0.0
    if at_iso <= start:
        return 0.0
    total = working_days_between(start, end)
    if total <= 0:
        return 1.0
    elapsed = working_days_between(start, at_iso)
    return clamp(elapsed / total, 0, 1)


def cumulative_production(project: dict, at_iso: str) -> int:
    start = project.get("startDate") or ""
    actual = int(project.get("actualProduction") or 0)
    planned = int(project.get("plannedProduction") or 0)
    if at_iso >= DATA_AS_OF_ISO:
        return actual
    if not start or at_iso <= start:
        return 0
    now_fraction = schedule_fraction(project, DATA_AS_OF_ISO)
    then_fraction = schedule_fraction(project, at_iso)
    if now_fraction <= 0:
        return 0
    variance = (actual / planned) - now_fraction if planned else 0
    exponent = 1 + max(0, -variance) * 2.2 - max(0, variance) * 0.6
    share = math.pow(clamp(then_fraction / now_fraction, 0, 1), exponent)
    return int(round(actual * share))


def projected_completion(project: dict, as_of: str) -> dict:
    start = project.get("startDate") or ""
    eta = project.get("eta") or ""
    elapsed = max(1, working_days_between(start, as_of)) if start else 1
    rate = (project.get("actualProduction") or 0) / elapsed
    remaining = max(0, (project.get("plannedProduction") or 0) - (project.get("actualProduction") or 0))
    if rate <= 0:
        delay = 0
        if eta:
            try:
                delay = diff_days(eta, as_of)
            except Exception:
                delay = 0
        return {"iso": eta or as_of, "delayDays": delay}
    work_days_needed = remaining / rate
    calendar_days = math.ceil(work_days_needed * (7 / 5))
    projected = add_days(as_of, calendar_days)
    delay = 0
    if eta:
        try:
            delay = max(0, diff_days(eta, projected))
        except Exception:
            delay = 0
    return {"iso": projected, "delayDays": delay}


def rag_for(schedule_variance: float, delay_days: int, productivity_variance: float) -> str:
    if schedule_variance <= -0.1 or delay_days >= 10:
        return "delayed"
    if (
        schedule_variance <= -0.03
        or delay_days >= 4
        or (productivity_variance > 0.08 and schedule_variance <= -0.01)
    ):
        return "at_risk"
    return "on_track"


def compute_project_metrics(
    project: dict,
    employees: list[dict],
    as_of: str,
    assumptions: dict | None = None,
) -> dict:
    assumptions = assumptions or DEFAULT_CAPACITY_ASSUMPTIONS
    team = [
        e
        for e in employees
        if e.get("currentProjectId") == project["id"] and not e.get("managerRole")
    ]
    fte_headcount = len([e for e in team if e["employmentType"] == "FTE"])
    contract_headcount = len([e for e in team if e["employmentType"] == "Contract"])
    allocated_fte = fte_headcount + contract_headcount * assumptions["contractFteFactor"]

    planned_progress = schedule_fraction(project, as_of)
    actual_progress_raw = (
        project["actualProduction"] / project["plannedProduction"]
        if project["plannedProduction"]
        else 0
    )
    actual_progress = clamp(actual_progress_raw, 0, 1.2)
    schedule_variance = actual_progress - planned_progress
    productivity_variance = (
        (project["actualAHT"] - project["projectAHT"]) / project["projectAHT"]
        if project["projectAHT"]
        else 0
    )
    completion = projected_completion(project, as_of)
    remaining_units = max(0, project["plannedProduction"] - project["actualProduction"])
    rag = rag_for(schedule_variance, completion["delayDays"], productivity_variance)

    risk_indicators: list[dict] = []
    if completion["delayDays"] >= 4:
        risk_indicators.append(
            {
                "id": "eta",
                "label": f"ETA forecast +{completion['delayDays']}d",
                "severity": "critical" if completion["delayDays"] >= 10 else "high",
            }
        )
    if productivity_variance > assumptions["ahtTolerance"]:
        risk_indicators.append(
            {
                "id": "aht",
                "label": f"AHT {(productivity_variance * 100):.0f}% above plan",
                "severity": "high" if productivity_variance > 0.15 else "medium",
            }
        )
    if schedule_variance < -0.03:
        risk_indicators.append(
            {
                "id": "variance",
                "label": f"{(schedule_variance * 100):.1f}% behind schedule",
                "severity": "critical" if schedule_variance < -0.1 else "medium",
            }
        )
    missed_milestones = [m for m in project.get("milestones", []) if m.get("status") == "missed"]
    if missed_milestones:
        n = len(missed_milestones)
        risk_indicators.append(
            {
                "id": "milestone",
                "label": f"{n} milestone{'s' if n > 1 else ''} missed",
                "severity": "high",
            }
        )
    if len(team) == 0:
        risk_indicators.append({"id": "staffing", "label": "No production staffing", "severity": "critical"})

    return {
        "projectId": project["id"],
        "plannedProgress": planned_progress,
        "actualProgress": clamp(actual_progress, 0, 1),
        "scheduleVariance": schedule_variance,
        "remainingUnits": remaining_units,
        "projectedCompletion": completion["iso"],
        "delayDays": completion["delayDays"],
        "productivityVariance": productivity_variance,
        "fteHeadcount": fte_headcount,
        "contractHeadcount": contract_headcount,
        "totalHeadcount": len(team),
        "allocatedFte": round(allocated_fte, 2),
        "utilization": clamp(allocated_fte / len(team), 0, 1) if team else 0,
        "rag": rag,
        "riskIndicators": risk_indicators,
        "lastUpdated": project["lastUpdated"],
    }


def compute_capacity_plan(
    project: dict,
    metrics: dict,
    as_of: str,
    assumptions: dict | None = None,
) -> dict:
    assumptions = assumptions or DEFAULT_CAPACITY_ASSUMPTIONS
    working_days_left = working_days_between(as_of, project["eta"])
    days_left = max(0, working_days_left)
    required_hours = (metrics["remainingUnits"] * project["actualAHT"]) / 3600
    productive_hours_per_fte = days_left * assumptions["hoursPerDay"] * assumptions["targetUtilization"]
    required_fte = (required_hours / productive_hours_per_fte) if productive_hours_per_fte > 0 else 0
    available_hours = productive_hours_per_fte * metrics["allocatedFte"]
    capacity_gap = required_fte - metrics["allocatedFte"]
    deficit_hours = max(0.0, required_hours - available_hours)
    surplus_hours = max(0.0, available_hours - required_hours)

    if days_left <= 5:
        recommendation = "investigate"
    elif capacity_gap > assumptions["addThreshold"]:
        recommendation = "add"
    elif capacity_gap < -assumptions["reduceThreshold"]:
        recommendation = "reduce"
    elif abs(capacity_gap) > 0.5:
        recommendation = "investigate"
    else:
        recommendation = "maintain"

    add_fte = max(0, math.ceil(capacity_gap))
    reduce_fte = max(0, math.floor(-capacity_gap))
    if recommendation == "add":
        rationale = (
            f"{format_number(metrics['remainingUnits'], True)} units remain at {format_aht(project['actualAHT'])} each. "
            f"{format_hours(required_hours)} of effort is needed across {days_left} working days, but {metrics['allocatedFte']:.1f} weighted FTE can deliver only {format_hours(available_hours)} at {int(round(assumptions['targetUtilization'] * 100))}% target utilisation. "
            f"Add {add_fte} FTE{'s' if add_fte != 1 else ''} ({format_hours(deficit_hours) + ' deficit' if deficit_hours > 0 else 'capacity gap'})."
        )
    elif recommendation == "reduce":
        rationale = (
            f"The pod has {format_hours(surplus_hours)} of surplus capacity before {format_date(project['eta'])}. "
            f"{metrics['allocatedFte']:.1f} weighted FTE exceed the {required_fte:.1f} required. "
            f"Release {reduce_fte} FTE{'s' if reduce_fte != 1 else ''} or redeploy to a deficit project."
        )
    elif recommendation == "investigate":
        rationale = (
            f"Required and allocated capacity are close ({required_fte:.1f} vs {metrics['allocatedFte']:.1f} FTE), but the {days_left}-day runway and {format_aht(project['actualAHT'])} AHT make the outcome sensitive to absence and volume spikes. "
            "Review daily output before changing headcount."
        )
    else:
        rationale = (
            f"Allocated capacity of {metrics['allocatedFte']:.1f} weighted FTE is within {assumptions['addThreshold']} FTE of the {required_fte:.1f} required. "
            f"Maintain the pod and protect the {int(round(assumptions['targetUtilization'] * 100))}% utilisation target."
        )

    gap_pressure = clamp(abs(capacity_gap) / 8, 0, 1)
    runway_pressure = clamp(1 - days_left / 90, 0, 1)
    aht_pressure = clamp(abs(metrics.get("productivityVariance", 0)) / 0.25, 0, 1)
    confidence = round(clamp(96 - gap_pressure * 18 - runway_pressure * 14 - aht_pressure * 12, 52, 97))

    return {
        "projectId": project["id"],
        "remainingUnits": metrics["remainingUnits"],
        "remainingHours": round(required_hours, 1),
        "workingDaysLeft": days_left,
        "requiredFte": round(required_fte, 2),
        "allocatedFte": metrics["allocatedFte"],
        "availableHours": round(available_hours, 1),
        "allocatedHours": round(available_hours, 1),
        "requiredHours": round(required_hours, 1),
        "deficitHours": round(deficit_hours, 1),
        "surplusHours": round(surplus_hours, 1),
        "capacityGap": round(capacity_gap, 2),
        "recommendation": recommendation,
        "rationale": rationale,
        "confidence": confidence,
    }


def is_inactive_employee(employee: dict) -> bool:
    """Inactive employees are EXITED; ACTIVE and ON_LEAVE remain active.

    An employee is also inactive once their last working day (latest LWD, or
    the employment end date when no LWD is recorded) has passed. Deleted
    employees never reach this layer (filtered in the DB).
    """
    return (
        lifecycle_for_dates(
            stored=employee.get("employmentLifecycle") or "ACTIVE",
            first_lwd=employee.get("firstLwd"),
            second_lwd=employee.get("secondLwd"),
            third_lwd=employee.get("thirdLwd"),
            employment_end_date=employee.get("employmentEndDate"),
        )
        == "EXITED"
    )


def _is_support_staff_employee(employee: dict) -> bool:
    project = employee.get("lob") or employee.get("currentProject") or employee.get("current_project")
    name = " ".join(str(project or "").strip().split()).casefold()
    return name in {"audit team", "manager"}


def is_notice_employee(employee: dict) -> bool:
    """True when an employee is currently serving notice.

    Source of truth (main HC workbook / Dashboard_Template): ``SAP Status`` column.
    Explicit values observed: "Notice", "Not in Notice", "Active".
    Legacy headcount imports may store the same signal in ``noticeStatus``.

    Rules:
    - explicit positive notice marker only ("Notice" / "Serving Notice")
    - "Not in Notice" / "Active" are NOT notice
    - exited/deleted employees are not currently serving notice
    """
    if is_inactive_employee(employee):
        return False

    def _norm(value: object) -> str:
        return " ".join(str(value or "").strip().casefold().split())

    sap = _norm(employee.get("sapStatus"))
    notice = _norm(employee.get("noticeStatus"))
    positive = {"notice", "serving notice"}
    negative = {"not in notice", "active", "inactive", "exited", "not serving notice"}

    # Prefer SAP Status when it carries an explicit value.
    if sap:
        if sap in positive:
            return True
        if sap in negative:
            return False
        # Unknown SAP value: fall back to explicit noticeStatus.
    if notice in positive:
        return True
    return False


def notice_employee_count(employees: list[dict]) -> int:
    """Count unique employees currently serving notice."""
    seen: set[str] = set()
    count = 0
    for employee in employees:
        if not is_notice_employee(employee):
            continue
        key = str(employee.get("sourceEmployeeId") or employee.get("employeeId") or employee.get("id") or "").strip().upper()
        if not key:
            key = str(employee.get("id") or "")
        if key in seen:
            continue
        seen.add(key)
        count += 1
    return count


def notice_days_remaining(employee: dict, as_of: str | None = None) -> int | None:
    """Days until END DATE (date-only). None when missing/invalid.

    Uses real current date by default (real-time alerting), unless as_of is provided.
    """
    raw = employee.get("employmentEndDate") or employee.get("endDate")
    if not raw:
        return None
    try:
        end = parse_date(str(raw))
        ref = parse_date(as_of) if as_of else __import__("datetime").date.today()
    except Exception:
        return None
    return (end - ref).days


def notice_period_category(days_remaining: int | None) -> str | None:
    """Classify notice period by calendar days remaining.

    Mutually exclusive categories:
    - critical: 0-7
    - warning:  8-14
    - normal:   15+ (sufficient notice / not critical)
    Returns None for missing/invalid/past dates.
    """
    if days_remaining is None or days_remaining < 0:
        return None
    if days_remaining <= 7:
        return "critical"
    if days_remaining <= 14:
        return "warning"
    return "normal"


def notice_period_category_for_employee(employee: dict, as_of: str | None = None) -> str | None:
    """Notice category for an actively serving-notice employee with valid end date."""
    if not is_notice_employee(employee):
        return None
    days = notice_days_remaining(employee, as_of)
    return notice_period_category(days)


def is_notice_expiry_alert(employee: dict, as_of: str | None = None) -> bool:
    """Back-compat: employees in critical/warning/normal notice categories.

    Previously this meant <=15 days; now includes 15+ (green/not critical) so all
    three categories appear consistently. Excludes missing/invalid/past dates and
    non-notice/exited employees.
    """
    return notice_period_category_for_employee(employee, as_of) in {"critical", "warning", "normal"}


def is_critical_notice_expiry(employee: dict, as_of: str | None = None) -> bool:
    """Critical notice alert: serving notice and END DATE is 0-7 days away."""
    return notice_period_category_for_employee(employee, as_of) == "critical"


def employee_status_counts(employees: list[dict]) -> tuple[int, int]:
    """Return (active, inactive) counts for already-scoped employees."""
    inactive = sum(1 for employee in employees if is_inactive_employee(employee))
    return len(employees) - inactive, inactive


def compute_summary(
    projects: list[dict],
    employees: list[dict],
    metrics: list[dict],
    assumptions: dict | None = None,
) -> dict:
    assumptions = assumptions or DEFAULT_CAPACITY_ASSUMPTIONS
    active: list[dict] = []
    for p in projects:
        ls = str(p.get("lifecycleStatus") or p.get("status") or "").lower()
        if ls in ("completed", "cancelled", "canceled"):
            continue
        if ls in ("active", "on_hold"):
            active.append(p)
            continue
        planned = int(p.get("plannedProduction") or 0)
        actual = int(p.get("actualProduction") or 0)
        if planned > 0:
            if actual < planned:
                active.append(p)
        else:
            # No production data; treat non-terminal/unknown-status projects as active.
            active.append(p)
    s = totals(active)
    # Central workforce classification: Audit Team / Manager => Support Staff.
    # Support Staff are not counted as regular delivery staff (no double-counting).
    support_staff = [e for e in employees if _is_support_staff_employee(e)]
    delivery_staff = [e for e in employees if not _is_support_staff_employee(e)]
    support_staff_headcount = len(support_staff)
    fte_headcount = len([e for e in delivery_staff if e.get("employmentType") == "FTE"])
    contract_headcount = len([e for e in delivery_staff if e.get("employmentType") == "Contract"])
    # Keep "other" for any remaining non-FTE/non-Contract delivery records.
    other_headcount = len([e for e in delivery_staff if e.get("employmentType") not in ("FTE", "Contract")])
    total_allocation = sum(e.get("allocationPercent", 0) for e in employees)
    overall_utilization = (total_allocation / (len(employees) * 100)) if employees else 0
    capacity_available_hours = sum(e.get("availableCapacityHours", 0) for e in employees)
    aht = weighted_aht(active)
    by_rag = {"on_track": 0, "at_risk": 0, "delayed": 0}
    for m in metrics:
        by_rag[m["rag"]] = by_rag.get(m["rag"], 0) + 1

    active_employees, inactive_employees = employee_status_counts(employees)
    notice_count = notice_employee_count(employees)
    notice_critical = 0
    notice_warning = 0
    notice_normal = 0
    seen_notice: set[str] = set()
    for e in employees:
        cat = notice_period_category_for_employee(e)
        if cat is None:
            continue
        key = str(e.get("sourceEmployeeId") or e.get("employeeId") or e.get("id") or "").strip().upper() or str(e.get("id") or "")
        if key in seen_notice:
            continue
        seen_notice.add(key)
        if cat == "critical":
            notice_critical += 1
        elif cat == "warning":
            notice_warning += 1
        elif cat == "normal":
            notice_normal += 1

    return {
        "totalActiveProjects": len(active),
        "totalWorkforce": len(employees),
        "fteHeadcount": fte_headcount,
        "contractHeadcount": contract_headcount,
        "otherHeadcount": other_headcount,
        "supportStaffHeadcount": support_staff_headcount,
        "deliveryStaffHeadcount": len(delivery_staff),
        "activeEmployees": active_employees,
        "inactiveEmployees": inactive_employees,
        "noticeHeadcount": notice_count,
        "noticePercent": (notice_count / len(employees)) if employees else 0,
        "noticeCriticalCount": notice_critical,
        "noticeWarningCount": notice_warning,
        "noticeNormalCount": notice_normal,
        "noticeAlertCount": notice_critical + notice_warning + notice_normal,
        "overallUtilization": overall_utilization,
        "onTrack": by_rag["on_track"],
        "atRisk": by_rag["at_risk"],
        "delayed": by_rag["delayed"],
        "overallProgress": (s["actual"] / s["planned"]) if s["planned"] else 0,
        "capacityAvailableFte": round(capacity_available_hours / (40 * assumptions.get("contractFteFactor", 0.85)), 1),
        "capacityAvailableHours": round(capacity_available_hours),
        "allocatedHeadcount": len([e for e in employees if e.get("allocationPercent", 0) > 0]),
        "availableHeadcount": len([e for e in employees if e.get("allocationPercent", 0) == 0]),
        "plannedHours": round(s["plannedHours"]),
        "actualHours": round(s["actualHours"]),
        "expectedAHT": round(aht["expected"]),
        "actualAHT": round(aht["actual"]),
    }


def filter_data(projects: list[dict], employees: list[dict], filters: dict) -> dict:
    query = str(filters.get("search", "") or "").strip().lower()
    designation = filters.get("designation", "all")
    project_id = filters.get("projectId", "all")
    manager_id = filters.get("managerId", "all")
    employment_type = filters.get("employmentType", "all")

    project_ids_from_designation = None
    if designation != "all":
        project_ids_from_designation = {
            e.get("currentProjectId")
            for e in employees
            if e.get("designation") == designation and e.get("currentProjectId")
        }

    employee_matches = set()
    if query:
        for e in employees:
            hay = f"{e.get('name','')} {e.get('email','')} {e.get('designation','')}".lower()
            if query in hay and e.get("currentProjectId"):
                employee_matches.add(e["currentProjectId"])

    matched_projects = []
    for p in projects:
        if project_id != "all" and p["id"] != project_id:
            continue
        if manager_id != "all":
            managers = [p.get("managerId"), p.get("assistantManagerId"), p.get("operationsManagerId"), p.get("seniorManagerId")]
            if manager_id not in managers:
                continue
        if project_ids_from_designation is not None and p["id"] not in project_ids_from_designation:
            continue
        if query:
            manager_names = " ".join(
                next((e.get("name", "") for e in employees if e["id"] == mid), "")
                for mid in [p.get("managerId"), p.get("assistantManagerId"), p.get("operationsManagerId"), p.get("seniorManagerId")]
                if mid
            )
            haystack = f"{p.get('name','')} {p.get('client','')} {p.get('code','')} {p.get('businessUnit','')} {manager_names}".lower()
            if query not in haystack and p["id"] not in employee_matches:
                continue
        matched_projects.append(p)

    project_set = {p["id"] for p in matched_projects}
    matched_employees = []
    for e in employees:
        if designation != "all" and e.get("designation") != designation:
            continue
        if employment_type != "all":
            if employment_type in {"SupportStaff", "Support Staff"}:
                if not _is_support_staff_employee(e):
                    continue
            else:
                # Delivery staff categories exclude project-based Support Staff.
                if _is_support_staff_employee(e):
                    continue
                if e.get("employmentType") != employment_type:
                    continue
        if manager_id != "all" and e.get("managerId") != manager_id:
            continue
        if project_id != "all":
            if e.get("currentProjectId") != project_id and e.get("previousProjectId") != project_id:
                continue
        if query and project_id == "all":
            haystack = f"{e.get('name','')} {e.get('designation','')} {e.get('email','')} {e.get('location','')}".lower()
            if query not in haystack:
                continue
        matched_employees.append(e)

    if project_id == "all" and manager_id == "all" and designation == "all":
        final_employees = matched_employees
    else:
        final_employees = [
            e for e in matched_employees
            if (not e.get("currentProjectId")) or e.get("currentProjectId") in project_set or (e.get("currentProjectId") is None and e.get("status") == "Available")
        ]

    return {"projects": matched_projects, "employees": final_employees, "projectSet": project_set}


def compute_alerts(
    projects: list[dict],
    metrics: list[dict],
    plans: list[dict],
    as_of: str,
    employees: list[dict] | None = None,
) -> list[dict]:
    alerts: list[dict] = []
    plan_map = {p["projectId"]: p for p in plans}
    metrics_map = {m["projectId"]: m for m in metrics}
    emp_name = {e["id"]: e.get("name") for e in (employees or [])}
    owner_fallback = {"FKL-001": "Ananya Rao", "FKL-002": "Kabir Menon", "FKL-003": "Nisha Verma"}

    for project in projects:
        metric = metrics_map.get(project["id"])
        plan = plan_map.get(project["id"])
        if not metric or not plan:
            continue
        owner = emp_name.get(project.get("managerId")) or owner_fallback.get(project.get("managerId"), "Operations")

        if metric["rag"] == "delayed":
            critical = metric["delayDays"] >= 10 or metric["scheduleVariance"] <= -0.14
            alerts.append(
                {
                    "id": f"alert-eta-{project['id']}",
                    "projectId": project["id"],
                    "severity": "critical" if critical else "high",
                    "category": "eta_risk",
                    "title": f"{project['code']} ETA is forecast {metric['delayDays']} days late",
                    "description": f"At the current run rate the project completes {format_date(metric['projectedCompletion'])} against an ETA of {format_date(project['eta'])}. Actual progress is {(metric['actualProgress'] * 100):.0f}% versus {(metric['plannedProgress'] * 100):.0f}% planned.",
                    "detectedAt": f"{as_of}T06:30:00+05:30",
                    "owner": owner,
                    "metric": f"+{metric['delayDays']} days",
                    "threshold": "ETA breach > 3 days",
                    "recommendedAction": "Approve a recovery plan with daily production targets, re-check the AHT drivers, and confirm whether overtime or a redeployment is required.",
                    "status": "open",
                    "history": [
                        {"id": "ev-1", "at": f"{as_of}T06:30:00+05:30", "actor": "FALLKM Signal Engine", "action": "Detected", "note": "Breach identified during the 06:30 portfolio sweep."}
                    ],
                }
            )

        if plan["recommendation"] == "add" and plan["capacityGap"] >= 1.5:
            alerts.append(
                {
                    "id": f"alert-cap-{project['id']}",
                    "projectId": project["id"],
                    "severity": "critical" if plan["capacityGap"] >= 5 else "high",
                    "category": "headcount_shortage",
                    "title": f"{project['code']} needs {math.ceil(plan['capacityGap'])} more FTE",
                    "description": f"{format_hours(plan['requiredHours'])} of remaining effort across {plan['workingDaysLeft']} working days requires {plan['requiredFte']:.1f} FTE; {plan['allocatedFte']:.1f} are allocated.",
                    "detectedAt": f"{as_of}T06:35:00+05:30",
                    "owner": owner,
                    "metric": f"{plan['capacityGap']:.1f} FTE gap",
                    "threshold": "Capacity gap > 1.2 FTE",
                    "recommendedAction": plan["rationale"],
                    "status": "open",
                    "history": [
                        {"id": "ev-1", "at": f"{as_of}T06:35:00+05:30", "actor": "FALLKM Capacity Engine", "action": "Detected", "note": "Derived from remaining effort and productive days to ETA."}
                    ],
                }
            )

        if metric["productivityVariance"] > 0.08 and metric["rag"] != "delayed":
            alerts.append(
                {
                    "id": f"alert-aht-{project['id']}",
                    "projectId": project["id"],
                    "severity": "high" if metric["productivityVariance"] > 0.15 else "medium",
                    "category": "aht_threshold",
                    "title": f"{project['code']} AHT is {(metric['productivityVariance'] * 100):.0f}% above plan",
                    "description": f"Actual AHT is {format_aht(project['actualAHT'])} against a planned {format_aht(project['projectAHT'])}. The variance adds {format_hours((project['actualProduction'] * max(0, project['actualAHT'] - project['projectAHT'])) / 3600)} of effort.",
                    "detectedAt": f"{as_of}T06:20:00+05:30",
                    "owner": owner,
                    "metric": format_aht(project["actualAHT"]),
                    "threshold": f"≤ {format_aht(project['projectAHT'] * 1.08)}",
                    "recommendedAction": "Run a coaching huddle on the top two handle-time drivers and review tooling or knowledge-base friction before the next volume wave.",
                    "status": "open",
                    "history": [
                        {"id": "ev-1", "at": f"{as_of}T06:20:00+05:30", "actor": "FALLKM Quality Engine", "action": "Detected", "note": "Sustained AHT variance above the 8% tolerance."}
                    ],
                }
            )

        if plan["recommendation"] == "reduce" and plan["capacityGap"] <= -1.2:
            alerts.append(
                {
                    "id": f"alert-surplus-{project['id']}",
                    "projectId": project["id"],
                    "severity": "medium",
                    "category": "excess_capacity",
                    "title": f"{project['code']} has {abs(math.floor(plan['capacityGap']))} FTE of surplus capacity",
                    "description": f"{format_hours(plan['surplusHours'])} of productive capacity is unassigned before the project ETA. Demand is covered by {plan['requiredFte']:.1f} FTE.",
                    "detectedAt": f"{as_of}T06:40:00+05:30",
                    "owner": owner,
                    "metric": f"{abs(plan['capacityGap']):.1f} FTE surplus",
                    "threshold": "Surplus > 1.2 FTE",
                    "recommendedAction": "Redeploy the surplus to a deficit project or release contract capacity at the next billing checkpoint.",
                    "status": "open",
                    "history": [
                        {"id": "ev-1", "at": f"{as_of}T06:40:00+05:30", "actor": "FALLKM Capacity Engine", "action": "Detected", "note": "Demand coverage exceeds the target utilisation band."}
                    ],
                }
            )

        if metric["rag"] == "at_risk" and metric["scheduleVariance"] <= -0.03 and metric["delayDays"] < 10:
            alerts.append(
                {
                    "id": f"alert-progress-{project['id']}",
                    "projectId": project["id"],
                    "severity": "high",
                    "category": "progress_behind",
                    "title": f"{project['code']} is {abs(metric['scheduleVariance'] * 100):.1f}% behind plan",
                    "description": f"Actual progress is {(metric['actualProgress'] * 100):.0f}% versus {(metric['plannedProgress'] * 100):.0f}% planned. The projected completion is {format_date(metric['projectedCompletion'])}.",
                    "detectedAt": f"{as_of}T06:25:00+05:30",
                    "owner": owner,
                    "metric": f"{(metric['scheduleVariance'] * 100):.1f}%",
                    "threshold": "Variance < -3%",
                    "recommendedAction": "Recover at least one point of progress this week through targeted overtime and a milestone checkpoint with the client.",
                    "status": "open",
                    "history": [
                        {"id": "ev-1", "at": f"{as_of}T06:25:00+05:30", "actor": "FALLKM Signal Engine", "action": "Detected", "note": "Schedule variance crossed the at-risk threshold."}
                    ],
                }
            )

        last_updated = str(project.get("lastUpdated", ""))[:10]
        days_stale = diff_days(last_updated, as_of)
        if days_stale >= 3:
            alerts.append(
                {
                    "id": f"alert-stale-{project['id']}",
                    "projectId": project["id"],
                    "severity": "low",
                    "category": "missing_update",
                    "title": f"{project['code']} has not been updated for {days_stale} days",
                    "description": f"The last production update was {format_date(last_updated)}. Forecasts and capacity recommendations use stale actuals.",
                    "detectedAt": f"{as_of}T06:45:00+05:30",
                    "owner": owner,
                    "metric": f"{days_stale} days",
                    "threshold": "No update > 2 days",
                    "recommendedAction": "Ask the project manager to post the daily production file before the next capacity sweep.",
                    "status": "open",
                    "history": [
                        {"id": "ev-1", "at": f"{as_of}T06:45:00+05:30", "actor": "FALLKM Data Quality", "action": "Detected", "note": "Production data freshness threshold breached."}
                    ],
                }
            )

        missed = next((m for m in project.get("milestones", []) if m.get("status") == "missed"), None)
        if missed:
            alerts.append(
                {
                    "id": f"alert-milestone-{project['id']}",
                    "projectId": project["id"],
                    "severity": "high",
                    "category": "operational",
                    "title": f"{project['code']} missed “{missed['name']}”",
                    "description": f"The milestone was due {format_date(missed['dueDate'])} and reached {(missed.get('progress', 0) * 100):.0f}% completion. The downstream plan has been re-baselined.",
                    "detectedAt": f"{add_days(missed['dueDate'], 1)}T09:00:00+05:30",
                    "owner": owner,
                    "metric": f"{(missed.get('progress', 0) * 100):.0f}% complete",
                    "threshold": "Milestone due date",
                    "recommendedAction": "Confirm the recovery date with the client and update the dependent milestone dates in the delivery plan.",
                    "status": "acknowledged",
                    "history": [
                        {"id": "ev-1", "at": f"{add_days(missed['dueDate'], 1)}T09:00:00+05:30", "actor": "FALLKM Signal Engine", "action": "Detected"},
                        {"id": "ev-2", "at": f"{add_days(missed['dueDate'], 2)}T11:15:00+05:30", "actor": owner, "action": "Acknowledged", "note": "Recovery plan under review with the client."},
                    ],
                }
            )

    alerts.sort(key=lambda a: (SEVERITY_RANK.get(a["severity"], 9), str(a.get("detectedAt", ""))[::-1]))
    # fix secondary sort: detectedAt desc
    alerts.sort(key=lambda a: (SEVERITY_RANK.get(a["severity"], 9), -int(datetime_to_epoch(a.get("detectedAt", "")))))
    return alerts


def datetime_to_epoch(value: str) -> int:
    try:
        from datetime import datetime
        # handle +05:30
        return int(datetime.fromisoformat(value).timestamp())
    except Exception:
        return 0


def progress_series(projects: list[dict], granularity: str, as_of: str) -> list[dict]:
    count = 12 if granularity == "weekly" else 12 if granularity == "monthly" else 8
    ends = period_ends(granularity, count, as_of)
    total_planned = sum(p["plannedProduction"] for p in projects)
    total_actual = sum(p["actualProduction"] for p in projects)
    out = []
    for period_end in ends:
        planned = 0.0
        actual = 0.0
        for p in projects:
            planned += p["plannedProduction"] * schedule_fraction(p, period_end)
            actual += cumulative_production(p, period_end)
        if granularity == "weekly":
            label = f"W{week_number(period_end)}"
        elif granularity == "monthly":
            label = format_month(period_end)
        else:
            d = parse_date(period_end)
            label = f"Q{(d.month - 1)//3 + 1} {str(d.year)[2:]}"
        out.append(
            {
                "label": label,
                "periodEnd": period_end,
                "planned": int(round(planned)),
                "actual": int(round(actual)),
                "remaining": max(0, int(round(total_planned - actual))),
                "plannedPct": (planned / total_planned) if total_planned else 0,
                "actualPct": (actual / total_planned) if total_planned else 0,
            }
        )
    return out


def parse_date(iso):
    from datetime import date, datetime
    if isinstance(iso, date) and not isinstance(iso, datetime):
        return iso
    return datetime.fromisoformat(str(iso)[:10]).date()


def productivity_series(
    projects: list[dict],
    employees: list[dict],
    granularity: str,
    as_of: str,
) -> list[dict]:
    count = 12 if granularity == "weekly" else 12 if granularity == "monthly" else 8
    ends = period_ends(granularity, count, as_of)
    total_allocation = sum(e.get("allocationPercent", 0) for e in employees)
    productive_fte = total_allocation / 100
    days_per_period = 5 if granularity == "weekly" else 21 if granularity == "monthly" else 63
    capacity_hours = productive_fte * days_per_period * 8

    out = []
    for index, period_end in enumerate(ends):
        if index == 0:
            if granularity == "weekly":
                previous_end = add_days(ends[0], -7)
            elif granularity == "monthly":
                previous_end = add_days(ends[0], -30)
            else:
                previous_end = add_days(ends[0], -91)
        else:
            previous_end = ends[index - 1]

        planned_units = 0.0
        actual_units = 0.0
        planned_aht_weighted = 0.0
        actual_aht_weighted = 0.0
        for p in projects:
            planned = p["plannedProduction"] * schedule_fraction(p, period_end) - p["plannedProduction"] * schedule_fraction(p, previous_end)
            actual = cumulative_production(p, period_end) - cumulative_production(p, previous_end)
            planned = max(0.0, planned)
            actual = max(0.0, actual)
            planned_units += planned
            actual_units += actual
            planned_aht_weighted += planned * p["projectAHT"]
            learning = 1 + (index - count + 1) * 0.0035
            actual_aht_weighted += actual * p["actualAHT"] * learning

        planned_aht = (planned_aht_weighted / planned_units) if planned_units else 0
        actual_aht = (actual_aht_weighted / actual_units) if actual_units else 0
        planned_hours = (planned_units * planned_aht) / 3600
        actual_hours = (actual_units * actual_aht) / 3600
        utilization = clamp((actual_hours / capacity_hours) if capacity_hours > 0 else 0, 0.45, 1.08)

        if granularity == "weekly":
            label = f"W{week_number(period_end)}"
        elif granularity == "monthly":
            label = format_month(period_end)
        else:
            d = parse_date(period_end)
            label = f"Q{(d.month - 1)//3 + 1} {str(d.year)[2:]}"

        out.append(
            {
                "label": label,
                "periodEnd": period_end,
                "plannedHours": round(planned_hours),
                "actualHours": round(actual_hours),
                "expectedAHT": round(planned_aht),
                "actualAHT": round(actual_aht),
                "utilization": utilization,
            }
        )
    return out


def designation_stats(employees: list[dict]) -> list[dict]:
    groups: dict[str, list[dict]] = {}
    for e in employees:
        groups.setdefault(e["designation"], []).append(e)
    out = []
    for designation, people in groups.items():
        allocated = len([p for p in people if p.get("allocationPercent", 0) > 0])
        available = len([p for p in people if p.get("allocationPercent", 0) == 0])
        total_allocation = sum(p.get("allocationPercent", 0) for p in people)
        with_aht = [p for p in people if p.get("actualAHT", 0) > 0 and p.get("expectedAHT", 0) > 0]
        expected = sum(p["expectedAHT"] for p in with_aht)
        actual = sum(p["actualAHT"] for p in with_aht)
        out.append(
            {
                "designation": designation,
                "headcount": len(people),
                "fte": len([p for p in people if p.get("employmentType") == "FTE"]),
                "contract": len([p for p in people if p.get("employmentType") == "Contract"]),
                "other": len([p for p in people if p.get("employmentType") not in ("FTE", "Contract")]),
                "allocated": allocated,
                "available": available,
                "avgAllocation": (total_allocation / len(people) / 100) if people else 0,
                "ahtEfficiency": (expected / actual) if actual > 0 else 1,
            }
        )
    out.sort(key=lambda r: r["headcount"], reverse=True)
    return out


def build_heatmap(projects: list[dict], employees: list[dict], weeks: int = 8) -> list[dict]:
    project_map = {p["id"]: p for p in projects}
    production = [e for e in employees if e.get("currentProjectId") and not e.get("managerRole")][:14]
    cells = []
    week_ends = period_ends("weekly", weeks, DATA_AS_OF_ISO)
    for employee_index, employee in enumerate(production):
        project = project_map.get(employee.get("currentProjectId") or "")
        base = ((project["projectAHT"] / employee["actualAHT"]) - 1) if project and employee.get("actualAHT") else 0
        for week_index, week_end in enumerate(week_ends):
            wave = math.sin((employee_index + 1) * 1.7 + week_index * 0.9) * 7.5
            drift = (week_index - weeks + 1) * 0.4
            variance = clamp((base * 100 + wave + drift) * (employee.get("allocationPercent", 0) / 100), -18, 18)
            cells.append(
                {
                    "employeeId": employee["id"],
                    "employeeName": employee["name"],
                    "weekLabel": f"W{week_number(week_end)}",
                    "variance": round(variance, 1),
                }
            )
    return cells
