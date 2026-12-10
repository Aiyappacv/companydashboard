from __future__ import annotations

from datetime import date
from decimal import Decimal
import io
import re
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import CurrentUser, require_permissions
from app.models.enums import AppRole
from app.core.time import utcnow
from app.db.session import get_db
from app.models import (
    AuditLog,
    Designation,
    Employee,
    EmployeeCustomField,
    EmployeeCustomFieldValue,
    EmployeeProjectHistory,
    EmployeeSkill,
    Location,
    Skill,
)
from app.models.enums import AuditAction, EmployeeLifecycle, EmploymentType, ManagerRole
from app.services.employee_directory_admin import (
    ALLOWED_CUSTOM_TYPES,
    SYSTEM_COLUMN_KEYS,
    SYSTEM_COLUMN_LABELS,
    collect_employee_delete_impact,
    custom_values_for_employees,
    list_custom_fields,
    permanently_delete_all_employees,
    permanently_delete_employees_by_codes,
    serialize_custom_field,
    upsert_custom_values,
    validate_custom_value,
    _slugify_key,
)

router = APIRouter(prefix="/employees", tags=["employees"])


def _serialize_directory_employee(e: Employee, custom_values: dict[str, str | None] | None = None) -> dict:
    def _et():
        if not e.employment_type:
            return "Other"
        return {"FTE": "FTE", "CONTRACT": "Contract", "OTHER": "Other"}.get(
            e.employment_type.value, e.employment_type.value
        )

    return {
        "id": e.employee_code,
        "employeeCode": e.employee_code,
        "sourceEmployeeId": e.source_employee_id,
        "sourceSno": e.source_sno,
        "name": e.full_name,
        "email": e.email,
        "officialEmail": e.official_email or e.email,
        "designation": e.designation.name if e.designation else "",
        "employmentType": _et(),
        "employmentCategory": e.employment_category or "",
        "employmentLifecycle": e.employment_status.value if e.employment_status else "ACTIVE",
        "location": e.location.name if e.location else (e.location_name or ""),
        "workLocation": e.location_name or (e.location.name if e.location else ""),
        "normalizedLocation": e.normalized_location,
        "workMode": e.work_mode,
        "managerId": e.manager.employee_code if e.manager else None,
        "managerName": e.manager_name,
        "currentProject": e.lob,
        "joinedOn": e.joined_on.isoformat() if e.joined_on else None,
        "employmentEndDate": e.employment_end_date.isoformat() if e.employment_end_date else None,
        "sapStatus": e.sap_status,
        "sourceStatus": e.source_status,
        "noticeStatus": e.notice_status,
        "firstLwd": e.first_lwd.isoformat() if e.first_lwd else None,
        "secondLwd": e.second_lwd.isoformat() if e.second_lwd else None,
        "thirdLwd": e.third_lwd.isoformat() if e.third_lwd else None,
        "firstLwdRaw": e.first_lwd_raw,
        "secondLwdRaw": e.second_lwd_raw,
        "thirdLwdRaw": e.third_lwd_raw,
        "language": e.language,
        "techLanguage": e.tech_language,
        "opsComments": e.ops_comments,
        "comments": e.comments,
        "needsReview": bool(e.needs_review),
        "reviewReason": e.review_reason,
        "projectHistory": [
            {
                "slot": row.slot,
                "projectId": row.project.legacy_id if row.project else None,
                "projectName": row.project_name_snapshot,
            }
            for row in sorted(e.project_history, key=lambda item: item.slot)
        ],
        "skills": [s.skill.name for s in e.skills if s.skill],
        "customValues": custom_values or {},
    }


class EmployeeIn(BaseModel):
    name: str
    email: str
    designation: str = ""
    employmentType: str = "Other"
    employmentCategory: str | None = None
    location: str = ""
    managerId: str | None = None
    managerName: str | None = None
    joinedOn: str | None = None
    weeklyCapacityHours: float = 40
    expectedAHT: float = 0
    actualAHT: float = 0
    status: str | None = None
    skills: list[str] = []
    # directory fields
    sourceEmployeeId: str | None = None
    officialEmail: str | None = None
    workMode: str | None = None
    workLocation: str | None = None
    currentProject: str | None = None
    employmentEndDate: str | None = None
    sapStatus: str | None = None
    firstLwd: str | None = None
    secondLwd: str | None = None
    thirdLwd: str | None = None
    language: str | None = None
    techLanguage: str | None = None
    opsComments: str | None = None
    customValues: dict[str, str | None] = Field(default_factory=dict)


class BulkDeleteIn(BaseModel):
    employeeCodes: list[str] = Field(default_factory=list)
    confirm: bool = False


class RemoveAllIn(BaseModel):
    confirmText: str = ""
    confirm: bool = False


class CustomFieldIn(BaseModel):
    label: str
    dataType: str = "text"
    options: list[str] = Field(default_factory=list)


class CustomValuesIn(BaseModel):
    values: dict[str, str | None] = Field(default_factory=dict)


@router.get("/custom-fields")
def list_employee_custom_fields(db: Session = Depends(get_db), _user=Depends(require_permissions("employees.read"))):
    return {"data": [serialize_custom_field(f) for f in list_custom_fields(db)]}


@router.post("/custom-fields")
def create_employee_custom_field(
    payload: CustomFieldIn,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("employees.write")),
):
    label = " ".join(payload.label.strip().split())
    if not label:
        raise HTTPException(status_code=400, detail="Column name is required")
    if len(label) > 120:
        raise HTTPException(status_code=400, detail="Column name is too long")
    data_type = payload.dataType if payload.dataType in ALLOWED_CUSTOM_TYPES else "text"
    if label.casefold() in SYSTEM_COLUMN_LABELS:
        raise HTTPException(status_code=409, detail="A system column with this name already exists")
    existing = list_custom_fields(db)
    if any(f.label.strip().casefold() == label.casefold() for f in existing):
        raise HTTPException(status_code=409, detail="A custom column with this name already exists")

    base_key = _slugify_key(label)
    key = base_key
    suffix = 2
    existing_keys = {f.key for f in existing} | SYSTEM_COLUMN_KEYS
    while key in existing_keys:
        key = f"{base_key}_{suffix}"[:80]
        suffix += 1

    options = [str(o).strip() for o in payload.options if str(o).strip()] if data_type == "dropdown" else None
    position = (max((f.position for f in existing), default=0) + 1) if existing else 0
    field = EmployeeCustomField(
        id=uuid.uuid4(),
        key=key,
        label=label,
        data_type=data_type,
        options=options,
        position=position,
    )
    db.add(field)
    db.add(AuditLog(
        actor_user_id=current.id, actor_email=current.email,
        action=AuditAction.CREATE, entity_type="employee_custom_field", entity_id=str(field.id),
        new_values={"label": label, "dataType": data_type, "options": options},
        created_at=utcnow(),
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    ))
    db.commit()
    db.refresh(field)
    return {"data": serialize_custom_field(field)}


@router.delete("/custom-fields/{field_id}")
def delete_employee_custom_field(
    field_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("employees.write")),
):
    field = db.get(EmployeeCustomField, field_id)
    if field is None:
        raise HTTPException(status_code=404, detail="Custom column not found")
    value_count = int(db.execute(select(func.count()).select_from(EmployeeCustomFieldValue).where(EmployeeCustomFieldValue.field_id == field.id)).scalar() or 0)
    label = field.label
    # physical delete; cascade removes values
    db.execute(delete(EmployeeCustomFieldValue).where(EmployeeCustomFieldValue.field_id == field.id))
    db.delete(field)
    db.add(AuditLog(
        actor_user_id=current.id, actor_email=current.email,
        action=AuditAction.DELETE, entity_type="employee_custom_field", entity_id=str(field_id),
        previous_values={"label": label, "valueCount": value_count},
        new_values={"deleted": True, "hardDelete": True},
        created_at=utcnow(),
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    ))
    db.commit()
    return {"ok": True, "deletedValues": value_count, "label": label}


@router.get("")
def list_employees(db: Session = Depends(get_db), _user=Depends(require_permissions("employees.read"))):
    rows = db.execute(
        select(Employee)
        .options(
            joinedload(Employee.designation),
            joinedload(Employee.location),
            joinedload(Employee.manager),
            joinedload(Employee.skills).joinedload(EmployeeSkill.skill),
            joinedload(Employee.project_history).joinedload(EmployeeProjectHistory.project),
        )
        .where(Employee.deleted_at.is_(None))
        .order_by(Employee.employee_code)
    ).unique().scalars().all()
    custom_map = custom_values_for_employees(db, [e.id for e in rows])
    return {"data": [_serialize_directory_employee(e, custom_map.get(str(e.id), {})) for e in rows]}


def _parse_optional_date(value: str | None) -> date | None:
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    return date.fromisoformat(text[:10])


def _next_employee_code(db: Session) -> str:
    # Preserve existing FKL-### style for manually added rows.
    codes = db.execute(select(Employee.employee_code)).scalars().all()
    max_n = 0
    for code in codes:
        m = re.match(r"^FKL-(\d+)$", str(code or "").strip(), re.IGNORECASE)
        if m:
            max_n = max(max_n, int(m.group(1)))
    n = max(max_n + 1, 1)
    candidate = f"FKL-{n:03d}"
    while db.execute(select(Employee.id).where(Employee.employee_code == candidate)).scalar_one_or_none():
        n += 1
        candidate = f"FKL-{n:03d}"
    return candidate


def _resolve_designation(db: Session, name: str | None) -> Designation | None:
    label = (name or "").strip()
    if not label:
        return None
    existing = db.execute(select(Designation).where(func.lower(Designation.name) == label.lower())).scalar_one_or_none()
    if existing:
        return existing
    # fallback: create (keeps import/manual add usable)
    max_id = db.execute(select(Designation.id).order_by(Designation.id.desc())).scalars().first() or 0
    row = Designation(id=int(max_id) + 1, name=label[:64], level=int(max_id) + 1, is_leadership=False, sort_order=int(max_id) + 1)
    db.add(row)
    db.flush()
    return row


def _resolve_location(db: Session, name: str | None) -> Location | None:
    label = (name or "").strip()
    if not label:
        return None
    existing = db.execute(select(Location).where(func.lower(Location.name) == label.lower())).scalar_one_or_none()
    if existing:
        return existing
    max_id = db.execute(select(Location.id).order_by(Location.id.desc())).scalars().first() or 0
    row = Location(id=int(max_id) + 1, name=label[:64])
    db.add(row)
    db.flush()
    return row


def _apply_employee_payload(emp: Employee, payload: EmployeeIn, db: Session) -> None:
    des = _resolve_designation(db, payload.designation)
    loc_name = payload.workLocation or payload.location
    loc = _resolve_location(db, loc_name)
    mgr = db.execute(select(Employee).where(Employee.employee_code == payload.managerId, Employee.deleted_at.is_(None))).scalar_one_or_none() if payload.managerId else None
    if des is not None:
        emp.designation_id = des.id
    if loc is not None:
        emp.location_id = loc.id
        emp.location_name = loc_name
        emp.normalized_location = loc_name
    emp.full_name = payload.name.strip()
    emp.email = payload.email.strip().lower()
    emp.official_email = (payload.officialEmail or payload.email).strip().lower()
    emp.employment_type = EmploymentType[payload.employmentType.upper()] if payload.employmentType.upper() in EmploymentType.__members__ else (emp.employment_type or EmploymentType.OTHER)
    emp.employment_category = payload.employmentCategory or emp.employment_category
    emp.manager_id = mgr.id if mgr else emp.manager_id
    emp.manager_name = payload.managerName if payload.managerName is not None else emp.manager_name
    if payload.joinedOn:
        emp.joined_on = _parse_optional_date(payload.joinedOn)
    emp.weekly_capacity_hours = Decimal(str(payload.weeklyCapacityHours))
    emp.expected_aht_seconds = Decimal(str(payload.expectedAHT))
    emp.actual_aht_seconds = Decimal(str(payload.actualAHT))
    if payload.sourceEmployeeId is not None:
        emp.source_employee_id = payload.sourceEmployeeId.strip() or None
    if payload.workMode is not None:
        emp.work_mode = payload.workMode.strip() or None
    if payload.currentProject is not None:
        emp.lob = payload.currentProject.strip() or None
    if payload.employmentEndDate is not None:
        emp.employment_end_date = _parse_optional_date(payload.employmentEndDate)
    if payload.sapStatus is not None:
        emp.sap_status = payload.sapStatus.strip() or None
    if payload.firstLwd is not None:
        emp.first_lwd = _parse_optional_date(payload.firstLwd)
        emp.first_lwd_raw = payload.firstLwd.strip() or None
    if payload.secondLwd is not None:
        emp.second_lwd = _parse_optional_date(payload.secondLwd)
        emp.second_lwd_raw = payload.secondLwd.strip() or None
    if payload.thirdLwd is not None:
        emp.third_lwd = _parse_optional_date(payload.thirdLwd)
        emp.third_lwd_raw = payload.thirdLwd.strip() or None
    if payload.language is not None:
        emp.language = payload.language.strip() or None
    if payload.techLanguage is not None:
        emp.tech_language = payload.techLanguage.strip() or None
    if payload.opsComments is not None:
        emp.ops_comments = payload.opsComments


@router.get("/export")
def export_employees(
    ids: str | None = Query(default=None, description="Comma-separated employee codes to export; omit for all"),
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("employees.read")),
):
    """Export the current employee directory as .xlsx (DB-backed)."""
    from openpyxl import Workbook

    fields = list_custom_fields(db)
    q = (
        select(Employee)
        .options(
            joinedload(Employee.designation),
            joinedload(Employee.location),
            joinedload(Employee.manager),
            joinedload(Employee.project_history).joinedload(EmployeeProjectHistory.project),
        )
        .where(Employee.deleted_at.is_(None))
        .order_by(Employee.employee_code)
    )
    if ids:
        codes = [c.strip() for c in ids.split(",") if c.strip()]
        if codes:
            q = q.where(Employee.employee_code.in_(codes))
    rows = db.execute(q).unique().scalars().all()
    custom_map = custom_values_for_employees(db, [e.id for e in rows])

    headers = [c["label"] for c in SYSTEM_EMPLOYEE_COLUMNS] + [f.label for f in fields]
    wb = Workbook()
    ws = wb.active
    ws.title = "Employee Directory"
    ws.append(headers)

    def slot(e: Employee, n: int) -> str:
        for h in e.project_history or []:
            if h.slot == n:
                return h.project_name_snapshot or ""
        return ""

    for e in rows:
        base = {
            "S.No": e.source_sno,
            "EMP ID": e.source_employee_id or e.employee_code,
            "Name": e.full_name,
            "Manager": e.manager_name or (e.manager.full_name if e.manager else ""),
            "Current Project": e.lob or "",
            "Role": e.employment_category or "",
            "Official Email ID": e.official_email or e.email,
            "Designation": e.designation.name if e.designation else "",
            "Work Mode": e.work_mode or "",
            "Work Location": e.location_name or (e.location.name if e.location else ""),
            "Start Date": e.joined_on.isoformat() if e.joined_on else "",
            "End date": e.employment_end_date.isoformat() if e.employment_end_date else "",
            "SAP Status": e.sap_status or "",
            "1st LWD": e.first_lwd.isoformat() if e.first_lwd else (e.first_lwd_raw or ""),
            "2nd LWD": e.second_lwd.isoformat() if e.second_lwd else (e.second_lwd_raw or ""),
            "3rd LWD": e.third_lwd.isoformat() if e.third_lwd else (e.third_lwd_raw or ""),
            "Project 1": slot(e, 1),
            "Project 2": slot(e, 2),
            "Project 3": slot(e, 3),
            "Project 4": slot(e, 4),
            "Project 5": slot(e, 5),
            "Language": e.language or "",
            "Tech Language": e.tech_language or "",
            "Ops Comments": e.ops_comments or "",
        }
        row = [base.get(h, "") for h in [c["label"] for c in SYSTEM_EMPLOYEE_COLUMNS]]
        cv = custom_map.get(str(e.id), {})
        for f in fields:
            row.append(cv.get(str(f.id)) or "")
        ws.append(row)

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    filename = f"employee-directory-{utcnow().strftime('%Y%m%d-%H%M%S')}.xlsx"
    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/{employee_code}")
def get_employee(employee_code: str, db: Session = Depends(get_db), _user=Depends(require_permissions("employees.read"))):
    employee = db.execute(
        select(Employee)
        .options(
            joinedload(Employee.designation),
            joinedload(Employee.location),
            joinedload(Employee.manager),
            joinedload(Employee.skills).joinedload(EmployeeSkill.skill),
            joinedload(Employee.project_history).joinedload(EmployeeProjectHistory.project),
        )
        .where(Employee.employee_code == employee_code, Employee.deleted_at.is_(None))
    ).unique().scalar_one_or_none()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    custom_map = custom_values_for_employees(db, [employee.id])
    return {"data": _serialize_directory_employee(employee, custom_map.get(str(employee.id), {}))}


@router.post("")
def create_employee(payload: EmployeeIn, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("employees.write"))):
    email = payload.email.strip().lower()
    if not email or "@" not in email:
        raise HTTPException(status_code=422, detail="Valid email is required")
    existing_email = db.execute(select(Employee.id).where(func.lower(Employee.email) == email, Employee.deleted_at.is_(None))).scalar_one_or_none()
    if existing_email:
        raise HTTPException(status_code=409, detail="An employee with this email already exists")
    source_emp_id = (payload.sourceEmployeeId or "").strip() or None
    if source_emp_id:
        existing_emp = db.execute(select(Employee.id).where(Employee.source_employee_id == source_emp_id, Employee.deleted_at.is_(None))).scalar_one_or_none()
        if existing_emp:
            raise HTTPException(status_code=409, detail="An employee with this EMP ID already exists")

    code = _next_employee_code(db)
    emp = Employee(
        id=uuid.uuid4(),
        employee_code=code,
        full_name=payload.name.strip(),
        email=email,
        official_email=(payload.officialEmail or payload.email).strip().lower(),
        employment_status=EmployeeLifecycle.ACTIVE,
        joined_on=_parse_optional_date(payload.joinedOn) or utcnow().date(),
        weekly_capacity_hours=Decimal(str(payload.weeklyCapacityHours)),
        expected_aht_seconds=Decimal(str(payload.expectedAHT)),
        actual_aht_seconds=Decimal(str(payload.actualAHT)),
        production_progress=Decimal("0"),
        created_by_user_id=current.id,
        updated_by_user_id=current.id,
    )
    _apply_employee_payload(emp, payload, db)
    # ensure required-ish defaults
    if emp.source_employee_id is None:
        emp.source_employee_id = source_emp_id
    db.add(emp)
    db.flush()
    for sname in payload.skills:
        sk = db.execute(select(Skill).where(Skill.name == sname)).scalar_one_or_none()
        if sk:
            db.add(EmployeeSkill(employee_id=emp.id, skill_id=sk.id))
    if payload.customValues:
        upsert_custom_values(db, emp.id, payload.customValues, list_custom_fields(db))
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.CREATE, entity_type="employee", entity_id=code, new_values={"name": payload.name, "email": email, "sourceEmployeeId": source_emp_id}, created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    db.commit()
    return {"data": {"id": code}}


@router.patch("/{employee_code}")
def update_employee(employee_code: str, payload: EmployeeIn, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("employees.write"))):
    emp = db.execute(select(Employee).where(Employee.employee_code == employee_code, Employee.deleted_at.is_(None))).scalar_one_or_none()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    prev = {"name": emp.full_name, "email": emp.email}
    email = payload.email.strip().lower()
    if not email or "@" not in email:
        raise HTTPException(status_code=422, detail="Valid email is required")
    existing_email = db.execute(select(Employee.id).where(func.lower(Employee.email) == email, Employee.id != emp.id, Employee.deleted_at.is_(None))).scalar_one_or_none()
    if existing_email:
        raise HTTPException(status_code=409, detail="Another employee with this email already exists")
    source_emp_id = (payload.sourceEmployeeId or "").strip() or None
    if source_emp_id:
        existing_emp = db.execute(select(Employee.id).where(Employee.source_employee_id == source_emp_id, Employee.id != emp.id, Employee.deleted_at.is_(None))).scalar_one_or_none()
        if existing_emp:
            raise HTTPException(status_code=409, detail="Another employee with this EMP ID already exists")

    _apply_employee_payload(emp, payload, db)
    emp.updated_by_user_id = current.id
    db.execute(EmployeeSkill.__table__.delete().where(EmployeeSkill.employee_id == emp.id))
    for sname in payload.skills:
        sk = db.execute(select(Skill).where(Skill.name == sname)).scalar_one_or_none()
        if sk:
            db.add(EmployeeSkill(employee_id=emp.id, skill_id=sk.id))
    if payload.customValues:
        upsert_custom_values(db, emp.id, payload.customValues, list_custom_fields(db))
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.UPDATE, entity_type="employee", entity_id=employee_code, previous_values=prev, new_values={"name": payload.name, "email": email}, created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    db.commit()
    return {"data": {"id": employee_code}}


@router.patch("/{employee_code}/custom-values")
def update_employee_custom_values(employee_code: str, payload: CustomValuesIn, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("employees.write"))):
    emp = db.execute(select(Employee).where(Employee.employee_code == employee_code, Employee.deleted_at.is_(None))).scalar_one_or_none()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    try:
        upsert_custom_values(db, emp.id, payload.values, list_custom_fields(db))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.UPDATE, entity_type="employee_custom_values", entity_id=employee_code, new_values={"keys": list(payload.values.keys())}, created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    db.commit()
    return {"ok": True}


@router.delete("/{employee_code}")
def delete_employee(employee_code: str, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("employees.delete"))):
    result = permanently_delete_employees_by_codes(
        db,
        employee_codes=[employee_code],
        actor_user_id=current.id,
        actor_email=current.email,
        request=request,
    )
    if result["deleted"] == 0:
        raise HTTPException(status_code=404, detail="Employee not found")
    db.commit()
    return {"ok": True, "deleted": result["deleted"], "impact": result["impact"]}


@router.post("/bulk-delete")
def bulk_delete_employees(payload: BulkDeleteIn, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("employees.delete"))):
    if not payload.confirm:
        raise HTTPException(status_code=400, detail="Confirmation required")
    codes = [c.strip() for c in payload.employeeCodes if c and c.strip()]
    if not codes:
        raise HTTPException(status_code=400, detail="No employee rows selected")
    result = permanently_delete_employees_by_codes(
        db,
        employee_codes=codes,
        actor_user_id=current.id,
        actor_email=current.email,
        request=request,
    )
    db.commit()
    return {"ok": True, "deleted": result["deleted"], "requested": len(codes), "impact": result["impact"]}


@router.post("/remove-all")
def remove_all_employee_data(payload: RemoveAllIn, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("employees.delete"))):
    # Extra server-side guard: destructive admin-only operation.
    if current.role not in {AppRole.SUPERUSER, AppRole.ADMIN}:
        raise HTTPException(status_code=403, detail="Only administrators can remove all employee directory data")
    if not payload.confirm or payload.confirmText.strip().upper() != "REMOVE DATA":
        raise HTTPException(status_code=400, detail='Type "REMOVE DATA" to confirm')
    result = permanently_delete_all_employees(
        db,
        actor_user_id=current.id,
        actor_email=current.email,
        request=request,
    )
    db.commit()
    return {"ok": True, "deleted": result["deleted"], "impact": result["impact"], "hardDelete": True}
