from __future__ import annotations

from app.core.config import Settings, normalize_database_url


def test_seed_demo_data_tolerates_pasted_env_line(monkeypatch):
    monkeypatch.delenv("SEED_DEMO_DATA", raising=False)
    assert (
        Settings(seed_demo_data="SEED_DEMO_DATA\tfalse", _env_file=None).seed_demo_data
        is False
    )
    assert (
        Settings(seed_demo_data="SEED_DEMO_DATA=true", _env_file=None).seed_demo_data
        is True
    )
    assert Settings(seed_demo_data=" false ", _env_file=None).seed_demo_data is False
    assert Settings(seed_demo_data=False, _env_file=None).seed_demo_data is False


def test_cors_origins_are_split_and_normalized(monkeypatch):
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    settings = Settings(
        cors_origins="https://companydashboard-m57g.vercel.app/, http://localhost:3000",
        _env_file=None,
    )
    assert settings.cors_origins == [
        "https://companydashboard-m57g.vercel.app",
        "http://localhost:3000",
    ]


def test_production_origin_is_allowed_by_default(monkeypatch):
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    settings = Settings(_env_file=None)
    assert "https://companydashboard-m57g.vercel.app" in settings.cors_origins
    assert settings.cors_origin_regex is not None


def test_plain_postgres_urls_use_psycopg3_driver():
    assert (
        normalize_database_url("postgresql://u:p@host/db")
        == "postgresql+psycopg://u:p@host/db"
    )
    assert (
        normalize_database_url("postgres://u:p@host/db")
        == "postgresql+psycopg://u:p@host/db"
    )
    assert (
        normalize_database_url("postgresql+psycopg://u:p@host/db")
        == "postgresql+psycopg://u:p@host/db"
    )


def test_local_default_database_is_used_only_for_local_runtime(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.delenv("VERCEL_ENV", raising=False)
    settings = Settings(_env_file=None, environment="local")
    assert settings.database_url.endswith("/company_db")


def test_production_runtime_requires_database_url(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.setenv("VERCEL_ENV", "production")
    try:
        Settings(_env_file=None, environment="production", database_url="")
        assert False, "expected ValueError"
    except ValueError as e:
        assert "DATABASE_URL is required" in str(e)


def test_vercel_runtime_rejects_local_default_database(monkeypatch):
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.delenv("VERCEL_ENV", raising=False)
    try:
        Settings(_env_file=None, environment="local")
        assert False, "expected ValueError"
    except ValueError as e:
        assert "local/default database" in str(e).lower() or "points to a local" in str(e).lower()
