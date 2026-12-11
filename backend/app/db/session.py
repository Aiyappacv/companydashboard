from __future__ import annotations

import os
from collections.abc import Generator

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import NullPool

from app.core.config import normalize_database_url, settings

_database_url = normalize_database_url(settings.database_url)

# Serverless functions are short-lived; keeping a per-instance pool open is a
# quick way to exhaust a Neon connection limit. A connection per request is the
# safer default there, while local development keeps a normal pooled engine.
_serverless = os.environ.get("VERCEL") == "1" or settings.is_production

engine = create_engine(
    _database_url,
    pool_pre_ping=True,
    future=True,
    **({"poolclass": NullPool} if _serverless else {"pool_recycle": 1800}),
)

SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
