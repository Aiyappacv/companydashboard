from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permissions
from app.core.time import utcnow
from app.db.session import get_db
from app.models import AuditLog, Designation, Employee, EmployeeMovement, Project, ProjectAssignment
from sqlalchemy.orm import aliased, joinedload
from app.models.enums import AuditAction, EmploymentType, MovementType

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
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.CREATE, entity_type="movement", entity_id=m.legacy_id, new_values=payload.model_dump(), created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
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


@router.get("/workforce/employee-status-summary")
def workforce_employee_status_summary(db: Session = Depends(get_db), _user=Depends(require_permissions("projects.read"))):
    from app.services.dashboard_service import build_dashboard_model
    model = build_dashboard_model(db, {})
    emps = model.get("allEmployees") or model.get("employees") or []
    total = len(emps)
    active = 0
    inactive = 0
    for e in emps:
        lc = (e.get("employmentLifecycle") or "ACTIVE").upper()
        if lc == "EXITED":
            inactive += 1
        else:
            # ACTIVE and ON_LEAVE count as active per instruction intent? 
            # "Active Employees" usually means currently employed/active in system; ON_LEAVE is still active employee.
            active += 1
    return {
        "data": {
            "totalWorkforce": total,
            "activeEmployees": active,
            "inactiveEmployees": inactive,
            "activePercent": (active / total) if total else 0,
            "inactivePercent": (inactive / total) if total else 0,
        }
    }


@router.get("/workforce/employees-by-status")
def workforce_employees_by_status(
    status: Literal["active", "inactive"] = Query("active"),
    search: str | None = Query(None),
    designation: str | None = Query(None),
    employmentType: str | None = Query(None),
    projectId: str | None = Query(None),
    sort: str | None = Query(None),  # e.g. name_asc, name_desc, designation_asc, joinedOn_desc
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("projects.read")),
):
    from app.services.dashboard_service import build_dashboard_model
    model = build_dashboard_model(db, {})
    emps = list(model.get("allEmployees") or [])

    # Filter by status: inactive = EXITED; active = ACTIVE or ON_LEAVE (still employed/active context)
    def is_inactive(e):
        lc = (e.get("employmentLifecycle") or "ACTIVE").upper()
        return lc == "EXITED"

    if status == "inactive":
        emps = [e for e in emps if is_inactive(e)]
    else:
        emps = [e for e in emps if not is_inactive(e)]

    if search:
        q = search.strip().lower()
        emps = [e for e in emps if q in (e.get("name") or "").lower() or q in (e.get("email") or "").lower() or q in (e.get("id") or "").lower() or q in (e.get("officialEmail") or "").lower()]

    if designation and designation != "all":
        emps = [e for e in emps if (e.get("designation") or "") == designation]

    if employmentType and employmentType != "all":
        emps = [e for e in emps if (e.get("employmentType") or "") == employmentType]

    if projectId and projectId != "all":
        emps = [e for e in emps if (e.get("currentProjectId") or None) == projectId]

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
        lifecycle = (emp.employment_status.value if emp.employment_status else "ACTIVE")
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
    all_projects = set()
    all_managers = set()
    all_work_modes = set()
    allocated_count = 0
    multiple_count = 0

    for item in emp_map.values():
        assignments = item["assignments"]
        # Fallback: employee has a Current Project (Dashboard_Template) but no assignment row.
        # Resolve project dates from Mark_HC_Split by normalized project name.
        if not assignments:
            cp = (item.get("currentProject") or "").strip()
            if cp:
                hc = mark_hc.get(_norm_project_name(cp))
                assignments = [{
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
                }]
                item["assignments"] = assignments

        if item["manager"]:
            all_managers.add(item["manager"])
        if item["workMode"]:
            all_work_modes.add(item["workMode"])
        active_assignments = [a for a in assignments if a["isActiveAssignment"]]
        effective = active_assignments or assignments
        distinct_project_count = len({a["projectId"] for a in effective})
        if distinct_project_count > 0:
            allocated_count += 1
        if distinct_project_count > 1:
            multiple_count += 1
        for a in effective:
            all_projects.add(a["projectName"])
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
            "projectCount": distinct_project_count,
            "multipleProjects": distinct_project_count > 1,
            "assignments": effective,
        })

    # apply row-level filters
    q = (search or "").strip().lower()
    filtered = []
    for emp in employees_payload:
        if q and q not in emp["employeeName"].lower() and q not in (emp["employeeId"] or "").lower():
            continue
        if manager and manager != "all" and (emp.get("manager") or "") != manager:
            # also match if any assignment manager matches
            if not any((a.get("manager") or "") == manager for a in emp["assignments"]):
                continue
        if workMode and workMode != "all" and (emp.get("workMode") or "") != workMode:
            continue
        if project and project != "all":
            if not any(a["projectName"] == project for a in emp["assignments"]):
                continue
        if projectId and projectId != "all":
            if not any(str(a.get("projectId") or "") == str(projectId) for a in emp["assignments"]):
                # also allow current project match by project id lookup is not available here; keep strict
                continue
        filtered.append(emp)

    # build final rows
    for emp in filtered:
        if emp["assignments"]:
            for a in emp["assignments"]:
                if project and project != "all" and a["projectName"] != project:
                    continue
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

    # KPI counts based on filtered employees (matching view)
    filtered_allocated = sum(1 for e in filtered if e["projectCount"] > 0)
    filtered_multiple = sum(1 for e in filtered if e["multipleProjects"])
    filtered_unallocated = len(filtered) - filtered_allocated
    distinct_projects = len({r["projectName"] for r in table_rows if r.get("projectName")})

    total_rows = len(table_rows)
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
                "projects": sorted(all_projects),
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


@router.get("/workforce/project-headcount")
def get_project_headcount_overview(db: Session = Depends(get_db), _user=Depends(require_permissions("projects.read"))):
    rows = list_project_headcount_rows(db)
    items = [serialize_project_headcount_row(r, i + 1) for i, r in enumerate(rows)]
    total_headcount = sum((r.head_count or 0) for r in rows)
    stages = sorted({(r.stage or "").strip() for r in rows if (r.stage or "").strip()})
    projects_requiring_action = sum(1 for r in rows if (r.action_needed or "").strip())
    return {
        "data": {
            "items": items,
            "totalProjects": len(items),
            "totalHeadcount": total_headcount,
            "projectsRequiringAction": projects_requiring_action,
            "stages": stages,
            "sourceSheet": CANONICAL_SOURCE_SHEET,
        }
    }


@router.get("/workforce/project-headcount/export")
def export_project_headcount(db: Session = Depends(get_db), _user=Depends(require_permissions("projects.read"))):
    from openpyxl import Workbook
    from openpyxl.styles import Font
    from openpyxl.utils import get_column_letter
    from openpyxl.worksheet.table import Table, TableStyleInfo

    rows = list_project_headcount_rows(db)
    wb = Workbook()
    ws = wb.active
    ws.title = "Project Headcount"
    headers = ["Project Name", "Head Count", "Start Date", "End Date", "Stage", "Action Needed"]
    ws.append(headers)
    for cell in ws[1]:
        cell.font = Font(bold=True)
    for r in rows:
        ws.append([
            r.project_name,
            r.head_count,
            r.start_date,
            r.end_date,
            r.stage or "",
            r.action_needed or "",
        ])
    # widths
    widths = {1: 28, 2: 12, 3: 12, 4: 12, 5: 24, 6: 52}
    for col, width in widths.items():
        ws.column_dimensions[get_column_letter(col)].width = width
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:F{max(len(rows) + 1, 1)}"
    if len(rows) >= 1:
        tab = Table(displayName="ProjectHeadcount", ref=f"A1:F{len(rows) + 1}")
        tab.tableStyleInfo = TableStyleInfo(name="TableStyleMedium2", showRowStripes=True)
        ws.add_table(tab)
    # date format
    for row in ws.iter_rows(min_row=2, min_col=3, max_col=4, max_row=len(rows) + 1):
        for cell in row:
            cell.number_format = "yyyy-mm-dd"

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    filename = f"project-headcount-overview-{utcnow().strftime('%Y%m%d-%H%M%S')}.xlsx"
    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/workforce/project-headcount/import/preview")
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
    projectName: str | None = None
    headCount: int | None = None
    startDate: str | None = None
    endDate: str | None = None
    stage: str | None = None
    actionNeeded: str | None = None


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
    if "headCount" in payload.model_fields_set:
        row.head_count = payload.headCount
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
    db.commit()
    db.refresh(row)
    return {"data": serialize_project_headcount_row(row, 0)}

