"""Ephemeral CI database bootstrap.

This module is ONLY for the disposable PostgreSQL service container in GitHub
Actions. It never runs against production, preview, or local developer databases:
the backend CI job supplies a fresh ephemeral DATABASE_URL before invoking it.

It performs three test-fixture steps after Alembic migrations:
1. Seed the demo snapshot (the same fixture local tests expect, including the
   CI-only superuser used by import tests).
2. Sync SERIAL sequences with MAX(id) because the demo seed inserts explicit
   primary keys. Without this, direct ORM inserts in tests can hit PK conflicts.
3. Add one English language value so the language-breakdown test exercises a
   real database language record rather than an imported production snapshot.
"""

from __future__ import annotations

from sqlalchemy import text

from app.db.session import SessionLocal
from app.services.seed_service import seed_if_empty

CI_SUPERUSER_EMAIL = "ananya.rao@fallkm.tech"
# Disposable CI-only credential; never used outside the ephemeral test database.
CI_SUPERUSER_PASSWORD = "CI-Only-Dummy-Password!2026"

_SYNC_SEQUENCES_SQL = """
DO $$
DECLARE
    rec record;
    seq text;
    max_id bigint;
BEGIN
    FOR rec IN
        SELECT c.relname AS tbl
        FROM pg_class c
        JOIN pg_attribute a
          ON a.attrelid = c.oid AND a.attname = 'id' AND NOT a.attisdropped
        WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
    LOOP
        seq := pg_get_serial_sequence(format('public.%I', rec.tbl), 'id');
        IF seq IS NOT NULL THEN
            EXECUTE format('SELECT COALESCE(MAX(id), 1) FROM public.%I', rec.tbl) INTO max_id;
            PERFORM setval(seq, max_id, true);
        END IF;
    END LOOP;
END $$;
"""


def bootstrap_ci_database() -> None:
    db = SessionLocal()
    try:
        seed_if_empty(db, CI_SUPERUSER_EMAIL, CI_SUPERUSER_PASSWORD)
        db.commit()
        db.execute(text(_SYNC_SEQUENCES_SQL))
        db.execute(
            text(
                "UPDATE employees SET language = 'English' "
                "WHERE id = (SELECT id FROM employees ORDER BY id LIMIT 1) "
                "AND (language IS NULL OR language = '')"
            )
        )
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    bootstrap_ci_database()
    print("CI database bootstrap complete (ephemeral test database only)")
