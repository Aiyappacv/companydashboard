from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, get_current_user
from app.core.config import settings
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    hash_token,
    verify_password,
)
from app.core.time import utcnow
from app.db.session import get_db
from app.models import AppUser, AuditLog, Employee, UserSession
from app.models.enums import AuditAction
from app.schemas.auth import LoginRequest

router = APIRouter(prefix="/auth", tags=["auth"])


def _audit(db: Session, *, actor: AppUser | None, action: AuditAction, entity_type: str, entity_id: str | None, prev=None, new=None, request: Request | None = None):
    db.add(
        AuditLog(
            actor_user_id=actor.id if actor else None,
            actor_email=actor.email if actor else None,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            previous_values=prev,
            new_values=new,
            request_id=None,
            ip_address=request.client.host if request and request.client else None,
            user_agent=request.headers.get("user-agent") if request else None,
            created_at=utcnow(),
        )
    )


@router.post("/login")
def login(payload: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    email = payload.email.lower().strip()
    user = db.execute(select(AppUser).where(AppUser.email == email, AppUser.deleted_at.is_(None))).scalar_one_or_none()
    if not user or not user.is_active or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")

    token_id = str(__import__("uuid").uuid4())
    refresh = create_refresh_token(str(user.id), token_id)
    access = create_access_token(str(user.id), user.role.value)
    session = UserSession(
        id=__import__("uuid").uuid4(),
        user_id=user.id,
        refresh_token_hash=hash_token(refresh),
        expires_at=datetime.fromtimestamp(decode_token(refresh)["exp"], tz=timezone.utc),
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
        created_at=utcnow(),
    )
    user.last_login_at = utcnow()
    db.add(session)
    _audit(db, actor=user, action=AuditAction.LOGIN, entity_type="auth", entity_id=str(user.id), request=request)
    db.commit()

    secure = settings.is_production
    response.set_cookie(
        "refresh_token",
        refresh,
        httponly=True,
        secure=secure,
        samesite="lax",
        max_age=settings.refresh_token_days * 24 * 3600,
        path="/api/v1/auth",
    )
    perms = list(get_current_user.__wrapped__(request, f"Bearer {access}", db).permissions) if False else []
    # compute perms directly
    from app.api.deps import effective_permissions
    perms = sorted(effective_permissions(db, user))
    emp_code = None
    if user.employee_id:
        emp = db.get(Employee, user.employee_id)
        emp_code = emp.employee_code if emp else None
    return {
        "accessToken": access,
        "tokenType": "bearer",
        "user": {
            "id": str(user.id),
            "email": user.email,
            "fullName": user.full_name,
            "role": user.role.value,
            "employeeId": emp_code,
            "permissions": perms,
        },
    }


@router.post("/refresh")
def refresh(request: Request, response: Response, db: Session = Depends(get_db)):
    token = request.cookies.get("refresh_token")
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing refresh token")
    try:
        payload = decode_token(token)
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")
    if payload.get("type") != "refresh":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token type")
    token_hash = hash_token(token)
    session = db.execute(select(UserSession).where(UserSession.refresh_token_hash == token_hash)).scalar_one_or_none()
    if not session or session.revoked_at is not None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session revoked")
    if session.expires_at.replace(tzinfo=timezone.utc) < utcnow():
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired")
    user = db.get(AppUser, session.user_id)
    if not user or not user.is_active or user.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User inactive")

    session.revoked_at = utcnow()
    token_id = str(__import__("uuid").uuid4())
    new_refresh = create_refresh_token(str(user.id), token_id)
    new_access = create_access_token(str(user.id), user.role.value)
    db.add(UserSession(
        id=__import__("uuid").uuid4(),
        user_id=user.id,
        refresh_token_hash=hash_token(new_refresh),
        expires_at=datetime.fromtimestamp(decode_token(new_refresh)["exp"], tz=timezone.utc),
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
        created_at=utcnow(),
    ))
    db.commit()
    secure = settings.is_production
    response.set_cookie("refresh_token", new_refresh, httponly=True, secure=secure, samesite="lax", max_age=settings.refresh_token_days*24*3600, path="/api/v1/auth")
    from app.api.deps import effective_permissions
    emp_code = None
    if user.employee_id:
        emp = db.get(Employee, user.employee_id)
        emp_code = emp.employee_code if emp else None
    return {"accessToken": new_access, "tokenType": "bearer", "user": {"id": str(user.id), "email": user.email, "fullName": user.full_name, "role": user.role.value, "employeeId": emp_code, "permissions": sorted(effective_permissions(db, user))}}


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db), current: CurrentUser = Depends(get_current_user)):
    token = request.cookies.get("refresh_token")
    if token:
        th = hash_token(token)
        session = db.execute(select(UserSession).where(UserSession.refresh_token_hash == th)).scalar_one_or_none()
        if session and session.revoked_at is None:
            session.revoked_at = utcnow()
    user = db.get(AppUser, current.id)
    _audit(db, actor=user, action=AuditAction.LOGOUT, entity_type="auth", entity_id=str(current.id), request=request)
    db.commit()
    response.delete_cookie("refresh_token", path="/api/v1/auth")
    return {"ok": True}


@router.get("/me")
def me(db: Session = Depends(get_db), current: CurrentUser = Depends(get_current_user)):
    emp_code = None
    if current.employee_id:
        emp = db.get(Employee, current.employee_id)
        emp_code = emp.employee_code if emp else None
    return {
        "id": str(current.id),
        "email": current.email,
        "fullName": current.full_name,
        "role": current.role.value,
        "employeeId": emp_code,
        "permissions": sorted(current.permissions),
    }
