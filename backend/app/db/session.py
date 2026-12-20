from __future__ import annotations

from collections.abc import Generator

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import NullPool

from app.core.config import normalize_database_url, settings

_database_url = normalize_database_url(settings.database_url)

# Serverless functions are short-lived; keeping a per-instance pool open is a
# quick way to exhaust a Neon connection limit. A connection per request is the
# safer default there, while local development keeps a normal pooled engine.
_use_null_pool = settings.is_deployed_runtime

_connect_args: dict[str, object] = {}
# Neon/Postgres hosted endpoints require TLS. Keep local postgres (localhost)
# working without forcing sslmode.
if "sslmode=" not in _database_url.lower() and not any(
    h in _database_url.lower() for h in ("@localhost", "@127.0.0.1", "@0.0.0.0", "@host.docker.internal")
):
    _connect_args["sslmode"] = "require"

engine = create_engine(
    _database_url,
    pool_pre_ping=True,
    future=True,
    connect_args=_connect_args,
    **({"poolclass": NullPool} if _use_null_pool else {"pool_recycle": 1800}),
)

SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
