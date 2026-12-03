from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permissions
from app.core.time import utcnow
from app.db.session import get_db
from app.models import (
    AuditLog, BusinessUnit, Client, Employee, Project,
    ProjectAssignment, ProjectContact, ProjectDailyReport, ProjectQualityCharterItem,
)
from app.models.enums import AuditAction, Priority, ProjectLifecycle, WorkType
from app.services.dashboard_service import serialize_project

router = APIRouter(prefix="/projects", tags=["projects"])

WORK_TYPE_MAP = {"Voice":"voice","Non-voice":"non_voice","Back office":"back_office","Quality":"quality","Data":"data","Blended":"blended"}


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
    db.commit()
    return {"data": serialize_project(p)}


@router.delete("/clear-all")
def clear_all_projects(request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("projects.delete"))):
    now = utcnow()
    rows = db.execute(select(Project).where(Project.deleted_at.is_(None))).scalars().all()
    count = 0
    for p in rows:
        p.deleted_at = now
        p.updated_by_user_id = current.id
        count += 1
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.DELETE, entity_type="project", entity_id="*", previous_values={"deletedCount": 0}, new_values={"deletedCount": count, "scope": "all"}, created_at=now, ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
    db.commit()
    return {"ok": True, "deleted": count}


@router.delete("/{project_id}")
def delete_project(project_id: str, request: Request, db: Session = Depends(get_db), current: CurrentUser = Depends(require_permissions("projects.delete"))):
    p = db.execute(select(Project).where(Project.legacy_id == project_id, Project.deleted_at.is_(None))).scalar_one_or_none()
    if not p: raise HTTPException(status_code=404, detail="Project not found")
    p.deleted_at = utcnow()
    p.updated_by_user_id = current.id
    db.add(AuditLog(actor_user_id=current.id, actor_email=current.email, action=AuditAction.DELETE, entity_type="project", entity_id=project_id, previous_values={"deleted": False}, new_values={"deleted": True}, created_at=utcnow(), ip_address=request.client.host if request.client else None, user_agent=request.headers.get("user-agent")))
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
