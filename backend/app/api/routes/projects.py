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
