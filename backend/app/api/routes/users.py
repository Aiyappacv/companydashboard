from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permissions, require_superuser
from app.core.security import hash_password
from app.core.time import utcnow
from app.db.session import get_db
from app.services.sync import touch_sync_state
from app.models import AppUser, AuditLog, Employee, Permission, Role, RolePermission, UserPermissionOverride
from app.models.enums import AuditAction, PermissionEffect
from app.services.rbac_service import ensure_rbac_schema, effective_permissions as compute_effective_permissions, role_permission_keys
from app.models.imports import ImportBatch
from app.models.reporting import ReportRun

router = APIRouter(prefix="/users", tags=["users"])


class UserCreate(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)
    fullName: str
    role: str = "VIEWER"
    employeeId: str | None = None
    isActive: bool = True
    # optional per-user overrides: [{permissionKey,effect}] effect GRANT|DENY
    permissionOverrides: list[dict] = Field(default_factory=list)


class UserUpdate(BaseModel):
    fullName: str | None = None
    role: str | None = None
    isActive: bool | None = None
    employeeId: str | None = None
    password: str | None = Field(default=None, min_length=8)


class PermissionOverrideIn(BaseModel):
    permissionKey: str
    effect: str  # GRANT or DENY


def _serialize_user(db: Session, u: AppUser) -> dict:
    emp_code = None
    if u.employee_id:
        e = db.get(Employee, u.employee_id)
        emp_code = e.employee_code if e else None
    return {
        "id": str(u.id),
        "email": u.email,
        "fullName": u.full_name,
        "role": (u.role or "VIEWER").upper(),
        "isActive": u.is_active,
        "employeeId": emp_code,
        "lastLoginAt": u.last_login_at.isoformat() if u.last_login_at else None,
        "createdAt": u.created_at.isoformat() if u.created_at else None,
    }


def _ensure_role_exists(db: Session, role_key: str) -> Role:
    role = db.get(Role, role_key.upper())
    if not role or not role.is_active:
        raise HTTPException(status_code=400, detail="Invalid or inactive role")
    return role


def _ensure_not_last_superuser_demote(db: Session, user: AppUser, *, new_role: str | None = None, new_active: bool | None = None):
    is_super = (user.role or "").upper() == "SUPERUSER"
    removing_super = is_super and ((new_role is not None and new_role.upper() != "SUPERUSER") or (new_active is False))
    if not removing_super:
        return
    count = db.execute(
        select(AppUser).where(AppUser.role == "SUPERUSER", AppUser.is_active.is_(True), AppUser.deleted_at.is_(None))
    ).scalars().all()
    if len(count) <= 1:
        raise HTTPException(status_code=409, detail="Cannot demote/deactivate the last active superuser")


def _apply_overrides(db: Session, user: AppUser, overrides: list[dict], actor_id: uuid.UUID):
    valid_keys = set(db.execute(select(Permission.key)).scalars().all())
    db.execute(UserPermissionOverride.__table__.delete().where(UserPermissionOverride.user_id == user.id))
    seen = set()
    for ov in overrides:
        key = str((ov or {}).get("permissionKey") or "").strip()
        effect = str((ov or {}).get("effect") or "").strip().upper()
        if not key or key not in valid_keys or key in seen:
            continue
        if effect not in {"GRANT", "DENY"}:
            continue
        seen.add(key)
        db.add(UserPermissionOverride(user_id=user.id, permission_key=key, effect=PermissionEffect(effect), granted_by_user_id=actor_id, created_at=utcnow()))


@router.get("")
def list_users(db: Session = Depends(get_db), _user=Depends(require_permissions("users.read"))):
    ensure_rbac_schema(db)
    rows = db.execute(select(AppUser).where(AppUser.deleted_at.is_(None)).order_by(AppUser.created_at.desc())).scalars().all()
    return {"data": [_serialize_user(db, u) for u in rows]}


@router.get("/permissions")
def list_permissions(db: Session = Depends(get_db), _user=Depends(require_permissions("users.read"))):
    ensure_rbac_schema(db)
    rows = db.execute(select(Permission).order_by(Permission.category, Permission.key)).scalars().all()
    return {"data": [{"key": p.key, "description": p.description, "category": p.category, "isSensitive": p.is_sensitive} for p in rows]}


@router.get("/roles")
def list_roles_for_users(db: Session = Depends(get_db), _user=Depends(require_permissions("users.read"))):
    ensure_rbac_schema(db)
    rows = db.execute(select(Role).where(Role.is_active.is_(True)).order_by(Role.is_system.desc(), Role.name.asc())).scalars().all()
    return {"data": [{"key": r.key, "name": r.name, "description": r.description, "isSystem": r.is_system} for r in rows]}


@router.post("")
def create_user(payload: UserCreate, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("users.write"))):
    ensure_rbac_schema(db)
    email = payload.email.lower()
    exists = db.execute(select(AppUser).where(AppUser.email == email)).scalar_one_or_none()
    if exists:
        raise HTTPException(status_code=409, detail="Email already exists")
    role = _ensure_role_exists(db, payload.role)
    if role.key == "SUPERUSER" and (current.role or "").upper() != "SUPERUSER":
        raise HTTPException(status_code=403, detail="Only SUPERUSER can create a SUPERUSER")
    emp = db.execute(select(Employee).where(Employee.employee_code == payload.employeeId)).scalar_one_or_none() if payload.employeeId else None
    if payload.employeeId and not emp:
        raise HTTPException(status_code=400, detail="Employee code not found")

    u = AppUser(
        id=uuid.uuid4(),
        email=email,
        password_hash=hash_password(payload.password),
        full_name=payload.fullName.strip(),
        role=role.key,
        employee_id=emp.id if emp else None,
        is_active=bool(payload.isActive),
        must_change_password=True,
        created_by_user_id=current.id,
        created_at=utcnow(),
        updated_at=utcnow(),
    )
    db.add(u)
    db.flush()
    _apply_overrides(db, u, payload.permissionOverrides or [], current.id)
    db.add(AuditLog(
        actor_user_id=current.id, actor_email=current.email, action=AuditAction.CREATE, entity_type="user", entity_id=str(u.id),
        new_values={"email": email, "role": role.key, "fullName": u.full_name, "isActive": u.is_active, "employeeId": payload.employeeId or None},
        created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent"),
    ))
    touch_sync_state(db)
    db.commit()
    return {"data": _serialize_user(db, u)}


@router.patch("/{user_id}")
def update_user(user_id: str, payload: UserUpdate, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("users.write"))):
    ensure_rbac_schema(db)
    u = db.get(AppUser, uuid.UUID(user_id))
    if not u or u.deleted_at is not None:
        raise HTTPException(status_code=404, detail="User not found")
    prev = _serialize_user(db, u)

    if payload.role is not None:
        role = _ensure_role_exists(db, payload.role)
        if role.key == "SUPERUSER" and (current.role or "").upper() != "SUPERUSER":
            raise HTTPException(status_code=403, detail="Only SUPERUSER can assign SUPERUSER role")
        _ensure_not_last_superuser_demote(db, u, new_role=role.key)
        u.role = role.key
    if payload.fullName is not None:
        u.full_name = payload.fullName.strip()
    if payload.isActive is not None:
        _ensure_not_last_superuser_demote(db, u, new_active=bool(payload.isActive))
        # prevent self-deactivation
        if str(u.id) == str(current.id) and not bool(payload.isActive):
            raise HTTPException(status_code=409, detail="You cannot deactivate your own account")
        u.is_active = bool(payload.isActive)
    if payload.employeeId is not None:
        code = payload.employeeId.strip()
        if code == "":
            u.employee_id = None
        else:
            emp = db.execute(select(Employee).where(Employee.employee_code == code)).scalar_one_or_none()
            if not emp:
                raise HTTPException(status_code=400, detail="Employee code not found")
            u.employee_id = emp.id
    if payload.password:
        u.password_hash = hash_password(payload.password)
        u.must_change_password = True

    u.updated_at = utcnow()
    db.add(AuditLog(
        actor_user_id=current.id, actor_email=current.email, action=AuditAction.UPDATE, entity_type="user", entity_id=str(u.id),
        previous_values=prev, new_values=_serialize_user(db, u),
        created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent"),
    ))
    touch_sync_state(db)
    db.commit()
    return {"data": _serialize_user(db, u)}


@router.get("/{user_id}/permissions")
def get_user_permissions(user_id: str, db: Session = Depends(get_db), _user=Depends(require_permissions("users.read"))):
    ensure_rbac_schema(db)
    u = db.get(AppUser, uuid.UUID(user_id))
    if not u or u.deleted_at is not None:
        raise HTTPException(status_code=404, detail="User not found")
    defaults = role_permission_keys(db, (u.role or "VIEWER").upper())
    overrides = db.execute(select(UserPermissionOverride).where(UserPermissionOverride.user_id == u.id)).scalars().all()
    effective = sorted(compute_effective_permissions(db, u))
    return {
        "data": {
            "role": (u.role or "VIEWER").upper(),
            "defaults": defaults,
            "overrides": [{"permissionKey": o.permission_key, "effect": o.effect.value} for o in overrides],
            "effective": effective,
        }
    }


@router.put("/{user_id}/permissions")
def set_user_permissions(user_id: str, payload: list[PermissionOverrideIn], request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("users.write"))):
    ensure_rbac_schema(db)
    u = db.get(AppUser, uuid.UUID(user_id))
    if not u or u.deleted_at is not None:
        raise HTTPException(status_code=404, detail="User not found")
    if (u.role or "").upper() == "SUPERUSER":
        # Superuser has implicit full access; overrides are unnecessary and confusing.
        raise HTTPException(status_code=409, detail="SUPERUSER permissions are always full access")
    before = [{"permissionKey": o.permission_key, "effect": o.effect.value} for o in db.execute(select(UserPermissionOverride).where(UserPermissionOverride.user_id == u.id)).scalars().all()]
    _apply_overrides(db, u, [o.model_dump() for o in payload], current.id)
    after = [{"permissionKey": o.permission_key, "effect": o.effect.value} for o in db.execute(select(UserPermissionOverride).where(UserPermissionOverride.user_id == u.id)).scalars().all()]
    db.add(AuditLog(
        actor_user_id=current.id, actor_email=current.email, action=AuditAction.UPDATE, entity_type="user_permissions", entity_id=str(u.id),
        previous_values=before, new_values=after,
        created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent"),
    ))
    touch_sync_state(db)
    db.commit()
    return {"ok": True, "data": {"overrides": after, "effective": sorted(compute_effective_permissions(db, u))}}

@router.delete("/{user_id}")
def delete_user(
    user_id: str,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_superuser()),
):
    # Superuser-only hard delete. Permanently removes the user record from DB.
    ensure_rbac_schema(db)
    try:
        target_id = uuid.UUID(user_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid user id")

    u = db.get(AppUser, target_id)
    if not u or u.deleted_at is not None:
        raise HTTPException(status_code=404, detail="User not found")

    if str(u.id) == str(current.id):
        raise HTTPException(status_code=409, detail="You cannot delete your own account")

    # Prevent deleting the last active superuser.
    if (u.role or "").upper() == "SUPERUSER" and u.is_active:
        active_supers = db.execute(
            select(AppUser).where(AppUser.role == "SUPERUSER", AppUser.is_active.is_(True), AppUser.deleted_at.is_(None))
        ).scalars().all()
        if len(active_supers) <= 1:
            raise HTTPException(status_code=409, detail="Cannot delete the last active superuser")

    prev = _serialize_user(db, u)

    # Reassign non-nullable FK references that would block deletion.
    db.execute(
        ImportBatch.__table__.update()
        .where(ImportBatch.uploaded_by_user_id == u.id)
        .values(uploaded_by_user_id=current.id)
    )
    # Null/reassign optional actor refs for safety across schemas.
    db.execute(ReportRun.__table__.update().where(ReportRun.requested_by_user_id == u.id).values(requested_by_user_id=None))
    # Self-reference / creator refs.
    db.execute(AppUser.__table__.update().where(AppUser.created_by_user_id == u.id).values(created_by_user_id=None))
    db.execute(Role.__table__.update().where(Role.created_by_user_id == u.id).values(created_by_user_id=None))

    # Preserve audit trail before permanent row removal.
    db.add(AuditLog(
        actor_user_id=current.id,
        actor_email=current.email,
        action=AuditAction.DELETE,
        entity_type="user",
        entity_id=str(u.id),
        previous_values=prev,
        new_values=None,
        created_at=utcnow(),
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    ))

    try:
        # Hard delete (sessions/preferences/overrides cascade via FK where configured).
        db.execute(UserPermissionOverride.__table__.delete().where(UserPermissionOverride.user_id == u.id))
        db.delete(u)
        touch_sync_state(db)
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=409, detail=f"Could not permanently delete user due to linked records: {e}")
    return {"ok": True}

