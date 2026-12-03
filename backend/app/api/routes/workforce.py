from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permissions
from app.core.time import utcnow
from app.db.session import get_db
from app.models import AuditLog, Designation, Employee, EmployeeMovement, Project, ProjectAssignment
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

