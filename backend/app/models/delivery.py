from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin
from app.models.enums import (
    MilestoneStatus,
    PhaseName,
    Priority,
    ProjectLifecycle,
    WorkType,
    pg_enum,
)
from app.models.auth import new_uuid


class Project(Base, TimestampMixin):
    __tablename__ = "projects"
    __table_args__ = (
        CheckConstraint("end_date IS NULL OR start_date IS NULL OR end_date >= start_date", name="ck_projects_dates"),
        CheckConstraint("project_aht_seconds IS NULL OR project_aht_seconds > 0", name="ck_projects_project_aht"),
        CheckConstraint("actual_aht_seconds IS NULL OR actual_aht_seconds >= 0", name="ck_projects_actual_aht"),
        CheckConstraint("planned_production_units IS NULL OR planned_production_units >= 0", name="ck_projects_planned_units"),
        CheckConstraint("actual_production_units IS NULL OR actual_production_units >= 0", name="ck_projects_actual_units"),
        Index("ix_projects_client_id", "client_id"),
        Index("ix_projects_business_unit_id", "business_unit_id"),
        Index("ix_projects_priority", "priority"),
        Index("ix_projects_lifecycle_status", "lifecycle_status"),
        Index("ix_projects_manager_employee_id", "manager_employee_id"),
        Index("ix_projects_eta_date", "eta_date"),
        Index("ix_projects_deleted_at", "deleted_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    legacy_id: Mapped[str] = mapped_column(String(40), unique=True, nullable=False)
    project_code: Mapped[str] = mapped_column(String(24), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    client_id: Mapped[int | None] = mapped_column(
        SmallInteger, ForeignKey("clients.id", ondelete="RESTRICT"), nullable=True
    )
    business_unit_id: Mapped[int | None] = mapped_column(
        SmallInteger, ForeignKey("business_units.id", ondelete="RESTRICT"), nullable=True
    )
    work_type: Mapped[WorkType | None] = mapped_column(pg_enum(WorkType, "work_type"), nullable=True)
    priority: Mapped[Priority] = mapped_column(
        pg_enum(Priority, "priority"), nullable=False, default=Priority.MEDIUM
    )
    lifecycle_status: Mapped[ProjectLifecycle] = mapped_column(
        pg_enum(ProjectLifecycle, "project_lifecycle"),
        nullable=False,
        default=ProjectLifecycle.ACTIVE,
    )
    manager_employee_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="RESTRICT"), nullable=True
    )
    assistant_manager_employee_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="RESTRICT"), nullable=True
    )
    operations_manager_employee_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="RESTRICT"), nullable=True
    )
    senior_manager_employee_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="RESTRICT"), nullable=True
    )
    start_date: Mapped[date | None] = mapped_column(nullable=True)
    end_date: Mapped[date | None] = mapped_column(nullable=True)
    eta_date: Mapped[date | None] = mapped_column(nullable=True)
    project_aht_seconds: Mapped[Decimal | None] = mapped_column(Numeric(8, 2), nullable=True)
    actual_aht_seconds: Mapped[Decimal | None] = mapped_column(Numeric(8, 2), nullable=True)
    planned_production_units: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    actual_production_units: Mapped[int | None] = mapped_column(BigInteger, nullable=True, default=0)
    last_updated_at: Mapped[datetime] = mapped_column(nullable=False)
    tint_hex: Mapped[str | None] = mapped_column(String(7))
    notes: Mapped[str | None] = mapped_column(Text)
    deleted_at: Mapped[datetime | None] = mapped_column()
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_users.id", ondelete="SET NULL")
    )
    updated_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_users.id", ondelete="SET NULL")
    )

    # Workbook/source preservation fields
    source_workbook: Mapped[str | None] = mapped_column(String(255))
    source_worksheet: Mapped[str | None] = mapped_column(String(120))
    source_row_number: Mapped[int | None] = mapped_column(Integer)
    raw_source: Mapped[dict | None] = mapped_column(JSONB)
    client_name_raw: Mapped[str | None] = mapped_column(String(255))
    entity_raw: Mapped[str | None] = mapped_column(String(255))
    project_type_raw: Mapped[str | None] = mapped_column(Text)
    project_sub_type_raw: Mapped[str | None] = mapped_column(Text)
    asset_type_raw: Mapped[str | None] = mapped_column(Text)
    language_count_raw: Mapped[str | None] = mapped_column(String(80))
    inhouse_vendor_raw: Mapped[str | None] = mapped_column(Text)
    client_lead_raw: Mapped[str | None] = mapped_column(Text)
    hd_manager_raw: Mapped[str | None] = mapped_column(Text)
    project_current_stage_raw: Mapped[str | None] = mapped_column(Text)
    project_status_raw: Mapped[str | None] = mapped_column(Text)
    rag_raw: Mapped[str | None] = mapped_column(String(60))
    work_type_raw: Mapped[str | None] = mapped_column(Text)
    sla_raw: Mapped[str | None] = mapped_column(String(120))
    # Raw+typed date fields
    rfi_date_raw: Mapped[str | None] = mapped_column(String(120))
    rfi_date: Mapped[date | None] = mapped_column(Date)
    rfi_closure_date_raw: Mapped[str | None] = mapped_column(String(120))
    rfi_closure_date: Mapped[date | None] = mapped_column(Date)
    pilot_start_date_raw: Mapped[str | None] = mapped_column(String(120))
    pilot_start_date: Mapped[date | None] = mapped_column(Date)
    pilot_eta_date_raw: Mapped[str | None] = mapped_column(String(120))
    pilot_eta_date: Mapped[date | None] = mapped_column(Date)
    pilot_actual_closure_date_raw: Mapped[str | None] = mapped_column(String(120))
    pilot_actual_closure_date: Mapped[date | None] = mapped_column(Date)
    production_start_date_raw: Mapped[str | None] = mapped_column(String(120))
    production_start_date: Mapped[date | None] = mapped_column(Date)
    production_eta_date_raw: Mapped[str | None] = mapped_column(String(120))
    production_eta_date: Mapped[date | None] = mapped_column(Date)
    project_actual_closure_date_raw: Mapped[str | None] = mapped_column(String(120))
    project_actual_closure_date: Mapped[date | None] = mapped_column(Date)
    # Reported/source metrics (preserve as-is, not employee allocations)
    current_headcount_reported_raw: Mapped[str | None] = mapped_column(String(80))
    current_headcount_reported: Mapped[int | None] = mapped_column(Integer)
    total_project_volume_raw: Mapped[str | None] = mapped_column(String(80))
    closed_volume_raw: Mapped[str | None] = mapped_column(String(80))
    client_backlog_raw: Mapped[str | None] = mapped_column(String(80))
    planned_volume_raw: Mapped[str | None] = mapped_column(String(80))
    ingested_volume_raw: Mapped[str | None] = mapped_column(String(80))
    planned_volume_minutes_raw: Mapped[str | None] = mapped_column(String(80))
    ingested_volume_minutes_raw: Mapped[str | None] = mapped_column(String(80))
    headcount_required_raw: Mapped[str | None] = mapped_column(String(80))
    headcount_allocated_raw: Mapped[str | None] = mapped_column(String(80))
    average_aht_minutes_raw: Mapped[str | None] = mapped_column(String(80))
    rate_per_task_raw: Mapped[str | None] = mapped_column(String(80))
    billing_raw: Mapped[str | None] = mapped_column(String(120))
    pilot_duration_days_raw: Mapped[str | None] = mapped_column(String(80))
    project_duration_days_raw: Mapped[str | None] = mapped_column(String(80))
    project_comments_raw: Mapped[str | None] = mapped_column(Text)
    hd_poc_email_raw: Mapped[str | None] = mapped_column(Text)
    vendor_poc_email_raw: Mapped[str | None] = mapped_column(Text)
    client_poc_email_raw: Mapped[str | None] = mapped_column(Text)
    is_draft_pipeline: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=text("false"))
    lifecycle_classification_raw: Mapped[str | None] = mapped_column(Text)
    lifecycle_classification: Mapped[str | None] = mapped_column(String(40))  # rfi_rfp/feasibility/pilot/production/completed/deprioritized/not_feasible/other
    needs_review: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=text("false"))
    review_reason: Mapped[str | None] = mapped_column(Text)

    client: Mapped["Client"] = relationship("Client", lazy="joined")
    business_unit: Mapped["BusinessUnit"] = relationship("BusinessUnit", lazy="joined")
    manager: Mapped["Employee"] = relationship("Employee", foreign_keys=[manager_employee_id], lazy="joined")
    assistant_manager: Mapped["Employee"] = relationship(
        "Employee", foreign_keys=[assistant_manager_employee_id], lazy="joined"
    )
    operations_manager: Mapped["Employee"] = relationship(
        "Employee", foreign_keys=[operations_manager_employee_id], lazy="joined"
    )
    senior_manager: Mapped["Employee"] = relationship(
        "Employee", foreign_keys=[senior_manager_employee_id], lazy="joined"
    )
    phases: Mapped[list["ProjectPhase"]] = relationship(
        back_populates="project", cascade="all, delete-orphan", order_by="ProjectPhase.sequence"
    )
    milestones: Mapped[list["ProjectMilestone"]] = relationship(
        back_populates="project", cascade="all, delete-orphan", order_by="ProjectMilestone.sequence"
    )
    daily_metrics: Mapped[list["ProjectDailyMetric"]] = relationship(
        back_populates="project", cascade="all, delete-orphan"
    )
    register_values: Mapped[list["ProjectRegisterValue"]] = relationship(
        back_populates="project", cascade="all, delete-orphan", lazy="selectin"
    )


class ProjectPhase(Base, TimestampMixin):
    __tablename__ = "project_phases"
    __table_args__ = (
        UniqueConstraint("project_id", "phase_name", name="uq_project_phases_project_phase"),
        CheckConstraint("end_date >= start_date", name="ck_project_phases_dates"),
        Index("ix_project_phases_project_sequence", "project_id", "sequence"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    legacy_id: Mapped[str | None] = mapped_column(String(40), unique=True)
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    phase_name: Mapped[PhaseName] = mapped_column(pg_enum(PhaseName, "phase_name"), nullable=False)
    start_date: Mapped[date] = mapped_column(nullable=False)
    end_date: Mapped[date] = mapped_column(nullable=False)
    status: Mapped[MilestoneStatus] = mapped_column(
        pg_enum(MilestoneStatus, "milestone_status"), nullable=False
    )
    sequence: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column()

    project: Mapped["Project"] = relationship(back_populates="phases")


class ProjectMilestone(Base, TimestampMixin):
    __tablename__ = "project_milestones"
    __table_args__ = (
        CheckConstraint("progress >= 0 AND progress <= 1", name="ck_project_milestones_progress"),
        Index("ix_project_milestones_project_sequence", "project_id", "sequence"),
        Index("ix_project_milestones_status", "status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    legacy_id: Mapped[str | None] = mapped_column(String(40), unique=True)
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    due_date: Mapped[date] = mapped_column(nullable=False)
    status: Mapped[MilestoneStatus] = mapped_column(
        pg_enum(MilestoneStatus, "milestone_status"), nullable=False
    )
    progress: Mapped[Decimal] = mapped_column(Numeric(5, 4), nullable=False, default=Decimal("0"))
    sequence: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column()
    deleted_at: Mapped[datetime | None] = mapped_column()

    project: Mapped["Project"] = relationship(back_populates="milestones")


class ProjectDailyMetric(Base):
    __tablename__ = "project_daily_metrics"
    __table_args__ = (
        UniqueConstraint("project_id", "metric_date", name="uq_project_daily_metrics_project_date"),
        CheckConstraint("cumulative_production_units >= 0", name="ck_project_daily_metrics_units"),
        CheckConstraint("actual_aht_seconds >= 0", name="ck_project_daily_metrics_aht"),
        Index("ix_project_daily_metrics_project_date", "project_id", "metric_date"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    metric_date: Mapped[date] = mapped_column(nullable=False)
    cumulative_production_units: Mapped[int] = mapped_column(BigInteger, nullable=False)
    actual_aht_seconds: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    source: Mapped[str] = mapped_column(String(24), nullable=False, default="manual")
    reported_at: Mapped[datetime] = mapped_column(nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(nullable=False)

    project: Mapped["Project"] = relationship(back_populates="daily_metrics")
