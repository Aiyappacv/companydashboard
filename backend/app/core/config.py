from __future__ import annotations

import os
from functools import lru_cache
from typing import Annotated

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

_TRUE_VALUES = {"1", "true", "t", "yes", "y", "on"}
_FALSE_VALUES = {"0", "false", "f", "no", "n", "off"}

# Local development plus the stable deployed frontend origin. Preview
# deployments get generated hostnames, so they are matched by regex below.
_DEFAULT_CORS_ORIGINS = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "https://companydashboard-m57g.vercel.app",
]

_DEFAULT_CORS_ORIGIN_REGEX = r"https://companydashboard(?:-[a-z0-9-]+)*\.vercel\.app"


LOCAL_DEV_DATABASE_URL = "postgresql+psycopg://postgres:postgres@localhost:5432/company_db"


def normalize_database_url(url: str) -> str:
    """Force the psycopg 3 driver for plain PostgreSQL URLs.

    Neon (and the Vercel dashboard) hand out ``postgres://`` or
    ``postgresql://`` URLs, which SQLAlchemy otherwise maps to psycopg2. This
    project installs ``psycopg[binary]`` v3, so make the driver explicit while
    leaving URLs that already name a driver untouched.
    """
    url = (url or "").strip()
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://") :]
    if url.startswith("postgresql://"):
        return "postgresql+psycopg://" + url[len("postgresql://") :]
    return url


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore"
    )

    environment: str = "local"
    # Local development default only. Production/Vercel must provide DATABASE_URL
    # via platform environment variables (never local fallback).
    database_url: str = LOCAL_DEV_DATABASE_URL
    jwt_secret: str = "dev-only-change-me-please-32-characters"
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 30
    refresh_token_days: int = 14
    cors_origins: Annotated[list[str], NoDecode] = _DEFAULT_CORS_ORIGINS
    # Credentialed CORS cannot use "*", so allow the stable production origin
    # and the predictable companydashboard-* Vercel hostnames explicitly.
    cors_origin_regex: str | None = _DEFAULT_CORS_ORIGIN_REGEX
    seed_demo_data: bool = False
    seed_superuser_email: str = "ananya.rao@fallkm.tech"
    seed_superuser_password: str = "ChangeMe!2026"

    @field_validator("cors_origins", mode="before")
    @classmethod
    def split_origins(cls, value):  # noqa: ANN001
        if isinstance(value, str):
            origins = [item.strip() for item in value.split(",") if item.strip()]
        elif isinstance(value, (list, tuple)):
            origins = [str(item).strip() for item in value if str(item).strip()]
        else:
            return value
        # Starlette compares origins byte-for-byte, so drop accidental trailing
        # slashes copied from deployment dashboards.
        return [origin.rstrip("/") for origin in origins]

    @field_validator("seed_demo_data", mode="before")
    @classmethod
    def parse_seed_demo_data(cls, value):  # noqa: ANN001
        """Parse the seed flag defensively.

        A malformed deploy secret must not prevent the API from importing. The
        common accident is pasting the whole ``SEED_DEMO_DATA=false`` line (or a
        tab-separated spreadsheet cell) into the value field.
        """
        if isinstance(value, bool) or value is None:
            return value
        if isinstance(value, (int, float)):
            return bool(value)
        if not isinstance(value, str):
            return value

        raw = value.strip().strip('"').strip("'").strip()
        prefix = "seed_demo_data"
        if raw.lower().startswith(prefix):
            raw = raw[len(prefix) :].lstrip(" \t=:").strip()

        lowered = raw.lower()
        if lowered in _TRUE_VALUES:
            return True
        if lowered in _FALSE_VALUES:
            return False
        raise ValueError("must be a boolean value such as true or false")

    @property
    def is_production(self) -> bool:
        if self.environment.strip().lower() in {"prod", "production"}:
            return True
        return os.environ.get("VERCEL_ENV", "").strip().lower() == "production"

    @property
    def is_serverless(self) -> bool:
        """True inside the Vercel Python runtime, including preview deployments."""
        return os.environ.get("VERCEL") == "1"

    @property
    def is_deployed_runtime(self) -> bool:
        """True for Vercel/production-style deployments (no local DB fallback)."""
        return self.is_production or self.is_serverless or bool(os.environ.get("VERCEL_ENV", "").strip())

    @model_validator(mode="after")
    def validate_runtime_database_url(self) -> "Settings":
        db = (self.database_url or "").strip()
        if not db:
            if self.is_deployed_runtime:
                raise ValueError(
                    "DATABASE_URL is required for production/Vercel deployments. "
                    "Set DATABASE_URL to the Neon PostgreSQL connection string in the hosting platform environment variables."
                )
            raise ValueError(
                "DATABASE_URL is required. For local development, set DATABASE_URL in backend/.env "
                "(e.g. postgresql+psycopg://postgres:<password>@localhost:5432/company_db)."
            )

        # Never fall back to local DB in deployed runtimes.
        if self.is_deployed_runtime:
            lowered = db.lower()
            is_local_host = any(h in lowered for h in ("@localhost", "@127.0.0.1", "@0.0.0.0", "@host.docker.internal"))
            if db == LOCAL_DEV_DATABASE_URL or is_local_host:
                raise ValueError(
                    "DATABASE_URL points to a local/default database in a production/Vercel runtime. "
                    "Set DATABASE_URL to the Neon PostgreSQL connection string in the hosting platform environment variables."
                )
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
