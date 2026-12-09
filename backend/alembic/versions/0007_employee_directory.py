"""employee directory fields and structured project history

Revision ID: 0007_employee_directory
Revises: 0006_contractors_module
Create Date: 2026-12-09 00:00:00
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0007_employee_directory"
down_revision = "0006_contractors_module"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Additive only: existing employee records, lifecycle, contractors and
    # assignments are preserved. ``IF NOT EXISTS`` keeps this safe on databases
    # that were bootstrapped with Base.metadata.create_all().
    op.execute("ALTER TABLE employees ADD COLUMN IF NOT EXISTS work_mode VARCHAR(40)")
    op.execute("ALTER TABLE employees ADD COLUMN IF NOT EXISTS employment_end_date DATE")
    op.execute("ALTER TABLE employees ADD COLUMN IF NOT EXISTS sap_status VARCHAR(120)")
    op.execute("ALTER TABLE employees ADD COLUMN IF NOT EXISTS language VARCHAR(120)")

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS employee_project_history (
            id UUID PRIMARY KEY,
            employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
            slot SMALLINT NOT NULL,
            project_id UUID NULL REFERENCES projects(id) ON DELETE SET NULL,
            project_name_snapshot VARCHAR(255) NOT NULL,
            source_name_raw VARCHAR(255) NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT uq_employee_project_history_slot UNIQUE (employee_id, slot)
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_employee_project_history_employee ON employee_project_history (employee_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_employee_project_history_project ON employee_project_history (project_id)"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS employee_project_history")
    op.execute("ALTER TABLE employees DROP COLUMN IF EXISTS language")
    op.execute("ALTER TABLE employees DROP COLUMN IF EXISTS sap_status")
    op.execute("ALTER TABLE employees DROP COLUMN IF EXISTS employment_end_date")
    op.execute("ALTER TABLE employees DROP COLUMN IF EXISTS work_mode")
