from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.models import (
    Alert,
    AlertEvent,
    CapacityAssumption,
    Employee,
    EmployeeMovement,
    EmployeeProjectHistory,
    EmployeeSkill,
    NotificationSetting,
    NotificationSettingCategory,
    Project,
    ProjectAssignment,
)
from app.services.calculations import (
    DEFAULT_CAPACITY_ASSUMPTIONS,
    build_heatmap,
    compute_alerts,
    compute_capacity_plan,
    compute_project_metrics,
    compute_summary,
    designation_stats,
    is_critical_notice_expiry,
    notice_period_category_for_employee,
    is_notice_expiry_alert,
    notice_period_category,
    notice_days_remaining,
    filter_data,
    productivity_series,
    progress_series,
)
from app.services.date_utils import DATA_AS_OF_ISO, DATA_AS_OF_TIME
from app.services.employment import lifecycle_for_orm_employee
from app.services.workforce_dump_update import ensure_workforce_dump_stale_alert

WORK_TYPE_TO_UI = {
    "voice": "Voice",
    "non_voice": "Non-voice",
    "back_office": "Back office",
    "quality": "Quality",
    "data": "Data",
    "blended": "Blended",
}
EMPLOYMENT_TO_UI = {"FTE": "FTE", "CONTRACT": "Contract", "OTHER": "Other"}
EMPLOYMENT_FROM_UI = {"FTE": "FTE", "Contract": "CONTRACT", "Other": "OTHER"}
STATUS_FROM_LIFECYCLE = {
    "ACTIVE": "Allocated",  # overridden by assignment
}


def _dt(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.isoformat()


def _d(value) -> str | None:
    return value.isoformat() if value else None


def _f(value: Decimal | float | int | None, default: float = 0.0) -> float:
    if value is None:
        return default
    return float(value)


def _int_raw(value: str | None) -> int | None:
    """Parse a workbook volume string such as "1,200" into an integer."""
    if value is None:
        return None
    text = str(value).replace(",", "").strip()
    if not text:
        return None
    try:
        return int(float(text))
    except (TypeError, ValueError):
        return None


def serialize_project(p: Project) -> dict:
    planned_units = p.planned_production_units
    if planned_units is None:
        planned_units = _int_raw(p.planned_volume_raw)
    actual_units = p.actual_production_units
    if not actual_units:
        actual_units = _int_raw(p.ingested_volume_raw) or actual_units
    return {
        "id": p.legacy_id,
        "code": p.project_code,
        "name": p.name,
        "client": p.client.name if p.client else (p.client_name_raw or ""),
        "clientName": p.client.name if p.client else (p.client_name_raw or ""),
        "businessUnit": p.business_unit.name if p.business_unit else "",
        "workType": WORK_TYPE_TO_UI.get(p.work_type.value, p.work_type.value) if p.work_type else (p.work_type_raw or ""),
        "priority": p.priority.value if p.priority else "medium",
        "managerId": p.manager.employee_code if p.manager else "",
        "assistantManagerId": p.assistant_manager.employee_code if p.assistant_manager else "",
        "operationsManagerId": p.operations_manager.employee_code if p.operations_manager else "",
        "seniorManagerId": p.senior_manager.employee_code if p.senior_manager else "",
        "startDate": _d(p.start_date) or "",
        "endDate": _d(p.end_date) or "",
        "eta": _d(p.eta_date) or "",
        "phases": [
            {
                "id": ph.legacy_id or str(ph.id),
                "name": ph.phase_name.value,
                "startDate": _d(ph.start_date),
                "endDate": _d(ph.end_date),
                "status": ph.status.value,
            }
            for ph in sorted([x for x in p.phases if x.deleted_at is None], key=lambda x: x.sequence)
        ],
        "projectAHT": _f(p.project_aht_seconds),
        "actualAHT": _f(p.actual_aht_seconds),
        "plannedProduction": int(planned_units) if planned_units is not None else 0,
        "actualProduction": int(actual_units) if actual_units is not None else 0,
        "lastUpdated": _dt(p.last_updated_at),
        "milestones": [
            {
                "id": m.legacy_id or str(m.id),
                "name": m.name,
                "dueDate": _d(m.due_date),
                "status": m.status.value,
                "progress": _f(m.progress),
            }
            for m in sorted([x for x in p.milestones if x.deleted_at is None], key=lambda x: x.sequence)
        ],
        "tint": p.tint_hex or "#c8e7d3",
        # Workbook/source-preserved fields
        "sourceWorkbook": p.source_workbook,
        "sourceWorksheet": p.source_worksheet,
        "sourceRowNumber": p.source_row_number,
        "clientNameRaw": p.client_name_raw,
        "entityRaw": p.entity_raw,
        "projectTypeRaw": p.project_type_raw,
        "projectSubTypeRaw": p.project_sub_type_raw,
        "assetTypeRaw": p.asset_type_raw,
        "languageCountRaw": p.language_count_raw,
        "inhouseVendorRaw": p.inhouse_vendor_raw,
        "clientLeadRaw": p.client_lead_raw,
        "hdManagerRaw": p.hd_manager_raw,
        "projectCurrentStageRaw": p.project_current_stage_raw,
        "projectStatusRaw": p.project_status_raw,
        "ragRaw": p.rag_raw,
        "workTypeRaw": p.work_type_raw,
        "slaRaw": p.sla_raw,
        "rfiDateRaw": p.rfi_date_raw,
        "rfiDate": _d(p.rfi_date),
        "rfiClosureDateRaw": p.rfi_closure_date_raw,
        "rfiClosureDate": _d(p.rfi_closure_date),
        "pilotStartDateRaw": p.pilot_start_date_raw,
        "pilotStartDate": _d(p.pilot_start_date),
        "pilotEtaDateRaw": p.pilot_eta_date_raw,
        "pilotEtaDate": _d(p.pilot_eta_date),
        "pilotActualClosureDateRaw": p.pilot_actual_closure_date_raw,
        "pilotActualClosureDate": _d(p.pilot_actual_closure_date),
        "productionStartDateRaw": p.production_start_date_raw,
        "productionStartDate": _d(p.production_start_date),
        "productionEtaDateRaw": p.production_eta_date_raw,
        "productionEtaDate": _d(p.production_eta_date),
        "projectActualClosureDateRaw": p.project_actual_closure_date_raw,
        "projectActualClosureDate": _d(p.project_actual_closure_date),
        "currentHeadcountReportedRaw": p.current_headcount_reported_raw,
        "currentHeadcountReported": p.current_headcount_reported,
        "totalProjectVolumeRaw": p.total_project_volume_raw,
        "closedVolumeRaw": p.closed_volume_raw,
        "clientBacklogRaw": p.client_backlog_raw,
        "plannedVolumeRaw": p.planned_volume_raw,
        "ingestedVolumeRaw": p.ingested_volume_raw,
        "plannedVolumeMinutesRaw": p.planned_volume_minutes_raw,
        "ingestedVolumeMinutesRaw": p.ingested_volume_minutes_raw,
        "headcountRequiredRaw": p.headcount_required_raw,
        "headcountAllocatedRaw": p.headcount_allocated_raw,
        "averageAhtMinutesRaw": p.average_aht_minutes_raw,
        "ratePerTaskRaw": p.rate_per_task_raw,
        "billingRaw": p.billing_raw,
        "pilotDurationDaysRaw": p.pilot_duration_days_raw,
        "projectDurationDaysRaw": p.project_duration_days_raw,
        "projectCommentsRaw": p.project_comments_raw,
        "hdPocEmailRaw": p.hd_poc_email_raw,
        "vendorPocEmailRaw": p.vendor_poc_email_raw,
        "clientPocEmailRaw": p.client_poc_email_raw,
        "isDraftPipeline": bool(p.is_draft_pipeline),
        "lifecycleClassificationRaw": p.lifecycle_classification_raw,
        "lifecycleClassification": p.lifecycle_classification,
        "lifecycleStatus": p.lifecycle_status.value if p.lifecycle_status else None,
        "status": p.lifecycle_status.value if p.lifecycle_status else None,
        "needsReview": bool(p.needs_review),
        "reviewReason": p.review_reason,
        "rawSource": p.raw_source,
        "customFields": {
            value.column.key: value.value
            for value in p.register_values
            if value.column is not None
        },
    }


def serialize_employee(
    e: Employee,
    assignment: ProjectAssignment | None,
    last_movement: EmployeeMovement | None,
    manager_code: str | None,
) -> dict:
    allocation = _f(assignment.allocation_percent) if assignment else 0.0
    available = max(0.0, _f(e.weekly_capacity_hours) - (_f(e.weekly_capacity_hours) * allocation / 100))
    if e.employment_status.value == "ON_LEAVE":
        status = "On Leave"
    elif allocation <= 0:
        status = "Available"
    elif allocation < 100:
        status = "Partially Allocated"
    else:
        status = "Allocated"
    current_project_legacy = assignment.project.legacy_id if assignment and assignment.project else None
    prev_project_legacy = None
    if last_movement:
        if last_movement.previous_project and last_movement.previous_project.legacy_id:
            prev_project_legacy = last_movement.previous_project.legacy_id
    emp_type = EMPLOYMENT_TO_UI.get(e.employment_type.value, e.employment_type.value) if e.employment_type else (e.employment_category or "Other")
    # normalize employment category to FTE/Contract/Other
    cat = (e.employment_category or "").strip().lower()
    if cat == "permanent":
        emp_type = "FTE"
    elif cat == "freelancer":
        emp_type = "Contract"
    elif cat in ("ongoing", "internship"):
        emp_type = "Other"
    ops_sheet = (e.ops_sheet_status or "").strip()
    notice_raw = (e.notice_status or "").strip()
    notice_flag = None
    if notice_raw.lower() == "notice":
        notice_flag = "Notice"
    elif notice_raw.lower() == "not in notice":
        notice_flag = "Not in Notice"
    elif notice_raw.lower() == "permanent":
        notice_flag = "Permanent"  # preserve original classification
    elif notice_raw:
        notice_flag = notice_raw

    return {
        "id": e.employee_code,
        "employeeCode": e.employee_code,
        "name": e.full_name,
        "email": e.email,
        "designation": e.designation.name if e.designation else "",
        "employmentType": emp_type,
        "employmentCategory": e.employment_category or "",
        "currentProjectId": current_project_legacy,
        "previousProjectId": prev_project_legacy,
        "managerId": manager_code or (e.manager.employee_code if e.manager else ""),
        "allocationPercent": allocation,
        "weeklyCapacityHours": _f(e.weekly_capacity_hours),
        "availableCapacityHours": round(available, 2),
        "actualAHT": _f(e.actual_aht_seconds),
        "expectedAHT": _f(e.expected_aht_seconds),
        "productionProgress": _f(e.production_progress),
        "status": status,
        "employmentLifecycle": lifecycle_for_orm_employee(e),
        "joinedOn": _d(e.joined_on),
        "employmentEndDate": _d(e.employment_end_date),
        "workMode": e.work_mode,
        "sapStatus": e.sap_status,
        "language": e.language,
        "techLanguage": e.tech_language,
        "projectHistory": [
            {
                "slot": history.slot,
                "projectId": history.project.legacy_id if history.project else None,
                "projectName": history.project_name_snapshot,
            }
            for history in sorted(e.project_history, key=lambda item: item.slot)
        ],
        "lastMovementOn": _d(last_movement.effective_date) if last_movement else None,
        "location": e.location_name or (e.location.name if e.location else ""),
        "skills": [s.skill.name for s in e.skills if s.skill],
        **({"managerRole": e.manager_role.value} if e.manager_role else {}),
        "sourceSno": e.source_sno,
        "sourceEmployeeId": e.source_employee_id,
        "managerName": e.manager_name,
        "lob": e.lob,
        "officialEmail": e.official_email or e.email,
        "sourceStatus": e.source_status,
        "noticeStatus": e.notice_status,
        "noticeFlag": notice_flag,
        "operationalStatus": "Active" if ops_sheet.lower() == "active" else (ops_sheet or None),
        "firstLwd": _d(e.first_lwd),
        "secondLwd": _d(e.second_lwd),
        "thirdLwd": _d(e.third_lwd),
        "firstLwdRaw": e.first_lwd_raw,
        "secondLwdRaw": e.second_lwd_raw,
        "thirdLwdRaw": e.third_lwd_raw,
        "opsSheetStatus": e.ops_sheet_status,
        "comments": e.comments,
        "opsComments": e.ops_comments,
        "needsReview": bool(e.needs_review),
        "reviewReason": e.review_reason,
        "normalizedLocation": e.normalized_location or e.location_name or (e.location.name if e.location else ""),
        "sourceRowNumber": e.source_row_number,
    }


def serialize_assignment(a: ProjectAssignment) -> dict:
    return {
        "id": a.legacy_id or str(a.id),
        "projectId": a.project.legacy_id if a.project else str(a.project_id),
        "employeeId": a.employee.employee_code if a.employee else str(a.employee_id),
        "role": a.role_designation.name if a.role_designation else "",
        "allocationPercent": _f(a.allocation_percent),
        "startDate": _d(a.start_date),
        "endDate": _d(a.end_date),
        "employmentType": EMPLOYMENT_TO_UI.get(a.employment_type.value, a.employment_type.value),
    }


def serialize_movement(m: EmployeeMovement) -> dict:
    approver = m.approver.full_name if m.approver else "Operations"
    return {
        "id": m.legacy_id or str(m.id),
        "employeeId": m.employee.employee_code if m.employee else str(m.employee_id),
        "previousProjectId": m.previous_project.legacy_id if m.previous_project else None,
        "newProjectId": m.new_project.legacy_id if m.new_project else None,
        "previousDesignation": m.previous_designation.name if m.previous_designation else "",
        "newDesignation": m.new_designation.name if m.new_designation else "",
        "effectiveDate": _d(m.effective_date),
        "allocationBefore": _f(m.allocation_before),
        "allocationAfter": _f(m.allocation_after),
        "reason": m.reason,
        "approvedBy": approver,
        "type": m.movement_type.value,
    }


def serialize_alert(a: Alert, project_legacy: str, owner_name: str) -> dict:
    return {
        "id": a.legacy_id or a.alert_code,
        "audience": a.audience,
        "projectId": project_legacy,
        "severity": ("high" if a.severity.value == "critical" else a.severity.value),
        "category": a.category.value,
        "title": a.title,
        "description": a.description,
        "detectedAt": _dt(a.detected_at),
        "owner": owner_name,
        "metric": a.metric_text,
        "threshold": a.threshold_text,
        "recommendedAction": a.recommended_action,
        "status": a.status.value,
        "history": [
            {
                "id": h.legacy_id or str(h.id),
                "at": _dt(h.occurred_at),
                "actor": h.actor_label,
                "action": h.action,
                **({"note": h.note} if h.note else {}),
            }
            for h in a.history
        ],
    }


def get_notification_settings(db: Session) -> dict:
    row = db.get(NotificationSetting, 1)
    if not row:
        return DEFAULT_CAPACITY_ASSUMPTIONS and {  # fallback shouldn't happen
            "companyEmail": "ops-alerts@fallkm.tech",
            "enabledCategories": ["eta_risk", "headcount_shortage", "excess_capacity", "aht_threshold", "progress_behind", "utilization", "operational"],
            "minimumSeverity": "high",
            "frequency": "immediate",
            "escalationAfterMinutes": 30,
            "escalationRecipients": "",
            "includeProjectDetails": True,
            "sendCriticalImmediately": True,
            "quietHoursEnabled": True,
            "quietHoursStart": "22:00",
            "quietHoursEnd": "07:00",
        }
    cats = db.execute(select(NotificationSettingCategory.category).where(NotificationSettingCategory.setting_id == 1)).scalars().all()
    return {
        "companyEmail": row.company_email,
        "enabledCategories": [c.value for c in cats],
        "minimumSeverity": ("high" if row.minimum_severity.value == "critical" else row.minimum_severity.value),
        "frequency": row.frequency.value,
        "escalationAfterMinutes": row.escalation_after_minutes,
        "escalationRecipients": ", ".join(row.escalation_recipients or []),
        "includeProjectDetails": row.include_project_details,
        "sendCriticalImmediately": row.send_critical_immediately,
        "quietHoursEnabled": row.quiet_hours_enabled,
        "quietHoursStart": row.quiet_hours_start.strftime("%H:%M") if row.quiet_hours_start else "22:00",
        "quietHoursEnd": row.quiet_hours_end.strftime("%H:%M") if row.quiet_hours_end else "07:00",
    }


def get_assumptions(db: Session) -> dict:
    row = db.get(CapacityAssumption, 1)
    if not row:
        return dict(DEFAULT_CAPACITY_ASSUMPTIONS)
    return {
        "hoursPerDay": _f(row.hours_per_day),
        "targetUtilization": _f(row.target_utilization),
        "contractFteFactor": _f(row.contract_fte_factor),
        "addThreshold": _f(row.add_threshold),
        "reduceThreshold": _f(row.reduce_threshold),
        "ahtTolerance": _f(row.aht_tolerance),
    }


def _load_active_assignments(db: Session) -> dict[str, ProjectAssignment]:
    rows = db.execute(
        select(ProjectAssignment)
        .join(Employee, ProjectAssignment.employee_id == Employee.id)
        .options(joinedload(ProjectAssignment.project), joinedload(ProjectAssignment.employee), joinedload(ProjectAssignment.role_designation))
        .where(ProjectAssignment.deleted_at.is_(None), ProjectAssignment.end_date.is_(None), Employee.deleted_at.is_(None))
    ).scalars().all()
    # primary first
    by_emp: dict[str, ProjectAssignment] = {}
    for r in rows:
        key = str(r.employee_id)
        cur = by_emp.get(key)
        if cur is None or (r.is_primary and not cur.is_primary):
            by_emp[key] = r
    return by_emp


def _load_latest_movements(db: Session) -> dict[str, EmployeeMovement]:
    rows = db.execute(
        select(EmployeeMovement)
        .join(Employee, EmployeeMovement.employee_id == Employee.id)
        .options(
            joinedload(EmployeeMovement.previous_project),
            joinedload(EmployeeMovement.new_project),
            joinedload(EmployeeMovement.employee),
            joinedload(EmployeeMovement.approver),
        )
        .where(Employee.deleted_at.is_(None))
        .order_by(EmployeeMovement.employee_id, EmployeeMovement.effective_date.desc(), EmployeeMovement.created_at.desc())
    ).scalars().all()
    out: dict[str, EmployeeMovement] = {}
    for r in rows:
        k = str(r.employee_id)
        if k not in out:
            out[k] = r
    return out


def build_managers(db: Session, projects: list[dict]) -> list[dict]:
    managers = db.execute(
        select(Employee)
        .options(joinedload(Employee.designation))
        .where(Employee.deleted_at.is_(None), Employee.manager_role.is_not(None))
        .order_by(Employee.employee_code)
    ).scalars().all()
    out = []
    for i, m in enumerate(managers):
        project_ids = []
        for p in projects:
            if m.manager_role and m.manager_role.value == "SM":
                ok = True
            elif m.manager_role and m.manager_role.value == "PM":
                ok = p["managerId"] == m.employee_code
            elif m.manager_role and m.manager_role.value == "AM":
                ok = p["assistantManagerId"] == m.employee_code
            else:
                ok = p["operationsManagerId"] == m.employee_code
            if ok:
                project_ids.append(p["id"])
        out.append(
            {
                "id": f"mgr-{str(i+1).zfill(2)}",
                "employeeId": m.employee_code,
                "name": m.full_name,
                "role": m.manager_role.value if m.manager_role else "PM",
                "designation": m.designation.name if m.designation else "",
                "email": m.email,
                "projectIds": project_ids,
                "avatarTint": m.avatar_tint or "#c8e7d3",
            }
        )
    return out


def build_dashboard_model(db: Session, filters: dict | None = None, role: str | None = None) -> dict:
    filters = {
        "dateRange": "all",
        "projectId": "all",
        "designation": "all",
        "managerId": "all",
        "employmentType": "all",
        "search": "",
        **(filters or {}),
    }
    assumptions = get_assumptions(db)
    notification_settings = get_notification_settings(db)

    projects_rows = db.execute(
        select(Project)
        .options(
            joinedload(Project.client),
            joinedload(Project.business_unit),
            joinedload(Project.manager),
            joinedload(Project.assistant_manager),
            joinedload(Project.operations_manager),
            joinedload(Project.senior_manager),
            joinedload(Project.phases),
            joinedload(Project.milestones),
        )
        .where(
            Project.deleted_at.is_(None),
            Project.source_worksheet == "Active Projects",
            or_(
                Project.review_reason.is_(None),
                ~Project.review_reason.ilike("%action_item_or_note%"),
            ),
        )
        .order_by(Project.project_code)
    ).unique().scalars().all()

    employees_rows = db.execute(
        select(Employee)
        .options(joinedload(Employee.designation), joinedload(Employee.location), joinedload(Employee.manager), joinedload(Employee.skills).joinedload(EmployeeSkill.skill), joinedload(Employee.project_history).joinedload(EmployeeProjectHistory.project))
        .where(Employee.deleted_at.is_(None))
        .order_by(Employee.employee_code)
    ).unique().scalars().all()

    assignments_by_emp = _load_active_assignments(db)
    latest_movements = _load_latest_movements(db)

    all_projects = [serialize_project(p) for p in projects_rows]
    all_employees = []
    for e in employees_rows:
        a = assignments_by_emp.get(str(e.id))
        lm = latest_movements.get(str(e.id))
        all_employees.append(serialize_employee(e, a, lm, e.manager.employee_code if e.manager else None))

    filtered = filter_data(all_projects, all_employees, filters)
    projects = filtered["projects"]
    employees = filtered["employees"]
    project_ids = {p["id"] for p in projects}

    now = datetime.now(timezone(timedelta(hours=5, minutes=30)))
    as_of_time = now.isoformat(timespec="seconds")
    as_of_date = now.date().isoformat()

    all_metrics = [compute_project_metrics(p, all_employees, as_of_date, assumptions) for p in all_projects]
    metrics = [m for m in all_metrics if m["projectId"] in project_ids]
    all_plans = []
    plan_map = {}
    for m in all_metrics:
        p = next((x for x in all_projects if x["id"] == m["projectId"]), None)
        if not p:
            continue
        plan = compute_capacity_plan(p, m, as_of_date, assumptions)
        all_plans.append(plan)
        plan_map[p["id"]] = plan
    plans = [plan_map[m["projectId"]] for m in metrics if m["projectId"] in plan_map]

    # alerts from DB
    is_superuser = (role or "").upper() == "SUPERUSER"
    workforce_dump_stale_alert = None
    if is_superuser:
        # Single idempotent DB check; creates/reopens/resolves the stale alert
        # without duplicating rows. Never break a dashboard read on alert sync failure.
        try:
            workforce_dump_stale_alert = ensure_workforce_dump_stale_alert(db, role)
        except Exception:
            logging.getLogger(__name__).exception("Failed to sync Workforce Dump stale alert")
            db.rollback()
    alert_rows = db.execute(
        select(Alert)
        .options(joinedload(Alert.history))
        .where(Alert.deleted_at.is_(None))
        .order_by(Alert.detected_at.desc())
    ).unique().scalars().all()
    project_legacy_by_uuid = {str(p.id): p.legacy_id for p in projects_rows}
    owner_name_by_uuid = {str(e.id): e.full_name for e in employees_rows}
    all_alerts = []
    system_alerts: list[dict] = []
    for a in alert_rows:
        audience = getattr(a, "audience", None)
        owner = owner_name_by_uuid.get(str(a.owner_employee_id), "Operations") if a.owner_employee_id else "Operations"
        # Workforce Dump freshness is a Superuser-only system notification.
        # It must never appear in Contract Alerts, their counts, or exports.
        if audience == "SUPERUSER":
            if is_superuser:
                system_alerts.append(serialize_alert(a, "", owner))
            continue
        p_legacy = project_legacy_by_uuid.get(str(a.project_id)) if a.project_id else None
        if not p_legacy:
            continue
        all_alerts.append(serialize_alert(a, p_legacy, owner))
    alerts = [a for a in all_alerts if a["projectId"] in project_ids]

    # Ensure a just-synced stale alert is exposed to the bell even when the
    # preceding alert query was evaluated in an older snapshot.
    if is_superuser and workforce_dump_stale_alert is not None:
        stale_id = workforce_dump_stale_alert.legacy_id or workforce_dump_stale_alert.alert_code
        if not any(a.get("id") == stale_id for a in system_alerts):
            system_alerts.insert(0, serialize_alert(workforce_dump_stale_alert, "", "Operations"))

    # Computed notice-period alerts (deterministic, no DB rows).
    # Categories (mutually exclusive): 0-7 critical, 8-14 warning, 15+ normal (green / not critical).
    # Missing/invalid/past end dates and non-notice/exited employees are excluded.
    notice_alert_rows: list[dict] = []
    seen_notice_alerts: set[str] = set()
    for e in employees:
        category = notice_period_category_for_employee(e)
        if category not in {"critical", "warning", "normal"}:
            continue
        emp_code = str(e.get("employeeCode") or e.get("id") or "")
        if not emp_code or emp_code in seen_notice_alerts:
            continue
        seen_notice_alerts.add(emp_code)
        days = notice_days_remaining(e)
        end_date = e.get("employmentEndDate")
        proj_id = e.get("currentProjectId") or ""
        proj_name = next((p.get("name") for p in all_projects if p.get("id") == proj_id), None)
        if not proj_name:
            slots = e.get("projectSlots") or []
            slot1 = next((s.get("name") for s in slots if int(s.get("slot") or 0) == 1 and str(s.get("name") or "").strip()), None)
            proj_name = (
                slot1
                or str(e.get("lob") or "").strip()
                or str(e.get("projectName") or "").strip()
                or "Unassigned project"
            )
        days_label = "Due today" if days == 0 else f"{days} day{'s' if days != 1 else ''} left"
        if category == "critical":
            severity = "high"; title = "Notice Period High (0-7 days)"; threshold = "0-7 days remaining"; category_label = "High – Notice Ending Soon"
        elif category == "warning":
            severity = "medium"; title = "Notice Period Approaching (8-14 days)"; threshold = "8-14 days remaining"; category_label = "Notice Period Approaching"
        else:
            severity = "low"; title = "Notice Period – Sufficient Notice (15+ days)"; threshold = "15+ days remaining"; category_label = "Not High – Sufficient Notice Period"
        notice_alert_rows.append({
            "id": f"notice-expiry-{emp_code}",
            "projectId": proj_id,
            "severity": severity,
            "category": "operational",
            "title": title,
            "description": f"{e.get('name') or emp_code} (EMP ID: {e.get('sourceEmployeeId') or emp_code}, {proj_name}) has {days_label}. End Date: {end_date}. Manager: {e.get('managerName') or '—'}.",
            "detectedAt": as_of_time,
            "owner": e.get("managerName") or "Operations",
            "metric": days_label,
            "threshold": threshold,
            "recommendedAction": "Review handover and exit/extension plan before the notice end date." if category != "normal" else "Monitor; notice period is sufficient. Plan handover in due course.",
            "status": "open",
            "history": [],
            "sourceType": "notice_expiry",
            "noticeCategory": category,
            "noticeCategoryLabel": category_label,
            "employeeId": emp_code,
            "employeeName": e.get("name"),
            "employeeDisplayId": e.get("sourceEmployeeId") or emp_code,
            "managerName": e.get("managerName"),
            "projectName": proj_name,
            "endDate": end_date,
            "daysRemaining": days,
            "critical": category == "critical",
            "employee": {
                "empId": e.get("sourceEmployeeId") or emp_code,
                "name": e.get("name"),
                "managerName": e.get("managerName"),
                "currentProject": proj_name,
                "role": e.get("employmentCategory"),
                "officialEmail": e.get("officialEmail") or e.get("email"),
                "designation": e.get("designation"),
                "workMode": e.get("workMode"),
                "workLocation": e.get("location") or e.get("normalizedLocation"),
                "startDate": e.get("joinedOn"),
                "endDate": e.get("employmentEndDate"),
                "sapStatus": e.get("sapStatus") or e.get("noticeStatus"),
                "firstLwd": e.get("firstLwd"),
                "secondLwd": e.get("secondLwd"),
                "thirdLwd": e.get("thirdLwd"),
                "project1": next((s.get("name") for s in (e.get("projectSlots") or []) if int(s.get("slot") or 0) == 1), None),
                "project2": next((s.get("name") for s in (e.get("projectSlots") or []) if int(s.get("slot") or 0) == 2), None),
                "project3": next((s.get("name") for s in (e.get("projectSlots") or []) if int(s.get("slot") or 0) == 3), None),
                "project4": next((s.get("name") for s in (e.get("projectSlots") or []) if int(s.get("slot") or 0) == 4), None),
                "project5": next((s.get("name") for s in (e.get("projectSlots") or []) if int(s.get("slot") or 0) == 5), None),
                "language": e.get("language") or e.get("techLanguage"),
                "opsComments": e.get("opsComments"),
            },
        })
    # Most urgent first (fewest days remaining).
    notice_alert_rows.sort(key=lambda a: (a.get("daysRemaining") if a.get("daysRemaining") is not None else 9999, str(a.get("employeeName") or "")))
    for notice_alert in reversed(notice_alert_rows):
        all_alerts.insert(0, notice_alert)
        alerts.insert(0, notice_alert)

    movement_rows = db.execute(
        select(EmployeeMovement)
        .join(Employee, EmployeeMovement.employee_id == Employee.id)
        .options(
            joinedload(EmployeeMovement.employee),
            joinedload(EmployeeMovement.previous_project),
            joinedload(EmployeeMovement.new_project),
            joinedload(EmployeeMovement.previous_designation),
            joinedload(EmployeeMovement.new_designation),
            joinedload(EmployeeMovement.approver),
        )
        .where(Employee.deleted_at.is_(None))
        .order_by(EmployeeMovement.effective_date.desc())
    ).scalars().all()
    all_movements = [serialize_movement(m) for m in movement_rows]
    movements = [
        m for m in all_movements
        if (m.get("newProjectId") in project_ids) or (m.get("previousProjectId") in project_ids)
    ]

    assignment_rows = db.execute(
        select(ProjectAssignment)
        .join(Employee, ProjectAssignment.employee_id == Employee.id)
        .options(joinedload(ProjectAssignment.employee), joinedload(ProjectAssignment.project), joinedload(ProjectAssignment.role_designation))
        .where(ProjectAssignment.deleted_at.is_(None), Employee.deleted_at.is_(None))
    ).scalars().all()
    all_assignments = [serialize_assignment(a) for a in assignment_rows]
    assignments = [a for a in all_assignments if a["projectId"] in project_ids]

    managers = build_managers(db, all_projects)

    summary = compute_summary(projects, employees, metrics, assumptions)

    return {
        "asOf": as_of_time,
        "asOfDate": as_of_date,
        "filters": filters,
        "projects": projects,
        "allProjects": all_projects,
        "employees": employees,
        "allEmployees": all_employees,
        "assignments": assignments,
        "managers": managers,
        "movements": movements,
        "alerts": alerts,
        "systemAlerts": system_alerts,
        "metrics": metrics,
        "allMetrics": all_metrics,
        "plans": plans,
        "summary": summary,
        "notificationSettings": notification_settings,
        "assumptions": assumptions,
        "generatedAt": as_of_time,
    }
