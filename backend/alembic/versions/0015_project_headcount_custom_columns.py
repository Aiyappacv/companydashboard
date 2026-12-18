"""add project headcount custom columns

Revision ID: 0015_project_headcount_custom_columns
Revises: 0014_manager_role_column
Create Date: 2026-12-18 00:00:00

Additive and idempotent. Stores user-defined Project Headcount Overview columns
and per-project values without changing existing project headcount rows.
"""
from alembic import op

revision = "0015_project_headcount_custom_columns"
down_revision = "0014_manager_role_column"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS project_headcount_custom_columns (
            id uuid PRIMARY KEY,
            key varchar(80) NOT NULL,
            label varchar(120) NOT NULL,
            data_type varchar(20) NOT NULL DEFAULT 'text',
            options_json jsonb NOT NULL DEFAULT '[]'::jsonb,
            position integer NOT NULL DEFAULT 0,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT uq_project_headcount_custom_columns_key UNIQUE (key)
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_project_headcount_custom_columns_position ON project_headcount_custom_columns (position)"
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS project_headcount_custom_values (
            id uuid PRIMARY KEY,
            column_id uuid NOT NULL REFERENCES project_headcount_custom_columns(id) ON DELETE CASCADE,
            project_name_normalized varchar(255) NOT NULL,
            value text NULL,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT uq_project_headcount_custom_values_col_project UNIQUE (column_id, project_name_normalized)
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_project_headcount_custom_values_col ON project_headcount_custom_values (column_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_project_headcount_custom_values_project ON project_headcount_custom_values (project_name_normalized)"
    )


def downgrade() -> None:
    # Non-destructive: keep data.
    pass
