from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Index, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.auth import new_uuid


class EmploymentMovementEvent(Base):
    """Immutable history of manager/project assignment changes for an employee.

    This is separate from the legacy allocation/designation EmployeeMovement table.
    Records are append-only: never update/delete historical events on normal flows.
    """

    __tablename__ = "employment_movement_events"
    __table_args__ = (
        Index("ix_employment_movement_events_employee_effective", "employee_id", "effective_date"),
        Index("ix_employment_movement_events_prev_manager", "previous_manager_id"),
        Index("ix_employment_movement_events_new_manager", "new_manager_id"),
        Index("ix_employment_movement_events_prev_project", "previous_project_name"),
        Index("ix_employment_movement_events_new_project", "new_project_name"),
        Index("ix_employment_movement_events_type", "movement_type"),
        Index("ix_employment_movement_events_created_at", "created_at"),
        Index("ix_employment_movement_events_employee_created", "employee_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    employee_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="RESTRICT"), nullable=False
    )
    employee_code_snapshot: Mapped[str] = mapped_column(String(64), nullable=False)
    employee_name_snapshot: Mapped[str] = mapped_column(String(255), nullable=False)
    official_email_snapshot: Mapped[str | None] = mapped_column(String(255))

    previous_manager_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="SET NULL"), nullable=True
    )
    previous_manager_name: Mapped[str | None] = mapped_column(String(255))
    new_manager_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="SET NULL"), nullable=True
    )
    new_manager_name: Mapped[str | None] = mapped_column(String(255))

    previous_project_name: Mapped[str | None] = mapped_column(String(255))
    new_project_name: Mapped[str | None] = mapped_column(String(255))

    movement_type: Mapped[str] = mapped_column(String(40), nullable=False)  # Manager Change|Project Change|Manager & Project Change
    effective_date: Mapped[date] = mapped_column(Date, nullable=False)
    reason: Mapped[str | None] = mapped_column(Text)

    updated_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_users.id", ondelete="SET NULL"), nullable=True
    )
    updated_by_name_snapshot: Mapped[str | None] = mapped_column(String(255))
    updated_by_email_snapshot: Mapped[str | None] = mapped_column(String(255))
    source: Mapped[str] = mapped_column(String(40), nullable=False, default="manual")  # manual|employee_update|directory_import|workforce|system
    # Uniqueness is enforced by a partial unique index in migration 0019
    # (uq_employment_movement_events_dedupe_key WHERE dedupe_key IS NOT NULL).
    dedupe_key: Mapped[str | None] = mapped_column(String(255), nullable=True)
    # Superuser-only confirmation: has this movement been reflected in the original
    # Workforce Dump / Raw Sheet? NULL = pending, True = Yes, False = No.
    updated_to_raw_sheet: Mapped[bool | None] = mapped_column(nullable=True, default=None)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    employee = relationship("Employee", foreign_keys=[employee_id], lazy="joined")
    previous_manager = relationship("Employee", foreign_keys=[previous_manager_id], lazy="joined")
    new_manager = relationship("Employee", foreign_keys=[new_manager_id], lazy="joined")
    updated_by_user = relationship("AppUser", foreign_keys=[updated_by_user_id], lazy="joined")
