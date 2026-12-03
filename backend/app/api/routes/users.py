from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permissions
from app.core.security import hash_password
from app.core.time import utcnow
from app.db.session import get_db
from app.models import AppUser, AuditLog, Employee, Permission, RolePermission, UserPermissionOverride
from app.models.enums import AppRole, AuditAction, PermissionEffect

router = APIRouter(prefix="/users", tags=["users"])


class UserCreate(BaseModel):
    email: EmailStr
    password: str
    fullName: str
    role: str = "VIEWER"
    employeeId: str | None = None


class UserUpdate(BaseModel):
    fullName: str | None = None
    role: str | None = None
    isActive: bool | None = None
    employeeId: str | None = None


class PermissionOverrideIn(BaseModel):
    permissionKey: str
    effect: str  # GRANT or DENY


@router.get("")
def list_users(db: Session = Depends(get_db), _user=Depends(require_permissions("users.read"))):
    rows = db.execute(select(AppUser).where(AppUser.deleted_at.is_(None)).order_by(AppUser.created_at.desc())).scalars().all()
    out = []
    for u in rows:
        emp_code = None
        if u.employee_id:
            e = db.get(Employee, u.employee_id)
            emp_code = e.employee_code if e else None
        out.append({"id": str(u.id), "email": u.email, "fullName": u.full_name, "role": u.role.value, "isActive": u.is_active, "employeeId": emp_code, "lastLoginAt": u.last_login_at.isoformat() if u.last_login_at else None})
    return {"data": out}


@router.get("/permissions")
def list_permissions(db: Session = Depends(get_db), _user=Depends(require_permissions("users.read"))):
    rows = db.execute(select(Permission).order_by(Permission.category, Permission.key)).scalars().all()
    return {"data": [{"key": p.key, "description": p.description, "category": p.category, "isSensitive": p.is_sensitive} for p in rows]}


@router.post("")
def create_user(payload: UserCreate, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("users.write"))):
    email = payload.email.lower()
    exists = db.execute(select(AppUser).where(AppUser.email == email)).scalar_one_or_none()
    if exists:
        raise HTTPException(status_code=409, detail="Email already exists")
    emp = db.execute(select(Employee).where(Employee.employee_code == payload.employeeId)).scalar_one_or_none() if payload.employeeId else None
    u = AppUser(id=uuid.uuid4(), email=email, password_hash=hash_password(payload.password), full_name=payload.fullName, role=AppRole(payload.role), employee_id=emp.id if emp else None, is_active=True, must_change_password=True)
    db.add(u)
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.CREATE, entity_type="user", entity_id=str(u.id), new_values={"email": email, "role": payload.role, "fullName": payload.fullName}, created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    db.commit()
    return {"data": {"id": str(u.id)}}


@router.patch("/{user_id}")
def update_user(user_id: str, payload: UserUpdate, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("users.write"))):
    u = db.get(AppUser, uuid.UUID(user_id))
    if not u or u.deleted_at is not None:
        raise HTTPException(status_code=404, detail="User not found")
    prev = {"fullName": u.full_name, "role": u.role.value, "isActive": u.is_active}
    if payload.fullName is not None: u.full_name = payload.fullName
    if payload.role is not None:
        if u.role == AppRole.SUPERUSER and payload.role != "SUPERUSER":
            count = db.execute(select(AppUser).where(AppUser.role == AppRole.SUPERUSER, AppUser.is_active.is_(True), AppUser.deleted_at.is_(None))).scalars().all()
            if len(count) <= 1:
                raise HTTPException(status_code=409, detail="Cannot demote the last active superuser")
        u.role = AppRole(payload.role)
    if payload.isActive is not None:
        if u.role == AppRole.SUPERUSER and not payload.isActive:
            count = db.execute(select(AppUser).where(AppUser.role == AppRole.SUPERUSER, AppUser.is_active.is_(True), AppUser.deleted_at.is_(None))).scalars().all()
            if len(count) <= 1:
                raise HTTPException(status_code=409, detail="Cannot deactivate the last active superuser")
        u.is_active = payload.isActive
    if payload.employeeId is not None:
        emp = db.execute(select(Employee).where(Employee.employee_code == payload.employeeId)).scalar_one_or_none()
        u.employee_id = emp.id if emp else None
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.UPDATE, entity_type="user", entity_id=str(u.id), previous_values=prev, new_values={"fullName": u.full_name, "role": u.role.value, "isActive": u.is_active}, created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    db.commit()
    return {"ok": True}


@router.get("/{user_id}/permissions")
def get_user_permissions(user_id: str, db: Session = Depends(get_db), _user=Depends(require_permissions("users.read"))):
    u = db.get(AppUser, uuid.UUID(user_id))
    if not u: raise HTTPException(status_code=404, detail="User not found")
    defaults = db.execute(select(RolePermission.permission_key).where(RolePermission.role == u.role)).scalars().all()
    overrides = db.execute(select(UserPermissionOverride).where(UserPermissionOverride.user_id == u.id)).scalars().all()
    return {"data": {"defaults": defaults, "overrides": [{"permissionKey": o.permission_key, "effect": o.effect.value} for o in overrides]}}


@router.put("/{user_id}/permissions")
def set_user_permissions(user_id: str, payload: list[PermissionOverrideIn], request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("users.write"))):
    u = db.get(AppUser, uuid.UUID(user_id))
    if not u: raise HTTPException(status_code=404, detail="User not found")
    db.execute(UserPermissionOverride.__table__.delete().where(UserPermissionOverride.user_id == u.id))
    for ov in payload:
        db.add(UserPermissionOverride(user_id=u.id, permission_key=ov.permissionKey, effect=PermissionEffect(ov.effect), granted_by_user_id=current.id, created_at=utcnow()))
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.UPDATE, entity_type="user_permissions", entity_id=str(u.id), new_values=[o.model_dump() for o in payload], created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    db.commit()
    return {"ok": True}
