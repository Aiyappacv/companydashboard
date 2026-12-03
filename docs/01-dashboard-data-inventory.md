# FALLKM Operations Command — Dashboard Data Inventory

**Status:** Phase 1 checkpoint. No database migrations or backend code have been created.
**Snapshot audited:** `2026-12-02` (`DATA_AS_OF_ISO`, `DATA_AS_OF_TIME`)
**Frontend source of truth audited:** `src/types/index.ts`, `src/lib/data/demo.ts`, `src/lib/calculations/index.ts`, `src/lib/services/mock.ts`, every route under `src/app/(dashboard)`, and the shared dashboard components.

---

## 1. Scope and principles

The database must reproduce the current dashboard before it improves it. The implementation therefore keeps:

- The existing routes, navigation, page hierarchy, layout, cards, tables, drawers, charts, filters, labels, colours, animation, and responsive behaviour.
- The existing calculations for progress, variance, RAG, ETA, AHT, utilisation, capacity, recommendations, and alerts.
- The current demo snapshot as seed data so the first authenticated load looks like the current dashboard.
- Only the data layer and mutation paths change: demo/local state becomes PostgreSQL + FastAPI, with server-enforced authentication and authorisation.

Two categories of data are distinguished throughout this document:

1. **Operational records** — employees, projects, assignments, movements, alerts, settings, reports, imports, users, audit logs. These must be persisted and transactional.
2. **Presentation state** — open drawers, table sort/page, chart granularity, hover state, theme selection, Fernly playground state. These stay client-side unless explicitly listed as a persisted preference.

---

## 2. Current data flow

```text
createBaseSnapshot()                   src/lib/data/demo.ts
  ├─ 10 projects + 4 phases + 4 milestones each
  ├─ 104 employees (8 leadership, 88 production, 8 bench)
  ├─ project assignments
  ├─ 16 movement events
  ├─ 8 manager scopes
  └─ default notification settings
        ↓
buildDashboardModel(filters)           src/lib/services/mock.ts
  ├─ filterData()
  ├─ computeProjectMetrics()
  ├─ computeCapacityPlan()
  ├─ computeAlerts()
  ├─ computeSummary()
  └─ returns DashboardModel
        ↓
DashboardProvider                      src/components/providers/dashboard-provider.tsx
  ├─ filters + alert overrides + notification settings in React state
  └─ exposes model, lookups, alert mutations, email preview
        ↓
All dashboard routes and drawers
```

The target flow replaces `createBaseSnapshot()`/`buildDashboardModel()` with API reads, and alert/settings mutations with API writes. The derived-model shape can be kept as an API response contract so page code changes are limited to fetching and mutation calls.

---

## 3. Route inventory

| Route | Page | Primary data | Current mutations | Exports |
|---|---|---|---|---|
| `/` | Overview | summary KPIs, project metrics, capacity plans, progress/productivity series, risk projects, critical alerts | none | portfolio snapshot CSV |
| `/projects` | Project register + timeline | projects, metrics, plans, phases, milestones, managers, team | none (drawer only) | projects CSV |
| `/employees` | Employee directory | employees, current project, manager, allocation, AHT | none (drawer only) | directory CSV |
| `/workforce` | Workforce analytics | employees, designation stats, employment groups, movements, contract assumptions | none | workforce CSV, movements CSV |
| `/capacity` | Capacity planning | plans, metrics, projects, capacity assumptions, what-if simulation | none (simulation is local) | capacity plan CSV |
| `/productivity` | Productivity analytics | summary AHT, series, project AHT, employee heatmap, designation stats | none | AHT pack CSV |
| `/alerts` | Alerts & issues | alerts, alert history, projects, managers, notification settings, email preview | acknowledge, assign, resolve, reopen, update notification routing | filtered alerts CSV |
| `/reports` | Reports | 9 report packs built from live model, board pack, report definitions | none | CSV per report, browser print |
| `/settings` | Settings | notification settings, capacity assumptions, dataset snapshot, theme, active filters | save/discard/reset notification settings, theme choice, local JSON export | settings CSV, settings JSON, dataset JSON |
| `/fernly` | Fernly workspace | self-contained task/milestone/activity demo, component props | toggle task, filter/view, component props | none |

---

## 4. Global shell and cross-page state

### 4.1 Top bar and filters

| UI control / value | Current source | Persistence requirement |
|---|---|---|
| Date range preset (`30d`, `90d`, `qtr`, `ytd`, `all`) | `DashboardFilters.dateRange` | Session/client only; not used by current calculations |
| Project filter | `DashboardFilters.projectId` | Session/client only |
| Designation filter | `DashboardFilters.designation` | Session/client only |
| Manager filter | `DashboardFilters.managerId` | Session/client only |
| Employment type filter (`FTE`, `Contract`) | `DashboardFilters.employmentType` | Session/client only |
| Global search | `DashboardFilters.search` | Session/client only |
| Active filter count | derived from filters | derived |
| Current user name, role, email, employee ID | `CURRENT_USER` constant | **Persist in `app_users` and expose `/auth/me`** |
| Open alert badge | `openAlerts.length` | derived from `alerts` |
| Theme (light/dark/system) | `next-themes` local storage | Optional `user_preferences`, client theme remains authoritative |
| Demo badge / as-of date | `DEMO_SNAPSHOT.asOf`, `DATA_AS_OF_ISO` | Replace with server snapshot metadata / latest update timestamp |
| Notification bell preview | notification settings + selected alert | derived |

### 4.2 Identity and access

The dashboard currently has no login screen or server-side authorisation. `CURRENT_USER` is a hard-coded project manager.

Required identity records:

- User ID, email, password hash, display name, role, active status, last login.
- Link to an employee record where the user is also a workforce member.
- Role: `SUPERUSER`, `ADMIN`, `VIEWER`.
- Per-user admin permission grants/denials.
- Refresh session records for JWT rotation and revocation.

---

## 5. Page-by-page data inventory

### 5.1 Overview `/`

**KPI cards (10)**

| Label | Displayed value | Derived inputs |
|---|---|---|
| Active projects | count of projects where actual production < planned production | projects |
| Total workforce | employee count in scope | employees |
| FTE headcount | count of FTE employees | employees.employmentType |
| Contract headcount | count of contract employees | employees.employmentType |
| Overall utilisation | total allocation % ÷ (employee count × 100) | employees.allocationPercent |
| Projects on track | count of RAG `on_track` | project metrics |
| Projects at risk | count of RAG `at_risk` | project metrics |
| Delayed projects | count of RAG `delayed`; critical signal count in hint | project metrics, alerts |
| Production progress | actual ÷ planned units; delta vs plan at current point | projects, progress series |
| Capacity available | available hours ÷ (40 × contract FTE factor); net capacity gap | employees, capacity plans |

**Charts and panels**

- Overall utilisation KPI sparkline from productivity series utilisation.
- Production progress KPI sparkline from progress series actual %.
- Progress vs plan chart with weekly/monthly/quarterly toggle.
- Workforce mix donut: FTE vs Contract.
- Capacity coverage chart: required vs allocated weighted FTE by project.
- Productivity vs capacity chart with weekly/monthly/quarterly toggle.
- Signal scene built from open alerts (`buildSignalNodes`).
- Project health table/panel: project, RAG, progress, variance, forecast, headcount, utilisation, capacity gap.
- Attention list: non-on-track projects sorted by schedule variance, plus critical open alerts.

**Export:** portfolio snapshot CSV, one row per project metric.

### 5.2 Projects `/projects`

**Header counters:** on track, at risk, delayed, as-of date, percentage within tolerance.

**Register columns**

| Column | Source |
|---|---|
| Project | `project.code`, `project.name`, `project.client` |
| Status | derived RAG badge |
| Progress | actual progress vs planned progress |
| Variance | schedule variance in points |
| ETA / forecast | committed ETA, projected completion, delay days |
| Team | FTE headcount, contract headcount, total headcount |
| AHT | actual AHT vs planned AHT |
| Util. | weighted utilisation |
| Open | drawer action |

**Register interactions**

- Search, RAG filter, priority filter, sort, pagination.
- Table/timeline view switch.
- Expandable lifecycle phase rows under each project: feasibility, pilot, production, rework with dates and status.
- Open project drawer.

**Project drawer fields**

- Code, RAG, priority, last updated.
- Name, client, business unit, work type.
- Progress, planned progress, variance, forecast ETA, delay days, AHT, AHT variance, staffing, utilisation.
- ETA tracking rail (start, ETA, projected completion, milestones).
- Risk indicators: ETA forecast, AHT above plan, schedule variance, missed milestones, no production staffing.
- Capacity recommendation: required FTE, allocated FTE, confidence, rationale, remaining effort, productive days, deficit/surplus hours.
- Milestones: name, due date, status, progress.
- Delivery team: members, locations, weighted FTE.
- Management line: PM, AM, OM, SM.
- Signals on this project.
- Export milestones CSV.

**Project data fields**

`id, code, name, client, businessUnit, workType, priority, managerId, assistantManagerId, operationsManagerId, seniorManagerId, startDate, endDate, eta, phases[], projectAHT, actualAHT, plannedProduction, actualProduction, lastUpdated, milestones[], tint`

**Phase fields**

`id, name (feasibility|pilot|production|rework), startDate, endDate, status (complete|in_progress|pending|missed)`

**Milestone fields**

`id, name, dueDate, status, progress`

**Export columns**

`code, project, client, business_unit, work_type, priority, manager, rag, planned_progress, actual_progress, variance, eta, project_start, project_end, feasibility_phase, pilot_phase, production_phase, rework_phase, projected_completion, delay_days, fte, contract, utilization, required_fte, capacity_gap, actual_aht, planned_aht`

### 5.3 Employees `/employees`

**KPI cards**

| Label | Source |
|---|---|
| People in scope | filtered employee count |
| Allocated | allocation % > 0 |
| Available | allocation % = 0 |
| On leave | status = `On Leave` |

**Directory columns**

| Column | Source |
|---|---|
| Employee | name, employee ID, email, avatar tint |
| Designation | designation |
| Type | employment type |
| Deployment | current project name or `Bench` |
| Manager | manager name |
| Allocation | allocation percent + progress bar |
| AHT | actual AHT |
| Status | deployment status |
| Joined | joined date |

**Filters:** search, designation, status, location; global filters also apply.

**Employee drawer fields**

- Name, designation, employment type, location, email, status, employee code, joined date.
- Allocation, committed hours, AHT efficiency, available hours, tenure.
- Current deployment: project code/name/client/business unit, allocation, project progress, team size, ETA.
- Bench state and previous project when unallocated.
- Reporting line: manager name, designation, location, email.
- Capacity utilisation and unallocated hours.
- Skills.
- Movement timeline: type, from/to project, effective date, reason, designation before/after, allocation before/after, approved by.
- Productivity read narrative.
- Export profile CSV.

**Employee fields**

`id, name, email, designation, employmentType, currentProjectId, previousProjectId, managerId, allocationPercent, weeklyCapacityHours, availableCapacityHours, actualAHT, expectedAHT, productionProgress, status, joinedOn, lastMovementOn, location, skills[], managerRole?`

**Export columns**

`employee_id, name, email, designation, employment_type, status, project, manager, allocation, weekly_capacity_hours, available_hours, actual_aht, expected_aht, location, joined_on, skills`

### 5.4 Workforce `/workforce`

**KPI cards (6):** Total workforce, FTE headcount, Contract, On bench, Avg allocation, AHT efficiency.

**Panels**

- Employment mix donut: FTE vs Contract.
- Designation mix table: designation, headcount, FTE, contract, allocated, available, average allocation, AHT efficiency.
- Permanent employees card: headcount, deployed, bench, average allocation, available hours, AHT efficiency, share of filtered workforce.
- Freelancers card: headcount, FTE equivalent (`headcount × contractFteFactor`), deployed, bench, average allocation, available hours, AHT efficiency.
- Movement timeline: employee, movement type, from project, to project, effective date, reason, designation before/after, allocation before/after, approved by; search and movement-type filter; first 18 shown, full CSV export.

**Movement fields**

`id, employeeId, previousProjectId, newProjectId, previousDesignation, newDesignation, effectiveDate, allocationBefore, allocationAfter, reason, approvedBy, type (transfer|promotion|allocation_change|onboarding|release)`

### 5.5 Capacity `/capacity`

**Header statistics:** required FTE, allocated FTE, net gap, total remaining hours.

**KPI cards:** Required FTE, Allocated FTE, Net capacity gap, Plan confidence.

**Panels**

- Capacity coverage by project chart: assigned vs required weighted FTE.
- What-if simulator:
  - Project selector.
  - Add weighted FTE (0–10).
  - Overtime per person (0–4 h/day).
  - AHT improvement (0–30%).
  - Outputs: adjusted capacity gap, projected ETA, pod utilisation, effective capacity, available hours, projected delay, improvement vs now, target met.
  - No data is written back.
- Project-wise capacity plan table: project, days left, required FTE, allocated FTE, gap, recommendation, confidence; expandable arithmetic row.
- Recommendations panel grouped by add/reduce/maintain/investigate.

**Capacity plan fields**

`projectId, remainingUnits, remainingHours, workingDaysLeft, requiredFte, allocatedFte, availableHours, allocatedHours, requiredHours, deficitHours, surplusHours, capacityGap, recommendation, rationale, confidence`

**Capacity assumptions**

`hoursPerDay (8), targetUtilization (0.85), contractFteFactor (0.85), addThreshold (1.2), reduceThreshold (1.2), ahtTolerance (0.08)`

### 5.6 Productivity `/productivity`

**KPI cards (6):** Actual AHT, Expected AHT, AHT efficiency, Utilisation, Productive hours, AHT effort impact.

**Panels**

- Handle-time trend with weekly/monthly/quarterly granularity.
- Planned vs actual productive hours with granularity.
- “Reading the AHT” explanatory panel.
- Project handle-time variance: project, planned AHT, actual AHT, variance, efficiency, effort impact, utilisation, progress bar.
- Employee AHT heatmap: 8 weeks × up to 14 production employees, variance vs expected behaviour.
- Designation productivity: designation, headcount, average allocation, AHT efficiency.

**Series fields**

`label, periodEnd, plannedHours, actualHours, expectedAHT, actualAHT, utilization`

**Heatmap fields**

`employeeId, employeeName, weekLabel, variance`

### 5.7 Alerts `/alerts`

**Posture tiles:** Critical, High, Medium, Low, Open, Acknowledged, Resolved.

**Signal register columns**

| Column | Source |
|---|---|
| Severity | severity |
| Signal | title, description, category |
| Project | project code/name |
| Detected | detected timestamp |
| Owner | owner |
| Metric vs threshold | metric, threshold |
| Status | status |
| Action | detail drawer |

**Filters:** search, severity, status, category, project.

**Alert detail drawer**

- Severity, status, project code, detected time.
- Title, project name, client, category.
- Description (“What happened”).
- Observed metric, threshold.
- Recommended action.
- Workflow: acknowledge, assign owner, resolve, reopen.
- Assignment owner selector from managers, optional note.
- Resolution dialog with optional note.
- History timeline: action, actor, timestamp, note.
- Links to project detail and capacity planner.

**Alert fields**

`id, projectId, severity, category, title, description, detectedAt, owner, metric, threshold, recommendedAction, status, history[]`

**Alert event fields**

`id, at, actor, action, note?`

**Notification routing panel**

- Company email.
- Enabled categories (8 possible).
- Minimum severity.
- Frequency.
- Escalation after minutes.
- Escalation recipients.
- Include project details.
- Send critical immediately.
- Quiet hours enabled, from, to.
- Save/discard; live email preview of selected signal.

**Notification settings fields**

`companyEmail, enabledCategories[], minimumSeverity, frequency, escalationAfterMinutes, escalationRecipients, includeProjectDetails, sendCriticalImmediately, quietHoursEnabled, quietHoursStart, quietHoursEnd`

**Email preview fields**

`to, from, subject, severity, intro, rows[{label,value}], recommendedAction, generatedAt`

**Export columns**

`alert_id, severity, status, category, title, project_code, project, client, owner, detected_at, metric, threshold, description, recommended_action, history_count, latest_history_at, latest_actor, latest_action`

### 5.8 Reports `/reports`

**Report catalogue (9 packs)**

| ID | Title | Category | Preview columns |
|---|---|---|---|
| `delivery-portfolio-register` | Portfolio delivery register | delivery | code, project, rag, actual, variance, eta, forecast, gap FTE |
| `eta-risk-watchlist` | ETA risk watchlist | delivery | code, project, rag, delay days, forecast, gap, action |
| `workforce-roster` | Workforce allocation roster | workforce | employee, role, project, status, alloc %, actual AHT, AHT variance |
| `employee-movement-log` | Employee movement audit | workforce | effective, employee, type, new project, alloc %, approved |
| `capacity-plan-pack` | Capacity planning pack | capacity | code, project, required, allocated, gap, action, confidence |
| `productivity-aht-variance` | Project AHT variance | productivity | code, project, planned AHT, actual AHT, variance, impact hours |
| `employee-aht-variance` | Employee AHT variance | productivity | employee, role, project, expected, actual, variance |
| `alerts-governance-register` | Alert & governance register | governance | detected, severity, status, project, owner, alert |
| `cross-portfolio-summary` | Cross-portfolio executive summary | governance | metric, value, notes |

Each pack currently shows title, description, category, formats (`CSV`, `PDF`), row count, last generated, owner; preview dialog with first 8 rows; CSV download. Reports also include a board-pack summary with delivery position, capacity position, productivity position, top three risks, and print action.

**Report definition fields**

`id, title, description, category, formats[], rows, lastGenerated, owner`

### 5.9 Settings `/settings`

**Notification settings** — same fields and validation as the alerts routing panel; save/discard/reset; CSV/JSON export.

**Appearance** — light/dark/system theme cards.

**Operating assumptions** — read-only display of hours/day, target utilisation, contract FTE weighting, add threshold, reduce threshold, AHT tolerance.

**Dataset snapshot** — project-level rows with employee counts, FTE/contract headcount, RAG, progress, delay, required/allocated FTE, gap, recommendation.

**Active filters** — read-only list of applied project, designation, manager, employment, date range, search.

**Demo controls** — reset scope, refresh snapshot, export dataset JSON, export settings CSV/JSON.

### 5.10 Fernly `/fernly`

This is a standalone integration demo, not part of the operations dataset. It contains:

- Component props: accent colour, workspace name, user name, theme.
- Local tasks with status (`todo`, `in_progress`, `blocked`, `done`), priority, owner, due label, track.
- Local milestones, team, activity, deliverables, weekly velocity.
- Task toggle, search, status filter, list/board view.

**Recommendation:** keep Fernly local unless you explicitly want it persisted. If persisted, use the `user_preferences` and optional `fernly_*` demo tables, not the operational schema.

---

## 6. Entity inventory

### 6.1 Employee

| Field | Type today | Required | Persistence |
|---|---|---|---|
| `id` | string (`FKL-001`) | yes | Business code; UUID primary key recommended |
| `name` | string | yes | employees |
| `email` | string | yes | employees, unique |
| `designation` | union | yes | lookup table |
| `employmentType` | `FTE`/`Contract` | yes | enum |
| `currentProjectId` | string/null | no | derived from active assignment |
| `previousProjectId` | string/null | no | derived from movement/assignment history |
| `managerId` | employee ID | yes | self-reference |
| `allocationPercent` | number 0–100 | yes | derived from active assignment |
| `weeklyCapacityHours` | number | yes | employees |
| `availableCapacityHours` | number | yes | derived |
| `actualAHT` | seconds | yes | employees current value + snapshots |
| `expectedAHT` | seconds | yes | employees |
| `productionProgress` | 0–1 | yes | employees current value |
| `status` | union | yes | derived from assignment + leave status |
| `joinedOn` | date | yes | employees |
| `lastMovementOn` | date/null | no | derived from latest movement |
| `location` | string | yes | lookup table |
| `skills` | string[] | yes | many-to-many |
| `managerRole` | `PM`/`AM`/`OM`/`SM` optional | no | enum |

### 6.2 Project

`id, code, name, client, businessUnit, workType, priority, managerId, assistantManagerId, operationsManagerId, seniorManagerId, startDate, endDate, eta, phases[], projectAHT, actualAHT, plannedProduction, actualProduction, lastUpdated, milestones[], tint`.

### 6.3 Project manager view

`id, employeeId, name, role, designation, email, projectIds[], avatarTint`. This is derived from leadership employees and project management FKs; it does not need its own table.

### 6.4 Assignment

`id, projectId, employeeId, role, allocationPercent, startDate, endDate, employmentType`.

### 6.5 Movement

`id, employeeId, previousProjectId, newProjectId, previousDesignation, newDesignation, effectiveDate, allocationBefore, allocationAfter, reason, approvedBy, type`.

### 6.6 Alert and alert event

`id, projectId, severity, category, title, description, detectedAt, owner, metric, threshold, recommendedAction, status, history[]`.

### 6.7 Notification settings

`companyEmail, enabledCategories[], minimumSeverity, frequency, escalationAfterMinutes, escalationRecipients, includeProjectDetails, sendCriticalImmediately, quietHoursEnabled, quietHoursStart, quietHoursEnd`.

### 6.8 Capacity assumptions

`hoursPerDay, targetUtilization, contractFteFactor, addThreshold, reduceThreshold, ahtTolerance`.

### 6.9 Report definition

`id, title, description, category, formats[], rows, lastGenerated, owner`.

### 6.10 Filters

`dateRange, projectId, designation, managerId, employmentType, search`. Client/session state only.

---

## 7. Derived calculation inventory

These values must continue to be computed server-side from source records, not typed in by users.

| Calculation | Inputs | Output / use |
|---|---|---|
| `totals(projects)` | planned/actual production, planned/actual AHT | total units, planned/actual hours, weighted AHT numerators |
| `weightedAHT(projects)` | project planned/actual production and AHT | summary expected/actual AHT |
| `scheduleFraction(project, asOf)` | start/end dates, working-day calendar | planned progress |
| `cumulativeProduction(project, asOf)` | current actual production, schedule fraction, historical snapshots | progress/productivity series |
| `projectedCompletion(project, asOf)` | actual production, elapsed working days, remaining units, ETA | forecast date and delay days |
| `ragFor(variance, delay, AHT variance)` | schedule variance, delay days, AHT variance | on track / at risk / delayed |
| `computeProjectMetrics(project, employees, asOf, assumptions)` | project, team, assignments, assumptions | planned/actual progress, variance, remaining units, forecast, delay, productivity variance, headcounts, allocated FTE, utilisation, RAG, risk indicators |
| `computeCapacityPlan(project, metrics, asOf, assumptions)` | remaining units, actual AHT, working days to ETA, allocated FTE, assumptions | required/allocated FTE, hours, gap, deficit/surplus, recommendation, rationale, confidence |
| `computeSummary(projects, employees, metrics, assumptions)` | filtered projects/employees/metrics | all overview KPIs |
| `filterData(projects, employees, filters)` | projects, employees, global filters | scoped projects/employees and project set |
| `computeAlerts(projects, metrics, plans, asOf)` | project metrics, capacity plans, milestones, last update | alert rows and history |
| `progressSeries(projects, granularity, asOf)` | projects, plan schedule, actual production, snapshots | progress chart points |
| `productivitySeries(projects, employees, granularity, asOf)` | projects, employees, allocation, AHT, snapshots | AHT/hours/utilization chart points |
| `designationStats(employees)` | employees | designation mix table |
| `buildHeatmap(projects, employees, weeks)` | employee allocations, project/employee AHT, snapshots | employee variance heatmap |
| `movementHours(movement)` | allocation before/after | absolute allocation change |

### 7.1 Current demo-specific behaviour to preserve or replace deliberately

- `cumulativeProduction()` reconstructs history from the current snapshot using an exponent based on variance. This is a synthetic curve, not stored history.
- `productivitySeries()` applies a synthetic “learning” factor to historical AHT.
- `buildHeatmap()` uses a sine wave and drift to create weekly variance.
- `computeAlerts()` regenerates alerts from metrics each time; alert status changes live in a React override map.
- `nextBusinessDay()` and `daysSince()` are date helpers used by the snapshot.

**Schema implication:** add `project_daily_metrics` and `employee_productivity_snapshots` so real history can replace the synthetic curves without changing the UI. Seed these from the current deterministic formulas to reproduce the initial charts.

---

## 8. Mutation inventory

| Surface | Current behaviour | Required persisted behaviour |
|---|---|---|
| Projects | none | Create, edit, soft-delete; phases and milestones CRUD; production/AHT updates |
| Employees | none | Create, edit, soft-delete; skills; manager line; assignment changes through movements |
| Assignments | none | Create/end allocation; preserve history |
| Movements | none | Create movement; transactionally update current assignment/designation; append-only history |
| Alerts | local overrides | Acknowledge, assign, resolve, reopen, update owner/status; append history |
| Notification settings | local state | Save globally; audit previous/updated values |
| Capacity assumptions | read-only | Edit by authorised admin; audit |
| Users/roles | none | User CRUD, role change, permission override, deactivate |
| Reports | local CSV | Export runs recorded; Excel/CSV download |
| Imports | none | Inspect, map, validate, commit transactionally, summarise |
| Audit logs | none | Read-only audit explorer/export |
| Theme | local storage | Optional user preference |
| Fernly | local state | Optional, not part of operational database |

Every mutation requires validation, confirmation where destructive, loading state, success/error notification, and a post-mutation refresh.

---

## 9. Export inventory

| Export | Format today | Required format |
|---|---|---|
| Overview portfolio snapshot | CSV | CSV + XLSX |
| Projects register | CSV | CSV + XLSX |
| Employee directory | CSV | CSV + XLSX |
| Employee profile | CSV | CSV + XLSX |
| Workforce summary | CSV | CSV + XLSX |
| Movement timeline | CSV | CSV + XLSX |
| Capacity plan | CSV | CSV + XLSX |
| Productivity AHT pack | CSV | CSV + XLSX |
| Alerts register | CSV | CSV + XLSX |
| Each report pack | CSV, PDF label | CSV + XLSX; PDF via print or future renderer |
| Settings | CSV + JSON | CSV + JSON |
| Dataset snapshot | JSON | JSON |

---

## 10. Seed data requirements

The first load must reproduce the current dashboard:

- 10 projects (`prj-1042`…`prj-1051`) with exact codes, clients, business units, work types, priorities, managers, dates, ETAs, AHT, production, timestamps, tints.
- 4 lifecycle phases per project (40 rows).
- 4 milestones per project (40 rows).
- 8 leadership employees (`FKL-001`…`FKL-008`).
- 88 production employees across the 10 projects.
- 8 bench employees (5 FTE, 3 contract).
- 104 employees total, with exact names/emails derived by the current naming algorithm or captured from the snapshot.
- Active assignments for the 88 production employees, with movement-adjusted allocation.
- 16 movements (14 seeded transfers/promotions/allocation changes plus 2 bench releases).
- 8 manager scopes derived from the 4 project leadership roles.
- Alerts generated from the snapshot by the same rules, then persisted with their initial history.
- Default notification settings and capacity assumptions.
- 9 report definitions.
- Historical daily project metrics and weekly employee productivity snapshots generated from the existing deterministic series so charts look unchanged.
- One initial superuser account, with credentials supplied through environment variables or a first-run command; no password in source control.

---

## 11. Non-persisted presentation state

The following should not become operational tables:

- Open/closed drawers and dialogs.
- Table sort, page size, current page, search text.
- Chart granularity toggles.
- Hover/focus states, animations, responsive breakpoints.
- Demo badge text and explanatory copy.
- Fernly task board and playground data unless separately requested.
- Alert email preview content, which is generated live from alert + notification settings.

---

## 12. Open decisions for approval

1. **IDs:** use UUID primary keys with human-readable codes (`FKL-001`, `FKL-1042`) exposed as `code`; the UI will display codes exactly as today.
2. **Current deployment:** derive `currentProjectId`, `allocationPercent`, `availableCapacityHours`, `previousProjectId`, `lastMovementOn`, and deployment `status` from active assignments/movements rather than storing duplicates on `employees`.
3. **Historical charts:** replace synthetic curves with seeded snapshots and live snapshot writes while keeping the same chart contracts and initial appearance.
4. **Fernly:** keep it as a standalone local demo, or persist only its workspace preferences.
5. **Report PDF:** keep the existing PDF label as “print to PDF” unless a server-side PDF renderer is required.
6. **Admin permissions:** use a permission catalog plus per-user GRANT/DENY overrides on top of role defaults.
