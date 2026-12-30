from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session, aliased, joinedload

from app.models import AppUser, Employee
from app.models.employment_movement import EmploymentMovementEvent
from app.core.time import utcnow


def _clean_name(value: str | None) -> str | None:
    if value is None:
        return None
    v = " ".join(str(value).strip().split())
    return v or None


def _norm(value: str | None) -> str:
    return " ".join(str(value or "").strip().casefold().split())


def movement_type_for(previous_manager: str | None, new_manager: str | None, previous_project: str | None, new_project: str | None) -> str | None:
    manager_changed = _norm(previous_manager) != _norm(new_manager)
    project_changed = _norm(previous_project) != _norm(new_project)
    if manager_changed and project_changed:
        return "Manager & Project Change"
    if manager_changed:
        return "Manager Change"
    if project_changed:
        return "Project Change"
    return None


def _manager_display_name(emp: Employee | None) -> str | None:
    if not emp:
        return None
    return _clean_name(emp.manager_name) or ( _clean_name(emp.manager.full_name) if getattr(emp, "manager", None) else None )


def resolve_manager(db: Session, *, manager_id: str | uuid.UUID | None = None, manager_name: str | None = None) -> Employee | None:
    name = _clean_name(manager_name)
    if manager_id:
        try:
            mid = manager_id if isinstance(manager_id, uuid.UUID) else uuid.UUID(str(manager_id))
        except Exception:
            mid = None
        if mid is not None:
            row = db.execute(select(Employee).where(Employee.id == mid, Employee.deleted_at.is_(None))).scalar_one_or_none()
            if row:
                return row
        # maybe employee code
        row = db.execute(select(Employee).where(Employee.employee_code == str(manager_id), Employee.deleted_at.is_(None))).scalar_one_or_none()
        if row:
            return row
    if not name:
        return None
    # Exact case-insensitive name match among non-deleted employees.
    rows = db.execute(select(Employee).where(Employee.deleted_at.is_(None), func.lower(Employee.full_name) == name.lower())).scalars().all()
    if len(rows) == 1:
        return rows[0]
    # Fall back: match manager_name-like unique full name not required; if ambiguous, no link.
    return None


def build_movement_payload(
    *,
    employee: Employee,
    previous_manager_name: str | None,
    previous_manager_id: uuid.UUID | None,
    new_manager_name: str | None,
    new_manager_id: uuid.UUID | None,
    previous_project_name: str | None,
    new_project_name: str | None,
) -> dict[str, Any] | None:
    prev_mgr = _clean_name(previous_manager_name)
    new_mgr = _clean_name(new_manager_name)
    prev_proj = _clean_name(previous_project_name)
    new_proj = _clean_name(new_project_name)
    mtype = movement_type_for(prev_mgr, new_mgr, prev_proj, new_proj)
    if not mtype:
        return None
    return {
        "employee_id": employee.id,
        "employee_code_snapshot": employee.employee_code,
        "employee_name_snapshot": employee.full_name,
        "official_email_snapshot": employee.official_email or employee.email,
        "previous_manager_id": previous_manager_id,
        "previous_manager_name": prev_mgr,
        "new_manager_id": new_manager_id,
        "new_manager_name": new_mgr,
        "previous_project_name": prev_proj,
        "new_project_name": new_proj,
        "movement_type": mtype,
    }


def _dedupe_exists(db: Session, *, employee_id: uuid.UUID, dedupe_key: str) -> bool:
    q = select(EmploymentMovementEvent.id).where(
        EmploymentMovementEvent.employee_id == employee_id,
        EmploymentMovementEvent.dedupe_key == dedupe_key,
    ).limit(1)
    return db.execute(q).scalar_one_or_none() is not None


def record_employee_movement(
    db: Session,
    *,
    employee: Employee,
    previous_manager_name: str | None,
    previous_manager_id: uuid.UUID | None,
    new_manager_name: str | None,
    new_manager_id: uuid.UUID | None,
    previous_project_name: str | None,
    new_project_name: str | None,
    effective_date: date,
    reason: str | None = None,
    actor: AppUser | None = None,
    source: str = "manual",
    dedupe_key: str | None = None,
    create_if_changed: bool = True,
) -> EmploymentMovementEvent | None:
    payload = build_movement_payload(
        employee=employee,
        previous_manager_name=previous_manager_name,
        previous_manager_id=previous_manager_id,
        new_manager_name=new_manager_name,
        new_manager_id=new_manager_id,
        previous_project_name=previous_project_name,
        new_project_name=new_project_name,
    )
    if not payload:
        return None
    if not create_if_changed:
        return None
    clean_reason = _clean_name(reason)
    dedupe = _clean_name(dedupe_key)
    if dedupe and _dedupe_exists(db, employee_id=employee.id, dedupe_key=dedupe):
        return None

    # Extra safety: avoid exact duplicate row when caller didn't provide dedupe key.
    if not dedupe:
        existing = db.execute(
            select(EmploymentMovementEvent.id).where(
                EmploymentMovementEvent.employee_id == employee.id,
                EmploymentMovementEvent.effective_date == effective_date,
                EmploymentMovementEvent.movement_type == payload["movement_type"],
                func.coalesce(EmploymentMovementEvent.previous_manager_name, "") == (payload["previous_manager_name"] or ""),
                func.coalesce(EmploymentMovementEvent.new_manager_name, "") == (payload["new_manager_name"] or ""),
                func.coalesce(EmploymentMovementEvent.previous_project_name, "") == (payload["previous_project_name"] or ""),
                func.coalesce(EmploymentMovementEvent.new_project_name, "") == (payload["new_project_name"] or ""),
                func.coalesce(EmploymentMovementEvent.reason, "") == (clean_reason or ""),
                EmploymentMovementEvent.source == source,
            ).limit(1)
        ).scalar_one_or_none()
        if existing is not None:
            return None

    row = EmploymentMovementEvent(
        **payload,
        effective_date=effective_date,
        reason=clean_reason,
        updated_by_user_id=actor.id if actor else None,
        updated_by_name_snapshot=(actor.full_name if actor else None),
        updated_by_email_snapshot=(actor.email if actor else None),
        source=source,
        dedupe_key=dedupe,
        created_at=utcnow(),
    )
    db.add(row)
    db.flush()
    return row


def serialize_movement_event(row: EmploymentMovementEvent, *, include_employee: bool = True) -> dict[str, Any]:
    prev_mgr = row.previous_manager_name or (row.previous_manager.full_name if row.previous_manager else None)
    new_mgr = row.new_manager_name or (row.new_manager.full_name if row.new_manager else None)
    prev_proj = row.previous_project_name
    new_proj = row.new_project_name
    updated_by = row.updated_by_name_snapshot or (row.updated_by_user.full_name if getattr(row, "updated_by_user", None) else None) or row.updated_by_email_snapshot
    data = {
        "id": str(row.id),
        "employeeId": row.employee_code_snapshot,
        "employeePk": str(row.employee_id),
        "employeeName": row.employee_name_snapshot,
        "officialEmail": row.official_email_snapshot,
        "previousManager": prev_mgr,
        "newManager": new_mgr,
        "previousProject": prev_proj,
        "newProject": new_proj,
        "movementType": row.movement_type,
        "effectiveDate": row.effective_date.isoformat() if row.effective_date else None,
        "updatedBy": updated_by,
        "updatedByEmail": row.updated_by_email_snapshot,
        "reason": row.reason,
        "source": row.source,
        "updatedToRawSheet": row.updated_to_raw_sheet,
        "createdAt": row.created_at.isoformat() if row.created_at else None,
    }
    if not include_employee:
        data.pop("employeeName", None)
        data.pop("employeeId", None)
        data.pop("officialEmail", None)
    return data


def list_movement_events(
    db: Session,
    *,
    q: str | None = None,
    previous_manager: str | None = None,
    new_manager: str | None = None,
    previous_project: str | None = None,
    new_project: str | None = None,
    movement_type: str | None = None,
    effective_from: date | None = None,
    effective_to: date | None = None,
    raw_sheet_status: str | None = None,
    limit: int = 50,
    offset: int = 0,
    manager_employee_id: uuid.UUID | None = None,
) -> tuple[list[EmploymentMovementEvent], int]:
    PrevMgr = aliased(Employee)
    NewMgr = aliased(Employee)
    stmt = (
        select(EmploymentMovementEvent)
        .join(Employee, EmploymentMovementEvent.employee_id == Employee.id)
        .outerjoin(PrevMgr, EmploymentMovementEvent.previous_manager_id == PrevMgr.id)
        .outerjoin(NewMgr, EmploymentMovementEvent.new_manager_id == NewMgr.id)
        .options(
            joinedload(EmploymentMovementEvent.employee),
            joinedload(EmploymentMovementEvent.previous_manager),
            joinedload(EmploymentMovementEvent.new_manager),
            joinedload(EmploymentMovementEvent.updated_by_user),
        )
        .where(Employee.deleted_at.is_(None))
    )
    if manager_employee_id is not None:
        # Manager visibility: only employees in their team (direct manager) or records they updated.
        stmt = stmt.where(or_(Employee.manager_id == manager_employee_id, EmploymentMovementEvent.updated_by_user_id == manager_employee_id))
    if q:
        qq = f"%{q.strip().lower()}%"
        stmt = stmt.where(or_(
            func.lower(EmploymentMovementEvent.employee_name_snapshot).like(qq),
            func.lower(EmploymentMovementEvent.employee_code_snapshot).like(qq),
            func.lower(func.coalesce(EmploymentMovementEvent.official_email_snapshot, "")).like(qq),
        ))
    if previous_manager:
        pm = f"%{previous_manager.strip().lower()}%"
        stmt = stmt.where(func.lower(func.coalesce(EmploymentMovementEvent.previous_manager_name, "")).like(pm))
    if new_manager:
        nm = f"%{new_manager.strip().lower()}%"
        stmt = stmt.where(func.lower(func.coalesce(EmploymentMovementEvent.new_manager_name, "")).like(nm))
    if previous_project:
        pp = f"%{previous_project.strip().lower()}%"
        stmt = stmt.where(func.lower(func.coalesce(EmploymentMovementEvent.previous_project_name, "")).like(pp))
    if new_project:
        np = f"%{new_project.strip().lower()}%"
        stmt = stmt.where(func.lower(func.coalesce(EmploymentMovementEvent.new_project_name, "")).like(np))
    if movement_type and movement_type != "all":
        stmt = stmt.where(EmploymentMovementEvent.movement_type == movement_type)
    if effective_from:
        stmt = stmt.where(EmploymentMovementEvent.effective_date >= effective_from)
    if effective_to:
        stmt = stmt.where(EmploymentMovementEvent.effective_date <= effective_to)
    if raw_sheet_status == "pending":
        stmt = stmt.where(EmploymentMovementEvent.updated_to_raw_sheet.is_(None))
    elif raw_sheet_status == "yes":
        stmt = stmt.where(EmploymentMovementEvent.updated_to_raw_sheet.is_(True))
    elif raw_sheet_status == "no":
        stmt = stmt.where(EmploymentMovementEvent.updated_to_raw_sheet.is_(False))

    count_stmt = select(func.count()).select_from(stmt.order_by(None).subquery())
    total = int(db.execute(count_stmt).scalar() or 0)
    rows = db.execute(
        stmt.order_by(EmploymentMovementEvent.effective_date.desc(), EmploymentMovementEvent.created_at.desc(), EmploymentMovementEvent.id.desc())
        .limit(limit)
        .offset(offset)
    ).unique().scalars().all()
    return rows, total


def movement_summary(db: Session, *, manager_employee_id: uuid.UUID | None = None) -> dict[str, int]:
    stmt = select(
        func.count(EmploymentMovementEvent.id),
        func.count(func.distinct(EmploymentMovementEvent.employee_id)),
        func.sum(case((EmploymentMovementEvent.movement_type == "Manager Change", 1), else_=0)),
        func.sum(case((EmploymentMovementEvent.movement_type == "Project Change", 1), else_=0)),
        func.sum(case((EmploymentMovementEvent.movement_type == "Manager & Project Change", 1), else_=0)),
    ).join(Employee, EmploymentMovementEvent.employee_id == Employee.id).where(Employee.deleted_at.is_(None))
    if manager_employee_id is not None:
        stmt = stmt.where(or_(Employee.manager_id == manager_employee_id, EmploymentMovementEvent.updated_by_user_id == manager_employee_id))
    row = db.execute(stmt).one()
    total = int(row[0] or 0)
    employees_moved = int(row[1] or 0)
    manager_changes = int(row[2] or 0)
    project_changes = int(row[3] or 0)
    both = int(row[4] or 0)
    # Manager Changes/Project Changes cards should include combined changes too.
    return {
        "totalMovements": total,
        "managerChanges": manager_changes + both,
        "projectChanges": project_changes + both,
        "employeesMoved": employees_moved,
        "managerOnlyChanges": manager_changes,
        "projectOnlyChanges": project_changes,
        "managerAndProjectChanges": both,
    }
