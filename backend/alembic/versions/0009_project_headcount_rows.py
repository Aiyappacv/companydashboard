"""project headcount rows from Mark_HC_Split

Revision ID: 0009_project_headcount_rows
Revises: 0008_employee_custom_fields
Create Date: 2026-12-09 00:00:00
"""
from alembic import op

revision = "0009_project_headcount_rows"
down_revision = "0008_employee_custom_fields"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS project_headcount_rows (
            id UUID PRIMARY KEY,
            project_name VARCHAR(255) NOT NULL,
            project_name_normalized VARCHAR(255) NOT NULL,
            head_count INTEGER NULL,
            start_date DATE NULL,
            end_date DATE NULL,
            stage VARCHAR(120) NULL,
            action_needed TEXT NULL,
            source_workbook VARCHAR(255) NULL,
            source_sheet VARCHAR(120) NULL,
            source_row_number INTEGER NULL,
            action_needed_is_manual BOOLEAN NOT NULL DEFAULT false,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT uq_project_headcount_rows_sheet_project UNIQUE (source_sheet, project_name_normalized)
        )
        """
    )
    # Compatibility if table name/constraint differs in manual envs - no-op.
    op.execute("CREATE INDEX IF NOT EXISTS ix_project_headcount_rows_project_name ON project_headcount_rows (project_name)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_project_headcount_rows_stage ON project_headcount_rows (stage)")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS project_headcount_rows")
