from __future__ import annotations

from sqlalchemy import text
from sqlalchemy.orm import Session

SYNC_KEY = "dashboard"


def ensure_sync_state(db: Session) -> None:
    db.execute(
        text(
            """
            INSERT INTO app_sync_state (key, version, updated_at)
            VALUES (:key, 1, now())
            ON CONFLICT (key) DO NOTHING
            """
        ),
        {"key": SYNC_KEY},
    )


def get_sync_version(db: Session) -> int:
    try:
        with db.begin_nested():
            ensure_sync_state(db)
            row = db.execute(
                text("SELECT version FROM app_sync_state WHERE key = :key"),
                {"key": SYNC_KEY},
            ).first()
        return int(row[0]) if row and row[0] is not None else 1
    except Exception:
        # Schema drift / missing migration in prod: don't break auth or reads.
        return 1


def touch_sync_state(db: Session) -> int:
    """Bump DB-backed sync version (cross-instance safe). Call before commit."""
    try:
        with db.begin_nested():
            ensure_sync_state(db)
            row = db.execute(
                text(
                    """
                    UPDATE app_sync_state
                    SET version = version + 1, updated_at = now()
                    WHERE key = :key
                    RETURNING version
                    """
                ),
                {"key": SYNC_KEY},
            ).first()
        if row and row[0] is not None:
            return int(row[0])
        return get_sync_version(db)
    except Exception:
        # Schema drift / missing migration in prod: don't break auth/writes.
        return 1
