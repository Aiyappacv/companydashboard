from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import CurrentUser, require_permissions
from app.core.time import utcnow
from app.db.session import get_db
from app.services.sync import touch_sync_state
from app.models import (
    AuditLog,
    ContractorClosure,
    ContractorDuplicateWarning,
    ContractorExtensionEvent,
    ContractorNotification,
    ContractorProfile,
    ContractorProjectHistory,
    Employee,
    Project,
    ProjectAssignment,
)
from app.models.enums import AuditAction
from app.services.employment import employee_has_exited, lifecycle_for_orm_employee

router = APIRouter(prefix="/contractors", tags=["contractors"])


def _days_remaining(end_date: date, today: date | None = None) -> int:
    t = today or date.today()
    return (end_date - t).days


def _normalize_status(profile: ContractorProfile | None, emp: Employee, today: date) -> str:
    if not profile:
        return "UNTRACKED"
    if employee_has_exited(emp):
        return "INACTIVE"
    end = profile.contract_end_date
    if end < today:
        return "EXPIRED"
    if profile.extension_status in ("EXCEPTIONAL_EXTENDED",):
        return "EXTENDED"
    if profile.extension_status == "EXTENDED":
        return "EXTENDED"
    if profile.extension_status in ("AWAITING_FIRST_DECISION", "AWAITING_SECOND_DECISION"):
        return "HIGH" if _days_remaining(end, today) <= 7 else "EXPIRING_SOON"
    dr = _days_remaining(end, today)
    if dr <= 7:
        return "HIGH"
    if dr <= 15:
        return "EXPIRING_SOON"
    if dr <= 30:
        return "EXPIRING_SOON"  # per UI buckets, but status badge primary is Active/Expiring/Critical/Extended/Expired/Inactive
    return "ACTIVE"


class ContractorCreateIn(BaseModel):
    employeeId: str | None = None
    # If creating contractor from existing employee code
    contractStartDate: str
    contractEndDate: str | None = None  # if omitted, start + 60


@router.get("")
def list_contractors(
    search: str | None = Query(None),
    projectId: str | None = Query(None),
    designation: str | None = Query(None),
    contractStatus: str | None = Query(None),
    extensionStatus: str | None = Query(None),
    rehire: str | None = Query(None),
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("contractors.read")),
):
    today = date.today()
    # base: employees that are Contract type
    q = (
        select(Employee, ContractorProfile)
        .outerjoin(ContractorProfile, ContractorProfile.employee_id == Employee.id)
        .options(joinedload(Employee.designation), joinedload(Employee.location), joinedload(Employee.manager))
        .where(Employee.deleted_at.is_(None))
        .where(or_(Employee.employment_type == "CONTRACT", Employee.employment_category.ilike("%freelancer%")))
    )
    rows = db.execute(q).unique().all()

    items = []
    for emp, prof in rows:
        # compute current project from active primary assignment
        assign = (
            db.execute(
                select(ProjectAssignment)
                .options(joinedload(ProjectAssignment.project), joinedload(ProjectAssignment.role_designation))
                .where(ProjectAssignment.employee_id == emp.id, ProjectAssignment.deleted_at.is_(None))
                .where(or_(ProjectAssignment.end_date.is_(None), ProjectAssignment.end_date >= today))
                .order_by(ProjectAssignment.is_primary.desc(), ProjectAssignment.start_date.desc())
            )
            .scalars()
            .first()
        )
        current_project_name = assign.project.name if assign and assign.project else None
        current_project_id = assign.project.legacy_id if assign and assign.project else None
        pm_name = None
        if assign and assign.project:
            p = assign.project
            if p.manager and p.manager.full_name:
                pm_name = p.manager.full_name

        if not prof:
            # no profile yet -> treat as untracked/needs setup; show minimal row
            contract_start = emp.joined_on or today
            contract_end = contract_start + timedelta(days=60)
            prof_status = "UNTRACKED"
        else:
            contract_start = prof.contract_start_date
            contract_end = prof.contract_end_date
            prof_status = _normalize_status(prof, emp, today)

        status_label = prof_status
        if employee_has_exited(emp):
            status_label = "INACTIVE"

        days_remaining = _days_remaining(contract_end, today) if prof else (contract_end - today).days
        # filters
        if search:
            s = search.strip().lower()
            if s not in (emp.full_name or "").lower() and s not in (emp.employee_code or "").lower():
                continue
        if projectId and projectId != "all":
            if current_project_id != projectId:
                continue
        if designation and designation != "all":
            if (emp.designation.name if emp.designation else "") != designation:
                continue
        if contractStatus and contractStatus != "all":
            cs = contractStatus.upper()
            if cs == "ACTIVE" and status_label != "ACTIVE":
                continue
            if cs == "EXPIRING_SOON" and status_label != "EXPIRING_SOON":
                continue
            if cs in {"CRITICAL","HIGH"} and status_label not in {"CRITICAL","HIGH"}:
                continue
            if cs == "EXTENDED" and status_label not in ("EXTENDED",):
                continue
            if cs == "EXPIRED" and status_label != "EXPIRED":
                continue
            if cs == "INACTIVE" and status_label != "INACTIVE":
                continue
        if extensionStatus and extensionStatus != "all":
            es = extensionStatus
            if not prof or prof.extension_status != es:
                continue
        if rehire and rehire != "all":
            if not prof:
                continue
            if rehire == "ELIGIBLE" and not prof.rehire_eligible:
                continue
            if rehire == "NOT_ELIGIBLE" and (prof.rehire_eligible is not True and prof.rehire_eligible is False):
                # treat explicit False as not eligible
                pass
            if rehire == "NOT_EVALUATED" and prof.rehire_eligible is not None:
                continue

        items.append({
            "employeeId": emp.employee_code,
            "employeeDbId": str(emp.id),
            "employeeName": emp.full_name,
            "designation": emp.designation.name if emp.designation else "",
            "currentProject": current_project_name or "Unassigned",
            "currentProjectId": current_project_id,
            "projectManager": pm_name or "",
            "contractStartDate": contract_start.isoformat(),
            "contractEndDate": contract_end.isoformat(),
            "contractDurationDays": (contract_end - contract_start).days + 1,
            "daysRemaining": days_remaining,
            "contractStatus": status_label,
            "extensionStatus": prof.extension_status if prof else "NONE",
            "rehireEligibility": "ELIGIBLE" if (prof and prof.rehire_eligible is True) else ("NOT_ELIGIBLE" if (prof and prof.rehire_eligible is False) else "NOT_EVALUATED"),
            "employmentLifecycle": lifecycle_for_orm_employee(emp),
        })

    # sort by contract end date asc
    items.sort(key=lambda x: x["contractEndDate"])
    return {"data": items}


@router.get("/summary")
def contractors_summary(
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("contractors.read")),
):
    today = date.today()
    q = (
        select(Employee, ContractorProfile)
        .outerjoin(ContractorProfile, ContractorProfile.employee_id == Employee.id)
        .where(Employee.deleted_at.is_(None))
        .where(or_(Employee.employment_type == "CONTRACT", Employee.employment_category.ilike("%freelancer%")))
    )
    rows = db.execute(q).unique().all()
    total = 0
    active = 0
    inactive = 0
    expiring_15 = 0
    expiring_7 = 0
    awaiting = 0
    extended = 0
    eligible_rehire = 0
    not_eligible_rehire = 0
    for emp, prof in rows:
        total += 1
        if employee_has_exited(emp):
            inactive += 1
        else:
            active += 1
        if prof:
            dr = _days_remaining(prof.contract_end_date, today)
            if prof.extension_status in ("AWAITING_FIRST_DECISION", "AWAITING_SECOND_DECISION"):
                awaiting += 1
            if prof.extension_status in ("EXTENDED", "EXCEPTIONAL_EXTENDED"):
                extended += 1
            if 0 <= dr <= 15 and not employee_has_exited(emp) and prof.contract_end_date >= today:
                expiring_15 += 1
            if 0 <= dr <= 7 and not employee_has_exited(emp) and prof.contract_end_date >= today:
                expiring_7 += 1
            if prof.rehire_eligible is True:
                eligible_rehire += 1
            elif prof.rehire_eligible is False:
                not_eligible_rehire += 1
        else:
            # no profile yet: count as expiring in 15 if within 15 days of implied end
            start = emp.joined_on or today
            implied_end = start + timedelta(days=60)
            dr = (implied_end - today).days
            if 0 <= dr <= 15:
                expiring_15 += 1
            if 0 <= dr <= 7:
                expiring_7 += 1
    # duplicates
    dup_count = db.execute(
        select(ContractorDuplicateWarning).where(ContractorDuplicateWarning.resolved_at.is_(None))
    ).scalars().all()
    dup_unique_employees = len({str(d.employee_id) for d in dup_count})
    return {
        "data": {
            "totalContractors": total,
            "activeContractors": active,
            "inactiveContractors": inactive,
            "expiringIn15Days": expiring_15,
            "expiringIn7Days": expiring_7,
            "awaitingExtensionDecision": awaiting,
            "extendedContractors": extended,
            "duplicateProjectAssignments": dup_unique_employees,
            "eligibleForRehire": eligible_rehire,
            "notEligibleForRehire": not_eligible_rehire,
        }
    }


@router.get("/{employee_code}/details")
def contractor_details(
    employee_code: str,
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("contractors.read")),
):
    emp = (
        db.execute(
            select(Employee)
            .options(joinedload(Employee.designation), joinedload(Employee.location))
            .where(Employee.employee_code == employee_code, Employee.deleted_at.is_(None))
        )
        .unique()
        .scalar_one_or_none()
    )
    if not emp:
        raise HTTPException(status_code=404, detail="Contractor not found")
    prof = db.execute(select(ContractorProfile).where(ContractorProfile.employee_id == emp.id)).scalar_one_or_none()
    closure = None
    if prof:
        closure = db.execute(select(ContractorClosure).where(ContractorClosure.profile_id == prof.id)).scalar_one_or_none()
    # last 5 project history
    hist = (
        db.execute(
            select(ContractorProjectHistory)
            .where(ContractorProjectHistory.employee_id == emp.id)
            .order_by(ContractorProjectHistory.start_date.desc())
            .limit(5)
        )
        .scalars()
        .all()
    )
    if not hist:
        assigns = (
            db.execute(
                select(ProjectAssignment)
                .options(joinedload(ProjectAssignment.project))
                .where(ProjectAssignment.employee_id == emp.id, ProjectAssignment.deleted_at.is_(None))
                .order_by(ProjectAssignment.start_date.desc())
                .limit(5)
            )
            .scalars()
            .all()
        )
        hist_out = []
        for a in assigns:
            hist_out.append({
                "projectName": a.project.name if a.project else "Unknown",
                "client": a.project.client.name if a.project and a.project.client else "",
                "projectManager": (a.project.manager.full_name if a.project and a.project.manager else (a.manager_name_raw or "")),
                "startDate": a.start_date.isoformat(),
                "endDate": a.end_date.isoformat() if a.end_date else None,
                "assignmentStatus": "completed" if a.end_date else "active",
            })
    else:
        hist_out = [
            {
                "projectName": h.project_name_snapshot,
                "client": h.client_snapshot or "",
                "projectManager": h.project_manager_snapshot or "",
                "startDate": h.start_date.isoformat(),
                "endDate": h.end_date.isoformat() if h.end_date else None,
                "assignmentStatus": h.assignment_status,
            }
            for h in hist
        ]
    return {
        "data": {
            "employeeId": emp.employee_code,
            "employeeName": emp.full_name,
            "designation": emp.designation.name if emp.designation else "",
            "employmentLifecycle": lifecycle_for_orm_employee(emp),
            "contract": {
                "startDate": prof.contract_start_date.isoformat() if prof else (emp.joined_on.isoformat() if emp.joined_on else None),
                "endDate": prof.contract_end_date.isoformat() if prof else None,
                "initialEndDate": prof.initial_end_date.isoformat() if prof else None,
                "extensionStatus": prof.extension_status if prof else "NONE",
                "rehireEligible": prof.rehire_eligible if prof else None,
                "rehireReliable": prof.rehire_reliable if prof else None,
                "rehireRecommendation": prof.rehire_recommendation if prof else None,
                "rehireComments": prof.rehire_comments if prof else None,
            } if (prof or emp.joined_on) else None,
            "lastFiveProjects": hist_out,
            "closure": {
                "lastWorkingDate": closure.last_working_date.isoformat() if closure else None,
                "contractClosureDate": closure.contract_closure_date.isoformat() if closure else None,
                "reasonCode": closure.reason_code if closure else None,
                "reasonOtherComment": closure.reason_other_comment if closure else None,
                "reliableResource": closure.reliable_resource if closure else None,
                "rehireEligible": closure.rehire_eligible if closure else None,
                "rehireRecommendation": closure.rehire_recommendation if closure else None,
                "adminComments": closure.admin_comments if closure else None,
            } if closure else None,
        }
    }


@router.post("/reconcile")
def reconcile_contractors(
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("employees.write")),
):
    today = date.today()
    q = (
        select(Employee, ContractorProfile)
        .outerjoin(ContractorProfile, ContractorProfile.employee_id == Employee.id)
        .where(Employee.deleted_at.is_(None))
        .where(or_(Employee.employment_type == "CONTRACT", Employee.employment_category.ilike("%freelancer%")))
    )
    rows = db.execute(q).unique().all()
    created_profiles = 0
    created_notifications = 0
    for emp, prof in rows:
        if employee_has_exited(emp):
            continue
        if not prof:
            start = emp.joined_on or today
            end = start + timedelta(days=60)
            prof = ContractorProfile(
                id=uuid.uuid4(),
                employee_id=emp.id,
                contract_start_date=start,
                contract_end_date=end,
                initial_end_date=end,
                extension_status="NONE",
            )
            db.add(prof)
            db.flush()
            created_profiles += 1
        # reminders
        dr = _days_remaining(prof.contract_end_date, today)
        if prof.extension_status == "NONE" and dr <= 15 and dr >= 0 and prof.first_reminder_sent_at is None:
            # create initial_15 notification (idempotent by checking stage+not read for recent? simple: check exists unread for this stage)
            existing = db.execute(
                select(ContractorNotification).where(
                    ContractorNotification.employee_id == emp.id,
                    ContractorNotification.stage == "initial_15",
                    ContractorNotification.is_read == False,  # noqa: E712
                )
            ).scalars().first()
            if not existing:
                db.add(ContractorNotification(
                    id=uuid.uuid4(),
                    employee_id=emp.id,
                    stage="initial_15",
                    title="Contract expiry – extension required",
                    message=f"{emp.full_name} ({emp.employee_code}) contract ends on {prof.contract_end_date.isoformat()} ({dr} days left). Extend or do not extend?",
                    action_required=True,
                    payload_json={"contractEndDate": prof.contract_end_date.isoformat(), "daysRemaining": dr},
                    created_at=utcnow(),
                ))
                prof.first_reminder_sent_at = utcnow()
                prof.extension_status = "AWAITING_FIRST_DECISION"
                created_notifications += 1
        elif prof.extension_status == "EXTENDED" and dr <= 7 and dr >= 0 and prof.second_reminder_sent_at is None:
            existing = db.execute(
                select(ContractorNotification).where(
                    ContractorNotification.employee_id == emp.id,
                    ContractorNotification.stage == "extended_7",
                    ContractorNotification.is_read == False,  # noqa: E712
                )
            ).scalars().first()
            if not existing:
                db.add(ContractorNotification(
                    id=uuid.uuid4(),
                    employee_id=emp.id,
                    stage="extended_7",
                    title="Extended contract ending soon",
                    message=f"{emp.full_name} ({emp.employee_code}) extended contract ends on {prof.contract_end_date.isoformat()} ({dr} days left).",
                    action_required=True,
                    payload_json={"contractEndDate": prof.contract_end_date.isoformat(), "daysRemaining": dr},
                    created_at=utcnow(),
                ))
                prof.second_reminder_sent_at = utcnow()
                prof.extension_status = "AWAITING_SECOND_DECISION"
                created_notifications += 1
    db.add(AuditLog(
        actor_user_id=current.id,
        actor_email=current.email,
        action=AuditAction.UPDATE,
        entity_type="contractor_reconcile",
        entity_id="bulk",
        new_values={"createdProfiles": created_profiles, "createdNotifications": created_notifications},
        created_at=utcnow(),
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    ))
    touch_sync_state(db)
    db.commit()
    return {"data": {"createdProfiles": created_profiles, "createdNotifications": created_notifications}}



class ExtendIn(BaseModel):
    reason: str | None = None
    exceptional: bool = False
    exceptionalDays: int | None = None


class DoNotExtendIn(BaseModel):
    reason: str | None = None


@router.post("/{employee_code}/extend")
def extend_contract(
    employee_code: str,
    payload: ExtendIn,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("employees.write")),
):
    emp = db.execute(select(Employee).where(Employee.employee_code == employee_code, Employee.deleted_at.is_(None))).scalar_one_or_none()
    if not emp:
        raise HTTPException(status_code=404, detail="Contractor not found")
    prof = db.execute(select(ContractorProfile).where(ContractorProfile.employee_id == emp.id)).scalar_one_or_none()
    if not prof:
        raise HTTPException(status_code=404, detail="Contractor profile not found. Run reconcile first.")
    prev_end = prof.contract_end_date
    if prof.extension_status == "NONE" or prof.extension_status == "AWAITING_FIRST_DECISION":
        new_end = prev_end + timedelta(days=15)
        prof.contract_end_date = new_end
        prof.extension_status = "EXTENDED"
        prof.extended_end_date = new_end
        db.add(ContractorExtensionEvent(
            id=uuid.uuid4(),
            profile_id=prof.id,
            action="extend_15",
            previous_end_date=prev_end,
            new_end_date=new_end,
            days_added=15,
            reason=payload.reason,
            acted_by_user_id=current.id,
            acted_by_email=current.email,
            created_at=utcnow(),
        ))
    elif prof.extension_status in ("EXTENDED", "AWAITING_SECOND_DECISION"):
        if not payload.exceptional:
            raise HTTPException(status_code=400, detail="Second extension requires exceptional approval (set exceptional=true and provide days/reason).")
        days = payload.exceptionalDays or 15
        new_end = prev_end + timedelta(days=days)
        prof.contract_end_date = new_end
        prof.extension_status = "EXCEPTIONAL_EXTENDED"
        prof.exceptional_extension_days = days
        prof.exceptional_extension_reason = payload.reason
        prof.exceptional_extension_approved_by_user_id = current.id
        db.add(ContractorExtensionEvent(
            id=uuid.uuid4(),
            profile_id=prof.id,
            action="exceptional_extend",
            previous_end_date=prev_end,
            new_end_date=new_end,
            days_added=days,
            reason=payload.reason,
            acted_by_user_id=current.id,
            acted_by_email=current.email,
            created_at=utcnow(),
        ))
    else:
        raise HTTPException(status_code=400, detail="Contract cannot be extended in current state.")
    db.add(AuditLog(
        actor_user_id=current.id,
        actor_email=current.email,
        action=AuditAction.UPDATE,
        entity_type="contractor_extension",
        entity_id=str(prof.id),
        previous_values={"contract_end_date": prev_end.isoformat(), "extension_status": prof.extension_status},
        new_values={"contract_end_date": prof.contract_end_date.isoformat(), "extension_status": prof.extension_status},
        created_at=utcnow(),
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    ))
    touch_sync_state(db)
    db.commit()
    return {"data": {"contractEndDate": prof.contract_end_date.isoformat(), "extensionStatus": prof.extension_status}}


@router.post("/{employee_code}/do-not-extend")
def do_not_extend(
    employee_code: str,
    payload: DoNotExtendIn,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("employees.write")),
):
    emp = db.execute(select(Employee).where(Employee.employee_code == employee_code, Employee.deleted_at.is_(None))).scalar_one_or_none()
    if not emp:
        raise HTTPException(status_code=404, detail="Contractor not found")
    prof = db.execute(select(ContractorProfile).where(ContractorProfile.employee_id == emp.id)).scalar_one_or_none()
    if not prof:
        raise HTTPException(status_code=404, detail="Contractor profile not found.")
    prof.extension_status = "CLOSED"
    db.add(ContractorExtensionEvent(
        id=uuid.uuid4(),
        profile_id=prof.id,
        action="do_not_extend",
        previous_end_date=prof.contract_end_date,
        new_end_date=prof.contract_end_date,
        days_added=0,
        reason=payload.reason,
        acted_by_user_id=current.id,
        acted_by_email=current.email,
        created_at=utcnow(),
    ))
    db.add(AuditLog(
        actor_user_id=current.id,
        actor_email=current.email,
        action=AuditAction.UPDATE,
        entity_type="contractor_decision",
        entity_id=str(prof.id),
        new_values={"extension_status": "CLOSED", "reason": payload.reason},
        created_at=utcnow(),
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    ))
    touch_sync_state(db)
    db.commit()
    return {"data": {"extensionStatus": prof.extension_status}}


class CloseContractIn(BaseModel):
    lastWorkingDate: str
    contractClosureDate: str
    reasonCode: str
    reasonOtherComment: str | None = None
    reliableResource: bool = False
    rehireEligible: bool = False
    rehireRecommendation: str | None = None
    adminComments: str | None = None


@router.post("/{employee_code}/close")
def close_contract(
    employee_code: str,
    payload: CloseContractIn,
    request: Request,
    db: Session = Depends(get_db),
    current: CurrentUser = Depends(require_permissions("employees.write")),
):
    emp = db.execute(select(Employee).where(Employee.employee_code == employee_code, Employee.deleted_at.is_(None))).scalar_one_or_none()
    if not emp:
        raise HTTPException(status_code=404, detail="Contractor not found")
    if employee_has_exited(emp):
        raise HTTPException(status_code=400, detail="Contractor already inactive/closed")
    prof = db.execute(select(ContractorProfile).where(ContractorProfile.employee_id == emp.id)).scalar_one_or_none()
    if not prof:
        # create profile if missing
        start = emp.joined_on or date.today()
        prof = ContractorProfile(
            id=uuid.uuid4(),
            employee_id=emp.id,
            contract_start_date=start,
            contract_end_date=start + timedelta(days=60),
            initial_end_date=start + timedelta(days=60),
            extension_status="CLOSED",
        )
        db.add(prof)
        db.flush()
    # validate
    if payload.reasonCode == "OTHER" and not (payload.reasonOtherComment and payload.reasonOtherComment.strip()):
        raise HTTPException(status_code=400, detail="Additional comments required when reason is Other")
    try:
        lwd = date.fromisoformat(payload.lastWorkingDate)
        ccd = date.fromisoformat(payload.contractClosureDate)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid date format; use YYYY-MM-DD")
    # create/update closure
    closure = db.execute(select(ContractorClosure).where(ContractorClosure.profile_id == prof.id)).scalar_one_or_none()
    if not closure:
        closure = ContractorClosure(
            id=uuid.uuid4(),
            profile_id=prof.id,
            last_working_date=lwd,
            contract_closure_date=ccd,
            reason_code=payload.reasonCode,
            reason_other_comment=payload.reasonOtherComment,
            reliable_resource=payload.reliableResource,
            rehire_eligible=payload.rehireEligible,
            rehire_recommendation=payload.rehireRecommendation,
            admin_comments=payload.adminComments,
            closed_by_user_id=current.id,
            closed_by_email=current.email,
            created_at=utcnow(),
        )
        db.add(closure)
    else:
        closure.last_working_date = lwd
        closure.contract_closure_date = ccd
        closure.reason_code = payload.reasonCode
        closure.reason_other_comment = payload.reasonOtherComment
        closure.reliable_resource = payload.reliableResource
        closure.rehire_eligible = payload.rehireEligible
        closure.rehire_recommendation = payload.rehireRecommendation
        closure.admin_comments = payload.adminComments
        closure.closed_by_user_id = current.id
        closure.closed_by_email = current.email
    prof.extension_status = "CLOSED"
    prof.closed_at = utcnow()
    prof.closed_by_user_id = current.id
    prof.rehire_eligible = payload.rehireEligible
    prof.rehire_reliable = payload.reliableResource
    prof.rehire_recommendation = payload.rehireRecommendation
    prof.rehire_comments = payload.adminComments
    # mark employee exited
    from app.models.enums import EmployeeLifecycle
    emp.employment_status = EmployeeLifecycle.EXITED
    db.add(AuditLog(
        actor_user_id=current.id,
        actor_email=current.email,
        action=AuditAction.UPDATE,
        entity_type="contractor_close",
        entity_id=str(prof.id),
        new_values={"employee_status": "EXITED", "reason": payload.reasonCode, "rehire_eligible": payload.rehireEligible},
        created_at=utcnow(),
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    ))
    touch_sync_state(db)
    db.commit()
    return {"data": {"ok": True, "employeeStatus": "EXITED"}}
