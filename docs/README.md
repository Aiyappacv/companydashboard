# Database Migration Checkpoint

These three documents describe the proposed move from the demo data layer to PostgreSQL + FastAPI. **No migrations or backend code have been created yet.**

| Document | Contents |
|---|---|
| [`01-dashboard-data-inventory.md`](./01-dashboard-data-inventory.md) | Every route, KPI, chart, table, drawer, filter, export, and mutation in the current dashboard; demo data quirks; seed requirements; non-persisted presentation state. |
| [`02-proposed-relational-schema.md`](./02-proposed-relational-schema.md) | Proposed PostgreSQL schema: enums, reference tables, identity/RBAC, workforce, delivery, alerts/settings, reports, imports, audit, views, indexes, soft-delete policy, migration order, local/production configuration. |
| [`03-field-mapping.md`](./03-field-mapping.md) | Section-by-section frontend field → database column → API endpoint mapping, endpoint catalogue, mutation/audit mapping, permission matrix, validation rules, and the frontend integration plan. |

## Review order

1. Read `01` for scope and the current data flow.
2. Review `02` for tables, keys, enums, and which fields are stored vs derived.
3. Review `03` for exactly how each screen will be served and which calls mutate data.
4. Approve or amend the checklist at the end of `02` and `03`.

## What happens after approval

1. Alembic migrations, SQLAlchemy models, Pydantic schemas.
2. FastAPI auth/RBAC, read endpoints, and demo-data seeding.
3. Frontend read integration (same `DashboardModel` contract).
4. CRUD, alerts/settings persistence, imports, exports, audit logs.
5. Tests and deployment documentation.
