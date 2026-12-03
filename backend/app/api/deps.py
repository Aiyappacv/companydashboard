from __future__ import annotations

import uuid
from dataclasses import dataclass

from fastapi import Depends, Header, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import decode_token
from app.db.session import get_db
from app.models import AppUser, Permission, RolePermission, UserPermissionOverride
from app.models.enums import AppRole, PermissionEffect


@dataclass
class CurrentUser:
    id: uuid.UUID
    email: str
    full_name: str
    role: AppRole
    employee_id: uuid.UUID | None
    permissions: set[str]


def _extract_bearer(authorization: str | None) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")
    return authorization.split(" ", 1)[1].strip()


def get_current_user(
    request: Request,
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CurrentUser:
    token = _extract_bearer(authorization)
    try:
        payload = decode_token(token)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token") from exc
    if payload.get("type") != "access":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token type")
    user_id = payload.get("sub")
    try:
        uid = uuid.UUID(str(user_id))
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token subject") from exc

    user = db.get(AppUser, uid)
    if not user or not user.is_active or user.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User inactive")

    perms = effective_permissions(db, user)
    request.state.user = user
    request.state.permissions = perms
    return CurrentUser(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role,
        employee_id=user.employee_id,
        permissions=perms,
    )


def effective_permissions(db: Session, user: AppUser) -> set[str]:
    if user.role == AppRole.SUPERUSER:
        rows = db.execute(select(Permission.key)).scalars().all()
        return set(rows)

    role_rows = (
        db.execute(select(RolePermission.permission_key).where(RolePermission.role == user.role))
        .scalars()
        .all()
    )
    perms = set(role_rows)
    overrides = db.execute(
        select(UserPermissionOverride).where(UserPermissionOverride.user_id == user.id)
    ).scalars().all()
    for ov in overrides:
        if ov.effect == PermissionEffect.GRANT:
            perms.add(ov.permission_key)
        elif ov.effect == PermissionEffect.DENY:
            perms.discard(ov.permission_key)
    return perms


def require_permissions(*keys: str):
    def dependency(current: CurrentUser = Depends(get_current_user)) -> CurrentUser:
        if current.role == AppRole.SUPERUSER:
            return current
        missing = [k for k in keys if k not in current.permissions]
        if missing:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing permission: {', '.join(missing)}",
            )
        return current

    return dependency
