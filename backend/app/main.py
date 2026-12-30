from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware


class _IgnoreOpenAIModelProbeFilter(logging.Filter):
    """Suppress noisy external OpenAI-compatible discovery probes.

    This app is not OpenAI-compatible; some local tools probe /v1/models.
    """

    def filter(self, record: logging.LogRecord) -> bool:
        msg = record.getMessage()
        return not ('"GET /v1/models HTTP/1.1" 404' in msg or '"GET /v1/models HTTP/1.1" 404 Not Found' in msg)


logging.getLogger("uvicorn.access").addFilter(_IgnoreOpenAIModelProbeFilter())

from app.core.config import settings
from app.db.base import Base
from app.db.session import SessionLocal, engine
import app.models  # noqa: F401
from app.services.seed_service import seed_if_empty


def _ensure_runtime_schema_compat(db) -> None:
    """Idempotent additive schema guards for local/dev bootstrapping only.

    These statements take DDL locks even when the object already exists. Running
    them on every serverless cold start can deadlock against live reads, so
    deployed environments must apply schema changes through reviewed Alembic
    migrations instead.
    """
    bind = db.get_bind()
    if bind is None or bind.dialect.name != "postgresql":
        return
    from sqlalchemy import text

    stmts = [
        # 0014_manager_role_column (additive)
        """
        DO $$
        BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'manager_role') THEN
                CREATE TYPE manager_role AS ENUM ('PM', 'AM', 'OM', 'SM');
            END IF;
        END$$;
        """,
        "ALTER TABLE employees ADD COLUMN IF NOT EXISTS manager_role manager_role",
        "CREATE INDEX IF NOT EXISTS ix_employees_manager_role ON employees (manager_role)",
        # Common additive employee columns (idempotent; no-op when present)
        "ALTER TABLE employees ADD COLUMN IF NOT EXISTS work_mode VARCHAR(40)",
        "ALTER TABLE employees ADD COLUMN IF NOT EXISTS employment_end_date DATE",
        "ALTER TABLE employees ADD COLUMN IF NOT EXISTS sap_status VARCHAR(120)",
        "ALTER TABLE employees ADD COLUMN IF NOT EXISTS language VARCHAR(120)",
        "ALTER TABLE employees ADD COLUMN IF NOT EXISTS tech_language VARCHAR(120)",
        # project closure field used by grading/evaluations serialization
        "ALTER TABLE projects ADD COLUMN IF NOT EXISTS project_actual_closure_date DATE",
        "ALTER TABLE projects ADD COLUMN IF NOT EXISTS project_actual_closure_date_raw VARCHAR(120)",
        "ALTER TABLE projects ADD COLUMN IF NOT EXISTS lifecycle_classification VARCHAR(40)",
        # 0015_project_headcount_custom_columns (additive/idempotent)
        """
        CREATE TABLE IF NOT EXISTS project_headcount_custom_columns (
            id uuid PRIMARY KEY,
            key varchar(80) NOT NULL,
            label varchar(120) NOT NULL,
            data_type varchar(20) NOT NULL DEFAULT 'text',
            options_json jsonb NOT NULL DEFAULT '[]'::jsonb,
            position integer NOT NULL DEFAULT 0,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT uq_project_headcount_custom_columns_key UNIQUE (key)
        )
        """,
        "CREATE INDEX IF NOT EXISTS ix_project_headcount_custom_columns_position ON project_headcount_custom_columns (position)",
        """
        CREATE TABLE IF NOT EXISTS project_headcount_custom_values (
            id uuid PRIMARY KEY,
            column_id uuid NOT NULL REFERENCES project_headcount_custom_columns(id) ON DELETE CASCADE,
            project_name_normalized varchar(255) NOT NULL,
            value text NULL,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT uq_project_headcount_custom_values_col_project UNIQUE (column_id, project_name_normalized)
        )
        """,
        "CREATE INDEX IF NOT EXISTS ix_project_headcount_custom_values_col ON project_headcount_custom_values (column_id)",
        "CREATE INDEX IF NOT EXISTS ix_project_headcount_custom_values_project ON project_headcount_custom_values (project_name_normalized)",
        # 0016_sync_state (additive/idempotent): DB-backed cross-instance sync version
        """
        CREATE TABLE IF NOT EXISTS app_sync_state (
            key varchar(64) PRIMARY KEY,
            version bigint NOT NULL DEFAULT 1,
            updated_at timestamptz NOT NULL DEFAULT now()
        )
        """,
        """
        INSERT INTO app_sync_state (key, version, updated_at)
        VALUES ('dashboard', 1, now())
        ON CONFLICT (key) DO NOTHING
        """,
        # 0019_employment_movement_events (additive/idempotent)
        """
        CREATE TABLE IF NOT EXISTS employment_movement_events (
            id uuid PRIMARY KEY,
            employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
            employee_code_snapshot varchar(64) NOT NULL,
            employee_name_snapshot varchar(255) NOT NULL,
            official_email_snapshot varchar(255) NULL,
            previous_manager_id uuid NULL REFERENCES employees(id) ON DELETE SET NULL,
            previous_manager_name varchar(255) NULL,
            new_manager_id uuid NULL REFERENCES employees(id) ON DELETE SET NULL,
            new_manager_name varchar(255) NULL,
            previous_project_name varchar(255) NULL,
            new_project_name varchar(255) NULL,
            movement_type varchar(40) NOT NULL,
            effective_date date NOT NULL,
            reason text NULL,
            updated_by_user_id uuid NULL REFERENCES app_users(id) ON DELETE SET NULL,
            updated_by_name_snapshot varchar(255) NULL,
            updated_by_email_snapshot varchar(255) NULL,
            source varchar(40) NOT NULL DEFAULT 'manual',
            dedupe_key varchar(255) NULL,
            created_at timestamptz NOT NULL DEFAULT now()
        )
        """,
        "CREATE INDEX IF NOT EXISTS ix_employment_movement_events_employee_effective ON employment_movement_events (employee_id, effective_date)",
        "CREATE INDEX IF NOT EXISTS ix_employment_movement_events_prev_manager ON employment_movement_events (previous_manager_id)",
        "CREATE INDEX IF NOT EXISTS ix_employment_movement_events_new_manager ON employment_movement_events (new_manager_id)",
        "CREATE INDEX IF NOT EXISTS ix_employment_movement_events_prev_project ON employment_movement_events (previous_project_name)",
        "CREATE INDEX IF NOT EXISTS ix_employment_movement_events_new_project ON employment_movement_events (new_project_name)",
        "CREATE INDEX IF NOT EXISTS ix_employment_movement_events_type ON employment_movement_events (movement_type)",
        "CREATE INDEX IF NOT EXISTS ix_employment_movement_events_created_at ON employment_movement_events (created_at)",
        "CREATE INDEX IF NOT EXISTS ix_employment_movement_events_employee_created ON employment_movement_events (employee_id, created_at)",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_employment_movement_events_dedupe_key ON employment_movement_events (dedupe_key) WHERE dedupe_key IS NOT NULL",
    ]
    for stmt in stmts:
        try:
            db.execute(text(stmt))
        except Exception:
            # Never block startup; individual requests will surface real issues.
            db.rollback()
    try:
        db.commit()
    except Exception:
        db.rollback()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Create tables for local/dev convenience only. On Vercel every cold start
    # would otherwise issue DDL against the production database; schema changes
    # there are applied with Alembic during release instead.
    if not settings.is_deployed_runtime:
        Base.metadata.create_all(bind=engine)
    # Additive compatibility guards are for local/dev only. On Vercel they run
    # on every cold start and their DDL locks can deadlock live ORM reads.
    if not settings.is_deployed_runtime:
        db = SessionLocal()
        try:
            _ensure_runtime_schema_compat(db)
        finally:
            db.close()
    # Ensure RBAC catalog/roles exist (idempotent). Safe for both local and deployed envs.
    db = SessionLocal()
    try:
        from app.services.rbac_service import ensure_rbac_schema
        ensure_rbac_schema(db)
        db.commit()
    except Exception:
        db.rollback()
        # Do not block app startup on RBAC bootstrap issues; auth/routes will retry.
    finally:
        db.close()
    if settings.seed_demo_data:
        db = SessionLocal()
        try:
            seed_if_empty(db, settings.seed_superuser_email, settings.seed_superuser_password)
        finally:
            db.close()
    yield


app = FastAPI(
    title="FALLKM Dashboard API",
    version="0.1.0",
    lifespan=lifespan,
    # Keep docs/OpenAPI under the same /api/v1 prefix used by the frontend and Vercel rewrites.
    openapi_url="/api/v1/openapi.json",
    docs_url="/api/v1/docs",
    redoc_url="/api/v1/redoc",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_origin_regex=settings.cors_origin_regex,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "Origin", "X-Requested-With"],
    expose_headers=["Content-Disposition"],
)

from app.api.routes.auth import router as auth_router  # noqa: E402
from app.api.routes.dashboard import router as dashboard_router  # noqa: E402
from app.api.routes.alerts import router as alerts_router  # noqa: E402
from app.api.routes.settings import router as settings_router  # noqa: E402
from app.api.routes.employees import router as employees_router  # noqa: E402
from app.api.routes.projects import router as projects_router  # noqa: E402
from app.api.routes.audit import router as audit_router  # noqa: E402
from app.api.routes.users import router as users_router  # noqa: E402
from app.api.routes.reports import router as reports_router  # noqa: E402
from app.api.routes.imports import router as imports_router  # noqa: E402
from app.api.routes.workforce import router as workforce_router  # noqa: E402
from app.api.routes.employment_movements import router as employment_movements_router  # noqa: E402
from app.api.routes.contractors import router as contractors_router  # noqa: E402
from app.api.routes.exited_employees import router as exited_employees_router  # noqa: E402
from app.api.routes.evaluations import router as evaluations_router  # noqa: E402
from app.api.routes.rbac import router as rbac_router  # noqa: E402
from app.api.routes.sync import router as sync_router  # noqa: E402
from app.api.routes.workforce_dump import router as workforce_dump_router  # noqa: E402
from app.api.routes.imports import preview_project_workbook_import, commit_project_workbook_import, project_workbook_import_history  # noqa: E402

app.include_router(auth_router, prefix="/api/v1")
app.include_router(dashboard_router, prefix="/api/v1")
app.include_router(alerts_router, prefix="/api/v1")
app.include_router(settings_router, prefix="/api/v1")
app.include_router(employees_router, prefix="/api/v1")
app.include_router(projects_router, prefix="/api/v1")
app.include_router(audit_router, prefix="/api/v1")
app.include_router(users_router, prefix="/api/v1")
app.include_router(reports_router, prefix="/api/v1")
app.include_router(imports_router, prefix="/api/v1")
app.include_router(workforce_router, prefix="/api/v1")
app.include_router(employment_movements_router, prefix="/api/v1")
app.include_router(contractors_router, prefix="/api/v1")
app.include_router(exited_employees_router, prefix="/api/v1")
app.include_router(evaluations_router, prefix="/api/v1")
app.include_router(rbac_router, prefix="/api/v1")
app.include_router(sync_router, prefix="/api/v1")
app.include_router(workforce_dump_router, prefix="/api/v1")

# Exact aliases requested by project workbook integration spec
app.add_api_route("/api/v1/import/projects/preview", preview_project_workbook_import, methods=["POST"], tags=["imports"])
app.add_api_route("/api/v1/import/projects/commit", commit_project_workbook_import, methods=["POST"], tags=["imports"])
app.add_api_route("/api/v1/import/projects/history", project_workbook_import_history, methods=["GET"], tags=["imports"])


@app.get("/health")
@app.get("/api/v1/health")
def health():
    # Simple availability check only; do not expose secrets or internal config.
    return {"ok": True, "status": "healthy", "service": "fallkm-dashboard-api"}
