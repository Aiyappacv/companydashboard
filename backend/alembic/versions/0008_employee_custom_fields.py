"""employee custom directory fields

Revision ID: 0008_employee_custom_fields
Revises: 0007_employee_directory
Create Date: 2026-12-09 00:00:00
"""
from alembic import op

revision = "0008_employee_custom_fields"
down_revision = "0007_employee_directory"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Additive only. Preserves employees table/data and existing directory columns.
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS employee_custom_fields (
            id UUID PRIMARY KEY,
            key VARCHAR(80) NOT NULL,
            label VARCHAR(120) NOT NULL,
            data_type VARCHAR(20) NOT NULL DEFAULT 'text',
            options JSONB NULL,
            position INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT uq_employee_custom_fields_key UNIQUE (key)
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_employee_custom_fields_position ON employee_custom_fields (position)"
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS employee_custom_field_values (
            id UUID PRIMARY KEY,
            employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
            field_id UUID NOT NULL REFERENCES employee_custom_fields(id) ON DELETE CASCADE,
            value TEXT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT uq_employee_custom_field_values_employee_field UNIQUE (employee_id, field_id)
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_employee_custom_field_values_employee ON employee_custom_field_values (employee_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_employee_custom_field_values_field ON employee_custom_field_values (field_id)"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS employee_custom_field_values")
    op.execute("DROP TABLE IF EXISTS employee_custom_fields")
