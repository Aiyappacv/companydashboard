from __future__ import annotations

import io
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import require_permissions, get_current_user, CurrentUser
from app.core.time import utcnow
from app.db.session import get_db
from app.services.sync import touch_sync_state
from app.models import Alert, AlertEvent, AppUser, AuditLog, Employee, Project
from app.models.enums import AlertStatus, AuditAction
from app.services.dashboard_service import get_notification_settings

router = APIRouter(prefix="/alerts", tags=["alerts"])


class AlertAction(BaseModel):
    note: str | None = None
    owner: str | None = None  # employee code


def _dt_excel(value):
    if value is None:
        return None
    if isinstance(value, datetime):
        # Excel-friendly naive datetime (UTC/aware preserved as ISO-like display by removing tzinfo only when safe)
        return value.replace(tzinfo=None) if value.tzinfo else value
    return value


@router.get("/export")
def export_alerts(
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("alerts.read")),
):
    """Export all alert records from DB as an .xlsx workbook (no pagination)."""
    rows = db.execute(
        select(Alert)
        .options(joinedload(Alert.history))
        .where(Alert.deleted_at.is_(None))
        .order_by(Alert.detected_at.desc(), Alert.created_at.desc())
    ).unique().scalars().all()
    # Contract Alerts export must contain only genuine contract-related alerts.
    # Workforce Dump stale-data monitoring is a Superuser system notification.
    rows = [a for a in rows if getattr(a, "audience", None) != "SUPERUSER"]

    # Resolve owner names, resolver names, and projects in bulk.
    owner_ids = {a.owner_employee_id for a in rows if a.owner_employee_id}
    resolver_ids = {a.resolved_by_user_id for a in rows if a.resolved_by_user_id}
    project_ids = {a.project_id for a in rows if a.project_id}
    employee_names: dict[str, str] = {}
    if owner_ids:
        for emp in db.execute(select(Employee).where(Employee.id.in_(owner_ids))).scalars().all():
            employee_names[str(emp.id)] = emp.full_name
    user_names: dict[str, str] = {}
    if resolver_ids:
        for u in db.execute(select(AppUser).where(AppUser.id.in_(resolver_ids))).scalars().all():
            label = (u.full_name or "").strip() or u.email
            user_names[str(u.id)] = label
    project_map: dict[str, Project] = {}
    if project_ids:
        for p in db.execute(select(Project).where(Project.id.in_(project_ids))).scalars().all():
            project_map[str(p.id)] = p

    wb = Workbook()
    ws = wb.active
    ws.title = "Alerts"

    headers = [
        "S.NO",
        "Alert ID",
        "Legacy ID",
        "Alert Code",
        "Severity",
        "Signal / Alert Name",
        "Category",
        "Project Code",
        "Project",
        "Detected Date",
        "Detected Time",
        "Detected At",
        "Owner",
        "Metric",
        "Threshold",
        "Recommended Action",
        "Status",
        "Acknowledged By",
        "Acknowledged At",
        "Resolved By",
        "Resolved At",
        "Source",
        "Description",
        "First Seen At",
        "Last Seen At",
        "Created At",
        "Updated At",
        "History Count",
    ]
    ws.append(headers)

    header_font = Font(bold=True, color="FFFFFF")
    header_fill = PatternFill("solid", fgColor="1F4E79")
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = Alignment(vertical="top")

    for idx, a in enumerate(rows, start=1):
        history = sorted(a.history or [], key=lambda h: h.occurred_at or datetime.min)
        ack_event = next((h for h in reversed(history) if (h.action or "").lower() == "acknowledged"), None)
        # Resolved by: prefer resolved_by_user, then last resolved history event actor.
        resolved_by = user_names.get(str(a.resolved_by_user_id), "") if a.resolved_by_user_id else ""
        if not resolved_by:
            resolved_event = next((h for h in reversed(history) if (h.action or "").lower() in {"resolved", "closed"}), None)
            resolved_by = resolved_event.actor_label if resolved_event else ""
        acknowledged_by = ack_event.actor_label if ack_event else ""
        acknowledged_at = _dt_excel(ack_event.occurred_at) if ack_event else None

        project = project_map.get(str(a.project_id))
        detected = a.detected_at
        detected_excel = _dt_excel(detected)
        ws.append([
            idx,
            str(a.id),
            a.legacy_id or "",
            a.alert_code,
            a.severity.value if hasattr(a.severity, "value") else str(a.severity),
            a.title,
            a.category.value if hasattr(a.category, "value") else str(a.category),
            getattr(project, "code", "") or "",
            getattr(project, "name", "") or "",
            detected_excel.date() if isinstance(detected_excel, datetime) else None,
            detected_excel.time() if isinstance(detected_excel, datetime) else None,
            detected_excel,
            employee_names.get(str(a.owner_employee_id), "") if a.owner_employee_id else "",
            a.metric_text or "",
            a.threshold_text or "",
            a.recommended_action or "",
            a.status.value if hasattr(a.status, "value") else str(a.status),
            acknowledged_by,
            acknowledged_at,
            resolved_by,
            _dt_excel(a.resolved_at),
            a.source or "",
            a.description or "",
            _dt_excel(a.first_seen_at),
            _dt_excel(a.last_seen_at),
            _dt_excel(a.created_at),
            _dt_excel(a.updated_at),
            len(history),
        ])
        row_idx = ws.max_row
        # Date/time formats
        ws.cell(row=row_idx, column=10).number_format = "yyyy-mm-dd"  # Detected Date
        ws.cell(row=row_idx, column=11).number_format = "hh:mm:ss"    # Detected Time
        for col in (12, 19, 21, 24, 25, 26, 27):  # datetime columns
            ws.cell(row=row_idx, column=col).number_format = "yyyy-mm-dd hh:mm:ss"
        for col in range(1, len(headers) + 1):
            ws.cell(row=row_idx, column=col).alignment = Alignment(vertical="top")

    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(headers))}{max(ws.max_row, 1)}"

    widths = {
        "A": 7, "B": 38, "C": 16, "D": 36, "E": 12, "F": 42, "G": 16, "H": 14, "I": 28,
        "J": 14, "K": 12, "L": 20, "M": 22, "N": 22, "O": 22, "P": 48, "Q": 14, "R": 22,
        "S": 20, "T": 22, "U": 20, "V": 16, "W": 52, "X": 20, "Y": 20, "Z": 20, "AA": 20, "AB": 12,
    }
    for col, width in widths.items():
        ws.column_dimensions[col].width = width

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    content = buf.read()
    filename = f"Alerts_Issues_Export_{utcnow().strftime('%Y-%m-%d')}.xlsx"
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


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


def _find_alert(db: Session, alert_id: str, current: CurrentUser) -> Alert:
    a = db.execute(select(Alert).where((Alert.legacy_id == alert_id) | (Alert.alert_code == alert_id))).scalar_one_or_none()
    if not a or a.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Alert not found")
    if getattr(a, "audience", None) == "SUPERUSER" and (current.role or "").upper() != "SUPERUSER":
        raise HTTPException(status_code=403, detail="Superuser access required")
    return a


@router.post("/{alert_id}/acknowledge")
def acknowledge(alert_id: str, payload: AlertAction, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("alerts.write"))):
    a = _find_alert(db, alert_id, current)
    prev = {"status": a.status.value}
    a.status = AlertStatus.ACKNOWLEDGED
    db.add(AlertEvent(alert_id=a.id, occurred_at=utcnow(), actor_user_id=current.id, actor_label=current.full_name, action="Acknowledged", note=payload.note, created_at=utcnow()))
    _audit(db, current, AuditAction.UPDATE, alert_id, prev, {"status": a.status.value, "note": payload.note}, request)
    touch_sync_state(db)
    db.commit()
    return {"ok": True}


@router.post("/{alert_id}/assign")
def assign(alert_id: str, payload: AlertAction, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("alerts.write"))):
    a = _find_alert(db, alert_id, current)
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
    touch_sync_state(db)
    db.commit()
    return {"ok": True}


@router.post("/{alert_id}/resolve")
def resolve(alert_id: str, payload: AlertAction, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("alerts.write"))):
    a = _find_alert(db, alert_id, current)
    prev = {"status": a.status.value}
    a.status = AlertStatus.RESOLVED
    a.resolved_at = utcnow()
    a.resolved_by_user_id = current.id
    db.add(AlertEvent(alert_id=a.id, occurred_at=utcnow(), actor_user_id=current.id, actor_label=current.full_name, action="Resolved", note=payload.note, created_at=utcnow()))
    _audit(db, current, AuditAction.UPDATE, alert_id, prev, {"status": a.status.value, "note": payload.note}, request)
    touch_sync_state(db)
    db.commit()
    return {"ok": True}


@router.post("/{alert_id}/reopen")
def reopen(alert_id: str, payload: AlertAction, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("alerts.write"))):
    a = _find_alert(db, alert_id, current)
    prev = {"status": a.status.value}
    a.status = AlertStatus.OPEN
    a.resolved_at = None
    a.resolved_by_user_id = None
    db.add(AlertEvent(alert_id=a.id, occurred_at=utcnow(), actor_user_id=current.id, actor_label=current.full_name, action="Reopened", note=payload.note, created_at=utcnow()))
    _audit(db, current, AuditAction.UPDATE, alert_id, prev, {"status": a.status.value, "note": payload.note}, request)
    touch_sync_state(db)
    db.commit()
    return {"ok": True}
