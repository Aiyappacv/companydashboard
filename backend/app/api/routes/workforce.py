from __future__ import annotations

import json
import uuid
from datetime import date
from decimal import Decimal
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permissions
from app.core.time import utcnow
from app.db.session import get_db
from app.models import AuditLog, Designation, Employee, EmployeeMovement, EmployeeProjectHistory, Project, ProjectAssignment
from sqlalchemy.orm import aliased, joinedload
from app.models.enums import AuditAction, EmploymentType, MovementType
from app.services.employment_movement_service import record_employee_movement, resolve_manager
from app.services.calculations import (
    employee_status_counts,
    is_critical_notice_expiry,
    is_inactive_employee,
    is_notice_employee,
    is_notice_expiry_alert,
    notice_days_remaining,
    notice_period_category_for_employee,
)
from app.services.employment import lifecycle_for_orm_employee
from app.services.date_utils import DATA_AS_OF_ISO
from app.services.sync import touch_sync_state
import re

router = APIRouter(tags=["workforce-mutations"])


class AssignmentIn(BaseModel):
    projectId: str
    employeeId: str
    role: str
    allocationPercent: float
    startDate: str
    endDate: str | None = None
    employmentType: str = "FTE"


class MovementIn(BaseModel):
    employeeId: str
    movementType: str
    previousProjectId: str | None = None
    newProjectId: str | None = None
    previousDesignation: str
    newDesignation: str
    effectiveDate: str
    allocationBefore: float
    allocationAfter: float
    reason: str
    approvedBy: str | None = None


@router.post("/assignments")
def create_assignment(payload: AssignmentIn, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("assignments.write"))):
    proj = db.execute(select(Project).where(Project.legacy_id == payload.projectId, Project.deleted_at.is_(None))).scalar_one_or_none()
    emp = db.execute(select(Employee).where(Employee.employee_code == payload.employeeId, Employee.deleted_at.is_(None))).scalar_one_or_none()
    des = db.execute(select(Designation).where(Designation.name == payload.role)).scalar_one_or_none()
    if not proj or not emp or not des: raise HTTPException(status_code=422, detail="Invalid project/employee/role")
    et = payload.employmentType.upper()
    employment_type = EmploymentType[et] if et in EmploymentType.__members__ else EmploymentType.OTHER
    a = ProjectAssignment(id=uuid.uuid4(), legacy_id=f"asg-{uuid.uuid4().hex[:8]}", project_id=proj.id, employee_id=emp.id, role_designation_id=des.id, allocation_percent=Decimal(str(payload.allocationPercent)), start_date=date.fromisoformat(payload.startDate), end_date=date.fromisoformat(payload.endDate) if payload.endDate else None, employment_type=employment_type, is_primary=True)
    db.add(a)
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.CREATE, entity_type="assignment", entity_id=a.legacy_id, new_values=payload.model_dump(), created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    touch_sync_state(db)
    db.commit()
    return {"data": {"id": a.legacy_id}}


@router.post("/movements")
def create_movement(payload: MovementIn, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("movements.write"))):
    emp = db.execute(select(Employee).where(Employee.employee_code == payload.employeeId, Employee.deleted_at.is_(None))).scalar_one_or_none()
    if not emp: raise HTTPException(status_code=404, detail="Employee not found")
    prev_proj = db.execute(select(Project).where(Project.legacy_id == payload.previousProjectId)).scalar_one_or_none() if payload.previousProjectId else None
    new_proj = db.execute(select(Project).where(Project.legacy_id == payload.newProjectId)).scalar_one_or_none() if payload.newProjectId else None
    prev_des = db.execute(select(Designation).where(Designation.name == payload.previousDesignation)).scalar_one_or_none()
    new_des = db.execute(select(Designation).where(Designation.name == payload.newDesignation)).scalar_one_or_none()
    if not prev_des or not new_des: raise HTTPException(status_code=422, detail="Invalid designation")
    approver = db.execute(select(Employee).where(Employee.full_name == payload.approvedBy)).scalar_one_or_none() if payload.approvedBy else None
    m = EmployeeMovement(id=uuid.uuid4(), legacy_id=f"mov-{uuid.uuid4().hex[:8]}", employee_id=emp.id, movement_type=MovementType(payload.movementType), previous_project_id=prev_proj.id if prev_proj else None, new_project_id=new_proj.id if new_proj else None, previous_designation_id=prev_des.id, new_designation_id=new_des.id, effective_date=date.fromisoformat(payload.effectiveDate), allocation_before=Decimal(str(payload.allocationBefore)), allocation_after=Decimal(str(payload.allocationAfter)), reason=payload.reason, approved_by_employee_id=approver.id if approver else None, created_by_user_id=current.id, created_at=utcnow())
    db.add(m)

    # Also record a manager/project Employment Movement event when the assignment
    # change reflects a real project movement (append-only history for the new module).
    prev_project_name = prev_proj.name if prev_proj else None
    new_project_name = new_proj.name if new_proj else None
    prev_manager_name = (emp.manager.full_name if emp.manager else None) or emp.manager_name
    prev_manager_id = emp.manager_id
    from app.models import AppUser as _AppUser
    actor = db.get(_AppUser, current.id)
    # allocation movements do not carry manager changes; keep manager same.
    record_employee_movement(
        db,
        employee=emp,
        previous_manager_name=prev_manager_name,
        previous_manager_id=prev_manager_id,
        new_manager_name=prev_manager_name,
        new_manager_id=prev_manager_id,
        previous_project_name=prev_project_name,
        new_project_name=new_project_name,
        effective_date=date.fromisoformat(payload.effectiveDate),
        reason=payload.reason,
        actor=actor,
        source="workforce",
        dedupe_key=f"legacy-movement:{m.legacy_id}",
    )

    # Apply the actual project reassignment when a new project is specified.
    if new_project_name and new_project_name != (emp.lob or None):
        emp.lob = new_project_name
        emp.updated_by_user_id = current.id
        emp.updated_at = utcnow()

    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.CREATE, entity_type="movement", entity_id=m.legacy_id, new_values=payload.model_dump(), created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    touch_sync_state(db)
    db.commit()
    return {"data": {"id": m.legacy_id}}


@router.get("/workforce/overview")
def workforce_overview(db: Session = Depends(get_db), _user=Depends(require_permissions("projects.read"))):
    from app.services.dashboard_service import build_dashboard_model
    model = build_dashboard_model(db, {})
    s = model["summary"]
    has_allocation = any(e.get("allocationPercent", 0) > 0 for e in model["employees"]) or len(model["assignments"]) > 0
    has_aht = any(e.get("actualAHT", 0) > 0 and e.get("expectedAHT", 0) > 0 for e in model["employees"])
    return {"data": {
        "totalWorkforce": s["totalWorkforce"],
        "fteHeadcount": s["fteHeadcount"],
        "contractHeadcount": s["contractHeadcount"],
        "otherHeadcount": s.get("otherHeadcount", 0),
        "supportStaffHeadcount": s.get("supportStaffHeadcount", 0),
        "deliveryStaffHeadcount": s.get("deliveryStaffHeadcount", 0),
        "onBench": s["availableHeadcount"] if has_allocation else None,
        "onBenchAvailable": has_allocation,
        "averageAllocation": (s["allocatedHeadcount"] / s["totalWorkforce"]) if has_allocation and s["totalWorkforce"] else None,
        "averageAllocationAvailable": has_allocation,
        "ahtEfficiency": (s["expectedAHT"] / s["actualAHT"]) if has_aht and s.get("actualAHT") else None,
        "ahtEfficiencyAvailable": has_aht,
        "contractFteEquivalent": round(s["contractHeadcount"] * model["assumptions"]["contractFteFactor"], 2),
    }}


@router.get("/workforce/employment-mix")
def workforce_employment_mix(db: Session = Depends(get_db), _user=Depends(require_permissions("projects.read"))):
    from app.services.dashboard_service import build_dashboard_model
    model = build_dashboard_model(db, {})
    s = model["summary"]
    return {"data": [
        {"name": "FTE", "value": s["fteHeadcount"]},
        {"name": "Contract", "value": s["contractHeadcount"]},
        {"name": "Support Staff", "value": s.get("supportStaffHeadcount", 0)},
        {"name": "Other", "value": s.get("otherHeadcount", 0)},
    ]}


@router.get("/workforce/designation-mix")
def workforce_designation_mix(db: Session = Depends(get_db), _user=Depends(require_permissions("projects.read"))):
    from app.services.calculations import designation_stats
    from app.services.dashboard_service import build_dashboard_model
    model = build_dashboard_model(db, {})
    stats = designation_stats(model["employees"])
    has_designation = any((e.get("designation") or "") for e in model["employees"])
    return {"data": {"available": has_designation, "items": stats}}


@router.get("/workforce/permanent")
def workforce_permanent(db: Session = Depends(get_db), _user=Depends(require_permissions("projects.read"))):
    from app.services.dashboard_service import build_dashboard_model
    model = build_dashboard_model(db, {})
    return {"data": [e for e in model["employees"] if e.get("employmentType") == "FTE"]}


@router.get("/workforce/freelancers")
def workforce_freelancers(db: Session = Depends(get_db), _user=Depends(require_permissions("projects.read"))):
    from app.services.dashboard_service import build_dashboard_model
    model = build_dashboard_model(db, {})
    return {"data": [e for e in model["employees"] if e.get("employmentType") == "Contract"]}


@router.get("/workforce/movements")
def workforce_movements(db: Session = Depends(get_db), _user=Depends(require_permissions("projects.read"))):
    from app.services.dashboard_service import build_dashboard_model
    model = build_dashboard_model(db, {})
    return {"data": model["movements"]}


def _dashboard_scope_filters(
    *,
    dateRange: str | None = None,
    projectId: str | None = None,
    designation: str | None = None,
    managerId: str | None = None,
    employmentType: str | None = None,
    search: str | None = None,
) -> dict:
    """Build the same filter map the dashboard uses for its workforce scope."""
    return {
        "dateRange": dateRange or "all",
        "projectId": projectId or "all",
        "designation": designation or "all",
        "managerId": managerId or "all",
        "employmentType": employmentType or "all",
        "search": (search or "").strip(),
    }


@router.get("/workforce/employee-status-summary")
def workforce_employee_status_summary(
    dateRange: str = Query("all"),
    projectId: str = Query("all"),
    designation: str = Query("all"),
    managerId: str = Query("all"),
    employmentType: str = Query("all"),
    search: str = Query(""),
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("projects.read")),
):
    """Active/inactive counts for the same filtered workforce scope as the dashboard."""
    from app.services.dashboard_service import build_dashboard_model

    model = build_dashboard_model(
        db,
        _dashboard_scope_filters(
            dateRange=dateRange,
            projectId=projectId,
            designation=designation,
            managerId=managerId,
            employmentType=employmentType,
            search=search,
        ),
    )
    emps = model.get("employees") or []
    total = len(emps)
    active, inactive = employee_status_counts(emps)
    return {
        "data": {
            "totalWorkforce": total,
            "activeEmployees": active,
            "inactiveEmployees": inactive,
            "activePercent": (active / total) if total else 0,
            "inactivePercent": (inactive / total) if total else 0,
        }
    }



_LANGUAGE_MULTI_SEP = re.compile(r"[,/;|+]|\band\b|\b&\b", re.IGNORECASE)
_LANGUAGE_MULTI_WORD = re.compile(r"\b(multi\s*-?\s*lingual|bilingual|trilingual|polyglot)\b", re.IGNORECASE)
_ENGLISH_WORD = re.compile(r"\b(english|en)\b", re.IGNORECASE)


def _clean_language_value(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    if not text or text.lower() in {"-", "n/a", "na", "none", "null"}:
        return None
    return text


def _is_tech_language_value(value: str | None) -> bool:
    if not value:
        return False
    return value.strip().casefold() == "tech"


def _language_breakdown_row(employee: dict) -> dict:
    """Map real Employee Registry language fields into UI categories.

    Source of truth: employee.language (Excel "Language") and employee.techLanguage.
    "Tech" is classified from real stored values (case-insensitive) without fabrication.
    """
    language = _clean_language_value(employee.get("language"))
    tech = _clean_language_value(employee.get("techLanguage"))
    # Real data uses Language="Tech" for some employees; also support dedicated techLanguage field.
    if not tech and _is_tech_language_value(language):
        tech = language

    english = None
    multilingual = None

    if language and not _is_tech_language_value(language):
        has_english = bool(_ENGLISH_WORD.search(language))
        has_multi_marker = bool(_LANGUAGE_MULTI_SEP.search(language)) or bool(_LANGUAGE_MULTI_WORD.search(language))
        if has_english:
            english = language
        # Non-English language values (e.g. Japanese/Arabic) are real language proficiencies.
        # Show them in Multilingual so the registry value remains visible without fabrication.
        if has_multi_marker or not has_english:
            multilingual = language

    return {
        "employeeCode": employee.get("employeeCode") or employee.get("id") or None,
        "employeeId": employee.get("sourceEmployeeId") or employee.get("id") or None,
        "employeeName": employee.get("name") or None,
        "english": english,
        "multilingual": multilingual,
        "tech": tech,
    }


def _has_language_information(row: dict) -> bool:
    return any(row.get(k) for k in ("english", "multilingual", "tech"))



@router.get("/workforce/language-breakdown")
def workforce_language_breakdown(
    dateRange: str = Query("all"),
    projectId: str = Query("all"),
    designation: str = Query("all"),
    managerId: str = Query("all"),
    employmentType: str = Query("all"),
    search: str = Query(""),
    q: str = Query("", description="Search employee name or ID within language breakdown"),
    category: Literal["all", "english", "multilingual", "tech"] = Query("all"),
    workMode: str = Query("all"),
    page: int = Query(1, ge=1),
    pageSize: int = Query(25, ge=1, le=200),
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("projects.read")),
):
    """Employee language breakdown from the Employee Registry (single source of truth).

    Uses the same filtered workforce scope as the dashboard/KPIs. Counts unique employees
    with language information (no duplicate employee counting).
    """
    from app.services.dashboard_service import build_dashboard_model

    # Normalize FastAPI Query defaults when called directly (tests) or via HTTP.
    def _q(v: Any, default: str = "") -> str:
        if hasattr(v, "default"):
            v = v.default
        return str(v if v is not None else default)

    dateRange = _q(dateRange, "all")
    projectId = _q(projectId, "all")
    designation = _q(designation, "all")
    managerId = _q(managerId, "all")
    employmentType = _q(employmentType, "all")
    search = _q(search, "")
    q = _q(q, "")
    category = _q(category, "all")
    workMode = _q(workMode, "all")
    page = int(_q(page, "1"))
    pageSize = int(_q(pageSize, "25"))

    model = build_dashboard_model(
        db,
        _dashboard_scope_filters(
            dateRange=dateRange,
            projectId=projectId,
            designation=designation,
            managerId=managerId,
            employmentType=employmentType,
            search=search,
        ),
    )
    projects_by_id = {p.get("id"): p for p in (model.get("projects") or []) if p.get("id")}
    scoped = list(model.get("employees") or [])
    # Optional work-mode filter (modal filter). Applied within the same scoped dataset.
    if workMode and workMode != "all":
        wm = workMode.strip().lower()
        scoped = [e for e in scoped if str(e.get("workMode") or "").strip().lower() == wm]

    all_rows = []
    for e in scoped:
        row = _language_breakdown_row(e)
        proj = projects_by_id.get(e.get("currentProjectId"))
        row["designation"] = e.get("designation") or None
        row["projectName"] = (proj.get("name") if proj else None) or (e.get("lob") or None)
        row["projectId"] = e.get("currentProjectId") or None
        row["manager"] = e.get("managerName") or None
        row["workMode"] = e.get("workMode") or None
        all_rows.append(row)

    # KPI/count basis: unique employees in scope with any language information.
    language_rows = [row for row in all_rows if _has_language_information(row)]
    employees_with_language_info = len(language_rows)
    english_count = sum(1 for row in language_rows if row.get("english"))
    multilingual_count = sum(1 for row in language_rows if row.get("multilingual"))
    tech_count = sum(1 for row in language_rows if row.get("tech"))

    rows = language_rows
    if category == "english":
        rows = [row for row in rows if row.get("english")]
    elif category == "multilingual":
        rows = [row for row in rows if row.get("multilingual")]
    elif category == "tech":
        rows = [row for row in rows if row.get("tech")]

    needle = (q or "").strip().lower()
    if needle:
        rows = [
            row for row in rows
            if needle in str(row.get("employeeName") or "").lower()
            or needle in str(row.get("employeeId") or "").lower()
        ]

    rows.sort(key=lambda row: (str(row.get("employeeName") or "").lower(), str(row.get("employeeId") or "").lower()))
    total_rows = len(rows)
    start = (page - 1) * pageSize
    paged = rows[start : start + pageSize]

    return {
        "data": {
            "rows": paged,
            "totalRows": total_rows,
            "page": page,
            "pageSize": pageSize,
            "employeesWithLanguageInfo": employees_with_language_info,
            "englishCount": english_count,
            "multilingualCount": multilingual_count,
            "techCount": tech_count,
            "totalScopedEmployees": len(scoped),
        }
    }


@router.get("/workforce/employees-by-status")
def workforce_employees_by_status(
    status: Literal["active", "inactive"] = Query("active"),
    dateRange: str = Query("all"),
    projectId: str = Query("all"),
    designation: str = Query("all"),
    managerId: str = Query("all"),
    employmentType: str = Query("all"),
    search: str = Query(""),
    sort: str | None = Query(None),  # e.g. name_asc, name_desc, designation_asc, joinedOn_desc
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("projects.read")),
):
    """Employees for one status, using the same scope and eligibility as the KPI counts.

    Inactive means EXITED. ACTIVE and ON_LEAVE are still current employees and are
    therefore included in the active list. Deleted employees are excluded upstream.
    """
    from app.services.dashboard_service import build_dashboard_model

    model = build_dashboard_model(
        db,
        _dashboard_scope_filters(
            dateRange=dateRange,
            projectId=projectId,
            designation=designation,
            managerId=managerId,
            employmentType=employmentType,
            search=search,
        ),
    )
    emps = list(model.get("employees") or [])
    if status == "inactive":
        emps = [e for e in emps if is_inactive_employee(e)]
    else:
        emps = [e for e in emps if not is_inactive_employee(e)]

    # sort
    if sort == "name_desc":
        emps.sort(key=lambda x: (x.get("name") or "").lower(), reverse=True)
    elif sort == "designation_asc":
        emps.sort(key=lambda x: (x.get("designation") or "").lower())
    elif sort == "designation_desc":
        emps.sort(key=lambda x: (x.get("designation") or "").lower(), reverse=True)
    elif sort == "joinedOn_asc":
        emps.sort(key=lambda x: x.get("joinedOn") or "")
    elif sort == "joinedOn_desc":
        emps.sort(key=lambda x: x.get("joinedOn") or "", reverse=True)
    else:
        # default name_asc
        emps.sort(key=lambda x: (x.get("name") or "").lower())

    return {"data": emps}





def _designation_bucket(name: str | None) -> str:
    # Must mirror frontend normalizeDesignationKey so card counts match detail view.
    raw = (name or "").strip().lower()
    raw = " ".join(raw.split())
    compact = "".join(ch for ch in raw if ch.isalnum())
    if not raw:
        return "Unassigned"
    if raw == "associate":
        return "Associate"
    if raw in {"sr associate", "senior associate", "sr. associate"} or compact in {"srassociate", "seniorassociate"}:
        return "Sr. Associate"
    if raw in {"sme", "subject matter expert"}:
        return "SME"
    if raw in {"quality", "quality analyst", "qa"} or compact == "qualityanalyst":
        return "Quality"
    if raw in {"team lead", "tl"} or compact == "teamlead":
        return "Team Lead"
    if raw == "trainer":
        return "Trainer"
    if raw in {"asst manager", "assistant manager", "asst. manager"} or compact in {"asstmanager", "assistantmanager"}:
        return "Asst Manager"
    if raw in {"sr manager", "senior manager", "sr. manager"} or compact in {"srmanager", "seniormanager"}:
        return "Sr Manager"
    if raw in {"ops manager", "operations manager", "operation manager"} or compact in {"opsmanager", "operationsmanager"}:
        return "Ops Manager"
    return "Unassigned"


@router.get("/workforce/designation-allocations")
def workforce_designation_allocations(
    designation: str = Query(..., description="Designation bucket name"),
    search: str | None = Query(None),
    project: str | None = Query(None),
    projectName: str | None = Query(None),
    manager: str | None = Query(None),
    workMode: str | None = Query(None),
    status: Literal["all", "active", "inactive"] = Query("all"),
    employmentType: str | None = Query(None),
    projectId: str | None = Query(None),
    managerId: str | None = Query(None),
    page: int = Query(1, ge=1),
    pageSize: int = Query(25, ge=1, le=200),
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("projects.read")),
):
    ManagerEmployee = aliased(Employee)
    today = utcnow().date()

    rows = db.execute(
        select(Employee, Designation.name, ManagerEmployee.full_name, ProjectAssignment, Project, Project.manager_employee_id)
        .outerjoin(Designation, Employee.designation_id == Designation.id)
        .outerjoin(ManagerEmployee, Employee.manager_id == ManagerEmployee.id)
        .outerjoin(ProjectAssignment, (ProjectAssignment.employee_id == Employee.id) & (ProjectAssignment.deleted_at.is_(None)))
        .outerjoin(Project, ProjectAssignment.project_id == Project.id)
        .where(Employee.deleted_at.is_(None))
        .order_by(Employee.full_name.asc(), ProjectAssignment.start_date.desc())
    ).all()

    # prefetch project managers for assigned projects
    project_manager_ids = {pm_id for *_rest, pm_id in rows if pm_id}
    pm_map = {}
    if project_manager_ids:
        for pm in db.execute(select(Employee).where(Employee.id.in_(project_manager_ids))).scalars().all():
            pm_map[pm.id] = pm.full_name

    mark_hc = _mark_hc_lookup(db)

    # build per-employee grouping
    emp_map: dict[uuid.UUID, dict] = {}
    for emp, des_name, manager_name, assignment, project, project_manager_id in rows:
        bucket = _designation_bucket(des_name)
        if bucket != designation:
            continue

        # employment status filter
        lifecycle = lifecycle_for_orm_employee(emp)
        is_inactive = lifecycle == "EXITED"
        if status == "active" and is_inactive:
            continue
        if status == "inactive" and not is_inactive:
            continue

        # workforce/dashboard scope filters (same semantics as dashboard scope)
        if employmentType and employmentType != "all":
            emp_type = emp.employment_type.value if emp.employment_type else "OTHER"
            if employmentType.upper() != emp_type:
                continue
        if managerId and managerId != "all":
            mgr_code = emp.manager.employee_code if emp.manager else None
            if str(emp.manager_id) != managerId and mgr_code != managerId:
                continue
        if projectId and projectId != "all":
            # include employees with an assignment to this project OR current project text match
            has_project = any(str(a.project_id) == projectId for a in [assignment] if a is not None)
            # will be rechecked after grouping; cheap prefilter: allow through
            pass

        resolved_manager = manager_name or emp.manager_name
        item = emp_map.get(emp.id)
        if item is None:
            item = {
                "employeeId": emp.employee_code,
                "employeeUuid": str(emp.id),
                "employeeName": emp.full_name,
                "officialEmail": emp.official_email or emp.email,
                "designation": des_name or "Unassigned",
                "workMode": emp.work_mode,
                "employmentStatus": lifecycle,
                "manager": resolved_manager,
                "currentProject": emp.lob,
                "assignments": [],
                "_projectKeys": set(),
            }
            emp_map[emp.id] = item

        if assignment is not None and project is not None and project.deleted_at is None:
            key = str(project.id)
            if key not in item["_projectKeys"]:
                item["_projectKeys"].add(key)
                proj_manager = pm_map.get(project_manager_id) or item["manager"]
                # Project dates come from Mark_HC_Split (project headcount) when matched by name;
                # fallback to project record dates. Never fabricate.
                hc = mark_hc.get(_norm_project_name(project.name))
                project_start = hc.start_date.isoformat() if hc and hc.start_date else (project.start_date.isoformat() if project.start_date else None)
                project_end = hc.end_date.isoformat() if hc and hc.end_date else (project.end_date.isoformat() if project.end_date else None)
                item["assignments"].append({
                    "projectName": project.name,
                    "projectId": str(project.id),
                    # Project assignment dates (actual assignment record)
                    "projectStartDate": assignment.start_date.isoformat() if assignment.start_date else (project_start),
                    "projectEndDate": assignment.end_date.isoformat() if assignment.end_date else (project_end),
                    "assignmentStartDate": assignment.start_date.isoformat() if assignment.start_date else None,
                    "assignmentEndDate": assignment.end_date.isoformat() if assignment.end_date else None,
                    "allocationPercent": float(assignment.allocation_percent) if assignment.allocation_percent is not None else None,
                    "isActiveAssignment": assignment.end_date is None or assignment.end_date >= today,
                    "manager": proj_manager,
                    "source": "project_assignment",
                    "projectMatched": hc is not None,
                })

    # flatten into table rows (one row per assignment; one row for no-assignment employees)
    table_rows = []
    employees_payload = []
    all_projects: dict[str, str] = {}
    all_managers = set()
    all_work_modes = set()
    allocated_count = 0
    multiple_count = 0

    for item in emp_map.values():
        assignments = item["assignments"]

        # Always include Employee Registry Current Project (employees.lob) as an assignment source.
        # This is the single source of truth for the directory and ensures project filters match
        # actual imported/edited registry values even when project_assignments rows are missing/mismatched.
        cp = (item.get("currentProject") or "").strip()
        if cp:
            cp_norm = _norm_project_name(cp)
            if cp_norm and not any(_norm_project_name(a.get("projectName")) == cp_norm for a in assignments):
                hc = mark_hc.get(cp_norm)
                assignments.append({
                    "projectName": cp,
                    "projectId": None,
                    "projectStartDate": hc.start_date.isoformat() if hc and hc.start_date else None,
                    "projectEndDate": hc.end_date.isoformat() if hc and hc.end_date else None,
                    "assignmentStartDate": None,
                    "assignmentEndDate": None,
                    "allocationPercent": None,
                    "isActiveAssignment": True,
                    "manager": item.get("manager"),
                    "source": "employee_current_project",
                    "projectMatched": hc is not None,
                })
                item["assignments"] = assignments

        if item["manager"]:
            all_managers.add(item["manager"])
        if item["workMode"]:
            all_work_modes.add(item["workMode"])
        active_assignments = [a for a in assignments if a["isActiveAssignment"]]
        effective = active_assignments or assignments
        # Distinct projects by normalized name (handles id-less current-project rows).
        distinct_project_keys = {(_norm_project_name(a.get("projectName")) or str(a.get("projectId") or "")) for a in effective if (a.get("projectName") or a.get("projectId"))}
        distinct_project_keys.discard("")
        distinct_project_count = len(distinct_project_keys)
        if distinct_project_count > 0:
            allocated_count += 1
        if distinct_project_count > 1:
            multiple_count += 1
        for a in effective:
            pname = (a.get("projectName") or "").strip()
            if pname:
                all_projects.setdefault(_norm_project_name(pname), pname)
            if a.get("manager"):
                all_managers.add(a["manager"])

        employees_payload.append({
            "employeeId": item["employeeId"],
            "employeeUuid": item["employeeUuid"],
            "employeeName": item["employeeName"],
            "officialEmail": item["officialEmail"],
            "designation": item["designation"],
            "workMode": item["workMode"],
            "employmentStatus": item["employmentStatus"],
            "manager": item["manager"],
            "currentProject": item.get("currentProject"),
            "projectCount": distinct_project_count,
            "multipleProjects": distinct_project_count > 1,
            "assignments": effective,
        })

    # apply row-level filters (backend, before pagination)
    q = (search or "").strip().lower()
    selected_project = (projectName or project or "").strip()
    project_norm = _norm_project_name(selected_project) if selected_project and selected_project.lower() != "all" else ""
    manager_norm = (manager or "").strip().casefold() if manager and manager != "all" else ""
    work_mode_norm = (workMode or "").strip().casefold() if workMode and workMode != "all" else ""
    filtered = []
    for emp in employees_payload:
        if q and q not in emp["employeeName"].lower() and q not in (emp["employeeId"] or "").lower() and q not in (emp.get("officialEmail") or "").lower():
            continue
        if manager_norm:
            emp_manager_norm = (emp.get("manager") or "").strip().casefold()
            assignment_manager_match = any(((a.get("manager") or "").strip().casefold() == manager_norm) for a in emp["assignments"])
            if emp_manager_norm != manager_norm and not assignment_manager_match:
                continue
        if work_mode_norm and (emp.get("workMode") or "").strip().casefold() != work_mode_norm:
            continue
        if project_norm:
            # Match against actual assignment/current-project names (normalized). No hardcoded names.
            assignment_match = any(_norm_project_name(a.get("projectName")) == project_norm for a in emp["assignments"])
            current_project_match = _norm_project_name(emp.get("currentProject")) == project_norm
            if not assignment_match and not current_project_match:
                continue
        if projectId and projectId != "all":
            if not any(str(a.get("projectId") or "") == str(projectId) for a in emp["assignments"]):
                continue
        filtered.append(emp)

    # build final rows (only allocated employees are returned when a project filter is selected)
    for emp in filtered:
        assignments = emp["assignments"]
        if project_norm:
            assignments = [a for a in assignments if _norm_project_name(a.get("projectName")) == project_norm]
            if not assignments:
                # Fallback: match came from Employee Registry currentProject but no explicit assignment row object.
                cp = (emp.get("currentProject") or "").strip()
                if _norm_project_name(cp) == project_norm and cp:
                    hc = mark_hc.get(project_norm)
                    assignments = [{
                        "projectName": cp,
                        "projectId": None,
                        "projectStartDate": hc.start_date.isoformat() if hc and hc.start_date else None,
                        "projectEndDate": hc.end_date.isoformat() if hc and hc.end_date else None,
                        "manager": emp.get("manager"),
                    }]
                else:
                    continue
        if assignments:
            for a in assignments:
                table_rows.append({
                    "employeeId": emp["employeeId"],
                    "employeeUuid": emp["employeeUuid"],
                    "employeeName": emp["employeeName"],
                    "designation": emp["designation"],
                    "projectName": a["projectName"],
                    "projectStartDate": a["projectStartDate"],
                    "projectEndDate": a["projectEndDate"],
                    "manager": a.get("manager") or emp.get("manager"),
                    "workMode": emp["workMode"],
                    "employmentStatus": emp["employmentStatus"],
                    "multipleProjects": emp["multipleProjects"],
                    "projectCount": emp["projectCount"],
                })
        else:
            # "All projects" view: show unallocated employees as a single row.
            table_rows.append({
                "employeeId": emp["employeeId"],
                "employeeUuid": emp["employeeUuid"],
                "employeeName": emp["employeeName"],
                "designation": emp["designation"],
                "projectName": None,
                "projectStartDate": None,
                "projectEndDate": None,
                "manager": emp.get("manager"),
                "workMode": emp["workMode"],
                "employmentStatus": emp["employmentStatus"],
                "multipleProjects": False,
                "projectCount": 0,
            })

    total_rows = len(table_rows)

    # KPI counts based on filtered dataset (same dataset as table/pagination)
    # When project filter is active, counts reflect that filtered project view.
    if project_norm:
        filtered_allocated = len(filtered)
        filtered_unallocated = 0
        distinct_projects = 1 if total_rows > 0 else 0
        filtered_multiple = sum(1 for e in filtered if e["multipleProjects"])
    else:
        filtered_allocated = sum(1 for e in filtered if e["projectCount"] > 0)
        filtered_multiple = sum(1 for e in filtered if e["multipleProjects"])
        filtered_unallocated = len(filtered) - filtered_allocated
        distinct_projects = len({ _norm_project_name(r.get("projectName")) for r in table_rows if r.get("projectName") })
    start = (page - 1) * pageSize
    end = start + pageSize
    paged_rows = table_rows[start:end]

    return {
        "data": {
            "designation": designation,
            "summary": {
                "totalEmployees": len(filtered),
                "allocatedEmployees": filtered_allocated,
                "unallocatedEmployees": filtered_unallocated,
                "multipleProjectEmployees": filtered_multiple,
                "distinctProjects": distinct_projects,
            },
            "filters": {
                "projects": sorted(all_projects.values(), key=lambda x: x.lower()),
                "managers": sorted(all_managers),
                "workModes": sorted(all_work_modes),
            },
            "rows": paged_rows,
            "totalRows": total_rows,
            "page": page,
            "pageSize": pageSize,
            "employees": filtered,
        }
    }
# --- Project Headcount Overview (Mark_HC_Split source supported; filename not required) ---

import io
from fastapi import File, UploadFile
from app.models import ProjectHeadcountRow
from app.services.project_headcount_import import (
    CANONICAL_SOURCE_SHEET,
    build_mark_hc_preview,
    commit_mark_hc_import,
    list_project_headcount_rows,
    read_mark_hc_split_workbook,
    serialize_project_headcount_row,
)
from app.models.project_workbook import ProjectHeadcountCustomColumn, ProjectHeadcountCustomValue

PHC_CUSTOM_TYPES = {"text", "number", "date", "dropdown"}
PHC_SYSTEM_LABELS = {"s.no", "sno", "s no", "project name", "head count", "start date", "end date", "stage", "action needed"}
# Stable display-order keys for system columns (used for custom-column placement anchors).
PHC_SYSTEM_COLUMN_KEYS = ["sno", "project_name", "head_count", "start_date", "end_date", "stage", "action_needed"]
PHC_SYSTEM_COLUMN_LABELS = {
    "sno": "S.No.",
    "project_name": "Project Name",
    "head_count": "Head Count",
    "start_date": "Start Date",
    "end_date": "End Date",
    "stage": "Stage",
    "action_needed": "Action Needed",
}


def _phc_norm_label(label: str) -> str:
    return " ".join((label or "").strip().lower().split())


def _phc_make_key(label: str) -> str:
    key = re.sub(r"[^a-z0-9]+", "_", (label or "").strip().lower()).strip("_")
    if not key:
        key = "column"
    return key[:60]


def _phc_validate_value(data_type: str, value: Any, options: list[str] | None = None) -> str | None:
    if value is None:
        return None
    raw = value.strip() if isinstance(value, str) else str(value).strip()
    if raw == "":
        return None
    if data_type == "number":
        try:
            float(raw.replace(",", ""))
        except Exception:
            raise HTTPException(status_code=422, detail=f"Value '{raw}' is not a valid number")
        return raw
    if data_type == "date":
        try:
            date.fromisoformat(raw[:10])
        except Exception:
            raise HTTPException(status_code=422, detail=f"Value '{raw}' is not a valid date (YYYY-MM-DD)")
        return raw[:10]
    if data_type == "dropdown":
        opts = [str(o).strip() for o in (options or []) if str(o).strip()]
        if opts and raw not in opts:
            raise HTTPException(status_code=422, detail=f"Value '{raw}' is not in allowed dropdown options")
        return raw
    return raw


def _phc_display_order(custom_columns: list[ProjectHeadcountCustomColumn]) -> list[ProjectHeadcountCustomColumn]:
    """Resolve custom columns into actual display order using anchor_key/anchor_placement.

    Backward compatible: columns with no anchor are treated as after 'action_needed'
    (legacy append-at-end behavior), preserving existing order by position.
    """
    system = PHC_SYSTEM_COLUMN_KEYS
    items: list[tuple[str, str]] = [("sys", k) for k in system]
    by_id = {str(c.id): c for c in custom_columns}
    cols_sorted = sorted(
        custom_columns,
        key=lambda c: (c.position if c.position is not None else 10**9, c.created_at or utcnow(), (c.label or "").lower()),
    )
    for col in cols_sorted:
        cid = str(col.id)
        anchor = (col.anchor_key or "").strip()
        placement = (col.anchor_placement or "after").strip().lower()
        if placement not in ("before", "after"):
            placement = "after"
        target_idx = None
        if anchor in system:
            for i, (t, k) in enumerate(items):
                if t == "sys" and k == anchor:
                    target_idx = i
                    break
        elif anchor:
            for i, (t, k) in enumerate(items):
                if t == "col" and k == anchor:
                    target_idx = i
                    break
        if target_idx is None:
            # Legacy/default: after action_needed
            for i, (t, k) in enumerate(items):
                if t == "sys" and k == "action_needed":
                    target_idx = i
                    break
            if target_idx is None:
                target_idx = len(items) - 1
            placement = "after"
        insert_at = target_idx + 1 if placement == "after" else target_idx
        if insert_at < 0:
            insert_at = 0
        if insert_at > len(items):
            insert_at = len(items)
        items.insert(insert_at, ("col", cid))
    ordered: list[ProjectHeadcountCustomColumn] = []
    seen: set[str] = set()
    for t, k in items:
        if t == "col" and k in by_id and k not in seen:
            ordered.append(by_id[k])
            seen.add(k)
    for c in cols_sorted:
        cid = str(c.id)
        if cid not in seen:
            ordered.append(c)
    return ordered


def _phc_normalize_positions(db: Session) -> list[ProjectHeadcountCustomColumn]:
    cols = db.execute(select(ProjectHeadcountCustomColumn)).scalars().all()
    ordered = _phc_display_order(cols)
    for idx, col in enumerate(ordered):
        if col.position != idx:
            col.position = idx
            db.add(col)
    return ordered


def _phc_list_columns(db: Session) -> list[ProjectHeadcountCustomColumn]:
    try:
        with db.begin_nested():
            cols = db.execute(select(ProjectHeadcountCustomColumn).order_by(ProjectHeadcountCustomColumn.position.asc(), ProjectHeadcountCustomColumn.created_at.asc(), ProjectHeadcountCustomColumn.label.asc())).scalars().all()
        return _phc_display_order(cols)
    except Exception:
        # Production schema drift (0018 not applied): load without anchor columns.
        try:
            from sqlalchemy import text as _text
            with db.begin_nested():
                rows = db.execute(_text(
                    """
                    select id, key, label, data_type, options_json, position, created_at, updated_at
                    from project_headcount_custom_columns
                    order by position asc, created_at asc, label asc
                    """
                )).mappings().all()
            cols: list[ProjectHeadcountCustomColumn] = []
            for r in rows:
                c = ProjectHeadcountCustomColumn(
                    id=r["id"], key=r["key"], label=r["label"], data_type=r["data_type"],
                    options_json=r["options_json"] or [], position=r["position"] or 0,
                )
                # missing in prod schema before 0018
                c.anchor_key = None
                c.anchor_placement = "after"
                cols.append(c)
            return _phc_display_order(cols)
        except Exception:
            return []


def _phc_serialize_column(col: ProjectHeadcountCustomColumn) -> dict[str, Any]:
    return {
        "id": str(col.id),
        "key": col.key,
        "label": col.label,
        "dataType": col.data_type,
        "options": list(col.options_json or []),
        "position": col.position,
        "anchorKey": col.anchor_key,
        "anchorPlacement": col.anchor_placement or "after",
    }


def _phc_values_for_columns(db: Session, columns: list[ProjectHeadcountCustomColumn]) -> dict[str, dict[str, str | None]]:
    if not columns:
        return {}
    col_ids = [c.id for c in columns]
    rows = db.execute(select(ProjectHeadcountCustomValue).where(ProjectHeadcountCustomValue.column_id.in_(col_ids))).scalars().all()
    by_col_id = {str(c.id): c.key for c in columns}
    out: dict[str, dict[str, str | None]] = {}
    for r in rows:
        key = by_col_id.get(str(r.column_id))
        if not key:
            continue
        out.setdefault(r.project_name_normalized, {})[key] = r.value
    return out


def _norm_project_name(value: str | None) -> str:
    import re
    if not value:
        return ""
    return re.sub(r"\s+", " ", value).strip().casefold()


def _mark_hc_lookup(db: Session) -> dict[str, ProjectHeadcountRow]:
    rows = db.execute(select(ProjectHeadcountRow)).scalars().all()
    out: dict[str, ProjectHeadcountRow] = {}
    for r in rows:
        key = _norm_project_name(r.project_name)
        if key and key not in out:
            out[key] = r
    return out


def _employee_project_memberships(db: Session) -> dict[str, dict]:
    """Group current project members straight from the Employee Directory.

    This is the single source of truth for both the Project Headcount Overview and
    the per-project employee breakdown so the modal count always matches the row
    headcount.

    Source field (inspected): employees.lob ("Current Project" from Dashboard_Template /
    directory field). This is the field edited by the employee directory UI and set by
    employee import; it represents the employee's current project assignment.

    Fallback (only when lob is blank): active primary ProjectAssignment -> Project.name.
    This keeps counts consistent when assignments are managed via assignment records but
    the directory Current Project text was not populated. No values are fabricated.

    Counting rules:
    - Include all non-deleted employees assigned to a project (deleted_at IS NULL).
      Employment lifecycle (ACTIVE/ON_LEAVE/EXITED) does not affect project headcount;
      every employee record with a Current Project counts toward that project's total.
    - Group by normalized project name (_norm_project_name: trim + casefold + collapse spaces).
    - Employees with blank/unmatched project names are not assigned to any project.
    - Each employee counts once per normalized project name (distinct employee id).
    - "Duplicate allocation" is surfaced separately: employees whose Project 1-5 history
      contains multiple distinct project names (or current project differs from history)
      indicate cross-project allocation; they are counted in the current project headcount
      and flagged in metadata. (No fabricated split percentages.)
    """
    employees = db.execute(
        select(
            Employee.id,
            Employee.employee_code,
            Employee.full_name,
            Employee.lob,
            Employee.work_mode,
            Designation.name,
        )
        .outerjoin(Designation, Designation.id == Employee.designation_id)
        .where(Employee.deleted_at.is_(None))
    ).all()

    # Fallback: active primary assignment project name when employee.lob is blank.
    assignment_rows = db.execute(
        select(ProjectAssignment.employee_id, Project.name)
        .join(Project, ProjectAssignment.project_id == Project.id)
        .where(
            ProjectAssignment.deleted_at.is_(None),
            ProjectAssignment.end_date.is_(None),
            ProjectAssignment.is_primary.is_(True),
            Project.deleted_at.is_(None),
        )
    ).all()
    assignment_project_by_emp: dict[uuid.UUID, str] = {}
    for emp_id, pname in assignment_rows:
        if emp_id not in assignment_project_by_emp and pname and str(pname).strip():
            assignment_project_by_emp[emp_id] = str(pname).strip()

    # Precompute duplicate-allocation flag from project history (Project 1-5 slots).
    history_rows = db.execute(
        select(EmployeeProjectHistory.employee_id, EmployeeProjectHistory.project_name_snapshot)
    ).all()
    history_names: dict[uuid.UUID, set[str]] = {}
    for emp_id, name in history_rows:
        norm = _norm_project_name(name)
        if not norm:
            continue
        history_names.setdefault(emp_id, set()).add(norm)

    grouped: dict[str, dict] = {}
    for (
        emp_id,
        code,
        name,
        lob,
        work_mode,
        designation,
    ) in employees:
        project_name = (lob or "").strip() or assignment_project_by_emp.get(emp_id, "")
        norm = _norm_project_name(project_name)
        if not norm:
            continue
        bucket = grouped.setdefault(norm, {
            "project_name": project_name,  # preserve a display name
            "employee_ids": set(),
            "employees": [],
            "duplicate_allocation_employee_ids": set(),
        })
        if emp_id in bucket["employee_ids"]:
            continue
        bucket["employee_ids"].add(emp_id)
        bucket["employees"].append({
            "id": code,
            "employeeId": code,
            "employeeName": name,
            "designation": (designation or "").strip() or None,
            "workMode": (work_mode or "").strip() or None,
        })
        # mark duplicate allocation if employee has >1 distinct project names in history
        # or history contains a different project than current.
        hist = history_names.get(emp_id, set())
        distinct_projects = set(hist)
        distinct_projects.add(norm)
        if len(distinct_projects) > 1:
            bucket["duplicate_allocation_employee_ids"].add(emp_id)
    return grouped


def _employee_project_headcount_source(db: Session) -> dict[str, dict]:
    """Derive project headcount from the shared Employee Directory membership data."""
    grouped = _employee_project_memberships(db)
    result: dict[str, dict] = {}
    for norm, bucket in grouped.items():
        result[norm] = {
            "project_name": bucket["project_name"],
            "head_count": len(bucket["employee_ids"]),
            "duplicate_allocation_count": len(bucket["duplicate_allocation_employee_ids"]),
        }
    return result


@router.get("/workforce/project-headcount")
def get_project_headcount_overview(db: Session = Depends(get_db), _user=Depends(require_permissions("projects.read"))):
    """Project Headcount Overview.

    Head Count is derived from Employee Directory (employees.lob / Current Project),
    not from imported Mark_HC_Split HC values. Mark_HC_Split/project_headcount_rows
    are retained only as project metadata (start/end/stage/action needed).
    """
    meta_rows = list_project_headcount_rows(db)
    employee_counts = _employee_project_headcount_source(db)

    # Project list is derived from Employee Directory assignments (source of truth).
    # Mark_HC_Split/project_headcount_rows provide metadata only (dates/stage/action).
    meta_by_norm: dict[str, ProjectHeadcountRow] = {}
    for r in meta_rows:
        key = _norm_project_name(r.project_name)
        if key and key not in meta_by_norm:
            meta_by_norm[key] = r

    ordered_keys: list[str] = []
    seen: set[str] = set()
    # Employee-derived projects only.
    for k, v in sorted(employee_counts.items(), key=lambda kv: kv[1]["project_name"].lower()):
        if k and k not in seen:
            seen.add(k)
            ordered_keys.append(k)

    try:
        with db.begin_nested():
            custom_columns = _phc_list_columns(db)
            custom_values = _phc_values_for_columns(db, custom_columns)
    except Exception:
        # Prod schema may be missing custom-column anchor columns (0018). Degrade safely
        # so real headcount data still loads; custom columns will appear once migrated.
        try:
            db.rollback()
        except Exception:
            pass
        custom_columns = []
        custom_values = {}

    items: list[dict[str, Any]] = []
    total_headcount = 0
    projects_requiring_action = 0
    stages: set[str] = set()
    for idx, key in enumerate(ordered_keys, start=1):
        meta = meta_by_norm.get(key)
        emp = employee_counts.get(key)
        head_count = int(emp["head_count"]) if emp else 0
        total_headcount += head_count
        stage = (meta.stage if meta and meta.stage else None)
        action_needed = (meta.action_needed if meta and meta.action_needed else None)
        if stage:
            stages.add(stage.strip())
        if action_needed and action_needed.strip():
            projects_requiring_action += 1
        items.append({
            "id": str(meta.id) if meta else f"emp-project-{key}",
            "sno": idx,
            "projectName": meta.project_name if meta else (emp["project_name"] if emp else key),
            "headCount": head_count,
            "startDate": meta.start_date.isoformat() if meta and meta.start_date else None,
            "endDate": meta.end_date.isoformat() if meta and meta.end_date else None,
            "stage": stage,
            "actionNeeded": action_needed,
            "sourceSheet": CANONICAL_SOURCE_SHEET,
            "sourceWorkbook": meta.source_workbook if meta else None,
            "actionNeededIsManual": bool(meta.action_needed_is_manual) if meta else False,
            "headcountSource": "employee_directory",
            "duplicateAllocationCount": int(emp["duplicate_allocation_count"]) if emp else 0,
            "hasMetadata": meta is not None,
            "projectNameNormalized": key,
            "customFields": custom_values.get(key, {}),
        })

    return {
        "data": {
            "items": items,
            "totalProjects": len(items),
            "totalHeadcount": total_headcount,
            "projectsRequiringAction": projects_requiring_action,
            "stages": sorted(s for s in stages if s),
            "sourceSheet": CANONICAL_SOURCE_SHEET,
            "headcountSource": "employee_directory",
            "headcountSourceField": "employees.lob (Current Project / Dashboard_Template.Current Project)",
            "customColumns": [_phc_serialize_column(c) for c in custom_columns],
            "countingRules": {
                "includes": "All non-deleted employees with a non-empty Current Project, regardless of employment lifecycle (ACTIVE/ON_LEAVE/EXITED)",
                "excludes": "Deleted employees and employees with blank Current Project",
                "grouping": "Normalized project name (trim + casefold + collapse whitespace)",
                "multiProjectAllocation": "Counted once per current project; duplicate_allocation_count flags employees with >1 distinct project names in Project 1-5 history/current project",
                "uniqueWorkforceTotals": "Dashboard workforce KPIs remain unique-employee totals; this table shows project allocations derived from employee records",
            },
        }
    }


@router.get("/workforce/projects/{project_id}/employees")
def get_project_employee_breakdown(
    project_id: str,
    projectName: str | None = Query(default=None),
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("employees.read")),
):
    """Employees currently assigned to one project, for the Project Headcount Overview.

    ``project_id`` may be a ProjectHeadcountRow UUID, an employee-derived row id
    (``emp-project-<normalized-name>``), or a raw project name. The optional
    ``projectName`` query parameter takes precedence and is what the dashboard uses.

    Membership is resolved with the exact same rules as the overview headcount
    (all non-deleted employees, Current Project first with assignment fallback,
    normalized project-name matching), so the returned count matches the row.
    """
    memberships = _employee_project_memberships(db)

    display_name = ""
    bucket: dict | None = None
    explicit_name = (projectName or "").strip()

    if explicit_name:
        norm = _norm_project_name(explicit_name)
        bucket = memberships.get(norm)
        display_name = bucket["project_name"] if bucket else explicit_name
    else:
        try:
            row_id = uuid.UUID(project_id)
        except (ValueError, AttributeError):
            row_id = None

        if row_id is not None:
            meta = db.get(ProjectHeadcountRow, row_id)
            if not meta:
                raise HTTPException(status_code=404, detail="Project not found")
            norm = _norm_project_name(meta.project_name)
            bucket = memberships.get(norm)
            display_name = meta.project_name
        elif project_id.startswith("emp-project-"):
            raw_key = project_id[len("emp-project-"):]
            norm = _norm_project_name(raw_key)
            bucket = memberships.get(norm)
            display_name = bucket["project_name"] if bucket else raw_key
        else:
            norm = _norm_project_name(project_id)
            bucket = memberships.get(norm)
            display_name = bucket["project_name"] if bucket else project_id

    employees = bucket["employees"] if bucket else []
    employees = sorted(employees, key=lambda e: (e.get("employeeName") or "").casefold())

    return {
        "data": {
            "projectId": project_id,
            "projectName": display_name,
            "totalEmployees": len(employees),
            "employees": employees,
            "source": "employee_directory",
            "headcountSourceField": "employees.lob (Current Project)",
            "matching": "Normalized project name (trim + casefold + collapse whitespace)",
        }
    }


@router.get("/workforce/project-employees/export")
def export_project_employee_breakdown(
    projectName: str | None = Query(default=None),
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("employees.read")),
):
    """Export project-employee assignments as a standardised 23-column .xlsx.

    Without ``projectName`` this exports every project currently shown in the
    Project Headcount Overview. With ``projectName`` it exports only that project's
    employees (normalized name matching, same as the breakdown endpoint).
    """
    from app.services.employee_export import build_employee_export_workbook

    memberships = _employee_project_memberships(db)
    explicit_name = (projectName or "").strip()

    selected_employee_ids: list[str] = []
    if explicit_name:
        norm = _norm_project_name(explicit_name)
        bucket = memberships.get(norm)
        employees = bucket["employees"] if bucket else []
        selected_employee_ids = [e["id"] for e in employees]
        sheet_name = f"Project Employees"[:31]
    else:
        seen: set[str] = set()
        for bucket in sorted(memberships.values(), key=lambda b: (b.get("project_name") or "").casefold()):
            for e in sorted(bucket.get("employees", []), key=lambda x: (x.get("employeeName") or "").casefold()):
                eid = str(e.get("id") or "")
                if eid and eid not in seen:
                    seen.add(eid)
                    selected_employee_ids.append(eid)
        sheet_name = "Project Employees"

    rows: list[dict[str, Any]] = []
    if selected_employee_ids:
        q = (
            select(Employee)
            .options(
                joinedload(Employee.designation),
                joinedload(Employee.location),
                joinedload(Employee.manager),
                joinedload(Employee.project_history).joinedload(EmployeeProjectHistory.project),
            )
            .where(Employee.deleted_at.is_(None), Employee.employee_code.in_(selected_employee_ids))
        )
        db_rows = db.execute(q).unique().scalars().all()
        by_code = {e.employee_code: e for e in db_rows}
        # Preserve resolved membership order.
        for code in selected_employee_ids:
            e = by_code.get(code)
            if not e:
                continue
            rows.append({
                "id": e.employee_code,
                "employeeCode": e.employee_code,
                "sourceEmployeeId": e.source_employee_id,
                "name": e.full_name,
                "managerName": e.manager_name or (e.manager.full_name if e.manager else None),
                "lob": e.lob,
                "currentProject": e.lob,
                "employmentCategory": e.employment_category,
                "role": e.employment_category,
                "officialEmail": e.official_email or e.email,
                "email": e.email,
                "designation": e.designation.name if e.designation else "",
                "workMode": e.work_mode,
                "location": e.location.name if e.location else (e.location_name or ""),
                "workLocation": e.location_name or (e.location.name if e.location else ""),
                "normalizedLocation": e.normalized_location,
                "joinedOn": e.joined_on.isoformat() if e.joined_on else None,
                "employmentEndDate": e.employment_end_date.isoformat() if e.employment_end_date else None,
                "sapStatus": e.sap_status,
                "firstLwd": e.first_lwd.isoformat() if e.first_lwd else None,
                "secondLwd": e.second_lwd.isoformat() if e.second_lwd else None,
                "thirdLwd": e.third_lwd.isoformat() if e.third_lwd else None,
                "firstLwdRaw": e.first_lwd_raw,
                "secondLwdRaw": e.second_lwd_raw,
                "thirdLwdRaw": e.third_lwd_raw,
                "projectHistory": [
                    {"slot": h.slot, "projectName": h.project_name_snapshot}
                    for h in sorted(e.project_history or [], key=lambda x: x.slot)
                ],
                "language": e.language,
                "opsComments": e.ops_comments,
            })

    content = build_employee_export_workbook(rows, sheet_name=sheet_name)
    filename = f"project-employee-breakdown-{utcnow().strftime('%Y%m%d-%H%M%S')}.xlsx"
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/workforce/project-headcount/export")
def export_project_headcount(db: Session = Depends(get_db), _user=Depends(require_permissions("projects.read"))):
    from openpyxl import Workbook
    from openpyxl.styles import Font
    from openpyxl.utils import get_column_letter
    from openpyxl.worksheet.table import Table, TableStyleInfo

    # Export uses the same Employee Directory-derived headcount as the API/UI.
    overview = get_project_headcount_overview(db=db, _user=_user)
    items = overview["data"]["items"]
    custom_columns = overview["data"].get("customColumns") or []
    # Display order matches dashboard (system columns interleaved with custom columns by anchor).
    system_cols = [
        {"kind": "system", "key": "sno", "label": "S.No."},
        {"kind": "system", "key": "project_name", "label": "Project Name"},
        {"kind": "system", "key": "head_count", "label": "Head Count (Employee Directory)"},
        {"kind": "system", "key": "start_date", "label": "Start Date"},
        {"kind": "system", "key": "end_date", "label": "End Date"},
        {"kind": "system", "key": "stage", "label": "Stage"},
        {"kind": "system", "key": "action_needed", "label": "Action Needed"},
    ]
    render_cols: list[dict[str, Any]] = list(system_cols)
    cols_sorted = sorted(custom_columns, key=lambda c: (int(c.get("position") or 0), str(c.get("label") or "")))
    system_keys = [c["key"] for c in system_cols]
    for col in cols_sorted:
        anchor = str(col.get("anchorKey") or "").strip()
        placement = str(col.get("anchorPlacement") or "after").strip().lower()
        if placement not in ("before", "after"):
            placement = "after"
        target_idx = next((i for i, it in enumerate(render_cols) if it.get("kind") == "system" and it.get("key") == anchor), None)
        if target_idx is None and anchor:
            target_idx = next((i for i, it in enumerate(render_cols) if it.get("kind") == "custom" and str(it.get("id")) == anchor), None)
        if target_idx is None:
            target_idx = next((i for i, it in enumerate(render_cols) if it.get("kind") == "system" and it.get("key") == "action_needed"), len(render_cols) - 1)
            placement = "after"
        insert_at = target_idx + 1 if placement == "after" else target_idx
        render_cols.insert(max(0, min(len(render_cols), insert_at)), {"kind": "custom", "id": col.get("id"), "key": col.get("key"), "label": col.get("label"), "dataType": col.get("dataType")})

    wb = Workbook()
    ws = wb.active
    ws.title = "Project Headcount"
    headers = [str(c.get("label") or c.get("key") or "Column") for c in render_cols]
    ws.append(headers)
    for cell in ws[1]:
        cell.font = Font(bold=True)
    total_headcount = 0
    for idx_row, r in enumerate(items, start=1):
        head_count = int(r.get("headCount") or 0)
        total_headcount += head_count
        custom = r.get("customFields") or {}
        row_vals: list[Any] = []
        for c in render_cols:
            if c.get("kind") == "system":
                k = c.get("key")
                if k == "sno":
                    row_vals.append(r.get("sno") or idx_row)
                elif k == "project_name":
                    row_vals.append(r.get("projectName"))
                elif k == "head_count":
                    row_vals.append(r.get("headCount"))
                elif k == "start_date":
                    row_vals.append(r.get("startDate"))
                elif k == "end_date":
                    row_vals.append(r.get("endDate"))
                elif k == "stage":
                    row_vals.append(r.get("stage") or "")
                elif k == "action_needed":
                    row_vals.append(r.get("actionNeeded") or "")
                else:
                    row_vals.append("")
            else:
                key = str(c.get("key") or "")
                dtype = str(c.get("dataType") or "text")
                raw = custom.get(key)
                if raw in (None, ""):
                    row_vals.append("")
                elif dtype == "number":
                    try:
                        row_vals.append(float(str(raw).replace(",", "")))
                    except Exception:
                        row_vals.append(str(raw))
                elif dtype == "date":
                    try:
                        row_vals.append(date.fromisoformat(str(raw)[:10]))
                    except Exception:
                        row_vals.append(str(raw))
                else:
                    row_vals.append(str(raw))
        ws.append(row_vals)
    total_row_index = len(items) + 2
    total_row: list[Any] = []
    for c in render_cols:
        if c.get("kind") == "system" and c.get("key") == "project_name":
            total_row.append("Total")
        elif c.get("kind") == "system" and c.get("key") == "head_count":
            total_row.append(total_headcount)
        else:
            total_row.append("")
    ws.append(total_row)
    for cell in ws[total_row_index]:
        cell.font = Font(bold=True)

    widths: dict[int, int] = {}
    for idx, c in enumerate(render_cols, start=1):
        if c.get("kind") == "system":
            k = c.get("key")
            widths[idx] = {"sno": 8, "project_name": 28, "head_count": 18, "start_date": 12, "end_date": 12, "stage": 24, "action_needed": 52}.get(k, 14)
        else:
            widths[idx] = 20
    for col, width in widths.items():
        ws.column_dimensions[get_column_letter(col)].width = width
    ws.freeze_panes = "A2"
    last_col = get_column_letter(len(headers))
    ws.auto_filter.ref = f"A1:{last_col}{max(len(items) + 1, 1)}"
    if len(items) >= 1:
        tab = Table(displayName="ProjectHeadcount", ref=f"A1:{last_col}{len(items) + 1}")
        tab.tableStyleInfo = TableStyleInfo(name="TableStyleMedium2", showRowStripes=True)
        ws.add_table(tab)
    headcount_col_idx = next((i + 1 for i, c in enumerate(render_cols) if c.get("kind") == "system" and c.get("key") == "head_count"), None)
    if headcount_col_idx:
        ws.cell(row=total_row_index, column=headcount_col_idx).number_format = "#,##0"
        for row in ws.iter_rows(min_row=2, min_col=headcount_col_idx, max_col=headcount_col_idx, max_row=len(items) + 1):
            for cell in row:
                if isinstance(cell.value, (int, float)):
                    cell.number_format = "#,##0"
    start_col_idx = next((i + 1 for i, c in enumerate(render_cols) if c.get("kind") == "system" and c.get("key") == "start_date"), None)
    end_col_idx = next((i + 1 for i, c in enumerate(render_cols) if c.get("kind") == "system" and c.get("key") == "end_date"), None)
    for cidx in [start_col_idx, end_col_idx]:
        if not cidx:
            continue
        for row in ws.iter_rows(min_row=2, min_col=cidx, max_col=cidx, max_row=len(items) + 1):
            for cell in row:
                if cell.value not in (None, ""):
                    cell.number_format = "yyyy-mm-dd"
    for idx, c in enumerate(render_cols, start=1):
        if c.get("kind") != "custom":
            continue
        dtype = str(c.get("dataType"))
        if dtype == "date":
            for row in ws.iter_rows(min_row=2, min_col=idx, max_col=idx, max_row=len(items) + 1):
                for cell in row:
                    if cell.value not in (None, ""):
                        cell.number_format = "yyyy-mm-dd"
        if dtype == "number":
            for row in ws.iter_rows(min_row=2, min_col=idx, max_col=idx, max_row=len(items) + 1):
                for cell in row:
                    if isinstance(cell.value, (int, float)):
                        cell.number_format = "0.##"

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    filename = f"project-headcount-overview-{utcnow().strftime('%Y%m%d-%H%M%S')}.xlsx"
    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )

async def preview_project_headcount_import(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("imports.write")),
):
    content = await file.read()
    parsed = read_mark_hc_split_workbook(content)
    if parsed is None:
        raise HTTPException(status_code=400, detail="Workbook does not contain Mark_HC_Split sheet")
    preview = build_mark_hc_preview(db, parsed)
    preview["fileName"] = file.filename
    return {"data": preview}


@router.post("/workforce/project-headcount/import/commit")
async def commit_project_headcount_import(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("imports.write")),
    request: Request = None,
):
    content = await file.read()
    parsed = read_mark_hc_split_workbook(content)
    if parsed is None:
        raise HTTPException(status_code=400, detail="Workbook does not contain Mark_HC_Split sheet")
    preview = build_mark_hc_preview(db, parsed)
    if parsed.get("error"):
        raise HTTPException(status_code=400, detail=parsed["error"])
    result = commit_mark_hc_import(
        db,
        rows=preview["rows"],
        workbook_name=file.filename,
        actor_user_id=current.id,
        actor_email=current.email,
        request=request,
    )
    return {"data": {**result, "summary": preview["summary"], "mapping": preview["mapping"]}}

class ProjectHeadcountUpdateIn(BaseModel):
    # Head Count is derived from Employee Directory and is not editable here.
    projectName: str | None = None
    headCount: int | None = None
    startDate: str | None = None
    endDate: str | None = None
    stage: str | None = None
    actionNeeded: str | None = None


class ProjectHeadcountMetadataItem(BaseModel):
    projectName: str = ""
    projectNameNormalized: str | None = None
    startDate: str | None = None
    endDate: str | None = None
    stage: str | None = None
    actionNeeded: str | None = None

    model_config = {"extra": "ignore"}


class ProjectHeadcountMetadataIn(BaseModel):
    items: list[ProjectHeadcountMetadataItem] = []


def _parse_metadata_date(value: str | None, field: str) -> date | None:
    if value is None or not value.strip():
        return None
    try:
        return date.fromisoformat(value.strip()[:10])
    except ValueError:
        raise HTTPException(status_code=422, detail=f"{field} must be a valid YYYY-MM-DD date")


class ProjectHeadcountColumnCreateIn(BaseModel):
    label: str
    dataType: Literal["text", "number", "date", "dropdown"] = "text"
    options: list[str] = []
    # Placement: anchorKey can be a system column key (sno, project_name, head_count, start_date, end_date, stage, action_needed)
    # or a custom column id. anchorPlacement is "before" or "after". Defaults keep legacy append-at-end behavior.
    anchorKey: str | None = None
    anchorPlacement: Literal["before", "after"] = "after"


class ProjectHeadcountCustomValueItem(BaseModel):
    projectName: str = ""
    projectNameNormalized: str | None = None
    project_name: str | None = None
    values: dict[str, Any] = {}

    model_config = {"extra": "ignore"}


class ProjectHeadcountCustomValuesIn(BaseModel):
    items: list[ProjectHeadcountCustomValueItem] = []

    model_config = {"extra": "ignore"}


@router.post("/workforce/project-headcount/columns")
def create_project_headcount_column(
    payload: ProjectHeadcountColumnCreateIn,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("projects.write")),
):
    label = " ".join((payload.label or "").strip().split())
    if not label:
        raise HTTPException(status_code=422, detail="Column name is required")
    if len(label) > 120:
        raise HTTPException(status_code=422, detail="Column name is too long")
    if not re.match(r"^[A-Za-z0-9][A-Za-z0-9 _/\-().#&%+]*$", label):
        raise HTTPException(status_code=422, detail="Column name contains invalid characters")
    norm_label = _phc_norm_label(label)
    if norm_label in PHC_SYSTEM_LABELS:
        raise HTTPException(status_code=409, detail="This column name is reserved by a system column")
    existing = _phc_list_columns(db)
    for c in existing:
        if _phc_norm_label(c.label) == norm_label:
            raise HTTPException(status_code=409, detail="A column with this name already exists")

    data_type = payload.dataType if payload.dataType in PHC_CUSTOM_TYPES else "text"
    options: list[str] = []
    if data_type == "dropdown":
        seen: set[str] = set()
        for opt in payload.options or []:
            o = " ".join(str(opt).strip().split())
            if not o:
                continue
            k = o.casefold()
            if k in seen:
                continue
            seen.add(k)
            options.append(o)
        if not options:
            raise HTTPException(status_code=422, detail="At least one dropdown option is required")

    base_key = _phc_make_key(label)
    existing_keys = {c.key for c in existing}
    key = base_key
    n = 2
    while key in existing_keys:
        suffix = f"_{n}"
        key = f"{base_key[: max(1, 60 - len(suffix))]}{suffix}"
        n += 1

    # Resolve anchor (system column key or existing custom column id)
    anchor_key = (payload.anchorKey or "").strip() or None
    anchor_placement = (payload.anchorPlacement or "after").strip().lower()
    if anchor_placement not in ("before", "after"):
        raise HTTPException(status_code=422, detail="anchorPlacement must be 'before' or 'after'")
    existing_ids = {str(c.id) for c in existing}
    if anchor_key is not None and anchor_key not in PHC_SYSTEM_COLUMN_KEYS and anchor_key not in existing_ids:
        raise HTTPException(status_code=422, detail="Selected anchor column was not found")
    # Default legacy behavior: append at end (after action_needed)
    if anchor_key is None:
        anchor_key = "action_needed"
        anchor_placement = "after"

    # Compute insertion position among current display-ordered custom columns.
    ordered_existing = _phc_display_order(existing)
    next_pos = len(ordered_existing)  # fallback append
    # Build full display list to find insertion index among custom columns only.
    system = PHC_SYSTEM_COLUMN_KEYS
    items: list[tuple[str, str]] = [("sys", k) for k in system]
    for c in ordered_existing:
        # place c using its own anchor (resolver already did this; we need final index)
        pass
    # Use resolver by temporarily including the new column.
    temp = ProjectHeadcountCustomColumn(
        id=uuid.uuid4(),
        key=key,
        label=label,
        data_type=data_type,
        options_json=options,
        position=10**9,
        anchor_key=anchor_key,
        anchor_placement=anchor_placement,
    )
    new_order = _phc_display_order([*existing, temp])
    for idx, c in enumerate(new_order):
        # set position for existing; temp will be set below
        if str(c.id) == str(temp.id):
            next_pos = idx
        else:
            match = next((x for x in existing if str(x.id) == str(c.id)), None)
            if match and match.position != idx:
                match.position = idx
                db.add(match)

    temp.position = next_pos
    col = temp
    db.add(col)
    db.add(AuditLog(
        actor_user_id=current.id,
        actor_email=current.email,
        action=AuditAction.CREATE,
        entity_type="project_headcount_custom_column",
        entity_id=str(col.id),
        new_values={"label": label, "key": key, "dataType": data_type, "options": options, "anchorKey": anchor_key, "anchorPlacement": anchor_placement, "position": next_pos},
        created_at=utcnow(),
        ip_address=request.client.host if request and request.client else None,
        user_agent=request.headers.get("user-agent") if request else None,
    ))
    touch_sync_state(db)
    try:
        db.commit()
    except Exception:
        db.rollback()
        # Prod schema drift (0018 not applied): insert without anchor columns.
        from sqlalchemy import text as _text
        db.execute(_text(
            """
            insert into project_headcount_custom_columns (id, key, label, data_type, options_json, position, created_at, updated_at)
            values (:id, :key, :label, :data_type, cast(:options_json as jsonb), :position, now(), now())
            """
        ), {
            "id": str(col.id),
            "key": col.key,
            "label": col.label,
            "data_type": col.data_type,
            "options_json": json.dumps(col.options_json or []),
            "position": int(col.position or 0),
        })
        # audit/sync best-effort after raw insert
        try:
            db.add(AuditLog(
                actor_user_id=current.id,
                actor_email=current.email,
                action=AuditAction.CREATE,
                entity_type="project_headcount_custom_column",
                entity_id=str(col.id),
                new_values={"label": label, "key": key, "dataType": data_type, "options": options, "anchorKey": None, "anchorPlacement": "after", "position": next_pos, "schemaFallback": True},
                created_at=utcnow(),
                ip_address=request.client.host if request and request.client else None,
                user_agent=request.headers.get("user-agent") if request else None,
            ))
            touch_sync_state(db)
        except Exception:
            pass
        db.commit()
        col.anchor_key = None
        col.anchor_placement = "after"
        return {"data": _phc_serialize_column(col)}
    db.refresh(col)
    return {"data": _phc_serialize_column(col)}


@router.delete("/workforce/project-headcount/columns/{column_id}")
def delete_project_headcount_column(
    column_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("projects.write")),
):
    try:
        col = db.get(ProjectHeadcountCustomColumn, column_id)
    except Exception:
        db.rollback()
        # schema drift fallback
        from sqlalchemy import text as _text
        row = db.execute(_text("select id,key,label,data_type,options_json,position from project_headcount_custom_columns where id=:id"), {"id": str(column_id)}).mappings().first()
        if not row:
            raise HTTPException(status_code=404, detail="Custom column not found")
        col = ProjectHeadcountCustomColumn(id=row["id"], key=row["key"], label=row["label"], data_type=row["data_type"], options_json=row["options_json"] or [], position=row["position"] or 0)
        col.anchor_key = None
        col.anchor_placement = "after"
    if not col:
        raise HTTPException(status_code=404, detail="Custom column not found")
    payload = _phc_serialize_column(col)
    try:
        db.delete(col)
    except Exception:
        db.rollback()
        from sqlalchemy import text as _text
        db.execute(_text("delete from project_headcount_custom_values where column_id=:id"), {"id": str(column_id)})
        db.execute(_text("delete from project_headcount_custom_columns where id=:id"), {"id": str(column_id)})
        db.add(AuditLog(
            actor_user_id=current.id,
            actor_email=current.email,
            action=AuditAction.DELETE,
            entity_type="project_headcount_custom_column",
            entity_id=str(column_id),
            previous_values=payload,
            created_at=utcnow(),
            ip_address=request.client.host if request and request.client else None,
            user_agent=request.headers.get("user-agent") if request else None,
        ))
        touch_sync_state(db)
        db.commit()
        return {"data": {"deleted": True, "id": str(column_id)}}
    db.add(AuditLog(
        actor_user_id=current.id,
        actor_email=current.email,
        action=AuditAction.DELETE,
        entity_type="project_headcount_custom_column",
        entity_id=str(column_id),
        previous_values=payload,
        created_at=utcnow(),
        ip_address=request.client.host if request and request.client else None,
        user_agent=request.headers.get("user-agent") if request else None,
    ))
    touch_sync_state(db)
    db.commit()
    return {"data": {"deleted": True, "id": str(column_id)}}


@router.patch("/workforce/project-headcount/custom-values")
def save_project_headcount_custom_values(
    payload: ProjectHeadcountCustomValuesIn,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("projects.write")),
):
    columns = _phc_list_columns(db)
    cols_by_key = {c.key: c for c in columns}
    if not cols_by_key:
        return {"data": {"updated": 0, "ignored": 0}}

    updated = 0
    ignored = 0
    for item in payload.items or []:
        raw_name = item.projectName or item.project_name or ""
        norm = (item.projectNameNormalized or "").strip().lower() or _norm_project_name(raw_name)
        if not norm:
            continue
        for key, raw_val in (item.values or {}).items():
            col = cols_by_key.get(key)
            if not col:
                ignored += 1
                continue
            value = _phc_validate_value(col.data_type, raw_val, list(col.options_json or []))
            existing = db.execute(
                select(ProjectHeadcountCustomValue).where(
                    ProjectHeadcountCustomValue.column_id == col.id,
                    ProjectHeadcountCustomValue.project_name_normalized == norm,
                )
            ).scalar_one_or_none()
            if value is None:
                if existing is not None:
                    db.delete(existing)
                    updated += 1
                continue
            if existing is None:
                db.add(ProjectHeadcountCustomValue(
                    id=uuid.uuid4(),
                    column_id=col.id,
                    project_name_normalized=norm,
                    value=value,
                ))
                updated += 1
            elif existing.value != value:
                existing.value = value
                existing.updated_at = utcnow()
                updated += 1

    if updated:
        db.add(AuditLog(
            actor_user_id=current.id,
            actor_email=current.email,
            action=AuditAction.UPDATE,
            entity_type="project_headcount_custom_values",
            entity_id="bulk",
            new_values={"updated": updated, "ignored": ignored},
            created_at=utcnow(),
            ip_address=request.client.host if request and request.client else None,
            user_agent=request.headers.get("user-agent") if request else None,
        ))
    touch_sync_state(db)
    db.commit()
    return {"data": {"updated": updated, "ignored": ignored}}


@router.patch("/workforce/project-headcount/metadata")
def save_project_headcount_metadata(
    payload: ProjectHeadcountMetadataIn,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("projects.write")),
):
    """Upsert editable project metadata by normalized project name.

    Employee-derived projects may not have a project_headcount_rows record yet.
    This endpoint creates that metadata record when needed; head count remains
    derived from the Employee Directory and is never written here.
    """
    items = payload.items or []
    if not items:
        return {"data": {"updated": 0, "ignored": 0, "items": []}}

    # Match the overview query: first row per normalized name in project-name order.
    by_norm: dict[str, ProjectHeadcountRow] = {}
    for row in list_project_headcount_rows(db):
        norm = (row.project_name_normalized or _norm_project_name(row.project_name)).strip().casefold()
        if norm and norm not in by_norm:
            by_norm[norm] = row

    updated_rows: list[ProjectHeadcountRow] = []
    ignored = 0
    for item in items:
        norm = _norm_project_name(item.projectNameNormalized or item.projectName)
        if not norm:
            ignored += 1
            continue

        row = by_norm.get(norm)
        created = row is None
        if created:
            display_name = " ".join((item.projectName or norm).split())[:255]
            row = ProjectHeadcountRow(
                id=uuid.uuid4(),
                project_name=display_name,
                project_name_normalized=norm[:255],
                head_count=None,
                source_sheet=CANONICAL_SOURCE_SHEET,
            )
            db.add(row)
            by_norm[norm] = row

        before = (row.start_date, row.end_date, row.stage, row.action_needed)
        if "startDate" in item.model_fields_set:
            row.start_date = _parse_metadata_date(item.startDate, "startDate")
        if "endDate" in item.model_fields_set:
            row.end_date = _parse_metadata_date(item.endDate, "endDate")
        if "stage" in item.model_fields_set:
            row.stage = (item.stage or "").strip()[:120] or None
        if "actionNeeded" in item.model_fields_set:
            row.action_needed = (item.actionNeeded or "").strip() or None
            if row.action_needed:
                row.action_needed_is_manual = True
        after = (row.start_date, row.end_date, row.stage, row.action_needed)
        if created or before != after:
            updated_rows.append(row)

    if updated_rows:
        db.add(AuditLog(
            actor_user_id=current.id,
            actor_email=current.email,
            action=AuditAction.UPDATE,
            entity_type="project_headcount_row",
            entity_id="bulk-metadata",
            new_values={
                "updated": len(updated_rows),
                "projectNames": [r.project_name for r in updated_rows],
            },
            created_at=utcnow(),
            ip_address=request.client.host if request and request.client else None,
            user_agent=request.headers.get("user-agent") if request else None,
        ))
        touch_sync_state(db)
    db.commit()
    for row in updated_rows:
        db.refresh(row)
    return {
        "data": {
            "updated": len(updated_rows),
            "ignored": ignored,
            "items": [serialize_project_headcount_row(row, 0) for row in updated_rows],
        }
    }


@router.patch("/workforce/project-headcount/{row_id}")
def update_project_headcount_row(
    row_id: uuid.UUID,
    payload: ProjectHeadcountUpdateIn,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("projects.write")),
):
    row = db.get(ProjectHeadcountRow, row_id)
    if not row:
        raise HTTPException(status_code=404, detail="Project headcount row not found")
    if "headCount" in payload.model_fields_set and payload.headCount is not None:
        # Explicitly reject: headcount is derived from Employee Directory.
        raise HTTPException(status_code=422, detail="Head Count is derived from Employee Directory (Current Project). Update employee assignments instead.")
    if payload.projectName is not None:
        name = payload.projectName.strip()
        if not name:
            raise HTTPException(status_code=422, detail="Project Name is required")
        norm = " ".join(name.lower().split())
        conflict = db.execute(select(ProjectHeadcountRow).where(ProjectHeadcountRow.source_sheet == row.source_sheet, ProjectHeadcountRow.project_name_normalized == norm, ProjectHeadcountRow.id != row.id)).scalar_one_or_none()
        if conflict:
            raise HTTPException(status_code=409, detail="Another project with this name already exists")
        row.project_name = name
        row.project_name_normalized = norm
    # headCount ignored/blocked above (Employee Directory is source of truth)
    if "startDate" in payload.model_fields_set:
        row.start_date = date.fromisoformat(payload.startDate) if payload.startDate else None
    if "endDate" in payload.model_fields_set:
        row.end_date = date.fromisoformat(payload.endDate) if payload.endDate else None
    if "stage" in payload.model_fields_set:
        row.stage = (payload.stage or "").strip() or None
    if "actionNeeded" in payload.model_fields_set:
        row.action_needed = (payload.actionNeeded or "").strip() or None
        row.action_needed_is_manual = True
    row.updated_at = utcnow()
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.UPDATE, entity_type="project_headcount_row", entity_id=str(row.id), new_values=payload.model_dump(exclude_unset=True), created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    touch_sync_state(db)
    db.commit()
    db.refresh(row)
    return {"data": serialize_project_headcount_row(row, 0)}




@router.get("/workforce/notice-breakdown")
def workforce_notice_breakdown(
    search: str | None = Query(None),
    projectId: str | None = Query(None),
    projectName: str | None = Query(None),
    managerId: str | None = Query(None),
    managerName: str | None = Query(None),
    designation: str | None = Query(None),
    workMode: str | None = Query(None),
    employmentType: str | None = Query(None),
    noticeCategory: str | None = Query(None),
    dateRange: str | None = Query(None),
    page: int = Query(1, ge=1),
    pageSize: int = Query(25, ge=1, le=200),
    sortBy: str = Query("name"),
    sortDirection: Literal["asc", "desc"] = Query("asc"),
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("projects.read")),
):
    """Paginated employees currently serving notice (same rule as workforce KPI)."""
    from app.services.dashboard_service import build_dashboard_model

    model = build_dashboard_model(db, {
        "search": search or "",
        "projectId": projectId or "all",
        "managerId": managerId or "all",
        "designation": designation or "all",
        "employmentType": employmentType or "all",
        "dateRange": dateRange or "all",
    })
    scoped = model["employees"]
    projects_by_id = {p["id"]: p for p in model["allProjects"]}

    # Deduplicate defensively by EMP ID (sourceEmployeeId), then employee code/id.
    seen: set[str] = set()
    notice_rows: list[dict] = []
    for e in scoped:
        if not is_notice_employee(e):
            continue
        key = str(e.get("sourceEmployeeId") or e.get("employeeId") or e.get("id") or "").strip().upper()
        if key in seen:
            continue
        seen.add(key)
        notice_rows.append(e)

    # Optional modal filters by name (for breakdown controls).
    if projectName and projectName.strip():
        wanted = " ".join(projectName.strip().casefold().split())
        filtered_rows: list[dict] = []
        for e in notice_rows:
            proj = projects_by_id.get(e.get("currentProjectId")) if e.get("currentProjectId") else None
            name = " ".join(str((proj.get("name") if proj else None) or e.get("lob") or "").casefold().split())
            if name == wanted:
                filtered_rows.append(e)
        notice_rows = filtered_rows
    if managerName and managerName.strip():
        wanted = " ".join(managerName.strip().casefold().split())
        notice_rows = [e for e in notice_rows if " ".join(str(e.get("managerName") or "").casefold().split()) == wanted]

    # Optional work mode filter (modal control)
    if workMode and workMode.strip():
        wanted = " ".join(workMode.strip().casefold().split())
        notice_rows = [e for e in notice_rows if " ".join(str(e.get("workMode") or "").casefold().split()) == wanted]

    # Counts are computed on the current scoped/filtered set (before category tab filter)
    # so KPI tiles remain stable while the user narrows by category.
    critical_count = sum(1 for e in notice_rows if notice_period_category_for_employee(e) == "critical")
    warning_count = sum(1 for e in notice_rows if notice_period_category_for_employee(e) == "warning")
    normal_count = sum(1 for e in notice_rows if notice_period_category_for_employee(e) == "normal")

    # Notice category filter (critical=0-7, warning=8-14, normal=15+)
    if noticeCategory and noticeCategory.strip().lower() in {"critical", "warning", "normal"}:
        wanted_cat = noticeCategory.strip().lower()
        notice_rows = [e for e in notice_rows if notice_period_category_for_employee(e) == wanted_cat]

    total = len(notice_rows)

    def _project_name(e: dict) -> str:
        proj = projects_by_id.get(e.get("currentProjectId")) if e.get("currentProjectId") else None
        return str((proj.get("name") if proj else None) or e.get("lob") or "")

    def _history_slot(e: dict, slot: int) -> str | None:
        for h in (e.get("projectHistory") or []):
            try:
                if int(h.get("slot") or 0) == slot:
                    return str(h.get("projectName") or "").strip() or None
            except Exception:
                continue
        return None

    def sort_key(e: dict) -> str:
        k = sortBy
        mapping = {
            "empId": str(e.get("sourceEmployeeId") or e.get("employeeCode") or e.get("employeeId") or ""),
            "name": str(e.get("name") or ""),
            "manager": str(e.get("managerName") or ""),
            "project": _project_name(e),
            "currentProject": _project_name(e),
            "role": str(e.get("employmentCategory") or ""),
            "officialEmail": str(e.get("officialEmail") or e.get("email") or ""),
            "designation": str(e.get("designation") or ""),
            "workMode": str(e.get("workMode") or ""),
            "workLocation": str(e.get("location") or e.get("normalizedLocation") or ""),
            "startDate": str(e.get("joinedOn") or ""),
            "endDate": str(e.get("employmentEndDate") or ""),
            "sapStatus": str(e.get("sapStatus") or e.get("noticeStatus") or ""),
            "firstLwd": str(e.get("firstLwd") or ""),
            "secondLwd": str(e.get("secondLwd") or ""),
            "thirdLwd": str(e.get("thirdLwd") or ""),
            "project1": str(_history_slot(e, 1) or ""),
            "project2": str(_history_slot(e, 2) or ""),
            "project3": str(_history_slot(e, 3) or ""),
            "project4": str(_history_slot(e, 4) or ""),
            "project5": str(_history_slot(e, 5) or ""),
            "language": str(e.get("language") or e.get("techLanguage") or ""),
            "opsComments": str(e.get("opsComments") or ""),
        }
        return str(mapping.get(k, e.get("name") or ""))

    reverse = sortDirection == "desc"
    def _urgency_key(e: dict):
        cat = notice_period_category_for_employee(e)
        days = notice_days_remaining(e)
        # Critical first, then warning, then normal (sufficient notice), then unknown.
        rank = {"critical": 0, "warning": 1, "normal": 2}.get(cat or "", 3)
        return (rank, days if days is not None else 9999)

    notice_rows.sort(
        key=lambda e: (_urgency_key(e)[0], _urgency_key(e)[1], sort_key(e).casefold(), str(e.get("name") or "").casefold()),
        reverse=False if not reverse else False,  # urgency always first; secondary respects direction
    )
    # Apply requested sort direction only to the secondary key by sorting in two passes is messy;
    # simpler: if user explicitly sorts non-default, respect direction but still keep urgent rows on top.
    if sortDirection == "desc":
        # Stable re-sort within urgency groups by secondary key desc.
        from itertools import groupby
        grouped = []
        for k, grp in groupby(notice_rows, key=lambda e: _urgency_key(e)):
            items = list(grp)
            items.sort(key=lambda e: (sort_key(e).casefold(), str(e.get("name") or "").casefold()), reverse=True)
            grouped.extend(items)
        notice_rows = grouped

    start = (page - 1) * pageSize
    page_rows = notice_rows[start:start + pageSize]
    data_rows = []
    for idx, e in enumerate(page_rows, start=start + 1):
        proj = projects_by_id.get(e.get("currentProjectId")) if e.get("currentProjectId") else None
        days_remaining = notice_days_remaining(e)
        notice_category = notice_period_category_for_employee(e)
        critical = notice_category == "critical"
        warning = notice_category == "warning"
        normal = notice_category == "normal"
        data_rows.append({
            "sno": idx,
            "id": e.get("id"),
            "empId": e.get("sourceEmployeeId") or e.get("employeeCode") or e.get("employeeId") or "",
            "name": e.get("name"),
            "managerName": e.get("managerName"),
            "currentProject": (proj.get("name") if proj else None) or e.get("lob") or None,
            "role": e.get("employmentCategory") or None,
            "officialEmail": e.get("officialEmail") or e.get("email") or None,
            "designation": e.get("designation") or None,
            "workMode": e.get("workMode") or None,
            "workLocation": e.get("location") or e.get("normalizedLocation") or None,
            "startDate": e.get("joinedOn") or None,
            "endDate": e.get("employmentEndDate") or None,
            "sapStatus": e.get("sapStatus") or e.get("noticeStatus") or None,
            "firstLwd": e.get("firstLwd") or None,
            "secondLwd": e.get("secondLwd") or None,
            "thirdLwd": e.get("thirdLwd") or None,
            "project1": _history_slot(e, 1),
            "project2": _history_slot(e, 2),
            "project3": _history_slot(e, 3),
            "project4": _history_slot(e, 4),
            "project5": _history_slot(e, 5),
            "language": e.get("language") or e.get("techLanguage") or None,
            "opsComments": e.get("opsComments") or None,
            "daysRemaining": days_remaining,
            "noticeCategory": notice_category,
            "criticalNotice": critical,      # 0-7 days
            "warningNotice": warning,        # 8-14 days
            "normalNotice": normal,          # 15+ days
            "noticeAlert": notice_category in {"critical", "warning", "normal"},
        })

    critical_count = sum(1 for e in notice_rows if notice_period_category_for_employee(e) == "critical")
    warning_count = sum(1 for e in notice_rows if notice_period_category_for_employee(e) == "warning")
    normal_count = sum(1 for e in notice_rows if notice_period_category_for_employee(e) == "normal")

    return {"data": {
        "rows": data_rows,
        "total": total,
        "page": page,
        "pageSize": pageSize,
        "workforceTotal": len(scoped),
        "noticePercent": (total / len(scoped)) if scoped else 0,
        "criticalCount": critical_count,
        "warningCount": warning_count,
        "normalCount": normal_count,
        "noticeAlertCount": critical_count + warning_count + normal_count,
    }}
