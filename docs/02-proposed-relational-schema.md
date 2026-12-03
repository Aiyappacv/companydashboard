# Proposed PostgreSQL Relational Schema

**Status:** Proposal for approval. This document is not a migration and has not been applied to `company_db`.

**Target database:** PostgreSQL 18, database `company_db` (created manually by you).
**Backend:** Python FastAPI + SQLAlchemy 2.x + Pydantic v2 + Alembic.
**Frontend:** existing Next.js dashboard, preserving current routes and UI.

---

## 1. Design conventions

| Convention | Decision |
|---|---|
| Primary keys | UUID (`gen_random_uuid()`) for business entities and users; `BIGSERIAL` for append-only logs/rows |
| Human-readable IDs | Separate unique `*_code` columns (`FKL-001`, `FKL-1042`); never used as the database PK |
| Naming | `snake_case`, plural table names, singular column names |
| Timestamps | `TIMESTAMPTZ` in UTC; API returns ISO-8601 |
| Business dates | `DATE` for joined dates, start/end dates, ETAs, effective dates |
| Percentages | `NUMERIC(5,2)` in the range 0–100, matching the UI |
| Ratios | `NUMERIC(5,4)` in the range 0–1 for utilisation, progress, tolerance |
| Money | none in the current dashboard |
| Soft deletion | `deleted_at TIMESTAMPTZ NULL` on entities that participate in history; active queries exclude deleted rows |
| Historical records | assignments, movements, snapshots, alert events, import rows, audit logs are append/versioned, not hard-deleted |
| Audit | service-layer write in the same transaction, with optional DB trigger as defence in depth |
| Derived values | computed by the backend from source tables; no user-entered KPI, RAG, ETA, AHT variance, or capacity gap columns |
| Enums | PostgreSQL enum types for stable domains; lookup tables for editable reference data |
| Secrets | never stored in the database except password/refresh-token hashes; database and JWT secrets live in environment variables |

Required extensions:

```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS citext;     -- case-insensitive email
```

---

## 2. Enum types

```text
app_role                 SUPERUSER, ADMIN, VIEWER
permission_effect        GRANT, DENY

employment_type          FTE, CONTRACT
employee_lifecycle       ACTIVE, ON_LEAVE, EXITED
manager_role             PM, AM, OM, SM
deployment_status        ALLOCATED, PARTIALLY_ALLOCATED, AVAILABLE, ON_LEAVE

priority                 high, medium, low
work_type                voice, non_voice, back_office, quality, data, blended
project_lifecycle        active, completed, on_hold, cancelled
milestone_status         complete, in_progress, pending, missed
phase_name               feasibility, pilot, production, rework

movement_type            transfer, promotion, allocation_change, onboarding, release

rag_status               on_track, at_risk, delayed
capacity_recommendation  add, reduce, maintain, investigate

alert_severity           critical, high, medium, low
alert_status             open, acknowledged, resolved
alert_category           eta_risk, headcount_shortage, excess_capacity,
                         aht_threshold, progress_behind, utilization,
                         missing_update, operational
notification_frequency   immediate, hourly, daily, weekly

report_category          delivery, workforce, capacity, productivity, governance
report_format            CSV, XLSX, PDF
report_run_status        queued, generated, failed

import_entity_type       employees, projects, assignments, movements, production_updates
import_status            uploaded, validated, committed, failed, cancelled
import_row_status        pending, valid, error, duplicate, committed, skipped

audit_action             CREATE, UPDATE, DELETE, IMPORT, EXPORT, LOGIN, LOGOUT
theme_choice             light, dark, system
```

RAG, capacity recommendation, deployment status, and derived AHT/progress are **not stored** as editable columns. They are computed by the API using the existing formulas.

---

## 3. Reference data

### 3.1 `designations`

| Column | Type | Constraints |
|---|---|---|
| `id` | `SMALLSERIAL` | PK |
| `name` | `VARCHAR(64)` | NOT NULL, UNIQUE |
| `level` | `SMALLINT` | NOT NULL DEFAULT 1 |
| `is_leadership` | `BOOLEAN` | NOT NULL DEFAULT FALSE |
| `sort_order` | `SMALLINT` | NOT NULL DEFAULT 0 |

Seed: Analyst, Senior Analyst, Team Lead, QA Specialist, Trainer, Project Manager, AM, OM, SM.

### 3.2 `locations`

| Column | Type | Constraints |
|---|---|---|
| `id` | `SMALLSERIAL` | PK |
| `name` | `VARCHAR(64)` | NOT NULL, UNIQUE |
| `region` | `VARCHAR(64)` | NULL |
| `timezone` | `VARCHAR(64)` | NULL |

Seed: Bengaluru, Pune, Kochi, Hyderabad, Remote.

### 3.3 `skills`

| Column | Type | Constraints |
|---|---|---|
| `id` | `SERIAL` | PK |
| `name` | `VARCHAR(80)` | NOT NULL, UNIQUE |

Seed the skills currently attached to designations (customer handling, CRM, process adherence, etc.).

### 3.4 `clients`

| Column | Type | Constraints |
|---|---|---|
| `id` | `SMALLSERIAL` | PK |
| `name` | `VARCHAR(120)` | NOT NULL, UNIQUE |
| `is_active` | `BOOLEAN` | NOT NULL DEFAULT TRUE |

Seed: Northwind Retail, Meridian Insurance, Aster Bank, Lumen AI Labs, LedgerWorks.

### 3.5 `business_units`

| Column | Type | Constraints |
|---|---|---|
| `id` | `SMALLSERIAL` | PK |
| `name` | `VARCHAR(120)` | NOT NULL, UNIQUE |
| `is_active` | `BOOLEAN` | NOT NULL DEFAULT TRUE |

Seed: Customer Experience, Insurance Operations, Financial Services, Data Services, Finance Operations.

---

## 4. Identity and access

### 4.1 `app_users`

| Column | Type | Constraints |
|---|---|---|
| `id` | `UUID` | PK, default `gen_random_uuid()` |
| `email` | `CITEXT` | NOT NULL, UNIQUE |
| `password_hash` | `TEXT` | NOT NULL (Argon2id) |
| `full_name` | `VARCHAR(120)` | NOT NULL |
| `role` | `app_role` | NOT NULL DEFAULT `VIEWER` |
| `employee_id` | `UUID` | NULL, UNIQUE, FK `employees(id)` `ON DELETE SET NULL` |
| `is_active` | `BOOLEAN` | NOT NULL DEFAULT TRUE |
| `must_change_password` | `BOOLEAN` | NOT NULL DEFAULT TRUE |
| `last_login_at` | `TIMESTAMPTZ` | NULL |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `deleted_at` | `TIMESTAMPTZ` | NULL |
| `created_by_user_id` | `UUID` | NULL, FK `app_users(id)` |

Indexes: `(role)`, `(is_active)`, `(deleted_at)`, `(employee_id)`.

### 4.2 `user_sessions`

| Column | Type | Constraints |
|---|---|---|
| `id` | `UUID` | PK, default `gen_random_uuid()` |
| `user_id` | `UUID` | NOT NULL, FK `app_users(id)` `ON DELETE CASCADE` |
| `refresh_token_hash` | `TEXT` | NOT NULL, UNIQUE |
| `expires_at` | `TIMESTAMPTZ` | NOT NULL |
| `revoked_at` | `TIMESTAMPTZ` | NULL |
| `ip_address` | `INET` | NULL |
| `user_agent` | `TEXT` | NULL |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

Indexes: `(user_id, revoked_at)`, `(expires_at)`.

### 4.3 `permissions`

| Column | Type | Constraints |
|---|---|---|
| `key` | `VARCHAR(80)` | PK |
| `description` | `TEXT` | NOT NULL |
| `category` | `VARCHAR(40)` | NOT NULL |
| `is_sensitive` | `BOOLEAN` | NOT NULL DEFAULT FALSE |

Seed keys:

```text
employees.read        employees.write        employees.delete
employees.import      employees.export

projects.read         projects.write         projects.delete
projects.import       projects.export

assignments.read      assignments.write      assignments.delete
movements.read        movements.write

alerts.read            alerts.write
capacity.read          capacity.write
productivity.read
reports.read           reports.export
settings.read          settings.write
users.read             users.write
audit.read             audit.export
imports.read           imports.write
exports.run
```

### 4.4 `role_permissions`

| Column | Type | Constraints |
|---|---|---|
| `role` | `app_role` | PK part |
| `permission_key` | `VARCHAR(80)` | PK part, FK `permissions(key)` `ON DELETE CASCADE` |

Composite PK `(role, permission_key)`.

### 4.5 `user_permission_overrides`

| Column | Type | Constraints |
|---|---|---|
| `user_id` | `UUID` | PK part, FK `app_users(id)` `ON DELETE CASCADE` |
| `permission_key` | `VARCHAR(80)` | PK part, FK `permissions(key)` `ON DELETE CASCADE` |
| `effect` | `permission_effect` | NOT NULL (`GRANT` or `DENY`) |
| `granted_by_user_id` | `UUID` | NULL, FK `app_users(id)` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

Resolution order: SUPERUSER bypasses checks; otherwise effective permission = role default, overridden by an explicit user `GRANT`/`DENY`. `DENY` wins if both somehow exist.

### 4.6 Role defaults

| Permission group | SUPERUSER | ADMIN | VIEWER |
|---|---|---|---|
| Dashboard/read (`employees.read`, `projects.read`, `assignments.read`, `movements.read`, `alerts.read`, `capacity.read`, `productivity.read`, `reports.read`, `settings.read`) | yes | yes | yes |
| Operational write (`employees.write`, `projects.write`, `assignments.write`, `movements.write`, `alerts.write`, `capacity.write`, `settings.write`) | yes | yes, configurable | no |
| Delete (`*.delete`) | yes | yes, configurable | no |
| Import (`*.import`, `imports.write`) | yes | yes, configurable | no |
| Export (`*.export`, `exports.run`, `reports.export`) | yes | yes | yes |
| User management (`users.read`, `users.write`) | yes | no by default, grantable | no |
| Audit (`audit.read`, `audit.export`) | yes | no by default, grantable | no |

`ADMIN` permissions are editable by `SUPERUSER` through `user_permission_overrides`; the role default is a starting point, not a hard-coded ceiling.

---

## 5. Workforce

### 5.1 `employees`

| Column | Type | Constraints |
|---|---|---|
| `id` | `UUID` | PK, default `gen_random_uuid()` |
| `employee_code` | `VARCHAR(16)` | NOT NULL, UNIQUE (e.g. `FKL-001`) |
| `full_name` | `VARCHAR(120)` | NOT NULL |
| `email` | `CITEXT` | NOT NULL, UNIQUE |
| `designation_id` | `SMALLINT` | NOT NULL, FK `designations(id)` `ON DELETE RESTRICT` |
| `employment_type` | `employment_type` | NOT NULL |
| `manager_id` | `UUID` | NULL, FK `employees(id)` `ON DELETE SET NULL` |
| `manager_role` | `manager_role` | NULL |
| `location_id` | `SMALLINT` | NOT NULL, FK `locations(id)` `ON DELETE RESTRICT` |
| `joined_on` | `DATE` | NOT NULL |
| `weekly_capacity_hours` | `NUMERIC(5,2)` | NOT NULL DEFAULT 40, CHECK 0–168 |
| `expected_aht_seconds` | `NUMERIC(8,2)` | NOT NULL DEFAULT 0, CHECK >= 0 |
| `actual_aht_seconds` | `NUMERIC(8,2)` | NOT NULL DEFAULT 0, CHECK >= 0 |
| `production_progress` | `NUMERIC(6,4)` | NOT NULL DEFAULT 0, CHECK 0–1.2 |
| `employment_status` | `employee_lifecycle` | NOT NULL DEFAULT `ACTIVE` |
| `avatar_tint` | `VARCHAR(7)` | NULL |
| `notes` | `TEXT` | NULL |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `deleted_at` | `TIMESTAMPTZ` | NULL |
| `created_by_user_id` | `UUID` | NULL, FK `app_users(id)` |
| `updated_by_user_id` | `UUID` | NULL, FK `app_users(id)` |

Constraints and indexes:

- `CHECK (manager_id IS DISTINCT FROM id)`.
- `CHECK ((manager_role IS NULL) OR (manager_role IS NOT NULL AND employment_type = 'FTE'))` is **not** enforced because contract managers may exist later.
- Index `(manager_id)`, `(designation_id)`, `(manager_role)`, `(employment_status)`, `(deleted_at)`.
- Partial index for active people: `(id) WHERE deleted_at IS NULL AND employment_status <> 'EXITED'`.

Derived, not stored on `employees`:

- Current project, current allocation, available hours, previous project, last movement date, deployment status. These come from `project_assignments`, `employee_movements`, and `employee_productivity_snapshots`.

### 5.2 `employee_skills`

| Column | Type | Constraints |
|---|---|---|
| `employee_id` | `UUID` | PK part, FK `employees(id)` `ON DELETE CASCADE` |
| `skill_id` | `INTEGER` | PK part, FK `skills(id)` `ON DELETE CASCADE` |
| `proficiency` | `SMALLINT` | NULL, CHECK 1–5 |

### 5.3 `project_assignments`

| Column | Type | Constraints |
|---|---|---|
| `id` | `UUID` | PK, default `gen_random_uuid()` |
| `project_id` | `UUID` | NOT NULL, FK `projects(id)` `ON DELETE RESTRICT` |
| `employee_id` | `UUID` | NOT NULL, FK `employees(id)` `ON DELETE RESTRICT` |
| `role_designation_id` | `SMALLINT` | NOT NULL, FK `designations(id)` `ON DELETE RESTRICT` |
| `allocation_percent` | `NUMERIC(5,2)` | NOT NULL, CHECK 0–100 |
| `start_date` | `DATE` | NOT NULL |
| `end_date` | `DATE` | NULL, CHECK `end_date >= start_date` |
| `employment_type` | `employment_type` | NOT NULL |
| `is_primary` | `BOOLEAN` | NOT NULL DEFAULT TRUE |
| `notes` | `TEXT` | NULL |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `deleted_at` | `TIMESTAMPTZ` | NULL |
| `created_by_user_id` | `UUID` | NULL, FK `app_users(id)` |
| `updated_by_user_id` | `UUID` | NULL, FK `app_users(id)` |

Constraints and indexes:

- Partial unique index: one active primary assignment per employee:
  ```sql
  CREATE UNIQUE INDEX uq_employee_active_primary_assignment
    ON project_assignments (employee_id)
    WHERE is_primary
      AND end_date IS NULL
      AND deleted_at IS NULL;
  ```
- Index `(project_id, end_date)`, `(employee_id, start_date DESC)`, `(deleted_at)`.
- Application validation keeps the sum of active allocation per employee ≤ 100% unless an explicit over-allocation override is added later.
- Ending an assignment sets `end_date`; it is not deleted. `deleted_at` is reserved for correcting a mistakenly created row.

### 5.4 `employee_movements`

| Column | Type | Constraints |
|---|---|---|
| `id` | `UUID` | PK, default `gen_random_uuid()` |
| `employee_id` | `UUID` | NOT NULL, FK `employees(id)` `ON DELETE RESTRICT` |
| `movement_type` | `movement_type` | NOT NULL |
| `previous_project_id` | `UUID` | NULL, FK `projects(id)` `ON DELETE RESTRICT` |
| `new_project_id` | `UUID` | NULL, FK `projects(id)` `ON DELETE RESTRICT` |
| `previous_designation_id` | `SMALLINT` | NOT NULL, FK `designations(id)` `ON DELETE RESTRICT` |
| `new_designation_id` | `SMALLINT` | NOT NULL, FK `designations(id)` `ON DELETE RESTRICT` |
| `effective_date` | `DATE` | NOT NULL |
| `allocation_before` | `NUMERIC(5,2)` | NOT NULL, CHECK 0–100 |
| `allocation_after` | `NUMERIC(5,2)` | NOT NULL, CHECK 0–100 |
| `reason` | `TEXT` | NOT NULL |
| `approved_by_employee_id` | `UUID` | NULL, FK `employees(id)` `ON DELETE SET NULL` |
| `approved_by_user_id` | `UUID` | NULL, FK `app_users(id)` `ON DELETE SET NULL` |
| `created_by_user_id` | `UUID` | NULL, FK `app_users(id)` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

- Append-only. Corrections are made by recording a reversing movement, not by editing/deleting history.
- Index `(employee_id, effective_date DESC)`, `(new_project_id, effective_date)`, `(previous_project_id, effective_date)`.

### 5.5 `employee_productivity_snapshots`

| Column | Type | Constraints |
|---|---|---|
| `id` | `UUID` | PK, default `gen_random_uuid()` |
| `employee_id` | `UUID` | NOT NULL, FK `employees(id)` `ON DELETE RESTRICT` |
| `project_id` | `UUID` | NULL, FK `projects(id)` `ON DELETE RESTRICT` |
| `week_start_date` | `DATE` | NOT NULL |
| `week_end_date` | `DATE` | NOT NULL, CHECK `week_end_date >= week_start_date` |
| `expected_aht_seconds` | `NUMERIC(8,2)` | NOT NULL, CHECK >= 0 |
| `actual_aht_seconds` | `NUMERIC(8,2)` | NOT NULL, CHECK >= 0 |
| `units_processed` | `BIGINT` | NOT NULL DEFAULT 0, CHECK >= 0 |
| `allocation_percent` | `NUMERIC(5,2)` | NOT NULL, CHECK 0–100 |
| `source` | `VARCHAR(24)` | NOT NULL DEFAULT `system` (`manual`, `import`, `system`) |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

- Unique index on `(employee_id, COALESCE(project_id, '00000000-0000-0000-0000-000000000000'::uuid), week_start_date)`.
- Index `(project_id, week_start_date)`, `(employee_id, week_start_date DESC)`.
- This table supplies the heatmap and the employee AHT trend. The latest snapshot updates `employees.actual_aht_seconds` transactionally.

---

## 6. Delivery

### 6.1 `projects`

| Column | Type | Constraints |
|---|---|---|
| `id` | `UUID` | PK, default `gen_random_uuid()` |
| `project_code` | `VARCHAR(24)` | NOT NULL, UNIQUE (e.g. `FKL-1042`) |
| `name` | `VARCHAR(160)` | NOT NULL |
| `client_id` | `SMALLINT` | NOT NULL, FK `clients(id)` `ON DELETE RESTRICT` |
| `business_unit_id` | `SMALLINT` | NOT NULL, FK `business_units(id)` `ON DELETE RESTRICT` |
| `work_type` | `work_type` | NOT NULL |
| `priority` | `priority` | NOT NULL DEFAULT `medium` |
| `lifecycle_status` | `project_lifecycle` | NOT NULL DEFAULT `active` |
| `manager_employee_id` | `UUID` | NOT NULL, FK `employees(id)` `ON DELETE RESTRICT` |
| `assistant_manager_employee_id` | `UUID` | NOT NULL, FK `employees(id)` `ON DELETE RESTRICT` |
| `operations_manager_employee_id` | `UUID` | NOT NULL, FK `employees(id)` `ON DELETE RESTRICT` |
| `senior_manager_employee_id` | `UUID` | NOT NULL, FK `employees(id)` `ON DELETE RESTRICT` |
| `start_date` | `DATE` | NOT NULL |
| `end_date` | `DATE` | NOT NULL, CHECK `end_date >= start_date` |
| `eta_date` | `DATE` | NOT NULL |
| `project_aht_seconds` | `NUMERIC(8,2)` | NOT NULL, CHECK > 0 |
| `actual_aht_seconds` | `NUMERIC(8,2)` | NOT NULL, CHECK >= 0 |
| `planned_production_units` | `BIGINT` | NOT NULL, CHECK >= 0 |
| `actual_production_units` | `BIGINT` | NOT NULL DEFAULT 0, CHECK >= 0 |
| `last_updated_at` | `TIMESTAMPTZ` | NOT NULL |
| `tint_hex` | `VARCHAR(7)` | NULL |
| `notes` | `TEXT` | NULL |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `deleted_at` | `TIMESTAMPTZ` | NULL |
| `created_by_user_id` | `UUID` | NULL, FK `app_users(id)` |
| `updated_by_user_id` | `UUID` | NULL, FK `app_users(id)` |

Indexes: `(client_id)`, `(business_unit_id)`, `(priority)`, `(lifecycle_status)`, `(manager_employee_id)`, `(eta_date)`, `(deleted_at)`.

> The overview’s “active projects” count currently means `actualProduction < plannedProduction`. The API preserves that rule, additionally excluding deleted and non-active lifecycle rows only when the lifecycle status is explicitly set to completed/cancelled. With the seed all projects remain active, so the initial count is unchanged.

Manager scopes:

- `project_managers` is a **view**, not a table. It reads employees with `manager_role IS NOT NULL` and derives `projectIds` from the four project manager foreign keys, matching the current `buildManagers()` logic.
- `avatarTint` comes from `employees.avatar_tint`.

### 6.2 `project_phases`

| Column | Type | Constraints |
|---|---|---|
| `id` | `UUID` | PK, default `gen_random_uuid()` |
| `project_id` | `UUID` | NOT NULL, FK `projects(id)` `ON DELETE CASCADE` |
| `phase_name` | `phase_name` | NOT NULL |
| `start_date` | `DATE` | NOT NULL |
| `end_date` | `DATE` | NOT NULL, CHECK `end_date >= start_date` |
| `status` | `milestone_status` | NOT NULL |
| `sequence` | `SMALLINT` | NOT NULL |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `deleted_at` | `TIMESTAMPTZ` | NULL |

Unique `(project_id, phase_name)`. Index `(project_id, sequence)`.

### 6.3 `project_milestones`

| Column | Type | Constraints |
|---|---|---|
| `id` | `UUID` | PK, default `gen_random_uuid()` |
| `project_id` | `UUID` | NOT NULL, FK `projects(id)` `ON DELETE CASCADE` |
| `name` | `VARCHAR(160)` | NOT NULL |
| `due_date` | `DATE` | NOT NULL |
| `status` | `milestone_status` | NOT NULL |
| `progress` | `NUMERIC(5,4)` | NOT NULL DEFAULT 0, CHECK 0–1 |
| `sequence` | `SMALLINT` | NOT NULL |
| `completed_at` | `TIMESTAMPTZ` | NULL |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `deleted_at` | `TIMESTAMPTZ` | NULL |

Index `(project_id, sequence)`, `(status)`.

### 6.4 `project_daily_metrics`

| Column | Type | Constraints |
|---|---|---|
| `id` | `BIGSERIAL` | PK |
| `project_id` | `UUID` | NOT NULL, FK `projects(id)` `ON DELETE CASCADE` |
| `metric_date` | `DATE` | NOT NULL |
| `cumulative_production_units` | `BIGINT` | NOT NULL, CHECK >= 0 |
| `actual_aht_seconds` | `NUMERIC(8,2)` | NOT NULL, CHECK >= 0 |
| `source` | `VARCHAR(24)` | NOT NULL DEFAULT `manual` (`manual`, `import`, `system`) |
| `reported_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `notes` | `TEXT` | NULL |
| `created_by_user_id` | `UUID` | NULL, FK `app_users(id)` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

- Unique `(project_id, metric_date)`. Upserts correct a day’s value without deleting history.
- The latest row is the current production/AHT snapshot; creating one also updates `projects.actual_production_units`, `projects.actual_aht_seconds`, and `projects.last_updated_at` in the same transaction.
- This table replaces `cumulativeProduction()`’s synthetic reconstruction for live data. Seeded rows reproduce the current chart shape.

---

## 7. Alerts and operating settings

### 7.1 `alerts`

| Column | Type | Constraints |
|---|---|---|
| `id` | `UUID` | PK, default `gen_random_uuid()` |
| `alert_code` | `VARCHAR(160)` | NOT NULL, UNIQUE (deterministic signal key) |
| `project_id` | `UUID` | NOT NULL, FK `projects(id)` `ON DELETE RESTRICT` |
| `severity` | `alert_severity` | NOT NULL |
| `category` | `alert_category` | NOT NULL |
| `title` | `VARCHAR(240)` | NOT NULL |
| `description` | `TEXT` | NOT NULL |
| `detected_at` | `TIMESTAMPTZ` | NOT NULL |
| `owner_employee_id` | `UUID` | NULL, FK `employees(id)` `ON DELETE SET NULL` |
| `metric_text` | `VARCHAR(160)` | NOT NULL |
| `threshold_text` | `VARCHAR(160)` | NOT NULL |
| `recommended_action` | `TEXT` | NOT NULL |
| `status` | `alert_status` | NOT NULL DEFAULT `open` |
| `source` | `VARCHAR(40)` | NOT NULL DEFAULT `signal_engine` |
| `first_seen_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `last_seen_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `resolved_at` | `TIMESTAMPTZ` | NULL |
| `resolved_by_user_id` | `UUID` | NULL, FK `app_users(id)` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `deleted_at` | `TIMESTAMPTZ` | NULL |

Indexes: `(status, severity, detected_at DESC)`, `(project_id, status)`, `(owner_employee_id)`, `(category)`.

Signal generation:

- The backend runs the existing `computeAlerts()` rules.
- `alert_code` is deterministic, e.g. `eta_risk:FKL-1042`, `headcount_shortage:FKL-1043`, `aht_threshold:FKL-1047`, `missing_update:FKL-1044`.
- On regeneration, an existing open/acknowledged alert has `last_seen_at` and current metric/threshold/rationale refreshed; its `status`, owner, and history are preserved.
- A resolved alert is not silently reopened by a generator. A new occurrence gets a date-suffixed code (`eta_risk:FKL-1042:2026-12-03`) or an explicit reopen action.
- Seeded alerts use the current snapshot’s generated signal set and initial history.

### 7.2 `alert_events`

| Column | Type | Constraints |
|---|---|---|
| `id` | `UUID` | PK, default `gen_random_uuid()` |
| `alert_id` | `UUID` | NOT NULL, FK `alerts(id)` `ON DELETE CASCADE` |
| `occurred_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `actor_user_id` | `UUID` | NULL, FK `app_users(id)` `ON DELETE SET NULL` |
| `actor_label` | `VARCHAR(120)` | NOT NULL (system engine or user display name) |
| `action` | `VARCHAR(80)` | NOT NULL (Detected, Acknowledged, Assigned, Resolved, Reopened, Note) |
| `note` | `TEXT` | NULL |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

Append-only. Index `(alert_id, occurred_at DESC)`.

### 7.3 `notification_settings`

Singleton row.

| Column | Type | Constraints |
|---|---|---|
| `id` | `SMALLINT` | PK, `CHECK (id = 1)` |
| `company_email` | `CITEXT` | NOT NULL |
| `minimum_severity` | `alert_severity` | NOT NULL DEFAULT `high` |
| `frequency` | `notification_frequency` | NOT NULL DEFAULT `immediate` |
| `escalation_after_minutes` | `SMALLINT` | NOT NULL DEFAULT 30, CHECK 0–1440 |
| `escalation_recipients` | `TEXT[]` | NOT NULL DEFAULT `'{}'` |
| `include_project_details` | `BOOLEAN` | NOT NULL DEFAULT TRUE |
| `send_critical_immediately` | `BOOLEAN` | NOT NULL DEFAULT TRUE |
| `quiet_hours_enabled` | `BOOLEAN` | NOT NULL DEFAULT TRUE |
| `quiet_hours_start` | `TIME` | NOT NULL DEFAULT `22:00` |
| `quiet_hours_end` | `TIME` | NOT NULL DEFAULT `07:00` |
| `updated_by_user_id` | `UUID` | NULL, FK `app_users(id)` |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

`escalation_recipients` is stored as an array so the current comma-separated input round-trips cleanly. The API accepts/returns a comma-separated string for UI compatibility.

### 7.4 `notification_setting_categories`

| Column | Type | Constraints |
|---|---|---|
| `setting_id` | `SMALLINT` | PK part, FK `notification_settings(id)` `ON DELETE CASCADE`, `CHECK (setting_id = 1)` |
| `category` | `alert_category` | PK part |

Seed all seven categories currently enabled (`eta_risk`, `headcount_shortage`, `excess_capacity`, `aht_threshold`, `progress_behind`, `utilization`, `operational`). `missing_update` is available but not enabled by default.

### 7.5 `capacity_assumptions`

Singleton row.

| Column | Type | Constraints |
|---|---|---|
| `id` | `SMALLINT` | PK, `CHECK (id = 1)` |
| `hours_per_day` | `NUMERIC(4,2)` | NOT NULL DEFAULT 8, CHECK 0–24 |
| `target_utilization` | `NUMERIC(5,4)` | NOT NULL DEFAULT 0.85, CHECK 0–1 |
| `contract_fte_factor` | `NUMERIC(5,4)` | NOT NULL DEFAULT 0.85, CHECK 0–1 |
| `add_threshold` | `NUMERIC(4,2)` | NOT NULL DEFAULT 1.2, CHECK >= 0 |
| `reduce_threshold` | `NUMERIC(4,2)` | NOT NULL DEFAULT 1.2, CHECK >= 0 |
| `aht_tolerance` | `NUMERIC(5,4)` | NOT NULL DEFAULT 0.08, CHECK 0–1 |
| `updated_by_user_id` | `UUID` | NULL, FK `app_users(id)` |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

The settings page currently displays these as read-only. The API exposes write access so an authorised admin can later configure them without a schema change.

---

## 8. Reports, imports, audit, preferences

### 8.1 `report_definitions`

| Column | Type | Constraints |
|---|---|---|
| `id` | `VARCHAR(80)` | PK (slug, e.g. `delivery-portfolio-register`) |
| `title` | `VARCHAR(160)` | NOT NULL |
| `description` | `TEXT` | NOT NULL |
| `category` | `report_category` | NOT NULL |
| `owner` | `VARCHAR(120)` | NOT NULL |
| `preview_columns` | `JSONB` | NOT NULL DEFAULT `'[]'` |
| `is_active` | `BOOLEAN` | NOT NULL DEFAULT TRUE |
| `sort_order` | `SMALLINT` | NOT NULL DEFAULT 0 |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

### 8.2 `report_definition_formats`

| Column | Type | Constraints |
|---|---|---|
| `report_id` | `VARCHAR(80)` | PK part, FK `report_definitions(id)` `ON DELETE CASCADE` |
| `format` | `report_format` | PK part |

Seed the current `CSV` and `PDF` labels. Add `XLSX` for the required Excel export. PDF remains a print-to-PDF action unless a renderer is added.

### 8.3 `report_runs`

| Column | Type | Constraints |
|---|---|---|
| `id` | `UUID` | PK, default `gen_random_uuid()` |
| `report_id` | `VARCHAR(80)` | NOT NULL, FK `report_definitions(id)` `ON DELETE RESTRICT` |
| `requested_by_user_id` | `UUID` | NULL, FK `app_users(id)` `ON DELETE SET NULL` |
| `format` | `report_format` | NOT NULL |
| `filters` | `JSONB` | NOT NULL DEFAULT `'{}'` |
| `row_count` | `INTEGER` | NOT NULL DEFAULT 0 |
| `file_name` | `VARCHAR(200)` | NULL |
| `storage_key` | `TEXT` | NULL |
| `status` | `report_run_status` | NOT NULL DEFAULT `queued` |
| `error_message` | `TEXT` | NULL |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `completed_at` | `TIMESTAMPTZ` | NULL |
| `expires_at` | `TIMESTAMPTZ` | NULL |

Index `(report_id, created_at DESC)`, `(requested_by_user_id)`.

### 8.4 `import_batches`

| Column | Type | Constraints |
|---|---|---|
| `id` | `UUID` | PK, default `gen_random_uuid()` |
| `entity_type` | `import_entity_type` | NOT NULL |
| `original_file_name` | `VARCHAR(255)` | NOT NULL |
| `sheet_name` | `VARCHAR(120)` | NULL |
| `header_row` | `SMALLINT` | NOT NULL DEFAULT 1 |
| `column_mapping` | `JSONB` | NOT NULL DEFAULT `'{}'` |
| `status` | `import_status` | NOT NULL DEFAULT `uploaded` |
| `total_rows` | `INTEGER` | NOT NULL DEFAULT 0 |
| `valid_rows` | `INTEGER` | NOT NULL DEFAULT 0 |
| `error_rows` | `INTEGER` | NOT NULL DEFAULT 0 |
| `duplicate_rows` | `INTEGER` | NOT NULL DEFAULT 0 |
| `inserted_rows` | `INTEGER` | NOT NULL DEFAULT 0 |
| `updated_rows` | `INTEGER` | NOT NULL DEFAULT 0 |
| `skipped_rows` | `INTEGER` | NOT NULL DEFAULT 0 |
| `summary` | `JSONB` | NOT NULL DEFAULT `'{}'` |
| `error_message` | `TEXT` | NULL |
| `uploaded_by_user_id` | `UUID` | NOT NULL, FK `app_users(id)` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `validated_at` | `TIMESTAMPTZ` | NULL |
| `committed_at` | `TIMESTAMPTZ` | NULL |

Index `(status, created_at DESC)`, `(uploaded_by_user_id)`.

### 8.5 `import_rows`

| Column | Type | Constraints |
|---|---|---|
| `id` | `BIGSERIAL` | PK |
| `batch_id` | `UUID` | NOT NULL, FK `import_batches(id)` `ON DELETE CASCADE` |
| `row_number` | `INTEGER` | NOT NULL |
| `raw_data` | `JSONB` | NOT NULL |
| `normalized_data` | `JSONB` | NULL |
| `status` | `import_row_status` | NOT NULL DEFAULT `pending` |
| `duplicate_entity_id` | `TEXT` | NULL |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

Unique `(batch_id, row_number)`. Index `(batch_id, status)`.

### 8.6 `import_row_errors`

| Column | Type | Constraints |
|---|---|---|
| `id` | `BIGSERIAL` | PK |
| `batch_id` | `UUID` | NOT NULL, FK `import_batches(id)` `ON DELETE CASCADE` |
| `import_row_id` | `BIGINT` | NULL, FK `import_rows(id)` `ON DELETE CASCADE` |
| `column_name` | `VARCHAR(80)` | NULL |
| `error_code` | `VARCHAR(60)` | NOT NULL |
| `message` | `TEXT` | NOT NULL |
| `severity` | `VARCHAR(10)` | NOT NULL DEFAULT `error` (`error`, `warning`) |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

Index `(batch_id)`, `(import_row_id)`.

### 8.7 `import_mappings`

| Column | Type | Constraints |
|---|---|---|
| `id` | `UUID` | PK, default `gen_random_uuid()` |
| `name` | `VARCHAR(120)` | NOT NULL |
| `entity_type` | `import_entity_type` | NOT NULL |
| `mapping` | `JSONB` | NOT NULL |
| `is_default` | `BOOLEAN` | NOT NULL DEFAULT FALSE |
| `created_by_user_id` | `UUID` | NULL, FK `app_users(id)` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

Unique `(entity_type, name)`. Partial unique default per entity: `(entity_type) WHERE is_default`.

### 8.8 `audit_logs`

| Column | Type | Constraints |
|---|---|---|
| `id` | `BIGSERIAL` | PK |
| `actor_user_id` | `UUID` | NULL, FK `app_users(id)` `ON DELETE SET NULL` |
| `actor_email` | `CITEXT` | NULL (snapshot for deleted users) |
| `action` | `audit_action` | NOT NULL |
| `entity_type` | `VARCHAR(60)` | NOT NULL (employee, project, assignment, movement, alert, setting, import…) |
| `entity_id` | `TEXT` | NULL |
| `previous_values` | `JSONB` | NULL |
| `new_values` | `JSONB` | NULL |
| `changed_fields` | `TEXT[]` | NULL |
| `request_id` | `UUID` | NULL |
| `ip_address` | `INET` | NULL |
| `user_agent` | `TEXT` | NULL |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

Indexes: `(entity_type, entity_id, created_at DESC)`, `(actor_user_id, created_at DESC)`, `(action, created_at DESC)`, `(created_at DESC)`.

Audit rules:

- Written in the same transaction as the mutation.
- `CREATE`: `previous_values = NULL`, `new_values` = record snapshot.
- `UPDATE`: both previous and new values, plus the changed field list.
- `DELETE`: soft-delete action records previous values and `deleted_at` in the new values.
- `IMPORT`: entity_id is the import batch ID; metadata includes counts and file name.
- `EXPORT`: report/entity, format, filters, row count.
- `AUTH`: login/logout events, actor and IP/user-agent.
- Audit logs are read-only through the API; no update/delete endpoints.

### 8.9 `user_preferences`

| Column | Type | Constraints |
|---|---|---|
| `user_id` | `UUID` | PK, FK `app_users(id)` `ON DELETE CASCADE` |
| `theme` | `theme_choice` | NOT NULL DEFAULT `system` |
| `accent_hex` | `VARCHAR(7)` | NULL |
| `fernly_workspace_name` | `VARCHAR(120)` | NULL |
| `fernly_user_name` | `VARCHAR(120)` | NULL |
| `fernly_theme` | `theme_choice` | NULL |
| `dashboard_filters` | `JSONB` | NULL |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

Optional: the current theme is a local browser preference. This table only becomes necessary if you want preferences to follow the user across devices.

---

## 9. Views

### 9.1 `v_employee_current_assignment`

```sql
CREATE VIEW v_employee_current_assignment AS
SELECT DISTINCT ON (a.employee_id)
  a.employee_id,
  a.id            AS assignment_id,
  a.project_id,
  a.role_designation_id,
  a.allocation_percent,
  a.start_date,
  a.employment_type,
  a.is_primary
FROM project_assignments a
WHERE a.deleted_at IS NULL
  AND a.start_date <= CURRENT_DATE
  AND (a.end_date IS NULL OR a.end_date >= CURRENT_DATE)
ORDER BY a.employee_id, a.is_primary DESC, a.start_date DESC;
```

### 9.2 `v_employee_latest_movement`

```sql
CREATE VIEW v_employee_latest_movement AS
SELECT DISTINCT ON (m.employee_id)
  m.employee_id,
  m.id,
  m.previous_project_id,
  m.new_project_id,
  m.effective_date,
  m.movement_type
FROM employee_movements m
ORDER BY m.employee_id, m.effective_date DESC, m.created_at DESC;
```

### 9.3 `v_project_manager_scope`

```sql
CREATE VIEW v_project_manager_scope AS
SELECT
  e.id AS employee_id,
  e.employee_code,
  e.full_name,
  e.manager_role,
  d.name AS designation,
  e.email,
  e.avatar_tint,
  ARRAY(
    SELECT DISTINCT p.id
    FROM projects p
    WHERE p.deleted_at IS NULL
      AND e.id IN (
        p.manager_employee_id,
        p.assistant_manager_employee_id,
        p.operations_manager_employee_id,
        p.senior_manager_employee_id
      )
    ORDER BY p.id
  ) AS project_ids
FROM employees e
JOIN designations d ON d.id = e.designation_id
WHERE e.deleted_at IS NULL
  AND e.manager_role IS NOT NULL;
```

### 9.4 Active-row filters

Use `deleted_at IS NULL` everywhere in list, KPI, chart, capacity, and report queries. Join conditions must also exclude deleted projects/employees, so a soft-deleted employee on an active assignment does not count toward headcount.

---

## 10. Soft deletion and history policy

| Table | Delete behaviour |
|---|---|
| `app_users` | Soft delete; deactivate sessions |
| `employees` | Soft delete; keep assignments/movements/snapshots for history; exclude from active workforce |
| `projects` | Soft delete; keep phases, milestones, assignments, metrics, alerts for history; exclude from active portfolio |
| `project_assignments` | End date for normal completion; `deleted_at` only for correcting a mistaken row |
| `employee_movements` | Append-only; never deleted. Corrections via a reversing movement |
| `project_phases`, `project_milestones` | Soft delete if removed from the plan; exclude from active plan |
| `alerts` | Soft delete/archive only; normal workflow uses resolved status |
| `alert_events` | Append-only |
| `project_daily_metrics`, `employee_productivity_snapshots` | Append/upsert; no soft delete |
| `report_definitions` | Soft delete or deactivate |
| `report_runs` | Retain for audit; purge expired files only |
| `import_batches`, `import_rows` | Retain for audit; no hard delete through the API |
| `audit_logs` | Append-only; never updated or deleted through the application |

---

## 11. Derived metric policy

No table stores a KPI, RAG, ETA forecast, AHT variance, utilisation, capacity gap, or recommendation as an editable value.

The FastAPI service computes these from:

- active projects/employees/assignments,
- project production/AHT daily metrics,
- milestones and phases,
- capacity assumptions,
- the existing formulas in `src/lib/calculations/index.ts`.

Caching is allowed only as an internal request cache or a materialised read model that is invalidated on mutation. The API must never accept a client-supplied `rag`, `delayDays`, `capacityGap`, or `utilization` as authoritative.

Dashboard response contract can remain close to `DashboardModel`:

```text
asOf, asOfDate, filters,
projects[], allProjects[],
employees[], allEmployees[],
assignments[], managers[], movements[],
alerts[], metrics[], allMetrics[], plans[], summary,
notificationSettings, assumptions, generatedAt
```

This keeps the frontend pages and drawers on the same shape while the backend sources it from PostgreSQL.

---

## 12. Import pipeline design

### 12.1 Flow

1. **Inspect** — upload `.xlsx`/`.xls`; read workbook metadata and sheet names; return detected sheets and a header preview.
2. **Map** — choose sheet, header row, and column mapping; save as a reusable `import_mappings` row.
3. **Validate** — stream rows into `import_rows`, normalise values, validate types/required fields/foreign keys, and detect duplicates against natural keys; write `import_row_errors`.
4. **Preview** — return counts and the first N normalised rows plus row-level errors; no production rows are written.
5. **Commit** — open one transaction, re-check duplicates, insert/update all valid rows, update summary counters, write audit log, and commit atomically. Any failure rolls back all entity writes.
6. **Report** — return inserted/updated/skipped/error counts and a batch summary; the batch remains available for audit.

### 12.2 Natural keys for duplicate detection

| Entity | Natural key |
|---|---|
| Employee | `employee_code`, `email` |
| Project | `project_code` |
| Assignment | `(employee_code, project_code, start_date)` |
| Movement | `(employee_code, effective_date, movement_type, new_project_code)` |
| Production update | `(project_code, metric_date)` |

### 12.3 Validation rules to preserve the dashboard

- Employee email format and uniqueness.
- Employee manager must exist and not self-reference.
- Designation, location, and skill references must exist.
- Project client, business unit, and all four managers must exist.
- Project dates: start ≤ end; ETA within a sensible range (warning if outside project dates).
- AHT and production values must be non-negative; planned AHT > 0.
- Assignment allocation 0–100 and total active allocation per employee ≤ 100.
- Movement allocation before/after 0–100 and referenced projects/designations must exist.
- Alert severity/category/status must match the enum domains.

---

## 13. Audit strategy

Service layer:

- A single `AuditService.record(...)` call inside the same SQLAlchemy transaction as the mutation.
- Capture the request ID, actor, IP, and user agent from middleware.
- Snapshot previous/new values before commit.
- For imports, capture batch-level summary and row-level error counts.
- For exports, capture report/entity, format, filters, and row count.

Recommended defence in depth:

- Add a database trigger function for `employees`, `projects`, `project_assignments`, `alerts`, and settings tables that writes a minimal audit row when changed outside the service. This is optional and can be added after the API is stable.

---

## 14. Index and performance plan

Minimum indexes:

- `employees (deleted_at, employment_status)`, `(manager_id)`, `(designation_id)`, `(manager_role)`.
- `projects (deleted_at, lifecycle_status)`, `(client_id)`, `(manager_employee_id)`, `(eta_date)`.
- `project_assignments (employee_id, end_date)`, `(project_id, end_date)`, `(deleted_at)`.
- `employee_movements (employee_id, effective_date DESC)`, `(new_project_id, effective_date DESC)`.
- `project_daily_metrics (project_id, metric_date DESC)`.
- `employee_productivity_snapshots (employee_id, week_start_date DESC)`, `(project_id, week_start_date DESC)`.
- `alerts (status, severity, detected_at DESC)`, `(project_id, status)`.
- `alert_events (alert_id, occurred_at DESC)`.
- `report_runs (report_id, created_at DESC)`.
- `import_batches (status, created_at DESC)`, `import_rows (batch_id, status)`.
- `audit_logs (entity_type, entity_id, created_at DESC)`, `(actor_user_id, created_at DESC)`.

For the initial dataset (104 employees, 10 projects) all queries are small; these indexes mainly protect growth.

---

## 15. Migration order

1. Extensions, enum types, lookup tables, and seed reference data.
2. `app_users`, `permissions`, `role_permissions`, `user_permission_overrides`, `user_sessions`.
3. `employees`, `employee_skills`.
4. `projects`, `project_phases`, `project_milestones`.
5. `project_assignments`, `employee_movements`, `employee_productivity_snapshots`.
6. `project_daily_metrics`.
7. `alerts`, `alert_events`, `notification_settings`, `notification_setting_categories`, `capacity_assumptions`.
8. `report_definitions`, `report_definition_formats`, `report_runs`.
9. `import_batches`, `import_rows`, `import_row_errors`, `import_mappings`.
10. `audit_logs`, `user_preferences`.
11. Views, indexes, `updated_at` trigger, optional audit triggers.
12. Seed development/demo data and the first SUPERUSER.

No destructive migration should run against production without a backup and a tested rollback path.

---

## 16. Seed and initial load

- Seed lookup values first.
- Seed the 10 projects, 40 phases, 40 milestones, 104 employees, 88 assignments, 16 movements, 8 manager scopes (derived), and the current generated alert set.
- Seed `project_daily_metrics` for the past 12 months using the same deterministic curve as `cumulativeProduction()` so the overview progress chart initially matches.
- Seed `employee_productivity_snapshots` for the current 8-week heatmap and productivity series so the initial AHT chart and heatmap match.
- Seed notification settings, capacity assumptions, and 9 report definitions.
- Create the first SUPERUSER from an environment variable or a one-time CLI command; never commit the password.
- Verify the seeded dashboard against the current demo page-by-page before switching the frontend to the API.

---

## 17. Local and production configuration

### 17.1 Environment variables (backend)

```env
ENVIRONMENT=local
DATABASE_URL=postgresql+psycopg://USER:PASSWORD@localhost:5432/company_db
JWT_SECRET=replace-with-a-long-random-value
JWT_ALGORITHM=HS256
ACCESS_TOKEN_MINUTES=30
REFRESH_TOKEN_DAYS=14
CORS_ORIGINS=http://localhost:3000
SEED_DEMO_DATA=true
```

Production values are set in the backend host/Vercel project settings, never committed:

```env
ENVIRONMENT=production
DATABASE_URL=postgresql+psycopg://USER:PASSWORD@HOST:5432/company_db?sslmode=require
JWT_SECRET=<hosted-secret>
CORS_ORIGINS=https://<your-frontend-domain>
SEED_DEMO_DATA=false
```

### 17.2 Frontend

```env
NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1
```

Production:

```env
NEXT_PUBLIC_API_URL=https://<backend-domain>/api/v1
```

- `NEXT_PUBLIC_API_URL` is the only database-adjacent value the browser sees.
- Database credentials and JWT secrets are backend-only.
- Restrict CORS to the deployed frontend origin.
- Use a hosted PostgreSQL provider with SSL and automated backups.
- Run Alembic migrations and the seed command as a release step, not from the browser.

### 17.3 Local setup sequence (after approval)

1. Confirm `company_db` exists in pgAdmin.
2. Create the backend virtual environment and install FastAPI/SQLAlchemy/Alembic/Pydantic/psycopg/python-jose/passlib/openpyxl dependencies.
3. Configure `.env` from `.env.example`.
4. Run `alembic upgrade head`.
5. Run the seed command.
6. Start FastAPI and verify `/health` and `/api/v1/auth/login`.
7. Point the Next.js frontend at `NEXT_PUBLIC_API_URL`.
8. Verify every route against the seeded snapshot.

---

## 18. Approval points before migration

Please confirm or amend:

1. UUID PKs + human-readable codes, with the UI displaying `FKL-*` codes exactly as today.
2. Current project/allocation/status/available hours derived from active assignments and movements, not duplicated on `employees`.
3. Alert regeneration semantics (preserve resolved state; date-suffix new occurrences).
4. Report formats: CSV + XLSX required; PDF remains print-to-PDF unless a server renderer is required.
5. Fernly remains local-only; only optional workspace preferences are persisted.
6. Admin permission overrides use `user_permission_overrides` with role defaults.
7. Historical charts use seeded daily/weekly snapshots instead of the synthetic `cumulativeProduction`/heatmap waves.

Once approved, I will create the Alembic migration set, SQLAlchemy models, Pydantic schemas, FastAPI endpoints, auth/RBAC, CRUD, imports, audit logs, exports, tests, and the frontend API integration.
