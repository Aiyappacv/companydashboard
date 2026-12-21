"""headcount source fields

Revision ID: 0002_headcount_source_fields
Revises: 0001_initial
Create Date: 2026-12-03 00:00:00
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0002_headcount_source_fields"
down_revision = "0001_initial"
branch_labels = None
depends_on = None


def _add_col_ddl(column_ddl: str) -> None:
    # Idempotent for both fresh-baseline DBs (0001 may already include these
    # columns in final model shape) and legacy DBs upgrading from pre-0002.
    op.execute(f"ALTER TABLE employees ADD COLUMN IF NOT EXISTS {column_ddl}")


def upgrade() -> None:
    # Extend employment_type enum (safe if already present).
    op.execute("ALTER TYPE employment_type ADD VALUE IF NOT EXISTS 'OTHER'")

    # Make existing columns nullable where needed (no-op when already nullable).
    with op.batch_alter_table("employees") as batch:
        batch.alter_column("designation_id", existing_type=sa.SmallInteger(), nullable=True)
        batch.alter_column("location_id", existing_type=sa.SmallInteger(), nullable=True)
        batch.alter_column(
            "employment_type",
            existing_type=postgresql.ENUM("FTE", "CONTRACT", "OTHER", name="employment_type"),
            nullable=True,
        )
        batch.alter_column("joined_on", existing_type=sa.Date(), nullable=True)
        batch.alter_column(
            "employee_code",
            existing_type=sa.String(length=16),
            type_=sa.String(length=32),
            existing_nullable=False,
        )
        batch.alter_column(
            "full_name",
            existing_type=sa.String(length=120),
            type_=sa.String(length=255),
            existing_nullable=False,
        )

    # Add source fields (idempotent).
    _add_col_ddl("source_sno INTEGER")
    _add_col_ddl("source_employee_id VARCHAR(64)")
    _add_col_ddl("manager_name VARCHAR(255)")
    _add_col_ddl("lob VARCHAR(120)")
    _add_col_ddl("employment_category VARCHAR(64)")
    _add_col_ddl("official_email VARCHAR(255)")
    _add_col_ddl("location_name VARCHAR(120)")
    _add_col_ddl("normalized_location VARCHAR(120)")
    _add_col_ddl("source_status VARCHAR(120)")
    _add_col_ddl("notice_status VARCHAR(64)")
    _add_col_ddl("first_lwd DATE")
    _add_col_ddl("second_lwd DATE")
    _add_col_ddl("third_lwd DATE")
    _add_col_ddl("first_lwd_raw VARCHAR(120)")
    _add_col_ddl("second_lwd_raw VARCHAR(120)")
    _add_col_ddl("third_lwd_raw VARCHAR(120)")
    _add_col_ddl("ops_sheet_status VARCHAR(64)")
    _add_col_ddl("comments TEXT")
    _add_col_ddl("ops_comments TEXT")
    _add_col_ddl("source_row_number INTEGER")
    _add_col_ddl("import_batch_id UUID")
    _add_col_ddl("needs_review BOOLEAN NOT NULL DEFAULT false")
    _add_col_ddl("review_reason TEXT")

    op.execute("CREATE INDEX IF NOT EXISTS ix_employees_source_employee_id ON employees (source_employee_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_employees_manager_id ON employees (manager_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_employees_designation_id ON employees (designation_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_employees_employment_status ON employees (employment_status)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_employees_official_email ON employees (official_email)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_employees_employment_category ON employees (employment_category)")


def downgrade() -> None:
    # no-op (keep data)
    pass
