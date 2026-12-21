from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import BigInteger, Boolean, Date, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin
from app.models.auth import new_uuid


class ProjectSourceRow(Base):
    __tablename__ = "project_source_rows"
    __table_args__ = (
        Index("ix_project_source_rows_batch", "import_batch_id"),
        Index("ix_project_source_rows_project", "canonical_project_id"),
        Index("ix_project_source_rows_sheet", "source_worksheet"),
        UniqueConstraint("import_batch_id", "source_worksheet", "source_row_number", name="uq_project_source_rows_batch_sheet_row"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    import_batch_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("import_batches.id", ondelete="SET NULL"))
    canonical_project_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="SET NULL"))
    source_workbook: Mapped[str] = mapped_column(String(255), nullable=False)
    source_worksheet: Mapped[str] = mapped_column(String(120), nullable=False)
    source_row_number: Mapped[int] = mapped_column(Integer, nullable=False)
    original_headers: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    original_row: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    normalized_row: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    match_status: Mapped[str] = mapped_column(String(40), nullable=False, default="pending")
    match_confidence: Mapped[str | None] = mapped_column(String(20))
    review_reason: Mapped[str | None] = mapped_column(Text)
    imported_at: Mapped[datetime] = mapped_column(nullable=False)


class ProjectPipelineRecord(Base, TimestampMixin):
    __tablename__ = "project_pipeline_records"
    __table_args__ = (
        Index("ix_project_pipeline_records_project", "canonical_project_id"),
        Index("ix_project_pipeline_records_sheet_row", "source_worksheet", "source_row_number"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    canonical_project_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="SET NULL"))
    import_batch_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("import_batches.id", ondelete="SET NULL"))
    source_workbook: Mapped[str | None] = mapped_column(String(255))
    source_worksheet: Mapped[str] = mapped_column(String(120), nullable=False, default="Draft")
    source_row_number: Mapped[int | None] = mapped_column(Integer)
    sno_raw: Mapped[str | None] = mapped_column(String(40))
    client_raw: Mapped[str | None] = mapped_column(String(255))
    entity_raw: Mapped[str | None] = mapped_column(String(255))
    project_name_raw: Mapped[str | None] = mapped_column(String(255))
    project_type_raw: Mapped[str | None] = mapped_column(String(120))
    asset_type_raw: Mapped[str | None] = mapped_column(String(120))
    language_count_raw: Mapped[str | None] = mapped_column(String(80))
    inhouse_vendor_raw: Mapped[str | None] = mapped_column(String(120))
    hd_manager_raw: Mapped[str | None] = mapped_column(String(255))
    rfi_date_raw: Mapped[str | None] = mapped_column(String(120))
    rfi_closure_date_raw: Mapped[str | None] = mapped_column(String(120))
    rfi_comments_raw: Mapped[str | None] = mapped_column(Text)
    pilot_start_date_raw: Mapped[str | None] = mapped_column(String(120))
    pilot_eta_date_raw: Mapped[str | None] = mapped_column(String(120))
    pilot_actual_closure_date_raw: Mapped[str | None] = mapped_column(String(120))
    pilot_status_raw: Mapped[str | None] = mapped_column(String(120))
    pilot_comments_raw: Mapped[str | None] = mapped_column(Text)
    project_start_date_raw: Mapped[str | None] = mapped_column(String(120))
    project_eta_date_raw: Mapped[str | None] = mapped_column(String(120))
    project_actual_closure_date_raw: Mapped[str | None] = mapped_column(String(120))
    project_status_raw: Mapped[str | None] = mapped_column(String(120))
    project_comments_raw: Mapped[str | None] = mapped_column(Text)
    vendor_poc_email_raw: Mapped[str | None] = mapped_column(String(255))
    client_poc_email_raw: Mapped[str | None] = mapped_column(String(255))
    original_row: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    is_draft_pipeline: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)


class ProjectDailyReport(Base):
    __tablename__ = "project_daily_reports"
    __table_args__ = (
        Index("ix_project_daily_reports_project", "canonical_project_id"),
        Index("ix_project_daily_reports_date", "report_date"),
        UniqueConstraint("canonical_project_id", "report_date", "source_hash", name="uq_project_daily_reports_project_date_hash"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    canonical_project_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="SET NULL"))
    import_batch_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("import_batches.id", ondelete="SET NULL"))
    source_workbook: Mapped[str | None] = mapped_column(String(255))
    source_worksheet: Mapped[str] = mapped_column(String(120), nullable=False, default="Daily Report")
    source_row_number: Mapped[int | None] = mapped_column(Integer)
    report_date: Mapped[date | None] = mapped_column(Date)
    report_date_raw: Mapped[str | None] = mapped_column(String(120))
    report_column_header: Mapped[str | None] = mapped_column(String(255))
    is_dated_column: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    project_name_raw: Mapped[str | None] = mapped_column(String(255))
    stage_raw: Mapped[str | None] = mapped_column(String(120))
    status_raw: Mapped[str | None] = mapped_column(String(120))
    vendor_inhouse_raw: Mapped[str | None] = mapped_column(String(120))
    manager_raw: Mapped[str | None] = mapped_column(String(255))
    rag_raw: Mapped[str | None] = mapped_column(String(60))
    status_comment_raw: Mapped[str | None] = mapped_column(Text)
    client_escalation_count_raw: Mapped[str | None] = mapped_column(String(60))
    escalation_status_raw: Mapped[str | None] = mapped_column(String(120))
    original_row: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    source_hash: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    imported_at: Mapped[datetime] = mapped_column(nullable=False)
    reported_at: Mapped[datetime | None] = mapped_column()


class ProjectContact(Base, TimestampMixin):
    __tablename__ = "project_contacts"
    __table_args__ = (
        Index("ix_project_contacts_project", "canonical_project_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    canonical_project_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="SET NULL"))
    import_batch_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("import_batches.id", ondelete="SET NULL"))
    source_worksheet: Mapped[str] = mapped_column(String(120), nullable=False, default="Details")
    source_row_number: Mapped[int | None] = mapped_column(Integer)
    project_name_raw: Mapped[str | None] = mapped_column(String(255))
    team_lead_email: Mapped[str | None] = mapped_column(String(255))
    qa_lead_email: Mapped[str | None] = mapped_column(String(255))
    training_lead_email: Mapped[str | None] = mapped_column(String(255))
    work_type_raw: Mapped[str | None] = mapped_column(String(120))
    language_raw: Mapped[str | None] = mapped_column(String(120))
    original_row: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class ProjectQualityCharterItem(Base, TimestampMixin):
    __tablename__ = "project_quality_charter_items"
    __table_args__ = (
        Index("ix_project_quality_charter_project", "canonical_project_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    canonical_project_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="SET NULL"))
    import_batch_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("import_batches.id", ondelete="SET NULL"))
    source_worksheet: Mapped[str] = mapped_column(String(120), nullable=False, default="Quality Charter")
    source_row_number: Mapped[int | None] = mapped_column(Integer)
    project_name_raw: Mapped[str | None] = mapped_column(String(255))
    phase_raw: Mapped[str | None] = mapped_column(String(255))
    activity_raw: Mapped[str | None] = mapped_column(Text)
    due_date_raw: Mapped[str | None] = mapped_column(String(120))
    due_date: Mapped[date | None] = mapped_column(Date)
    status_raw: Mapped[str | None] = mapped_column(String(120))
    enabler_raw: Mapped[str | None] = mapped_column(Text)
    is_phase_header: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    item_order: Mapped[int | None] = mapped_column(Integer)
    original_row: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class LanguageCode(Base, TimestampMixin):
    __tablename__ = "language_codes"
    __table_args__ = (UniqueConstraint("code", name="uq_language_codes_code"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    language: Mapped[str] = mapped_column(String(120), nullable=False)
    code: Mapped[str] = mapped_column(String(40), nullable=False)
    source_worksheet: Mapped[str] = mapped_column(String(120), nullable=False, default="Language Codes")
    source_row_number: Mapped[int | None] = mapped_column(Integer)
    original_row: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class OperationalReferenceRow(Base):
    __tablename__ = "operational_reference_rows"
    __table_args__ = (
        Index("ix_operational_reference_rows_sheet", "source_worksheet"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    import_batch_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("import_batches.id", ondelete="SET NULL"))
    source_workbook: Mapped[str | None] = mapped_column(String(255))
    source_worksheet: Mapped[str] = mapped_column(String(120), nullable=False)
    source_row_number: Mapped[int] = mapped_column(Integer, nullable=False)
    original_headers: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    original_row: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    imported_at: Mapped[datetime] = mapped_column(nullable=False)


class ProjectMatchReview(Base, TimestampMixin):
    __tablename__ = "project_match_reviews"
    __table_args__ = (
        Index("ix_project_match_reviews_status", "status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    import_batch_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("import_batches.id", ondelete="SET NULL"))
    source_worksheet: Mapped[str] = mapped_column(String(120), nullable=False)
    source_row_number: Mapped[int] = mapped_column(Integer, nullable=False)
    project_name_raw: Mapped[str | None] = mapped_column(String(255))
    candidate_project_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="SET NULL"))
    canonical_project_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="SET NULL"))
    confidence: Mapped[str] = mapped_column(String(20), nullable=False, default="low")
    reason: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")  # pending/accepted/rejected
    resolved_by_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("app_users.id", ondelete="SET NULL"))
    resolved_at: Mapped[datetime | None] = mapped_column()



class ProjectHeadcountCustomColumn(Base, TimestampMixin):
    """User-defined custom column for Project Headcount Overview."""

    __tablename__ = "project_headcount_custom_columns"
    __table_args__ = (
        UniqueConstraint("key", name="uq_project_headcount_custom_columns_key"),
        Index("ix_project_headcount_custom_columns_position", "position"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    key: Mapped[str] = mapped_column(String(80), nullable=False)
    label: Mapped[str] = mapped_column(String(120), nullable=False)
    data_type: Mapped[str] = mapped_column(String(20), nullable=False, default="text")  # text|number|date|dropdown
    options_json: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # Optional placement anchor for display order. Null => legacy append-after-system-columns.
    anchor_key: Mapped[str | None] = mapped_column(String(120), nullable=True)
    anchor_placement: Mapped[str | None] = mapped_column(String(10), nullable=True)  # before|after

    values: Mapped[list["ProjectHeadcountCustomValue"]] = relationship(back_populates="column", cascade="all, delete-orphan")


class ProjectHeadcountCustomValue(Base, TimestampMixin):
    """Value for one custom headcount column for one project (normalized key)."""

    __tablename__ = "project_headcount_custom_values"
    __table_args__ = (
        UniqueConstraint("column_id", "project_name_normalized", name="uq_project_headcount_custom_values_col_project"),
        Index("ix_project_headcount_custom_values_col", "column_id"),
        Index("ix_project_headcount_custom_values_project", "project_name_normalized"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    column_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("project_headcount_custom_columns.id", ondelete="CASCADE"), nullable=False)
    project_name_normalized: Mapped[str] = mapped_column(String(255), nullable=False)
    value: Mapped[str | None] = mapped_column(Text)

    column: Mapped[ProjectHeadcountCustomColumn] = relationship(back_populates="values", lazy="joined")

class ProjectHeadcountRow(Base, TimestampMixin):
    """Project-level headcount row sourced from Mark_HC_Split workbook.

    Stores project allocation/headcount as reported by the workbook. This is
    intentionally separate from unique workforce totals (one employee may be
    allocated across projects).
    """

    __tablename__ = "project_headcount_rows"
    __table_args__ = (
        UniqueConstraint("source_sheet", "project_name_normalized", name="uq_project_headcount_rows_sheet_project"),
        Index("ix_project_headcount_rows_project_name", "project_name"),
        Index("ix_project_headcount_rows_stage", "stage"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    project_name: Mapped[str] = mapped_column(String(255), nullable=False)
    project_name_normalized: Mapped[str] = mapped_column(String(255), nullable=False)
    head_count: Mapped[int | None] = mapped_column(Integer)
    start_date: Mapped[date | None] = mapped_column(Date)
    end_date: Mapped[date | None] = mapped_column(Date)
    stage: Mapped[str | None] = mapped_column(String(120))
    action_needed: Mapped[str | None] = mapped_column(Text)
    source_workbook: Mapped[str | None] = mapped_column(String(255))
    source_sheet: Mapped[str | None] = mapped_column(String(120))
    source_row_number: Mapped[int | None] = mapped_column(Integer)
    action_needed_is_manual: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
