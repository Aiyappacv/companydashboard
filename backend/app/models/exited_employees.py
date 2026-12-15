from __future__ import annotations

import uuid
from datetime import date

from sqlalchemy import Index, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin
from app.models.auth import new_uuid


class ExitedEmployee(Base, TimestampMixin):
    """An employee who has left the organisation.

    Kept completely separate from the active ``employees`` directory. The
    normalized ``emp_id`` is the unique identity; re-importing updates in place.
    """

    __tablename__ = "exited_employees"
    __table_args__ = (
        Index("ix_exited_employees_manager", "manager"),
        Index("ix_exited_employees_current_project", "current_project"),
        Index("ix_exited_employees_role", "role"),
        Index("ix_exited_employees_designation", "designation"),
        Index("ix_exited_employees_work_location", "work_location"),
        Index("ix_exited_employees_end_date", "end_date"),
        Index("ix_exited_employees_sap_status", "sap_status"),
        Index("ix_exited_employees_import_batch_id", "import_batch_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    emp_id: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    source_emp_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    source_sno: Mapped[str | None] = mapped_column(String(32), nullable=True)

    name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    manager: Mapped[str | None] = mapped_column(String(255), nullable=True)
    current_project: Mapped[str | None] = mapped_column(String(255), nullable=True)
    role: Mapped[str | None] = mapped_column(String(120), nullable=True)
    official_email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    designation: Mapped[str | None] = mapped_column(String(255), nullable=True)
    work_mode: Mapped[str | None] = mapped_column(String(120), nullable=True)
    work_location: Mapped[str | None] = mapped_column(String(255), nullable=True)

    start_date: Mapped[date | None] = mapped_column(nullable=True)
    end_date: Mapped[date | None] = mapped_column(nullable=True)
    notice_status: Mapped[str | None] = mapped_column(String(160), nullable=True)
    latest_lwd_1: Mapped[date | None] = mapped_column(nullable=True)
    latest_lwd_2: Mapped[date | None] = mapped_column(nullable=True)
    latest_lwd_3: Mapped[date | None] = mapped_column(nullable=True)
    sap_status: Mapped[str | None] = mapped_column(String(80), nullable=True)

    project_1: Mapped[str | None] = mapped_column(String(255), nullable=True)
    project_2: Mapped[str | None] = mapped_column(String(255), nullable=True)
    project_3: Mapped[str | None] = mapped_column(String(255), nullable=True)
    project_4: Mapped[str | None] = mapped_column(String(255), nullable=True)
    project_5: Mapped[str | None] = mapped_column(String(255), nullable=True)
    language: Mapped[str | None] = mapped_column(String(255), nullable=True)

    ops_sheet: Mapped[str | None] = mapped_column(String(120), nullable=True)
    comments: Mapped[str | None] = mapped_column(Text, nullable=True)
    ops_comments: Mapped[str | None] = mapped_column(Text, nullable=True)

    source_workbook: Mapped[str | None] = mapped_column(String(255), nullable=True)
    source_sheet: Mapped[str | None] = mapped_column(String(120), nullable=True)
    source_row_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    source_headers: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    import_batch_id: Mapped[str | None] = mapped_column(String(64), nullable=True)


class ExitedEmployeeImportBatch(Base, TimestampMixin):
    """Immutable audit record for one committed exited-employee import."""

    __tablename__ = "exited_employee_import_batches"
    __table_args__ = (
        Index("ix_exited_employee_import_batches_status", "status"),
        Index("ix_exited_employee_import_batches_created_at", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    batch_key: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    file_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    sheet_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="committed")

    total_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    valid_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    invalid_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    new_employees: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_employees: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    failed_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    imported_by: Mapped[str | None] = mapped_column(String(255), nullable=True)
    imported_by_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    details: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
