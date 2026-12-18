from __future__ import annotations

import re
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permissions, require_superuser
from app.core.time import utcnow
from app.db.session import get_db
from app.services.sync import touch_sync_state
from app.models import AuditLog, Permission, Role, RolePermission
from app.models.enums import AuditAction
from app.services.rbac_service import (
    ensure_rbac_schema,
    role_permission_keys,
    serialize_role,
    set_role_permissions,
)

router = APIRouter(prefix="/rbac", tags=["rbac"])


class RoleIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    description: str | None = Field(default=None, max_length=500)
    permissions: list[str] = Field(default_factory=list)


class RoleUpdateIn(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=80)
    description: str | None = Field(default=None, max_length=500)
    isActive: bool | None = None
    permissions: list[str] | None = None


def _slug_role_key(name: str) -> str:
    base = re.sub(r"[^A-Za-z0-9]+", "_", name.strip().upper()).strip("_")
    base = re.sub(r"_+", "_", base)
    return (base or "ROLE")[:64]


@router.get("/permissions")
def list_permissions(db: Session = Depends(get_db), _user: CurrentUser = Depends(require_permissions("users.read"))):
    ensure_rbac_schema(db)
    rows = db.execute(select(Permission).order_by(Permission.category, Permission.key)).scalars().all()
    return {"data": [{"key": p.key, "description": p.description, "category": p.category, "isSensitive": p.is_sensitive} for p in rows]}


@router.get("/roles")
def list_roles(db: Session = Depends(get_db), _user: CurrentUser = Depends(require_permissions("users.read"))):
    ensure_rbac_schema(db)
    rows = db.execute(select(Role).order_by(Role.is_system.desc(), Role.name.asc())).scalars().all()
    return {"data": [serialize_role(db, r) for r in rows]}


@router.post("/roles")
def create_role(payload: RoleIn, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_superuser())):
    ensure_rbac_schema(db)
    name = " ".join(payload.name.split()).strip()
    existing_name = db.execute(select(Role).where(Role.name.ilike(name))).scalar_one_or_none()
    if existing_name:
        raise HTTPException(status_code=409, detail="Role name already exists")

    key = _slug_role_key(name)
    base = key
    i = 2
    while db.get(Role, key) is not None:
        suffix = f"_{i}"
        key = f"{base[:64-len(suffix)]}{suffix}"
        i += 1

    now = utcnow()
    role = Role(key=key, name=name, description=(payload.description or None), is_system=False, is_active=True, created_at=now, updated_at=now, created_by_user_id=current.id)
    db.add(role)
    db.flush()
    set_role_permissions(db, role.key, payload.permissions)
    db.add(AuditLog(
        actor_user_id=current.id,
        actor_email=current.email,
        action=AuditAction.CREATE,
        entity_type="role",
        entity_id=role.key,
        new_values={"name": role.name, "description": role.description, "permissions": role_permission_keys(db, role.key)},
        created_at=now,
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    ))
    touch_sync_state(db)
    db.commit()
    db.refresh(role)
    return {"data": serialize_role(db, role)}


@router.patch("/roles/{role_key}")
def update_role(role_key: str, payload: RoleUpdateIn, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_superuser())):
    ensure_rbac_schema(db)
    role = db.get(Role, role_key.upper())
    if not role:
        raise HTTPException(status_code=404, detail="Role not found")
    if role.key == "SUPERUSER":
        # Superuser role must remain unrestricted/system.
        if payload.name or payload.description or payload.isActive is False or (payload.permissions is not None):
            raise HTTPException(status_code=409, detail="SUPERUSER role cannot be modified")
        return {"data": serialize_role(db, role)}

    prev = serialize_role(db, role)

    if payload.name is not None:
        name = " ".join(payload.name.split()).strip()
        conflict = db.execute(select(Role).where(Role.name.ilike(name), Role.key != role.key)).scalar_one_or_none()
        if conflict:
            raise HTTPException(status_code=409, detail="Role name already exists")
        role.name = name
    if payload.description is not None:
        role.description = payload.description.strip() or None
    if payload.isActive is not None:
        if role.is_system and not payload.isActive:
            raise HTTPException(status_code=409, detail="System roles cannot be deactivated")
        role.is_active = bool(payload.isActive)
    if payload.permissions is not None:
        set_role_permissions(db, role.key, payload.permissions)

    role.updated_at = utcnow()
    new = serialize_role(db, role)
    db.add(AuditLog(
        actor_user_id=current.id,
        actor_email=current.email,
        action=AuditAction.UPDATE,
        entity_type="role",
        entity_id=role.key,
        previous_values=prev,
        new_values=new,
        created_at=utcnow(),
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    ))
    touch_sync_state(db)
    db.commit()
    db.refresh(role)
    return {"data": new}
