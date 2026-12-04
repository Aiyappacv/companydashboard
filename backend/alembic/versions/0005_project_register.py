"""project register custom rows and columns

Revision ID: 0005_project_register
Revises: 0004_project_workbook_extend
Create Date: 2026-12-04 00:00:00
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0005_project_register"
down_revision = "0004_project_workbook_extend"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "project_register_columns",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("key", sa.String(80), nullable=False, unique=True),
        sa.Column("label", sa.String(120), nullable=False),
        sa.Column("data_type", sa.String(20), nullable=False, server_default="text"),
        sa.Column("position", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_project_register_columns_position",
        "project_register_columns",
        ["position"],
    )
    op.create_table(
        "project_register_values",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "column_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("project_register_columns.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("value", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint(
            "project_id", "column_id", name="uq_project_register_values_project_column"
        ),
    )
    op.create_index(
        "ix_project_register_values_project", "project_register_values", ["project_id"]
    )
    op.create_index(
        "ix_project_register_values_column", "project_register_values", ["column_id"]
    )


def downgrade() -> None:
    op.drop_table("project_register_values")
    op.drop_table("project_register_columns")
