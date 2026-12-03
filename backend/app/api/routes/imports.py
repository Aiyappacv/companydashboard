from __future__ import annotations

import io
import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permissions
from app.core.time import utcnow
from app.db.session import get_db
from app.models import AuditLog, Employee, ImportBatch, ImportRow, ImportRowError, Project, Client, BusinessUnit, Designation, Location
from app.models.enums import AuditAction, ImportEntityType, ImportRowStatus, ImportStatus, EmploymentType, WorkType, Priority, ProjectLifecycle
from app.models.workforce import EmployeeSkill
from app.models.reference import Skill

router = APIRouter(prefix="/imports", tags=["imports"])


def _read_workbook(file: UploadFile, content: bytes):
    name = (file.filename or "").lower()
    if name.endswith(".csv"):
        import csv
        text = content.decode("utf-8-sig")
        reader = csv.reader(io.StringIO(text))
        rows = list(reader)
        return {"sheets": ["Sheet1"], "rows_by_sheet": {"Sheet1": rows}}
    if name.endswith(".xls"):
        import xlrd
        wb = xlrd.open_workbook(file_contents=content)
        sheets = wb.sheet_names()
        rows_by_sheet = {}
        for s in sheets:
            sh = wb.sheet_by_name(s)
            rows_by_sheet[s] = [[sh.cell_value(r, c) for c in range(sh.ncols)] for r in range(sh.nrows)]
        return {"sheets": sheets, "rows_by_sheet": rows_by_sheet}
    from openpyxl import load_workbook
    wb = load_workbook(io.BytesIO(content), data_only=True)
    rows_by_sheet = {}
    for s in wb.sheetnames:
        ws = wb[s]
        rows_by_sheet[s] = [[c.value for c in row] for row in ws.iter_rows()]
    return {"sheets": wb.sheetnames, "rows_by_sheet": rows_by_sheet}


@router.post("/inspect")
async def inspect_import(file: UploadFile = File(...), _user=Depends(require_permissions("imports.write"))):
    content = await file.read()
    wb = _read_workbook(file, content)
    sheet = wb["sheets"][0] if wb["sheets"] else None
    rows = wb["rows_by_sheet"].get(sheet, []) if sheet else []
    headers = [str(x).strip() if x is not None else "" for x in (rows[0] if rows else [])]
    preview = rows[1:6]
    return {"data": {"fileName": file.filename, "sheets": wb["sheets"], "selectedSheet": sheet, "headers": headers, "previewRows": preview}}


@router.post("")
async def create_import(
    request: Request,
    file: UploadFile = File(...),
    entityType: str = Form(...),
    sheetName: str = Form(""),
    headerRow: int = Form(1),
    mapping: str = Form("{}"),
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("imports.write")),
):
    import json
    content = await file.read()
    wb = _read_workbook(file, content)
    sheet = sheetName or (wb["sheets"][0] if wb["sheets"] else "Sheet1")
    rows = wb["rows_by_sheet"].get(sheet, [])
    col_map = json.loads(mapping) if mapping else {}
    batch = ImportBatch(id=uuid.uuid4(), entity_type=ImportEntityType(entityType), original_file_name=file.filename or "import.xlsx", sheet_name=sheet, header_row=headerRow, column_mapping=col_map, status=ImportStatus.UPLOADED, total_rows=max(0, len(rows)-headerRow), uploaded_by_user_id=current.id, created_at=utcnow())
    db.add(batch)
    db.flush()
    headers = [str(x).strip() if x is not None else "" for x in (rows[headerRow-1] if len(rows) >= headerRow else [])]
    for idx, raw in enumerate(rows[headerRow:], start=headerRow+1):
        raw_obj = {headers[i] if i < len(headers) else f"col_{i}": raw[i] for i in range(len(raw))}
        db.add(ImportRow(batch_id=batch.id, row_number=idx, raw_data=raw_obj, status=ImportRowStatus.PENDING, created_at=utcnow()))
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.IMPORT, entity_type="import_batch", entity_id=str(batch.id), new_values={"fileName": file.filename, "entityType": entityType, "totalRows": batch.total_rows}, created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    db.commit()
    return {"data": {"batchId": str(batch.id), "totalRows": batch.total_rows, "headers": headers}}


@router.post("/{batch_id}/validate")
def validate_import(batch_id: str, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("imports.write"))):
    batch = db.get(ImportBatch, uuid.UUID(batch_id))
    if not batch: raise HTTPException(status_code=404, detail="Batch not found")
    rows = db.execute(select(ImportRow).where(ImportRow.batch_id == batch.id).order_by(ImportRow.row_number)).scalars().all()
    # clear old errors
    db.execute(ImportRowError.__table__.delete().where(ImportRowError.batch_id == batch.id))
    valid = error = duplicate = 0
    mapping = batch.column_mapping or {}
    for r in rows:
        errs = []
        normalized = {}
        raw = r.raw_data or {}
        def getv(key, aliases):
            for a in [key] + aliases:
                src = mapping.get(key, key)
                if src in raw and raw[src] not in (None, ""): return raw[src]
                if a in raw and raw[a] not in (None, ""): return raw[a]
            return None
        if batch.entity_type == ImportEntityType.EMPLOYEES:
            name = getv("name", ["Name", "full_name"])
            email = getv("email", ["Email"])
            code = getv("employee_code", ["Employee Code", "employeeId", "id"])
            if not name: errs.append(("name","required","Name is required"))
            if not email or "@" not in str(email): errs.append(("email","invalid_email","Valid email is required"))
            normalized = {"employee_code": str(code).strip() if code else None, "full_name": str(name).strip() if name else "", "email": str(email).strip().lower() if email else "", "designation": str(getv("designation", ["Designation"]) or "Analyst"), "employment_type": str(getv("employmentType", ["Type","employment_type"]) or "FTE"), "location": str(getv("location", ["Location"]) or "Bengaluru"), "joined_on": str(getv("joinedOn", ["Joined","joined_on"]) or "2026-01-01")}
            if normalized["email"]:
                exists = db.execute(select(Employee).where(Employee.email == normalized["email"], Employee.deleted_at.is_(None))).scalar_one_or_none()
                if exists:
                    r.status = ImportRowStatus.DUPLICATE; r.duplicate_entity_id = exists.employee_code; duplicate += 1
        elif batch.entity_type == ImportEntityType.PROJECTS:
            code = getv("project_code", ["Code","code"])
            name = getv("name", ["Name","project"])
            if not code: errs.append(("project_code","required","Project code is required"))
            if not name: errs.append(("name","required","Project name is required"))
            normalized = {"project_code": str(code).strip() if code else "", "name": str(name).strip() if name else "", "client": str(getv("client",["Client"]) or "Northwind Retail"), "business_unit": str(getv("businessUnit",["Business Unit"]) or "Customer Experience"), "work_type": str(getv("workType",["Work Type"]) or "Voice"), "priority": str(getv("priority",["Priority"]) or "medium")}
            if normalized["project_code"]:
                exists = db.execute(select(Project).where(Project.project_code == normalized["project_code"], Project.deleted_at.is_(None))).scalar_one_or_none()
                if exists:
                    r.status = ImportRowStatus.DUPLICATE; r.duplicate_entity_id = exists.project_code; duplicate += 1
        else:
            normalized = raw
        r.normalized_data = normalized
        if r.status == ImportRowStatus.DUPLICATE:
            pass
        elif errs:
            r.status = ImportRowStatus.ERROR; error += 1
            for col, code, msg in errs:
                db.add(ImportRowError(batch_id=batch.id, import_row_id=r.id, column_name=col, error_code=code, message=msg, severity="error", created_at=utcnow()))
        else:
            r.status = ImportRowStatus.VALID; valid += 1
    batch.status = ImportStatus.VALIDATED; batch.valid_rows = valid; batch.error_rows = error; batch.duplicate_rows = duplicate; batch.validated_at = utcnow()
    db.commit()
    return {"data": {"batchId": batch_id, "validRows": valid, "errorRows": error, "duplicateRows": duplicate, "totalRows": len(rows)}}


@router.get("/{batch_id}/preview")
def preview_import(batch_id: str, db: Session = Depends(get_db), _user=Depends(require_permissions("imports.read"))):
    batch = db.get(ImportBatch, uuid.UUID(batch_id))
    if not batch: raise HTTPException(status_code=404, detail="Batch not found")
    rows = db.execute(select(ImportRow).where(ImportRow.batch_id == batch.id).order_by(ImportRow.row_number).limit(50)).scalars().all()
    errors = db.execute(select(ImportRowError).where(ImportRowError.batch_id == batch.id).limit(200)).scalars().all()
    return {"data": {"batch": {"id": str(batch.id), "status": batch.status.value, "totalRows": batch.total_rows, "validRows": batch.valid_rows, "errorRows": batch.error_rows, "duplicateRows": batch.duplicate_rows}, "rows": [{"rowNumber": r.row_number, "status": r.status.value, "raw": r.raw_data, "normalized": r.normalized_data, "duplicateEntityId": r.duplicate_entity_id} for r in rows], "errors": [{"rowNumber": e.import_row_id, "column": e.column_name, "code": e.error_code, "message": e.message} for e in errors]}}


@router.post("/{batch_id}/commit")
def commit_import(batch_id: str, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("imports.write"))):
    batch = db.get(ImportBatch, uuid.UUID(batch_id))
    if not batch: raise HTTPException(status_code=404, detail="Batch not found")
    if batch.status != ImportStatus.VALIDATED:
        raise HTTPException(status_code=409, detail="Batch must be validated before commit")
    rows = db.execute(select(ImportRow).where(ImportRow.batch_id == batch.id, ImportRow.status == ImportRowStatus.VALID).order_by(ImportRow.row_number)).scalars().all()
    inserted = updated = 0
    try:
        for r in rows:
            n = r.normalized_data or {}
            if batch.entity_type == ImportEntityType.EMPLOYEES:
                des = db.execute(select(Designation).where(Designation.name == n.get("designation","Analyst"))).scalar_one_or_none() or db.execute(select(Designation).where(Designation.name=="Analyst")).scalar_one()
                loc = db.execute(select(Location).where(Location.name == n.get("location","Bengaluru"))).scalar_one_or_none() or db.execute(select(Location).where(Location.name=="Bengaluru")).scalar_one()
                code = n.get("employee_code") or f"IMP-{r.row_number}"
                exists = db.execute(select(Employee).where(Employee.email == n.get("email"))).scalar_one_or_none()
                if exists:
                    exists.full_name = n.get("full_name", exists.full_name); updated += 1
                else:
                    emp = Employee(id=uuid.uuid4(), employee_code=code if str(code).startswith("FKL-") else f"FKL-{9000+r.row_number}", full_name=n.get("full_name","Imported"), email=n.get("email",f"import{r.row_number}@fallkm.tech"), designation_id=des.id, employment_type=EmploymentType.FTE if str(n.get("employment_type","FTE")).upper().startswith("F") else EmploymentType.CONTRACT, location_id=loc.id, joined_on=datetime.fromisoformat(str(n.get("joined_on","2026-01-01"))[:10]).date(), weekly_capacity_hours=40, expected_aht_seconds=0, actual_aht_seconds=0, production_progress=0)
                    db.add(emp); inserted += 1
            elif batch.entity_type == ImportEntityType.PROJECTS:
                client = db.execute(select(Client).where(Client.name == n.get("client","Northwind Retail"))).scalar_one_or_none() or db.execute(select(Client)).scalars().first()
                bu = db.execute(select(BusinessUnit).where(BusinessUnit.name == n.get("business_unit","Customer Experience"))).scalar_one_or_none() or db.execute(select(BusinessUnit)).scalars().first()
                mgr = db.execute(select(Employee).where(Employee.manager_role.is_not(None))).scalars().first()
                exists = db.execute(select(Project).where(Project.project_code == n.get("project_code"))).scalar_one_or_none()
                if exists:
                    exists.name = n.get("name", exists.name); updated += 1
                else:
                    from decimal import Decimal
                    code = n.get("project_code") or f"FKL-{9000+r.row_number}"
                    legacy = f"prj-{str(code).split('-')[-1]}"
                    p = Project(id=uuid.uuid4(), legacy_id=legacy, project_code=code, name=n.get("name","Imported Project"), client_id=client.id, business_unit_id=bu.id, work_type=WorkType.VOICE, priority=Priority.MEDIUM, lifecycle_status=ProjectLifecycle.ACTIVE, manager_employee_id=mgr.id, assistant_manager_employee_id=mgr.id, operations_manager_employee_id=mgr.id, senior_manager_employee_id=mgr.id, start_date=datetime.fromisoformat("2026-01-01").date(), end_date=datetime.fromisoformat("2027-01-01").date(), eta_date=datetime.fromisoformat("2027-01-01").date(), project_aht_seconds=Decimal("300"), actual_aht_seconds=Decimal("300"), planned_production_units=1000, actual_production_units=0, last_updated_at=utcnow(), tint_hex="#c8e7d3")
                    db.add(p); inserted += 1
            r.status = ImportRowStatus.COMMITTED
        batch.status = ImportStatus.COMMITTED
        batch.inserted_rows = inserted
        batch.updated_rows = updated
        batch.committed_at = utcnow()
        batch.summary = {"inserted": inserted, "updated": updated}
        db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.IMPORT, entity_type="import_batch", entity_id=str(batch.id), new_values=batch.summary, created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
        db.commit()
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Import commit failed: {exc}")
    return {"data": {"batchId": str(batch.id), "inserted": inserted, "updated": updated, "status": batch.status.value}}
