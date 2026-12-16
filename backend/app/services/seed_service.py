from __future__ import annotations

import uuid
from datetime import datetime, time, timezone
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.core.time import utcnow
from app.models import (
    Alert,
    AlertEvent,
    AppUser,
    BusinessUnit,
    CapacityAssumption,
    Client,
    Designation,
    Employee,
    EmployeeMovement,
    EmployeeSkill,
    Location,
    NotificationSetting,
    NotificationSettingCategory,
    Permission,
    Project,
    ProjectAssignment,
    ProjectDailyMetric,
    ProjectMilestone,
    ProjectPhase,
    ReportDefinition,
    ReportDefinitionFormat,
    RolePermission,
    Skill,
    UserPermissionOverride,
)
from app.models.enums import (
    AlertCategory,
    AlertSeverity,
    AlertStatus,
    AppRole,
    AuditAction,
    EmployeeLifecycle,
    EmploymentType,
    ManagerRole,
    MilestoneStatus,
    MovementType,
    NotificationFrequency,
    PhaseName,
    Priority,
    ProjectLifecycle,
    ReportCategory,
    ReportFormat,
    WorkType,
)
from app.services import calculations
from app.services.date_utils import DATA_AS_OF_ISO, DATA_AS_OF_TIME
from app.services.demo_data import (
    DEFAULT_CAPACITY_ASSUMPTIONS,
    DEFAULT_NOTIFICATION_SETTINGS,
    LOCATIONS,
    SKILLS,
    create_base_snapshot,
)

NS = uuid.UUID("7c9e6679-7425-40de-944b-e07fc1f90ae7")


def uid(key: str) -> uuid.UUID:
    return uuid.uuid5(NS, key)


def seed_if_empty(db: Session, superuser_email: str, superuser_password: str) -> None:
    # Seed only for a fresh database. Skip when core data already exists to avoid
    # duplicate-key conflicts on partially populated environments.
    if db.execute(select(Employee.id).limit(1)).first():
        return
    if db.execute(select(AppUser.id).limit(1)).first():
        return
    if (
        db.execute(select(BusinessUnit.id).limit(1)).first()
        or db.execute(select(Client.id).limit(1)).first()
        or db.execute(select(Designation.id).limit(1)).first()
        or db.execute(select(Location.id).limit(1)).first()
    ):
        return

    snapshot = create_base_snapshot()
    # compute alerts using same engine for seeded state
    projects = snapshot["projects"]
    employees = snapshot["employees"]
    all_metrics = [calculations.compute_project_metrics(p, employees, DATA_AS_OF_ISO, DEFAULT_CAPACITY_ASSUMPTIONS) for p in projects]
    all_plans = [calculations.compute_capacity_plan(p, m, DATA_AS_OF_ISO, DEFAULT_CAPACITY_ASSUMPTIONS) for p, m in zip(projects, all_metrics)]
    seeded_alerts = calculations.compute_alerts(projects, all_metrics, all_plans, DATA_AS_OF_ISO, employees)
    snapshot["alerts"] = seeded_alerts

    # reference data
    designations = {}
    for i, name in enumerate([
        "Analyst","Senior Analyst","Team Lead","QA Specialist","Trainer","Project Manager","AM","OM","SM"
    ], start=1):
        d = Designation(id=i, name=name, level=i, is_leadership=name in {"Project Manager","AM","OM","SM","Team Lead"}, sort_order=i)
        db.add(d)
        designations[name] = d

    locations = {}
    for i, name in enumerate(LOCATIONS, start=1):
        loc = Location(id=i, name=name)
        db.add(loc)
        locations[name] = loc

    skills = {}
    all_skill_names = sorted({s for arr in SKILLS.values() for s in arr})
    for i, name in enumerate(all_skill_names, start=1):
        sk = Skill(id=i, name=name)
        db.add(sk)
        skills[name] = sk

    clients = {}
    for i, name in enumerate(sorted({p["client"] for p in projects}), start=1):
        c = Client(id=i, name=name, is_active=True)
        db.add(c)
        clients[name] = c

    bus = {}
    for i, name in enumerate(sorted({p["businessUnit"] for p in projects}), start=1):
        b = BusinessUnit(id=i, name=name, is_active=True)
        db.add(b)
        bus[name] = b

    db.flush()

    # permissions
    perm_keys = [
        ("employees.read","Read employees","employees",False),("employees.write","Write employees","employees",False),("employees.delete","Delete employees","employees",True),
        ("employees.import","Import employees","employees",True),("employees.export","Export employees","employees",False),
        ("projects.read","Read projects","projects",False),("projects.write","Write projects","projects",False),("projects.delete","Delete projects","projects",True),
        ("projects.import","Import projects","projects",True),("projects.export","Export projects","projects",False),
        ("assignments.read","Read assignments","assignments",False),("assignments.write","Write assignments","assignments",False),("assignments.delete","Delete assignments","assignments",True),
        ("movements.read","Read movements","movements",False),("movements.write","Write movements","movements",False),
        ("alerts.read","Read alerts","alerts",False),("alerts.write","Write alerts","alerts",False),
        ("capacity.read","Read capacity","capacity",False),("capacity.write","Write capacity","capacity",False),
        ("productivity.read","Read productivity","productivity",False),
        ("reports.read","Read reports","reports",False),("reports.export","Export reports","reports",False),
        ("settings.read","Read settings","settings",False),("settings.write","Write settings","settings",False),
        ("users.read","Read users","users",True),("users.write","Write users","users",True),
        ("audit.read","Read audit","audit",True),("audit.export","Export audit","audit",True),
        ("imports.read","Read imports","imports",False),("imports.write","Write imports","imports",False),
        ("exports.run","Run exports","exports",False),
        ("evaluations.read","Read employment lifecycle evaluations","evaluations",False),
        ("evaluations.write","Submit employment lifecycle evaluations","evaluations",False),
        ("evaluations.admin","Administer all employment lifecycle evaluations","evaluations",True),
    ]
    for key, desc, cat, sensitive in perm_keys:
        db.add(Permission(key=key, description=desc, category=cat, is_sensitive=sensitive))

    admin_defaults = [k for k,_,_,_ in perm_keys if not k.startswith("users.") and not k.startswith("audit.")]
    viewer_defaults = [k for k,_,_,_ in perm_keys if k.endswith(".read") or k == "reports.export" or k == "exports.run" or k.endswith(".export")]
    # superuser bypasses; add all for cleanliness
    for k,_,_,_ in perm_keys:
        db.add(RolePermission(role=AppRole.SUPERUSER, permission_key=k))
    for k in admin_defaults:
        db.add(RolePermission(role=AppRole.ADMIN, permission_key=k))
    for k in set(viewer_defaults):
        db.add(RolePermission(role=AppRole.VIEWER, permission_key=k))

    db.flush()

    # employees
    emp_by_code = {}
    for e in snapshot["employees"]:
        emp = Employee(
            id=uid(f"emp:{e['id']}"),
            employee_code=e["id"],
            full_name=e["name"],
            email=e["email"].lower(),
            designation_id=designations[e["designation"]].id,
            employment_type=EmploymentType[e["employmentType"].upper().replace("-", "_")],
            manager_id=None,  # set after
            manager_role=ManagerRole[e["managerRole"]] if e.get("managerRole") else None,
            location_id=locations.get(e.get("location", "Bengaluru"), locations["Bengaluru"]).id,
            joined_on=datetime.fromisoformat(e["joinedOn"]).date(),
            weekly_capacity_hours=Decimal(str(e.get("weeklyCapacityHours", 40))),
            expected_aht_seconds=Decimal(str(e.get("expectedAHT", 0))),
            actual_aht_seconds=Decimal(str(e.get("actualAHT", 0))),
            production_progress=Decimal(str(e.get("productionProgress", 0))),
            employment_status=EmployeeLifecycle.ACTIVE,
            avatar_tint="#c8e7d3",
        )
        db.add(emp)
        emp_by_code[e["id"]] = emp
    db.flush()

    for e in snapshot["employees"]:
        emp = emp_by_code[e["id"]]
        mgr = emp_by_code.get(e.get("managerId"))
        emp.manager_id = mgr.id if mgr and mgr.id != emp.id else None
        for sname in e.get("skills", []):
            if sname in skills:
                db.add(EmployeeSkill(employee_id=emp.id, skill_id=skills[sname].id))

    db.flush()

    # projects
    proj_by_legacy = {}
    for p in snapshot["projects"]:
        proj = Project(
            id=uid(f"prj:{p['id']}"),
            legacy_id=p["id"],
            project_code=p["code"],
            name=p["name"],
            client_id=clients[p["client"]].id,
            business_unit_id=bus[p["businessUnit"]].id,
            work_type=WorkType(p["workType"].lower().replace("-", "_").replace(" ", "_")),
            priority=Priority(p["priority"]),
            lifecycle_status=ProjectLifecycle.ACTIVE,
            manager_employee_id=emp_by_code[p["managerId"]].id,
            assistant_manager_employee_id=emp_by_code[p["assistantManagerId"]].id,
            operations_manager_employee_id=emp_by_code[p["operationsManagerId"]].id,
            senior_manager_employee_id=emp_by_code[p["seniorManagerId"]].id,
            start_date=datetime.fromisoformat(p["startDate"]).date(),
            end_date=datetime.fromisoformat(p["endDate"]).date(),
            eta_date=datetime.fromisoformat(p["eta"]).date(),
            project_aht_seconds=Decimal(str(p["projectAHT"])),
            actual_aht_seconds=Decimal(str(p["actualAHT"])),
            planned_production_units=int(p["plannedProduction"]),
            actual_production_units=int(p["actualProduction"]),
            last_updated_at=datetime.fromisoformat(p["lastUpdated"]),
            tint_hex=p.get("tint"),
        )
        db.add(proj)
        proj_by_legacy[p["id"]] = proj
    db.flush()

    for p in snapshot["projects"]:
        proj = proj_by_legacy[p["id"]]
        for i, ph in enumerate(p.get("phases", []), start=1):
            db.add(ProjectPhase(
                id=uid(f"phase:{ph['id']}"),
                legacy_id=ph["id"],
                project_id=proj.id,
                phase_name=PhaseName(ph["name"]),
                start_date=datetime.fromisoformat(ph["startDate"]).date(),
                end_date=datetime.fromisoformat(ph["endDate"]).date(),
                status=MilestoneStatus(ph["status"]),
                sequence=i,
            ))
        for i, ms in enumerate(p.get("milestones", []), start=1):
            db.add(ProjectMilestone(
                id=uid(f"ms:{ms['id']}"),
                legacy_id=ms["id"],
                project_id=proj.id,
                name=ms["name"],
                due_date=datetime.fromisoformat(ms["dueDate"]).date(),
                status=MilestoneStatus(ms["status"]),
                progress=Decimal(str(ms["progress"])),
                sequence=i,
            ))
    db.flush()

    # assignments
    for a in snapshot["assignments"]:
        proj = proj_by_legacy.get(a["projectId"])
        emp = emp_by_code.get(a["employeeId"])
        if not proj or not emp:
            continue
        db.add(ProjectAssignment(
            id=uid(f"asg:{a['id']}"),
            legacy_id=a["id"],
            project_id=proj.id,
            employee_id=emp.id,
            role_designation_id=designations[a["role"]].id,
            allocation_percent=Decimal(str(a["allocationPercent"])),
            start_date=datetime.fromisoformat(a["startDate"]).date(),
            end_date=datetime.fromisoformat(a["endDate"]).date() if a.get("endDate") else None,
            employment_type=EmploymentType[a["employmentType"].upper().replace("-", "_")],
            is_primary=True,
        ))

    # movements
    for m in snapshot["movements"]:
        emp = emp_by_code.get(m["employeeId"])
        if not emp:
            continue
        prev_proj = proj_by_legacy.get(m.get("previousProjectId")) if m.get("previousProjectId") else None
        new_proj = proj_by_legacy.get(m.get("newProjectId")) if m.get("newProjectId") else None
        approver = next((e for code, e in emp_by_code.items() if e.full_name == m.get("approvedBy")), None)
        db.add(EmployeeMovement(
            id=uid(f"mov:{m['id']}"),
            legacy_id=m["id"],
            employee_id=emp.id,
            movement_type=MovementType(m["type"]),
            previous_project_id=prev_proj.id if prev_proj else None,
            new_project_id=new_proj.id if new_proj else None,
            previous_designation_id=designations[m["previousDesignation"]].id,
            new_designation_id=designations[m["newDesignation"]].id,
            effective_date=datetime.fromisoformat(m["effectiveDate"]).date(),
            allocation_before=Decimal(str(m["allocationBefore"])),
            allocation_after=Decimal(str(m["allocationAfter"])),
            reason=m["reason"],
            approved_by_employee_id=approver.id if approver else None,
            created_at=utcnow(),
        ))

    db.flush()

    # alerts
    for a in snapshot["alerts"]:
        proj = proj_by_legacy.get(a["projectId"])
        if not proj:
            continue
        owner = next((e for e in emp_by_code.values() if e.full_name == a.get("owner")), None)
        detected = datetime.fromisoformat(a["detectedAt"])
        alert = Alert(
            id=uid(f"alert:{a['id']}"),
            legacy_id=a["id"],
            alert_code=a["id"],
            project_id=proj.id,
            severity=AlertSeverity(a["severity"]),
            category=AlertCategory(a["category"]),
            title=a["title"],
            description=a["description"],
            detected_at=detected,
            owner_employee_id=owner.id if owner else None,
            metric_text=a["metric"],
            threshold_text=a["threshold"],
            recommended_action=a["recommendedAction"],
            status=AlertStatus(a["status"]),
            source="signal_engine",
            first_seen_at=detected,
            last_seen_at=detected,
            resolved_at=datetime.fromisoformat(a["history"][-1]["at"]) if a["status"] == "resolved" else None,
        )
        db.add(alert)
        db.flush()
        for i, h in enumerate(a.get("history", []), start=1):
            db.add(AlertEvent(
                id=uid(f"alevt:{a['id']}:{i}"),
                legacy_id=h.get("id"),
                alert_id=alert.id,
                occurred_at=datetime.fromisoformat(h["at"]),
                actor_label=h.get("actor", "System"),
                action=h.get("action", "Event"),
                note=h.get("note"),
                created_at=utcnow(),
            ))

    # settings
    ns = DEFAULT_NOTIFICATION_SETTINGS
    setting = NotificationSetting(
        id=1,
        company_email=ns["companyEmail"],
        minimum_severity=AlertSeverity(ns["minimumSeverity"]),
        frequency=NotificationFrequency(ns["frequency"]),
        escalation_after_minutes=ns["escalationAfterMinutes"],
        escalation_recipients=[x.strip() for x in ns["escalationRecipients"].split(",") if x.strip()],
        include_project_details=ns["includeProjectDetails"],
        send_critical_immediately=ns["sendCriticalImmediately"],
        quiet_hours_enabled=ns["quietHoursEnabled"],
        quiet_hours_start=time.fromisoformat(ns["quietHoursStart"]),
        quiet_hours_end=time.fromisoformat(ns["quietHoursEnd"]),
    )
    db.add(setting)
    for cat in ns["enabledCategories"]:
        db.add(NotificationSettingCategory(setting_id=1, category=AlertCategory(cat)))

    ca = DEFAULT_CAPACITY_ASSUMPTIONS
    db.add(CapacityAssumption(
        id=1,
        hours_per_day=Decimal(str(ca["hoursPerDay"])),
        target_utilization=Decimal(str(ca["targetUtilization"])),
        contract_fte_factor=Decimal(str(ca["contractFteFactor"])),
        add_threshold=Decimal(str(ca["addThreshold"])),
        reduce_threshold=Decimal(str(ca["reduceThreshold"])),
        aht_tolerance=Decimal(str(ca["ahtTolerance"])),
    ))

    # report definitions
    report_defs = [
        ("delivery-portfolio-register","Portfolio delivery register","delivery","Delivery Operations"),
        ("eta-risk-watchlist","ETA risk watchlist","delivery","Delivery Operations"),
        ("workforce-roster","Workforce allocation roster","workforce","Workforce Planning"),
        ("employee-movement-log","Employee movement audit","workforce","HR Operations"),
        ("capacity-plan-pack","Capacity planning pack","capacity","Capacity Planning"),
        ("productivity-aht-variance","Project AHT variance","productivity","Quality & Productivity"),
        ("employee-aht-variance","Employee AHT variance","productivity","Quality & Productivity"),
        ("alerts-governance-register","Alert & governance register","governance","Operations Control"),
        ("cross-portfolio-summary","Cross-portfolio executive summary","governance","Executive Office"),
    ]
    for i, (rid, title, cat, owner) in enumerate(report_defs, start=1):
        db.add(ReportDefinition(id=rid, title=title, description=title, category=ReportCategory(cat), owner=owner, preview_columns=[], is_active=True, sort_order=i))
        for fmt in [ReportFormat.CSV, ReportFormat.PDF, ReportFormat.XLSX]:
            db.add(ReportDefinitionFormat(report_id=rid, format=fmt))

    # superuser
    su_email = superuser_email.lower()
    su_emp = emp_by_code.get("FKL-001")
    su = AppUser(
        id=uid(f"user:{su_email}"),
        email=su_email,
        password_hash=hash_password(superuser_password),
        full_name="Ananya Rao",
        role=AppRole.SUPERUSER,
        employee_id=su_emp.id if su_emp else None,
        is_active=True,
        must_change_password=False,
    )
    db.add(su)

    db.commit()
