"""initial schema

Revision ID: 0001_initial
Revises: 
Create Date: 2026-12-03 00:00:00
"""
from alembic import op
import sqlalchemy as sa

revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    # For local bootstrap, the application uses SQLAlchemy metadata create_all.
    # This baseline revision is provided so Alembic history exists; generate a
    # full autogenerate revision against a live database for production rollout.
    pass


def downgrade() -> None:
    pass
