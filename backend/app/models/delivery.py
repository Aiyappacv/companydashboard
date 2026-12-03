from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    ForeignKey,
    Index,
    Numeric,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID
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
        CheckConstraint("end_date >= start_date", name="ck_projects_dates"),
        CheckConstraint("project_aht_seconds > 0", name="ck_projects_project_aht"),
        CheckConstraint("actual_aht_seconds >= 0", name="ck_projects_actual_aht"),
        CheckConstraint("planned_production_units >= 0", name="ck_projects_planned_units"),
        CheckConstraint("actual_production_units >= 0", name="ck_projects_actual_units"),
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
    client_id: Mapped[int] = mapped_column(
        SmallInteger, ForeignKey("clients.id", ondelete="RESTRICT"), nullable=False
    )
    business_unit_id: Mapped[int] = mapped_column(
        SmallInteger, ForeignKey("business_units.id", ondelete="RESTRICT"), nullable=False
    )
    work_type: Mapped[WorkType] = mapped_column(pg_enum(WorkType, "work_type"), nullable=False)
    priority: Mapped[Priority] = mapped_column(
        pg_enum(Priority, "priority"), nullable=False, default=Priority.MEDIUM
    )
    lifecycle_status: Mapped[ProjectLifecycle] = mapped_column(
        pg_enum(ProjectLifecycle, "project_lifecycle"),
        nullable=False,
        default=ProjectLifecycle.ACTIVE,
    )
    manager_employee_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="RESTRICT"), nullable=False
    )
    assistant_manager_employee_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="RESTRICT"), nullable=False
    )
    operations_manager_employee_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="RESTRICT"), nullable=False
    )
    senior_manager_employee_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="RESTRICT"), nullable=False
    )
    start_date: Mapped[date] = mapped_column(nullable=False)
    end_date: Mapped[date] = mapped_column(nullable=False)
    eta_date: Mapped[date] = mapped_column(nullable=False)
    project_aht_seconds: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    actual_aht_seconds: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    planned_production_units: Mapped[int] = mapped_column(BigInteger, nullable=False)
    actual_production_units: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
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
