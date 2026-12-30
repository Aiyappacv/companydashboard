from __future__ import annotations

import uuid
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permissions, require_superuser
from app.core.time import utcnow
from app.db.session import get_db
from app.models import AppUser, AuditLog, Employee
from app.models.enums import AuditAction
from app.models.employment_movement import EmploymentMovementEvent
from app.services.employment_movement_service import (
    list_movement_events,
    record_employee_movement,
    resolve_manager,
    serialize_movement_event,
)
from app.services.sync import touch_sync_state

router = APIRouter(prefix="/employment-movements", tags=["employment-movements"])


def _can_admin_scope(current: CurrentUser) -> bool:
    # Admin/superuser can see all; manager role sees scoped records.
    return (current.role or "").upper() in {"SUPERUSER", "ADMIN"} or "users.read" in (current.permissions or set())


def _scope_manager_employee_id(current: CurrentUser) -> uuid.UUID | None:
    if _can_admin_scope(current):
        return None
    # Managers/limited roles only see records for their team (direct reports).
    return current.employee_id


class ManualMovementIn(BaseModel):
    employeeId: str = Field(min_length=1)
    newManagerId: str | None = None
    newManagerName: str | None = None
    newProjectName: str | None = None
    effectiveDate: date
    reason: str | None = None


class RawSheetStatusIn(BaseModel):
    updatedToRawSheet: bool


@router.get("")
def list_employment_movements(
    q: str | None = Query(default=None),
    previousManager: str | None = Query(default=None),
    newManager: str | None = Query(default=None),
    previousProject: str | None = Query(default=None),
    newProject: str | None = Query(default=None),
    movementType: str | None = Query(default=None),
    effectiveFrom: date | None = Query(default=None),
    effectiveTo: date | None = Query(default=None),
    rawSheetStatus: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    pageSize: int = Query(default=25, ge=1, le=200),
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("movements.read")),
):
    is_superuser = (current.role or "").upper() == "SUPERUSER"
    if rawSheetStatus and not is_superuser:
        raise HTTPException(status_code=403, detail="Superuser access required")
    scope_manager = _scope_manager_employee_id(current)
    rows, total = list_movement_events(
        db,
        q=q,
        previous_manager=previousManager,
        new_manager=newManager,
        previous_project=previousProject,
        new_project=newProject,
        movement_type=movementType,
        effective_from=effectiveFrom,
        effective_to=effectiveTo,
        raw_sheet_status=rawSheetStatus,
        limit=pageSize,
        offset=(page - 1) * pageSize,
        manager_employee_id=scope_manager,
    )
    return {
        "data": [serialize_movement_event(r) for r in rows],
        "total": total,
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/summary")
def employment_movements_summary(
    q: str | None = Query(default=None),
    previousManager: str | None = Query(default=None),
    newManager: str | None = Query(default=None),
    previousProject: str | None = Query(default=None),
    newProject: str | None = Query(default=None),
    movementType: str | None = Query(default=None),
    effectiveFrom: date | None = Query(default=None),
    effectiveTo: date | None = Query(default=None),
    rawSheetStatus: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("movements.read")),
):
    scope_manager = _scope_manager_employee_id(current)
    # Summary follows the same filters as register (DB-filtered).
    from sqlalchemy import case, func, or_
    from app.models.employment_movement import EmploymentMovementEvent

    is_superuser = (current.role or "").upper() == "SUPERUSER"
    if rawSheetStatus and not is_superuser:
        raise HTTPException(status_code=403, detail="Superuser access required")

    stmt = (
        select(
            func.count(EmploymentMovementEvent.id),
            func.count(func.distinct(EmploymentMovementEvent.employee_id)),
            func.sum(case((EmploymentMovementEvent.movement_type == "Manager Change", 1), else_=0)),
            func.sum(case((EmploymentMovementEvent.movement_type == "Project Change", 1), else_=0)),
            func.sum(case((EmploymentMovementEvent.movement_type == "Manager & Project Change", 1), else_=0)),
            func.sum(case((EmploymentMovementEvent.updated_to_raw_sheet.is_(None), 1), else_=0)),
            func.sum(case((EmploymentMovementEvent.updated_to_raw_sheet.is_(True), 1), else_=0)),
            func.sum(case((EmploymentMovementEvent.updated_to_raw_sheet.is_(False), 1), else_=0)),
        )
        .join(Employee, EmploymentMovementEvent.employee_id == Employee.id)
        .where(Employee.deleted_at.is_(None))
    )
    if scope_manager is not None:
        stmt = stmt.where(or_(Employee.manager_id == scope_manager, EmploymentMovementEvent.updated_by_user_id == scope_manager))
    if q:
        qq = f"%{q.strip().lower()}%"
        stmt = stmt.where(or_(
            func.lower(EmploymentMovementEvent.employee_name_snapshot).like(qq),
            func.lower(EmploymentMovementEvent.employee_code_snapshot).like(qq),
            func.lower(func.coalesce(EmploymentMovementEvent.official_email_snapshot, "")).like(qq),
        ))
    if previousManager:
        stmt = stmt.where(func.lower(func.coalesce(EmploymentMovementEvent.previous_manager_name, "")).like(f"%{previousManager.strip().lower()}%"))
    if newManager:
        stmt = stmt.where(func.lower(func.coalesce(EmploymentMovementEvent.new_manager_name, "")).like(f"%{newManager.strip().lower()}%"))
    if previousProject:
        stmt = stmt.where(func.lower(func.coalesce(EmploymentMovementEvent.previous_project_name, "")).like(f"%{previousProject.strip().lower()}%"))
    if newProject:
        stmt = stmt.where(func.lower(func.coalesce(EmploymentMovementEvent.new_project_name, "")).like(f"%{newProject.strip().lower()}%"))
    if movementType and movementType != "all":
        stmt = stmt.where(EmploymentMovementEvent.movement_type == movementType)
    if effectiveFrom:
        stmt = stmt.where(EmploymentMovementEvent.effective_date >= effectiveFrom)
    if effectiveTo:
        stmt = stmt.where(EmploymentMovementEvent.effective_date <= effectiveTo)
    if rawSheetStatus == "pending":
        stmt = stmt.where(EmploymentMovementEvent.updated_to_raw_sheet.is_(None))
    elif rawSheetStatus == "yes":
        stmt = stmt.where(EmploymentMovementEvent.updated_to_raw_sheet.is_(True))
    elif rawSheetStatus == "no":
        stmt = stmt.where(EmploymentMovementEvent.updated_to_raw_sheet.is_(False))

    row = db.execute(stmt).one()
    total = int(row[0] or 0)
    unique = int(row[1] or 0)
    manager_changes = int(row[2] or 0)
    project_changes = int(row[3] or 0)
    both = int(row[4] or 0)
    actions_pending = int(row[5] or 0)
    raw_yes = int(row[6] or 0)
    raw_no = int(row[7] or 0)
    data = {
        "totalMovements": total,
        "managerChanges": manager_changes + both,
        "projectChanges": project_changes + both,
        "employeesMoved": unique,
    }
    # Superuser-only KPI data.
    if is_superuser:
        data["actionsPending"] = actions_pending
        data["updatedToRawSheetYes"] = raw_yes
        data["updatedToRawSheetNo"] = raw_no
    return {"data": data}


@router.get("/employee/{employee_code}")
def employee_movement_history(
    employee_code: str,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("movements.read")),
):
    emp = db.execute(select(Employee).where(Employee.employee_code == employee_code, Employee.deleted_at.is_(None))).scalar_one_or_none()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    scope_manager = _scope_manager_employee_id(current)
    if scope_manager is not None and emp.manager_id != scope_manager and emp.id != scope_manager:
        # Also allow if scoped manager has movement records they updated for this employee.
        has_access = db.execute(
            select(EmploymentMovementEvent.id).where(
                EmploymentMovementEvent.employee_id == emp.id,
                EmploymentMovementEvent.updated_by_user_id == scope_manager,
            ).limit(1)
        ).scalar_one_or_none()
        if has_access is None:
            raise HTTPException(status_code=403, detail="Not allowed to view this employee's movement history")

    rows = db.execute(
        select(EmploymentMovementEvent)
        .where(EmploymentMovementEvent.employee_id == emp.id)
        .order_by(EmploymentMovementEvent.effective_date.asc(), EmploymentMovementEvent.created_at.asc(), EmploymentMovementEvent.id.asc())
    ).scalars().all()
    return {
        "data": {
            "employee": {
                "id": emp.employee_code,
                "employeeCode": emp.employee_code,
                "name": emp.full_name,
                "officialEmail": emp.official_email or emp.email,
                "managerName": (emp.manager.full_name if emp.manager else None) or emp.manager_name,
                "currentProject": emp.lob,
            },
            "items": [serialize_movement_event(r) for r in rows],
        }
    }


@router.post("")
def create_employment_movement(
    payload: ManualMovementIn,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("movements.write")),
):
    emp = db.execute(select(Employee).where(Employee.employee_code == payload.employeeId, Employee.deleted_at.is_(None))).scalar_one_or_none()
    if not emp:
        # allow UUID
        try:
            emp_uuid = uuid.UUID(payload.employeeId)
        except Exception:
            emp_uuid = None
        if emp_uuid:
            emp = db.execute(select(Employee).where(Employee.id == emp_uuid, Employee.deleted_at.is_(None))).scalar_one_or_none()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")

    # Scope check for managers: can only move their own team.
    scope_manager = _scope_manager_employee_id(current)
    if scope_manager is not None and emp.manager_id != scope_manager:
        raise HTTPException(status_code=403, detail="Not allowed to update this employee")

    prev_manager_name = (emp.manager.full_name if emp.manager else None) or emp.manager_name
    prev_manager_id = emp.manager_id
    prev_project = emp.lob

    manager_input_provided = bool((payload.newManagerId or '').strip() or (payload.newManagerName or '').strip())
    new_manager = resolve_manager(db, manager_id=payload.newManagerId, manager_name=payload.newManagerName) if manager_input_provided else None
    if manager_input_provided:
        if new_manager:
            new_manager_name = new_manager.full_name
            new_manager_id = new_manager.id
        else:
            # Keep provided name snapshot but do not fabricate FK.
            new_manager_name = " ".join((payload.newManagerName or "").strip().split()) or prev_manager_name
            new_manager_id = None
    else:
        new_manager_name = prev_manager_name
        new_manager_id = prev_manager_id

    new_project_name = " ".join((payload.newProjectName or "").strip().split()) if (payload.newProjectName or "").strip() else None

    manager_changed = manager_input_provided and ((new_manager_name or "") != (prev_manager_name or ""))
    project_changed = new_project_name is not None and ((new_project_name or "") != (prev_project or ""))
    if not manager_changed and not project_changed:
        raise HTTPException(status_code=400, detail="No manager/project change detected")

    actor_user = db.get(AppUser, current.id)

    event = record_employee_movement(
        db,
        employee=emp,
        previous_manager_name=prev_manager_name,
        previous_manager_id=prev_manager_id,
        new_manager_name=new_manager_name if manager_changed else prev_manager_name,
        new_manager_id=new_manager_id if manager_changed else prev_manager_id,
        previous_project_name=prev_project,
        new_project_name=new_project_name if project_changed else prev_project,
        effective_date=payload.effectiveDate,
        reason=payload.reason,
        actor=actor_user,
        source="manual",
        dedupe_key=f"manual:{emp.id}:{payload.effectiveDate.isoformat()}:{(new_manager_name if manager_changed else prev_manager_name or '').lower()}:{(new_project_name if project_changed else prev_project or '').lower()}:{(payload.reason or '').strip().lower()}",
    )
    if event is None:
        raise HTTPException(status_code=400, detail="No movement event created")

    # Apply actual assignment update after movement event is created.
    if manager_changed:
        emp.manager_name = new_manager_name
        emp.manager_id = new_manager_id
    if project_changed:
        emp.lob = new_project_name
    emp.updated_by_user_id = current.id
    emp.updated_at = utcnow()

    db.add(AuditLog(
        actor_user_id=current.id,
        actor_email=current.email,
        action=AuditAction.UPDATE,
        entity_type="employment_movement",
        entity_id=str(event.id),
        new_values=serialize_movement_event(event),
        created_at=utcnow(),
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    ))
    touch_sync_state(db)
    db.commit()
    db.refresh(event)
    return {"data": serialize_movement_event(event)}


@router.patch("/{movement_id}/raw-sheet-status")
def update_movement_raw_sheet_status(
    movement_id: uuid.UUID,
    payload: RawSheetStatusIn,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_superuser()),
):
    row = db.execute(
        select(EmploymentMovementEvent).where(EmploymentMovementEvent.id == movement_id)
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Movement record not found")

    previous = row.updated_to_raw_sheet
    new_value = bool(payload.updatedToRawSheet)

    # No-op: do not create duplicate audit entries / unnecessary writes.
    if previous is new_value:
        return {"data": serialize_movement_event(row), "changed": False}

    row.updated_to_raw_sheet = new_value

    prev_label = "Pending" if previous is None else ("Yes" if previous is True else "No")
    new_label = "Yes" if new_value is True else "No"

    db.add(AuditLog(
        actor_user_id=current.id,
        actor_email=current.email,
        action=AuditAction.UPDATE,
        entity_type="employment_movement",
        entity_id=str(row.id),
        previous_values={
            "updatedToRawSheet": previous,
            "updatedToRawSheetLabel": prev_label,
            "movementEmployeeCode": row.employee_code_snapshot,
            "movementEmployeeName": row.employee_name_snapshot,
        },
        new_values={
            "updatedToRawSheet": new_value,
            "updatedToRawSheetLabel": new_label,
            "movementEmployeeCode": row.employee_code_snapshot,
            "movementEmployeeName": row.employee_name_snapshot,
        },
        changed_fields=["updated_to_raw_sheet"],
        created_at=utcnow(),
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    ))
    touch_sync_state(db)
    db.commit()
    db.refresh(row)
    return {"data": serialize_movement_event(row), "changed": True}


@router.get("/export")
def export_employment_movements(
    q: str | None = Query(default=None),
    previousManager: str | None = Query(default=None),
    newManager: str | None = Query(default=None),
    previousProject: str | None = Query(default=None),
    newProject: str | None = Query(default=None),
    movementType: str | None = Query(default=None),
    effectiveFrom: date | None = Query(default=None),
    effectiveTo: date | None = Query(default=None),
    rawSheetStatus: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("movements.read")),
):
    is_superuser = (current.role or "").upper() == "SUPERUSER"
    if rawSheetStatus and not is_superuser:
        raise HTTPException(status_code=403, detail="Superuser access required")
    scope_manager = _scope_manager_employee_id(current)
    rows, _total = list_movement_events(
        db,
        q=q,
        previous_manager=previousManager,
        new_manager=newManager,
        previous_project=previousProject,
        new_project=newProject,
        movement_type=movementType,
        effective_from=effectiveFrom,
        effective_to=effectiveTo,
        raw_sheet_status=rawSheetStatus,
        limit=100000,
        offset=0,
        manager_employee_id=scope_manager,
    )

    wb = Workbook()
    ws = wb.active
    ws.title = "Employment Movement"
    headers = ["S.No.", "EMP ID", "Employee Name", "Official Email ID", "Previous Manager", "New Manager", "Previous Project", "New Project", "Movement Type", "Effective Date", "Updated By", "Reason"]
    if is_superuser:
        headers.append("Updated to Raw Sheet")
    ws.append(headers)
    for cell in ws[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="1F4E5C")
        cell.alignment = Alignment(vertical="top")
    ws.freeze_panes = "A2"
    last_col = get_column_letter(len(headers))
    ws.auto_filter.ref = f"A1:{last_col}1"

    for idx, row in enumerate(rows, start=1):
        item = serialize_movement_event(row)
        values = [
            idx,
            item.get("employeeId") or "",
            item.get("employeeName") or "",
            item.get("officialEmail") or "",
            item.get("previousManager") or "—",
            item.get("newManager") or "—",
            item.get("previousProject") or "—",
            item.get("newProject") or "—",
            item.get("movementType") or "",
            item.get("effectiveDate") or "",
            item.get("updatedBy") or "",
            item.get("reason") or "",
        ]
        if is_superuser:
            raw = item.get("updatedToRawSheet")
            raw_label = "Pending" if raw is None else ("Yes" if raw is True else "No")
            values.append(raw_label)
        ws.append(values)

    widths = {"A": 8, "B": 14, "C": 28, "D": 32, "E": 24, "F": 24, "G": 28, "H": 28, "I": 22, "J": 14, "K": 22, "L": 40}
    if is_superuser:
        widths["M"] = 20
    for col, width in widths.items():
        ws.column_dimensions[col].width = width
    for row in ws.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = Alignment(vertical="top", wrap_text=True)

    from io import BytesIO
    buf = BytesIO()
    wb.save(buf)
    buf.seek(0)
    filename = f"employment-movement-{utcnow().date().isoformat()}.xlsx"
    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
