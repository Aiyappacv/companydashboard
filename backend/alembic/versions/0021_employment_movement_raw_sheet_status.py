"""employment movement raw sheet update status

Revision ID: 0021_employment_movement_raw_sheet_status
Revises: 0020_workforce_dump_update_tracking
Create Date: 2026-12-30 00:00:00

Additive and idempotent. Adds a Superuser-tracked confirmation field for
whether a movement record has been updated in the original Workforce Dump /
Raw Sheet. Existing records remain NULL (pending) so no historical status is
fabricated.
"""
from alembic import op

revision = "0021_employment_movement_raw_sheet_status"
down_revision = "0020_workforce_dump_update_tracking"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE employment_movement_events
        ADD COLUMN IF NOT EXISTS updated_to_raw_sheet boolean NULL
        """
    )
    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_employment_movement_events_updated_to_raw_sheet
        ON employment_movement_events (updated_to_raw_sheet)
        """
    )


def downgrade() -> None:
    # Non-destructive: leave the column/data in place.
    pass
