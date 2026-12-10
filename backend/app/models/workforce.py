from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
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
    EmployeeLifecycle,
    EmploymentType,
    ManagerRole,
    MovementType,
    pg_enum,
)
from app.models.auth import new_uuid


class Employee(Base, TimestampMixin):
    __tablename__ = "employees"
    __table_args__ = (
        CheckConstraint("manager_id IS DISTINCT FROM id", name="ck_employees_manager_not_self"),
        CheckConstraint("weekly_capacity_hours >= 0 AND weekly_capacity_hours <= 168", name="ck_employees_weekly_capacity"),
        CheckConstraint("expected_aht_seconds >= 0", name="ck_employees_expected_aht"),
        CheckConstraint("actual_aht_seconds >= 0", name="ck_employees_actual_aht"),
        CheckConstraint("production_progress >= 0 AND production_progress <= 1.2", name="ck_employees_progress"),
        Index("ix_employees_manager_id", "manager_id"),
        Index("ix_employees_designation_id", "designation_id"),
        Index("ix_employees_manager_role", "manager_role"),
        Index("ix_employees_employment_status", "employment_status"),
        Index("ix_employees_deleted_at", "deleted_at"),
        Index("ix_employees_official_email", "official_email"),
        Index("ix_employees_source_employee_id", "source_employee_id"),
        Index("ix_employees_employment_category", "employment_category"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    employee_code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    designation_id: Mapped[int | None] = mapped_column(
        SmallInteger, ForeignKey("designations.id", ondelete="RESTRICT"), nullable=True
    )
    employment_type: Mapped[EmploymentType | None] = mapped_column(
        pg_enum(EmploymentType, "employment_type"), nullable=True
    )
    manager_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="SET NULL")
    )
    manager_role: Mapped[ManagerRole | None] = mapped_column(
        pg_enum(ManagerRole, "manager_role")
    )
    location_id: Mapped[int | None] = mapped_column(
        SmallInteger, ForeignKey("locations.id", ondelete="RESTRICT"), nullable=True
    )
    joined_on: Mapped[date | None] = mapped_column(nullable=True)
    weekly_capacity_hours: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("40")
    )
    expected_aht_seconds: Mapped[Decimal] = mapped_column(
        Numeric(8, 2), nullable=False, default=Decimal("0")
    )
    actual_aht_seconds: Mapped[Decimal] = mapped_column(
        Numeric(8, 2), nullable=False, default=Decimal("0")
    )
    production_progress: Mapped[Decimal] = mapped_column(
        Numeric(6, 4), nullable=False, default=Decimal("0")
    )
    employment_status: Mapped[EmployeeLifecycle] = mapped_column(
        pg_enum(EmployeeLifecycle, "employee_lifecycle"),
        nullable=False,
        default=EmployeeLifecycle.ACTIVE,
    )
    avatar_tint: Mapped[str | None] = mapped_column(String(7))
    notes: Mapped[str | None] = mapped_column(Text)
    deleted_at: Mapped[datetime | None] = mapped_column()
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_users.id", ondelete="SET NULL")
    )
    updated_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_users.id", ondelete="SET NULL")
    )

    # Source/headcount fields (from Excel Raw_data_HC)
    source_sno: Mapped[int | None] = mapped_column()
    source_employee_id: Mapped[str | None] = mapped_column(String(64), index=False)
    manager_name: Mapped[str | None] = mapped_column(String(255))
    lob: Mapped[str | None] = mapped_column(String(120))
    employment_category: Mapped[str | None] = mapped_column(String(64))  # Role: Permanent/Freelancer/Ongoing/Internship
    official_email: Mapped[str | None] = mapped_column(String(255))
    location_name: Mapped[str | None] = mapped_column(String(120))
    normalized_location: Mapped[str | None] = mapped_column(String(120))
    source_status: Mapped[str | None] = mapped_column(String(120))  # raw Status
    notice_status: Mapped[str | None] = mapped_column(String(64))  # Notice/Not in Notice
    first_lwd: Mapped[date | None] = mapped_column()
    second_lwd: Mapped[date | None] = mapped_column()
    third_lwd: Mapped[date | None] = mapped_column()
    first_lwd_raw: Mapped[str | None] = mapped_column(String(120))
    second_lwd_raw: Mapped[str | None] = mapped_column(String(120))
    third_lwd_raw: Mapped[str | None] = mapped_column(String(120))
    ops_sheet_status: Mapped[str | None] = mapped_column(String(64))
    comments: Mapped[str | None] = mapped_column(Text)
    ops_comments: Mapped[str | None] = mapped_column(Text)
    # December 2026 employee directory fields (Dashboard_Template)
    work_mode: Mapped[str | None] = mapped_column(String(40))
    employment_end_date: Mapped[date | None] = mapped_column()
    sap_status: Mapped[str | None] = mapped_column(String(120))
    language: Mapped[str | None] = mapped_column(String(120))
    tech_language: Mapped[str | None] = mapped_column(String(120))
    source_row_number: Mapped[int | None] = mapped_column()
    import_batch_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    needs_review: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=text("false"))
    review_reason: Mapped[str | None] = mapped_column(Text)

    designation: Mapped["Designation"] = relationship("Designation", lazy="joined")
    location: Mapped["Location"] = relationship("Location", lazy="joined")
    manager: Mapped["Employee | None"] = relationship("Employee", remote_side=[id], foreign_keys=[manager_id])
    skills: Mapped[list["EmployeeSkill"]] = relationship(
        back_populates="employee", cascade="all, delete-orphan"
    )
    assignments: Mapped[list["ProjectAssignment"]] = relationship(back_populates="employee")
    project_history: Mapped[list["EmployeeProjectHistory"]] = relationship(
        back_populates="employee", cascade="all, delete-orphan", order_by="EmployeeProjectHistory.slot"
    )
    contractor_profile: Mapped["ContractorProfile | None"] = relationship(
        "ContractorProfile", back_populates="employee", uselist=False, cascade="all, delete-orphan"
    )
    custom_field_values: Mapped[list["EmployeeCustomFieldValue"]] = relationship(
        back_populates="employee", cascade="all, delete-orphan"
    )


class EmployeeSkill(Base):
    __tablename__ = "employee_skills"

    employee_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="CASCADE"), primary_key=True
    )
    skill_id: Mapped[int] = mapped_column(
        ForeignKey("skills.id", ondelete="CASCADE"), primary_key=True
    )
    proficiency: Mapped[int | None] = mapped_column(
        SmallInteger, CheckConstraint("proficiency BETWEEN 1 AND 5", name="ck_employee_skills_proficiency")
    )

    employee: Mapped["Employee"] = relationship(back_populates="skills")
    skill: Mapped["Skill"] = relationship("Skill", lazy="joined")


class EmployeeProjectHistory(Base, TimestampMixin):
    """Structured Project 1-5 history captured from the employee directory workbook.

    Each slot is unique per employee. ``project_id`` is resolved against the
    projects register when a confident match exists; ``project_name_snapshot``
    always preserves the workbook value so no source data is lost.
    """

    __tablename__ = "employee_project_history"
    __table_args__ = (
        UniqueConstraint("employee_id", "slot", name="uq_employee_project_history_slot"),
        Index("ix_employee_project_history_employee", "employee_id"),
        Index("ix_employee_project_history_project", "project_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    employee_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="CASCADE"), nullable=False
    )
    slot: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True
    )
    project_name_snapshot: Mapped[str] = mapped_column(String(255), nullable=False)
    source_name_raw: Mapped[str | None] = mapped_column(String(255))

    employee: Mapped["Employee"] = relationship("Employee", back_populates="project_history")
    project: Mapped["Project | None"] = relationship("Project", lazy="joined")


class ProjectAssignment(Base, TimestampMixin):
    __tablename__ = "project_assignments"
    __table_args__ = (
        CheckConstraint("allocation_percent >= 0 AND allocation_percent <= 100", name="ck_assignments_allocation"),
        CheckConstraint("end_date IS NULL OR end_date >= start_date", name="ck_assignments_dates"),
        Index("ix_assignments_project_end", "project_id", "end_date"),
        Index("ix_assignments_employee_start", "employee_id", "start_date"),
        Index("ix_assignments_deleted_at", "deleted_at"),
        Index(
            "uq_employee_active_primary_assignment",
            "employee_id",
            unique=True,
            postgresql_where=text("is_primary AND end_date IS NULL AND deleted_at IS NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    legacy_id: Mapped[str | None] = mapped_column(String(40), unique=True)
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="RESTRICT"), nullable=False
    )
    employee_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="RESTRICT"), nullable=False
    )
    role_designation_id: Mapped[int] = mapped_column(
        SmallInteger, ForeignKey("designations.id", ondelete="RESTRICT"), nullable=False
    )
    allocation_percent: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False)
    start_date: Mapped[date] = mapped_column(nullable=False)
    end_date: Mapped[date | None] = mapped_column()
    employment_type: Mapped[EmploymentType] = mapped_column(
        pg_enum(EmploymentType, "employment_type"), nullable=False
    )
    allocation_status: Mapped[str] = mapped_column(String(30), nullable=False, default="active")
    source: Mapped[str] = mapped_column(String(30), nullable=False, default="manual")
    manager_name_raw: Mapped[str | None] = mapped_column(String(255))
    designation_raw: Mapped[str | None] = mapped_column(String(120))
    is_primary: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    notes: Mapped[str | None] = mapped_column(Text)
    deleted_at: Mapped[datetime | None] = mapped_column()
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_users.id", ondelete="SET NULL")
    )
    updated_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_users.id", ondelete="SET NULL")
    )

    employee: Mapped["Employee"] = relationship(back_populates="assignments", lazy="joined")
    project: Mapped["Project"] = relationship("Project", lazy="joined")
    role_designation: Mapped["Designation"] = relationship("Designation", lazy="joined")


class EmployeeMovement(Base):
    __tablename__ = "employee_movements"
    __table_args__ = (
        CheckConstraint("allocation_before >= 0 AND allocation_before <= 100", name="ck_movements_alloc_before"),
        CheckConstraint("allocation_after >= 0 AND allocation_after <= 100", name="ck_movements_alloc_after"),
        Index("ix_movements_employee_effective", "employee_id", "effective_date"),
        Index("ix_movements_new_project_effective", "new_project_id", "effective_date"),
        Index("ix_movements_previous_project_effective", "previous_project_id", "effective_date"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    legacy_id: Mapped[str | None] = mapped_column(String(40), unique=True)
    employee_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="RESTRICT"), nullable=False
    )
    movement_type: Mapped[MovementType] = mapped_column(
        pg_enum(MovementType, "movement_type"), nullable=False
    )
    previous_project_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="RESTRICT")
    )
    new_project_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="RESTRICT")
    )
    previous_designation_id: Mapped[int] = mapped_column(
        SmallInteger, ForeignKey("designations.id", ondelete="RESTRICT"), nullable=False
    )
    new_designation_id: Mapped[int] = mapped_column(
        SmallInteger, ForeignKey("designations.id", ondelete="RESTRICT"), nullable=False
    )
    effective_date: Mapped[date] = mapped_column(nullable=False)
    allocation_before: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False)
    allocation_after: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    approved_by_employee_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="SET NULL")
    )
    approved_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_users.id", ondelete="SET NULL")
    )
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(nullable=False)

    employee: Mapped["Employee"] = relationship("Employee", foreign_keys=[employee_id], lazy="joined")
    previous_project: Mapped["Project | None"] = relationship("Project", foreign_keys=[previous_project_id], lazy="joined")
    new_project: Mapped["Project | None"] = relationship("Project", foreign_keys=[new_project_id], lazy="joined")
    previous_designation: Mapped["Designation"] = relationship("Designation", foreign_keys=[previous_designation_id], lazy="joined")
    new_designation: Mapped["Designation"] = relationship("Designation", foreign_keys=[new_designation_id], lazy="joined")
    approver: Mapped["Employee | None"] = relationship("Employee", foreign_keys=[approved_by_employee_id], lazy="joined")


class EmployeeProductivitySnapshot(Base):
    __tablename__ = "employee_productivity_snapshots"
    __table_args__ = (
        CheckConstraint("week_end_date >= week_start_date", name="ck_snapshots_week_dates"),
        CheckConstraint("expected_aht_seconds >= 0", name="ck_snapshots_expected_aht"),
        CheckConstraint("actual_aht_seconds >= 0", name="ck_snapshots_actual_aht"),
        CheckConstraint("units_processed >= 0", name="ck_snapshots_units"),
        CheckConstraint("allocation_percent >= 0 AND allocation_percent <= 100", name="ck_snapshots_allocation"),
        Index("ix_snapshots_project_week", "project_id", "week_start_date"),
        Index("ix_snapshots_employee_week", "employee_id", "week_start_date"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    employee_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="RESTRICT"), nullable=False
    )
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="RESTRICT")
    )
    week_start_date: Mapped[date] = mapped_column(nullable=False)
    week_end_date: Mapped[date] = mapped_column(nullable=False)
    expected_aht_seconds: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    actual_aht_seconds: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    units_processed: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    allocation_percent: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False)
    source: Mapped[str] = mapped_column(String(24), nullable=False, default="system")
    created_at: Mapped[datetime] = mapped_column(nullable=False)


class ContractorProfile(Base, TimestampMixin):
    __tablename__ = "contractor_profiles"
    __table_args__ = (
        Index("ix_contractor_profiles_employee_id", "employee_id", unique=True),
        Index("ix_contractor_profiles_contract_end", "contract_end_date"),
        Index("ix_contractor_profiles_extension_status", "extension_status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    employee_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    contract_start_date: Mapped[date] = mapped_column(nullable=False)
    contract_end_date: Mapped[date] = mapped_column(nullable=False)
    initial_end_date: Mapped[date] = mapped_column(nullable=False)
    extension_status: Mapped[str] = mapped_column(String(40), nullable=False, default="NONE")
    extended_end_date: Mapped[date | None] = mapped_column()
    exceptional_extension_days: Mapped[int | None] = mapped_column()
    exceptional_extension_reason: Mapped[str | None] = mapped_column(Text)
    exceptional_extension_approved_by_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    first_reminder_sent_at: Mapped[datetime | None] = mapped_column()
    second_reminder_sent_at: Mapped[datetime | None] = mapped_column()
    rehire_eligible: Mapped[bool | None] = mapped_column()  # None = not evaluated
    rehire_reliable: Mapped[bool | None] = mapped_column()
    rehire_recommendation: Mapped[str | None] = mapped_column(Text)
    rehire_comments: Mapped[str | None] = mapped_column(Text)
    closed_at: Mapped[datetime | None] = mapped_column()
    closed_by_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))

    employee: Mapped["Employee"] = relationship("Employee", back_populates="contractor_profile")
    extensions: Mapped[list["ContractorExtensionEvent"]] = relationship(
        "ContractorExtensionEvent", back_populates="profile", cascade="all, delete-orphan", order_by="ContractorExtensionEvent.created_at"
    )
    closure: Mapped["ContractorClosure | None"] = relationship(
        "ContractorClosure", back_populates="profile", uselist=False, cascade="all, delete-orphan"
    )


class ContractorExtensionEvent(Base):
    __tablename__ = "contractor_extension_events"
    __table_args__ = (
        Index("ix_contractor_extension_events_profile_id", "profile_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    profile_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("contractor_profiles.id", ondelete="CASCADE"), nullable=False
    )
    action: Mapped[str] = mapped_column(String(40), nullable=False)  # extend_15, exceptional_extend, do_not_extend
    previous_end_date: Mapped[date] = mapped_column(nullable=False)
    new_end_date: Mapped[date] = mapped_column(nullable=False)
    days_added: Mapped[int] = mapped_column(nullable=False)
    reason: Mapped[str | None] = mapped_column(Text)
    acted_by_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    acted_by_email: Mapped[str | None] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(nullable=False)

    profile: Mapped["ContractorProfile"] = relationship("ContractorProfile", back_populates="extensions")


class ContractorClosure(Base):
    __tablename__ = "contractor_closures"
    __table_args__ = (
        Index("ix_contractor_closures_profile_id", "profile_id", unique=True),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    profile_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("contractor_profiles.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    last_working_date: Mapped[date] = mapped_column(nullable=False)
    contract_closure_date: Mapped[date] = mapped_column(nullable=False)
    reason_code: Mapped[str] = mapped_column(String(60), nullable=False)
    reason_other_comment: Mapped[str | None] = mapped_column(Text)
    reliable_resource: Mapped[bool] = mapped_column(nullable=False, default=False)
    rehire_eligible: Mapped[bool] = mapped_column(nullable=False, default=False)
    rehire_recommendation: Mapped[str | None] = mapped_column(Text)
    admin_comments: Mapped[str | None] = mapped_column(Text)
    closed_by_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    closed_by_email: Mapped[str | None] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(nullable=False)

    profile: Mapped["ContractorProfile"] = relationship("ContractorProfile", back_populates="closure")


class ContractorProjectHistory(Base, TimestampMixin):
    __tablename__ = "contractor_project_history"
    __table_args__ = (
        Index("ix_contractor_project_history_employee_id", "employee_id"),
        Index("ix_contractor_project_history_project_id", "project_id"),
        Index("ix_contractor_project_history_start", "start_date"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    employee_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="CASCADE"), nullable=False
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True
    )
    project_name_snapshot: Mapped[str] = mapped_column(String(255), nullable=False)
    client_snapshot: Mapped[str | None] = mapped_column(String(255))
    project_manager_snapshot: Mapped[str | None] = mapped_column(String(255))
    start_date: Mapped[date] = mapped_column(nullable=False)
    end_date: Mapped[date | None] = mapped_column()
    assignment_status: Mapped[str] = mapped_column(String(40), nullable=False, default="active")  # active/completed

    employee: Mapped["Employee"] = relationship("Employee")


class ContractorNotification(Base):
    __tablename__ = "contractor_notifications"
    __table_args__ = (
        Index("ix_contractor_notifications_employee_id", "employee_id"),
        Index("ix_contractor_notifications_stage", "stage"),
        Index("ix_contractor_notifications_read", "is_read"),
        Index("ix_contractor_notifications_created", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    employee_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="CASCADE"), nullable=False
    )
    stage: Mapped[str] = mapped_column(String(40), nullable=False)  # initial_15, extended_7, expired, awaiting_decision, duplicate
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    action_required: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    is_read: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    read_by_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    read_at: Mapped[datetime | None] = mapped_column()
    payload_json: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    created_at: Mapped[datetime] = mapped_column(nullable=False)

    employee: Mapped["Employee"] = relationship("Employee")


class ContractorDuplicateWarning(Base):
    __tablename__ = "contractor_duplicate_warnings"
    __table_args__ = (
        Index("ix_contractor_duplicate_warnings_employee_id", "employee_id"),
        Index("ix_contractor_duplicate_warnings_resolved", "resolved_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    employee_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="CASCADE"), nullable=False
    )
    project_ids: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    overlap_start: Mapped[date] = mapped_column(nullable=False)
    overlap_end: Mapped[date | None] = mapped_column()
    detected_at: Mapped[datetime] = mapped_column(nullable=False)
    resolved_at: Mapped[datetime | None] = mapped_column()
    resolved_by_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    resolution_note: Mapped[str | None] = mapped_column(Text)


class EmployeeCustomField(Base, TimestampMixin):
    """Administrator-defined custom column for the employee directory."""

    __tablename__ = "employee_custom_fields"
    __table_args__ = (
        UniqueConstraint("key", name="uq_employee_custom_fields_key"),
        Index("ix_employee_custom_fields_position", "position"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    key: Mapped[str] = mapped_column(String(80), nullable=False)
    label: Mapped[str] = mapped_column(String(120), nullable=False)
    data_type: Mapped[str] = mapped_column(String(20), nullable=False, default="text")
    options: Mapped[list | None] = mapped_column(JSONB, nullable=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    values: Mapped[list["EmployeeCustomFieldValue"]] = relationship(
        back_populates="field", cascade="all, delete-orphan"
    )


class EmployeeCustomFieldValue(Base, TimestampMixin):
    """One custom field value for one employee."""

    __tablename__ = "employee_custom_field_values"
    __table_args__ = (
        UniqueConstraint("employee_id", "field_id", name="uq_employee_custom_field_values_employee_field"),
        Index("ix_employee_custom_field_values_employee", "employee_id"),
        Index("ix_employee_custom_field_values_field", "field_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    employee_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="CASCADE"), nullable=False
    )
    field_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employee_custom_fields.id", ondelete="CASCADE"), nullable=False
    )
    value: Mapped[str | None] = mapped_column(Text)

    employee: Mapped["Employee"] = relationship("Employee", back_populates="custom_field_values")
    field: Mapped["EmployeeCustomField"] = relationship("EmployeeCustomField", back_populates="values", lazy="joined")
