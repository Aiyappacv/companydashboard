from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin
from app.models.auth import new_uuid


class PerformanceEvaluation(Base, TimestampMixin):
    __tablename__ = "performance_evaluations"
    __table_args__ = (
        UniqueConstraint("employee_id", "project_id", "manager_id", name="uq_perf_eval_employee_project_manager"),
        CheckConstraint("technical_skills BETWEEN 1 AND 5", name="ck_perf_eval_technical"),
        CheckConstraint("productivity BETWEEN 1 AND 5", name="ck_perf_eval_productivity"),
        CheckConstraint("quality_of_work BETWEEN 1 AND 5", name="ck_perf_eval_quality"),
        CheckConstraint("communication BETWEEN 1 AND 5", name="ck_perf_eval_communication"),
        CheckConstraint("teamwork BETWEEN 1 AND 5", name="ck_perf_eval_teamwork"),
        CheckConstraint("ownership BETWEEN 1 AND 5", name="ck_perf_eval_ownership"),
        CheckConstraint("problem_solving BETWEEN 1 AND 5", name="ck_perf_eval_problem_solving"),
        CheckConstraint("overall_grade >= 0 AND overall_grade <= 5", name="ck_perf_eval_overall"),
        Index("ix_perf_eval_employee_id", "employee_id"),
        Index("ix_perf_eval_project_id", "project_id"),
        Index("ix_perf_eval_manager_id", "manager_id"),
        Index("ix_perf_eval_status", "status"),
        Index("ix_perf_eval_submitted_at", "submitted_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    employee_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("employees.id", ondelete="RESTRICT"), nullable=False)
    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="RESTRICT"), nullable=False)
    manager_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("employees.id", ondelete="RESTRICT"), nullable=False)

    technical_skills: Mapped[int] = mapped_column(Integer, nullable=False)
    productivity: Mapped[int] = mapped_column(Integer, nullable=False)
    quality_of_work: Mapped[int] = mapped_column(Integer, nullable=False)
    communication: Mapped[int] = mapped_column(Integer, nullable=False)
    teamwork: Mapped[int] = mapped_column(Integer, nullable=False)
    ownership: Mapped[int] = mapped_column(Integer, nullable=False)
    problem_solving: Mapped[int] = mapped_column(Integer, nullable=False)
    overall_grade: Mapped[Decimal] = mapped_column(Numeric(4, 2), nullable=False)

    overall_feedback: Mapped[str | None] = mapped_column(Text)
    strengths: Mapped[str | None] = mapped_column(Text)
    improvement_areas: Mapped[str | None] = mapped_column(Text)
    recommendations: Mapped[str | None] = mapped_column(Text)
    category_comments: Mapped[dict | None] = mapped_column(JSONB)  # {technical_skills: "...", ...}

    status: Mapped[str] = mapped_column(String(32), nullable=False, default="SUBMITTED")  # SUBMITTED | SUPERUSER_EDITED
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    submitted_by_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("app_users.id", ondelete="SET NULL"))

    last_edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_edited_by_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("app_users.id", ondelete="SET NULL"))
    last_edit_reason: Mapped[str | None] = mapped_column(Text)

    employee = relationship("Employee", foreign_keys=[employee_id], lazy="joined")
    project = relationship("Project", lazy="joined")
    manager = relationship("Employee", foreign_keys=[manager_id], lazy="joined")
    submitted_by = relationship("AppUser", foreign_keys=[submitted_by_user_id])
    last_edited_by = relationship("AppUser", foreign_keys=[last_edited_by_user_id])
    audits = relationship("PerformanceEvaluationAudit", back_populates="evaluation", cascade="all, delete-orphan", order_by="PerformanceEvaluationAudit.created_at.desc()")


class PerformanceEvaluationAudit(Base):
    __tablename__ = "performance_evaluation_audits"
    __table_args__ = (
        Index("ix_perf_eval_audits_eval_id", "evaluation_id"),
        Index("ix_perf_eval_audits_created_at", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    evaluation_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("performance_evaluations.id", ondelete="CASCADE"), nullable=False)
    employee_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("employees.id", ondelete="RESTRICT"), nullable=False)
    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="RESTRICT"), nullable=False)
    manager_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("employees.id", ondelete="RESTRICT"), nullable=False)

    action: Mapped[str] = mapped_column(String(32), nullable=False)  # SUBMITTED | SUPERUSER_EDIT
    previous_values: Mapped[dict | None] = mapped_column(JSONB)
    new_values: Mapped[dict | None] = mapped_column(JSONB)
    reason: Mapped[str | None] = mapped_column(Text)

    edited_by_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("app_users.id", ondelete="SET NULL"))
    edited_by_email: Mapped[str | None] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    evaluation = relationship("PerformanceEvaluation", back_populates="audits")
