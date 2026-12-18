from __future__ import annotations

from datetime import time

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.api.deps import require_permissions, CurrentUser
from app.core.time import utcnow
from app.db.session import get_db
from app.services.sync import touch_sync_state
from app.models import AuditLog, CapacityAssumption, NotificationSetting, NotificationSettingCategory
from app.models.enums import AlertCategory, AlertSeverity, AuditAction, NotificationFrequency
from app.services.dashboard_service import get_assumptions, get_notification_settings

router = APIRouter(tags=["settings"])


class NotificationSettingsIn(BaseModel):
    companyEmail: str
    enabledCategories: list[str] = []
    minimumSeverity: str = "high"
    frequency: str = "immediate"
    escalationAfterMinutes: int = 30
    escalationRecipients: str = ""
    includeProjectDetails: bool = True
    sendCriticalImmediately: bool = True
    quietHoursEnabled: bool = True
    quietHoursStart: str = "22:00"
    quietHoursEnd: str = "07:00"


@router.get("/notification-settings")
def read_notification_settings(db: Session = Depends(get_db), _user=Depends(require_permissions("settings.read"))):
    return {"data": get_notification_settings(db)}


@router.put("/notification-settings")
def update_notification_settings(payload: NotificationSettingsIn, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("settings.write"))):
    prev = get_notification_settings(db)
    row = db.get(NotificationSetting, 1)
    if not row:
        row = NotificationSetting(id=1)
        db.add(row)
    row.company_email = payload.companyEmail
    row.minimum_severity = AlertSeverity(payload.minimumSeverity)
    row.frequency = NotificationFrequency(payload.frequency)
    row.escalation_after_minutes = int(payload.escalationAfterMinutes)
    row.escalation_recipients = [x.strip() for x in payload.escalationRecipients.split(",") if x.strip()]
    row.include_project_details = payload.includeProjectDetails
    row.send_critical_immediately = payload.sendCriticalImmediately
    row.quiet_hours_enabled = payload.quietHoursEnabled
    row.quiet_hours_start = time.fromisoformat(payload.quietHoursStart)
    row.quiet_hours_end = time.fromisoformat(payload.quietHoursEnd)
    row.updated_by_user_id = current.id
    row.updated_at = utcnow()
    db.execute(delete(NotificationSettingCategory).where(NotificationSettingCategory.setting_id == 1))
    for cat in payload.enabledCategories:
        db.add(NotificationSettingCategory(setting_id=1, category=AlertCategory(cat)))
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.UPDATE, entity_type="notification_settings", entity_id="1", previous_values=prev, new_values=payload.model_dump(), created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    touch_sync_state(db)
    db.commit()
    return {"data": get_notification_settings(db)}


class CapacityAssumptionsIn(BaseModel):
    hoursPerDay: float = 8
    targetUtilization: float = 0.85
    contractFteFactor: float = 0.85
    addThreshold: float = 1.2
    reduceThreshold: float = 1.2
    ahtTolerance: float = 0.08


@router.get("/capacity/assumptions")
def read_assumptions(db: Session = Depends(get_db), _user=Depends(require_permissions("capacity.read"))):
    return {"data": get_assumptions(db)}


@router.put("/capacity/assumptions")
def update_assumptions(payload: CapacityAssumptionsIn, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("capacity.write"))):
    prev = get_assumptions(db)
    row = db.get(CapacityAssumption, 1)
    if not row:
        row = CapacityAssumption(id=1)
        db.add(row)
    from decimal import Decimal
    row.hours_per_day = Decimal(str(payload.hoursPerDay))
    row.target_utilization = Decimal(str(payload.targetUtilization))
    row.contract_fte_factor = Decimal(str(payload.contractFteFactor))
    row.add_threshold = Decimal(str(payload.addThreshold))
    row.reduce_threshold = Decimal(str(payload.reduceThreshold))
    row.aht_tolerance = Decimal(str(payload.ahtTolerance))
    row.updated_by_user_id = current.id
    row.updated_at = utcnow()
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.UPDATE, entity_type="capacity_assumptions", entity_id="1", previous_values=prev, new_values=payload.model_dump(), created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    touch_sync_state(db)
    db.commit()
    return {"data": get_assumptions(db)}
