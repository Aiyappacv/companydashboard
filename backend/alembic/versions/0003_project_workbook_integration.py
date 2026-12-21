"""project workbook integration

Revision ID: 0003_project_workbook_integration
Revises: 0002_headcount_source_fields
Create Date: 2026-12-03 00:00:00
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0003_project_workbook_integration"
down_revision = "0002_headcount_source_fields"
branch_labels = None
depends_on = None


def _savepoint():
    return op.get_bind().begin_nested()


def upgrade() -> None:
    # Relax existing projects constraints for workbook imports
    with op.batch_alter_table("projects") as batch:
        for col in ["client_id", "business_unit_id", "work_type", "manager_employee_id", "assistant_manager_employee_id",
                    "operations_manager_employee_id", "senior_manager_employee_id", "start_date", "end_date", "eta_date",
                    "project_aht_seconds", "actual_aht_seconds", "planned_production_units", "actual_production_units"]:
            try:
                with _savepoint():
                    batch.alter_column(col, existing_type=sa.String(), nullable=True)
            except Exception:
                pass
    # Add workbook/source columns
    cols = [
        ("source_workbook", sa.String(255)),
        ("source_worksheet", sa.String(120)),
        ("source_row_number", sa.Integer()),
        ("raw_source", postgresql.JSONB()),
        ("client_name_raw", sa.String(255)),
        ("entity_raw", sa.String(255)),
        ("project_type_raw", sa.String(120)),
        ("project_sub_type_raw", sa.String(120)),
        ("asset_type_raw", sa.String(120)),
        ("language_count_raw", sa.String(80)),
        ("inhouse_vendor_raw", sa.String(120)),
        ("client_lead_raw", sa.String(255)),
        ("hd_manager_raw", sa.String(255)),
        ("project_current_stage_raw", sa.String(120)),
        ("project_status_raw", sa.String(120)),
        ("rag_raw", sa.String(60)),
        ("work_type_raw", sa.String(120)),
        ("sla_raw", sa.String(120)),
        ("rfi_date_raw", sa.String(120)),
        ("rfi_date", sa.Date()),
        ("rfi_closure_date_raw", sa.String(120)),
        ("rfi_closure_date", sa.Date()),
        ("pilot_start_date_raw", sa.String(120)),
        ("pilot_start_date", sa.Date()),
        ("pilot_eta_date_raw", sa.String(120)),
        ("pilot_eta_date", sa.Date()),
        ("pilot_actual_closure_date_raw", sa.String(120)),
        ("pilot_actual_closure_date", sa.Date()),
        ("production_start_date_raw", sa.String(120)),
        ("production_start_date", sa.Date()),
        ("production_eta_date_raw", sa.String(120)),
        ("production_eta_date", sa.Date()),
        ("project_actual_closure_date_raw", sa.String(120)),
        ("project_actual_closure_date", sa.Date()),
        ("current_headcount_reported_raw", sa.String(80)),
        ("current_headcount_reported", sa.Integer()),
        ("total_project_volume_raw", sa.String(80)),
        ("closed_volume_raw", sa.String(80)),
        ("client_backlog_raw", sa.String(80)),
        ("planned_volume_raw", sa.String(80)),
        ("ingested_volume_raw", sa.String(80)),
        ("headcount_required_raw", sa.String(80)),
        ("headcount_allocated_raw", sa.String(80)),
        ("average_aht_minutes_raw", sa.String(80)),
        ("rate_per_task_raw", sa.String(80)),
        ("billing_raw", sa.String(120)),
        ("is_draft_pipeline", sa.Boolean(), False),
        ("lifecycle_classification_raw", sa.String(80)),
        ("needs_review", sa.Boolean(), False),
        ("review_reason", sa.Text()),
    ]
    for c in cols:
        name, typ = c[0], c[1]
        default = c[2] if len(c) > 2 else None
        try:
            with _savepoint():
                op.add_column("projects", sa.Column(name, typ, nullable=True, server_default=sa.text(str(default).lower()) if isinstance(default, bool) else None))
        except Exception:
            pass

    # new tables
    op.create_table(
        "project_source_rows",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("import_batch_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("import_batches.id", ondelete="SET NULL")),
        sa.Column("canonical_project_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("projects.id", ondelete="SET NULL")),
        sa.Column("source_workbook", sa.String(255), nullable=False),
        sa.Column("source_worksheet", sa.String(120), nullable=False),
        sa.Column("source_row_number", sa.Integer(), nullable=False),
        sa.Column("original_headers", postgresql.JSONB(), nullable=False),
        sa.Column("original_row", postgresql.JSONB(), nullable=False),
        sa.Column("normalized_row", postgresql.JSONB(), nullable=False),
        sa.Column("match_status", sa.String(40), nullable=False, server_default="pending"),
        sa.Column("match_confidence", sa.String(20)),
        sa.Column("review_reason", sa.Text()),
        sa.Column("imported_at", sa.DateTime(timezone=False), nullable=False),
        sa.UniqueConstraint("import_batch_id", "source_worksheet", "source_row_number", name="uq_project_source_rows_batch_sheet_row"),
    )
    op.create_index("ix_project_source_rows_batch", "project_source_rows", ["import_batch_id"])
    op.create_index("ix_project_source_rows_project", "project_source_rows", ["canonical_project_id"])
    op.create_index("ix_project_source_rows_sheet", "project_source_rows", ["source_worksheet"])

    op.create_table(
        "project_pipeline_records",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("canonical_project_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("projects.id", ondelete="SET NULL")),
        sa.Column("import_batch_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("import_batches.id", ondelete="SET NULL")),
        sa.Column("source_workbook", sa.String(255)),
        sa.Column("source_worksheet", sa.String(120), nullable=False, server_default="Draft"),
        sa.Column("source_row_number", sa.Integer()),
        sa.Column("sno_raw", sa.String(40)),
        sa.Column("client_raw", sa.String(255)),
        sa.Column("entity_raw", sa.String(255)),
        sa.Column("project_name_raw", sa.String(255)),
        sa.Column("project_type_raw", sa.String(120)),
        sa.Column("asset_type_raw", sa.String(120)),
        sa.Column("language_count_raw", sa.String(80)),
        sa.Column("inhouse_vendor_raw", sa.String(120)),
        sa.Column("hd_manager_raw", sa.String(255)),
        sa.Column("rfi_date_raw", sa.String(120)),
        sa.Column("rfi_closure_date_raw", sa.String(120)),
        sa.Column("rfi_comments_raw", sa.Text()),
        sa.Column("pilot_start_date_raw", sa.String(120)),
        sa.Column("pilot_eta_date_raw", sa.String(120)),
        sa.Column("pilot_actual_closure_date_raw", sa.String(120)),
        sa.Column("pilot_status_raw", sa.String(120)),
        sa.Column("pilot_comments_raw", sa.Text()),
        sa.Column("project_start_date_raw", sa.String(120)),
        sa.Column("project_eta_date_raw", sa.String(120)),
        sa.Column("project_actual_closure_date_raw", sa.String(120)),
        sa.Column("project_status_raw", sa.String(120)),
        sa.Column("project_comments_raw", sa.Text()),
        sa.Column("vendor_poc_email_raw", sa.String(255)),
        sa.Column("client_poc_email_raw", sa.String(255)),
        sa.Column("original_row", postgresql.JSONB(), nullable=False),
        sa.Column("is_draft_pipeline", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=False), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=False), nullable=False),
    )

    op.create_table(
        "project_daily_reports",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("canonical_project_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("projects.id", ondelete="SET NULL")),
        sa.Column("import_batch_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("import_batches.id", ondelete="SET NULL")),
        sa.Column("source_workbook", sa.String(255)),
        sa.Column("source_worksheet", sa.String(120), nullable=False, server_default="Daily Report"),
        sa.Column("source_row_number", sa.Integer()),
        sa.Column("report_date", sa.Date()),
        sa.Column("report_date_raw", sa.String(120)),
        sa.Column("project_name_raw", sa.String(255)),
        sa.Column("stage_raw", sa.String(120)),
        sa.Column("status_raw", sa.String(120)),
        sa.Column("vendor_inhouse_raw", sa.String(120)),
        sa.Column("manager_raw", sa.String(255)),
        sa.Column("rag_raw", sa.String(60)),
        sa.Column("status_comment_raw", sa.Text()),
        sa.Column("client_escalation_count_raw", sa.String(60)),
        sa.Column("escalation_status_raw", sa.String(120)),
        sa.Column("original_row", postgresql.JSONB(), nullable=False),
        sa.Column("source_hash", sa.String(64), nullable=False, server_default=""),
        sa.Column("imported_at", sa.DateTime(timezone=False), nullable=False),
        sa.Column("reported_at", sa.DateTime(timezone=False)),
        sa.UniqueConstraint("canonical_project_id", "report_date", "source_hash", name="uq_project_daily_reports_project_date_hash"),
    )

    op.create_table(
        "project_contacts",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("canonical_project_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("projects.id", ondelete="SET NULL")),
        sa.Column("import_batch_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("import_batches.id", ondelete="SET NULL")),
        sa.Column("source_worksheet", sa.String(120), nullable=False, server_default="Details"),
        sa.Column("source_row_number", sa.Integer()),
        sa.Column("project_name_raw", sa.String(255)),
        sa.Column("team_lead_email", sa.String(255)),
        sa.Column("qa_lead_email", sa.String(255)),
        sa.Column("training_lead_email", sa.String(255)),
        sa.Column("work_type_raw", sa.String(120)),
        sa.Column("language_raw", sa.String(120)),
        sa.Column("original_row", postgresql.JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=False), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=False), nullable=False),
    )

    op.create_table(
        "project_quality_charter_items",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("canonical_project_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("projects.id", ondelete="SET NULL")),
        sa.Column("import_batch_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("import_batches.id", ondelete="SET NULL")),
        sa.Column("source_worksheet", sa.String(120), nullable=False, server_default="Quality Charter"),
        sa.Column("source_row_number", sa.Integer()),
        sa.Column("project_name_raw", sa.String(255)),
        sa.Column("phase_raw", sa.String(255)),
        sa.Column("activity_raw", sa.Text()),
        sa.Column("due_date_raw", sa.String(120)),
        sa.Column("due_date", sa.Date()),
        sa.Column("status_raw", sa.String(120)),
        sa.Column("enabler_raw", sa.Text()),
        sa.Column("original_row", postgresql.JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=False), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=False), nullable=False),
    )

    op.create_table(
        "language_codes",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("language", sa.String(120), nullable=False),
        sa.Column("code", sa.String(40), nullable=False),
        sa.Column("source_worksheet", sa.String(120), nullable=False, server_default="Language Codes"),
        sa.Column("source_row_number", sa.Integer()),
        sa.Column("original_row", postgresql.JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=False), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=False), nullable=False),
        sa.UniqueConstraint("code", name="uq_language_codes_code"),
    )

    op.create_table(
        "operational_reference_rows",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("import_batch_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("import_batches.id", ondelete="SET NULL")),
        sa.Column("source_workbook", sa.String(255)),
        sa.Column("source_worksheet", sa.String(120), nullable=False),
        sa.Column("source_row_number", sa.Integer(), nullable=False),
        sa.Column("original_headers", postgresql.JSONB(), nullable=False),
        sa.Column("original_row", postgresql.JSONB(), nullable=False),
        sa.Column("imported_at", sa.DateTime(timezone=False), nullable=False),
    )

    op.create_table(
        "project_match_reviews",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("import_batch_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("import_batches.id", ondelete="SET NULL")),
        sa.Column("source_worksheet", sa.String(120), nullable=False),
        sa.Column("source_row_number", sa.Integer(), nullable=False),
        sa.Column("project_name_raw", sa.String(255)),
        sa.Column("candidate_project_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("projects.id", ondelete="SET NULL")),
        sa.Column("canonical_project_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("projects.id", ondelete="SET NULL")),
        sa.Column("confidence", sa.String(20), nullable=False, server_default="low"),
        sa.Column("reason", sa.Text()),
        sa.Column("status", sa.String(20), nullable=False, server_default="pending"),
        sa.Column("resolved_by_user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("app_users.id", ondelete="SET NULL")),
        sa.Column("resolved_at", sa.DateTime(timezone=False)),
        sa.Column("created_at", sa.DateTime(timezone=False), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=False), nullable=False),
    )


def downgrade() -> None:
    for t in ["project_match_reviews","operational_reference_rows","language_codes","project_quality_charter_items","project_contacts","project_daily_reports","project_pipeline_records","project_source_rows"]:
        op.drop_table(t)
