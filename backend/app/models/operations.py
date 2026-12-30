from __future__ import annotations

import uuid
from datetime import datetime, time
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    ForeignKey,
    Index,
    Numeric,
    SmallInteger,
    String,
    Text,
    Time,
)
from sqlalchemy.dialects.postgresql import ARRAY, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin
from app.models.enums import (
    AlertCategory,
    AlertSeverity,
    AlertStatus,
    NotificationFrequency,
    pg_enum,
)
from app.models.auth import new_uuid


class Alert(Base, TimestampMixin):
    __tablename__ = "alerts"
    __table_args__ = (
        Index("ix_alerts_status_severity_detected", "status", "severity", "detected_at"),
        Index("ix_alerts_project_status", "project_id", "status"),
        Index("ix_alerts_owner", "owner_employee_id"),
        Index("ix_alerts_category", "category"),
        Index("ix_alerts_deleted_at", "deleted_at"),
        Index("ix_alerts_audience", "audience"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    legacy_id: Mapped[str | None] = mapped_column(String(80), unique=True)
    alert_code: Mapped[str] = mapped_column(String(160), unique=True, nullable=False)
    # Null audience = legacy alerts visible to all roles; "SUPERUSER" scopes an
    # alert (e.g. the Workforce Dump stale warning) to Superusers only.
    audience: Mapped[str | None] = mapped_column(String(32), nullable=True)
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="RESTRICT"), nullable=True
    )
    severity: Mapped[AlertSeverity] = mapped_column(
        pg_enum(AlertSeverity, "alert_severity"), nullable=False
    )
    category: Mapped[AlertCategory] = mapped_column(
        pg_enum(AlertCategory, "alert_category"), nullable=False
    )
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    detected_at: Mapped[datetime] = mapped_column(nullable=False)
    owner_employee_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="SET NULL"), nullable=True
    )
    metric_text: Mapped[str] = mapped_column(String(160), nullable=False)
    threshold_text: Mapped[str] = mapped_column(String(160), nullable=False)
    recommended_action: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[AlertStatus] = mapped_column(
        pg_enum(AlertStatus, "alert_status"), nullable=False, default=AlertStatus.OPEN
    )
    source: Mapped[str] = mapped_column(String(40), nullable=False, default="signal_engine")
    first_seen_at: Mapped[datetime] = mapped_column(nullable=False)
    last_seen_at: Mapped[datetime] = mapped_column(nullable=False)
    resolved_at: Mapped[datetime | None] = mapped_column()
    resolved_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_users.id", ondelete="SET NULL"), nullable=True
    )
    deleted_at: Mapped[datetime | None] = mapped_column()

    history: Mapped[list["AlertEvent"]] = relationship(
        back_populates="alert", cascade="all, delete-orphan", order_by="AlertEvent.occurred_at"
    )


class AlertEvent(Base):
    __tablename__ = "alert_events"
    __table_args__ = (Index("ix_alert_events_alert_occurred", "alert_id", "occurred_at"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    legacy_id: Mapped[str | None] = mapped_column(String(80))
    alert_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("alerts.id", ondelete="CASCADE"), nullable=False
    )
    occurred_at: Mapped[datetime] = mapped_column(nullable=False)
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    actor_label: Mapped[str] = mapped_column(String(120), nullable=False)
    action: Mapped[str] = mapped_column(String(80), nullable=False)
    note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(nullable=False)

    alert: Mapped["Alert"] = relationship(back_populates="history")


class NotificationSetting(Base, TimestampMixin):
    __tablename__ = "notification_settings"
    __table_args__ = (
        CheckConstraint("id = 1", name="ck_notification_settings_singleton"),
        CheckConstraint("escalation_after_minutes >= 0 AND escalation_after_minutes <= 1440", name="ck_notification_settings_escalation"),
    )

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, default=1)
    company_email: Mapped[str] = mapped_column(String(255), nullable=False)
    minimum_severity: Mapped[AlertSeverity] = mapped_column(
        pg_enum(AlertSeverity, "alert_severity"), nullable=False, default=AlertSeverity.HIGH
    )
    frequency: Mapped[NotificationFrequency] = mapped_column(
        pg_enum(NotificationFrequency, "notification_frequency"),
        nullable=False,
        default=NotificationFrequency.IMMEDIATE,
    )
    escalation_after_minutes: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=30)
    escalation_recipients: Mapped[list[str]] = mapped_column(
        ARRAY(Text), nullable=False, default=list
    )
    include_project_details: Mapped[bool] = mapped_column(nullable=False, default=True)
    send_critical_immediately: Mapped[bool] = mapped_column(nullable=False, default=True)
    quiet_hours_enabled: Mapped[bool] = mapped_column(nullable=False, default=True)
    quiet_hours_start: Mapped[time] = mapped_column(Time, nullable=False, default=time(22, 0))
    quiet_hours_end: Mapped[time] = mapped_column(Time, nullable=False, default=time(7, 0))
    updated_by_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)

    categories: Mapped[list["NotificationSettingCategory"]] = relationship(
        cascade="all, delete-orphan"
    )


class NotificationSettingCategory(Base):
    __tablename__ = "notification_setting_categories"

    setting_id: Mapped[int] = mapped_column(
        SmallInteger, ForeignKey("notification_settings.id", ondelete="CASCADE"), primary_key=True, default=1
    )
    category: Mapped[AlertCategory] = mapped_column(
        pg_enum(AlertCategory, "alert_category"), primary_key=True
    )


class CapacityAssumption(Base, TimestampMixin):
    __tablename__ = "capacity_assumptions"
    __table_args__ = (
        CheckConstraint("id = 1", name="ck_capacity_assumptions_singleton"),
        CheckConstraint("hours_per_day >= 0 AND hours_per_day <= 24", name="ck_capacity_assumptions_hours"),
        CheckConstraint("target_utilization >= 0 AND target_utilization <= 1", name="ck_capacity_assumptions_target"),
        CheckConstraint("contract_fte_factor >= 0 AND contract_fte_factor <= 1", name="ck_capacity_assumptions_contract"),
        CheckConstraint("add_threshold >= 0", name="ck_capacity_assumptions_add"),
        CheckConstraint("reduce_threshold >= 0", name="ck_capacity_assumptions_reduce"),
        CheckConstraint("aht_tolerance >= 0 AND aht_tolerance <= 1", name="ck_capacity_assumptions_aht"),
    )

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, default=1)
    hours_per_day: Mapped[Decimal] = mapped_column(Numeric(4, 2), nullable=False, default=Decimal("8"))
    target_utilization: Mapped[Decimal] = mapped_column(Numeric(5, 4), nullable=False, default=Decimal("0.85"))
    contract_fte_factor: Mapped[Decimal] = mapped_column(Numeric(5, 4), nullable=False, default=Decimal("0.85"))
    add_threshold: Mapped[Decimal] = mapped_column(Numeric(4, 2), nullable=False, default=Decimal("1.2"))
    reduce_threshold: Mapped[Decimal] = mapped_column(Numeric(4, 2), nullable=False, default=Decimal("1.2"))
    aht_tolerance: Mapped[Decimal] = mapped_column(Numeric(5, 4), nullable=False, default=Decimal("0.08"))
    updated_by_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
