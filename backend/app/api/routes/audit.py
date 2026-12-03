from __future__ import annotations

import csv, io
from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import select, desc
from sqlalchemy.orm import Session

from app.api.deps import require_permissions
from app.db.session import get_db
from app.models import AuditLog

router = APIRouter(prefix="/audit-logs", tags=["audit"])


@router.get("")
def list_audit_logs(
    limit: int = Query(100, ge=1, le=500),
    entityType: str | None = None,
    action: str | None = None,
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("audit.read")),
):
    q = select(AuditLog).order_by(desc(AuditLog.created_at)).limit(limit)
    if entityType:
        q = q.where(AuditLog.entity_type == entityType)
    if action:
        q = q.where(AuditLog.action == action)
    rows = db.execute(q).scalars().all()
    return {
        "data": [
            {
                "id": r.id,
                "actorUserId": str(r.actor_user_id) if r.actor_user_id else None,
                "actorEmail": r.actor_email,
                "action": r.action.value,
                "entityType": r.entity_type,
                "entityId": r.entity_id,
                "previousValues": r.previous_values,
                "newValues": r.new_values,
                "changedFields": r.changed_fields,
                "createdAt": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ]
    }


@router.get("/export")
def export_audit_logs(db: Session = Depends(get_db), _user=Depends(require_permissions("audit.export"))):
    rows = db.execute(select(AuditLog).order_by(desc(AuditLog.created_at)).limit(2000)).scalars().all()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["id","createdAt","actorEmail","action","entityType","entityId"])
    for r in rows:
        writer.writerow([r.id, r.created_at.isoformat() if r.created_at else '', r.actor_email or '', r.action.value, r.entity_type, r.entity_id or ''])
    buf.seek(0)
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="audit-logs.csv"'})
