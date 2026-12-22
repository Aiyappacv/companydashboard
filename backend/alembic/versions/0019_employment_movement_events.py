"""employment movement events history

Revision ID: 0019_employment_movement_events
Revises: 0018_project_headcount_custom_column_position
Create Date: 2026-12-22 00:00:00

Additive and idempotent. Stores immutable manager/project movement history.
"""
from alembic import op

revision = "0019_employment_movement_events"
down_revision = "0018_project_headcount_custom_column_position"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS employment_movement_events (
            id uuid PRIMARY KEY,
            employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
            employee_code_snapshot varchar(64) NOT NULL,
            employee_name_snapshot varchar(255) NOT NULL,
            official_email_snapshot varchar(255) NULL,
            previous_manager_id uuid NULL REFERENCES employees(id) ON DELETE SET NULL,
            previous_manager_name varchar(255) NULL,
            new_manager_id uuid NULL REFERENCES employees(id) ON DELETE SET NULL,
            new_manager_name varchar(255) NULL,
            previous_project_name varchar(255) NULL,
            new_project_name varchar(255) NULL,
            movement_type varchar(40) NOT NULL,
            effective_date date NOT NULL,
            reason text NULL,
            updated_by_user_id uuid NULL REFERENCES app_users(id) ON DELETE SET NULL,
            updated_by_name_snapshot varchar(255) NULL,
            updated_by_email_snapshot varchar(255) NULL,
            source varchar(40) NOT NULL DEFAULT 'manual',
            dedupe_key varchar(255) NULL,
            created_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute("CREATE INDEX IF NOT EXISTS ix_employment_movement_events_employee_effective ON employment_movement_events (employee_id, effective_date)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_employment_movement_events_prev_manager ON employment_movement_events (previous_manager_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_employment_movement_events_new_manager ON employment_movement_events (new_manager_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_employment_movement_events_prev_project ON employment_movement_events (previous_project_name)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_employment_movement_events_new_project ON employment_movement_events (new_project_name)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_employment_movement_events_type ON employment_movement_events (movement_type)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_employment_movement_events_created_at ON employment_movement_events (created_at)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_employment_movement_events_employee_created ON employment_movement_events (employee_id, created_at)")
    # unique dedupe key when present
    op.execute("CREATE UNIQUE INDEX IF NOT EXISTS uq_employment_movement_events_dedupe_key ON employment_movement_events (dedupe_key) WHERE dedupe_key IS NOT NULL")


def downgrade() -> None:
    # Non-destructive.
    pass
