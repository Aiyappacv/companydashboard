from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import require_permissions, get_current_user, CurrentUser
from app.core.time import utcnow
from app.db.session import get_db
from app.models import Alert, AlertEvent, AppUser, AuditLog, Employee, Project
from app.models.enums import AlertStatus, AuditAction
from app.services.dashboard_service import get_notification_settings

router = APIRouter(prefix="/alerts", tags=["alerts"])


class AlertAction(BaseModel):
    note: str | None = None
    owner: str | None = None  # employee code


def _audit(db: Session, actor: CurrentUser, action: AuditAction, entity_id: str, prev, new, request: Request | None):
    db.add(AuditLog(
        actor_user_id=actor.id,
        actor_email=actor.email,
        action=action,
        entity_type="alert",
        entity_id=entity_id,
        previous_values=prev,
        new_values=new,
        created_at=utcnow(),
        ip_address=request.client.host if request and request.client else None,
        user_agent=request.headers.get("user-agent") if request else None,
    ))


def _find_alert(db: Session, alert_id: str) -> Alert:
    a = db.execute(select(Alert).where((Alert.legacy_id == alert_id) | (Alert.alert_code == alert_id))).scalar_one_or_none()
    if not a or a.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Alert not found")
    return a


@router.post("/{alert_id}/acknowledge")
def acknowledge(alert_id: str, payload: AlertAction, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("alerts.write"))):
    a = _find_alert(db, alert_id)
    prev = {"status": a.status.value}
    a.status = AlertStatus.ACKNOWLEDGED
    db.add(AlertEvent(alert_id=a.id, occurred_at=utcnow(), actor_user_id=current.id, actor_label=current.full_name, action="Acknowledged", note=payload.note, created_at=utcnow()))
    _audit(db, current, AuditAction.UPDATE, alert_id, prev, {"status": a.status.value, "note": payload.note}, request)
    db.commit()
    return {"ok": True}


@router.post("/{alert_id}/assign")
def assign(alert_id: str, payload: AlertAction, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("alerts.write"))):
    a = _find_alert(db, alert_id)
    prev_owner = str(a.owner_employee_id) if a.owner_employee_id else None
    owner_name = payload.owner or ""
    emp = None
    if payload.owner:
        emp = db.execute(select(Employee).where(Employee.employee_code == payload.owner, Employee.deleted_at.is_(None))).scalar_one_or_none()
        if emp:
            a.owner_employee_id = emp.id
            owner_name = emp.full_name
    db.add(AlertEvent(alert_id=a.id, occurred_at=utcnow(), actor_user_id=current.id, actor_label=current.full_name, action="Assigned", note=payload.note or f"Assigned to {owner_name}", created_at=utcnow()))
    _audit(db, current, AuditAction.UPDATE, alert_id, {"owner_employee_id": prev_owner}, {"owner_employee_id": str(a.owner_employee_id) if a.owner_employee_id else None}, request)
    db.commit()
    return {"ok": True}


@router.post("/{alert_id}/resolve")
def resolve(alert_id: str, payload: AlertAction, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("alerts.write"))):
    a = _find_alert(db, alert_id)
    prev = {"status": a.status.value}
    a.status = AlertStatus.RESOLVED
    a.resolved_at = utcnow()
    a.resolved_by_user_id = current.id
    db.add(AlertEvent(alert_id=a.id, occurred_at=utcnow(), actor_user_id=current.id, actor_label=current.full_name, action="Resolved", note=payload.note, created_at=utcnow()))
    _audit(db, current, AuditAction.UPDATE, alert_id, prev, {"status": a.status.value, "note": payload.note}, request)
    db.commit()
    return {"ok": True}


@router.post("/{alert_id}/reopen")
def reopen(alert_id: str, payload: AlertAction, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("alerts.write"))):
    a = _find_alert(db, alert_id)
    prev = {"status": a.status.value}
    a.status = AlertStatus.OPEN
    a.resolved_at = None
    a.resolved_by_user_id = None
    db.add(AlertEvent(alert_id=a.id, occurred_at=utcnow(), actor_user_id=current.id, actor_label=current.full_name, action="Reopened", note=payload.note, created_at=utcnow()))
    _audit(db, current, AuditAction.UPDATE, alert_id, prev, {"status": a.status.value, "note": payload.note}, request)
    db.commit()
    return {"ok": True}
