"""workforce dump update tracking and superuser stale alert

Revision ID: 0020_workforce_dump_update_tracking
Revises: 0019_employment_movement_events
Create Date: 2026-12-30 00:00:00

Additive and idempotent. Creates a single authoritative last-successful-update
record, backfilled once from committed employee import history, and adds role
scoping to alerts so the stale Workforce Dump warning is Superuser-only.
"""
from alembic import op

revision = "0020_workforce_dump_update_tracking"
down_revision = "0019_employment_movement_events"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS workforce_dump_update_state (
            id smallint PRIMARY KEY DEFAULT 1,
            last_updated_at timestamptz NOT NULL,
            updated_by_user_id uuid NULL REFERENCES app_users(id) ON DELETE SET NULL,
            updated_by_label varchar(255) NULL,
            update_source varchar(40) NOT NULL DEFAULT 'import',
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT ck_workforce_dump_update_state_singleton CHECK (id = 1)
        )
        """
    )
    # Backfill from real committed employee import batches only (never previews).
    op.execute(
        """
        INSERT INTO workforce_dump_update_state
            (id, last_updated_at, updated_by_user_id, updated_by_label, update_source, created_at, updated_at)
        SELECT
            1,
            b.committed_at,
            b.uploaded_by_user_id,
            COALESCE(NULLIF(TRIM(u.full_name), ''), NULLIF(TRIM(u.email), ''), NULL),
            'import',
            now(),
            now()
        FROM import_batches b
        LEFT JOIN app_users u ON u.id = b.uploaded_by_user_id
        WHERE b.entity_type = 'employees'::import_entity_type
          AND b.status = 'committed'::import_status
          AND b.committed_at IS NOT NULL
        ORDER BY b.committed_at DESC, b.created_at DESC
        LIMIT 1
        ON CONFLICT (id) DO NOTHING
        """
    )
    op.execute("ALTER TABLE alerts ADD COLUMN IF NOT EXISTS audience VARCHAR(32) NULL")
    op.execute("ALTER TABLE alerts ALTER COLUMN project_id DROP NOT NULL")
    op.execute("CREATE INDEX IF NOT EXISTS ix_alerts_audience ON alerts (audience)")


def downgrade() -> None:
    # Non-destructive: leave existing alerts and backfilled state intact.
    pass
