"""sync state for cross-instance realtime invalidation

Revision ID: 0016_sync_state
Revises: 0015_project_headcount_custom_columns
Create Date: 2026-12-18 00:00:00

Additive and idempotent. Stores a DB-backed data version used by clients to
detect cross-user/cross-instance mutations (no in-memory broadcast).
"""
from alembic import op

revision = "0016_sync_state"
down_revision = "0015_project_headcount_custom_columns"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS app_sync_state (
            key varchar(64) PRIMARY KEY,
            version bigint NOT NULL DEFAULT 1,
            updated_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        """
        INSERT INTO app_sync_state (key, version, updated_at)
        VALUES ('dashboard', 1, now())
        ON CONFLICT (key) DO NOTHING
        """
    )


def downgrade() -> None:
    # Non-destructive: keep data.
    pass
