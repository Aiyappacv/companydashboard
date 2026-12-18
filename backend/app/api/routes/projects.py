from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
import re
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel
from sqlalchemy import func, or_, select, text as sa_text
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permissions
from app.core.time import utcnow
from app.services.sync import touch_sync_state
from app.db.session import get_db
from app.models import (
    AuditLog, BusinessUnit, Client, Employee, Project,
    ProjectAssignment, ProjectContact, ProjectDailyReport, ProjectQualityCharterItem,
    ProjectRegisterColumn, ProjectRegisterValue,
)
from app.models.enums import AuditAction, Priority, ProjectLifecycle, WorkType
from app.services.dashboard_service import serialize_project
from app.services.project_workbook_export import build_project_workbook, export_reconciliation_report
from app.services import project_analytics

router = APIRouter(prefix="/projects", tags=["projects"])

WORK_TYPE_MAP = {"Voice":"voice","Non-voice":"non_voice","Back office":"back_office","Quality":"quality","Data":"data","Blended":"blended"}

REGISTER_COLUMN_TYPES = {"text", "number", "date"}


def _register_column_json(column: ProjectRegisterColumn) -> dict:
    return {
        "id": str(column.id),
        "key": column.key,
        "label": column.label,
        "dataType": column.data_type,
        "position": column.position,
    }


def _slugify_register_key(label: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", label.strip().lower()).strip("-")
    return f"custom_{slug or 'column'}"


def _next_register_project_number(db: Session) -> int:
    codes = db.execute(
        select(Project.project_code).where(Project.project_code.like("FKL-%"))
    ).scalars()
    numbers: list[int] = []
    for code in codes:
        suffix = code.split("-", 1)[1] if "-" in code else ""
        if suffix.isdigit():
            numbers.append(int(suffix))
    return (max(numbers) if numbers else 1051) + 1


class ProjectIn(BaseModel):
    name: str
    client: str
    businessUnit: str
    workType: str
    priority: str = "medium"
    managerId: str
    assistantManagerId: str
    operationsManagerId: str
    seniorManagerId: str
    startDate: str
    endDate: str
    eta: str
    projectAHT: float
    actualAHT: float
    plannedProduction: int
    actualProduction: int = 0


class RegisterColumnIn(BaseModel):
    label: str
    dataType: str = "text"


class RegisterRowsIn(BaseModel):
    count: int = 1


class RegisterRowsDeleteIn(BaseModel):
    projectIds: list[str]


class CustomFieldsIn(BaseModel):
    values: dict[str, str | None]


class ProjectWorkbookIn(BaseModel):
    name: str | None = None
    clientNameRaw: str | None = None
    inhouseVendorRaw: str | None = None
    clientLeadRaw: str | None = None
    hdManagerRaw: str | None = None
    projectCurrentStageRaw: str | None = None
    rfiDateRaw: str | None = None
    rfiClosureDateRaw: str | None = None
    rfiRfpStatusRaw: str | None = None
    rfiCommentsRaw: str | None = None
    pilotStartDateRaw: str | None = None
    pilotEtaDateRaw: str | None = None
    pilotActualClosureDateRaw: str | None = None
    pilotStatusRaw: str | None = None
    pilotCommentsRaw: str | None = None
    productionStartDateRaw: str | None = None
    productionEtaDateRaw: str | None = None
    projectActualClosureDateRaw: str | None = None
    projectStatusRaw: str | None = None
    workTypeRaw: str | None = None
    currentHeadcountReportedRaw: str | None = None
    totalProjectVolumeRaw: str | None = None
    closedVolumeRaw: str | None = None
    clientBacklogRaw: str | None = None
    slaRaw: str | None = None


@router.post("")
def create_project(payload: ProjectIn, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("projects.write"))):
    client = db.execute(select(Client).where(Client.name == payload.client)).scalar_one_or_none()
    bu = db.execute(select(BusinessUnit).where(BusinessUnit.name == payload.businessUnit)).scalar_one_or_none()
    if not client or not bu: raise HTTPException(status_code=422, detail="Invalid client or business unit")
    mgr = db.execute(select(Employee).where(Employee.employee_code == payload.managerId)).scalar_one_or_none()
    am = db.execute(select(Employee).where(Employee.employee_code == payload.assistantManagerId)).scalar_one_or_none()
    om = db.execute(select(Employee).where(Employee.employee_code == payload.operationsManagerId)).scalar_one_or_none()
    sm = db.execute(select(Employee).where(Employee.employee_code == payload.seniorManagerId)).scalar_one_or_none()
    if not all([mgr, am, om, sm]): raise HTTPException(status_code=422, detail="Invalid manager")
    last = db.execute(select(Project.project_code).order_by(Project.project_code.desc())).scalars().first()
    n = 1052
    if last and last.startswith("FKL-"):
        try: n = int(last.split("-")[1]) + 1
        except: pass
    code = f"FKL-{n}"
    legacy = f"prj-{n}"
    p = Project(id=uuid.uuid4(), legacy_id=legacy, project_code=code, name=payload.name, client_id=client.id, business_unit_id=bu.id,
                work_type=WorkType(WORK_TYPE_MAP.get(payload.workType, payload.workType.lower().replace(' ','_'))),
                priority=Priority(payload.priority), lifecycle_status=ProjectLifecycle.ACTIVE,
                manager_employee_id=mgr.id, assistant_manager_employee_id=am.id, operations_manager_employee_id=om.id, senior_manager_employee_id=sm.id,
                start_date=date.fromisoformat(payload.startDate), end_date=date.fromisoformat(payload.endDate), eta_date=date.fromisoformat(payload.eta),
                project_aht_seconds=Decimal(str(payload.projectAHT)), actual_aht_seconds=Decimal(str(payload.actualAHT)),
                planned_production_units=payload.plannedProduction, actual_production_units=payload.actualProduction, last_updated_at=utcnow(), tint_hex="#c8e7d3")
    db.add(p)
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.CREATE, entity_type="project", entity_id=legacy, new_values=payload.model_dump(), created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    touch_sync_state(db)
    db.commit()
    return {"data": {"id": legacy, "code": code}}


@router.post("/workbook")
def create_project_workbook(payload: ProjectWorkbookIn, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("projects.write"))):
    name = (payload.name or "").strip() or "Untitled Project"
    client_name = (payload.clientNameRaw or "").strip()
    client = None
    if client_name:
        client = db.execute(select(Client).where(Client.name == client_name)).scalar_one_or_none()
        if not client:
            client = Client(id=uuid.uuid4(), name=client_name)
            db.add(client)
            db.flush()
    bu = db.execute(select(BusinessUnit).order_by(BusinessUnit.name)).scalars().first()
    if not bu:
        bu = BusinessUnit(id=uuid.uuid4(), name="Default")
        db.add(bu)
        db.flush()
    last = db.execute(select(Project.project_code).order_by(Project.project_code.desc())).scalars().first()
    n = 1052
    if last and last.startswith("FKL-"):
        try: n = int(last.split("-")[1]) + 1
        except Exception: pass
    code = f"FKL-{n}"
    legacy = f"prj-{n}"
    raw_source = {
        "Client": payload.clientNameRaw, "InHouse/Vendor": payload.inhouseVendorRaw, "Client Lead": payload.clientLeadRaw,
        "HD Manager": payload.hdManagerRaw, "Project Current Stage": payload.projectCurrentStageRaw, "RFI Date": payload.rfiDateRaw,
        "RFI Closure date": payload.rfiClosureDateRaw, "RFI/RFP Status": payload.rfiRfpStatusRaw, "RFI Comments": payload.rfiCommentsRaw,
        "Pilot Start Date": payload.pilotStartDateRaw, "Pilot ETA Date": payload.pilotEtaDateRaw, "Pilot Actual Closure Date": payload.pilotActualClosureDateRaw,
        "Pilot Status": payload.pilotStatusRaw, "Pilot Comments": payload.pilotCommentsRaw, "Production Start Date": payload.productionStartDateRaw,
        "Production ETA Date": payload.productionEtaDateRaw, "Project Actual Closure Date": payload.projectActualClosureDateRaw,
        "Project Status": payload.projectStatusRaw, "Work Type": payload.workTypeRaw, "Current Headcount": payload.currentHeadcountReportedRaw,
        "Total Project Volume": payload.totalProjectVolumeRaw, "Closed Volume": payload.closedVolumeRaw, "Client Backlog": payload.clientBacklogRaw, "SLA": payload.slaRaw,
    }
    p = Project(
        id=uuid.uuid4(), legacy_id=legacy, project_code=code, name=name,
        client_id=client.id if client else None, business_unit_id=bu.id,
        lifecycle_status=ProjectLifecycle.ACTIVE, last_updated_at=utcnow(), tint_hex="#c8e7d3",
        source_worksheet="Active Projects", client_name_raw=payload.clientNameRaw,
        inhouse_vendor_raw=payload.inhouseVendorRaw, client_lead_raw=payload.clientLeadRaw, hd_manager_raw=payload.hdManagerRaw,
        project_current_stage_raw=payload.projectCurrentStageRaw, rfi_date_raw=payload.rfiDateRaw, rfi_closure_date_raw=payload.rfiClosureDateRaw,
        pilot_start_date_raw=payload.pilotStartDateRaw, pilot_eta_date_raw=payload.pilotEtaDateRaw, pilot_actual_closure_date_raw=payload.pilotActualClosureDateRaw,
        production_start_date_raw=payload.productionStartDateRaw, production_eta_date_raw=payload.productionEtaDateRaw,
        project_actual_closure_date_raw=payload.projectActualClosureDateRaw, project_status_raw=payload.projectStatusRaw,
        work_type_raw=payload.workTypeRaw, current_headcount_reported_raw=payload.currentHeadcountReportedRaw,
        total_project_volume_raw=payload.totalProjectVolumeRaw, closed_volume_raw=payload.closedVolumeRaw,
        client_backlog_raw=payload.clientBacklogRaw, sla_raw=payload.slaRaw, raw_source=raw_source,
    )
    db.add(p)
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.CREATE, entity_type="project", entity_id=legacy, new_values=payload.model_dump(exclude_unset=True), created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    touch_sync_state(db)
    db.commit()
    db.refresh(p)
    return {"data": serialize_project(p)}


@router.patch("/{project_id}")
def update_project(project_id: str, payload: ProjectIn, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("projects.write"))):
    p = db.execute(select(Project).where(Project.legacy_id == project_id, Project.deleted_at.is_(None))).scalar_one_or_none()
    if not p: raise HTTPException(status_code=404, detail="Project not found")
    prev = {"name": p.name, "eta": str(p.eta_date)}
    client = db.execute(select(Client).where(Client.name == payload.client)).scalar_one_or_none()
    bu = db.execute(select(BusinessUnit).where(BusinessUnit.name == payload.businessUnit)).scalar_one_or_none()
    mgr = db.execute(select(Employee).where(Employee.employee_code == payload.managerId)).scalar_one_or_none()
    am = db.execute(select(Employee).where(Employee.employee_code == payload.assistantManagerId)).scalar_one_or_none()
    om = db.execute(select(Employee).where(Employee.employee_code == payload.operationsManagerId)).scalar_one_or_none()
    sm = db.execute(select(Employee).where(Employee.employee_code == payload.seniorManagerId)).scalar_one_or_none()
    if client: p.client_id = client.id
    if bu: p.business_unit_id = bu.id
    if mgr: p.manager_employee_id = mgr.id
    if am: p.assistant_manager_employee_id = am.id
    if om: p.operations_manager_employee_id = om.id
    if sm: p.senior_manager_employee_id = sm.id
    p.name = payload.name
    p.work_type = WorkType(WORK_TYPE_MAP.get(payload.workType, payload.workType.lower().replace(' ','_')))
    p.priority = Priority(payload.priority)
    p.start_date = date.fromisoformat(payload.startDate)
    p.end_date = date.fromisoformat(payload.endDate)
    p.eta_date = date.fromisoformat(payload.eta)
    p.project_aht_seconds = Decimal(str(payload.projectAHT))
    p.actual_aht_seconds = Decimal(str(payload.actualAHT))
    p.planned_production_units = payload.plannedProduction
    p.actual_production_units = payload.actualProduction
    p.last_updated_at = utcnow()
    p.updated_by_user_id = current.id
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.UPDATE, entity_type="project", entity_id=project_id, previous_values=prev, new_values=payload.model_dump(), created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    touch_sync_state(db)
    db.commit()
    return {"data": {"id": project_id}}


@router.patch("/{project_id}/workbook")
def update_project_workbook(project_id: str, payload: ProjectWorkbookIn, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("projects.write"))):
    p = db.execute(select(Project).where(Project.legacy_id == project_id, Project.deleted_at.is_(None))).scalar_one_or_none()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found")
    prev = {"name": p.name, "clientNameRaw": p.client_name_raw, "projectStatusRaw": p.project_status_raw}
    data = payload.model_dump(exclude_unset=True)
    field_map = {
        "name": "name",
        "clientNameRaw": "client_name_raw",
        "inhouseVendorRaw": "inhouse_vendor_raw",
        "clientLeadRaw": "client_lead_raw",
        "hdManagerRaw": "hd_manager_raw",
        "projectCurrentStageRaw": "project_current_stage_raw",
        "rfiDateRaw": "rfi_date_raw",
        "rfiClosureDateRaw": "rfi_closure_date_raw",
        "pilotStartDateRaw": "pilot_start_date_raw",
        "pilotEtaDateRaw": "pilot_eta_date_raw",
        "pilotActualClosureDateRaw": "pilot_actual_closure_date_raw",
        "productionStartDateRaw": "production_start_date_raw",
        "productionEtaDateRaw": "production_eta_date_raw",
        "projectActualClosureDateRaw": "project_actual_closure_date_raw",
        "projectStatusRaw": "project_status_raw",
        "workTypeRaw": "work_type_raw",
        "currentHeadcountReportedRaw": "current_headcount_reported_raw",
        "totalProjectVolumeRaw": "total_project_volume_raw",
        "closedVolumeRaw": "closed_volume_raw",
        "clientBacklogRaw": "client_backlog_raw",
        "slaRaw": "sla_raw",
    }
    raw_source = dict(p.raw_source or {})
    raw_key_map = {
        "rfiRfpStatusRaw": "RFI/RFP Status",
        "rfiCommentsRaw": "RFI Comments",
        "pilotStatusRaw": "Pilot Status",
        "pilotCommentsRaw": "Pilot Comments",
    }
    for k, v in data.items():
        if k in field_map:
            setattr(p, field_map[k], v)
            # keep raw_source in sync for known Excel headers
            header = {
                "name": "Project Name",
                "clientNameRaw": "Client", "inhouseVendorRaw": "InHouse/Vendor", "clientLeadRaw": "Client Lead",
                "hdManagerRaw": "HD Manager", "projectCurrentStageRaw": "Project Current Stage", "rfiDateRaw": "RFI Date",
                "rfiClosureDateRaw": "RFI Closure date", "pilotStartDateRaw": "Pilot Start Date", "pilotEtaDateRaw": "Pilot ETA Date",
                "pilotActualClosureDateRaw": "Pilot Actual Closure Date", "productionStartDateRaw": "Production Start Date",
                "productionEtaDateRaw": "Production ETA Date", "projectActualClosureDateRaw": "Project Actual Closure Date",
                "projectStatusRaw": "Project Status", "workTypeRaw": "Work Type", "currentHeadcountReportedRaw": "Current Headcount",
                "totalProjectVolumeRaw": "Total Project Volume", "closedVolumeRaw": "Closed Volume", "clientBacklogRaw": "Client Backlog",
                "slaRaw": "SLA",
            }.get(k)
            if header:
                raw_source[header] = v
        elif k in raw_key_map:
            raw_source[raw_key_map[k]] = v
    p.raw_source = raw_source
    p.last_updated_at = utcnow()
    p.updated_by_user_id = current.id
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.UPDATE, entity_type="project", entity_id=project_id, previous_values=prev, new_values=data, created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    touch_sync_state(db)
    db.commit()
    return {"data": serialize_project(p)}


@router.delete("/clear-all")
def clear_all_projects(request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("projects.delete"))):
    now = utcnow()
    project_ids = [str(r[0]) for r in db.execute(select(Project.id)).all()]
    count = len(project_ids)

    if project_ids:
        # Break RESTRICT FKs before deleting projects.
        db.execute(
            sa_text(
                "UPDATE employee_movements SET previous_project_id = NULL WHERE previous_project_id::text = ANY(:ids)"
            ),
            {"ids": project_ids},
        )
        db.execute(
            sa_text(
                "UPDATE employee_movements SET new_project_id = NULL WHERE new_project_id::text = ANY(:ids)"
            ),
            {"ids": project_ids},
        )
        db.execute(
            sa_text(
                "UPDATE employee_productivity_snapshots SET project_id = NULL WHERE project_id::text = ANY(:ids)"
            ),
            {"ids": project_ids},
        )
        db.execute(sa_text("DELETE FROM alert_events WHERE alert_id IN (SELECT id FROM alerts WHERE project_id::text = ANY(:ids))"), {"ids": project_ids})
        db.execute(sa_text("DELETE FROM alerts WHERE project_id::text = ANY(:ids)"), {"ids": project_ids})
        db.execute(sa_text("DELETE FROM project_assignments WHERE project_id::text = ANY(:ids)"), {"ids": project_ids})

        # Remove project workbook/import rows that belong to project data.
        for table in [
            "project_source_rows",
            "project_pipeline_records",
            "project_daily_reports",
            "project_contacts",
            "project_quality_charter_items",
            "project_match_reviews",
            "operational_reference_rows",
        ]:
            db.execute(sa_text(f"DELETE FROM {table}"))
        db.execute(sa_text("DELETE FROM import_batches WHERE entity_type = 'project_workbook'"))

        # Delete projects; CASCADE handles phases/milestones/daily_metrics/register_values.
        db.execute(sa_text("DELETE FROM projects WHERE id::text = ANY(:ids)"), {"ids": project_ids})

    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.DELETE, entity_type="project", entity_id="*", previous_values={"deletedCount": count}, new_values={"deletedCount": count, "scope": "all", "permanent": True}, created_at=now, ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    touch_sync_state(db)
    db.commit()
    return {"ok": True, "deleted": count}


@router.delete("/{project_id}")
def delete_project(project_id: str, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("projects.delete"))):
    p = db.execute(select(Project).where(Project.legacy_id == project_id, Project.deleted_at.is_(None))).scalar_one_or_none()
    if not p: raise HTTPException(status_code=404, detail="Project not found")
    p.deleted_at = utcnow()
    p.updated_by_user_id = current.id
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.DELETE, entity_type="project", entity_id=project_id, previous_values={"deleted": False}, new_values={"deleted": True}, created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    touch_sync_state(db)
    db.commit()
    return {"ok": True}


@router.get("")
def list_projects(
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("projects.read")),
    q: str | None = Query(None),
    status: str | None = Query(None),
    stage: str | None = Query(None),
    client: str | None = Query(None),
    rag: str | None = Query(None),
    lifecycle: str | None = Query(None),
    page: int = Query(1, ge=1),
    pageSize: int = Query(50, ge=1, le=200),
):
    stmt = select(Project).where(
        Project.deleted_at.is_(None),
        Project.source_worksheet == "Active Projects",
        func.trim(func.coalesce(Project.client_name_raw, "")) != "",
    )
    if q:
        like = f"%{q}%"
        stmt = stmt.where(or_(Project.name.ilike(like), Project.project_code.ilike(like), Project.client_name_raw.ilike(like), Project.hd_manager_raw.ilike(like)))
    if status:
        stmt = stmt.where(Project.project_status_raw.ilike(f"%{status}%"))
    if stage:
        stmt = stmt.where(Project.project_current_stage_raw.ilike(f"%{stage}%"))
    if client:
        stmt = stmt.where(Project.client_name_raw.ilike(f"%{client}%"))
    if rag:
        stmt = stmt.where(Project.rag_raw.ilike(f"%{rag}%"))
    if lifecycle:
        stmt = stmt.where(Project.lifecycle_classification == lifecycle)
    total = db.execute(select(func.count()).select_from(stmt.subquery())).scalar_one()
    rows = db.execute(stmt.order_by(Project.updated_at.desc()).offset((page - 1) * pageSize).limit(pageSize)).scalars().unique().all()
    return {"data": [serialize_project(p) for p in rows], "meta": {"page": page, "pageSize": pageSize, "total": total}}


@router.get("/register/columns")
def list_register_columns(
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("projects.read")),
):
    columns = (
        db.execute(
            select(ProjectRegisterColumn).order_by(
                ProjectRegisterColumn.position, ProjectRegisterColumn.created_at
            )
        )
        .scalars()
        .all()
    )
    return {"data": [_register_column_json(column) for column in columns]}


@router.post("/register/columns")
def create_register_column(
    payload: RegisterColumnIn,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("projects.write")),
):
    label = payload.label.strip()
    if not label:
        raise HTTPException(status_code=400, detail="Column name is required")
    if len(label) > 120:
        raise HTTPException(status_code=400, detail="Column name is too long")
    data_type = payload.dataType if payload.dataType in REGISTER_COLUMN_TYPES else "text"

    base_key = _slugify_register_key(label)
    key = base_key
    suffix = 2
    while db.execute(select(ProjectRegisterColumn.id).where(ProjectRegisterColumn.key == key)).first():
        key = f"{base_key}-{suffix}"
        suffix += 1
    position = (
        db.execute(select(func.max(ProjectRegisterColumn.position))).scalar() or 0
    ) + 1
    column = ProjectRegisterColumn(
        id=uuid.uuid4(),
        key=key,
        label=label,
        data_type=data_type,
        position=position,
    )
    db.add(column)
    db.add(
        AuditLog(
            actor_user_id=current.id,
            actor_email=current.email,
            action=AuditAction.CREATE,
            entity_type="project_register_column",
            entity_id=str(column.id),
            new_values={"label": label, "dataType": data_type},
            created_at=utcnow(),
            ip_address=request.client.host if request.client else None,
            user_agent=request.headers.get("user-agent"),
        )
    )
    touch_sync_state(db)
    db.commit()
    db.refresh(column)
    return {"data": _register_column_json(column)}


@router.delete("/register/columns/{column_id}")
def delete_register_column(
    column_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("projects.write")),
):
    column = db.get(ProjectRegisterColumn, column_id)
    if column is None:
        raise HTTPException(status_code=404, detail="Column not found")
    label = column.label
    db.delete(column)
    db.add(
        AuditLog(
            actor_user_id=current.id,
            actor_email=current.email,
            action=AuditAction.DELETE,
            entity_type="project_register_column",
            entity_id=str(column_id),
            previous_values={"label": label},
            new_values={"deleted": True},
            created_at=utcnow(),
            ip_address=request.client.host if request.client else None,
            user_agent=request.headers.get("user-agent"),
        )
    )
    touch_sync_state(db)
    db.commit()
    return {"ok": True}


@router.post("/register/rows")
def add_register_rows(
    payload: RegisterRowsIn,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("projects.write")),
):
    count = max(1, min(payload.count, 200))
    number = _next_register_project_number(db)
    business_unit = (
        db.execute(select(BusinessUnit).order_by(BusinessUnit.id)).scalars().first()
    )
    created: list[Project] = []
    now = utcnow()
    used_numbers: set[int] = set()
    for _ in range(count):
        while number in used_numbers or (
            db.execute(
                select(Project.id).where(
                    or_(
                        Project.project_code == f"FKL-{number}",
                        Project.legacy_id == f"prj-{number}",
                    )
                )
            ).first()
        ):
            number += 1
        used_numbers.add(number)
        name = f"Untitled row {number}"
        project = Project(
            id=uuid.uuid4(),
            legacy_id=f"prj-{number}",
            project_code=f"FKL-{number}",
            name=name,
            client_name_raw="Unassigned",
            project_current_stage_raw="RFI/RFP",
            source_workbook="manual",
            source_worksheet="Active Projects",
            raw_source={
                "S.No": str(number),
                "Client": "Unassigned",
                "Project Name": name,
                "Project Current Stage": "RFI/RFP",
            },
            lifecycle_status=ProjectLifecycle.ACTIVE,
            priority=Priority.MEDIUM,
            business_unit_id=business_unit.id if business_unit else None,
            last_updated_at=now,
            created_by_user_id=current.id,
            updated_by_user_id=current.id,
            tint_hex="#e8ecf3",
        )
        db.add(project)
        created.append(project)
    db.flush()
    for project in created:
        db.add(
            AuditLog(
                actor_user_id=current.id,
                actor_email=current.email,
                action=AuditAction.CREATE,
                entity_type="project_register_row",
                entity_id=project.legacy_id,
                new_values={"name": project.name, "code": project.project_code},
                created_at=utcnow(),
                ip_address=request.client.host if request.client else None,
                user_agent=request.headers.get("user-agent"),
            )
        )
    touch_sync_state(db)
    db.commit()
    for project in created:
        db.refresh(project)
    return {"data": [serialize_project(project) for project in created], "created": len(created)}


@router.delete("/register/rows")
def delete_register_rows(
    payload: RegisterRowsDeleteIn,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("projects.delete")),
):
    ids = [project_id for project_id in payload.projectIds if project_id]
    if not ids:
        return {"ok": True, "deleted": 0}
    projects = (
        db.execute(
            select(Project).where(
                Project.legacy_id.in_(ids), Project.deleted_at.is_(None)
            )
        )
        .scalars()
        .all()
    )
    now = utcnow()
    for project in projects:
        project.deleted_at = now
        project.updated_by_user_id = current.id
        db.add(
            AuditLog(
                actor_user_id=current.id,
                actor_email=current.email,
                action=AuditAction.DELETE,
                entity_type="project_register_row",
                entity_id=project.legacy_id,
                previous_values={"deleted": False},
                new_values={"deleted": True},
                created_at=utcnow(),
                ip_address=request.client.host if request.client else None,
                user_agent=request.headers.get("user-agent"),
            )
        )
    touch_sync_state(db)
    db.commit()
    return {"ok": True, "deleted": len(projects)}


@router.patch("/{project_id}/custom-fields")
def update_project_custom_fields(
    project_id: str,
    payload: CustomFieldsIn,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("projects.write")),
):
    project = db.execute(
        select(Project).where(
            Project.legacy_id == project_id, Project.deleted_at.is_(None)
        )
    ).scalar_one_or_none()
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")

    columns = {
        column.key: column
        for column in db.execute(select(ProjectRegisterColumn)).scalars().all()
    }
    existing = {value.column_id: value for value in project.register_values}
    changed: dict[str, str | None] = {}
    for key, value in payload.values.items():
        column = columns.get(key)
        if column is None:
            continue
        text = None if value is None else str(value)
        changed[key] = text
        current_value = existing.get(column.id)
        if text is None or text == "":
            if current_value is not None:
                db.delete(current_value)
        elif current_value is not None:
            current_value.value = text
        else:
            db.add(
                ProjectRegisterValue(
                    id=uuid.uuid4(),
                    project_id=project.id,
                    column_id=column.id,
                    value=text,
                )
            )
    project.updated_by_user_id = current.id
    project.last_updated_at = utcnow()
    if changed:
        db.add(
            AuditLog(
                actor_user_id=current.id,
                actor_email=current.email,
                action=AuditAction.UPDATE,
                entity_type="project_register_values",
                entity_id=project.legacy_id,
                new_values=changed,
                created_at=utcnow(),
                ip_address=request.client.host if request.client else None,
                user_agent=request.headers.get("user-agent"),
            )
        )
    touch_sync_state(db)
    db.commit()
    return {"ok": True, "data": changed}


def _analytics_filters(
    client: str | None = None,
    stage: str | None = None,
    status: str | None = None,
    vendor: str | None = None,
    manager: str | None = None,
    workType: str | None = None,
    search: str | None = None,
    health: str | None = None,
) -> dict:
    return {
        "client": client or None,
        "stage": stage or None,
        "status": status or None,
        "vendor": vendor or None,
        "manager": manager or None,
        "workType": workType or None,
        "search": search or None,
        "health": health or None,
    }


@router.get("/analytics/overview")
def project_analytics_overview(
    client: str | None = Query(None),
    stage: str | None = Query(None),
    status: str | None = Query(None),
    vendor: str | None = Query(None),
    manager: str | None = Query(None),
    workType: str | None = Query(None),
    search: str | None = Query(None),
    health: str | None = Query(None),
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("projects.read")),
):
    filters = _analytics_filters(client, stage, status, vendor, manager, workType, search, health)
    return {"data": project_analytics.overview(db, filters)}


@router.get("/analytics/pivot")
def project_analytics_pivot(
    rowField: str = Query("stage"),
    columnField: str = Query("status"),
    client: str | None = Query(None),
    stage: str | None = Query(None),
    status: str | None = Query(None),
    vendor: str | None = Query(None),
    manager: str | None = Query(None),
    workType: str | None = Query(None),
    search: str | None = Query(None),
    health: str | None = Query(None),
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("projects.read")),
):
    filters = _analytics_filters(client, stage, status, vendor, manager, workType, search, health)
    return {"data": project_analytics.pivot(db, filters, row_field=rowField, column_field=columnField)}


@router.get("/analytics/drilldown")
def project_analytics_drilldown(
    client: str | None = Query(None),
    stage: str | None = Query(None),
    status: str | None = Query(None),
    vendor: str | None = Query(None),
    manager: str | None = Query(None),
    workType: str | None = Query(None),
    search: str | None = Query(None),
    health: str | None = Query(None),
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("projects.read")),
):
    filters = _analytics_filters(client, stage, status, vendor, manager, workType, search, health)
    return {"data": project_analytics.drilldown(db, filters)}


@router.get("/analytics/stage-distribution")
def project_analytics_stage_distribution(
    client: str | None = Query(None),
    stage: str | None = Query(None),
    status: str | None = Query(None),
    vendor: str | None = Query(None),
    manager: str | None = Query(None),
    workType: str | None = Query(None),
    search: str | None = Query(None),
    health: str | None = Query(None),
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("projects.read")),
):
    filters = _analytics_filters(client, stage, status, vendor, manager, workType, search, health)
    return {"data": project_analytics.stage_distribution(db, filters)}


@router.get("/export")
def export_projects_workbook(
    scope: str = Query("all", pattern="^(all|current_view)$"),
    client: str | None = Query(None),
    stage: str | None = Query(None),
    status: str | None = Query(None),
    vendor: str | None = Query(None),
    manager: str | None = Query(None),
    workType: str | None = Query(None),
    search: str | None = Query(None),
    health: str | None = Query(None),
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("projects.export")),
):
    """Download the Project Register workbook from PostgreSQL.

    Declared before ``/{project_id}`` so that "export" is not interpreted as a
    project id. Returns the canonical project register, including active custom
    columns, as a valid .xlsx workbook.
    """
    filters = _analytics_filters(client, stage, status, vendor, manager, workType, search, health)
    try:
        result = build_project_workbook(
            db,
            include_reconciliation=False,
            scope=scope,
            filters=filters,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return Response(
        content=result.content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{result.filename}"',
            "X-Export-Batch-Id": result.batch_id or "",
            "X-Export-Row-Count": str(result.reconciliation.get("rowCount", "")),
            "Cache-Control": "no-store",
        },
    )


@router.get("/export/reconciliation")
def export_projects_reconciliation(db: Session = Depends(get_db), _user=Depends(require_permissions("projects.export"))):
    """Return the export reconciliation report comparing DB records to the workbook."""
    try:
        return {"data": export_reconciliation_report(db)}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/{project_id}")
def get_project(project_id: str, db: Session = Depends(get_db), _user=Depends(require_permissions("projects.read"))):
    p = db.execute(select(Project).where(Project.legacy_id == project_id, Project.deleted_at.is_(None))).scalar_one_or_none()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found")
    return {"data": serialize_project(p)}


@router.get("/{project_id}/reports")
def list_project_reports(project_id: str, db: Session = Depends(get_db), _user=Depends(require_permissions("projects.read"))):
    p = db.execute(select(Project).where(Project.legacy_id == project_id, Project.deleted_at.is_(None))).scalar_one_or_none()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found")
    rows = db.execute(select(ProjectDailyReport).where(ProjectDailyReport.canonical_project_id == p.id).order_by(ProjectDailyReport.report_date.desc().nullslast(), ProjectDailyReport.id.desc())).scalars().all()
    return {"data": [{
        "id": r.id, "reportDate": r.report_date.isoformat() if r.report_date else None, "reportDateRaw": r.report_date_raw,
        "reportColumnHeader": r.report_column_header, "isDatedColumn": r.is_dated_column,
        "projectNameRaw": r.project_name_raw, "stageRaw": r.stage_raw, "statusRaw": r.status_raw,
        "vendorInhouseRaw": r.vendor_inhouse_raw, "managerRaw": r.manager_raw, "ragRaw": r.rag_raw,
        "statusCommentRaw": r.status_comment_raw, "clientEscalationCountRaw": r.client_escalation_count_raw,
        "escalationStatusRaw": r.escalation_status_raw, "sourceWorksheet": r.source_worksheet, "sourceRowNumber": r.source_row_number,
        "originalRow": r.original_row,
    } for r in rows]}


@router.get("/{project_id}/contacts")
def list_project_contacts(project_id: str, db: Session = Depends(get_db), _user=Depends(require_permissions("projects.read"))):
    p = db.execute(select(Project).where(Project.legacy_id == project_id, Project.deleted_at.is_(None))).scalar_one_or_none()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found")
    rows = db.execute(select(ProjectContact).where(ProjectContact.canonical_project_id == p.id).order_by(ProjectContact.created_at.desc())).scalars().all()
    return {"data": [{
        "id": str(r.id), "projectNameRaw": r.project_name_raw, "teamLeadEmail": r.team_lead_email,
        "qaLeadEmail": r.qa_lead_email, "trainingLeadEmail": r.training_lead_email,
        "workTypeRaw": r.work_type_raw, "languageRaw": r.language_raw,
        "sourceWorksheet": r.source_worksheet, "sourceRowNumber": r.source_row_number, "originalRow": r.original_row,
    } for r in rows]}


@router.get("/{project_id}/quality-charter")
def list_project_quality(project_id: str, db: Session = Depends(get_db), _user=Depends(require_permissions("projects.read"))):
    p = db.execute(select(Project).where(Project.legacy_id == project_id, Project.deleted_at.is_(None))).scalar_one_or_none()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found")
    rows = db.execute(select(ProjectQualityCharterItem).where(ProjectQualityCharterItem.canonical_project_id == p.id).order_by(ProjectQualityCharterItem.item_order.asc().nullslast(), ProjectQualityCharterItem.created_at.asc())).scalars().all()
    return {"data": [{
        "id": str(r.id), "projectNameRaw": r.project_name_raw, "phaseRaw": r.phase_raw, "activityRaw": r.activity_raw,
        "dueDateRaw": r.due_date_raw, "dueDate": r.due_date.isoformat() if r.due_date else None,
        "statusRaw": r.status_raw, "enablerRaw": r.enabler_raw, "isPhaseHeader": r.is_phase_header,
        "itemOrder": r.item_order, "sourceWorksheet": r.source_worksheet, "sourceRowNumber": r.source_row_number, "originalRow": r.original_row,
    } for r in rows]}


@router.get("/{project_id}/allocations")
def list_project_allocations(project_id: str, db: Session = Depends(get_db), _user=Depends(require_permissions("projects.read"))):
    p = db.execute(select(Project).where(Project.legacy_id == project_id, Project.deleted_at.is_(None))).scalar_one_or_none()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found")
    rows = db.execute(select(ProjectAssignment).where(ProjectAssignment.project_id == p.id, ProjectAssignment.deleted_at.is_(None)).order_by(ProjectAssignment.start_date.desc())).scalars().all()
    return {"data": [{
        "id": str(r.id), "employeeId": str(r.employee_id), "employeeCode": r.employee.employee_code if r.employee else None,
        "employeeName": r.employee.full_name if r.employee else None, "projectId": project_id,
        "allocationPercent": float(r.allocation_percent), "startDate": r.start_date.isoformat() if r.start_date else None,
        "endDate": r.end_date.isoformat() if r.end_date else None, "allocationStatus": r.allocation_status,
        "designation": r.role_designation.name if r.role_designation else r.designation_raw,
        "manager": r.manager_name_raw, "source": r.source, "isPrimary": r.is_primary,
        "createdAt": r.created_at.isoformat() if r.created_at else None, "updatedAt": r.updated_at.isoformat() if r.updated_at else None,
    } for r in rows]}
