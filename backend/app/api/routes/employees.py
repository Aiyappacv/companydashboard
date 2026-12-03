from __future__ import annotations

from datetime import date
from decimal import Decimal
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import CurrentUser, require_permissions
from app.core.time import utcnow
from app.db.session import get_db
from app.models import AuditLog, Designation, Employee, EmployeeSkill, Location, Skill
from app.models.enums import AuditAction, EmployeeLifecycle, EmploymentType, ManagerRole

router = APIRouter(prefix="/employees", tags=["employees"])


class EmployeeIn(BaseModel):
    name: str
    email: str
    designation: str
    employmentType: str
    location: str
    managerId: str | None = None
    joinedOn: str
    weeklyCapacityHours: float = 40
    expectedAHT: float = 0
    actualAHT: float = 0
    status: str | None = None
    skills: list[str] = []


@router.get("")
def list_employees(db: Session = Depends(get_db), _user=Depends(require_permissions("employees.read"))):
    rows = db.execute(select(Employee).options(joinedload(Employee.designation), joinedload(Employee.location), joinedload(Employee.manager), joinedload(Employee.skills).joinedload(EmployeeSkill.skill)).where(Employee.deleted_at.is_(None)).order_by(Employee.employee_code)).unique().scalars().all()
    def _et(e):
        if not e.employment_type:
            return "Other"
        return {"FTE": "FTE", "CONTRACT": "Contract", "OTHER": "Other"}.get(e.employment_type.value, e.employment_type.value)
    return {"data": [{"id": e.employee_code, "name": e.full_name, "email": e.email, "designation": e.designation.name if e.designation else "", "employmentType": _et(e), "location": e.location.name if e.location else "", "managerId": e.manager.employee_code if e.manager else None, "joinedOn": e.joined_on.isoformat() if e.joined_on else None, "skills": [s.skill.name for s in e.skills if s.skill]} for e in rows]}


@router.post("")
def create_employee(payload: EmployeeIn, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("employees.write"))):
    des = db.execute(select(Designation).where(Designation.name == payload.designation)).scalar_one_or_none()
    loc = db.execute(select(Location).where(Location.name == payload.location)).scalar_one_or_none()
    if not des or not loc:
        raise HTTPException(status_code=422, detail="Invalid designation or location")
    mgr = db.execute(select(Employee).where(Employee.employee_code == payload.managerId)).scalar_one_or_none() if payload.managerId else None
    # generate next code
    last = db.execute(select(Employee.employee_code).order_by(Employee.employee_code.desc())).scalars().first()
    n = 1
    if last and last.startswith("FKL-"):
        try: n = int(last.split("-")[1]) + 1
        except: n = 1
    code = f"FKL-{n:03d}"
    emp = Employee(
        id=uuid.uuid4(), employee_code=code, full_name=payload.name, email=payload.email.lower(), designation_id=des.id,
        employment_type=EmploymentType[payload.employmentType.upper()] if payload.employmentType.upper() in EmploymentType.__members__ else EmploymentType.OTHER,
        manager_id=mgr.id if mgr else None, location_id=loc.id, joined_on=date.fromisoformat(payload.joinedOn),
        weekly_capacity_hours=Decimal(str(payload.weeklyCapacityHours)), expected_aht_seconds=Decimal(str(payload.expectedAHT)),
        actual_aht_seconds=Decimal(str(payload.actualAHT)), employment_status=EmployeeLifecycle.ACTIVE,
    )
    db.add(emp)
    db.flush()
    for sname in payload.skills:
        sk = db.execute(select(Skill).where(Skill.name == sname)).scalar_one_or_none()
        if sk: db.add(EmployeeSkill(employee_id=emp.id, skill_id=sk.id))
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.CREATE, entity_type="employee", entity_id=code, new_values=payload.model_dump(), created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    db.commit()
    return {"data": {"id": code}}


@router.patch("/{employee_code}")
def update_employee(employee_code: str, payload: EmployeeIn, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("employees.write"))):
    emp = db.execute(select(Employee).where(Employee.employee_code == employee_code, Employee.deleted_at.is_(None))).scalar_one_or_none()
    if not emp: raise HTTPException(status_code=404, detail="Employee not found")
    prev = {"name": emp.full_name, "email": emp.email}
    des = db.execute(select(Designation).where(Designation.name == payload.designation)).scalar_one_or_none()
    loc = db.execute(select(Location).where(Location.name == payload.location)).scalar_one_or_none()
    mgr = db.execute(select(Employee).where(Employee.employee_code == payload.managerId)).scalar_one_or_none() if payload.managerId else None
    if des: emp.designation_id = des.id
    if loc: emp.location_id = loc.id
    emp.full_name = payload.name; emp.email = payload.email.lower()
    emp.employment_type = EmploymentType[payload.employmentType.upper()] if payload.employmentType.upper() in EmploymentType.__members__ else EmploymentType.OTHER
    emp.manager_id = mgr.id if mgr else None
    emp.joined_on = date.fromisoformat(payload.joinedOn)
    emp.weekly_capacity_hours = Decimal(str(payload.weeklyCapacityHours))
    emp.expected_aht_seconds = Decimal(str(payload.expectedAHT))
    emp.actual_aht_seconds = Decimal(str(payload.actualAHT))
    emp.updated_by_user_id = current.id
    db.execute(EmployeeSkill.__table__.delete().where(EmployeeSkill.employee_id == emp.id))
    for sname in payload.skills:
        sk = db.execute(select(Skill).where(Skill.name == sname)).scalar_one_or_none()
        if sk: db.add(EmployeeSkill(employee_id=emp.id, skill_id=sk.id))
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.UPDATE, entity_type="employee", entity_id=employee_code, previous_values=prev, new_values=payload.model_dump(), created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    db.commit()
    return {"data": {"id": employee_code}}


@router.delete("/{employee_code}")
def delete_employee(employee_code: str, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("employees.delete"))):
    emp = db.execute(select(Employee).where(Employee.employee_code == employee_code, Employee.deleted_at.is_(None))).scalar_one_or_none()
    if not emp: raise HTTPException(status_code=404, detail="Employee not found")
    emp.deleted_at = utcnow()
    emp.updated_by_user_id = current.id
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.DELETE, entity_type="employee", entity_id=employee_code, previous_values={"deleted": False}, new_values={"deleted": True}, created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    db.commit()
    return {"ok": True}
