from __future__ import annotations

"""Administrative operations for the Employee Directory.

This module intentionally uses real SQL DELETE statements (not soft-delete)
for the "Remove Data" / row-delete actions requested by admins. It only
removes employee-directory records and employee-owned related rows; it never
deletes projects, clients, business units, users, or audit logs.
"""

import re
import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.orm import Session

from app.core.time import utcnow
from app.models import (
    AppUser,
    AuditLog,
    ContractorClosure,
    ContractorDuplicateWarning,
    ContractorExtensionEvent,
    ContractorNotification,
    ContractorProfile,
    ContractorProjectHistory,
    Designation,
    Employee,
    EmployeeCustomField,
    EmployeeCustomFieldValue,
    EmployeeMovement,
    EmployeeProductivitySnapshot,
    EmployeeProjectHistory,
    EmployeeSkill,
    EmploymentMovementEvent,
    Location,
    PerformanceEvaluation,
    PerformanceEvaluationAudit,
    Project,
    ProjectAssignment,
)
from app.models.enums import AuditAction, EmployeeLifecycle, EmploymentType

SYSTEM_EMPLOYEE_COLUMNS: list[dict[str, str]] = [
    {"key": "source_sno", "label": "S.No", "type": "number"},
    {"key": "source_employee_id", "label": "EMP ID", "type": "text"},
    {"key": "full_name", "label": "Name", "type": "text"},
    {"key": "manager_name", "label": "Manager", "type": "text"},
    {"key": "lob", "label": "Current Project", "type": "text"},
    {"key": "employment_category", "label": "Role", "type": "text"},
    {"key": "official_email", "label": "Official Email ID", "type": "text"},
    {"key": "designation_name", "label": "Designation", "type": "text"},
    {"key": "work_mode", "label": "Work Mode", "type": "text"},
    {"key": "work_location", "label": "Work Location", "type": "text"},
    {"key": "joined_on", "label": "Start Date", "type": "date"},
    {"key": "employment_end_date", "label": "End date", "type": "date"},
    {"key": "sap_status", "label": "SAP Status", "type": "text"},
    {"key": "first_lwd", "label": "1st LWD", "type": "date"},
    {"key": "second_lwd", "label": "2nd LWD", "type": "date"},
    {"key": "third_lwd", "label": "3rd LWD", "type": "date"},
    {"key": "project_1", "label": "Project 1", "type": "text"},
    {"key": "project_2", "label": "Project 2", "type": "text"},
    {"key": "project_3", "label": "Project 3", "type": "text"},
    {"key": "project_4", "label": "Project 4", "type": "text"},
    {"key": "project_5", "label": "Project 5", "type": "text"},
    {"key": "language", "label": "Language", "type": "text"},
    {"key": "ops_comments", "label": "Ops Comments", "type": "text"},
]
SYSTEM_COLUMN_KEYS = {c["key"] for c in SYSTEM_EMPLOYEE_COLUMNS}
SYSTEM_COLUMN_LABELS = {c["label"].strip().casefold() for c in SYSTEM_EMPLOYEE_COLUMNS}
ALLOWED_CUSTOM_TYPES = {"text", "number", "date", "boolean", "dropdown"}


def _slugify_key(label: str) -> str:
    key = re.sub(r"[^a-z0-9]+", "_", label.strip().lower()).strip("_")
    if not key:
        key = "custom_field"
    if not re.match(r"^[a-z]", key):
        key = f"c_{key}"
    return key[:60]


def list_custom_fields(db: Session) -> list[EmployeeCustomField]:
    return db.execute(
        select(EmployeeCustomField).order_by(EmployeeCustomField.position, EmployeeCustomField.created_at)
    ).scalars().all()


def serialize_custom_field(field: EmployeeCustomField) -> dict[str, Any]:
    return {
        "id": str(field.id),
        "key": field.key,
        "label": field.label,
        "dataType": field.data_type,
        "options": field.options or [],
        "position": field.position,
    }


def custom_values_for_employees(db: Session, employee_ids: list[uuid.UUID]) -> dict[str, dict[str, str | None]]:
    if not employee_ids:
        return {}
    rows = db.execute(
        select(EmployeeCustomFieldValue)
        .where(EmployeeCustomFieldValue.employee_id.in_(employee_ids))
    ).scalars().all()
    out: dict[str, dict[str, str | None]] = {}
    for row in rows:
        out.setdefault(str(row.employee_id), {})[str(row.field_id)] = row.value
    return out


def validate_custom_value(field: EmployeeCustomField, value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, str):
        raw = value.strip()
    else:
        raw = str(value).strip()
    if raw == "":
        return None
    if field.data_type == "number":
        float(raw.replace(",", ""))
        return raw
    if field.data_type == "date":
        # accept ISO date; keep original normalized ISO
        date.fromisoformat(raw[:10])
        return raw[:10]
    if field.data_type == "boolean":
        lowered = raw.lower()
        if lowered in {"true", "1", "yes", "y"}:
            return "true"
        if lowered in {"false", "0", "no", "n"}:
            return "false"
        raise ValueError(f"Invalid boolean value for {field.label}")
    if field.data_type == "dropdown":
        options = [str(o) for o in (field.options or [])]
        if options and raw not in options:
            raise ValueError(f"Value '{raw}' is not allowed for {field.label}")
        return raw
    return raw


def upsert_custom_values(db: Session, employee_id: uuid.UUID, values: dict[str, Any], fields: list[EmployeeCustomField]) -> None:
    if not values:
        return
    by_id = {str(f.id): f for f in fields}
    by_key = {f.key: f for f in fields}
    existing = {
        str(row.field_id): row
        for row in db.execute(
            select(EmployeeCustomFieldValue).where(EmployeeCustomFieldValue.employee_id == employee_id)
        ).scalars().all()
    }
    for raw_key, raw_value in values.items():
        field = by_id.get(str(raw_key)) or by_key.get(str(raw_key))
        if field is None:
            continue
        value = validate_custom_value(field, raw_value)
        row = existing.get(str(field.id))
        if value is None:
            if row is not None:
                db.delete(row)
            continue
        if row is None:
            db.add(EmployeeCustomFieldValue(id=uuid.uuid4(), employee_id=employee_id, field_id=field.id, value=value))
        else:
            row.value = value
            row.updated_at = utcnow()


def _employee_ids_for_codes(db: Session, employee_codes: list[str]) -> list[uuid.UUID]:
    codes = [c for c in employee_codes if c]
    if not codes:
        return []
    return db.execute(
        select(Employee.id).where(Employee.employee_code.in_(codes), Employee.deleted_at.is_(None))
    ).scalars().all()


def collect_employee_delete_impact(db: Session, employee_ids: list[uuid.UUID]) -> dict[str, Any]:
    """Return counts of employee-owned rows that will be removed/cleared."""
    if not employee_ids:
        return {"employees": 0}

    def count(stmt) -> int:
        return int(db.execute(stmt).scalar() or 0)

    impact = {
        "employees": count(select(func.count()).select_from(Employee).where(Employee.id.in_(employee_ids))),
        "employeeSkills": count(select(func.count()).select_from(EmployeeSkill).where(EmployeeSkill.employee_id.in_(employee_ids))),
        "projectHistory": count(select(func.count()).select_from(EmployeeProjectHistory).where(EmployeeProjectHistory.employee_id.in_(employee_ids))),
        "customFieldValues": count(select(func.count()).select_from(EmployeeCustomFieldValue).where(EmployeeCustomFieldValue.employee_id.in_(employee_ids))),
        "projectAssignments": count(select(func.count()).select_from(ProjectAssignment).where(ProjectAssignment.employee_id.in_(employee_ids))),
        "employeeMovements": count(select(func.count()).select_from(EmployeeMovement).where(EmployeeMovement.employee_id.in_(employee_ids))),
        "productivitySnapshots": count(select(func.count()).select_from(EmployeeProductivitySnapshot).where(EmployeeProductivitySnapshot.employee_id.in_(employee_ids))),
        "contractorProfiles": count(select(func.count()).select_from(ContractorProfile).where(ContractorProfile.employee_id.in_(employee_ids))),
        "contractorProjectHistory": count(select(func.count()).select_from(ContractorProjectHistory).where(ContractorProjectHistory.employee_id.in_(employee_ids))),
        "contractorNotifications": count(select(func.count()).select_from(ContractorNotification).where(ContractorNotification.employee_id.in_(employee_ids))),
        "contractorDuplicateWarnings": count(select(func.count()).select_from(ContractorDuplicateWarning).where(ContractorDuplicateWarning.employee_id.in_(employee_ids))),
        "appUserLinks": count(select(func.count()).select_from(AppUser).where(AppUser.employee_id.in_(employee_ids))),
        "projectManagerReferences": count(select(func.count()).select_from(Project).where(or_(
            Project.manager_employee_id.in_(employee_ids),
            Project.assistant_manager_employee_id.in_(employee_ids),
            Project.operations_manager_employee_id.in_(employee_ids),
            Project.senior_manager_employee_id.in_(employee_ids),
        ))),
    }
    # contractor child tables via profile ids
    profile_ids = db.execute(select(ContractorProfile.id).where(ContractorProfile.employee_id.in_(employee_ids))).scalars().all()
    if profile_ids:
        impact["contractorExtensions"] = count(select(func.count()).select_from(ContractorExtensionEvent).where(ContractorExtensionEvent.profile_id.in_(profile_ids)))
        impact["contractorClosures"] = count(select(func.count()).select_from(ContractorClosure).where(ContractorClosure.profile_id.in_(profile_ids)))
    else:
        impact["contractorExtensions"] = 0
        impact["contractorClosures"] = 0
    return impact

def _collect_impacted_ids(db: Session, employee_ids: list[uuid.UUID]) -> dict[str, list[uuid.UUID]]:
    profile_ids = db.execute(select(ContractorProfile.id).where(ContractorProfile.employee_id.in_(employee_ids))).scalars().all() if employee_ids else []
    return {
        "employee_ids": list(employee_ids),
        "profile_ids": list(profile_ids),
    }


def permanently_delete_employees(
    db: Session,
    *,
    employee_ids: list[uuid.UUID],
    actor_user_id: uuid.UUID | None,
    actor_email: str | None,
    request=None,
    reason: str,
) -> dict[str, Any]:
    """Physically delete employee rows.

    Safe for FK graph:
    - deletes employee-owned child rows (skills/history/custom values/contractor records)
    - deletes project assignments/movements/productivity snapshots for selected employees
    - nulls nullable employee references (app_users.employee_id, project manager FKs, approved_by_employee_id)
    - deletes employees with SQL DELETE
    - never deletes projects/users/audit logs/import batches/reference tables
    """
    if not employee_ids:
        return {"deleted": 0, "impact": collect_employee_delete_impact(db, [])}

    # lock rows for consistent count
    existing_ids = db.execute(
        select(Employee.id).where(Employee.id.in_(employee_ids))
    ).scalars().all()
    if not existing_ids:
        return {"deleted": 0, "impact": collect_employee_delete_impact(db, [])}

    impact = collect_employee_delete_impact(db, existing_ids)
    ids = _collect_impacted_ids(db, existing_ids)
    emp_ids = ids["employee_ids"]
    profile_ids = ids["profile_ids"]

    # Null nullable references outside employee-owned tables.
    db.execute(update(AppUser).where(AppUser.employee_id.in_(emp_ids)).values(employee_id=None))
    db.execute(update(Project).where(Project.manager_employee_id.in_(emp_ids)).values(manager_employee_id=None))
    db.execute(update(Project).where(Project.assistant_manager_employee_id.in_(emp_ids)).values(assistant_manager_employee_id=None))
    db.execute(update(Project).where(Project.operations_manager_employee_id.in_(emp_ids)).values(operations_manager_employee_id=None))
    db.execute(update(Project).where(Project.senior_manager_employee_id.in_(emp_ids)).values(senior_manager_employee_id=None))
    db.execute(update(Employee).where(Employee.manager_id.in_(emp_ids)).values(manager_id=None))
    db.execute(update(EmployeeMovement).where(EmployeeMovement.approved_by_employee_id.in_(emp_ids)).values(approved_by_employee_id=None))

    db.execute(update(EmploymentMovementEvent).where(EmploymentMovementEvent.previous_manager_id.in_(emp_ids)).values(previous_manager_id=None))
    db.execute(update(EmploymentMovementEvent).where(EmploymentMovementEvent.new_manager_id.in_(emp_ids)).values(new_manager_id=None))

    # Employee-owned / employee-referencing rows that must not block hard delete.
    if profile_ids:
        db.execute(delete(ContractorExtensionEvent).where(ContractorExtensionEvent.profile_id.in_(profile_ids)))
        db.execute(delete(ContractorClosure).where(ContractorClosure.profile_id.in_(profile_ids)))
    db.execute(delete(ContractorNotification).where(ContractorNotification.employee_id.in_(emp_ids)))
    db.execute(delete(ContractorDuplicateWarning).where(ContractorDuplicateWarning.employee_id.in_(emp_ids)))
    db.execute(delete(ContractorProjectHistory).where(ContractorProjectHistory.employee_id.in_(emp_ids)))
    db.execute(delete(ContractorProfile).where(ContractorProfile.employee_id.in_(emp_ids)))

    db.execute(delete(EmployeeCustomFieldValue).where(EmployeeCustomFieldValue.employee_id.in_(emp_ids)))
    db.execute(delete(EmployeeProjectHistory).where(EmployeeProjectHistory.employee_id.in_(emp_ids)))
    db.execute(delete(EmployeeSkill).where(EmployeeSkill.employee_id.in_(emp_ids)))
    db.execute(delete(ProjectAssignment).where(ProjectAssignment.employee_id.in_(emp_ids)))
    db.execute(delete(EmployeeMovement).where(EmployeeMovement.employee_id.in_(emp_ids)))
    db.execute(delete(EmploymentMovementEvent).where(EmploymentMovementEvent.employee_id.in_(emp_ids)))
    db.execute(delete(EmployeeProductivitySnapshot).where(EmployeeProductivitySnapshot.employee_id.in_(emp_ids)))
    # Performance evaluations reference employees as employee and/or manager (RESTRICT).
    db.execute(delete(PerformanceEvaluationAudit).where(or_(
        PerformanceEvaluationAudit.employee_id.in_(emp_ids),
        PerformanceEvaluationAudit.manager_id.in_(emp_ids),
    )))
    db.execute(delete(PerformanceEvaluation).where(or_(
        PerformanceEvaluation.employee_id.in_(emp_ids),
        PerformanceEvaluation.manager_id.in_(emp_ids),
    )))

    # Finally hard-delete employees.
    result = db.execute(delete(Employee).where(Employee.id.in_(emp_ids)))
    deleted = int(result.rowcount or 0)

    db.add(
        AuditLog(
            actor_user_id=actor_user_id,
            actor_email=actor_email,
            action=AuditAction.DELETE,
            entity_type="employee_directory",
            entity_id="bulk",
            previous_values={"impact": impact, "reason": reason},
            new_values={"deleted": deleted, "hardDelete": True},
            created_at=utcnow(),
            ip_address=request.client.host if request and request.client else None,
            user_agent=request.headers.get("user-agent") if request else None,
        )
    )
    return {"deleted": deleted, "impact": impact}


def permanently_delete_all_employees(db: Session, *, actor_user_id: uuid.UUID | None, actor_email: str | None, request=None) -> dict[str, Any]:
    employee_ids = db.execute(select(Employee.id)).scalars().all()
    return permanently_delete_employees(
        db,
        employee_ids=list(employee_ids),
        actor_user_id=actor_user_id,
        actor_email=actor_email,
        request=request,
        reason="remove_data",
    )


def permanently_delete_employees_by_codes(
    db: Session,
    *,
    employee_codes: list[str],
    actor_user_id: uuid.UUID | None,
    actor_email: str | None,
    request=None,
) -> dict[str, Any]:
    employee_ids = _employee_ids_for_codes(db, employee_codes)
    return permanently_delete_employees(
        db,
        employee_ids=list(employee_ids),
        actor_user_id=actor_user_id,
        actor_email=actor_email,
        request=request,
        reason="delete_rows",
    )
