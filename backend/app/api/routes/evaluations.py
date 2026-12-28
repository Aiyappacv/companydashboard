from __future__ import annotations

import csv
import io
import logging
import re
import time
import uuid
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import and_, func, or_, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, aliased, joinedload, lazyload, object_session

from app.api.deps import CurrentUser, require_permissions, require_superuser
from app.core.time import app_today, utcnow
from app.db.session import get_db
from app.models import AuditLog, Employee, Project, ProjectAssignment
from app.models.enums import AuditAction, ProjectLifecycle
from app.models.evaluations import PerformanceEvaluation, PerformanceEvaluationAudit
from app.services.directory_projects import (
    DirectoryProjectIndex,
    load_directory_project_index,
    load_headcount_end_dates,
    normalize_directory_name,
    sync_directory_projects,
)
from app.services.employment import lifecycle_for_orm_employee
from app.services.sync import touch_sync_state

router = APIRouter(prefix="/evaluations", tags=["evaluations"])
log = logging.getLogger(__name__)

CATEGORY_KEYS = [
    "technical_skills",
    "productivity",
    "quality_of_work",
    "communication",
    "teamwork",
    "ownership",
    "problem_solving",
]

XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


class EvaluationIn(BaseModel):
    employeeId: str
    projectId: str
    technicalSkills: int = Field(ge=1, le=5)
    productivity: int = Field(ge=1, le=5)
    qualityOfWork: int = Field(ge=1, le=5)
    communication: int = Field(ge=1, le=5)
    teamwork: int = Field(ge=1, le=5)
    ownership: int = Field(ge=1, le=5)
    problemSolving: int = Field(ge=1, le=5)
    categoryComments: dict[str, str | None] = Field(default_factory=dict)
    overallFeedback: str | None = None
    strengths: str | None = None
    improvementAreas: str | None = None
    recommendations: str | None = None
    confirmSubmitted: bool = False
    managerEmployeeId: str | None = None  # Superuser only: submit on behalf of selected manager


class SuperuserEditIn(BaseModel):
    technicalSkills: int = Field(ge=1, le=5)
    productivity: int = Field(ge=1, le=5)
    qualityOfWork: int = Field(ge=1, le=5)
    communication: int = Field(ge=1, le=5)
    teamwork: int = Field(ge=1, le=5)
    ownership: int = Field(ge=1, le=5)
    problemSolving: int = Field(ge=1, le=5)
    categoryComments: dict[str, str | None] = Field(default_factory=dict)
    overallFeedback: str | None = None
    strengths: str | None = None
    improvementAreas: str | None = None
    recommendations: str | None = None
    reason: str = Field(min_length=3, max_length=1000)


def _is_superuser(current: CurrentUser) -> bool:
    return (current.role or "").upper() == "SUPERUSER"


def _resolve_current_employee(db: Session, current: CurrentUser) -> Employee | None:
    if current.employee_id:
        emp = db.get(Employee, current.employee_id)
        if emp and emp.deleted_at is None:
            return emp
    # Fallback: match by verified account email against Employee Directory official/personal email.
    email = (current.email or "").strip().lower()
    if not email:
        return None
    matches = db.execute(
        select(Employee).where(
            Employee.deleted_at.is_(None),
            or_(
                func.lower(func.trim(func.coalesce(Employee.official_email, ""))) == email,
                func.lower(func.trim(func.coalesce(Employee.email, ""))) == email,
            ),
        ).order_by(Employee.full_name.asc())
    ).scalars().all()
    if len(matches) == 1:
        return matches[0]
    if len(matches) > 1:
        # Ambiguous mapping is unsafe; require explicit Superuser linkage.
        raise HTTPException(
            status_code=409,
            detail="Multiple Employee Directory records match this account email. Ask a Superuser to link the correct employee record.",
        )
    return None


def _normalize_person_name(value: str | None) -> str:
    return " ".join((value or "").strip().lower().split())


def _name_tokens(value: str | None) -> list[str]:
    n = _normalize_person_name(value)
    return n.split() if n else []


def _name_compact(value: str | None) -> str:
    # Compact normalized name for matching "Manjunath G V" vs "Manjunath GV".
    return re.sub(r"[^a-z0-9]+", "", _normalize_person_name(value))


def _split_manager_name_parts(value: str | None) -> list[str]:
    # Workforce Dump sometimes stores combined managers like "A / B".
    raw = (value or "").strip()
    if not raw:
        return []
    parts = re.split(r"\s*(?:/|\||;|,|\band\b|\b&\b|&)\s*", raw, flags=re.IGNORECASE)
    out: list[str] = []
    for p in parts:
        p = " ".join(p.strip().split())
        if p:
            out.append(p)
    return out or [raw]


def _names_match(a: str | None, b: str | None) -> bool:
    """Flexible person-name match for Workforce Dump values.

    Handles exact matches and common short-form variants such as
    'Vinay G' vs 'Vinay G S' (token-prefix on whole tokens), and
    initial-collapsed variants like 'Manjunath G V' vs 'Manjunath GV'.
    """
    na = _name_tokens(a)
    nb = _name_tokens(b)
    if not na or not nb:
        return False
    if na == nb:
        return True
    short, long_ = (na, nb) if len(na) <= len(nb) else (nb, na)
    # Whole-token prefix match (safe: "vinay g" matches "vinay g s", but
    # "vinay g" does NOT match "vinay gopal").
    if len(short) >= 2 and long_[: len(short)] == short:
        return True
    # Collapsed alnum match handles initial spacing differences:
    # "manjunath g v" == "manjunath gv".
    ca = _name_compact(a)
    cb = _name_compact(b)
    if ca and cb and len(ca) >= 5 and len(cb) >= 5 and ca == cb:
        return True
    return False


def _manager_name_matches(employee_manager_name: str | None, manager: Employee) -> bool:
    parts = _split_manager_name_parts(employee_manager_name)
    if not parts:
        return False
    keys = _manager_name_keys(manager)
    for part in parts:
        if _normalize_person_name(part) in keys:
            return True
        if any(_names_match(part, k) for k in keys):
            return True
    return False


def _is_manager_identity(db: Session, emp: Employee) -> bool:
    if emp.manager_role is not None:
        return True
    # Referenced as manager by FK on any employee record.
    referenced = db.execute(
        select(Employee.id).where(Employee.deleted_at.is_(None), Employee.manager_id == emp.id).limit(1)
    ).first()
    if referenced:
        return True
    # Manager designation / LOB marker in workforce/support records.
    des_name = (emp.designation.name if getattr(emp, "designation", None) else "") or ""
    if "manager" in _normalize_person_name(des_name):
        return True
    if _normalize_person_name(emp.lob) == "manager":
        return True
    if _normalize_person_name(emp.employment_category) == "manager":
        return True
    # Fallback: Employee Directory Manager text column maps to this manager by normalized name.
    my_name = _normalize_person_name(emp.full_name)
    if not my_name:
        return False
    # Match direct reports where manager_name text equals this manager name (normalized).
    # SQL-side normalization handles spaces/case; Python fallback below handles odd cases.
    rows = db.execute(
        select(Employee.id, Employee.manager_name).where(
            Employee.deleted_at.is_(None),
            Employee.manager_name.is_not(None),
            func.lower(func.trim(Employee.manager_name)) == my_name,
        ).limit(1)
    ).first()
    if rows:
        return True
    # Loose normalized compare for trailing-space/case variants not caught by DB collation quirks.
    candidates = db.execute(
        select(Employee.manager_name).where(Employee.deleted_at.is_(None), Employee.manager_name.is_not(None))
    ).scalars().all()
    return any(_normalize_person_name(n) == my_name for n in candidates)


def _require_manager_employee(
    db: Session,
    current: CurrentUser,
    *,
    allow_superuser_without_employee: bool = False,
    manager_employee_code: str | None = None,
) -> Employee | None:
    if _is_superuser(current):
        # Superuser can inspect a specific workforce manager's scope.
        if manager_employee_code:
            mgr = db.execute(
                select(Employee)
                .options(joinedload(Employee.designation), joinedload(Employee.location), joinedload(Employee.manager))
                .where(Employee.employee_code == manager_employee_code, Employee.deleted_at.is_(None))
            ).scalar_one_or_none()
            if not mgr:
                raise HTTPException(status_code=404, detail="Manager not found in workforce records")
            return mgr
        emp = _resolve_current_employee(db, current)
        if emp is not None:
            return emp
        if allow_superuser_without_employee:
            return None
        raise HTTPException(status_code=403, detail="Manager employee identity required for this action")

    # Non-superusers: always scoped to their own linked workforce employee record.
    emp = _resolve_current_employee(db, current)
    if not emp:
        raise HTTPException(status_code=403, detail="Your account is not linked to an employee record")
    if manager_employee_code and manager_employee_code != emp.employee_code:
        raise HTTPException(status_code=403, detail="You cannot view another manager's scope")
    # Ensure designation is available for manager identity checks.
    if getattr(emp, "designation", None) is None and emp.designation_id is not None:
        emp = db.execute(
            select(Employee).options(joinedload(Employee.designation), joinedload(Employee.location), joinedload(Employee.manager)).where(Employee.id == emp.id)
        ).scalar_one_or_none() or emp
    if not _is_manager_identity(db, emp):
        raise HTTPException(status_code=403, detail="Manager access required")
    return emp


def _manager_name_keys(emp: Employee) -> set[str]:
    keys = {_normalize_person_name(emp.full_name)}
    # also allow code-style names not expected, but keep normalized full_name primary
    return {k for k in keys if k}


def _employee_reports_to_manager(emp: Employee, manager: Employee) -> bool:
    if emp.deleted_at is not None:
        return False
    if emp.manager_id == manager.id:
        return True
    # Workforce Dump often stores short/combined manager names
    # (e.g. "Vinay G", "Manjunath G V / Deepak Rao", "Manjunath GV").
    emp_mgr_name = getattr(emp, "manager_name", None)
    return _manager_name_matches(emp_mgr_name, manager)


def _direct_reports_for_manager(db: Session, manager: Employee) -> list[Employee]:
    mgr_name = _normalize_person_name(manager.full_name)
    mgr_tokens = _name_tokens(manager.full_name)
    conds = [Employee.manager_id == manager.id]
    if mgr_name:
        # Employee Directory source-of-truth field: employees.manager_name
        conds.append(func.lower(func.trim(func.coalesce(Employee.manager_name, ""))) == mgr_name)
        # Broader SQL prefilter for short/combined names (e.g. "Vinay G" vs "Vinay G S",
        # "Manjunath G V / Deepak Rao"). Final decision is made in Python via _manager_name_matches.
        if mgr_tokens:
            first = mgr_tokens[0]
            conds.append(func.lower(func.trim(func.coalesce(Employee.manager_name, ""))).like(f"%{first}%"))
    rows = db.execute(
        select(Employee)
        .options(joinedload(Employee.designation), joinedload(Employee.location), joinedload(Employee.manager))
        .where(Employee.deleted_at.is_(None), or_(*conds))
        .order_by(Employee.full_name.asc())
    ).scalars().unique().all()
    # Python-side normalization/fuzzy fallback for odd spacing/case/short-name/combined variants.
    if mgr_name:
        rows = [e for e in rows if _employee_reports_to_manager(e, manager)]
    # de-dupe
    by_id: dict[str, Employee] = {str(e.id): e for e in rows}
    return list(by_id.values())


def _history_by_employee(
    db: Session, employee_ids: list[uuid.UUID] | set[uuid.UUID]
) -> dict[str, list[tuple[int, str | None, str | None]]]:
    """Batch-load EmployeeProjectHistory slots (one query, no relationship loads)."""
    ids = list(dict.fromkeys(employee_ids))
    if not ids:
        return {}
    from app.models import EmployeeProjectHistory

    out: dict[str, list[tuple[int, str | None, str | None]]] = {}
    rows = db.execute(
        select(
            EmployeeProjectHistory.employee_id,
            EmployeeProjectHistory.slot,
            EmployeeProjectHistory.project_id,
            EmployeeProjectHistory.project_name_snapshot,
            EmployeeProjectHistory.source_name_raw,
        )
        .where(EmployeeProjectHistory.employee_id.in_(ids))
        .order_by(EmployeeProjectHistory.employee_id.asc(), EmployeeProjectHistory.slot.asc())
    ).all()
    for emp_id, slot, project_id, snapshot, raw in rows:
        out.setdefault(str(emp_id), []).append(
            (int(slot or 0), str(project_id) if project_id else None, (snapshot or raw or None))
        )
    return out


def _resolve_history_project(
    index: DirectoryProjectIndex, project_id: str | None, raw_name: str | None
) -> Project | None:
    if project_id:
        project = index.by_id.get(project_id)
        if project is not None:
            return project
    return index.get(raw_name)


def _workforce_projects_for_employee(
    employee: Employee,
    *,
    history_by_emp: dict[str, list[tuple[int, str | None, str | None]]],
    index: DirectoryProjectIndex,
) -> list[Project]:
    """Projects for an employee sourced from Workforce Dump (single source of truth).

    Read-only: all lookups hit the per-request project index and the batched
    history map; no queries or writes inside the employee loop.
    """
    out: list[Project] = []
    seen: set[str] = set()

    for _slot, project_id, name in history_by_emp.get(str(employee.id), []):
        proj = _resolve_history_project(index, project_id, name)
        if proj and str(proj.id) not in seen and proj.deleted_at is None:
            seen.add(str(proj.id))
            out.append(proj)

    lob_name = (getattr(employee, "lob", None) or "").strip()
    if lob_name:
        proj = index.get(lob_name)
        if proj and str(proj.id) not in seen and proj.deleted_at is None:
            seen.add(str(proj.id))
            out.append(proj)

    return out


def _pairs_from_direct_reports(
    direct_reports: list[Employee],
    *,
    index: DirectoryProjectIndex,
    history_by_emp: dict[str, list[tuple[int, str | None, str | None]]],
) -> list[dict[str, Any]]:
    seen: set[tuple[str, str]] = set()
    out: list[dict[str, Any]] = []
    for emp in direct_reports:
        for proj in _workforce_projects_for_employee(emp, history_by_emp=history_by_emp, index=index):
            key = (str(emp.id), str(proj.id))
            if key in seen:
                continue
            seen.add(key)
            out.append({"employee": emp, "project": proj})
    return out


def _norm_text(s: str | None) -> str:
    return normalize_directory_name(s)


def _project_is_current_directory_assignment(employee: Employee, project: Project) -> bool:
    """Workforce Dump / Employee Directory source of truth for current project."""
    lob = _norm_text(getattr(employee, "lob", None))
    if not lob:
        return False
    names = {
        _norm_text(getattr(project, "name", None)),
        _norm_text(getattr(project, "legacy_id", None)),
    }
    return lob in {n for n in names if n}


def _manager_can_grade_pair(
    db: Session,
    *,
    manager: Employee,
    employee: Employee,
    project: Project,
    assignment_pairs: set[tuple[str, str]] | None = None,
    history_pairs: set[tuple[str, str]] | None = None,
) -> bool:
    if employee.deleted_at is not None or project.deleted_at is not None:
        return False
    if not _employee_reports_to_manager(employee, manager):
        return False
    managed = manager.id in {
        project.manager_employee_id,
        project.assistant_manager_employee_id,
        project.operations_manager_employee_id,
        project.senior_manager_employee_id,
    }
    # employee must have assignment/history link to project OR be current directory assignment.
    key = (str(employee.id), str(project.id))
    if assignment_pairs is not None:
        has_link = key in assignment_pairs
    else:
        has_link = bool(db.execute(
            select(ProjectAssignment.id).where(
                ProjectAssignment.employee_id == employee.id,
                ProjectAssignment.project_id == project.id,
                ProjectAssignment.deleted_at.is_(None),
            ).limit(1)
        ).first())
    if not has_link:
        if history_pairs is not None:
            has_link = key in history_pairs
        else:
            from app.models import EmployeeProjectHistory
            has_link = bool(db.execute(
                select(EmployeeProjectHistory.id).where(EmployeeProjectHistory.employee_id == employee.id, EmployeeProjectHistory.project_id == project.id).limit(1)
            ).first())
    if not has_link:
        has_link = _project_is_current_directory_assignment(employee, project)

    # Allow when project is manager-authorized OR when the employee is this manager's direct
    # report and the project is the employee's actual current/assigned project record.
    return bool(has_link and (managed or _employee_reports_to_manager(employee, manager)))


def _norm_project_key(value: str | None) -> str:
    return _norm_text(value)


def _headcount_end_date_for_project(project: Project) -> "date | None":
    """Fallback: Workforce Dump / Project Headcount row end date (source of truth for many dir-* projects)."""
    key = _norm_project_key(project.name) or _norm_project_key(project.legacy_id)
    if not key:
        return None
    db = object_session(project)
    if db is None:
        return None
    try:
        # Savepoint protects the outer transaction if prod schema is missing/mismatched.
        with db.begin_nested():
            from app.models import ProjectHeadcountRow
            row = db.execute(
                select(ProjectHeadcountRow.end_date)
                .where(ProjectHeadcountRow.project_name_normalized == key)
                .order_by(ProjectHeadcountRow.updated_at.desc(), ProjectHeadcountRow.created_at.desc())
                .limit(1)
            ).first()
            if row and row[0]:
                return row[0]
            rows = db.execute(select(ProjectHeadcountRow.project_name, ProjectHeadcountRow.end_date)).all()
        for nm, ed in rows:
            if ed is not None and _norm_project_key(nm) == key:
                return ed
        return None
    except Exception:
        # Savepoint auto-rolls back; do not rollback the whole request session.
        return None


def _project_end_date(project: Project, *, headcount_end_by_key: dict[str, Any] | None = None) -> "date | None":
    # Workforce/project record end date is the authoritative source.
    # Primary: Project.end_date. Fallback: Workforce Dump Project Headcount row end date.
    if project.end_date:
        return project.end_date
    if headcount_end_by_key is not None:
        key = _norm_name_key(project.name) or _norm_name_key(project.legacy_id)
        if key and key in headcount_end_by_key:
            return headcount_end_by_key[key]
        # do not do per-project DB fallback when a bulk map was provided
        return None
    return _headcount_end_date_for_project(project)


def _grading_window(project: Project, today=None, *, headcount_end_by_key: dict[str, Any] | None = None) -> dict[str, Any]:
    """7-day grading window based on project end date (server-authoritative date).

    Rules:
    - missing end date => unavailable/locked
    - today <= end_date => upcoming/locked
    - end_date + 1 day <= today <= end_date + 7 days => open
    - today > end_date + 7 days => closed/locked
    """
    today = today or app_today()
    end_date = _project_end_date(project, headcount_end_by_key=headcount_end_by_key)
    if not end_date:
        return {
            "projectEndDate": None,
            "gradingOpensOn": None,
            "gradingClosesOn": None,
            "gradingWindowStatus": "UNAVAILABLE",
            "gradingWindowLabel": "Unavailable",
            "canGradeNow": False,
            "gradingWindowReason": "Project end date is missing.",
        }
    opens_on = end_date.fromordinal(end_date.toordinal() + 1)
    closes_on = end_date.fromordinal(end_date.toordinal() + 7)
    if today <= end_date:
        status = "UPCOMING"
        label = "Upcoming"
        reason = f"Grading opens on {opens_on.isoformat()} (after project end date)."
        can = False
    elif opens_on <= today <= closes_on:
        status = "OPEN"
        label = "Open"
        reason = f"Grading is open until {closes_on.isoformat()}."
        can = True
    else:
        status = "CLOSED"
        label = "Closed"
        reason = f"Grading window closed on {closes_on.isoformat()}."
        can = False
    return {
        "projectEndDate": end_date.isoformat(),
        "gradingOpensOn": opens_on.isoformat(),
        "gradingClosesOn": closes_on.isoformat(),
        "gradingWindowStatus": status,
        "gradingWindowLabel": label,
        "canGradeNow": can,
        "gradingWindowReason": reason,
    }


def _is_project_completed(project: Project) -> bool:
    # Kept for informational/display compatibility; grading eligibility uses _grading_window.
    if project.lifecycle_status == ProjectLifecycle.COMPLETED:
        return True
    cls = (project.lifecycle_classification or "").strip().lower()
    raw = (project.project_status_raw or "").strip().lower()
    return cls == "completed" or raw in {"completed", "closed", "done"}


def _overall_grade(payload: EvaluationIn | SuperuserEditIn) -> Decimal:
    values = [
        payload.technicalSkills,
        payload.productivity,
        payload.qualityOfWork,
        payload.communication,
        payload.teamwork,
        payload.ownership,
        payload.problemSolving,
    ]
    avg = sum(values) / len(values)
    return Decimal(str(avg)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _payload_values(payload: EvaluationIn | SuperuserEditIn, overall: Decimal) -> dict[str, Any]:
    return {
        "technicalSkills": payload.technicalSkills,
        "productivity": payload.productivity,
        "qualityOfWork": payload.qualityOfWork,
        "communication": payload.communication,
        "teamwork": payload.teamwork,
        "ownership": payload.ownership,
        "problemSolving": payload.problemSolving,
        "overallGrade": float(overall),
        "overallFeedback": payload.overallFeedback,
        "strengths": payload.strengths,
        "improvementAreas": payload.improvementAreas,
        "recommendations": payload.recommendations,
        "categoryComments": {k: (payload.categoryComments or {}).get(k) for k in CATEGORY_KEYS},
    }


def _evaluation_values(row: PerformanceEvaluation) -> dict[str, Any]:
    return {
        "technicalSkills": row.technical_skills,
        "productivity": row.productivity,
        "qualityOfWork": row.quality_of_work,
        "communication": row.communication,
        "teamwork": row.teamwork,
        "ownership": row.ownership,
        "problemSolving": row.problem_solving,
        "overallGrade": float(row.overall_grade),
        "overallFeedback": row.overall_feedback,
        "strengths": row.strengths,
        "improvementAreas": row.improvement_areas,
        "recommendations": row.recommendations,
        "categoryComments": row.category_comments or {},
        "status": row.status,
        "submittedAt": row.submitted_at.isoformat() if row.submitted_at else None,
        "lastEditedAt": row.last_edited_at.isoformat() if row.last_edited_at else None,
        "lastEditReason": row.last_edit_reason,
    }


def _serialize_eval(row: PerformanceEvaluation, *, include_audit: bool = False) -> dict[str, Any]:
    emp = row.employee
    proj = row.project
    mgr = row.manager
    data = {
        "id": str(row.id),
        "employeeId": emp.employee_code if emp else None,
        "employeeUuid": str(row.employee_id),
        "employeeName": emp.full_name if emp else None,
        "projectId": proj.legacy_id if proj else None,
        "projectUuid": str(row.project_id),
        "projectName": proj.name if proj else None,
        "projectStatus": proj.project_status_raw if proj else None,
        "projectCompletedDate": (proj.project_actual_closure_date or proj.end_date).isoformat() if proj and (proj.project_actual_closure_date or proj.end_date) else None,
        "managerId": mgr.employee_code if mgr else None,
        "managerUuid": str(row.manager_id),
        "managerName": mgr.full_name if mgr else None,
        "technicalSkills": row.technical_skills,
        "productivity": row.productivity,
        "qualityOfWork": row.quality_of_work,
        "communication": row.communication,
        "teamwork": row.teamwork,
        "ownership": row.ownership,
        "problemSolving": row.problem_solving,
        "overallGrade": float(row.overall_grade),
        "overallFeedback": row.overall_feedback,
        "strengths": row.strengths,
        "improvementAreas": row.improvement_areas,
        "recommendations": row.recommendations,
        "categoryComments": row.category_comments or {},
        "status": row.status,
        "submittedAt": row.submitted_at.isoformat() if row.submitted_at else None,
        "lastEditedAt": row.last_edited_at.isoformat() if row.last_edited_at else None,
        "lastEditedBy": row.last_edited_by.email if row.last_edited_by else None,
        "lastEditReason": row.last_edit_reason,
        "submittedBy": row.submitted_by.email if row.submitted_by else None,
    }
    if include_audit:
        data["auditHistory"] = [
            {
                "id": str(a.id),
                "action": a.action,
                "previousValues": a.previous_values,
                "newValues": a.new_values,
                "reason": a.reason,
                "editedByEmail": a.edited_by_email,
                "createdAt": a.created_at.isoformat() if a.created_at else None,
            }
            for a in (row.audits or [])
        ]
    return data


def _manager_detail(emp: Employee | None) -> dict[str, Any] | None:
    if not emp:
        return None
    return {
        "employeeId": emp.employee_code,
        "employeeUuid": str(emp.id),
        "name": emp.full_name,
        "email": emp.official_email or emp.email,
        "designation": emp.designation.name if getattr(emp, "designation", None) else None,
        "managerRole": emp.manager_role.value if emp.manager_role else None,
        "workMode": emp.work_mode,
    }



def _norm_name_key(value: str | None) -> str:
    return " ".join((value or "").strip().lower().split())


def _build_project_lookup(projects: list[Project]) -> dict[str, Project]:
    out: dict[str, Project] = {}
    for p in projects:
        for key in (_norm_name_key(getattr(p, "name", None)), _norm_name_key(getattr(p, "legacy_id", None))):
            if key and key not in out:
                out[key] = p
    return out


def _resolve_project_cached(raw_name: str | None, lookup: dict[str, Project]) -> Project | None:
    key = _norm_name_key(raw_name)
    if not key:
        return None
    p = lookup.get(key)
    if p is not None:
        return p
    # conservative containment fallback (same spirit as directory import)
    matches = [proj for k, proj in lookup.items() if len(k) >= 6 and (k in key or key in k)]
    uniq = {str(m.id): m for m in matches}
    if len(uniq) == 1:
        return next(iter(uniq.values()))
    return None


def _bulk_manager_directory_stats(db: Session, managers: list[Employee]) -> dict[str, dict[str, Any]]:
    """Compute manager directory stats with bulk queries (no per-manager/per-employee N+1)."""
    t0 = time.perf_counter()
    if not managers:
        return {}

    manager_ids = [m.id for m in managers]
    manager_name_keys = {str(m.id): _normalize_person_name(m.full_name) for m in managers}
    manager_token_keys = {str(m.id): _name_tokens(m.full_name) for m in managers}

    # 1) Direct reports: single scan of employees that have any manager marker.
    # (Manager counts are small-ish; this avoids per-manager query explosion.)
    report_candidates = db.execute(
        select(Employee)
        .options(joinedload(Employee.designation), joinedload(Employee.location), joinedload(Employee.manager))
        .where(
            Employee.deleted_at.is_(None),
            or_(
                Employee.manager_id.in_(manager_ids),
                and_(Employee.manager_name.is_not(None), func.trim(Employee.manager_name) != ""),
            ),
        )
        .order_by(Employee.full_name.asc())
    ).scalars().unique().all()

    reports_by_manager: dict[str, list[Employee]] = {str(mid): [] for mid in manager_ids}
    for emp in report_candidates:
        # Fast FK match first.
        if emp.manager_id and str(emp.manager_id) in reports_by_manager:
            reports_by_manager[str(emp.manager_id)].append(emp)
            continue
        # Legacy name-based fallback (same matching rules as _employee_reports_to_manager).
        emp_mgr_name = _normalize_person_name(getattr(emp, "manager_name", None))
        emp_mgr_tokens = _name_tokens(getattr(emp, "manager_name", None))
        for mgr in managers:
            mid = str(mgr.id)
            mgr_name = manager_name_keys[mid]
            if not mgr_name:
                continue
            if emp_mgr_name == mgr_name:
                reports_by_manager[mid].append(emp)
                break
            if emp.manager_id is not None:
                continue
            mgr_tokens = manager_token_keys[mid]
            if emp_mgr_name and mgr_name and (mgr_name in emp_mgr_name or emp_mgr_name in mgr_name):
                # use the same conservative guard as _manager_name_matches
                shorter = mgr_tokens if len(mgr_tokens) <= len(emp_mgr_tokens) else emp_mgr_tokens
                if len(shorter) < 2:
                    shorter_compact = _name_compact(" ".join(shorter))
                    longer_compact = _name_compact(" ".join(mgr_tokens if shorter is emp_mgr_tokens else emp_mgr_tokens))
                    if len(shorter_compact) < 5 or shorter_compact not in longer_compact:
                        continue
                reports_by_manager[mid].append(emp)
                break
            # compact short-name case
            mgr_compact = _name_compact(mgr.full_name)
            emp_compact = _name_compact(getattr(emp, "manager_name", None))
            if mgr_compact and emp_compact and len(mgr_compact) >= 5 and (mgr_compact == emp_compact or mgr_compact in emp_compact or emp_compact in mgr_compact):
                reports_by_manager[mid].append(emp)
                break

    # de-dupe per manager
    for mid, emps in list(reports_by_manager.items()):
        seen: set[str] = set()
        deduped = []
        for e in emps:
            k = str(e.id)
            if k in seen:
                continue
            seen.add(k)
            deduped.append(e)
        reports_by_manager[mid] = deduped

    all_report_ids = {str(e.id) for emps in reports_by_manager.values() for e in emps}

    # 2) Bulk project history for all reportees.
    history_by_emp: dict[str, list[tuple[int, str | None, str | None]]] = {}
    project_ids: set[uuid.UUID] = set()
    if all_report_ids:
        from app.models import EmployeeProjectHistory
        # join not required; resolve by cached project lookup (avoids relationship lazy loads)
        for h in db.execute(
            select(EmployeeProjectHistory.employee_id, EmployeeProjectHistory.slot, EmployeeProjectHistory.project_id, EmployeeProjectHistory.project_name_snapshot, EmployeeProjectHistory.source_name_raw)
            .where(EmployeeProjectHistory.employee_id.in_([uuid.UUID(x) for x in all_report_ids]))
            .order_by(EmployeeProjectHistory.employee_id.asc(), EmployeeProjectHistory.slot.asc())
        ).all():
            emp_id = str(h.employee_id)
            history_by_emp.setdefault(emp_id, []).append((int(h.slot or 0), str(h.project_id) if h.project_id else None, (h.project_name_snapshot or h.source_name_raw or None)))
            if h.project_id:
                project_ids.add(h.project_id)

    # 3) Bulk load projects (only needed ones + names referenced by LOB/history fallback via single all-active lookup).
    # Use one active-project lookup to resolve names without scanning per row.
    projects = db.execute(
        select(Project).where(Project.deleted_at.is_(None)).options(lazyload("*"))
    ).scalars().all()
    project_by_id = {str(p.id): p for p in projects}
    project_lookup = _build_project_lookup(projects)

    # Preload headcount end dates once (fallback only for projects missing end_date).
    headcount_end_by_key: dict[str, Any] | None = {}
    try:
        from app.models import ProjectHeadcountRow
        for nm, ed in db.execute(select(ProjectHeadcountRow.project_name, ProjectHeadcountRow.end_date).where(ProjectHeadcountRow.end_date.is_not(None))).all():
            k = _norm_name_key(nm)
            if k and headcount_end_by_key is not None and k not in headcount_end_by_key and ed is not None:
                headcount_end_by_key[k] = ed
    except Exception:
        # Non-fatal; fall back to legacy per-project lookup behavior.
        headcount_end_by_key = None

    # 4) Bulk evaluations for all these managers.
    eval_rows = db.execute(select(PerformanceEvaluation).where(PerformanceEvaluation.manager_id.in_(manager_ids))).scalars().all()
    eval_by_manager_pair: dict[str, dict[tuple[str, str], PerformanceEvaluation]] = {str(mid): {} for mid in manager_ids}
    for ev in eval_rows:
        eval_by_manager_pair.setdefault(str(ev.manager_id), {})[(str(ev.employee_id), str(ev.project_id))] = ev

    # 5) Compute stats in memory.
    out: dict[str, dict[str, Any]] = {}
    for mgr in managers:
        mid = str(mgr.id)
        by_emp: dict[str, dict[str, Any]] = {}
        by_proj: dict[str, dict[str, Any]] = {}
        eval_by_pair = eval_by_manager_pair.get(mid, {})

        direct_reports = reports_by_manager.get(mid, [])
        # include direct reports even when no project mapping
        for emp in direct_reports:
            by_emp.setdefault(str(emp.id), {"pending": 0, "graded": 0})

        for emp in direct_reports:
            emp_key = str(emp.id)
            seen_proj: set[str] = set()
            # history slots
            for _slot, pid, pname in history_by_emp.get(emp_key, []):
                proj = project_by_id.get(pid) if pid else None
                if proj is None:
                    proj = _resolve_project_cached(pname, project_lookup)
                if not proj or str(proj.id) in seen_proj:
                    continue
                seen_proj.add(str(proj.id))
                proj_key = str(proj.id)
                ev = eval_by_pair.get((emp_key, proj_key))
                window = _grading_window(proj, headcount_end_by_key=headcount_end_by_key)
                if proj_key not in by_proj:
                    by_proj[proj_key] = {
                        "projectId": proj.legacy_id,
                        "projectUuid": proj_key,
                        "projectName": proj.name,
                        "projectStatusRaw": proj.project_status_raw,
                        "lifecycleStatus": proj.lifecycle_status.value if proj.lifecycle_status else None,
                        "completed": _is_project_completed(proj),
                        "completionDate": (proj.project_actual_closure_date or proj.end_date).isoformat() if (proj.project_actual_closure_date or proj.end_date) else None,
                        "employeeCount": 0,
                        "pendingCount": 0,
                        "gradedCount": 0,
                        "_employeeIds": set(),
                        **window,
                    }
                by_proj[proj_key]["_employeeIds"].add(emp_key)
                if window["canGradeNow"] or ev:
                    if ev:
                        by_emp[emp_key]["graded"] += 1
                        by_proj[proj_key]["gradedCount"] += 1
                    elif window["canGradeNow"]:
                        by_emp[emp_key]["pending"] += 1
                        by_proj[proj_key]["pendingCount"] += 1
            # current LOB project
            lob_name = (getattr(emp, "lob", None) or "").strip()
            if lob_name:
                proj = _resolve_project_cached(lob_name, project_lookup)
                if proj and str(proj.id) not in seen_proj:
                    proj_key = str(proj.id)
                    seen_proj.add(proj_key)
                    ev = eval_by_pair.get((emp_key, proj_key))
                    window = _grading_window(proj, headcount_end_by_key=headcount_end_by_key)
                    if proj_key not in by_proj:
                        by_proj[proj_key] = {
                            "projectId": proj.legacy_id,
                            "projectUuid": proj_key,
                            "projectName": proj.name,
                            "projectStatusRaw": proj.project_status_raw,
                            "lifecycleStatus": proj.lifecycle_status.value if proj.lifecycle_status else None,
                            "completed": _is_project_completed(proj),
                            "completionDate": (proj.project_actual_closure_date or proj.end_date).isoformat() if (proj.project_actual_closure_date or proj.end_date) else None,
                            "employeeCount": 0,
                            "pendingCount": 0,
                            "gradedCount": 0,
                            "_employeeIds": set(),
                            **window,
                        }
                    by_proj[proj_key]["_employeeIds"].add(emp_key)
                    if window["canGradeNow"] or ev:
                        if ev:
                            by_emp[emp_key]["graded"] += 1
                            by_proj[proj_key]["gradedCount"] += 1
                        elif window["canGradeNow"]:
                            by_emp[emp_key]["pending"] += 1
                            by_proj[proj_key]["pendingCount"] += 1

        projects_out = []
        for p in by_proj.values():
            p["employeeCount"] = len(p.pop("_employeeIds", set()))
            projects_out.append(p)
        projects_out.sort(key=lambda p: (not p["completed"], (p["projectName"] or "").lower()))

        employees_graded = sum(1 for v in by_emp.values() if v["graded"] > 0 and v["pending"] == 0)
        employees_pending = max(len(by_emp) - employees_graded, 0)
        out[mid] = {
            "manager": _manager_detail(mgr),
            "totalEmployees": len(by_emp),
            "totalProjects": len(projects_out),
            "pendingEmployees": employees_pending,
            "gradedEmployees": employees_graded,
            "projects": projects_out,
            "_employeeStatus": {k: dict(v) for k, v in by_emp.items()},
        }

    log.info("evaluations.manager_directory.bulk_stats managers=%s reports=%s duration_ms=%s", len(managers), len(all_report_ids), round((time.perf_counter()-t0)*1000,2))
    return out


def _manager_directory_stats(db: Session, manager: Employee) -> dict[str, Any]:
    """Single-manager wrapper (kept for compatibility)."""
    return _bulk_manager_directory_stats(db, [manager]).get(str(manager.id), {
        "manager": _manager_detail(manager),
        "totalEmployees": 0, "totalProjects": 0, "pendingEmployees": 0, "gradedEmployees": 0,
        "projects": [], "_employeeStatus": {},
    })


@router.get("/admin/manager-directory")
def admin_manager_directory(
    search: str | None = None,
    project: str | None = None,
    designation: str | None = None,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("evaluations.read")),
):
    """Superuser landing: manager cards/table from workforce/support-staff records with grading KPIs."""
    t0 = time.perf_counter()
    if not _is_superuser(current):
        raise HTTPException(status_code=403, detail="Superuser access required")

    # Reuse workforce manager source (support-system/workforce records).
    managers_payload = list_workforce_managers(db=db, current=current)["data"]
    # Resolve to Employee rows
    manager_ids = []
    for m in managers_payload:
        if m and m.get("employeeUuid"):
            try:
                manager_ids.append(uuid.UUID(str(m["employeeUuid"])))
            except Exception:
                pass
    mgr_rows = []
    if manager_ids:
        mgr_rows = db.execute(
            select(Employee).options(joinedload(Employee.designation)).where(Employee.id.in_(manager_ids), Employee.deleted_at.is_(None))
        ).scalars().all()
    # preserve order from payload
    by_id = {str(e.id): e for e in mgr_rows}
    ordered = [by_id[str(m["employeeUuid"])] for m in managers_payload if m and str(m.get("employeeUuid")) in by_id]

    # Safety net: if no support-staff/manager-role markers exist yet, derive managers from actual reporting relationships.
    if not ordered:
        fallback_ids = db.execute(
            select(Employee.manager_id).where(Employee.deleted_at.is_(None), Employee.manager_id.is_not(None)).distinct()
        ).scalars().all()
        if fallback_ids:
            ordered = db.execute(
                select(Employee).options(joinedload(Employee.designation)).where(Employee.id.in_(fallback_ids), Employee.deleted_at.is_(None)).order_by(Employee.full_name.asc())
            ).scalars().all()

    # Bulk compute (avoids N+1 per manager / per employee).
    stats_by_id = _bulk_manager_directory_stats(db, ordered)

    out = []
    unique_pending_ids: set[str] = set()
    unique_graded_ids: set[str] = set()
    for mgr in ordered:
        stats = stats_by_id.get(str(mgr.id)) or _manager_directory_stats(db, mgr)
        row = {
            **(stats["manager"] or {}),
            "totalEmployees": stats["totalEmployees"],
            "totalProjects": stats["totalProjects"],
            "pendingEmployees": stats["pendingEmployees"],
            "gradedEmployees": stats["gradedEmployees"],
            "projects": stats["projects"],
        }
        out.append(row)
        for k, st in (stats.get("_employeeStatus") or {}).items():
            if (st.get("pending") or 0) > 0:
                unique_pending_ids.add(k)
            elif (st.get("graded") or 0) > 0:
                unique_graded_ids.add(k)
    # An employee pending in any scope is not fully graded.
    unique_graded_ids -= unique_pending_ids

    # filters
    q = (search or "").strip().lower()
    proj_q = (project or "").strip().lower()
    des_q = (designation or "").strip().lower()
    def _match(r: dict[str, Any]) -> bool:
        if q:
            hay = f"{r.get('name','')} {r.get('employeeId','')} {r.get('email','')}".lower()
            if q not in hay:
                return False
        if des_q and des_q not in str(r.get("designation") or "").lower():
            return False
        if proj_q:
            if not any(proj_q in str(p.get('projectName') or '').lower() or proj_q == str(p.get('projectId') or '').lower() for p in (r.get('projects') or [])):
                return False
        return True
    filtered = [r for r in out if _match(r)]

    # filter options for UI
    all_designations = sorted({str(r.get("designation") or "") for r in out if r.get("designation")})
    all_projects = {}
    for r in out:
        for p in (r.get("projects") or []):
            pid = str(p.get("projectId") or "")
            pname = str(p.get("projectName") or "")
            if pid:
                all_projects[pid] = pname
    project_options = [{"id": pid, "name": name} for pid, name in sorted(all_projects.items(), key=lambda x: (x[1] or "").lower())]

    # Simple/clear total: all employees in Workforce Dump (not deleted).
    total_workforce_employees = db.execute(
        select(func.count()).select_from(Employee).where(Employee.deleted_at.is_(None))
    ).scalar() or 0

    total_employees = int(total_workforce_employees)
    graded_employees = len(unique_graded_ids)
    # Simple math: every employee is either graded or pending grading.
    pending_employees = max(total_employees - graded_employees, 0)

    payload = {
        "data": filtered,
        "total": len(filtered),
        "summary": {
            "totalManagers": len(filtered),
            "totalEmployees": total_employees,
            "pendingEmployees": pending_employees,
            "gradedEmployees": graded_employees,
        },
        "filters": {"designations": all_designations, "projects": project_options},
    }
    log.info("evaluations.admin_manager_directory managers=%s filtered=%s duration_ms=%s", len(ordered), len(filtered), round((time.perf_counter()-t0)*1000,2))
    return payload

@router.get("/workforce-managers")
def list_workforce_managers(
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("evaluations.read")),
):
    """Manager details sourced from workforce/support-system employee records.

    Includes: employees with manager_role, employees referenced as manager_id,
    employees with manager designations, and support-staff 'Manager' LOB records.
    """
    from app.models import Designation

    referenced_ids = db.execute(
        select(Employee.manager_id).where(Employee.deleted_at.is_(None), Employee.manager_id.is_not(None)).distinct()
    ).scalars().all()

    # Pull candidate employees from workforce records (support system source of truth).
    conds = [
        Employee.manager_role.is_not(None),
        func.lower(func.trim(func.coalesce(Designation.name, ""))).like("%manager%"),
        func.lower(func.trim(func.coalesce(Employee.lob, ""))) == "manager",
        func.lower(func.trim(func.coalesce(Employee.employment_category, ""))) == "manager",
    ]
    if referenced_ids:
        conds.append(Employee.id.in_(referenced_ids))

    candidates = db.execute(
        select(Employee)
        .options(joinedload(Employee.designation))
        .outerjoin(Designation, Employee.designation_id == Designation.id)
        .where(Employee.deleted_at.is_(None), or_(*conds))
        .order_by(Employee.full_name.asc())
    ).scalars().unique().all()

    by_id: dict[str, Employee] = {str(e.id): e for e in candidates}

    # Safety net: include any referenced manager IDs not matched by filters above.
    missing_ref_ids = [mid for mid in referenced_ids if str(mid) not in by_id]
    if missing_ref_ids:
        ref_rows = db.execute(
            select(Employee).options(joinedload(Employee.designation)).where(Employee.id.in_(missing_ref_ids), Employee.deleted_at.is_(None))
        ).scalars().all()
        for e in ref_rows:
            by_id[str(e.id)] = e

    rows = sorted(by_id.values(), key=lambda e: ((e.full_name or "").lower(), (e.employee_code or "")))
    return {"data": [_manager_detail(e) for e in rows if e]}


@router.post("/manager/sync-directory-projects")
def sync_manager_directory_projects(
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_superuser()),
):
    """Explicitly create missing Workforce Dump projects (never triggered by GET).

    Materializes directory projects referenced by employee Current Project (lob)
    and Project 1-5 history snapshots using atomic INSERT ... ON CONFLICT
    handling, so concurrent syncs cannot create duplicates on
    ``uq_projects_legacy_id``.
    """
    from app.models import EmployeeProjectHistory

    try:
        lob_names = db.execute(
            select(Employee.lob).where(Employee.deleted_at.is_(None), Employee.lob.is_not(None))
        ).scalars().all()
        history_names = db.execute(
            select(EmployeeProjectHistory.project_name_snapshot, EmployeeProjectHistory.source_name_raw)
        ).all()
        names: list[str | None] = [n for n in lob_names if n]
        names.extend(n for row in history_names for n in row if n)
    except OperationalError as exc:
        db.rollback()
        raise HTTPException(status_code=503, detail="Unable to read directory project names due to a database timeout.") from exc

    try:
        result = sync_directory_projects(names)
    except OperationalError as exc:
        raise HTTPException(status_code=503, detail="Directory project synchronization timed out; please retry.") from exc

    try:
        touch_sync_state(db)
        db.commit()
    except OperationalError as exc:
        db.rollback()
        log.warning("sync_manager_directory_projects sync-state update failed: %s", exc)
    return result


@router.get("/manager/employees")
def manager_employee_directory(
    search: str | None = None,
    projectId: str | None = None,
    designation: str | None = None,
    gradingStatus: str | None = Query(None, description="not_started|pending|submitted|superuser_edited"),
    managerEmployeeId: str | None = Query(None, description="Superuser only: inspect a workforce manager scope"),
    page: int = Query(1, ge=1),
    pageSize: int = Query(25, ge=1, le=500),
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("evaluations.read")),
):
    # Superadmin/superuser default: see ALL workforce managers + their employees/projects.
    # They can optionally select a specific manager via managerEmployeeId.
    try:
        return _manager_employee_directory_read(
            search=search,
            projectId=projectId,
            designation=designation,
            gradingStatus=gradingStatus,
            managerEmployeeId=managerEmployeeId,
            page=page,
            pageSize=pageSize,
            db=db,
            current=current,
        )
    except OperationalError as exc:
        # Never leave the request session in a failed transaction state.
        db.rollback()
        log.warning("manager_employee_directory database lock/timeout: %s", exc)
        raise HTTPException(status_code=503, detail="Employee directory is temporarily unavailable due to a database timeout.") from exc


def _manager_employee_directory_read(
    *,
    search: str | None,
    projectId: str | None,
    designation: str | None,
    gradingStatus: str | None,
    managerEmployeeId: str | None,
    page: int,
    pageSize: int,
    db: Session,
    current: CurrentUser,
) -> dict[str, Any]:
    """Strictly read-only implementation of the manager employee directory."""
    # Superadmin/superuser default: see ALL workforce managers + their employees/projects.
    # They can optionally select a specific manager via managerEmployeeId.
    if _is_superuser(current) and not managerEmployeeId:
        manager = None
        is_super_all = True
    else:
        manager = _require_manager_employee(db, current, allow_superuser_without_employee=True, manager_employee_code=managerEmployeeId)
        is_super_all = False

    # Batch-load the project register and headcount end dates once per request.
    index = load_directory_project_index(db)
    headcount_end_by_key = load_headcount_end_dates(db)

    if is_super_all:
        direct_reports = db.execute(
            select(Employee)
            .options(joinedload(Employee.designation), joinedload(Employee.location), joinedload(Employee.manager))
            .where(
                Employee.deleted_at.is_(None),
                or_(
                    Employee.manager_id.is_not(None),
                    and_(Employee.manager_name.is_not(None), func.trim(Employee.manager_name) != ""),
                ),
            )
            .order_by(Employee.full_name.asc())
        ).scalars().all()
        history_by_emp = _history_by_employee(db, [e.id for e in direct_reports])
        pairs = _pairs_from_direct_reports(direct_reports, index=index, history_by_emp=history_by_emp)
        eval_rows = db.execute(select(PerformanceEvaluation)).scalars().all()
        eval_by_pair = {(str(e.employee_id), str(e.project_id), str(e.manager_id)): e for e in eval_rows}
        eval_by_emp_project = {(str(e.employee_id), str(e.project_id)): e for e in eval_rows}
        manager_payload = {
            "employeeId": None,
            "employeeUuid": None,
            "name": "All Managers",
            "email": current.email,
            "designation": "Superuser",
            "managerRole": "SUPERUSER",
            "workMode": None,
        }
    else:
        if manager is None:
            # Non-superuser/no-resolved manager should not reach here, but keep safe.
            return {
                "data": [],
                "total": 0,
                "page": page,
                "pageSize": pageSize,
                "filters": {"projects": [], "designations": []},
                "manager": {"employeeId": None, "employeeUuid": None, "name": current.full_name, "email": current.email, "designation": None, "managerRole": "SUPERUSER", "workMode": None},
            }
        direct_reports = _direct_reports_for_manager(db, manager)
        history_by_emp = _history_by_employee(db, [e.id for e in direct_reports])
        pairs = _pairs_from_direct_reports(direct_reports, index=index, history_by_emp=history_by_emp)
        eval_rows = db.execute(
            select(PerformanceEvaluation).where(PerformanceEvaluation.manager_id == manager.id)
        ).scalars().all()
        eval_by_pair = {(str(e.employee_id), str(e.project_id)): e for e in eval_rows}
        eval_by_emp_project = {}
        manager_payload = _manager_detail(manager)

    # group by employee
    by_emp: dict[str, dict[str, Any]] = {}
    for pair in pairs:
        emp: Employee = pair["employee"]
        proj: Project = pair["project"]
        key = str(emp.id)
        if key not in by_emp:
            by_emp[key] = {
                "employee": emp,
                "projects": [],
                "completedCount": 0,
                "submittedCount": 0,
                "pendingCount": 0,
            }
        completed = _is_project_completed(proj)
        window = _grading_window(proj, headcount_end_by_key=headcount_end_by_key)
        if is_super_all:
            ev = eval_by_pair.get((str(emp.id), str(proj.id), str(emp.manager_id or ""))) or eval_by_emp_project.get((str(emp.id), str(proj.id)))
        else:
            ev = eval_by_pair.get((str(emp.id), str(proj.id)))
        status = "NOT_STARTED"
        if ev:
            status = ev.status
        elif window["canGradeNow"]:
            status = "PENDING"
        if window["canGradeNow"] or ev:
            by_emp[key]["completedCount"] += 1
            if ev:
                by_emp[key]["submittedCount"] += 1
            elif window["canGradeNow"]:
                by_emp[key]["pendingCount"] += 1
        can_grade = bool((not is_super_all) and manager is not None and (window["canGradeNow"] or _is_superuser(current)) and ev is None)
        by_emp[key]["projects"].append({
            "projectId": proj.legacy_id,
            "projectUuid": str(proj.id),
            "projectName": proj.name,
            "projectStatusRaw": proj.project_status_raw,
            "lifecycleStatus": proj.lifecycle_status.value if proj.lifecycle_status else None,
            "completed": completed,
            "projectEndDate": window["projectEndDate"],
            "gradingOpensOn": window["gradingOpensOn"],
            "gradingClosesOn": window["gradingClosesOn"],
            "gradingWindowStatus": window["gradingWindowStatus"],
            "gradingWindowLabel": window["gradingWindowLabel"],
            "gradingWindowReason": window["gradingWindowReason"],
            "completionDate": (proj.project_actual_closure_date or proj.end_date).isoformat() if (proj.project_actual_closure_date or proj.end_date) else None,
            "gradingStatus": status,
            "evaluationId": str(ev.id) if ev else None,
            "canGrade": can_grade,
            "evaluation": _serialize_eval(ev) if ev else None,
        })

    # Include direct reports even if no manager-authorized project pair exists.
    # Employee Directory / Workforce Dump is source of truth: include manager_id matches and manager_name matches.
    for emp in direct_reports:
        key = str(emp.id)
        if key not in by_emp:
            by_emp[key] = {"employee": emp, "projects": [], "completedCount": 0, "submittedCount": 0, "pendingCount": 0}

    # Batch fallback: active current project assignments for employees missing directory Current Project (lob).
    # Resolve project names through the request index instead of joinedloading Project's
    # eager relationships (which would re-introduce an N+1 query storm).
    missing_lob_emp_ids = [item["employee"].id for item in by_emp.values() if not ((getattr(item["employee"], "lob", None) or "").strip())]
    active_assignments_by_emp: dict[str, list[ProjectAssignment]] = {}
    if missing_lob_emp_ids:
        active_rows = db.execute(
            select(ProjectAssignment)
            .where(
                ProjectAssignment.employee_id.in_(missing_lob_emp_ids),
                ProjectAssignment.deleted_at.is_(None),
                ProjectAssignment.end_date.is_(None),
            )
            .order_by(ProjectAssignment.is_primary.desc(), ProjectAssignment.start_date.desc())
        ).scalars().all()
        for a in active_rows:
            active_assignments_by_emp.setdefault(str(a.employee_id), []).append(a)

    # Precompute assignment/history link sets once for manager authorization checks.
    assignment_pairs: set[tuple[str, str]] = set()
    if not is_super_all and manager is not None:
        scope_emp_ids = [item["employee"].id for item in by_emp.values()]
        if scope_emp_ids:
            assignment_pairs = {
                (str(emp_id), str(proj_id))
                for emp_id, proj_id in db.execute(
                    select(ProjectAssignment.employee_id, ProjectAssignment.project_id).where(
                        ProjectAssignment.employee_id.in_(scope_emp_ids),
                        ProjectAssignment.deleted_at.is_(None),
                    )
                ).all()
            }
    history_pairs = {
        (emp_key, project_id)
        for emp_key, rows in history_by_emp.items()
        for _slot, project_id, _name in rows
        if project_id
    }

    # Fallback: include employee's current Workforce Dump project (lob) when missing from
    # strict manager-authorized project pairs, so grading dialog is not empty for real assignments.
    # Read-only: unresolved names are ignored here; use the explicit sync endpoint to create them.
    for item in by_emp.values():
        emp = item["employee"]
        lob_name = (getattr(emp, "lob", None) or "").strip()
        if not lob_name:
            continue
        proj = index.get(lob_name)
        if not proj:
            continue
        if any(str(p.get("projectUuid")) == str(proj.id) for p in item["projects"]):
            continue
        # Only include employees in scope; manager authorization is enforced by direct-report relation.
        if not is_super_all:
            if manager is None or not _employee_reports_to_manager(emp, manager):
                continue
        completed = _is_project_completed(proj)
        window = _grading_window(proj, headcount_end_by_key=headcount_end_by_key)
        if is_super_all:
            ev = eval_by_pair.get((str(emp.id), str(proj.id), str(emp.manager_id or ""))) or eval_by_emp_project.get((str(emp.id), str(proj.id)))
        else:
            ev = eval_by_pair.get((str(emp.id), str(proj.id)))
        status = "NOT_STARTED"
        if ev:
            status = ev.status
        elif window["canGradeNow"]:
            status = "PENDING"
        if window["canGradeNow"] or ev:
            item["completedCount"] += 1
            if ev:
                item["submittedCount"] += 1
            elif window["canGradeNow"]:
                item["pendingCount"] += 1
        can_grade = bool((not is_super_all) and manager is not None and (window["canGradeNow"] or _is_superuser(current)) and ev is None and _manager_can_grade_pair(
            db, manager=manager, employee=emp, project=proj,
            assignment_pairs=assignment_pairs, history_pairs=history_pairs,
        ))
        item["projects"].append({
            "projectId": proj.legacy_id,
            "projectUuid": str(proj.id),
            "projectName": proj.name,
            "projectStatusRaw": proj.project_status_raw,
            "lifecycleStatus": proj.lifecycle_status.value if proj.lifecycle_status else None,
            "completed": completed,
            "projectEndDate": window["projectEndDate"],
            "gradingOpensOn": window["gradingOpensOn"],
            "gradingClosesOn": window["gradingClosesOn"],
            "gradingWindowStatus": window["gradingWindowStatus"],
            "gradingWindowLabel": window["gradingWindowLabel"],
            "gradingWindowReason": window["gradingWindowReason"],
            "completionDate": (proj.project_actual_closure_date or proj.end_date).isoformat() if (proj.project_actual_closure_date or proj.end_date) else None,
            "gradingStatus": status,
            "evaluationId": str(ev.id) if ev else None,
            "canGrade": can_grade,
            "evaluation": _serialize_eval(ev) if ev else None,
        })

    filter_project_name_norm = ""
    if projectId:
        _fp = index.by_legacy_id.get(normalize_directory_name(projectId))
        if _fp is not None:
            filter_project_name_norm = _norm_name_key(_fp.name)

    rows = []
    for item in by_emp.values():
        emp: Employee = item["employee"]
        projects = sorted(item["projects"], key=lambda p: (not p["completed"], p["projectName"] or ""))
        if designation and (emp.designation.name if emp.designation else "") != designation:
            continue
        if search:
            s_term = search.strip().lower()
            hay = f"{emp.employee_code} {emp.full_name} {emp.source_employee_id or ''}".lower()
            if s_term not in hay:
                continue
        # overall status for directory row
        pending = item["pendingCount"]
        submitted = item["submittedCount"]
        def _ev_for(p):
            if is_super_all:
                return (
                    eval_by_pair.get((str(emp.id), p["projectUuid"], str(emp.manager_id) if emp.manager_id else ""))
                    or (eval_by_emp_project.get((str(emp.id), p["projectUuid"])) if 'eval_by_emp_project' in locals() else None)
                )
            return eval_by_pair.get((str(emp.id), p["projectUuid"]))
        any_super = any((_ev_for(p) and _ev_for(p).status == "SUPERUSER_EDITED") for p in projects)
        if submitted == 0 and pending == 0:
            overall = "NOT_STARTED"
        elif pending > 0:
            overall = "PENDING"
        elif any_super:
            overall = "SUPERUSER_EDITED"
        else:
            overall = "SUBMITTED"
        if gradingStatus:
            wanted = gradingStatus.strip().upper()
            if overall != wanted:
                continue
        # project-history slot ordering (1..5) for consolidated grading table
        slot_project_ids = {
            slot: project_id
            for slot, project_id, _name in history_by_emp.get(str(emp.id), [])
            if project_id
        }
        # order projects by history slot first, then others
        def _slot_index(p: dict) -> int:
            for slot, pid in slot_project_ids.items():
                if p["projectUuid"] == pid:
                    return slot
            return 999
        projects_ordered = sorted(projects, key=lambda p: (_slot_index(p), not p["completed"], p["projectName"] or ""))

        # Current Project: Employee Directory / Workforce Dump source of truth.
        # Use employees.lob (Current Project) first. Fall back only to active
        # (not historical) project assignments when directory field is blank.
        current_project = (getattr(emp, "lob", None) or "").strip() or None
        if not current_project:
            active_names: list[str] = []
            seen_names: set[str] = set()
            for a in active_assignments_by_emp.get(str(emp.id), []):
                linked = index.by_id.get(str(a.project_id))
                nm = (linked.name if linked else "").strip()
                if not nm:
                    continue
                k = nm.lower()
                if k in seen_names:
                    continue
                seen_names.add(k)
                active_names.append(nm)
            if active_names:
                current_project = ", ".join(active_names)

        # Project filter: match grading project pair OR the employee's actual current project (directory).
        if projectId:
            matches_pair = any(p["projectId"] == projectId for p in projects)
            matches_current = False
            if not matches_pair and current_project and filter_project_name_norm:
                cur_norm = " ".join(current_project.strip().lower().split())
                matches_current = (cur_norm == filter_project_name_norm) or (
                    filter_project_name_norm in {p.strip().lower() for p in current_project.split(",") if p.strip()}
                )
            if not (matches_pair or matches_current):
                continue

        rows.append({
            "sNo": 0,
            "employeeId": emp.employee_code,
            "employeeUuid": str(emp.id),
            "employeeName": emp.full_name,
            "currentProject": current_project,
            "designation": emp.designation.name if emp.designation else "",
            "role": emp.employment_category or (emp.employment_type.value if emp.employment_type else ""),
            "workMode": emp.work_mode or "",
            "workLocation": emp.location_name or emp.normalized_location or (emp.location.name if emp.location else ""),
            "officialEmail": emp.official_email or emp.email,
            "startDate": emp.joined_on.isoformat() if emp.joined_on else None,
            "endDate": emp.last_working_day.isoformat() if getattr(emp, "last_working_day", None) else (emp.employment_end_date.isoformat() if getattr(emp, "employment_end_date", None) else None),
            "sapStatus": getattr(emp, "sap_status", None) or emp.notice_status,
            "language": emp.language or getattr(emp, "tech_language", None),
            "opsComments": emp.ops_comments or emp.comments,
            "manager": emp.manager.full_name if emp.manager else (emp.manager_name or ""),
            "projectStatus": "Pending Grading" if pending > 0 else ("Graded" if submitted > 0 else "No Completed Project"),
            "gradingStatus": overall,
            "completedProjectCount": item["completedCount"],
            "submittedCount": submitted,
            "pendingCount": pending,
            "projects": projects_ordered,
            "projectHistorySlots": {str(slot): pid for slot, pid in slot_project_ids.items()},
        })

    rows.sort(key=lambda r: (r["gradingStatus"] != "PENDING", r["employeeName"] or ""))
    total = len(rows)
    start = (page - 1) * pageSize
    paged = rows[start:start + pageSize]
    for i, r in enumerate(paged, start=start + 1):
        r["sNo"] = i

    # filter options
    all_designations = sorted({(p["employee"].designation.name if p["employee"].designation else "") for p in pairs if (p["employee"].designation and p["employee"].designation.name)})
    all_projects = sorted({(p["project"].legacy_id, p["project"].name) for p in pairs}, key=lambda x: x[1] or "")
    return {
        "data": paged,
        "total": total,
        "page": page,
        "pageSize": pageSize,
        "filters": {
            "projects": [{"id": pid, "name": name} for pid, name in all_projects],
            "designations": all_designations,
        },
        "manager": manager_payload,
        "scope": "all_managers" if is_super_all else "manager",
    }


@router.get("/manager/employees/{employee_code}/projects")
def manager_employee_projects(
    employee_code: str,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("evaluations.read")),
):
    manager = _require_manager_employee(db, current, allow_superuser_without_employee=True)
    if manager is None:
        raise HTTPException(status_code=404, detail="Employee not found")
    emp = db.execute(
        select(Employee).options(joinedload(Employee.designation), joinedload(Employee.location), joinedload(Employee.manager))
        .where(Employee.employee_code == employee_code, Employee.deleted_at.is_(None))
    ).scalar_one_or_none()
    if not emp or not _employee_reports_to_manager(emp, manager):
        raise HTTPException(status_code=404, detail="Employee not found")
    index = load_directory_project_index(db)
    headcount_end_by_key = load_headcount_end_dates(db)
    direct_reports = _direct_reports_for_manager(db, manager)
    history_by_emp = _history_by_employee(db, [e.id for e in direct_reports])
    pairs = _pairs_from_direct_reports(direct_reports, index=index, history_by_emp=history_by_emp)
    eval_rows = db.execute(select(PerformanceEvaluation).where(PerformanceEvaluation.manager_id == manager.id, PerformanceEvaluation.employee_id == emp.id)).scalars().all()
    by_project = {str(r.project_id): r for r in eval_rows}
    out = []
    seen = set()
    for pair in pairs:
        if pair["employee"].id != emp.id:
            continue
        proj: Project = pair["project"]
        if str(proj.id) in seen:
            continue
        seen.add(str(proj.id))
        ev = by_project.get(str(proj.id))
        completed = _is_project_completed(proj)
        window = _grading_window(proj, headcount_end_by_key=headcount_end_by_key)
        out.append({
            "projectId": proj.legacy_id,
            "projectUuid": str(proj.id),
            "projectName": proj.name,
            "projectStatusRaw": proj.project_status_raw,
            "completed": completed,
            "projectEndDate": window["projectEndDate"],
            "gradingOpensOn": window["gradingOpensOn"],
            "gradingClosesOn": window["gradingClosesOn"],
            "gradingWindowStatus": window["gradingWindowStatus"],
            "gradingWindowLabel": window["gradingWindowLabel"],
            "gradingWindowReason": window["gradingWindowReason"],
            "completionDate": (proj.project_actual_closure_date or proj.end_date).isoformat() if (proj.project_actual_closure_date or proj.end_date) else None,
            "canGrade": bool((window["canGradeNow"] or _is_superuser(current)) and ev is None and _manager_can_grade_pair(db, manager=manager, employee=emp, project=proj)),
            "evaluation": _serialize_eval(ev) if ev else None,
        })
    # Fallback: include current Workforce Dump project (lob) when missing from strict pairs.
    # Read-only; missing projects are created only via explicit sync.
    lob_norm = _norm_text(getattr(emp, "lob", None))
    if lob_norm and not any(_norm_text(p.get("projectName")) == lob_norm or _norm_text(p.get("projectId")) == lob_norm for p in out):
        match = index.get(lob_norm)
        if match and str(match.id) not in seen:
            ev = by_project.get(str(match.id))
            completed = _is_project_completed(match)
            window = _grading_window(match, headcount_end_by_key=headcount_end_by_key)
            out.append({
                "projectId": match.legacy_id,
                "projectUuid": str(match.id),
                "projectName": match.name,
                "projectStatusRaw": match.project_status_raw,
                "completed": completed,
                "projectEndDate": window["projectEndDate"],
                "gradingOpensOn": window["gradingOpensOn"],
                "gradingClosesOn": window["gradingClosesOn"],
                "gradingWindowStatus": window["gradingWindowStatus"],
                "gradingWindowLabel": window["gradingWindowLabel"],
                "gradingWindowReason": window["gradingWindowReason"],
                "completionDate": (match.project_actual_closure_date or match.end_date).isoformat() if (match.project_actual_closure_date or match.end_date) else None,
                "canGrade": bool((window["canGradeNow"] or _is_superuser(current)) and ev is None and _manager_can_grade_pair(db, manager=manager, employee=emp, project=match)),
                "evaluation": _serialize_eval(ev) if ev else None,
            })
    out.sort(key=lambda x: (0 if x.get("gradingWindowStatus") == "OPEN" else 1, not x.get("completed", False), x.get("projectName") or ""))
    return {"data": out, "employee": {"employeeId": emp.employee_code, "name": emp.full_name}}


@router.post("/manager/submit")
def submit_evaluation(
    payload: EvaluationIn,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("evaluations.write")),
):
    manager = _require_manager_employee(
        db,
        current,
        manager_employee_code=payload.managerEmployeeId if _is_superuser(current) else None,
    )
    if manager is None:
        raise HTTPException(status_code=403, detail="Manager employee identity required for this action")
    if not payload.confirmSubmitted:
        raise HTTPException(status_code=400, detail="Submission confirmation is required")

    emp = db.execute(select(Employee).where(Employee.employee_code == payload.employeeId, Employee.deleted_at.is_(None))).scalar_one_or_none()
    proj = db.execute(select(Project).where(Project.legacy_id == payload.projectId, Project.deleted_at.is_(None))).scalar_one_or_none()
    if not emp or not proj:
        raise HTTPException(status_code=404, detail="Employee or project not found")

    if not _manager_can_grade_pair(db, manager=manager, employee=emp, project=proj):
        raise HTTPException(status_code=403, detail="You are not authorized to grade this employee for this project")

    window = _grading_window(proj)
    # Superuser exemption: bypass ONLY the 7-day date-window restriction.
    # All other checks (auth/scope/pair/duplicate/audit/data integrity) still apply.
    if not _is_superuser(current):
        if not window["projectEndDate"]:
            raise HTTPException(status_code=400, detail="Grading is unavailable because this project has no end date.")
        if window["gradingWindowStatus"] == "UPCOMING":
            raise HTTPException(status_code=400, detail=f"Grading is not open yet. It opens on {window['gradingOpensOn']} and closes on {window['gradingClosesOn']}.")
        if window["gradingWindowStatus"] == "CLOSED":
            raise HTTPException(status_code=400, detail=f"Grading window has closed (ended on {window['gradingClosesOn']}).")
        if not window["canGradeNow"]:
            raise HTTPException(status_code=400, detail=window["gradingWindowReason"])

    # Prevent duplicate submissions for the same employee+project (any manager/period context).
    existing = db.execute(
        select(PerformanceEvaluation).where(
            PerformanceEvaluation.employee_id == emp.id,
            PerformanceEvaluation.project_id == proj.id,
        )
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=409, detail="Evaluation already submitted for this employee and project. Submitted evaluations cannot be changed by managers.")

    overall = _overall_grade(payload)
    now = utcnow()
    row = PerformanceEvaluation(
        id=uuid.uuid4(),
        employee_id=emp.id,
        project_id=proj.id,
        manager_id=manager.id,
        technical_skills=payload.technicalSkills,
        productivity=payload.productivity,
        quality_of_work=payload.qualityOfWork,
        communication=payload.communication,
        teamwork=payload.teamwork,
        ownership=payload.ownership,
        problem_solving=payload.problemSolving,
        overall_grade=overall,
        overall_feedback=(payload.overallFeedback or "").strip() or None,
        strengths=(payload.strengths or "").strip() or None,
        improvement_areas=(payload.improvementAreas or "").strip() or None,
        recommendations=(payload.recommendations or "").strip() or None,
        category_comments={k: ((payload.categoryComments or {}).get(k) or "").strip() or None for k in CATEGORY_KEYS},
        status="SUBMITTED",
        submitted_at=now,
        submitted_by_user_id=current.id,
        created_at=now,
        updated_at=now,
    )
    db.add(row)
    db.flush()
    values = _evaluation_values(row)
    db.add(PerformanceEvaluationAudit(
        id=uuid.uuid4(),
        evaluation_id=row.id,
        employee_id=row.employee_id,
        project_id=row.project_id,
        manager_id=row.manager_id,
        action="SUBMITTED",
        previous_values=None,
        new_values=values,
        reason=None,
        edited_by_user_id=current.id,
        edited_by_email=current.email,
        created_at=now,
    ))
    db.add(AuditLog(
        actor_user_id=current.id,
        actor_email=current.email,
        action=AuditAction.CREATE,
        entity_type="performance_evaluation",
        entity_id=str(row.id),
        previous_values=None,
        new_values={"employeeId": emp.employee_code, "projectId": proj.legacy_id, "managerId": manager.employee_code, **values},
        created_at=now,
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    ))
    touch_sync_state(db)
    db.commit()
    db.refresh(row)
    return {"data": _serialize_eval(row, include_audit=True)}


@router.get("/manager/submitted")
def manager_submitted_evaluations(
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("evaluations.read")),
):
    manager = _require_manager_employee(db, current, allow_superuser_without_employee=True)
    if manager is None:
        return {"data": []}
    rows = db.execute(
        select(PerformanceEvaluation)
        .options(
            joinedload(PerformanceEvaluation.employee).joinedload(Employee.designation),
            joinedload(PerformanceEvaluation.project),
            joinedload(PerformanceEvaluation.manager),
            joinedload(PerformanceEvaluation.submitted_by),
            joinedload(PerformanceEvaluation.last_edited_by),
            joinedload(PerformanceEvaluation.audits),
        )
        .where(PerformanceEvaluation.manager_id == manager.id)
        .order_by(PerformanceEvaluation.submitted_at.desc())
    ).unique().scalars().all()
    return {"data": [_serialize_eval(r, include_audit=True) for r in rows]}



@router.get("/admin/all")
def admin_list_evaluations(
    managerId: str | None = None,
    employeeId: str | None = None,
    projectId: str | None = None,
    status: str | None = None,
    dateFrom: str | None = None,
    dateTo: str | None = None,
    search: str | None = None,
    page: int = Query(1, ge=1),
    pageSize: int = Query(25, ge=1, le=500),
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("evaluations.admin")),
):
    if not _is_superuser(current):
        raise HTTPException(status_code=403, detail="Superuser access required")

    ManagerEmp = aliased(Employee)
    q = (
        select(PerformanceEvaluation)
        .join(Employee, PerformanceEvaluation.employee_id == Employee.id)
        .join(Project, PerformanceEvaluation.project_id == Project.id)
        .join(ManagerEmp, PerformanceEvaluation.manager_id == ManagerEmp.id)
        .options(
            joinedload(PerformanceEvaluation.employee).joinedload(Employee.designation),
            joinedload(PerformanceEvaluation.project),
            joinedload(PerformanceEvaluation.manager),
            joinedload(PerformanceEvaluation.submitted_by),
            joinedload(PerformanceEvaluation.last_edited_by),
            joinedload(PerformanceEvaluation.audits),
        )
    )
    if managerId:
        q = q.where(ManagerEmp.employee_code == managerId)
    if employeeId:
        q = q.where(Employee.employee_code == employeeId)
    if projectId:
        q = q.where(Project.legacy_id == projectId)
    if status:
        q = q.where(PerformanceEvaluation.status == status.strip().upper())
    if dateFrom:
        try:
            q = q.where(PerformanceEvaluation.submitted_at >= datetime.fromisoformat(dateFrom))
        except Exception:
            pass
    if dateTo:
        try:
            q = q.where(PerformanceEvaluation.submitted_at <= datetime.fromisoformat(dateTo))
        except Exception:
            pass
    if search:
        s = f"%{search.strip().lower()}%"
        q = q.where(or_(func.lower(Employee.full_name).like(s), func.lower(Employee.employee_code).like(s), func.lower(ManagerEmp.full_name).like(s), func.lower(Project.name).like(s)))

    total = db.execute(select(func.count()).select_from(q.subquery())).scalar_one()
    rows = db.execute(q.order_by(PerformanceEvaluation.submitted_at.desc()).offset((page - 1) * pageSize).limit(pageSize)).unique().scalars().all()

    # filter options
    managers = db.execute(select(Employee.employee_code, Employee.full_name).join(PerformanceEvaluation, PerformanceEvaluation.manager_id == Employee.id).distinct().order_by(Employee.full_name)).all()
    projects = db.execute(select(Project.legacy_id, Project.name).join(PerformanceEvaluation, PerformanceEvaluation.project_id == Project.id).distinct().order_by(Project.name)).all()
    return {
        "data": [_serialize_eval(r, include_audit=True) for r in rows],
        "total": total,
        "page": page,
        "pageSize": pageSize,
        "filters": {
            "managers": [{"id": m[0], "name": m[1]} for m in managers],
            "projects": [{"id": p[0], "name": p[1]} for p in projects],
        },
    }


@router.patch("/admin/{evaluation_id}")
def superuser_edit_evaluation(
    evaluation_id: uuid.UUID,
    payload: SuperuserEditIn,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("evaluations.admin")),
):
    if not _is_superuser(current):
        raise HTTPException(status_code=403, detail="Superuser access required")

    row = db.execute(
        select(PerformanceEvaluation)
        .options(joinedload(PerformanceEvaluation.audits))
        .where(PerformanceEvaluation.id == evaluation_id)
    ).unique().scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Evaluation not found")

    prev = _evaluation_values(row)
    overall = _overall_grade(payload)
    now = utcnow()
    row.technical_skills = payload.technicalSkills
    row.productivity = payload.productivity
    row.quality_of_work = payload.qualityOfWork
    row.communication = payload.communication
    row.teamwork = payload.teamwork
    row.ownership = payload.ownership
    row.problem_solving = payload.problemSolving
    row.overall_grade = overall
    row.overall_feedback = (payload.overallFeedback or "").strip() or None
    row.strengths = (payload.strengths or "").strip() or None
    row.improvement_areas = (payload.improvementAreas or "").strip() or None
    row.recommendations = (payload.recommendations or "").strip() or None
    row.category_comments = {k: ((payload.categoryComments or {}).get(k) or "").strip() or None for k in CATEGORY_KEYS}
    row.status = "SUPERUSER_EDITED"
    row.last_edited_at = now
    row.last_edited_by_user_id = current.id
    row.last_edit_reason = payload.reason.strip()
    row.updated_at = now

    new_vals = _evaluation_values(row)
    db.add(PerformanceEvaluationAudit(
        id=uuid.uuid4(),
        evaluation_id=row.id,
        employee_id=row.employee_id,
        project_id=row.project_id,
        manager_id=row.manager_id,
        action="SUPERUSER_EDIT",
        previous_values=prev,
        new_values=new_vals,
        reason=payload.reason.strip(),
        edited_by_user_id=current.id,
        edited_by_email=current.email,
        created_at=now,
    ))
    db.add(AuditLog(
        actor_user_id=current.id,
        actor_email=current.email,
        action=AuditAction.UPDATE,
        entity_type="performance_evaluation",
        entity_id=str(row.id),
        previous_values=prev,
        new_values=new_vals,
        changed_fields=[k for k in new_vals.keys() if prev.get(k) != new_vals.get(k)],
        created_at=now,
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    ))
    touch_sync_state(db)
    db.commit()
    db.refresh(row)
    # reload full
    row = db.execute(select(PerformanceEvaluation).options(joinedload(PerformanceEvaluation.employee).joinedload(Employee.designation), joinedload(PerformanceEvaluation.project), joinedload(PerformanceEvaluation.manager), joinedload(PerformanceEvaluation.submitted_by), joinedload(PerformanceEvaluation.last_edited_by), joinedload(PerformanceEvaluation.audits)).where(PerformanceEvaluation.id == evaluation_id)).unique().scalar_one()
    return {"data": _serialize_eval(row, include_audit=True)}



def _grade_label(score: float | int | None) -> str:
    try:
        n = int(round(float(score or 0)))
    except Exception:
        n = 0
    return {1:"Poor",2:"Needs Improvement",3:"Meets Expectations",4:"Exceeds Expectations",5:"Outstanding"}.get(n, "")


def _history_rows_from_db(db: Session) -> list[dict[str, Any]]:
    """Raw per-audit grade history rows (audit source of truth)."""
    audits = db.execute(
        select(PerformanceEvaluationAudit)
        .options(
            joinedload(PerformanceEvaluationAudit.evaluation).joinedload(PerformanceEvaluation.employee),
            joinedload(PerformanceEvaluationAudit.evaluation).joinedload(PerformanceEvaluation.project),
            joinedload(PerformanceEvaluationAudit.evaluation).joinedload(PerformanceEvaluation.manager),
            joinedload(PerformanceEvaluationAudit.evaluation).joinedload(PerformanceEvaluation.submitted_by),
            joinedload(PerformanceEvaluationAudit.evaluation).joinedload(PerformanceEvaluation.last_edited_by),
        )
        .order_by(PerformanceEvaluationAudit.created_at.desc())
    ).unique().scalars().all()

    rows: list[dict[str, Any]] = []
    for a in audits:
        ev = a.evaluation
        if ev is None:
            continue
        emp = ev.employee
        mgr = ev.manager
        proj = ev.project
        new_vals = a.new_values or {}
        prev_vals = a.previous_values or {}
        grade = new_vals.get("overallGrade") if new_vals.get("overallGrade") is not None else ev.overall_grade
        prev_grade = prev_vals.get("overallGrade")
        try:
            grade_f = float(grade) if grade is not None else None
        except Exception:
            grade_f = None
        try:
            prev_grade_f = float(prev_grade) if prev_grade is not None else None
        except Exception:
            prev_grade_f = None
        status = "Corrected" if a.action == "SUPERUSER_EDIT" else "Submitted"
        rows.append({
            "id": str(a.id),
            "evaluationId": str(ev.id),
            "employeeId": emp.employee_code if emp else None,
            "employeeUuid": str(ev.employee_id),
            "employeeName": emp.full_name if emp else None,
            "managerId": mgr.employee_code if mgr else None,
            "managerUuid": str(ev.manager_id),
            "managerName": mgr.full_name if mgr else (new_vals.get("managerName") if isinstance(new_vals, dict) else None),
            "projectId": proj.legacy_id if proj else None,
            "projectUuid": str(ev.project_id),
            "projectName": proj.name if proj else None,
            "grade": grade_f,
            "gradeDisplay": f"{int(round(grade_f))}/5" if grade_f is not None else "—",
            "performanceRating": _grade_label(grade_f),
            "previousGrade": prev_grade_f,
            "previousGradeDisplay": f"{int(round(prev_grade_f))}/5" if prev_grade_f is not None else None,
            "comments": (new_vals.get("overallFeedback") if isinstance(new_vals, dict) else None) or ev.overall_feedback,
            "gradingDate": a.created_at.isoformat() if a.created_at else None,
            "submittedBy": a.edited_by_email or (ev.submitted_by.email if ev.submitted_by else None),
            "correctedBy": a.edited_by_email if a.action == "SUPERUSER_EDIT" else None,
            "correctionReason": a.reason,
            "action": a.action,
            "status": status,
        })
    return rows


def _consolidated_grade_history_rows(db: Session) -> list[dict[str, Any]]:
    """One consolidated row per employee with Project 1-5 grade slots.

    Uses actual DB records:
    - PerformanceEvaluation (current submitted/corrected grade per employee+project)
    - EmployeeProjectHistory (stable Project 1-5 slot mapping from workforce/employee directory)
    - Employee/Project/Manager relations

    Historical audit records remain in PerformanceEvaluationAudit; this view shows the
    latest/current grade per project slot without deleting or overwriting audit history.
    """
    from app.models import EmployeeProjectHistory

    evals = db.execute(
        select(PerformanceEvaluation)
        .options(
            joinedload(PerformanceEvaluation.employee).joinedload(Employee.designation),
            joinedload(PerformanceEvaluation.employee).joinedload(Employee.manager),
            joinedload(PerformanceEvaluation.project),
            joinedload(PerformanceEvaluation.manager),
            joinedload(PerformanceEvaluation.submitted_by),
            joinedload(PerformanceEvaluation.last_edited_by),
        )
        .order_by(PerformanceEvaluation.submitted_at.desc().nullslast(), PerformanceEvaluation.updated_at.desc())
    ).unique().scalars().all()

    if not evals:
        return []

    emp_ids = list({e.employee_id for e in evals})
    hist_rows = db.execute(
        select(EmployeeProjectHistory)
        .where(EmployeeProjectHistory.employee_id.in_(emp_ids))
        .order_by(EmployeeProjectHistory.employee_id.asc(), EmployeeProjectHistory.slot.asc())
    ).scalars().all()
    slot_map_by_emp: dict[str, dict[int, str]] = {}
    for h in hist_rows:
        if h.project_id is None:
            continue
        slot_map_by_emp.setdefault(str(h.employee_id), {})[int(h.slot)] = str(h.project_id)

    by_emp: dict[str, dict[str, Any]] = {}
    for ev in evals:
        emp = ev.employee
        proj = ev.project
        mgr = ev.manager
        if not emp:
            continue
        emp_key = str(emp.id)
        if emp_key not in by_emp:
            by_emp[emp_key] = {
                "employeeUuid": emp_key,
                "employeeId": emp.employee_code,
                "employeeName": emp.full_name,
                "email": (emp.official_email or "").strip() or None,
                "managerId": mgr.employee_code if mgr else (emp.manager.employee_code if emp.manager else None),
                "managerUuid": str(mgr.id) if mgr else (str(emp.manager_id) if emp.manager_id else None),
                "managerName": mgr.full_name if mgr else (emp.manager.full_name if emp.manager else emp.manager_name),
                "projectSlots": {},  # slot -> payload
                "extraProjects": [],  # projects not in 1-5 slots
                "grades": [],
                "latestDate": None,
                "latestDateIso": None,
                "status": "Submitted",
                "hasCorrection": False,
            }
        row = by_emp[emp_key]
        # keep most relevant manager (latest eval manager) if missing
        if not row.get("managerName") and mgr:
            row["managerName"] = mgr.full_name
            row["managerId"] = mgr.employee_code
            row["managerUuid"] = str(mgr.id)

        proj_uuid = str(ev.project_id)
        grade_f = float(ev.overall_grade) if ev.overall_grade is not None else None
        grade_display = f"{int(round(grade_f))}/5" if grade_f is not None else ""
        proj_name = proj.name if proj else ""
        date_val = ev.last_edited_at or ev.submitted_at or ev.updated_at or ev.created_at
        date_iso = date_val.isoformat() if date_val else None
        if date_iso and (row["latestDateIso"] is None or date_iso > row["latestDateIso"]):
            row["latestDateIso"] = date_iso
            row["latestDate"] = date_val
        if ev.status == "SUPERUSER_EDITED":
            row["hasCorrection"] = True

        payload = {
            "projectId": proj.legacy_id if proj else None,
            "projectUuid": proj_uuid,
            "projectName": proj_name,
            "grade": grade_f,
            "gradeDisplay": grade_display,
            "status": ev.status,
            "gradingDate": date_iso,
        }
        # Avoid duplicates for same employee+project (keep latest by date/status already ordered)
        existing_slot = None
        for s, p in row["projectSlots"].items():
            if p.get("projectUuid") == proj_uuid:
                existing_slot = s
                break
        if any(p.get("projectUuid") == proj_uuid for p in row["extraProjects"]) or existing_slot is not None:
            # duplicate evaluation record for same project; keep first (latest) only
            continue

        slot_for_proj = None
        for slot, pid in (slot_map_by_emp.get(emp_key) or {}).items():
            if pid == proj_uuid:
                slot_for_proj = slot
                break
        if slot_for_proj is not None and 1 <= slot_for_proj <= 5:
            row["projectSlots"][slot_for_proj] = payload
        else:
            row["extraProjects"].append(payload)
        if grade_f is not None:
            row["grades"].append(grade_f)

    out: list[dict[str, Any]] = []
    for row in by_emp.values():
        # Fill empty slots with extra projects (stable fallback, no fabricated data)
        extras = list(row["extraProjects"])
        for slot in range(1, 6):
            if slot not in row["projectSlots"] and extras:
                row["projectSlots"][slot] = extras.pop(0)

        grades = row["grades"]
        avg_grade = round(sum(grades) / len(grades), 2) if grades else None
        overall_grade = f"{avg_grade:.2f}" if avg_grade is not None else ""
        perf_rating = _grade_label(avg_grade) if avg_grade is not None else ""
        # Rehire: Yes if ANY submitted project grade is 4 or 5. No otherwise (including no grades).
        rehire = "Yes" if any((g is not None and float(g) >= 4) for g in grades) else "No"
        status = "Corrected" if row["hasCorrection"] else "Submitted"

        rec: dict[str, Any] = {
            "employeeId": row.get("employeeId"),
            "employeeUuid": row.get("employeeUuid"),
            "employeeName": row.get("employeeName"),
            "email": row.get("email"),
            "managerId": row.get("managerId"),
            "managerUuid": row.get("managerUuid"),
            "managerName": row.get("managerName"),
            "performanceRating": perf_rating,
            "averageGrade": avg_grade,
            "overallGrade": overall_grade,
            "rehire": rehire,
            "gradingDate": row.get("latestDateIso"),
            "status": status,
        }
        for slot in range(1, 6):
            p = row["projectSlots"].get(slot)
            rec[f"project{slot}Name"] = p.get("projectName") if p else ""
            rec[f"project{slot}Grade"] = p.get("gradeDisplay") if p else ""
            rec[f"project{slot}Id"] = p.get("projectId") if p else None
            rec[f"project{slot}Uuid"] = p.get("projectUuid") if p else None
            rec[f"project{slot}GradeValue"] = p.get("grade") if p else None
        out.append(rec)

    # sort by latest grading date desc then name
    out.sort(key=lambda r: (r.get("gradingDate") or "", r.get("employeeName") or ""), reverse=True)
    return out


def _history_match(r: dict[str, Any], *, search: str | None, managerId: str | None, projectId: str | None, grade: int | None, performanceRating: str | None, status: str | None, dateFrom: str | None, dateTo: str | None, rehire: str | None = None, overallGrade: str | None = None) -> bool:
    q = (search or "").strip().lower()
    if q:
        hay = f"{r.get('employeeName','')} {r.get('employeeId','')} {r.get('managerName','')} {r.get('email','')}".lower()
        # also allow searching by project names in slots
        for i in range(1, 6):
            hay += f" {r.get(f'project{i}Name','')}"
        if q not in hay:
            return False
    if managerId and str(r.get("managerId") or "") != managerId and str(r.get("managerUuid") or "") != managerId:
        return False
    if projectId:
        found = False
        for i in range(1, 6):
            if str(r.get(f"project{i}Id") or "") == projectId or str(r.get(f"project{i}Uuid") or "") == projectId:
                found = True
                break
        if not found:
            return False
    if grade is not None:
        found = False
        for i in range(1, 6):
            gv = r.get(f"project{i}GradeValue")
            try:
                if gv is not None and int(round(float(gv))) == int(grade):
                    found = True
                    break
            except Exception:
                pass
        if not found:
            return False
    if performanceRating:
        if (r.get("performanceRating") or "").strip().lower() != performanceRating.strip().lower():
            return False
    if status:
        if (r.get("status") or "").lower() != status.strip().lower():
            return False
    if rehire:
        if (r.get("rehire") or "").strip().lower() != rehire.strip().lower():
            return False
    if overallGrade:
        og = str(r.get("overallGrade") or "").strip()
        # accept exact "4.00" or numeric compare
        try:
            if abs(float(og) - float(overallGrade)) > 0.001:
                return False
        except Exception:
            if og != overallGrade.strip():
                return False
    if dateFrom:
        if str(r.get("gradingDate") or "")[:10] < dateFrom:
            return False
    if dateTo:
        if str(r.get("gradingDate") or "")[:10] > dateTo:
            return False
    return True


@router.get("/admin/grade-history")
def admin_grade_history(
    search: str | None = None,
    managerId: str | None = None,
    projectId: str | None = None,
    grade: int | None = Query(None, ge=1, le=5),
    performanceRating: str | None = None,
    overallGrade: str | None = None,
    rehire: str | None = None,
    status: str | None = None,
    dateFrom: str | None = None,
    dateTo: str | None = None,
    page: int = Query(1, ge=1),
    pageSize: int = Query(25, ge=1, le=200),
    db: Session = Depends(get_db),
    _current: CurrentUser = Depends(require_superuser()),
):
    rows = _consolidated_grade_history_rows(db)
    filtered = [r for r in rows if _history_match(r, search=search, managerId=managerId, projectId=projectId, grade=grade, performanceRating=performanceRating, status=status, dateFrom=dateFrom, dateTo=dateTo, rehire=rehire, overallGrade=overallGrade)]
    total = len(filtered)
    start = (page - 1) * pageSize
    paged = filtered[start:start + pageSize]
    for i, r in enumerate(paged, start=start + 1):
        r["sNo"] = i

    # summary (from filtered set)
    employee_keys = {str(r.get("employeeUuid") or r.get("employeeId") or "") for r in filtered if r.get("employeeUuid") or r.get("employeeId")}
    manager_keys = {str(r.get("managerUuid") or r.get("managerId") or "") for r in filtered if r.get("managerUuid") or r.get("managerId")}
    grades: list[float] = []
    for r in filtered:
        for i in range(1, 6):
            gv = r.get(f"project{i}GradeValue")
            if gv is not None:
                try:
                    grades.append(float(gv))
                except Exception:
                    pass
    avg = round(sum(grades) / len(grades), 2) if grades else None

    managers = {}
    projects = {}
    for r in rows:
        mid = str(r.get("managerId") or "")
        mname = str(r.get("managerName") or "")
        if mid and mname:
            managers[mid] = mname
        for i in range(1, 6):
            pid = str(r.get(f"project{i}Id") or "")
            pname = str(r.get(f"project{i}Name") or "")
            if pid and pname:
                projects[pid] = pname

    overall_grades = sorted({str(r.get("overallGrade")) for r in rows if r.get("overallGrade")}, key=lambda x: float(x))
    return {
        "data": paged,
        "total": total,
        "page": page,
        "pageSize": pageSize,
        "summary": {
            "totalRecords": total,
            "totalEmployeesGraded": len(employee_keys),
            "totalManagersSubmitted": len(manager_keys),
            "averageGrade": avg,
        },
        "filters": {
            "managers": [{"id": k, "name": v} for k, v in sorted(managers.items(), key=lambda x: x[1].lower())],
            "projects": [{"id": k, "name": v} for k, v in sorted(projects.items(), key=lambda x: x[1].lower())],
            "statuses": ["Submitted", "Corrected"],
            "grades": [1,2,3,4,5],
            "performanceRatings": ["Outstanding", "Exceeds Expectations", "Meets Expectations", "Needs Improvement", "Poor"],
            "overallGrades": overall_grades,
            "rehireOptions": ["Yes", "No"],
        },
    }


@router.get("/admin/grade-history/export")
def admin_grade_history_export(
    search: str | None = None,
    managerId: str | None = None,
    projectId: str | None = None,
    grade: int | None = Query(None, ge=1, le=5),
    performanceRating: str | None = None,
    overallGrade: str | None = None,
    rehire: str | None = None,
    status: str | None = None,
    dateFrom: str | None = None,
    dateTo: str | None = None,
    db: Session = Depends(get_db),
    _current: CurrentUser = Depends(require_superuser()),
):
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    rows = _consolidated_grade_history_rows(db)
    filtered = [r for r in rows if _history_match(r, search=search, managerId=managerId, projectId=projectId, grade=grade, performanceRating=performanceRating, status=status, dateFrom=dateFrom, dateTo=dateTo, rehire=rehire, overallGrade=overallGrade)]

    wb = Workbook()
    ws = wb.active
    ws.title = "Grade History"
    headers = [
        "S.No.", "EMP ID", "Employee Name", "Email", "Manager",
        "Project 1", "Project 1 Grade", "Project 2", "Project 2 Grade", "Project 3", "Project 3 Grade", "Project 4", "Project 4 Grade", "Project 5", "Project 5 Grade",
        "Overall Grade", "Rehire",
    ]
    ws.append(headers)
    header_font = Font(bold=True, color="FFFFFF")
    header_fill = PatternFill("solid", fgColor="1F4E5F")
    for cell in ws[1]:
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = Alignment(vertical="top", wrap_text=True)
    for i, r in enumerate(filtered, start=1):
        ws.append([
            i,
            r.get("employeeId") or "",
            r.get("employeeName") or "",
            r.get("email") or "",
            r.get("managerName") or "",
            r.get("project1Name") or "—",
            r.get("project1Grade") or "—",
            r.get("project2Name") or "—",
            r.get("project2Grade") or "—",
            r.get("project3Name") or "—",
            r.get("project3Grade") or "—",
            r.get("project4Name") or "—",
            r.get("project4Grade") or "—",
            r.get("project5Name") or "—",
            r.get("project5Grade") or "—",
            r.get("overallGrade") or "—",
            r.get("rehire") or "No",
        ])

    widths = {
        "A": 7, "B": 12, "C": 24, "D": 34, "E": 22,
        "F": 24, "G": 14, "H": 24, "I": 14, "J": 24, "K": 14, "L": 24, "M": 14, "N": 24, "O": 14,
        "P": 14, "Q": 10,
    }
    for col, w in widths.items():
        ws.column_dimensions[col].width = w
    ws.freeze_panes = "E2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(headers))}{max(1, len(filtered) + 1)}"

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return Response(
        content=buf.getvalue(),
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": 'attachment; filename="employee-grade-history.xlsx"'},
    )

@router.get("/admin/export")
def export_evaluations(
    managerId: str | None = None,
    employeeId: str | None = None,
    projectId: str | None = None,
    status: str | None = None,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("evaluations.admin")),
):
    if not _is_superuser(current):
        raise HTTPException(status_code=403, detail="Superuser access required")
    # reuse list logic simply
    ManagerEmp = aliased(Employee)
    q = (
        select(PerformanceEvaluation)
        .join(Employee, PerformanceEvaluation.employee_id == Employee.id)
        .join(Project, PerformanceEvaluation.project_id == Project.id)
        .join(ManagerEmp, PerformanceEvaluation.manager_id == ManagerEmp.id)
        .options(joinedload(PerformanceEvaluation.employee), joinedload(PerformanceEvaluation.project), joinedload(PerformanceEvaluation.manager), joinedload(PerformanceEvaluation.last_edited_by))
    )
    if managerId: q = q.where(ManagerEmp.employee_code == managerId)
    if employeeId: q = q.where(Employee.employee_code == employeeId)
    if projectId: q = q.where(Project.legacy_id == projectId)
    if status: q = q.where(PerformanceEvaluation.status == status.strip().upper())
    rows = db.execute(q.order_by(PerformanceEvaluation.submitted_at.desc())).unique().scalars().all()

    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    wb = Workbook()
    ws = wb.active
    ws.title = "Evaluations"
    headers = ["Evaluation ID","Employee ID","Employee Name","Project ID","Project Name","Manager ID","Manager Name","Technical Skills","Productivity","Quality of Work","Communication","Teamwork","Ownership","Problem Solving","Overall Grade","Status","Submitted At","Last Edited At","Last Edited By","Last Edit Reason","Overall Feedback","Strengths","Improvement Areas","Recommendations"]
    ws.append(headers)
    header_fill = PatternFill("solid", fgColor="DCEBDD")
    for cell in ws[1]:
        cell.font = Font(bold=True, color="17372C")
        cell.fill = header_fill
        cell.alignment = Alignment(vertical="center")
    for r in rows:
        ws.append([
            str(r.id),
            r.employee.employee_code if r.employee else "",
            r.employee.full_name if r.employee else "",
            r.project.legacy_id if r.project else "",
            r.project.name if r.project else "",
            r.manager.employee_code if r.manager else "",
            r.manager.full_name if r.manager else "",
            r.technical_skills, r.productivity, r.quality_of_work, r.communication, r.teamwork, r.ownership, r.problem_solving,
            float(r.overall_grade), r.status,
            r.submitted_at.replace(tzinfo=None) if r.submitted_at else None,
            r.last_edited_at.replace(tzinfo=None) if r.last_edited_at else None,
            r.last_edited_by.email if r.last_edited_by else "",
            r.last_edit_reason or "",
            r.overall_feedback or "", r.strengths or "", r.improvement_areas or "", r.recommendations or "",
        ])
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(headers))}{max(ws.max_row,1)}"
    for idx, h in enumerate(headers, start=1):
        width = min(max(len(h) + 2, 14), 40)
        ws.column_dimensions[get_column_letter(idx)].width = width

    out = io.BytesIO()
    wb.save(out)
    return Response(
        content=out.getvalue(),
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": 'attachment; filename="employment-lifecycle-evaluations.xlsx"'},
    )

@router.get("/{evaluation_id}")
def get_evaluation(
    evaluation_id: uuid.UUID,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("evaluations.read")),
):
    row = db.execute(
        select(PerformanceEvaluation)
        .options(
            joinedload(PerformanceEvaluation.employee).joinedload(Employee.designation),
            joinedload(PerformanceEvaluation.project),
            joinedload(PerformanceEvaluation.manager),
            joinedload(PerformanceEvaluation.submitted_by),
            joinedload(PerformanceEvaluation.last_edited_by),
            joinedload(PerformanceEvaluation.audits),
        )
        .where(PerformanceEvaluation.id == evaluation_id)
    ).unique().scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Evaluation not found")

    if not _is_superuser(current):
        manager = _require_manager_employee(db, current)
        if manager is None or row.manager_id != manager.id:
            raise HTTPException(status_code=403, detail="You do not have access to this evaluation")
    return {"data": _serialize_eval(row, include_audit=True)}
