"""contractors module

Revision ID: 0006_contractors_module
Revises: 0005_project_register
Create Date: 2026-12-09 00:00:00
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0006_contractors_module"
down_revision = "0005_project_register"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "contractor_profiles",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("employee_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("employees.id", ondelete="CASCADE"), nullable=False),
        sa.Column("contract_start_date", sa.Date(), nullable=False),
        sa.Column("contract_end_date", sa.Date(), nullable=False),
        sa.Column("initial_end_date", sa.Date(), nullable=False),
        sa.Column("extension_status", sa.String(length=40), nullable=False, server_default="NONE"),
        sa.Column("extended_end_date", sa.Date(), nullable=True),
        sa.Column("exceptional_extension_days", sa.Integer(), nullable=True),
        sa.Column("exceptional_extension_reason", sa.Text(), nullable=True),
        sa.Column("exceptional_extension_approved_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("first_reminder_sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("second_reminder_sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("rehire_eligible", sa.Boolean(), nullable=True),
        sa.Column("rehire_reliable", sa.Boolean(), nullable=True),
        sa.Column("rehire_recommendation", sa.Text(), nullable=True),
        sa.Column("rehire_comments", sa.Text(), nullable=True),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("closed_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.UniqueConstraint("employee_id", name="uq_contractor_profiles_employee_id"),
    )
    op.create_index("ix_contractor_profiles_employee_id", "contractor_profiles", ["employee_id"], unique=True)
    op.create_index("ix_contractor_profiles_contract_end", "contractor_profiles", ["contract_end_date"])
    op.create_index("ix_contractor_profiles_extension_status", "contractor_profiles", ["extension_status"])

    op.create_table(
        "contractor_extension_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("profile_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("contractor_profiles.id", ondelete="CASCADE"), nullable=False),
        sa.Column("action", sa.String(length=40), nullable=False),
        sa.Column("previous_end_date", sa.Date(), nullable=False),
        sa.Column("new_end_date", sa.Date(), nullable=False),
        sa.Column("days_added", sa.Integer(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("acted_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("acted_by_email", sa.String(length=255), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )
    op.create_index("ix_contractor_extension_events_profile_id", "contractor_extension_events", ["profile_id"])

    op.create_table(
        "contractor_closures",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("profile_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("contractor_profiles.id", ondelete="CASCADE"), nullable=False),
        sa.Column("last_working_date", sa.Date(), nullable=False),
        sa.Column("contract_closure_date", sa.Date(), nullable=False),
        sa.Column("reason_code", sa.String(length=60), nullable=False),
        sa.Column("reason_other_comment", sa.Text(), nullable=True),
        sa.Column("reliable_resource", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("rehire_eligible", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("rehire_recommendation", sa.Text(), nullable=True),
        sa.Column("admin_comments", sa.Text(), nullable=True),
        sa.Column("closed_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("closed_by_email", sa.String(length=255), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.UniqueConstraint("profile_id", name="uq_contractor_closures_profile_id"),
    )
    op.create_index("ix_contractor_closures_profile_id", "contractor_closures", ["profile_id"], unique=True)

    op.create_table(
        "contractor_project_history",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("employee_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("employees.id", ondelete="CASCADE"), nullable=False),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("projects.id", ondelete="SET NULL"), nullable=True),
        sa.Column("project_name_snapshot", sa.String(length=255), nullable=False),
        sa.Column("client_snapshot", sa.String(length=255), nullable=True),
        sa.Column("project_manager_snapshot", sa.String(length=255), nullable=True),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=True),
        sa.Column("assignment_status", sa.String(length=40), nullable=False, server_default="active"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )
    op.create_index("ix_contractor_project_history_employee_id", "contractor_project_history", ["employee_id"])
    op.create_index("ix_contractor_project_history_project_id", "contractor_project_history", ["project_id"])
    op.create_index("ix_contractor_project_history_start", "contractor_project_history", ["start_date"])

    op.create_table(
        "contractor_notifications",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("employee_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("employees.id", ondelete="CASCADE"), nullable=False),
        sa.Column("stage", sa.String(length=40), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("action_required", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("is_read", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("read_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("payload_json", postgresql.JSONB(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )
    op.create_index("ix_contractor_notifications_employee_id", "contractor_notifications", ["employee_id"])
    op.create_index("ix_contractor_notifications_stage", "contractor_notifications", ["stage"])
    op.create_index("ix_contractor_notifications_read", "contractor_notifications", ["is_read"])
    op.create_index("ix_contractor_notifications_created", "contractor_notifications", ["created_at"])

    op.create_table(
        "contractor_duplicate_warnings",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("employee_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("employees.id", ondelete="CASCADE"), nullable=False),
        sa.Column("project_ids", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("overlap_start", sa.Date(), nullable=False),
        sa.Column("overlap_end", sa.Date(), nullable=True),
        sa.Column("detected_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("resolved_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("resolution_note", sa.Text(), nullable=True),
    )
    op.create_index("ix_contractor_duplicate_warnings_employee_id", "contractor_duplicate_warnings", ["employee_id"])
    op.create_index("ix_contractor_duplicate_warnings_resolved", "contractor_duplicate_warnings", ["resolved_at"])


def downgrade() -> None:
    op.drop_index("ix_contractor_duplicate_warnings_resolved", table_name="contractor_duplicate_warnings")
    op.drop_index("ix_contractor_duplicate_warnings_employee_id", table_name="contractor_duplicate_warnings")
    op.drop_table("contractor_duplicate_warnings")
    op.drop_index("ix_contractor_notifications_created", table_name="contractor_notifications")
    op.drop_index("ix_contractor_notifications_read", table_name="contractor_notifications")
    op.drop_index("ix_contractor_notifications_stage", table_name="contractor_notifications")
    op.drop_index("ix_contractor_notifications_employee_id", table_name="contractor_notifications")
    op.drop_table("contractor_notifications")
    op.drop_index("ix_contractor_project_history_start", table_name="contractor_project_history")
    op.drop_index("ix_contractor_project_history_project_id", table_name="contractor_project_history")
    op.drop_index("ix_contractor_project_history_employee_id", table_name="contractor_project_history")
    op.drop_table("contractor_project_history")
    op.drop_index("ix_contractor_closures_profile_id", table_name="contractor_closures")
    op.drop_table("contractor_closures")
    op.drop_index("ix_contractor_extension_events_profile_id", table_name="contractor_extension_events")
    op.drop_table("contractor_extension_events")
    op.drop_index("ix_contractor_profiles_extension_status", table_name="contractor_profiles")
    op.drop_index("ix_contractor_profiles_contract_end", table_name="contractor_profiles")
    op.drop_index("ix_contractor_profiles_employee_id", table_name="contractor_profiles")
    op.drop_table("contractor_profiles")
