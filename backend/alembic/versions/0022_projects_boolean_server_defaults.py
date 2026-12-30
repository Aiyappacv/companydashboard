"""add server defaults for projects boolean flags

Revision ID: 0022_projects_boolean_server_defaults
Revises: 0021_employment_movement_raw_sheet_status
Create Date: 2026-12-30 00:00:00

Schema hardening (additive, safe): projects.is_draft_pipeline and
projects.needs_review are NOT NULL but were created without server defaults.
The ORM sets Python-side defaults, but raw SQL/Core inserts that omit these
columns fail. Set server defaults to match the model defaults.
"""
from alembic import op

revision = "0022_projects_boolean_server_defaults"
down_revision = "0021_employment_movement_raw_sheet_status"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE projects ALTER COLUMN is_draft_pipeline SET DEFAULT false")
    op.execute("ALTER TABLE projects ALTER COLUMN needs_review SET DEFAULT false")


def downgrade() -> None:
    # Non-destructive: leave defaults in place.
    pass
