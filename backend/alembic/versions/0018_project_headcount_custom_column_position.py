"""add anchor positioning for project headcount custom columns

Revision ID: 0018_project_headcount_custom_column_position
Revises: 0017_exited_employee_permanent_delete
Create Date: 2026-03-21

Additive and idempotent. Supports inserting custom columns at a chosen position
relative to system/custom columns while preserving existing order.
"""
from alembic import op

revision = "0018_project_headcount_custom_column_position"
down_revision = "0017_exited_employee_permanent_delete"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE project_headcount_custom_columns
        ADD COLUMN IF NOT EXISTS anchor_key varchar(120) NULL,
        ADD COLUMN IF NOT EXISTS anchor_placement varchar(10) NULL
        """
    )


def downgrade() -> None:
    # Non-destructive: keep data.
    pass
