from __future__ import annotations

from datetime import date
from typing import Any, Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import String, cast, distinct, func, or_, select, text
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permissions, require_superuser
from app.core.time import utcnow
from app.db.session import get_db
from app.services.sync import touch_sync_state
from app.models import AuditLog, ExitedEmployee, ExitedEmployeeImportBatch
from app.models.enums import AuditAction
from app.services.exited_employee_export import build_exited_employee_export_workbook
from app.services.exited_employee_import import (
    DEFAULT_EXIT_SHEET,
    commit_parsed,
    existing_emp_ids,
    list_sheets,
    parse_workbook,
    serialize_exited_employee,
    serialize_import_batch,
)

router = APIRouter(prefix="/exited-employees", tags=["exited-employees"])

XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def require_exit_admin(
    current: CurrentUser = Depends(require_permissions("employees.write", "imports.write")),
) -> CurrentUser:
    """Existing RBAC plus the administrator-only rule for exited records."""
    if (current.role or '').upper() not in {'SUPERUSER', 'ADMIN'}:
        raise HTTPException(status_code=403, detail="Administrator access required")
    return current


def _parse_iso_date(value: str | None, field: str) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"{field} must be an ISO date (YYYY-MM-DD)") from exc


def _string_filters(
    search: str | None,
    manager: str | None,
    project: str | None,
    role: str | None,
    designation: str | None,
    work_location: str | None,
    exit_date_from: str | None,
    exit_date_to: str | None,
) -> list[Any]:
    conditions: list[Any] = []
    if search and search.strip():
        term = f"%{search.strip().casefold()}%"
        conditions.append(or_(
            cast(ExitedEmployee.emp_id, String).ilike(term),
            func.lower(ExitedEmployee.name).like(term),
            func.lower(ExitedEmployee.manager).like(term),
            func.lower(ExitedEmployee.official_email).like(term),
            func.lower(ExitedEmployee.current_project).like(term),
        ))
    exact_filters = [
        (ExitedEmployee.manager, manager),
        (ExitedEmployee.current_project, project),
        (ExitedEmployee.role, role),
        (ExitedEmployee.designation, designation),
        (ExitedEmployee.work_location, work_location),
    ]
    for column, value in exact_filters:
        if value and value.strip():
            conditions.append(func.lower(column) == value.strip().casefold())
    start = _parse_iso_date(exit_date_from, "exitDateFrom")
    end = _parse_iso_date(exit_date_to, "exitDateTo")
    if start:
        conditions.append(ExitedEmployee.end_date >= start)
    if end:
        conditions.append(ExitedEmployee.end_date <= end)
    return conditions


SORT_COLUMNS = {
    "empId": ExitedEmployee.emp_id,
    "name": ExitedEmployee.name,
    "manager": ExitedEmployee.manager,
    "currentProject": ExitedEmployee.current_project,
    "role": ExitedEmployee.role,
    "designation": ExitedEmployee.designation,
    "officialEmail": ExitedEmployee.official_email,
    "workMode": ExitedEmployee.work_mode,
    "workLocation": ExitedEmployee.work_location,
    "startDate": ExitedEmployee.start_date,
    "endDate": ExitedEmployee.end_date,
    "sapStatus": ExitedEmployee.sap_status,
    "opsComments": ExitedEmployee.ops_comments,
}


def _ordered_query(conditions: list[Any], sort_by: str, sort_direction: str):
    column = SORT_COLUMNS.get(sort_by, ExitedEmployee.end_date)
    direction = column.asc() if sort_direction == "asc" else column.desc()
    return select(ExitedEmployee).where(*conditions).order_by(direction, ExitedEmployee.emp_id.asc())


def require_exit_superuser(
    current: CurrentUser = Depends(require_superuser()),
) -> CurrentUser:
    """Permanent delete is restricted to SUPERUSER only (legacy selected-delete endpoint)."""
    return current


def require_exit_delete_admin(
    current: CurrentUser = Depends(require_permissions("exited_employees.delete")),
) -> CurrentUser:
    """Permanent delete-all is restricted to authorized Superuser/Admin roles."""
    if (current.role or '').upper() not in {'SUPERUSER', 'ADMIN'}:
        raise HTTPException(status_code=403, detail="Administrator access required")
    return current


def _permanent_delete_audit_action(db: Session) -> AuditAction:
    """Ensure PERMANENT_DELETE exists in the database audit enum.

    Migration 0017 adds this value, but local/dev databases may not have been
    upgraded yet. PostgreSQL enum additions must run outside a transaction, so
    this uses an autocommit connection and fails with clear guidance if the
    database cannot be updated.
    """
    bind = db.get_bind()
    if bind is None or bind.dialect.name != "postgresql":
        return AuditAction.PERMANENT_DELETE

    check_sql = text(
        """
        SELECT 1
        FROM pg_enum e
        JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typname = 'audit_action' AND e.enumlabel = 'PERMANENT_DELETE'
        """
    )

    def _exists() -> bool:
        try:
            with bind.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
                return bool(conn.execute(check_sql).scalar())
        except Exception:
            return False

    if _exists():
        return AuditAction.PERMANENT_DELETE

    # ALTER TYPE ... ADD VALUE cannot run inside a transaction block.
    try:
        with bind.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
            conn.execute(text("ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'PERMANENT_DELETE'"))
    except Exception:
        try:
            with bind.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
                conn.execute(text("ALTER TYPE audit_action ADD VALUE 'PERMANENT_DELETE'"))
        except Exception as exc:
            raise HTTPException(
                status_code=409,
                detail=(
                    "Database audit enum is missing PERMANENT_DELETE. Run "
                    "`alembic upgrade head` (migration 0017_exited_employee_permanent_delete) "
                    "or grant ALTER TYPE permission and retry. No records were deleted."
                ),
            ) from exc

    # Reset session state after autocommit DDL so the next transaction sees it.
    try:
        db.rollback()
    except Exception:
        pass

    if not _exists():
        raise HTTPException(
            status_code=409,
            detail=(
                "Database audit enum is missing PERMANENT_DELETE. Run "
                "`alembic upgrade head` (migration 0017_exited_employee_permanent_delete) "
                "and retry. No records were deleted."
            ),
        )

    return AuditAction.PERMANENT_DELETE


def _facets(db: Session) -> dict[str, list[str]]:
    result: dict[str, list[str]] = {}
    for key, column in [
        ("managers", ExitedEmployee.manager),
        ("projects", ExitedEmployee.current_project),
        ("roles", ExitedEmployee.role),
        ("designations", ExitedEmployee.designation),
        ("workLocations", ExitedEmployee.work_location),
    ]:
        rows = db.execute(
            select(distinct(column)).where(column.is_not(None)).order_by(column)
        ).scalars().all()
        result[key] = sorted({str(value).strip() for value in rows if str(value).strip()})
    return result


@router.get("/summary")
def exited_employee_summary(
    db: Session = Depends(get_db),
    _user: CurrentUser = Depends(require_permissions("employees.read")),
):
    today = utcnow().date()
    month_start = today.replace(day=1)
    quarter_start_month = ((today.month - 1) // 3) * 3 + 1
    quarter_start = date(today.year, quarter_start_month, 1)
    quarter_end_month = quarter_start_month + 2
    quarter_end = date(today.year, quarter_end_month, 1) if quarter_end_month <= 12 else date(today.year, 12, 31)

    total = db.execute(select(func.count()).select_from(ExitedEmployee)).scalar_one()
    this_month = db.execute(
        select(func.count()).select_from(ExitedEmployee).where(ExitedEmployee.end_date >= month_start)
    ).scalar_one()
    this_quarter = db.execute(
        select(func.count()).select_from(ExitedEmployee).where(
            ExitedEmployee.end_date >= quarter_start,
            ExitedEmployee.end_date <= quarter_end,
        )
    ).scalar_one()
    project_rows = db.execute(
        select(ExitedEmployee.current_project, func.count().label("count"))
        .where(ExitedEmployee.current_project.is_not(None))
        .group_by(ExitedEmployee.current_project)
        .order_by(func.count().desc(), ExitedEmployee.current_project.asc())
        .limit(10)
    ).all()
    latest_import = db.execute(
        select(ExitedEmployeeImportBatch.created_at)
        .order_by(ExitedEmployeeImportBatch.created_at.desc())
        .limit(1)
    ).scalar_one_or_none()

    return {"data": {
        "total": int(total),
        "exitsThisMonth": int(this_month),
        "exitsThisQuarter": int(this_quarter),
        "byProject": [
            {"project": str(project).strip(), "count": int(count)}
            for project, count in project_rows if str(project).strip()
        ],
        "asOf": today.isoformat(),
        "latestImportAt": latest_import.isoformat() if latest_import else None,
    }}


@router.get("/import/history")
def exited_employee_import_history(
    page: int = Query(1, ge=1),
    pageSize: int = Query(10, ge=1, le=100),
    db: Session = Depends(get_db),
    _user: CurrentUser = Depends(require_permissions("imports.read")),
):
    total = db.execute(select(func.count()).select_from(ExitedEmployeeImportBatch)).scalar_one()
    rows = db.execute(
        select(ExitedEmployeeImportBatch)
        .order_by(ExitedEmployeeImportBatch.created_at.desc())
        .offset((page - 1) * pageSize)
        .limit(pageSize)
    ).scalars().all()
    return {"data": {
        "rows": [serialize_import_batch(row) for row in rows],
        "total": int(total),
        "page": page,
        "pageSize": pageSize,
    }}


@router.get("/import/history/{batch_key}")
def exited_employee_import_details(
    batch_key: str,
    db: Session = Depends(get_db),
    _user: CurrentUser = Depends(require_permissions("imports.read")),
):
    batch = db.execute(
        select(ExitedEmployeeImportBatch).where(ExitedEmployeeImportBatch.batch_key == batch_key)
    ).scalar_one_or_none()
    if not batch:
        raise HTTPException(status_code=404, detail="Import batch not found")
    return {"data": serialize_import_batch(batch)}


def _validate_sheet(content: bytes, file_name: str, requested: str | None) -> str:
    sheets = list_sheets(content, file_name)
    if not sheets:
        raise HTTPException(
            status_code=400,
            detail="No employee exit worksheet was detected. Choose a workbook with an EMP ID and exit records.",
        )
    allowed = {option["name"] for option in sheets}
    if requested:
        if requested not in allowed:
            raise HTTPException(
                status_code=400,
                detail="The selected worksheet is a pivot, metadata or raw workforce sheet and cannot be imported.",
            )
        return requested
    preferred = next((option["name"] for option in sheets if option["isDefault"]), sheets[0]["name"])
    return preferred or DEFAULT_EXIT_SHEET


def _validate_upload(file: UploadFile) -> str:
    name = (file.filename or "").casefold()
    if not name.endswith((".xlsx", ".xlsm", ".xls")):
        raise HTTPException(status_code=400, detail="Upload an .xlsx or .xls workbook")
    return file.filename or "exited-employees.xlsx"


@router.post("/import/preview")
async def preview_exited_employee_import(
    file: UploadFile = File(...),
    sheetName: str | None = Form(None),
    db: Session = Depends(get_db),
    _current: CurrentUser = Depends(require_exit_admin),
):
    file_name = _validate_upload(file)
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="The uploaded workbook is empty")
    sheet = _validate_sheet(content, file_name, sheetName)
    try:
        parsed = parse_workbook(
            content,
            file_name,
            sheet,
            existing_emp_ids=existing_emp_ids(db),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"data": parsed.to_dict(preview_limit=100)}


@router.post("/import/commit")
async def commit_exited_employee_import(
    request: Request,
    file: UploadFile = File(...),
    sheetName: str | None = Form(None),
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_exit_admin),
):
    file_name = _validate_upload(file)
    content = await file.read()
    sheet = _validate_sheet(content, file_name, sheetName)
    try:
        parsed = parse_workbook(
            content,
            file_name,
            sheet,
            existing_emp_ids=existing_emp_ids(db),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if parsed.summary["validRows"] <= 0:
        raise HTTPException(status_code=400, detail="No valid employee records to import")
    result = commit_parsed(db, parsed, current, file_name)
    result["requestId"] = request.headers.get("x-request-id")
    return {"data": result}


@router.get("/export")
def export_exited_employees(
    search: str | None = Query(None),
    manager: str | None = Query(None),
    project: str | None = Query(None),
    role: str | None = Query(None),
    designation: str | None = Query(None),
    workLocation: str | None = Query(None),
    exitDateFrom: str | None = Query(None),
    exitDateTo: str | None = Query(None),
    db: Session = Depends(get_db),
    _user: CurrentUser = Depends(require_permissions("employees.export")),
):
    conditions = _string_filters(
        search, manager, project, role, designation, workLocation, exitDateFrom, exitDateTo
    )
    rows = db.execute(_ordered_query(conditions, "endDate", "desc")).scalars().all()
    content = build_exited_employee_export_workbook(
        [serialize_exited_employee(row) for row in rows]
    )
    filename = f"exited-employees-{utcnow().date().isoformat()}.xlsx"
    return Response(
        content=content,
        media_type=XLSX_MEDIA_TYPE,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Export-Row-Count": str(len(rows)),
            "Cache-Control": "no-store",
        },
    )


@router.get("")
def list_exited_employees(
    search: str | None = Query(None),
    manager: str | None = Query(None),
    project: str | None = Query(None),
    role: str | None = Query(None),
    designation: str | None = Query(None),
    workLocation: str | None = Query(None),
    exitDateFrom: str | None = Query(None),
    exitDateTo: str | None = Query(None),
    sortBy: str = Query("endDate"),
    sortDirection: Literal["asc", "desc"] = Query("desc"),
    page: int = Query(1, ge=1),
    pageSize: int = Query(25, ge=1, le=200),
    db: Session = Depends(get_db),
    _user: CurrentUser = Depends(require_permissions("employees.read")),
):
    conditions = _string_filters(
        search, manager, project, role, designation, workLocation, exitDateFrom, exitDateTo
    )
    total = db.execute(
        select(func.count()).select_from(ExitedEmployee).where(*conditions)
    ).scalar_one()
    rows = db.execute(
        _ordered_query(conditions, sortBy, sortDirection)
        .offset((page - 1) * pageSize)
        .limit(pageSize)
    ).scalars().all()
    return {"data": {
        "rows": [serialize_exited_employee(row) for row in rows],
        "total": int(total),
        "page": page,
        "pageSize": pageSize,
        "facets": _facets(db),
    }}


class ExitedEmployeePatch(BaseModel):
    opsComments: str | None = None
    comments: str | None = None
    sapStatus: str | None = None
    noticeStatus: str | None = None


class ExitedEmployeeBulkDelete(BaseModel):
    mode: Literal["ids", "filtered"] = "ids"
    empIds: list[str] = Field(default_factory=list)
    confirmation: str
    # filters used when mode == "filtered" (same semantics as list endpoint)
    search: str | None = None
    manager: str | None = None
    project: str | None = None
    role: str | None = None
    designation: str | None = None
    workLocation: str | None = None
    exitDateFrom: str | None = None
    exitDateTo: str | None = None
    # Optional safety check from UI: expected number of records to delete.
    expectedCount: int | None = Field(default=None, ge=0)


class ExitedEmployeeDeleteAll(BaseModel):
    confirmation: str
    expectedCount: int | None = Field(default=None, ge=0)


@router.patch("/{emp_id}")
def patch_exited_employee(
    emp_id: str,
    payload: ExitedEmployeePatch,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_exit_admin),
):
    row = db.execute(
        select(ExitedEmployee).where(func.upper(ExitedEmployee.emp_id) == emp_id.strip().upper())
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Exited employee not found")
    previous: dict[str, Any] = {}
    for field in payload.model_fields_set:
        value = getattr(payload, field)
        column = {
            "opsComments": "ops_comments",
            "comments": "comments",
            "sapStatus": "sap_status",
            "noticeStatus": "notice_status",
        }.get(field)
        if column is None:
            continue
        previous[column] = getattr(row, column)
        setattr(row, column, value.strip() if isinstance(value, str) else value)
    row.updated_at = utcnow()
    db.add(AuditLog(
        actor_user_id=current.id,
        actor_email=current.email,
        action=AuditAction.UPDATE,
        entity_type="exited_employee",
        entity_id=row.emp_id,
        previous_values=previous,
        new_values=payload.model_dump(exclude_unset=True),
        created_at=utcnow(),
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    ))
    try:
        touch_sync_state(db)
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(row)
    return {"data": serialize_exited_employee(row)}



def _commit_permanent_delete_exited_rows(
    *,
    db: Session,
    request: Request,
    current: CurrentUser,
    rows: list[ExitedEmployee],
    mode: str,
    action_name: str,
    expected_count: int | None,
    filters: dict[str, Any] | None = None,
) -> dict[str, Any]:
    if expected_count is not None and len(rows) != expected_count:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Selected record count changed (expected {expected_count}, found {len(rows)}). "
                "Refresh the list and try again."
            ),
        )

    # Lock rows for delete to avoid races with concurrent imports/edits.
    # (Caller should provide rows selected with FOR UPDATE when possible.)
    deleted_emp_ids = [str(row.emp_id).strip().upper() for row in rows]
    deleted_internal_ids = [str(row.id) for row in rows]
    deleted_count = len(rows)

    audit_action = _permanent_delete_audit_action(db)

    try:
        if deleted_count > 0:
            for row in rows:
                db.delete(row)
            db.flush()  # surface FK/constraint issues before audit commit

        db.add(AuditLog(
            actor_user_id=current.id,
            actor_email=current.email,
            action=audit_action,
            entity_type="exited_employee",
            entity_id="ALL" if mode == "all" else (",".join(deleted_emp_ids[:50]) if deleted_emp_ids else None),
            previous_values=None,
            new_values={
                "module": "EXITED_EMPLOYEES",
                "action": action_name,
                "deletedCount": deleted_count,
                "deletedEmpIds": deleted_emp_ids[:500],
                "deletedEmpIdsTruncated": max(0, len(deleted_emp_ids) - 500),
                "selectionMode": mode,
                "filters": filters or {},
                "expectedCount": expected_count,
            },
            changed_fields=["deletedCount", "deletedEmpIds", "selectionMode"],
            request_id=request.headers.get("x-request-id"),
            ip_address=request.client.host if request.client else None,
            user_agent=request.headers.get("user-agent"),
            created_at=utcnow(),
        ))

        touch_sync_state(db)
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:
        db.rollback()
        message = str(exc).strip() or "database constraint error"
        if "invalid input value for enum audit_action" in message and "PERMANENT_DELETE" in message:
            message = (
                "Database is missing audit_action value PERMANENT_DELETE. "
                "Run `alembic upgrade head` (migration 0017_exited_employee_permanent_delete) and retry."
            )
        raise HTTPException(status_code=409, detail=f"Could not permanently delete selected records: {message}") from exc

    return {
        "deletedCount": deleted_count,
        "deletedEmpIds": deleted_emp_ids,
        "deletedIds": deleted_internal_ids,
        "module": "EXITED_EMPLOYEES",
        "action": action_name,
        "selectionMode": mode,
    }


@router.delete("")
def permanently_delete_exited_employees(
    payload: ExitedEmployeeBulkDelete,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_exit_superuser),
):
    confirmation = (payload.confirmation or "").strip()
    if confirmation != "DELETE":
        raise HTTPException(status_code=400, detail="Confirmation value must be DELETE")

    if payload.mode == "filtered":
        conditions = _string_filters(
            payload.search,
            payload.manager,
            payload.project,
            payload.role,
            payload.designation,
            payload.workLocation,
            payload.exitDateFrom,
            payload.exitDateTo,
        )
        rows = db.execute(
            select(ExitedEmployee).where(*conditions).order_by(ExitedEmployee.emp_id.asc()).with_for_update()
        ).scalars().all()
        if not rows:
            raise HTTPException(status_code=400, detail="No exited employee records matched the selected filters")
        filters = {
            "search": payload.search,
            "manager": payload.manager,
            "project": payload.project,
            "role": payload.role,
            "designation": payload.designation,
            "workLocation": payload.workLocation,
            "exitDateFrom": payload.exitDateFrom,
            "exitDateTo": payload.exitDateTo,
        }
    else:
        # Normalize, preserve order, remove empties/duplicates.
        normalized: list[str] = []
        seen: set[str] = set()
        for raw in payload.empIds:
            emp_id = str(raw or "").strip().upper()
            if not emp_id or emp_id in seen:
                continue
            seen.add(emp_id)
            normalized.append(emp_id)
        if not normalized:
            raise HTTPException(status_code=400, detail="No valid employee IDs were provided")

        rows = db.execute(
            select(ExitedEmployee)
            .where(func.upper(ExitedEmployee.emp_id).in_(normalized))
            .with_for_update()
        ).scalars().all()
        found_by_emp_id = {str(row.emp_id).strip().upper(): row for row in rows}
        missing = [emp_id for emp_id in normalized if emp_id not in found_by_emp_id]
        if missing:
            raise HTTPException(
                status_code=404,
                detail=f"Selected record(s) no longer exist: {', '.join(missing[:10])}{'...' if len(missing) > 10 else ''}",
            )
        row_by_id = {str(row.emp_id).strip().upper(): row for row in rows}
        rows = [row_by_id[emp_id] for emp_id in normalized]
        filters = {"empIdsCount": len(normalized)}

    result = _commit_permanent_delete_exited_rows(
        db=db,
        request=request,
        current=current,
        rows=rows,
        mode=payload.mode,
        action_name="PERMANENT_DELETE_SELECTED" if payload.mode == "ids" else "PERMANENT_DELETE_FILTERED",
        expected_count=payload.expectedCount,
        filters=filters,
    )
    return {"data": result}


@router.post("/permanent-delete-all")
def permanently_delete_all_exited_employees(
    payload: ExitedEmployeeDeleteAll,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_exit_delete_admin),
):
    """Permanently delete ALL exited employee records (separate from Delete Selected)."""
    confirmation = (payload.confirmation or "").strip()
    if confirmation != "DELETE ALL EXITED DATA":
        raise HTTPException(status_code=400, detail="Confirmation value must be DELETE ALL EXITED DATA")

    rows = db.execute(
        select(ExitedEmployee).order_by(ExitedEmployee.emp_id.asc()).with_for_update()
    ).scalars().all()
    # Empty table is allowed (idempotent success) but still audited.
    result = _commit_permanent_delete_exited_rows(
        db=db,
        request=request,
        current=current,
        rows=rows,
        mode="all",
        action_name="PERMANENT_DELETE_EXITED_DATA",
        expected_count=payload.expectedCount,
        filters={},
    )
    return {"data": result}

@router.get("/{emp_id}")
def get_exited_employee(
    emp_id: str,
    db: Session = Depends(get_db),
    _user: CurrentUser = Depends(require_permissions("employees.read")),
):
    row = db.execute(
        select(ExitedEmployee).where(func.upper(ExitedEmployee.emp_id) == emp_id.strip().upper())
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Exited employee not found")
    return {"data": serialize_exited_employee(row)}
