# Frontend → Database → API Field Mapping

**Status:** Phase 1 checkpoint, companion to `01-dashboard-data-inventory.md` and `02-proposed-relational-schema.md`. No migrations or backend code exist yet.

**Purpose:** show, section by section, exactly where every value currently rendered by the dashboard will come from after the migration, and which API call produces or mutates it. The UI contracts in `src/types/index.ts` are treated as fixed unless a change is called out explicitly.

---

## 1. Conventions used in this document

| Symbol | Meaning |
|---|---|
| `employees.full_name` | Database table and column in the proposed schema |
| `GET /employees` | API endpoint relative to `NEXT_PUBLIC_API_URL` (default `…/api/v1`) |
| **computed** | Value produced by the backend from other columns; never stored as an editable field |
| **view** | Value read from a database view |
| **derived (client)** | Value computed in the browser from API data; allowed to stay client-side |
| **local** | Presentation state that is intentionally not persisted |

All endpoints are versioned under `/api/v1`. All list endpoints accept `page`, `page_size`, `sort`, and `order` plus the dashboard filter parameters (`date_range`, `project_id`, `designation`, `manager_id`, `employment_type`, `search`) where the page supports them.

---

## 2. API conventions

### 2.1 Authentication

| Endpoint | Method | Auth | Purpose |
|---|---|---|---|
| `/auth/login` | POST | public | Email + password → access token (JSON body) + refresh token (HttpOnly cookie) |
| `/auth/refresh` | POST | refresh cookie | Rotate refresh token, issue new access token |
| `/auth/logout` | POST | access token | Revoke current session |
| `/auth/me` | GET | access token | Current user, role, effective permissions, linked employee |
| `/auth/change-password` | POST | access token | Change password, clear `must_change_password` |

Access tokens are short-lived JWTs carried in `Authorization: Bearer <token>`. The frontend stores them in memory (or a non-persistent store), never in a way that exposes the refresh token to JavaScript. Server-side authorisation is enforced on every endpoint; hidden UI controls are convenience only.

### 2.2 Standard response envelopes

```jsonc
// single record
{ "data": { ... } }

// list
{ "data": [ ... ], "meta": { "page": 1, "page_size": 25, "total": 104 } }

// dashboard aggregate (replaces buildDashboardModel output)
{ "data": { "asOf": "...", "projects": [], "metrics": [], ... } }

// error
{ "error": { "code": "VALIDATION_ERROR", "message": "…", "details": [ { "field": "email", "message": "…" } ] } }
```

### 2.3 Status codes

| Code | Use |
|---|---|
| 200 | Read/update success |
| 201 | Create success |
| 204 | Delete/logout success |
| 400 | Malformed request |
| 401 | Missing/expired token |
| 403 | Authenticated but missing permission |
| 404 | Record not found or soft-deleted |
| 409 | Duplicate / allocation conflict / import commit conflict |
| 422 | Validation failure (Pydantic) |
| 500 | Unhandled server error (request ID returned) |

### 2.4 Consistent mutation semantics

Every write endpoint:

1. Validates the payload.
2. Re-checks the caller’s permission server-side.
3. Opens a transaction.
4. Writes the entity change.
5. Writes the audit log row **in the same transaction**.
6. Commits.
7. Returns the updated record (so the client can replace its cache without a second round trip).

The frontend additionally refetches the affected aggregate after success, shows a loading state during the request, and shows a success/error toast. Destructive actions require a confirmation dialog that names the record.

---

## 3. Endpoint catalogue

### 3.1 Dashboard aggregate

| Endpoint | Method | Permission | Returns |
|---|---|---|---|
| `/dashboard` | GET | `projects.read` (and read permissions for included domains) | The full `DashboardModel` contract in one response |
| `/dashboard/summary` | GET | `projects.read` | `DashboardSummary` only |
| `/dashboard/assumptions` | GET | `capacity.read` | `CapacityAssumptions` |

`GET /dashboard` accepts the same filter query parameters as the current `DashboardFilters` and returns:

```text
asOf, asOfDate, filters,
projects[], allProjects[],
employees[], allEmployees[],
assignments[], managers[], movements[],
alerts[], metrics[], allMetrics[], plans[],
summary, notificationSettings, assumptions, generatedAt
```

This lets `DashboardProvider` replace `buildDashboardModel(filters)` with a single fetch while every page and drawer keeps its current props.

### 3.2 Employees

| Endpoint | Method | Permission | Notes |
|---|---|---|---|
| `/employees` | GET | `employees.read` | List with filters; includes derived deployment/allocation fields |
| `/employees/{id}` | GET | `employees.read` | Full profile incl. assignment, manager, movements, skills |
| `/employees` | POST | `employees.write` | Create |
| `/employees/{id}` | PATCH | `employees.write` | Update |
| `/employees/{id}` | DELETE | `employees.delete` | Soft delete |
| `/employees/{id}/skills` | PUT | `employees.write` | Replace skill set |
| `/employees/export` | GET | `employees.export` | CSV/XLSX |

### 3.3 Projects, phases, milestones

| Endpoint | Method | Permission | Notes |
|---|---|---|---|
| `/projects` | GET | `projects.read` | List with metrics attached or metric IDs |
| `/projects/{id}` | GET | `projects.read` | Full detail incl. phases, milestones, metrics, plan |
| `/projects` | POST | `projects.write` | Create |
| `/projects/{id}` | PATCH | `projects.write` | Update |
| `/projects/{id}` | DELETE | `projects.delete` | Soft delete |
| `/projects/{id}/phases` | GET/POST | `projects.read` / `projects.write` | List/create phases |
| `/projects/{id}/phases/{phaseId}` | PATCH/DELETE | `projects.write` | Update/soft-delete phase |
| `/projects/{id}/milestones` | GET/POST | `projects.read` / `projects.write` | List/create milestones |
| `/projects/{id}/milestones/{milestoneId}` | PATCH/DELETE | `projects.write` | Update/soft-delete milestone |
| `/projects/{id}/metrics` | GET | `projects.read` | Daily production/AHT history |
| `/projects/{id}/metrics` | POST | `projects.write` | Upsert a day's production/AHT (transactional current-value update) |
| `/projects/{id}/export` | GET | `projects.export` | Project + milestone export |

### 3.4 Assignments and movements

| Endpoint | Method | Permission | Notes |
|---|---|---|---|
| `/assignments` | GET | `assignments.read` | Filter by employee/project/active |
| `/assignments` | POST | `assignments.write` | Create allocation |
| `/assignments/{id}` | PATCH | `assignments.write` | Adjust dates/allocation |
| `/assignments/{id}/end` | POST | `assignments.write` | Set `end_date`; does not delete |
| `/assignments/export` | GET | `employees.export` | |
| `/movements` | GET | `movements.read` | Filter by employee/project/type/date |
| `/movements` | POST | `movements.write` | Record movement; transactionally ends/starts assignments and updates designation |
| `/movements/export` | GET | `employees.export` | |

Movements are append-only; there is no `PATCH`/`DELETE` endpoint. A correction is a new reversing movement.

### 3.5 Alerts and notifications

| Endpoint | Method | Permission | Notes |
|---|---|---|---|
| `/alerts` | GET | `alerts.read` | Filters: severity, status, category, project, search |
| `/alerts/{id}` | GET | `alerts.read` | Alert + history + project summary |
| `/alerts/{id}/acknowledge` | POST | `alerts.write` | Status → `acknowledged`, append event |
| `/alerts/{id}/assign` | POST | `alerts.write` | Set owner, append event |
| `/alerts/{id}/resolve` | POST | `alerts.write` | Status → `resolved`, append event |
| `/alerts/{id}/reopen` | POST | `alerts.write` | Status → `open`, append event |
| `/alerts/{id}/notes` | POST | `alerts.write` | Append note event |
| `/alerts/export` | GET | `alerts.read` + `exports.run` | |
| `/alerts/preview-email` | POST | `alerts.read` | Renders the current email preview for a selected alert |
| `/notification-settings` | GET | `settings.read` | Singleton settings |
| `/notification-settings` | PUT | `settings.write` | Save, audit previous/new |

### 3.6 Capacity

| Endpoint | Method | Permission | Notes |
|---|---|---|---|
| `/capacity/plans` | GET | `capacity.read` | List of `CapacityPlan` |
| `/capacity/summary` | GET | `capacity.read` | Required/allocated/gap/confidence |
| `/capacity/assumptions` | GET | `capacity.read` | Singleton |
| `/capacity/assumptions` | PUT | `capacity.write` | Update, audit |
| `/capacity/simulate` | POST | `capacity.read` | Stateless what-if; no writes |
| `/capacity/export` | GET | `capacity.read` + `exports.run` | |

### 3.7 Productivity

| Endpoint | Method | Permission | Notes |
|---|---|---|---|
| `/productivity/summary` | GET | `productivity.read` | AHT KPIs |
| `/productivity/series` | GET | `productivity.read` | `granularity=weekly|monthly|quarterly` |
| `/productivity/projects` | GET | `productivity.read` | Project AHT variance rows |
| `/productivity/designations` | GET | `productivity.read` | Designation productivity table |
| `/productivity/heatmap` | GET | `productivity.read` | Weeks + production employees |
| `/productivity/export` | GET | `productivity.read` + `exports.run` | |

### 3.8 Reports

| Endpoint | Method | Permission | Notes |
|---|---|---|---|
| `/reports` | GET | `reports.read` | Definitions + row counts + last generated |
| `/reports/{id}/preview` | GET | `reports.read` | First N rows |
| `/reports/{id}/run` | POST | `reports.export` | Create `report_runs`; return file or generation status |
| `/reports/{id}/export?format=csv|xlsx` | GET | `reports.export` | Stream file, write `EXPORT` audit |

### 3.9 Settings, users, audit

| Endpoint | Method | Permission | Notes |
|---|---|---|---|
| `/settings` | GET | `settings.read` | Notification settings + assumptions + dataset metadata |
| `/settings/export` | GET | `settings.read` + `exports.run` | CSV/JSON |
| `/users` | GET | `users.read` | List |
| `/users` | POST | `users.write` | Create |
| `/users/{id}` | PATCH | `users.write` | Update role/profile/active |
| `/users/{id}` | DELETE | `users.write` | Soft delete + revoke sessions |
| `/users/{id}/permissions` | GET/PUT | `users.write` | Permission overrides |
| `/permissions` | GET | `users.read` | Permission catalogue |
| `/audit-logs` | GET | `audit.read` | Filters: actor, entity, action, date |
| `/audit-logs/export` | GET | `audit.export` | |

### 3.10 Imports

| Endpoint | Method | Permission | Notes |
|---|---|---|---|
| `/imports/inspect` | POST | `imports.write` | Upload `.xlsx`/`.xls`; returns sheets + header preview |
| `/imports` | POST | `imports.write` | Create batch from file + sheet + header row + mapping |
| `/imports/{id}/mapping` | PUT | `imports.write` | Save/update column mapping |
| `/imports/{id}/validate` | POST | `imports.write` | Normalise + validate rows, write row errors |
| `/imports/{id}/preview` | GET | `imports.read` | Counts + first N normalized rows + errors |
| `/imports/{id}/commit` | POST | `imports.write` | Transactional commit |
| `/imports/{id}` | GET | `imports.read` | Batch summary |
| `/imports` | GET | `imports.read` | Batch history |
| `/import-mappings` | GET/POST | `imports.write` | Reusable mappings |

---

## 4. Read-model mapping (`DashboardModel`)

This is the contract the frontend already consumes (`src/lib/services/mock.ts`). Each field is mapped to its source.

| `DashboardModel` field | Current source | New source | Notes |
|---|---|---|---|
| `asOf` | `DATA_AS_OF_TIME` | `app_settings.as_of` or max metric timestamp | API returns server snapshot time |
| `asOfDate` | `DATA_AS_OF_ISO` | same | Date used by all calculations |
| `filters` | request | echo of validated query params | |
| `projects` | filtered `DEMO_SNAPSHOT.projects` | `GET /projects` with filters | Active, non-deleted |
| `allProjects` | full snapshot | unfiltered project list | Used by global lookups |
| `employees` | filtered employees | `GET /employees` with filters | Active, non-deleted |
| `allEmployees` | full snapshot | unfiltered employee list | |
| `assignments` | filtered assignments | `project_assignments` joined to included projects | |
| `managers` | `buildManagers()` | `v_project_manager_scope` | |
| `movements` | filtered movements | `employee_movements` joined to included projects | |
| `alerts` | `computeAlerts()` | `alerts` where project in scope | Persisted status |
| `metrics` | `computeProjectMetrics()` | **computed** per project | |
| `allMetrics` | computed for all | **computed** | |
| `plans` | `computeCapacityPlan()` | **computed** | |
| `summary` | `computeSummary()` | **computed** | |
| `notificationSettings` | default constant | `notification_settings` | |
| `assumptions` | default constant | `capacity_assumptions` | |
| `generatedAt` | `DATA_AS_OF_TIME` | server `now()` | |

---

## 5. Page and component field mapping

### 5.1 Global shell (`src/components/layout/*`, provider)

| UI element | Field today | DB source | API | Persistence |
|---|---|---|---|---|
| Current user name | `CURRENT_USER.name` | `app_users.full_name` | `GET /auth/me` | persisted |
| Current user role label | `CURRENT_USER.role` | `app_users.role` → display label | `GET /auth/me` | persisted |
| Current user email | `CURRENT_USER.email` | `app_users.email` | `GET /auth/me` | persisted |
| Current user employee ID | `CURRENT_USER.employeeId` | `employees.employee_code` via `app_users.employee_id` | `GET /auth/me` | persisted |
| Open alert badge | `openAlerts.length` | count where `alerts.status <> 'resolved'` | `GET /dashboard` / `/alerts?status=open` | computed |
| Global filters | `DashboardFilters` | not stored | query params | local/session |
| Active filter count | derived | not stored | derived | local |
| Theme | `next-themes` | optional `user_preferences.theme` | `GET/PUT /users/me/preferences` | local by default |
| As-of date / demo badge | `DEMO_SNAPSHOT.asOf` | `app_settings.as_of` | `GET /dashboard` | persisted |
| Notification bell preview | settings + alert | computed | `POST /alerts/preview-email` | computed |

### 5.2 Overview `/`

| UI field | Type field | DB column | API | Kind |
|---|---|---|---|---|
| Active projects | `summary.totalActiveProjects` | `projects` count where actual < planned | `GET /dashboard/summary` | computed |
| Total workforce | `summary.totalWorkforce` | `employees` count | `GET /dashboard/summary` | computed |
| FTE headcount | `summary.fteHeadcount` | `employees.employment_type = 'FTE'` | `GET /dashboard/summary` | computed |
| Contract headcount | `summary.contractHeadcount` | `employees.employment_type = 'CONTRACT'` | `GET /dashboard/summary` | computed |
| Overall utilisation | `summary.overallUtilization` | `project_assignments.allocation_percent` | `GET /dashboard/summary` | computed |
| Projects on track / at risk / delayed | `summary.onTrack/atRisk/delayed` | computed RAG | `GET /dashboard/summary` | computed |
| Production progress | `summary.overallProgress` | `projects.actual_production_units / planned_production_units` | `GET /dashboard/summary` | computed |
| Capacity available (FTE/hours) | `summary.capacityAvailableFte/Hours` | assignments + assumptions | `GET /dashboard/summary` | computed |
| Progress vs plan chart | `progressSeries` | `project_daily_metrics` + project dates | `GET /dashboard` (series block) | computed from snapshots |
| Workforce mix donut | `summary.fteHeadcount/contractHeadcount` | employees | `GET /dashboard/summary` | computed |
| Capacity coverage chart | `plans[]` | assignments + projects + assumptions | `GET /capacity/plans` | computed |
| Productivity vs capacity chart | `productivitySeries` | snapshots + assignments + assumptions | `GET /productivity/series` | computed |
| Signal scene | `alerts[]` | `alerts` | `GET /alerts` | persisted + computed |
| Project health panel | `metrics[]` | computed | `GET /dashboard` | computed |
| Attention list | `metrics[]` + `alerts[]` | computed + persisted | `GET /dashboard` | mixed |
| Portfolio snapshot export | CSV | computed | `GET /dashboard/export?format=csv|xlsx` | computed |

### 5.3 Projects `/projects`

| UI field | Type field | DB column | API | Kind |
|---|---|---|---|---|
| Header on track/at risk/delayed | `metrics[].rag` | computed | `GET /dashboard` | computed |
| Header tolerance % | derived | computed | `GET /dashboard` | computed |
| Project code | `project.code` | `projects.project_code` | `GET /projects` | stored |
| Project name | `project.name` | `projects.name` | `GET /projects` | stored |
| Client | `project.client` | `clients.name` via `projects.client_id` | `GET /projects` | stored (lookup) |
| Business unit | `project.businessUnit` | `business_units.name` via `business_unit_id` | `GET /projects` | stored (lookup) |
| Work type | `project.workType` | `projects.work_type` | `GET /projects` | stored |
| Priority | `project.priority` | `projects.priority` | `GET /projects` | stored |
| Status (RAG) | `metric.rag` | computed | `GET /projects` | computed |
| Progress actual vs planned | `metric.actualProgress/plannedProgress` | computed | `GET /projects` | computed |
| Variance | `metric.scheduleVariance` | computed | `GET /projects` | computed |
| ETA | `project.eta` | `projects.eta_date` | `GET /projects` | stored |
| Forecast | `metric.projectedCompletion` | computed | `GET /projects` | computed |
| Delay days | `metric.delayDays` | computed | `GET /projects` | computed |
| Team FTE/contract/total | `metric.fteHeadcount/contractHeadcount/totalHeadcount` | assignments + employees | `GET /projects` | computed |
| AHT actual vs planned | `project.actualAHT/projectAHT` | `projects.actual_aht_seconds/project_aht_seconds` | `GET /projects` | stored |
| Utilisation | `metric.utilization` | computed | `GET /projects` | computed |
| Lifecycle phases | `project.phases[]` | `project_phases.*` | `GET /projects/{id}` | stored |
| Phase name/dates/status | `phase.name/startDate/endDate/status` | `phase_name/start_date/end_date/status` | `GET /projects/{id}` | stored |
| Milestones | `project.milestones[]` | `project_milestones.*` | `GET /projects/{id}` | stored |
| Milestone name/due/status/progress | `milestone.*` | `name/due_date/status/progress` | `GET /projects/{id}` | stored |
| Managers line | `project.managerId…seniorManagerId` | `manager_employee_id…senior_manager_employee_id` | `GET /projects/{id}` | stored FKs |
| Project tint | `project.tint` | `projects.tint_hex` | `GET /projects` | stored |
| Last updated | `project.lastUpdated` | `projects.last_updated_at` | `GET /projects` | stored |
| Risk indicators | `metric.riskIndicators[]` | computed | `GET /projects/{id}` | computed |
| Capacity recommendation | `plan.*` | computed | `GET /capacity/plans` | computed |
| Delivery team | `employees[]` joined by assignment | assignments + employees | `GET /projects/{id}` | stored |
| Signals on project | `alerts[]` | `alerts` where project | `GET /alerts?project_id=` | persisted |
| Milestone export | CSV | stored | `GET /projects/{id}/export` | stored |

### 5.4 Employees `/employees`

| UI field | Type field | DB column | API | Kind |
|---|---|---|---|---|
| Employee name | `employee.name` | `employees.full_name` | `GET /employees` | stored |
| Employee ID | `employee.id` | `employees.employee_code` | `GET /employees` | stored |
| Email | `employee.email` | `employees.email` | `GET /employees` | stored |
| Avatar tint | `employee` (component tint) | `employees.avatar_tint` | `GET /employees` | stored |
| Designation | `employee.designation` | `designations.name` via `designation_id` | `GET /employees` | stored (lookup) |
| Type | `employee.employmentType` | `employees.employment_type` | `GET /employees` | stored |
| Deployment | `employee.currentProjectId` → project name | **view** `v_employee_current_assignment` | `GET /employees` | computed |
| Manager | `employee.managerId` → manager name | `employees.manager_id` self-join | `GET /employees` | stored |
| Allocation | `employee.allocationPercent` | `project_assignments.allocation_percent` | `GET /employees` | computed |
| AHT | `employee.actualAHT` | `employees.actual_aht_seconds` | `GET /employees` | stored |
| Status | `employee.status` | computed from assignment + `employment_status` | `GET /employees` | computed |
| Joined | `employee.joinedOn` | `employees.joined_on` | `GET /employees` | stored |
| Location | `employee.location` | `locations.name` via `location_id` | `GET /employees/{id}` | stored |
| Skills | `employee.skills[]` | `employee_skills` → `skills.name` | `GET /employees/{id}` | stored M2M |
| Weekly capacity | `employee.weeklyCapacityHours` | `employees.weekly_capacity_hours` | `GET /employees/{id}` | stored |
| Available capacity | `employee.availableCapacityHours` | computed | `GET /employees/{id}` | computed |
| Expected AHT | `employee.expectedAHT` | `employees.expected_aht_seconds` | `GET /employees/{id}` | stored |
| Production progress | `employee.productionProgress` | `employees.production_progress` | `GET /employees/{id}` | stored |
| Previous project | `employee.previousProjectId` | **view** latest movement | `GET /employees/{id}` | computed |
| Last movement | `employee.lastMovementOn` | `employee_movements.effective_date` | `GET /employees/{id}` | computed |
| Manager role | `employee.managerRole` | `employees.manager_role` | `GET /employees/{id}` | stored |
| Movement timeline | `movements[]` | `employee_movements` | `GET /movements?employee_id=` | stored |
| Reporting line | manager fields | `employees` self-join | `GET /employees/{id}` | stored |
| Profile export | CSV | stored + computed | `GET /employees/{id}/export` | mixed |

### 5.5 Workforce `/workforce`

| UI field | Type field | DB source | API | Kind |
|---|---|---|---|---|
| Total workforce | derived count | `employees` | `GET /employees` | computed |
| FTE headcount | derived count | `employment_type` | `GET /employees` | computed |
| Contract headcount | derived count | `employment_type` | `GET /employees` | computed |
| On bench | `status = 'Available'` | computed | `GET /employees` | computed |
| Avg allocation | derived mean | assignments | `GET /dashboard/summary` | computed |
| AHT efficiency | derived | employees | `GET /dashboard/summary` | computed |
| Employment mix donut | counts | employees | `GET /workforce/summary` | computed |
| Designation mix table | `designationStats` | `designations` + employees | `GET /workforce/designations` | computed |
| Permanent employees card | counts | employees FTE | `GET /workforce/summary` | computed |
| Freelancers card | counts + `contractFteFactor` | employees CONTRACT + assumptions | `GET /workforce/summary` | computed |
| Movement timeline | `movements[]` | `employee_movements` | `GET /movements` | stored |
| Movement employee | `movement.employeeId` → name | `employees.full_name` | `GET /movements` | stored |
| Movement type | `movement.type` | `employee_movements.movement_type` | `GET /movements` | stored |
| From/to project | `previousProjectId/newProjectId` | `previous_project_id/new_project_id` | `GET /movements` | stored |
| Effective date | `effectiveDate` | `employee_movements.effective_date` | `GET /movements` | stored |
| Reason | `reason` | `employee_movements.reason` | `GET /movements` | stored |
| Designation before/after | `previousDesignation/newDesignation` | `previous_designation_id/new_designation_id` | `GET /movements` | stored |
| Allocation before/after | `allocationBefore/allocationAfter` | `allocation_before/allocation_after` | `GET /movements` | stored |
| Approved by | `approvedBy` | `approved_by_employee_id` / `approved_by_user_id` | `GET /movements` | stored |
| Movement export | CSV | stored | `GET /movements/export` | stored |

### 5.6 Capacity `/capacity`

| UI field | Type field | DB source | API | Kind |
|---|---|---|---|---|
| Required FTE | `plan.requiredFte` | computed | `GET /capacity/plans` | computed |
| Allocated FTE | `plan.allocatedFte` | assignments + assumptions | `GET /capacity/plans` | computed |
| Net gap | `plan.capacityGap` | computed | `GET /capacity/plans` | computed |
| Remaining hours | `plan.remainingHours` | computed | `GET /capacity/plans` | computed |
| Plan confidence | `plan.confidence` | computed | `GET /capacity/plans` | computed |
| Coverage chart | `plan.allocatedFte/requiredFte` | computed | `GET /capacity/plans` | computed |
| Days left | `plan.workingDaysLeft` | computed from `eta_date` | `GET /capacity/plans` | computed |
| Deficit/surplus | `plan.deficitHours/surplusHours` | computed | `GET /capacity/plans` | computed |
| Recommendation | `plan.recommendation` | computed | `GET /capacity/plans` | computed |
| Rationale | `plan.rationale` | computed | `GET /capacity/plans` | computed |
| Assumptions display | `assumptions.*` | `capacity_assumptions.*` | `GET /capacity/assumptions` | stored |
| What-if simulation | local state | none | `POST /capacity/simulate` | computed, stateless |
| Capacity export | CSV/XLSX | computed | `GET /capacity/export` | computed |

### 5.7 Productivity `/productivity`

| UI field | Type field | DB source | API | Kind |
|---|---|---|---|---|
| Actual AHT KPI | `summary.actualAHT` | computed weighted AHT | `GET /productivity/summary` | computed |
| Expected AHT KPI | `summary.expectedAHT` | computed weighted AHT | `GET /productivity/summary` | computed |
| AHT efficiency | derived | computed | `GET /productivity/summary` | computed |
| Utilisation | `summary.overallUtilization` | assignments | `GET /productivity/summary` | computed |
| Productive hours | `summary.actualHours` | computed | `GET /productivity/summary` | computed |
| AHT effort impact | derived | computed | `GET /productivity/summary` | computed |
| Handle-time trend | `productivitySeries[].actualAHT/expectedAHT` | `employee_productivity_snapshots` + `project_daily_metrics` | `GET /productivity/series` | computed from snapshots |
| Planned vs actual hours | `productivitySeries[].plannedHours/actualHours` | snapshots + assignments | `GET /productivity/series` | computed |
| Utilisation by period | `productivitySeries[].utilization` | snapshots + assumptions | `GET /productivity/series` | computed |
| Series label / period end | `point.label/periodEnd` | derived grouping | `GET /productivity/series` | computed |
| Project AHT variance | `metric.productivityVariance` | computed | `GET /productivity/projects` | computed |
| Project planned/actual AHT | `project.projectAHT/actualAHT` | `projects.project_aht_seconds/actual_aht_seconds` | `GET /productivity/projects` | stored |
| Project effort impact | derived | computed | `GET /productivity/projects` | computed |
| Employee heatmap | `HeatmapCell[]` | `employee_productivity_snapshots` | `GET /productivity/heatmap` | computed from snapshots |
| Heatmap employee/week/variance | `employeeId/employeeName/weekLabel/variance` | snapshots + employees | `GET /productivity/heatmap` | computed |
| Designation productivity | `DesignationStat[]` | `designations` + employees + assignments | `GET /productivity/designations` | computed |
| AHT export | CSV/XLSX | computed | `GET /productivity/export` | computed |

### 5.8 Alerts `/alerts`

| UI field | Type field | DB column | API | Kind |
|---|---|---|---|---|
| Posture counts | derived | `alerts.status` | `GET /alerts` | persisted + computed |
| Severity | `alert.severity` | `alerts.severity` | `GET /alerts` | stored |
| Signal title | `alert.title` | `alerts.title` | `GET /alerts` | stored |
| Signal description | `alert.description` | `alerts.description` | `GET /alerts` | stored |
| Category | `alert.category` | `alerts.category` | `GET /alerts` | stored |
| Project | `alert.projectId` | `alerts.project_id` | `GET /alerts` | stored FK |
| Detected | `alert.detectedAt` | `alerts.detected_at` | `GET /alerts` | stored |
| Owner | `alert.owner` | `owner_employee_id` → `employees.full_name` | `GET /alerts` | stored FK |
| Metric | `alert.metric` | `alerts.metric_text` | `GET /alerts` | stored snapshot |
| Threshold | `alert.threshold` | `alerts.threshold_text` | `GET /alerts` | stored snapshot |
| Status | `alert.status` | `alerts.status` | `GET /alerts` | stored |
| Recommended action | `alert.recommendedAction` | `alerts.recommended_action` | `GET /alerts` | stored |
| History | `alert.history[]` | `alert_events` | `GET /alerts/{id}` | stored append-only |
| History actor/action/at/note | `event.actor/action/at/note` | `actor_label/action/occurred_at/note` | `GET /alerts/{id}` | stored |
| Acknowledge | `acknowledgeAlert()` | `alerts.status` + `alert_events` | `POST /alerts/{id}/acknowledge` | mutation |
| Assign owner | `assignAlert()` | `owner_employee_id` + event | `POST /alerts/{id}/assign` | mutation |
| Resolve | `resolveAlert()` | `alerts.status/resolved_at` + event | `POST /alerts/{id}/resolve` | mutation |
| Reopen | `reopenAlert()` | `alerts.status` + event | `POST /alerts/{id}/reopen` | mutation |
| Routing company email | `notificationSettings.companyEmail` | `notification_settings.company_email` | `GET/PUT /notification-settings` | stored |
| Enabled categories | `enabledCategories[]` | `notification_setting_categories` | `GET/PUT /notification-settings` | stored |
| Minimum severity | `minimumSeverity` | `notification_settings.minimum_severity` | `GET/PUT /notification-settings` | stored |
| Frequency | `frequency` | `notification_settings.frequency` | `GET/PUT /notification-settings` | stored |
| Escalation minutes | `escalationAfterMinutes` | `notification_settings.escalation_after_minutes` | `GET/PUT /notification-settings` | stored |
| Escalation recipients | `escalationRecipients` | `notification_settings.escalation_recipients` | `GET/PUT /notification-settings` | stored |
| Include project details | `includeProjectDetails` | `notification_settings.include_project_details` | `GET/PUT /notification-settings` | stored |
| Send critical immediately | `sendCriticalImmediately` | `notification_settings.send_critical_immediately` | `GET/PUT /notification-settings` | stored |
| Quiet hours enabled/from/to | `quietHours*` | `notification_settings.quiet_hours*` | `GET/PUT /notification-settings` | stored |
| Email preview | `EmailPreview` | computed from alert + settings | `POST /alerts/{id}/preview-email` | computed |
| Alerts export | CSV/XLSX | stored + computed | `GET /alerts/export` | mixed |

### 5.9 Reports `/reports`

| UI field | Type field | DB column | API | Kind |
|---|---|---|---|---|
| Report id | `report.id` | `report_definitions.id` | `GET /reports` | stored |
| Title | `report.title` | `report_definitions.title` | `GET /reports` | stored |
| Description | `report.description` | `report_definitions.description` | `GET /reports` | stored |
| Category | `report.category` | `report_definitions.category` | `GET /reports` | stored |
| Formats | `report.formats[]` | `report_definition_formats.format` | `GET /reports` | stored |
| Row count | `report.rows` | computed at request time | `GET /reports` | computed |
| Last generated | `report.lastGenerated` | max `report_runs.completed_at` | `GET /reports` | stored/computed |
| Owner | `report.owner` | `report_definitions.owner` | `GET /reports` | stored |
| Preview rows | `report preview` | computed | `GET /reports/{id}/preview` | computed |
| Download CSV/XLSX | download | computed | `GET /reports/{id}/export` | computed + audit |
| Board pack | computed | computed | `GET /reports/board-pack` | computed |
| Print | browser | none | none | local |

### 5.10 Settings `/settings`

| UI field | Type field | DB column | API | Kind |
|---|---|---|---|---|
| Notification settings block | `notificationSettings.*` | `notification_settings.*` + categories | `GET/PUT /notification-settings` | stored |
| Theme cards | `next-themes` | optional `user_preferences.theme` | `GET/PUT /users/me/preferences` | local by default |
| Operating assumptions | `assumptions.*` | `capacity_assumptions.*` | `GET /capacity/assumptions` | stored (read-only display) |
| Dataset snapshot rows | `metrics[]`, `plans[]` | computed | `GET /dashboard` | computed |
| Active filters | `filters` | none | request context | local |
| Reset scope | `resetFilters()` | none | client only | local |
| Refresh snapshot | `buildDashboardModel()` | none | `GET /dashboard?refresh=1` | computed |
| Export dataset JSON | local | stored/computed | `GET /settings/export?format=json` | computed |
| Export settings | local | stored | `GET /notification-settings/export` | stored |

### 5.11 Fernly `/fernly`

| UI field | Source today | Recommendation |
|---|---|---|
| Accent colour, workspace name, user name, theme | component props / local | persist only if requested: `user_preferences` |
| Tasks, milestones, team, activity, deliverables, velocity | local constants | remain local; no operational tables |
| Task toggle / filters / view | local state | remain local |

---

## 6. Mutation mapping and audit

| User action | Endpoint | Transactional writes | Audit action | Previous/new values |
|---|---|---|---|---|
| Create employee | `POST /employees` | `employees`, `employee_skills` | `CREATE` | null / employee snapshot |
| Edit employee | `PATCH /employees/{id}` | `employees`, skills | `UPDATE` | old / new + changed fields |
| Delete employee | `DELETE /employees/{id}` | `employees.deleted_at` | `DELETE` | old / `{ deleted_at }` |
| Create project | `POST /projects` | `projects` | `CREATE` | null / project |
| Edit project | `PATCH /projects/{id}` | `projects` | `UPDATE` | old / new |
| Delete project | `DELETE /projects/{id}` | `projects.deleted_at` | `DELETE` | old / `{ deleted_at }` |
| Add/edit phase | `POST/PATCH /projects/{id}/phases` | `project_phases` | `CREATE`/`UPDATE` | phase values |
| Add/edit milestone | `POST/PATCH /projects/{id}/milestones` | `project_milestones` | `CREATE`/`UPDATE` | milestone values |
| Record production update | `POST /projects/{id}/metrics` | `project_daily_metrics` + `projects.actual_*` + `last_updated_at` | `UPDATE` (project) + `CREATE` (metric) | both rows |
| Move employee | `POST /movements` | `employee_movements` + end old assignment + create new assignment + update designation | `CREATE`(movement) + `UPDATE`(assignment/employee) | movement + assignment snapshots |
| Change allocation | `POST /movements` (`allocation_change`) | movement + assignment | `CREATE`/`UPDATE` | before/after |
| Acknowledge alert | `POST /alerts/{id}/acknowledge` | `alerts.status` + `alert_events` | `UPDATE` | status before/after + event |
| Assign alert | `POST /alerts/{id}/assign` | `alerts.owner_employee_id` + event | `UPDATE` | owner before/after + event |
| Resolve alert | `POST /alerts/{id}/resolve` | `alerts.status/resolved_at` + event | `UPDATE` | status before/after + event |
| Reopen alert | `POST /alerts/{id}/reopen` | `alerts.status` + event | `UPDATE` | status before/after + event |
| Save notification settings | `PUT /notification-settings` | `notification_settings` + categories | `UPDATE` | old / new settings |
| Save assumptions | `PUT /capacity/assumptions` | `capacity_assumptions` | `UPDATE` | old / new |
| Create user | `POST /users` | `app_users` | `CREATE` | null / user (no password hash) |
| Change role/permissions | `PATCH /users/{id}`, `PUT /users/{id}/permissions` | `app_users.role`, overrides, sessions | `UPDATE` | old / new grants |
| Delete user | `DELETE /users/{id}` | `app_users.deleted_at`, revoke sessions | `DELETE` | old / deactivated |
| Import commit | `POST /imports/{id}/commit` | target tables + `import_batches` + `import_rows` | `IMPORT` | batch summary + counts |
| Report export | `GET /reports/{id}/export` | `report_runs` | `EXPORT` | report, format, filters, row count |
| Login/logout | `/auth/*` | `user_sessions`, `app_users.last_login_at` | `LOGIN`/`LOGOUT` | session metadata |

Audit rows are written by the service layer inside the same transaction. `audit_logs` is read-only via the API; there are no update or delete endpoints.

---

## 7. Permission matrix

| Capability | SUPERUSER | ADMIN | VIEWER |
|---|---|---|---|
| View all dashboard routes | yes | yes | yes |
| Create/edit/delete employees, projects, assignments, movements | yes | configurable | no |
| Record production updates | yes | configurable | no |
| Acknowledge/assign/resolve/reopen alerts | yes | configurable | no |
| Edit notification settings and capacity assumptions | yes | configurable | no |
| Run imports | yes | configurable | no |
| Export CSV/XLSX/JSON | yes | yes | yes |
| Manage users and permission overrides | yes | configurable (default no) | no |
| View audit logs | yes | configurable (default no) | no |
| Export audit logs | yes | configurable (default no) | no |

Effective permission = role default, overridden by `user_permission_overrides`; explicit `DENY` wins. SUPERUSER bypasses checks. The API re-evaluates permission on every request and ignores any client-supplied role or permission claims beyond the signed JWT identity.

Recommended UI behaviour:

- Hide or disable actions the user cannot perform, but always rely on the server response for enforcement.
- Show a clear 403 message if a request is denied despite the UI state.
- Do not render role or permission values from local storage.

---

## 8. Frontend integration plan

The changes are deliberately narrow so the rendered UI does not move.

1. **Add an HTTP service** implementing the existing `DashboardService` interface in `src/lib/services/http.ts`.
2. **Add an auth provider** that calls `/auth/me`, holds the access token in memory, and exposes role/permissions.
3. **Replace `DashboardProvider` internals**:
   - `buildDashboardModel(filters)` → `useQuery(['dashboard', filters], () => api.getDashboard(filters))`.
   - Keep the same `DashboardModel` shape so page components are untouched.
   - `acknowledgeAlert`, `assignAlert`, `resolveAlert`, `reopenAlert`, `updateNotificationSettings` → mutations that call the API, then invalidate/refetch the dashboard and alerts queries.
   - Optimistic updates are optional; when used, roll back on error and always reconcile with the server response.
4. **Add CRUD surfaces** without redesigning existing pages:
   - “Add” and row-level “Edit/Delete” actions appear in the existing page headers/tables using the existing button, dialog, and toast components.
   - Project and employee drawers gain edit mode using existing form controls.
   - Confirmation dialogs use the existing dialog primitives.
5. **Add import and export UI** using the existing panel/table/dialog style; no new visual language.
6. **Add login** as the only new route; redirect unauthenticated users there. Preserve the dashboard shell after login.
7. **Add user management and audit views** behind permissions, using the same table/panel patterns.
8. **Remove demo-only mutation paths** (`overrides` map, local notification state) once the API equivalents exist.
9. **Keep client-only state** for filters, sort, pagination, drawers, chart toggles, theme (unless persisted), and Fernly.

### 8.1 Environment

```env
# frontend
NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1
```

Production uses the deployed backend URL. No database URL, JWT secret, or service credential is ever placed in a `NEXT_PUBLIC_*` variable.

### 8.2 CORS and cookies

- Backend allows only the configured frontend origin(s) plus optional `CORS_ORIGIN_REGEX` matches.
- Refresh token is `HttpOnly`, `Secure` in production, `SameSite=Lax` for a same-origin frontend/backend (or `SameSite=None; Secure` when the API is on a separate site).
- Access token is short-lived and sent in the `Authorization` header.

---

## 9. Data-validation rules visible in the UI

| Surface | Rule | Server enforcement |
|---|---|---|
| Employee create/edit | name, email, designation, type, location, joined date required; email unique; manager not self; allocation 0–100 | 422/409 |
| Project create/edit | code unique; name, client, business unit, work type, priority, four managers, dates, ETA, planned AHT > 0 | 422/409 |
| Phase/milestone | dates valid; status enum; progress 0–1 | 422 |
| Assignment | allocation 0–100; total active allocation ≤ 100; start ≤ end | 409 |
| Movement | employee/project/designation exist; allocations 0–100; effective date valid | 422 |
| Production update | project exists; date valid; units ≥ 0; AHT ≥ 0 | 422 |
| Alert action | alert exists and is not soft-deleted; target status transition valid | 409 |
| Notification settings | valid email(s); severity/frequency enums; escalation 0–1440; quiet hours valid | 422 |
| Capacity assumptions | ranges per schema checks | 422 |
| User management | email unique; role enum; cannot delete/demote the last active SUPERUSER | 409 |
| Import | sheet/header/mapping valid; per-row errors collected; duplicates detected; commit all-or-nothing | 422/409 |

---

## 10. What stays exactly the same

- Route structure and navigation labels.
- Page layout, grids, panels, cards, tables, drawers, dialogs, charts, colours, typography, spacing, animation, responsive breakpoints.
- All displayed terminology and column headers.
- All KPI, RAG, ETA, AHT, utilisation, capacity, recommendation, and alert formulas.
- CSV export contents and filenames (extended with XLSX, not replaced).
- Filter semantics and the demo snapshot’s initial appearance.
- Fernly as a self-contained workspace demo.

## 11. What intentionally changes

- Data comes from PostgreSQL through FastAPI instead of `createBaseSnapshot()`/`buildDashboardModel()`.
- Alerts and notification settings persist across reloads and users.
- CRUD, imports, exports, audit logs, user management, and login are added.
- Historical charts use stored snapshots rather than synthetic curves, while keeping the same visual output for the seeded period.
- Authorisation is enforced by the API, not just by hidden controls.

---

## 12. Approval checklist

Please confirm or amend before I create migrations and backend code:

1. `DashboardModel` remains the aggregate read contract, so page components keep their current props.
2. UUID primary keys plus `FKL-*` display codes.
3. Current project, allocation, status, available hours, previous project, and last movement are derived from assignments/movements, not duplicated on `employees`.
4. Alert workflow endpoints are the four explicit actions plus notes; history is append-only.
5. Notification settings and capacity assumptions are persisted singletons.
6. CSV + XLSX exports; PDF remains print-to-PDF.
7. Reports are generated from live data and recorded in `report_runs`.
8. Import flow is inspect → map → validate → preview → transactional commit.
9. Fernly stays local-only.
10. Login is the only new route; user management and audit views are permission-gated.
11. Local and production configuration follow the environment plan above, with no secrets in the frontend.

Once these are approved, the implementation order is: Alembic + models → auth/RBAC → read endpoints and seed → frontend read integration → CRUD → alerts/settings → imports/exports → audit → tests → deployment docs.
