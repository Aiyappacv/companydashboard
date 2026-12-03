from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permissions
from app.core.time import utcnow
from app.db.session import get_db
from app.models import AuditLog, BusinessUnit, Client, Employee, Project
from app.models.enums import AuditAction, Priority, ProjectLifecycle, WorkType

router = APIRouter(prefix="/projects", tags=["projects"])

WORK_TYPE_MAP = {"Voice":"voice","Non-voice":"non_voice","Back office":"back_office","Quality":"quality","Data":"data","Blended":"blended"}


class ProjectIn(BaseModel):
    name: str
    client: str
    businessUnit: str
    workType: str
    priority: str = "medium"
    managerId: str
    assistantManagerId: str
    operationsManagerId: str
    seniorManagerId: str
    startDate: str
    endDate: str
    eta: str
    projectAHT: float
    actualAHT: float
    plannedProduction: int
    actualProduction: int = 0


@router.post("")
def create_project(payload: ProjectIn, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("projects.write"))):
    client = db.execute(select(Client).where(Client.name == payload.client)).scalar_one_or_none()
    bu = db.execute(select(BusinessUnit).where(BusinessUnit.name == payload.businessUnit)).scalar_one_or_none()
    if not client or not bu: raise HTTPException(status_code=422, detail="Invalid client or business unit")
    mgr = db.execute(select(Employee).where(Employee.employee_code == payload.managerId)).scalar_one_or_none()
    am = db.execute(select(Employee).where(Employee.employee_code == payload.assistantManagerId)).scalar_one_or_none()
    om = db.execute(select(Employee).where(Employee.employee_code == payload.operationsManagerId)).scalar_one_or_none()
    sm = db.execute(select(Employee).where(Employee.employee_code == payload.seniorManagerId)).scalar_one_or_none()
    if not all([mgr, am, om, sm]): raise HTTPException(status_code=422, detail="Invalid manager")
    last = db.execute(select(Project.project_code).order_by(Project.project_code.desc())).scalars().first()
    n = 1052
    if last and last.startswith("FKL-"):
        try: n = int(last.split("-")[1]) + 1
        except: pass
    code = f"FKL-{n}"
    legacy = f"prj-{n}"
    p = Project(id=uuid.uuid4(), legacy_id=legacy, project_code=code, name=payload.name, client_id=client.id, business_unit_id=bu.id,
                work_type=WorkType(WORK_TYPE_MAP.get(payload.workType, payload.workType.lower().replace(' ','_'))),
                priority=Priority(payload.priority), lifecycle_status=ProjectLifecycle.ACTIVE,
                manager_employee_id=mgr.id, assistant_manager_employee_id=am.id, operations_manager_employee_id=om.id, senior_manager_employee_id=sm.id,
                start_date=date.fromisoformat(payload.startDate), end_date=date.fromisoformat(payload.endDate), eta_date=date.fromisoformat(payload.eta),
                project_aht_seconds=Decimal(str(payload.projectAHT)), actual_aht_seconds=Decimal(str(payload.actualAHT)),
                planned_production_units=payload.plannedProduction, actual_production_units=payload.actualProduction, last_updated_at=utcnow(), tint_hex="#c8e7d3")
    db.add(p)
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.CREATE, entity_type="project", entity_id=legacy, new_values=payload.model_dump(), created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    db.commit()
    return {"data": {"id": legacy, "code": code}}


@router.patch("/{project_id}")
def update_project(project_id: str, payload: ProjectIn, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("projects.write"))):
    p = db.execute(select(Project).where(Project.legacy_id == project_id, Project.deleted_at.is_(None))).scalar_one_or_none()
    if not p: raise HTTPException(status_code=404, detail="Project not found")
    prev = {"name": p.name, "eta": str(p.eta_date)}
    client = db.execute(select(Client).where(Client.name == payload.client)).scalar_one_or_none()
    bu = db.execute(select(BusinessUnit).where(BusinessUnit.name == payload.businessUnit)).scalar_one_or_none()
    mgr = db.execute(select(Employee).where(Employee.employee_code == payload.managerId)).scalar_one_or_none()
    am = db.execute(select(Employee).where(Employee.employee_code == payload.assistantManagerId)).scalar_one_or_none()
    om = db.execute(select(Employee).where(Employee.employee_code == payload.operationsManagerId)).scalar_one_or_none()
    sm = db.execute(select(Employee).where(Employee.employee_code == payload.seniorManagerId)).scalar_one_or_none()
    if client: p.client_id = client.id
    if bu: p.business_unit_id = bu.id
    if mgr: p.manager_employee_id = mgr.id
    if am: p.assistant_manager_employee_id = am.id
    if om: p.operations_manager_employee_id = om.id
    if sm: p.senior_manager_employee_id = sm.id
    p.name = payload.name
    p.work_type = WorkType(WORK_TYPE_MAP.get(payload.workType, payload.workType.lower().replace(' ','_')))
    p.priority = Priority(payload.priority)
    p.start_date = date.fromisoformat(payload.startDate)
    p.end_date = date.fromisoformat(payload.endDate)
    p.eta_date = date.fromisoformat(payload.eta)
    p.project_aht_seconds = Decimal(str(payload.projectAHT))
    p.actual_aht_seconds = Decimal(str(payload.actualAHT))
    p.planned_production_units = payload.plannedProduction
    p.actual_production_units = payload.actualProduction
    p.last_updated_at = utcnow()
    p.updated_by_user_id = current.id
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.UPDATE, entity_type="project", entity_id=project_id, previous_values=prev, new_values=payload.model_dump(), created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    db.commit()
    return {"data": {"id": project_id}}


@router.delete("/{project_id}")
def delete_project(project_id: str, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("projects.delete"))):
    p = db.execute(select(Project).where(Project.legacy_id == project_id, Project.deleted_at.is_(None))).scalar_one_or_none()
    if not p: raise HTTPException(status_code=404, detail="Project not found")
    p.deleted_at = utcnow()
    p.updated_by_user_id = current.id
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.DELETE, entity_type="project", entity_id=project_id, previous_values={"deleted": False}, new_values={"deleted": True}, created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    db.commit()
    return {"ok": True}
