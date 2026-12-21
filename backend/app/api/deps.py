from __future__ import annotations

import uuid
from dataclasses import dataclass

from fastapi import Depends, Header, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import decode_token
from app.db.session import get_db
from app.models import AppUser, Permission, RolePermission, UserPermissionOverride
from app.models.enums import PermissionEffect
from app.services.rbac_service import PERMISSION_CATALOG, effective_permissions as compute_effective_permissions, ensure_rbac_schema


@dataclass
class CurrentUser:
    id: uuid.UUID
    email: str
    full_name: str
    role: str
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

    # Ensure RBAC catalog exists (safe/idempotent) so permission checks are consistent.
    try:
        ensure_rbac_schema(db)
        db.commit()
    except Exception:
        db.rollback()
        # Continue with best-effort permission resolution; avoids blocking auth on bootstrap races.
    try:
        perms = compute_effective_permissions(db, user)
    except Exception:
        try:
            db.rollback()
        except Exception:
            pass
        perms = {str(p["key"]) for p in PERMISSION_CATALOG} if (user.role or "").upper() == "SUPERUSER" else set()
    request.state.user = user
    request.state.permissions = perms
    return CurrentUser(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=(user.role or "VIEWER").upper(),
        employee_id=user.employee_id,
        permissions=perms,
    )


def effective_permissions(db: Session, user: AppUser) -> set[str]:
    # Backward-compatible wrapper used by auth routes.
    # Must not break login/auth if RBAC schema bootstrap has drift/race issues in prod.
    try:
        with db.begin_nested():
            ensure_rbac_schema(db)
    except Exception:
        try:
            db.rollback()
        except Exception:
            pass
    try:
        return compute_effective_permissions(db, user)
    except Exception:
        try:
            db.rollback()
        except Exception:
            pass
        # Never block login. Superuser gets code-defined catalog fallback; others fail closed.
        if (user.role or "").upper() == "SUPERUSER":
            return {str(p["key"]) for p in PERMISSION_CATALOG}
        return set()


def require_permissions(*keys: str):
    def dependency(current: CurrentUser = Depends(get_current_user)) -> CurrentUser:
        if (current.role or "").upper() == "SUPERUSER":
            return current
        missing = [k for k in keys if k not in current.permissions]
        if missing:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing permission: {', '.join(missing)}",
            )
        return current

    return dependency


def require_superuser():
    def dependency(current: CurrentUser = Depends(get_current_user)) -> CurrentUser:
        if (current.role or "").upper() != "SUPERUSER":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Superuser access required")
        return current
    return dependency
