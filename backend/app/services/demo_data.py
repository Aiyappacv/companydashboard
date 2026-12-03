from __future__ import annotations

from copy import deepcopy

from app.services.date_utils import DATA_AS_OF_ISO, DATA_AS_OF_TIME, add_days, diff_days

COMPANY = {
    "name": "FALLKM TECH LLP",
    "shortName": "FALLKM",
    "tagline": "Operations Command",
    "location": "Bengaluru · Pune · Kochi",
    "website": "fallkm.tech",
}

DEFAULT_CAPACITY_ASSUMPTIONS = {
    "hoursPerDay": 8,
    "targetUtilization": 0.85,
    "contractFteFactor": 0.85,
    "addThreshold": 1.2,
    "reduceThreshold": 1.2,
    "ahtTolerance": 0.08,
}

DEFAULT_NOTIFICATION_SETTINGS = {
    "companyEmail": "ops-alerts@fallkm.tech",
    "enabledCategories": [
        "eta_risk",
        "headcount_shortage",
        "excess_capacity",
        "aht_threshold",
        "progress_behind",
        "utilization",
        "operational",
    ],
    "minimumSeverity": "high",
    "frequency": "immediate",
    "escalationAfterMinutes": 30,
    "escalationRecipients": "ananya.rao@fallkm.tech, rahul.desai@fallkm.tech",
    "includeProjectDetails": True,
    "sendCriticalImmediately": True,
    "quietHoursEnabled": True,
    "quietHoursStart": "22:00",
    "quietHoursEnd": "07:00",
}

LEADERSHIP = [
    {"id": "FKL-001", "name": "Ananya Rao", "role": "PM", "designation": "Project Manager", "tint": "#c8e7d3"},
    {"id": "FKL-002", "name": "Kabir Menon", "role": "PM", "designation": "Project Manager", "tint": "#f3ddb7"},
    {"id": "FKL-003", "name": "Nisha Verma", "role": "PM", "designation": "Project Manager", "tint": "#d6ddf6"},
    {"id": "FKL-004", "name": "Vikram Shah", "role": "AM", "designation": "AM", "tint": "#f4cdc9"},
    {"id": "FKL-005", "name": "Pooja Nair", "role": "AM", "designation": "AM", "tint": "#d8ecdf"},
    {"id": "FKL-006", "name": "Meera Iyer", "role": "OM", "designation": "OM", "tint": "#ead9f4"},
    {"id": "FKL-007", "name": "Arjun Kulkarni", "role": "OM", "designation": "OM", "tint": "#cfe9ef"},
    {"id": "FKL-008", "name": "Rahul Desai", "role": "SM", "designation": "SM", "tint": "#e8e3cd"},
]

FIRST_NAMES = [
    "Aarav","Aditi","Aisha","Arjun","Bhavna","Chaitanya","Devika","Dhruv",
    "Esha","Farhan","Gauri","Harish","Ishita","Jatin","Kavya","Karan",
    "Leela","Madhav","Meghna","Naveen","Nikita","Omkar","Pallavi","Pranav",
    "Priya","Rohan","Riya","Sahil","Sakshi","Sameer","Shreya","Siddharth",
    "Sneha","Tanvi","Tarun","Uma","Varun","Vedika","Yash","Zoya",
]
SURNAME_BANKS = [
    ["Sharma","Patel","Rao","Menon","Nair","Iyer","Reddy","Gupta","Joshi","Mehta"],
    ["Kulkarni","Desai","Bhat","Pillai","Verma","Agarwal","Singh","Kapoor","Shah","Ghosh"],
    ["Banerjee","Chatterjee","Mukherjee","Das","Sen","Bose","Dutta","Roy","Mitra","Chandra"],
]
PROJECT_TINTS = ["#c8e7d3", "#f3ddb7", "#d6ddf6", "#f4cdc9"]
LOCATIONS = ["Bengaluru", "Pune", "Kochi", "Hyderabad", "Remote"]
SKILLS = {
    "Analyst": ["Customer handling", "CRM", "Process adherence"],
    "Senior Analyst": ["Complex queries", "Coaching", "CRM"],
    "Team Lead": ["Team management", "SLA governance", "Coaching"],
    "QA Specialist": ["Quality audit", "Root cause", "Calibration"],
    "Trainer": ["Training delivery", "Knowledge base", "Coaching"],
    "Project Manager": ["Delivery governance", "Client management", "P&L"],
    "AM": ["Operations", "Capacity planning", "SLA"],
    "OM": ["Workforce planning", "Governance", "Client relations"],
    "SM": ["Portfolio strategy", "Executive governance", "Risk"],
}

PROJECT_SEEDS = [
    {"id":"prj-1042","code":"FKL-1042","name":"Customer Support — Tier 1","client":"Northwind Retail","businessUnit":"Customer Experience","workType":"Voice","priority":"high","managerId":"FKL-001","assistantManagerId":"FKL-004","operationsManagerId":"FKL-006","seniorManagerId":"FKL-008","startDate":"2026-06-01","endDate":"2027-03-31","eta":"2027-03-28","projectAHT":420,"actualAHT":432,"plannedProduction":180000,"actualProduction":112000,"lastUpdated":"2026-12-02T08:15:00+05:30","staffing":{"fte":11,"contract":4},"milestones":[{"name":"Wave 1 go-live","dueDate":"2026-07-15","status":"complete","progress":1},{"name":"Seasonal ramp","dueDate":"2026-10-15","status":"complete","progress":1},{"name":"Quality audit","dueDate":"2026-12-15","status":"in_progress","progress":0.65},{"name":"Contract close","dueDate":"2027-03-28","status":"pending","progress":0}]},
    {"id":"prj-1043","code":"FKL-1043","name":"Claims Processing — Wave 2","client":"Meridian Insurance","businessUnit":"Insurance Operations","workType":"Non-voice","priority":"high","managerId":"FKL-002","assistantManagerId":"FKL-005","operationsManagerId":"FKL-006","seniorManagerId":"FKL-008","startDate":"2026-09-01","endDate":"2027-02-28","eta":"2027-03-18","projectAHT":540,"actualAHT":611,"plannedProduction":96000,"actualProduction":45600,"lastUpdated":"2026-12-01T19:40:00+05:30","staffing":{"fte":8,"contract":4},"milestones":[{"name":"Process mapping","dueDate":"2026-09-30","status":"complete","progress":1},{"name":"Pilot batch","dueDate":"2026-11-15","status":"missed","progress":0.82},{"name":"Scale-up","dueDate":"2027-01-15","status":"pending","progress":0},{"name":"Final reconciliation","dueDate":"2027-03-10","status":"pending","progress":0}]},
    {"id":"prj-1044","code":"FKL-1044","name":"KYC Backlog Clearance","client":"Aster Bank","businessUnit":"Financial Services","workType":"Back office","priority":"high","managerId":"FKL-003","assistantManagerId":"FKL-005","operationsManagerId":"FKL-006","seniorManagerId":"FKL-008","startDate":"2026-07-15","endDate":"2026-12-31","eta":"2027-01-22","projectAHT":360,"actualAHT":418,"plannedProduction":72000,"actualProduction":49680,"lastUpdated":"2026-11-19T11:05:00+05:30","staffing":{"fte":5,"contract":3},"milestones":[{"name":"Backlog triage","dueDate":"2026-08-15","status":"complete","progress":1},{"name":"50% clearance","dueDate":"2026-10-31","status":"complete","progress":1},{"name":"100% clearance","dueDate":"2026-12-20","status":"in_progress","progress":0.69},{"name":"QA sign-off","dueDate":"2027-01-20","status":"pending","progress":0}]},
    {"id":"prj-1045","code":"FKL-1045","name":"Order Management Support","client":"Northwind Retail","businessUnit":"Customer Experience","workType":"Blended","priority":"medium","managerId":"FKL-001","assistantManagerId":"FKL-004","operationsManagerId":"FKL-007","seniorManagerId":"FKL-008","startDate":"2026-05-15","endDate":"2027-05-14","eta":"2027-05-12","projectAHT":300,"actualAHT":294,"plannedProduction":150000,"actualProduction":84000,"lastUpdated":"2026-12-02T07:50:00+05:30","staffing":{"fte":7,"contract":2},"milestones":[{"name":"Peak readiness","dueDate":"2026-08-30","status":"complete","progress":1},{"name":"Festive surge cover","dueDate":"2026-11-10","status":"complete","progress":1},{"name":"Post-peak stabilisation","dueDate":"2027-01-31","status":"in_progress","progress":0.4},{"name":"Renewal review","dueDate":"2027-04-15","status":"pending","progress":0}]},
    {"id":"prj-1046","code":"FKL-1046","name":"Policy Renewals 2027","client":"Meridian Insurance","businessUnit":"Insurance Operations","workType":"Voice","priority":"medium","managerId":"FKL-002","assistantManagerId":"FKL-005","operationsManagerId":"FKL-007","seniorManagerId":"FKL-008","startDate":"2026-10-01","endDate":"2027-05-31","eta":"2027-05-28","projectAHT":480,"actualAHT":523,"plannedProduction":84000,"actualProduction":21840,"lastUpdated":"2026-12-01T16:20:00+05:30","staffing":{"fte":6,"contract":3},"milestones":[{"name":"Campaign design","dueDate":"2026-10-20","status":"complete","progress":1},{"name":"First renewal wave","dueDate":"2026-11-30","status":"in_progress","progress":0.72},{"name":"Second wave","dueDate":"2027-02-15","status":"pending","progress":0},{"name":"Campaign close","dueDate":"2027-05-05","status":"pending","progress":0}]},
    {"id":"prj-1047","code":"FKL-1047","name":"Voice Support — Bilingual","client":"Aster Bank","businessUnit":"Financial Services","workType":"Voice","priority":"high","managerId":"FKL-003","assistantManagerId":"FKL-005","operationsManagerId":"FKL-006","seniorManagerId":"FKL-008","startDate":"2026-04-01","endDate":"2026-12-20","eta":"2027-02-05","projectAHT":450,"actualAHT":531,"plannedProduction":120000,"actualProduction":92400,"lastUpdated":"2026-11-28T10:10:00+05:30","staffing":{"fte":5,"contract":3},"milestones":[{"name":"Bilingual certification","dueDate":"2026-05-15","status":"complete","progress":1},{"name":"Ramp to 120 seats","dueDate":"2026-09-01","status":"complete","progress":1},{"name":"Peak season cover","dueDate":"2026-12-15","status":"missed","progress":0.78},{"name":"Wind-down","dueDate":"2027-01-31","status":"pending","progress":0}]},
    {"id":"prj-1048","code":"FKL-1048","name":"Data Annotation Pilot","client":"Lumen AI Labs","businessUnit":"Data Services","workType":"Data","priority":"medium","managerId":"FKL-001","assistantManagerId":"FKL-004","operationsManagerId":"FKL-007","seniorManagerId":"FKL-008","startDate":"2026-10-15","endDate":"2027-02-15","eta":"2027-02-08","projectAHT":240,"actualAHT":232,"plannedProduction":60000,"actualProduction":24600,"lastUpdated":"2026-12-02T06:45:00+05:30","staffing":{"fte":5,"contract":2},"milestones":[{"name":"Annotation guidelines","dueDate":"2026-10-30","status":"complete","progress":1},{"name":"Pilot batch 1","dueDate":"2026-11-25","status":"complete","progress":1},{"name":"Quality calibration","dueDate":"2027-01-10","status":"in_progress","progress":0.35},{"name":"Final handover","dueDate":"2027-02-08","status":"pending","progress":0}]},
    {"id":"prj-1049","code":"FKL-1049","name":"Invoice Reconciliation","client":"LedgerWorks","businessUnit":"Finance Operations","workType":"Back office","priority":"low","managerId":"FKL-002","assistantManagerId":"FKL-005","operationsManagerId":"FKL-007","seniorManagerId":"FKL-008","startDate":"2026-08-01","endDate":"2027-01-31","eta":"2027-02-02","projectAHT":330,"actualAHT":341,"plannedProduction":66000,"actualProduction":44880,"lastUpdated":"2026-12-01T21:30:00+05:30","staffing":{"fte":5,"contract":2},"milestones":[{"name":"Ledger mapping","dueDate":"2026-08-25","status":"complete","progress":1},{"name":"Exception backlog","dueDate":"2026-10-30","status":"complete","progress":1},{"name":"Month-end close","dueDate":"2026-12-31","status":"in_progress","progress":0.72},{"name":"Final reconciliation","dueDate":"2027-01-24","status":"pending","progress":0}]},
    {"id":"prj-1050","code":"FKL-1050","name":"Returns & Refunds Desk","client":"Northwind Retail","businessUnit":"Customer Experience","workType":"Non-voice","priority":"medium","managerId":"FKL-003","assistantManagerId":"FKL-004","operationsManagerId":"FKL-007","seniorManagerId":"FKL-008","startDate":"2026-06-15","endDate":"2027-02-28","eta":"2027-03-15","projectAHT":390,"actualAHT":429,"plannedProduction":90000,"actualProduction":54900,"lastUpdated":"2026-11-30T15:00:00+05:30","staffing":{"fte":6,"contract":2},"milestones":[{"name":"Returns workflow live","dueDate":"2026-07-20","status":"complete","progress":1},{"name":"Refund automation","dueDate":"2026-10-10","status":"complete","progress":1},{"name":"Peak returns cover","dueDate":"2026-12-20","status":"in_progress","progress":0.61},{"name":"Season close","dueDate":"2027-03-10","status":"pending","progress":0}]},
    {"id":"prj-1051","code":"FKL-1051","name":"Chatbot QA & Tagging","client":"Lumen AI Labs","businessUnit":"Data Services","workType":"Quality","priority":"low","managerId":"FKL-003","assistantManagerId":"FKL-005","operationsManagerId":"FKL-007","seniorManagerId":"FKL-008","startDate":"2026-09-15","endDate":"2027-03-31","eta":"2027-03-15","projectAHT":210,"actualAHT":205,"plannedProduction":48000,"actualProduction":21120,"lastUpdated":"2026-12-02T09:05:00+05:30","staffing":{"fte":3,"contract":2},"milestones":[{"name":"Taxonomy v1","dueDate":"2026-10-05","status":"complete","progress":1},{"name":"Tagging pilot","dueDate":"2026-11-20","status":"complete","progress":1},{"name":"QA calibration","dueDate":"2027-01-20","status":"in_progress","progress":0.45},{"name":"Model handover","dueDate":"2027-03-06","status":"pending","progress":0}]},
]


PHASE_WINDOWS = [
    {"name": "feasibility", "to": 0.12},
    {"name": "pilot", "to": 0.32},
    {"name": "production", "to": 0.9},
    {"name": "rework", "to": 1},
]


def make_name(index: int) -> str:
    first = FIRST_NAMES[index % len(FIRST_NAMES)]
    bank = SURNAME_BANKS[(index // len(FIRST_NAMES)) % len(SURNAME_BANKS)]
    surname = bank[index % len(bank)]
    return f"{first} {surname}"


def email_for(name: str) -> str:
    return f"{name.lower().replace(' ', '.')}@fallkm.tech"


def build_phases(seed: dict) -> list[dict]:
    total_days = max(1, diff_days(seed["startDate"], seed["endDate"]))
    cursor = seed["startDate"]
    phases = []
    for window in PHASE_WINDOWS:
        start_date = cursor
        if window["to"] == 1:
            end_date = seed["endDate"]
        else:
            end_date = add_days(seed["startDate"], max(1, round(total_days * window["to"])))
        cursor = add_days(end_date, 1)
        if end_date < DATA_AS_OF_ISO:
            status = "complete"
        elif start_date <= DATA_AS_OF_ISO:
            status = "in_progress"
        else:
            status = "pending"
        phases.append(
            {
                "id": f"{seed['id']}-phase-{window['name']}",
                "name": window["name"],
                "startDate": start_date,
                "endDate": end_date,
                "status": status,
            }
        )
    return phases


def build_projects() -> list[dict]:
    projects = []
    for index, seed in enumerate(PROJECT_SEEDS):
        projects.append(
            {
                "id": seed["id"],
                "code": seed["code"],
                "name": seed["name"],
                "client": seed["client"],
                "businessUnit": seed["businessUnit"],
                "workType": seed["workType"],
                "priority": seed["priority"],
                "managerId": seed["managerId"],
                "assistantManagerId": seed["assistantManagerId"],
                "operationsManagerId": seed["operationsManagerId"],
                "seniorManagerId": seed["seniorManagerId"],
                "startDate": seed["startDate"],
                "endDate": seed["endDate"],
                "eta": seed["eta"],
                "phases": build_phases(seed),
                "projectAHT": seed["projectAHT"],
                "actualAHT": seed["actualAHT"],
                "plannedProduction": seed["plannedProduction"],
                "actualProduction": seed["actualProduction"],
                "lastUpdated": seed["lastUpdated"],
                "milestones": [
                    {
                        "id": f"{seed['id']}-ms-{mi + 1}",
                        "name": m["name"],
                        "dueDate": m["dueDate"],
                        "status": m["status"],
                        "progress": m["progress"],
                    }
                    for mi, m in enumerate(seed["milestones"])
                ],
                "tint": PROJECT_TINTS[index % len(PROJECT_TINTS)],
            }
        )
    return projects


def designation_for(index: int, team_size: int) -> str:
    if index == 0:
        return "Team Lead"
    if index == 1:
        return "QA Specialist"
    if index == 2 and team_size >= 7:
        return "Trainer"
    if index % 4 == 0:
        return "Senior Analyst"
    return "Analyst"


def allocation_for(index: int) -> int:
    if index == 0:
        return 100
    if index % 11 == 9:
        return 60
    if index % 7 == 5:
        return 80
    return 100


def build_employees(projects: list[dict]) -> list[dict]:
    employees = []
    for index, leader in enumerate(LEADERSHIP):
        employees.append(
            {
                "id": leader["id"],
                "name": leader["name"],
                "email": email_for(leader["name"]),
                "designation": leader["designation"],
                "employmentType": "FTE",
                "currentProjectId": None,
                "previousProjectId": None,
                "managerId": "FKL-008",
                "allocationPercent": 100,
                "weeklyCapacityHours": 40,
                "availableCapacityHours": 0,
                "actualAHT": 0,
                "expectedAHT": 0,
                "productionProgress": 0,
                "status": "Allocated",
                "joinedOn": f"20{18 + (index % 5)}-0{(index % 8) + 1}-{str((index % 24) + 4).zfill(2)}",
                "lastMovementOn": None,
                "location": LOCATIONS[index % len(LOCATIONS)],
                "skills": SKILLS.get(leader["designation"], []),
                "managerRole": leader["role"],
            }
        )

    employee_index = 0
    for project_index, project in enumerate(projects):
        seed = PROJECT_SEEDS[project_index]
        team_size = seed["staffing"]["fte"] + seed["staffing"]["contract"]
        total_production = project["plannedProduction"]
        for member in range(team_size):
            employment_type = "FTE" if member < seed["staffing"]["fte"] else "Contract"
            designation = designation_for(member, team_size)
            allocation = allocation_for(member + project_index)
            employee_number = 9 + employee_index
            emp_id = f"FKL-{str(employee_number).zfill(3)}"
            name = make_name(employee_index)
            aht_wave = 0.94 + (((member * 3 + project_index * 2) % 9) * 0.015)
            progress_wave = 0.94 + (((member + project_index) % 5) * 0.022)
            employees.append(
                {
                    "id": emp_id,
                    "name": name,
                    "email": email_for(name),
                    "designation": designation,
                    "employmentType": employment_type,
                    "currentProjectId": project["id"],
                    "previousProjectId": None,
                    "managerId": project["managerId"],
                    "allocationPercent": allocation,
                    "weeklyCapacityHours": 40,
                    "availableCapacityHours": ((100 - allocation) / 100) * 40,
                    "actualAHT": round(project["actualAHT"] * aht_wave),
                    "expectedAHT": project["projectAHT"],
                    "productionProgress": min(0.99, (project["actualProduction"] / total_production) * progress_wave),
                    "status": "Allocated" if allocation == 100 else "Partially Allocated",
                    "joinedOn": f"20{24 + (member % 2)}-0{(member % 9) + 1}-{str(((member * 3) % 24) + 4).zfill(2)}",
                    "lastMovementOn": None,
                    "location": LOCATIONS[(member + project_index) % len(LOCATIONS)],
                    "skills": SKILLS.get(designation, []),
                }
            )
            employee_index += 1

    bench_types = ["FTE"] * 5 + ["Contract"] * 3
    for bench_index, employment_type in enumerate(bench_types):
        employee_number = 9 + employee_index
        emp_id = f"FKL-{str(employee_number).zfill(3)}"
        name = make_name(employee_index)
        designation = "Senior Analyst" if bench_index == 0 else "Team Lead" if bench_index == 1 else "Analyst"
        employees.append(
            {
                "id": emp_id,
                "name": name,
                "email": email_for(name),
                "designation": designation,
                "employmentType": employment_type,
                "currentProjectId": None,
                "previousProjectId": "prj-1047" if bench_index == 0 else "prj-1044" if bench_index == 1 else None,
                "managerId": "FKL-008",
                "allocationPercent": 0,
                "weeklyCapacityHours": 40,
                "availableCapacityHours": 40,
                "actualAHT": 508 if bench_index == 0 else 401 if bench_index == 1 else 442,
                "expectedAHT": 450 if bench_index == 0 else 360 if bench_index == 1 else 420,
                "productionProgress": 0,
                "status": "Available",
                "joinedOn": f"2025-0{(bench_index % 8) + 1}-1{bench_index % 9}",
                "lastMovementOn": "2026-11-26" if bench_index == 0 else "2026-11-15" if bench_index == 1 else None,
                "location": LOCATIONS[bench_index % len(LOCATIONS)],
                "skills": SKILLS.get(designation, []),
            }
        )
        employee_index += 1

    return employees


def build_assignments(employees: list[dict], projects: list[dict]) -> list[dict]:
    project_map = {p["id"]: p for p in projects}
    assignments = []
    for e in employees:
        if e.get("currentProjectId") and not e.get("managerRole"):
            p = project_map.get(e["currentProjectId"], {})
            assignments.append(
                {
                    "id": f"asg-{e['id']}",
                    "projectId": e["currentProjectId"],
                    "employeeId": e["id"],
                    "role": e["designation"],
                    "allocationPercent": e["allocationPercent"],
                    "startDate": p.get("startDate", DATA_AS_OF_ISO),
                    "endDate": p.get("endDate"),
                    "employmentType": e["employmentType"],
                }
            )
    return assignments


MOVEMENT_SEEDS = [
    {"newProjectId":"prj-1042","previousProjectId":"prj-1044","effectiveDate":"2026-08-13","reason":"Pod rebalanced after renewal start date moved; Tier-1 volume ahead of plan.","approvedBy":"Ananya Rao","type":"allocation_change","allocationBefore":80,"allocationAfter":100},
    {"newProjectId":"prj-1042","previousProjectId":"prj-1050","effectiveDate":"2026-10-06","reason":"Peak-season coverage for the retail account; six-week deployment.","approvedBy":"Ananya Rao","type":"transfer","allocationBefore":100,"allocationAfter":100},
    {"newProjectId":"prj-1043","previousProjectId":"prj-1047","effectiveDate":"2026-11-24","reason":"Claims surge support; bilingual queue volumes stabilised.","approvedBy":"Kabir Menon","type":"transfer","allocationBefore":80,"allocationAfter":100},
    {"newProjectId":"prj-1043","previousProjectId":"prj-1049","effectiveDate":"2026-11-10","reason":"Skill match: prior insurance claims processing experience.","approvedBy":"Kabir Menon","type":"transfer","allocationBefore":100,"allocationAfter":100},
    {"newProjectId":"prj-1044","previousProjectId":"prj-1047","effectiveDate":"2026-09-15","reason":"Backlog clearance pod formed to recover the KYC schedule.","approvedBy":"Nisha Verma","type":"transfer","allocationBefore":100,"allocationAfter":100},
    {"newProjectId":"prj-1045","previousProjectId":"prj-1049","effectiveDate":"2026-10-01","reason":"Order desk expansion for the festive trading period.","approvedBy":"Ananya Rao","type":"transfer","allocationBefore":100,"allocationAfter":100},
    {"newProjectId":"prj-1046","previousProjectId":"prj-1051","effectiveDate":"2026-11-02","reason":"Promoted to Team Lead and moved to the renewals pod.","approvedBy":"Kabir Menon","type":"promotion","allocationBefore":100,"allocationAfter":100,"previousDesignation":"Senior Analyst","newDesignation":"Team Lead"},
    {"newProjectId":"prj-1047","previousProjectId":"prj-1050","effectiveDate":"2026-10-20","reason":"Bilingual coverage gap on the Spanish queue.","approvedBy":"Nisha Verma","type":"transfer","allocationBefore":80,"allocationAfter":100},
    {"newProjectId":"prj-1048","previousProjectId":"prj-1051","effectiveDate":"2026-11-28","reason":"Annotation pilot scale-up; QA calibration ownership.","approvedBy":"Ananya Rao","type":"allocation_change","allocationBefore":60,"allocationAfter":100},
    {"newProjectId":"prj-1049","previousProjectId":"prj-1046","effectiveDate":"2026-10-12","reason":"Renewals wave deferred; redeployed to invoice reconciliation.","approvedBy":"Kabir Menon","type":"transfer","allocationBefore":100,"allocationAfter":80},
    {"newProjectId":"prj-1050","previousProjectId":"prj-1047","effectiveDate":"2026-09-28","reason":"Released from bilingual queue after automation of refund triage.","approvedBy":"Nisha Verma","type":"transfer","allocationBefore":100,"allocationAfter":100},
    {"newProjectId":"prj-1051","previousProjectId":"prj-1048","effectiveDate":"2026-11-20","reason":"Internal move to QA tagging after taxonomy certification.","approvedBy":"Ananya Rao","type":"transfer","allocationBefore":100,"allocationAfter":100},
    {"newProjectId":"prj-1045","previousProjectId":"prj-1044","effectiveDate":"2026-11-06","reason":"KYC backlog stabilised; redeployed to the order management desk.","approvedBy":"Ananya Rao","type":"transfer","allocationBefore":100,"allocationAfter":100},
    {"newProjectId":"prj-1043","previousProjectId":"prj-1042","effectiveDate":"2026-12-01","reason":"Temporary claims escalation cover for the month-end peak.","approvedBy":"Kabir Menon","type":"transfer","allocationBefore":100,"allocationAfter":100},
]


def build_movements(employees: list[dict]) -> dict:
    next_employees = deepcopy(employees)
    used = set()
    movements = []
    by_project: dict[str, list[dict]] = {}
    for e in next_employees:
        if not e.get("currentProjectId") or e.get("managerRole"):
            continue
        by_project.setdefault(e["currentProjectId"], []).append(e)

    for index, seed in enumerate(MOVEMENT_SEEDS):
        pool = by_project.get(seed["newProjectId"], []) if seed.get("newProjectId") else []
        employee = None
        for candidate in reversed(pool):
            if candidate["id"] not in used:
                employee = candidate
                break
        if not employee:
            continue
        used.add(employee["id"])
        target = next((c for c in next_employees if c["id"] == employee["id"]), None)
        if not target:
            continue
        previous_designation = seed.get("previousDesignation") or target["designation"]
        if seed.get("newDesignation"):
            target["designation"] = seed["newDesignation"]
        target["previousProjectId"] = seed.get("previousProjectId")
        target["allocationPercent"] = seed["allocationAfter"]
        target["status"] = "Allocated" if seed["allocationAfter"] == 100 else "Partially Allocated"
        target["availableCapacityHours"] = ((100 - seed["allocationAfter"]) / 100) * 40
        target["lastMovementOn"] = seed["effectiveDate"]
        movements.append(
            {
                "id": f"mov-{str(index + 1).zfill(3)}",
                "employeeId": employee["id"],
                "previousProjectId": seed.get("previousProjectId"),
                "newProjectId": seed.get("newProjectId"),
                "previousDesignation": previous_designation,
                "newDesignation": seed.get("newDesignation") or target["designation"],
                "effectiveDate": seed["effectiveDate"],
                "allocationBefore": seed["allocationBefore"],
                "allocationAfter": seed["allocationAfter"],
                "reason": seed["reason"],
                "approvedBy": seed["approvedBy"],
                "type": seed["type"],
            }
        )

    bench = [e for e in next_employees if e.get("status") == "Available"]
    for i, employee in enumerate(bench[:2]):
        previous_project_id = employee.get("previousProjectId")
        if not previous_project_id:
            continue
        employee["lastMovementOn"] = "2026-11-26" if i == 0 else "2026-11-15"
        employee["availableCapacityHours"] = 40
        employee["allocationPercent"] = 0
        movements.append(
            {
                "id": f"mov-bench-{i + 1}",
                "employeeId": employee["id"],
                "previousProjectId": previous_project_id,
                "newProjectId": None,
                "previousDesignation": employee["designation"],
                "newDesignation": employee["designation"],
                "effectiveDate": employee["lastMovementOn"],
                "allocationBefore": 100,
                "allocationAfter": 0,
                "reason": "Project wind-down; released to bench for redeployment." if i == 0 else "Backlog pod right-sized; released to bench for redeployment.",
                "approvedBy": "Nisha Verma",
                "type": "release",
            }
        )

    movements.sort(key=lambda m: m["effectiveDate"], reverse=True)
    return {"movements": movements, "employees": next_employees}


def build_managers(projects: list[dict]) -> list[dict]:
    managers = []
    for index, leader in enumerate(LEADERSHIP):
        project_ids = []
        for p in projects:
            if leader["role"] == "SM":
                ok = True
            elif leader["role"] == "PM":
                ok = p["managerId"] == leader["id"]
            elif leader["role"] == "AM":
                ok = p["assistantManagerId"] == leader["id"]
            else:
                ok = p["operationsManagerId"] == leader["id"]
            if ok:
                project_ids.append(p["id"])
        managers.append(
            {
                "id": f"mgr-{str(index + 1).zfill(2)}",
                "employeeId": leader["id"],
                "name": leader["name"],
                "role": leader["role"],
                "designation": leader["designation"],
                "email": email_for(leader["name"]),
                "projectIds": project_ids,
                "avatarTint": leader["tint"],
            }
        )
    return managers


def create_base_snapshot() -> dict:
    projects = build_projects()
    employees = build_employees(projects)
    managers = build_managers(projects)
    movement_result = build_movements(employees)
    final_assignments = build_assignments(movement_result["employees"], projects)
    for a in final_assignments:
        moved = next((m for m in movement_result["movements"] if m["employeeId"] == a["employeeId"]), None)
        if moved:
            a["allocationPercent"] = moved["allocationAfter"]
    return {
        "asOf": DATA_AS_OF_TIME,
        "projects": projects,
        "employees": movement_result["employees"],
        "assignments": final_assignments,
        "managers": managers,
        "movements": movement_result["movements"],
        "alerts": [],
        "notificationSettings": deepcopy(DEFAULT_NOTIFICATION_SETTINGS),
    }
