"""add employee tech language field

Revision ID: 0010_employee_tech_language
Revises: 0009_project_headcount_rows
Create Date: 2026-12-10 00:00:00
"""
from alembic import op

revision = "0010_employee_tech_language"
down_revision = "0009_project_headcount_rows"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Additive only: preserves existing employee language data.
    op.execute("ALTER TABLE employees ADD COLUMN IF NOT EXISTS tech_language VARCHAR(120)")


def downgrade() -> None:
    op.execute("ALTER TABLE employees DROP COLUMN IF EXISTS tech_language")
