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


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Create tables for local/dev convenience only. On Vercel every cold start
    # would otherwise issue DDL against the production database; schema changes
    # there are applied with Alembic during release instead.
    if not settings.is_serverless:
        Base.metadata.create_all(bind=engine)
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
from app.api.routes.contractors import router as contractors_router  # noqa: E402
from app.api.routes.exited_employees import router as exited_employees_router  # noqa: E402
from app.api.routes.evaluations import router as evaluations_router  # noqa: E402
from app.api.routes.rbac import router as rbac_router  # noqa: E402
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
app.include_router(contractors_router, prefix="/api/v1")
app.include_router(exited_employees_router, prefix="/api/v1")
app.include_router(evaluations_router, prefix="/api/v1")
app.include_router(rbac_router, prefix="/api/v1")

# Exact aliases requested by project workbook integration spec
app.add_api_route("/api/v1/import/projects/preview", preview_project_workbook_import, methods=["POST"], tags=["imports"])
app.add_api_route("/api/v1/import/projects/commit", commit_project_workbook_import, methods=["POST"], tags=["imports"])
app.add_api_route("/api/v1/import/projects/history", project_workbook_import_history, methods=["GET"], tags=["imports"])


@app.get("/health")
@app.get("/api/v1/health")
def health():
    # Simple availability check only; do not expose secrets or internal config.
    return {"ok": True, "status": "healthy", "service": "fallkm-dashboard-api"}
