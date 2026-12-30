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
from app.services.sync import touch_sync_state
from app.services.workforce_dump_update import record_workforce_dump_update
from app.models import AuditLog, Employee, ImportBatch, ImportRow, ImportRowError, Project, Client, BusinessUnit, Designation, Location
from app.models.enums import AuditAction, ImportEntityType, ImportRowStatus, ImportStatus, EmploymentType, WorkType, Priority, ProjectLifecycle
from app.models.workforce import EmployeeSkill
from app.models.reference import Skill
from app.services.headcount_import import read_headcount_workbook, validate_headcount, commit_headcount_import
from app.services.employee_directory_import import (
    build_directory_preview,
    commit_employee_directory,
    read_employee_directory_workbook,
    validate_employee_directory,
)
from app.services.project_workbook_import import build_project_preview, commit_project_workbook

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
    touch_sync_state(db)
    db.commit()
    return {"data": {"batchId": str(batch.id), "totalRows": batch.total_rows, "headers": headers}}


@router.post("/{batch_id:uuid}/validate")
def validate_import(batch_id: uuid.UUID, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("imports.write"))):
    batch = db.get(ImportBatch, batch_id)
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
    touch_sync_state(db)
    db.commit()
    return {"data": {"batchId": str(batch_id), "validRows": valid, "errorRows": error, "duplicateRows": duplicate, "totalRows": len(rows)}}


@router.get("/{batch_id:uuid}/preview")
def preview_import(batch_id: uuid.UUID, db: Session = Depends(get_db), _user=Depends(require_permissions("imports.read"))):
    batch = db.get(ImportBatch, batch_id)
    if not batch: raise HTTPException(status_code=404, detail="Batch not found")
    rows = db.execute(select(ImportRow).where(ImportRow.batch_id == batch.id).order_by(ImportRow.row_number).limit(50)).scalars().all()
    errors = db.execute(select(ImportRowError).where(ImportRowError.batch_id == batch.id).limit(200)).scalars().all()
    return {"data": {"batch": {"id": str(batch.id), "status": batch.status.value, "totalRows": batch.total_rows, "validRows": batch.valid_rows, "errorRows": batch.error_rows, "duplicateRows": batch.duplicate_rows}, "rows": [{"rowNumber": r.row_number, "status": r.status.value, "raw": r.raw_data, "normalized": r.normalized_data, "duplicateEntityId": r.duplicate_entity_id} for r in rows], "errors": [{"rowNumber": e.import_row_id, "column": e.column_name, "code": e.error_code, "message": e.message} for e in errors]}}


@router.post("/{batch_id:uuid}/commit")
def commit_import(batch_id: uuid.UUID, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("imports.write"))):
    batch = db.get(ImportBatch, batch_id)
    if not batch: raise HTTPException(status_code=404, detail="Batch not found")
    if batch.status != ImportStatus.VALIDATED:
        raise HTTPException(status_code=409, detail="Batch must be validated before commit")
    rows = db.execute(select(ImportRow).where(ImportRow.batch_id == batch.id, ImportRow.status == ImportRowStatus.VALID).order_by(ImportRow.row_number)).scalars().all()
    inserted = updated = 0
    try:
        conflicts = []
        for r in rows:
            n = r.normalized_data or {}
            if batch.entity_type == ImportEntityType.EMPLOYEES:
                des = db.execute(select(Designation).where(Designation.name == n.get("designation","Analyst"))).scalar_one_or_none() or db.execute(select(Designation).where(Designation.name=="Analyst")).scalar_one()
                loc = db.execute(select(Location).where(Location.name == n.get("location","Bengaluru"))).scalar_one_or_none() or db.execute(select(Location).where(Location.name=="Bengaluru")).scalar_one()
                code = n.get("employee_code") or f"IMP-{r.row_number}"
                email = str(n.get("email") or "").strip().lower()
                exists = db.execute(select(Employee).where(Employee.email == email)).scalar_one_or_none() if email else None
                if exists:
                    # Append-only: never overwrite existing employee records.
                    conflicts.append({"row": r.row_number, "email": email, "reason": "Existing employee conflict (append-only; no overwrite)"})
                    r.status = ImportRowStatus.SKIPPED
                    continue
                emp = Employee(id=uuid.uuid4(), employee_code=code if str(code).startswith("FKL-") else f"FKL-{9000+r.row_number}", full_name=n.get("full_name","Imported"), email=email or f"import{r.row_number}@fallkm.tech", designation_id=des.id, employment_type=EmploymentType.FTE if str(n.get("employment_type","FTE")).upper().startswith("F") else EmploymentType.CONTRACT, location_id=loc.id, joined_on=datetime.fromisoformat(str(n.get("joined_on","2026-01-01"))[:10]).date(), weekly_capacity_hours=40, expected_aht_seconds=0, actual_aht_seconds=0, production_progress=0)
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
        batch.skipped_rows = len(conflicts)
        batch.committed_at = utcnow()
        batch.summary = {"inserted": inserted, "updated": updated, "skipped": len(conflicts), "conflicts": conflicts, "appendOnly": True}
        db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.IMPORT, entity_type="import_batch", entity_id=str(batch.id), new_values=batch.summary, created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
        if batch.entity_type == ImportEntityType.EMPLOYEES:
            record_workforce_dump_update(
                db,
                actor_user_id=current.id,
                actor_label=current.full_name or current.email,
                source="import",
            )
        touch_sync_state(db)
        db.commit()
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Import commit failed: {exc}")
    return {"data": {"batchId": str(batch.id), "inserted": inserted, "updated": updated, "skipped": len(conflicts), "conflicts": conflicts, "status": batch.status.value}}


# --- Headcount-specific import (Excel Raw_data_HC) ---

def _headcount_reconciliation(validation: dict) -> dict:
    s = validation["summary"]
    return {
        "totalRows": s["totalRows"],
        "validRows": s["validRows"],
        "errorRows": s["errorRows"],
        "reviewRows": s["reviewRows"],
        "missingEmpIdRows": s["missingEmpIdRows"],
        "duplicateEmpIdRows": s["duplicateEmpIdRows"],
        "duplicateOfficialIdRows": s["duplicateOfficialIdRows"],
        "uniqueOfficialIds": s["uniqueOfficialIds"],
        "uniqueEmpIds": s["uniqueEmpIds"],
    }


# --- Employee directory import (Dashboard_Template) ---


def _create_directory_batch(db: Session, wb: dict, filename: str, current: CurrentUser):
    """Persist a validated Dashboard_Template preview as an ImportBatch + rows."""

    preview = build_directory_preview(db, wb)
    summary = preview["summary"]
    batch = ImportBatch(
        id=uuid.uuid4(),
        entity_type=ImportEntityType.EMPLOYEES,
        original_file_name=filename,
        sheet_name=wb["sheet"],
        header_row=wb.get("headerRow", 1),
        column_mapping={},
        status=ImportStatus.VALIDATED,
        total_rows=summary["totalRows"],
        valid_rows=summary["validRows"],
        error_rows=summary["errorRows"],
        duplicate_rows=summary["reviewRows"],
        uploaded_by_user_id=current.id,
        created_at=utcnow(),
        validated_at=utcnow(),
        summary={
            "importFormat": "dashboard_template",
            "reconciliation": preview["reconciliation"],
            "lobReconciliation": {
                key: preview["lobReconciliation"].get(key)
                for key in ("employeeTotal", "workbookHcTotal", "discrepancyCount")
            },
            "lookups": preview["lookups"],
        },
    )
    mark_hc = preview.get("markHcSplit") or {}
    batch.summary = {
        "importFormat": "dashboard_template",
        "reconciliation": preview["reconciliation"],
        "lobReconciliation": preview.get("lobReconciliation"),
        "markHcSplit": {
            "sheet": mark_hc.get("sheet"),
            "rows": mark_hc.get("rows", []),
            "queue_rows": mark_hc.get("queue_rows", []),
        },
        "lookups": preview["lookups"],
    }
    db.add(batch)
    db.flush()

    for r in preview["rows"]:
        status = ImportRowStatus.VALID
        if r["status"] == "error":
            status = ImportRowStatus.ERROR
        elif r["status"] == "review":
            status = ImportRowStatus.DUPLICATE  # reuse for review/needs-review visibility
        row = ImportRow(
            batch_id=batch.id,
            row_number=r["rowNumber"],
            raw_data=r["raw"],
            normalized_data={**r["normalized"], "_previewStatus": r["status"]},
            status=status,
            created_at=utcnow(),
        )
        db.add(row)
        db.flush()
        for e in r.get("errors", []) + r.get("warnings", []):
            db.add(ImportRowError(
                batch_id=batch.id,
                import_row_id=row.id,
                column_name=e.get("column"),
                error_code=e.get("code"),
                message=e.get("message"),
                severity=e.get("severity", "error"),
                created_at=utcnow(),
            ))

    db.add(AuditLog(
        actor_user_id=current.id,
        actor_email=current.email,
        action=AuditAction.IMPORT,
        entity_type="employee_directory_preview",
        entity_id=str(batch.id),
        new_values={
            "fileName": filename,
            "summary": summary,
            "lobReconciliation": preview["lobReconciliation"],
        },
        created_at=utcnow(),
    ))
    touch_sync_state(db)
    db.commit()
    return batch, preview


def _directory_batch_rows(db: Session, batch: ImportBatch) -> list[dict]:
    rows = db.execute(
        select(ImportRow)
        .where(ImportRow.batch_id == batch.id)
        .order_by(ImportRow.row_number)
    ).scalars().all()
    validation_rows = []
    for r in rows:
        n = dict(r.normalized_data or {})
        preview_status = n.pop(
            "_previewStatus",
            "valid" if r.status == ImportRowStatus.VALID else ("error" if r.status == ImportRowStatus.ERROR else "review"),
        )
        validation_rows.append({
            "rowNumber": r.row_number,
            "status": preview_status,
            "raw": r.raw_data or {},
            "normalized": n,
            "errors": [],
            "warnings": [],
        })
    return validation_rows


def _directory_result(result: dict, rows: list[dict], preview: dict | None = None) -> dict:
    summary = {
        "totalRows": len(rows),
        "validRows": sum(1 for r in rows if r["status"] == "valid"),
        "errorRows": sum(1 for r in rows if r["status"] == "error"),
        "reviewRows": sum(1 for r in rows if r["status"] == "review"),
        "inserted": result["inserted"],
        "updated": result["updated"],
        "skipped": result["skipped"],
    }
    data = {
        **result,
        "summary": summary,
        "reconciliation": {
            **summary,
            "conflicts": result.get("conflicts", []),
        },
    }
    if preview:
        data["lobReconciliation"] = preview.get("lobReconciliation")
        data["markHcSplit"] = preview.get("markHcSplit")
        data["lookups"] = preview.get("lookups")
    return data


@router.post("/employees/preview")
async def preview_headcount_import(
    request: Request,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("imports.write")),
):
    content = await file.read()
    directory_wb = read_employee_directory_workbook(content)
    if directory_wb is not None:
        batch, preview = _create_directory_batch(
            db, directory_wb, file.filename or "employee-directory.xlsx", current
        )
        return {"data": {
            **preview,
            "batchId": str(batch.id),
            "fileName": file.filename,
        }}

    wb = read_headcount_workbook(content)
    headers = wb["headers"]
    expected = wb["expected"]
    missing_headers = [h for h in expected if h not in headers]
    extra_headers = [h for h in headers if h and h not in expected]
    validation = validate_headcount(wb["rows"])

    batch = ImportBatch(
        id=uuid.uuid4(),
        entity_type=ImportEntityType.EMPLOYEES,
        original_file_name=file.filename or "headcount.xlsx",
        sheet_name=wb["sheet"],
        header_row=1,
        column_mapping={},
        status=ImportStatus.VALIDATED,
        total_rows=validation["summary"]["totalRows"],
        valid_rows=validation["summary"]["validRows"],
        error_rows=validation["summary"]["errorRows"],
        duplicate_rows=validation["summary"]["reviewRows"],
        uploaded_by_user_id=current.id,
        created_at=utcnow(),
        validated_at=utcnow(),
        summary={"reconciliation": _headcount_reconciliation(validation)},
    )
    db.add(batch)
    db.flush()

    for r in validation["rows"]:
        status = ImportRowStatus.VALID
        if r["status"] == "error":
            status = ImportRowStatus.ERROR
        elif r["status"] == "review":
            status = ImportRowStatus.DUPLICATE  # reuse for review/needs-review visibility
        row = ImportRow(
            batch_id=batch.id,
            row_number=r["rowNumber"],
            raw_data=r["raw"],
            normalized_data={**r["normalized"], "_previewStatus": r["status"]},
            status=status,
            created_at=utcnow(),
        )
        db.add(row)
        db.flush()
        for e in r.get("errors", []) + r.get("warnings", []):
            db.add(ImportRowError(
                batch_id=batch.id,
                import_row_id=row.id,
                column_name=e.get("column"),
                error_code=e.get("code"),
                message=e.get("message"),
                severity=e.get("severity", "error"),
                created_at=utcnow(),
            ))

    db.add(AuditLog(
        actor_user_id=current.id,
        actor_email=current.email,
        action=AuditAction.IMPORT,
        entity_type="employee_headcount_preview",
        entity_id=str(batch.id),
        new_values={"fileName": file.filename, "summary": validation["summary"]},
        created_at=utcnow(),
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    ))
    touch_sync_state(db)
    db.commit()

    return {"data": {
        "batchId": str(batch.id),
        "fileName": file.filename,
        "sheet": wb["sheet"],
        "headers": headers,
        "expectedHeaders": expected,
        "missingHeaders": missing_headers,
        "extraHeaders": extra_headers,
        "summary": validation["summary"],
        "reconciliation": _headcount_reconciliation(validation),
        "rows": validation["rows"],
        "errors": validation["errors"],
        "pivot": wb.get("pivot"),
    }}


@router.post("/employees/commit")
async def commit_headcount_import_endpoint(
    request: Request,
    batchId: str = Form(None),
    file: UploadFile | None = File(None),
    conflictResolution: str = Form("none"),
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("imports.write")),
):
    if batchId:
        batch = db.get(ImportBatch, uuid.UUID(batchId))
        if not batch:
            raise HTTPException(status_code=404, detail="Batch not found")
        if batch.entity_type != ImportEntityType.EMPLOYEES:
            raise HTTPException(status_code=400, detail="Batch is not an employee headcount import")
        if batch.status == ImportStatus.COMMITTED:
            raise HTTPException(status_code=409, detail="Batch already committed")
        if (batch.summary or {}).get("importFormat") == "dashboard_template":
            validation_rows = _directory_batch_rows(db, batch)
            conflict_rows = sum(1 for r in validation_rows if (r.get("normalized") or {}).get("_action") == "conflict")
            if conflict_rows > 0 and conflictResolution != "skip_conflicts":
                raise HTTPException(status_code=409, detail=f"{conflict_rows} conflict row(s) must be resolved before commit. Re-preview and choose skip_conflicts.")
            result = commit_employee_directory(
                db, validation_rows, batch,
                actor_user_id=current.id, actor_email=current.email, request=request,
            )
            return {"data": _directory_result(result, validation_rows)}
        rows = db.execute(select(ImportRow).where(ImportRow.batch_id == batch.id).order_by(ImportRow.row_number)).scalars().all()
        validation_rows = []
        for r in rows:
            n = dict(r.normalized_data or {})
            preview_status = n.pop("_previewStatus", "valid" if r.status == ImportRowStatus.VALID else ("error" if r.status == ImportRowStatus.ERROR else "review"))
            validation_rows.append({
                "rowNumber": r.row_number,
                "status": preview_status,
                "raw": r.raw_data or {},
                "normalized": n,
                "errors": [],
                "warnings": [],
            })
        # recompute summary for report
        summary = {
            "totalRows": len(validation_rows),
            "validRows": sum(1 for r in validation_rows if r["status"] == "valid"),
            "errorRows": sum(1 for r in validation_rows if r["status"] == "error"),
            "reviewRows": sum(1 for r in validation_rows if r["status"] == "review"),
            "missingEmpIdRows": sum(1 for r in validation_rows if any("Missing EMP ID" in (r["normalized"].get("review_reason") or "") for _ in [0])),
            "duplicateEmpIdRows": sum(1 for r in validation_rows if "Duplicate EMP ID" in (r["normalized"].get("review_reason") or "") or "Placeholder EMP ID" in (r["normalized"].get("review_reason") or "")),
            "duplicateOfficialIdRows": sum(1 for r in validation_rows if "Duplicate Official ID" in (r["normalized"].get("review_reason") or "")),
            "uniqueOfficialIds": len({(r["normalized"].get("official_email") or "").lower() for r in validation_rows if r["normalized"].get("official_email")}),
            "uniqueEmpIds": len({r["normalized"].get("source_employee_id") for r in validation_rows if r["normalized"].get("source_employee_id") not in (None, "", "-")}),
        }
        result = commit_headcount_import(db, validation_rows, batch, actor_user_id=current.id, actor_email=current.email, request=request)
        return {"data": {**result, "summary": summary, "reconciliation": {
            "totalRows": summary["totalRows"],
            "inserted": result["inserted"],
            "updated": result["updated"],
            "skipped": result["skipped"],
            "conflicts": result["conflicts"],
            "missingEmpIdRows": summary["missingEmpIdRows"],
            "duplicateEmpIdRows": summary["duplicateEmpIdRows"],
            "duplicateOfficialIdRows": summary["duplicateOfficialIdRows"],
        }}}

    if file is None:
        raise HTTPException(status_code=400, detail="Provide batchId or file")
    content = await file.read()
    directory_wb = read_employee_directory_workbook(content)
    if directory_wb is not None:
        batch, preview = _create_directory_batch(
            db, directory_wb, file.filename or "employee-directory.xlsx", current
        )
        conflict_rows = int((preview.get("summary") or {}).get("conflictRows") or 0)
        if conflict_rows > 0 and conflictResolution != "skip_conflicts":
            raise HTTPException(status_code=409, detail=f"{conflict_rows} conflict row(s) must be resolved before commit. Preview and choose skip_conflicts.")
        result = commit_employee_directory(
            db, preview["rows"], batch,
            actor_user_id=current.id, actor_email=current.email, request=request,
        )
        return {"data": _directory_result(result, preview["rows"], preview)}
    wb = read_headcount_workbook(content)
    validation = validate_headcount(wb["rows"])
    batch = ImportBatch(
        id=uuid.uuid4(), entity_type=ImportEntityType.EMPLOYEES, original_file_name=file.filename or "headcount.xlsx",
        sheet_name=wb["sheet"], header_row=1, column_mapping={}, status=ImportStatus.VALIDATED,
        total_rows=validation["summary"]["totalRows"], valid_rows=validation["summary"]["validRows"],
        error_rows=validation["summary"]["errorRows"], duplicate_rows=validation["summary"]["reviewRows"],
        uploaded_by_user_id=current.id, created_at=utcnow(), validated_at=utcnow(),
    )
    db.add(batch)
    db.flush()
    result = commit_headcount_import(db, validation["rows"], batch, actor_user_id=current.id, actor_email=current.email, request=request)
    return {"data": {**result, "summary": validation["summary"], "reconciliation": {
        "totalRows": validation["summary"]["totalRows"],
        "inserted": result["inserted"],
        "updated": result["updated"],
        "skipped": result["skipped"],
        "conflicts": result["conflicts"],
        "missingEmpIdRows": validation["summary"]["missingEmpIdRows"],
        "duplicateEmpIdRows": validation["summary"]["duplicateEmpIdRows"],
        "duplicateOfficialIdRows": validation["summary"]["duplicateOfficialIdRows"],
    }}}


@router.get("/employees/history")
def headcount_import_history(db: Session = Depends(get_db), _user=Depends(require_permissions("imports.read"))):
    rows = db.execute(select(ImportBatch).where(ImportBatch.entity_type == ImportEntityType.EMPLOYEES).order_by(ImportBatch.created_at.desc()).limit(50)).scalars().all()
    return {"data": [{
        "id": str(b.id), "fileName": b.original_file_name, "status": b.status.value, "totalRows": b.total_rows,
        "validRows": b.valid_rows, "errorRows": b.error_rows, "duplicateRows": b.duplicate_rows,
        "insertedRows": b.inserted_rows, "updatedRows": b.updated_rows, "skippedRows": b.skipped_rows, "createdAt": b.created_at.isoformat() if b.created_at else None,
        "committedAt": b.committed_at.isoformat() if b.committed_at else None, "summary": b.summary,
    } for b in rows]}


@router.get("/employees/{batch_id:uuid}/details")
def employee_import_details(
    batch_id: uuid.UUID,
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("imports.read")),
):
    """Row-level details for one employee import batch (latest state)."""
    batch = db.get(ImportBatch, batch_id)
    if not batch or batch.entity_type != ImportEntityType.EMPLOYEES:
        raise HTTPException(status_code=404, detail="Employee import batch not found")

    rows = db.execute(
        select(ImportRow).where(ImportRow.batch_id == batch.id).order_by(ImportRow.row_number)
    ).scalars().all()
    row_errors = db.execute(
        select(ImportRowError).where(ImportRowError.batch_id == batch.id).order_by(ImportRowError.id)
    ).scalars().all()

    errors_by_row: dict[int, list[str]] = {}
    for error in row_errors:
        if error.import_row_id is not None:
            errors_by_row.setdefault(int(error.import_row_id), []).append(error.message)

    committed = batch.status == ImportStatus.COMMITTED
    counts = {"added": 0, "valid": 0, "skipped": 0, "conflicts": 0}
    items = []
    for row in rows:
        normalized = dict(row.normalized_data or {})
        action = normalized.get("_action")
        preview_status = normalized.get("_previewStatus") or normalized.get("status")

        if action == "conflict":
            category = "conflicts"
        elif row.status == ImportRowStatus.ERROR or action == "skip" or preview_status == "error":
            category = "skipped"
        elif committed:
            category = "added"
        else:
            category = "valid"
        counts[category] += 1

        reason = " | ".join(errors_by_row.get(int(row.id), []))
        if not reason:
            reason = str(normalized.get("review_reason") or "")
        if category == "conflicts" and normalized.get("_existingEmployeeCode"):
            reason = reason or f"Existing employee {normalized['_existingEmployeeCode']} (no overwrite)"

        items.append({
            "row": row.row_number,
            "empId": normalized.get("source_employee_id"),
            "name": normalized.get("employee_name"),
            "email": normalized.get("official_email"),
            "currentProject": normalized.get("current_project"),
            "manager": normalized.get("manager_name"),
            "status": category if committed else (preview_status or row.status.value),
            "category": category,
            "reason": reason,
        })

    return {"data": {
        "batchId": str(batch.id),
        "fileName": batch.original_file_name,
        "status": batch.status.value,
        "totalRows": batch.total_rows,
        "validRows": batch.valid_rows,
        "errorRows": batch.error_rows,
        "duplicateRows": batch.duplicate_rows,
        "insertedRows": batch.inserted_rows,
        "updatedRows": batch.updated_rows,
        "skippedRows": batch.skipped_rows,
        "createdAt": batch.created_at.isoformat() if batch.created_at else None,
        "committedAt": batch.committed_at.isoformat() if batch.committed_at else None,
        "counts": counts,
        "rows": items,
    }}


@router.get("/employees/pivot")
def headcount_pivot(_user=Depends(require_permissions("projects.read"))):
    from pathlib import Path
    root = Path(__file__).resolve().parents[4]
    candidates = [
        root / "Overall_HC_Details_Dec'26-2.xlsx",
        root / "data" / "Overall_HC_Details_Dec'26-2.xlsx",
        Path.cwd() / "Overall_HC_Details_Dec'26-2.xlsx",
        Path.cwd() / "data" / "Overall_HC_Details_Dec'26-2.xlsx",
        Path.cwd().parent / "Overall_HC_Details_Dec'26-2.xlsx",
        root / "Overall_HC_Details_Dec'26.xlsx",
        Path.cwd() / "Overall_HC_Details_Dec'26.xlsx",
        Path.cwd().parent / "Overall_HC_Details_Dec'26.xlsx",
    ]
    for path in candidates:
        if not path.exists():
            continue
        try:
            content = path.read_bytes()
            directory = read_employee_directory_workbook(content)
            if directory is not None:
                pivot = directory.get("pivot") or {}
                # Include Mark_HC_Split so UI can render the same workbook table.
                pivot = {**pivot, "markHcSplit": directory.get("mark_hc")}
                return {"data": pivot}
            wb = read_headcount_workbook(content)
            return {"data": wb.get("pivot")}
        except Exception:
            continue
    raise HTTPException(status_code=404, detail="Pivot workbook not found")


# --- Project workbook import (Project Dashboard_V1.1.xlsx) ---

@router.post("/projects/preview")
async def preview_project_workbook_import(
    request: Request,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("imports.write")),
):
    content = await file.read()
    preview = build_project_preview(db, content, file.filename or "Project Dashboard_V1.1.xlsx")
    batch = ImportBatch(
        id=uuid.uuid4(),
        entity_type=ImportEntityType.PROJECT_WORKBOOK,
        original_file_name=file.filename or "Project Dashboard_V1.1.xlsx",
        sheet_name="ALL",
        header_row=1,
        column_mapping={},
        status=ImportStatus.VALIDATED,
        total_rows=preview["summary"]["totalRows"],
        valid_rows=preview["summary"].get("matchedRows", 0),
        error_rows=preview["summary"].get("totalIssues", 0),
        duplicate_rows=preview["summary"].get("reviewRows", 0),
        uploaded_by_user_id=current.id,
        created_at=utcnow(),
        validated_at=utcnow(),
        summary={"preview": preview["summary"], "sheetSummaries": preview["sheetSummaries"]},
    )
    db.add(batch)
    db.add(AuditLog(
        actor_user_id=current.id,
        actor_email=current.email,
        action=AuditAction.IMPORT,
        entity_type="project_workbook_preview",
        entity_id=str(batch.id),
        new_values={"fileName": file.filename, "summary": preview["summary"]},
        created_at=utcnow(),
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    ))
    touch_sync_state(db)
    db.commit()
    return {"data": {"batchId": str(batch.id), **preview}}


@router.post("/projects/commit")
async def commit_project_workbook_import(
    request: Request,
    file: UploadFile = File(...),
    batchId: str | None = Form(None),
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("imports.write")),
):
    # Commit requires explicit user action. batchId accepted for traceability; file is source of truth.
    content = await file.read()
    result = commit_project_workbook(
        db, content, file.filename or "Project Dashboard_V1.1.xlsx",
        actor_user_id=current.id, actor_email=current.email, request=request,
    )
    if batchId:
        result["previewBatchId"] = batchId
    return {"data": result}


@router.get("/projects/history")
def project_workbook_import_history(
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("imports.read")),
):
    rows = db.execute(
        select(ImportBatch)
        .where(ImportBatch.entity_type == ImportEntityType.PROJECT_WORKBOOK)
        .order_by(ImportBatch.created_at.desc())
        .limit(50)
    ).scalars().all()
    return {"data": [{
        "id": str(b.id),
        "fileName": b.original_file_name,
        "status": b.status.value,
        "totalRows": b.total_rows,
        "validRows": b.valid_rows,
        "errorRows": b.error_rows,
        "duplicateRows": b.duplicate_rows,
        "insertedRows": b.inserted_rows,
        "updatedRows": b.updated_rows,
        "createdAt": b.created_at.isoformat() if b.created_at else None,
        "committedAt": b.committed_at.isoformat() if b.committed_at else None,
        "summary": b.summary,
    } for b in rows]}
