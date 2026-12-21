from __future__ import annotations

import csv
import io
from datetime import datetime

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select, desc
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permissions
from app.core.time import utcnow
from app.db.session import get_db
from app.services.sync import touch_sync_state
from app.models import AuditLog, ReportDefinition, ReportDefinitionFormat, ReportRun
from app.models.enums import AuditAction, ReportFormat, ReportRunStatus
from app.services.dashboard_service import build_dashboard_model

router = APIRouter(prefix="/reports", tags=["reports"])


def _csv_response(rows: list[dict], filename: str) -> StreamingResponse:
    buf = io.StringIO()
    if rows:
        writer = csv.DictWriter(buf, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)
    else:
        buf.write("")
    buf.seek(0)
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.get("")
def list_reports(db: Session = Depends(get_db), _user=Depends(require_permissions("reports.read"))):
    defs = db.execute(select(ReportDefinition).where(ReportDefinition.is_active.is_(True)).order_by(ReportDefinition.sort_order)).scalars().all()
    out = []
    for d in defs:
        fmts = db.execute(select(ReportDefinitionFormat.format).where(ReportDefinitionFormat.report_id == d.id)).scalars().all()
        last = db.execute(select(ReportRun).where(ReportRun.report_id == d.id, ReportRun.status == ReportRunStatus.GENERATED).order_by(desc(ReportRun.created_at)).limit(1)).scalar_one_or_none()
        out.append({"id": d.id, "title": d.title, "description": d.description, "category": d.category.value, "formats": [f.value for f in fmts], "rows": 0, "lastGenerated": last.created_at.isoformat() if last and last.created_at else utcnow().isoformat(), "owner": d.owner})
    return {"data": out}


@router.get("/{report_id}/export")
def export_report(report_id: str, request: Request, format: str = Query("csv"), db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("reports.export"))):
    model = build_dashboard_model(db)
    # build simple report rows by id
    rows: list[dict] = []
    if report_id == "delivery-portfolio-register":
        for p, m, pl in zip(model["projects"], model["metrics"], model["plans"]):
            rows.append({"code": p["code"], "project": p["name"], "rag": m["rag"], "actual": m["actualProgress"], "variance": m["scheduleVariance"], "eta": p["eta"], "forecast": m["projectedCompletion"], "gapFte": pl["capacityGap"]})
    elif report_id == "workforce-roster":
        for e in model["employees"]:
            rows.append({"employee": e["name"], "role": e["designation"], "project": e.get("currentProjectId") or "Bench", "status": e["status"], "alloc": e["allocationPercent"], "actualAHT": e["actualAHT"]})
    elif report_id == "alerts-governance-register":
        for a in model["alerts"]:
            sev = a.get("severity"); sev = "high" if sev == "critical" else sev
            rows.append({"detected": a.get("detectedAt"), "severity": sev, "status": a.get("status"), "project": a.get("projectId"), "owner": a.get("owner"), "alert": a.get("title")})
    else:
        # generic fallback
        rows = [{"project": p["name"], "code": p["code"], "client": p["client"]} for p in model["projects"]]

    db.add(ReportRun(report_id=report_id, requested_by_user_id=current.id, format=ReportFormat.CSV if format.lower()=="csv" else ReportFormat.XLSX, filters={}, row_count=len(rows), file_name=f"{report_id}.{format.lower()}", status=ReportRunStatus.GENERATED, created_at=utcnow(), completed_at=utcnow()))
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.EXPORT, entity_type="report", entity_id=report_id, new_values={"format": format, "rowCount": len(rows)}, created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    touch_sync_state(db)
    db.commit()

    if format.lower() == "xlsx":
        from openpyxl import Workbook
        wb = Workbook()
        ws = wb.active
        ws.title = "Report"
        if rows:
            ws.append(list(rows[0].keys()))
            for r in rows:
                ws.append(list(r.values()))
        out = io.BytesIO()
        wb.save(out)
        out.seek(0)
        return StreamingResponse(out, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", headers={"Content-Disposition": f'attachment; filename="{report_id}.xlsx"'})
    return _csv_response(rows, f"{report_id}.csv")
