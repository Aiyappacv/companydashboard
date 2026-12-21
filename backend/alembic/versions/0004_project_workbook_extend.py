"""extend project workbook integration

Revision ID: 0004_project_workbook_extend
Revises: 0003_project_workbook_integration
Create Date: 2026-12-03 00:10:00
"""
from alembic import op
import sqlalchemy as sa

revision = "0004_project_workbook_extend"
down_revision = "0003_project_workbook_integration"
branch_labels = None
depends_on = None


def _add_column(table, col):
    try:
        with op.get_bind().begin_nested():
            op.add_column(table, col)
    except Exception:
        pass


def upgrade() -> None:
    # enum value for import batches (postgres)
    try:
        op.execute("ALTER TYPE import_entity_type ADD VALUE IF NOT EXISTS 'project_workbook'")
    except Exception:
        pass

    # projects extra raw/preservation fields
    for name, typ, nullable, default in [
        ("planned_volume_minutes_raw", sa.String(80), True, None),
        ("ingested_volume_minutes_raw", sa.String(80), True, None),
        ("pilot_duration_days_raw", sa.String(80), True, None),
        ("project_duration_days_raw", sa.String(80), True, None),
        ("project_comments_raw", sa.Text(), True, None),
        ("hd_poc_email_raw", sa.Text(), True, None),
        ("vendor_poc_email_raw", sa.Text(), True, None),
        ("client_poc_email_raw", sa.Text(), True, None),
        ("lifecycle_classification", sa.String(40), True, None),
    ]:
        _add_column("projects", sa.Column(name, typ, nullable=nullable, server_default=default))

    # project_daily_reports extensions for dated columns
    for name, typ, nullable, default in [
        ("report_column_header", sa.String(255), True, None),
        ("is_dated_column", sa.Boolean(), False, sa.text("false")),
    ]:
        _add_column("project_daily_reports", sa.Column(name, typ, nullable=nullable, server_default=default))

    # quality charter block metadata
    for name, typ, nullable, default in [
        ("is_phase_header", sa.Boolean(), False, sa.text("false")),
        ("item_order", sa.Integer(), True, None),
    ]:
        _add_column("project_quality_charter_items", sa.Column(name, typ, nullable=nullable, server_default=default))

    # project_assignments allocation metadata
    for name, typ, nullable, default in [
        ("allocation_status", sa.String(30), False, "active"),
        ("source", sa.String(30), False, "manual"),
        ("manager_name_raw", sa.String(255), True, None),
        ("designation_raw", sa.String(120), True, None),
    ]:
        _add_column("project_assignments", sa.Column(name, typ, nullable=nullable, server_default=default))


def downgrade() -> None:
    # non-destructive downgrade: keep columns
    pass
