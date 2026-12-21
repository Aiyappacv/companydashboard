"""Enumerations shared by models and API schemas.

Values are stored in PostgreSQL native enum types. String values match the
TypeScript unions used by the frontend exactly (except FTE/CONTRACT casing for
the database, normalised at the API boundary).
"""

from __future__ import annotations

import enum

from sqlalchemy import Enum as SAEnum


def pg_enum(enum_cls: type[enum.Enum], name: str) -> SAEnum:
    """Store the enum *value* (lowercase domain string) in PostgreSQL."""
    return SAEnum(
        enum_cls,
        name=name,
        values_callable=lambda members: [member.value for member in members],
        validate_strings=True,
    )


class AppRole(str, enum.Enum):
    SUPERUSER = "SUPERUSER"
    ADMIN = "ADMIN"
    VIEWER = "VIEWER"


class PermissionEffect(str, enum.Enum):
    GRANT = "GRANT"
    DENY = "DENY"


class EmploymentType(str, enum.Enum):
    FTE = "FTE"
    CONTRACT = "CONTRACT"
    OTHER = "OTHER"


class EmployeeLifecycle(str, enum.Enum):
    ACTIVE = "ACTIVE"
    ON_LEAVE = "ON_LEAVE"
    EXITED = "EXITED"


class ManagerRole(str, enum.Enum):
    PM = "PM"
    AM = "AM"
    OM = "OM"
    SM = "SM"


class DeploymentStatus(str, enum.Enum):
    ALLOCATED = "ALLOCATED"
    PARTIALLY_ALLOCATED = "PARTIALLY_ALLOCATED"
    AVAILABLE = "AVAILABLE"
    ON_LEAVE = "ON_LEAVE"


class Priority(str, enum.Enum):
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"


class WorkType(str, enum.Enum):
    VOICE = "voice"
    NON_VOICE = "non_voice"
    BACK_OFFICE = "back_office"
    QUALITY = "quality"
    DATA = "data"
    BLENDED = "blended"


class ProjectLifecycle(str, enum.Enum):
    ACTIVE = "active"
    COMPLETED = "completed"
    ON_HOLD = "on_hold"
    CANCELLED = "cancelled"


class MilestoneStatus(str, enum.Enum):
    COMPLETE = "complete"
    IN_PROGRESS = "in_progress"
    PENDING = "pending"
    MISSED = "missed"


class PhaseName(str, enum.Enum):
    FEASIBILITY = "feasibility"
    PILOT = "pilot"
    PRODUCTION = "production"
    REWORK = "rework"


class MovementType(str, enum.Enum):
    TRANSFER = "transfer"
    PROMOTION = "promotion"
    ALLOCATION_CHANGE = "allocation_change"
    ONBOARDING = "onboarding"
    RELEASE = "release"


class RagStatus(str, enum.Enum):
    ON_TRACK = "on_track"
    AT_RISK = "at_risk"
    DELAYED = "delayed"


class RecommendationType(str, enum.Enum):
    ADD = "add"
    REDUCE = "reduce"
    MAINTAIN = "maintain"
    INVESTIGATE = "investigate"


class AlertSeverity(str, enum.Enum):
    CRITICAL = "critical"
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"


class AlertStatus(str, enum.Enum):
    OPEN = "open"
    ACKNOWLEDGED = "acknowledged"
    RESOLVED = "resolved"


class AlertCategory(str, enum.Enum):
    ETA_RISK = "eta_risk"
    HEADCOUNT_SHORTAGE = "headcount_shortage"
    EXCESS_CAPACITY = "excess_capacity"
    AHT_THRESHOLD = "aht_threshold"
    PROGRESS_BEHIND = "progress_behind"
    UTILIZATION = "utilization"
    MISSING_UPDATE = "missing_update"
    OPERATIONAL = "operational"


class NotificationFrequency(str, enum.Enum):
    IMMEDIATE = "immediate"
    HOURLY = "hourly"
    DAILY = "daily"
    WEEKLY = "weekly"


class ContractorExtensionStatus(str, enum.Enum):
    NONE = "NONE"
    AWAITING_FIRST_DECISION = "AWAITING_FIRST_DECISION"
    EXTENDED = "EXTENDED"
    AWAITING_SECOND_DECISION = "AWAITING_SECOND_DECISION"
    EXCEPTIONAL_EXTENDED = "EXCEPTIONAL_EXTENDED"
    CLOSED = "CLOSED"


class ContractorInactiveReason(str, enum.Enum):
    PROJECT_COMPLETION = "PROJECT_COMPLETION"
    CONTRACT_CLOSURE = "CONTRACT_CLOSURE"
    ABSCONDING = "ABSCONDED"
    PERSONAL_REASONS = "PERSONAL_REASONS"
    COMPENSATION = "COMPENSATION"
    HIGHER_EDUCATION = "HIGHER_EDUCATION"
    CAREER_GROWTH = "CAREER_GROWTH"
    PERFORMANCE_ISSUES = "PERFORMANCE_ISSUES"
    RESIGNED = "RESIGNED"
    OTHER = "OTHER"


class ReportCategory(str, enum.Enum):
    DELIVERY = "delivery"
    WORKFORCE = "workforce"
    CAPACITY = "capacity"
    PRODUCTIVITY = "productivity"
    GOVERNANCE = "governance"


class ReportFormat(str, enum.Enum):
    CSV = "CSV"
    XLSX = "XLSX"
    PDF = "PDF"


class ReportRunStatus(str, enum.Enum):
    QUEUED = "queued"
    GENERATED = "generated"
    FAILED = "failed"


class ImportEntityType(str, enum.Enum):
    EMPLOYEES = "employees"
    PROJECTS = "projects"
    ASSIGNMENTS = "assignments"
    MOVEMENTS = "movements"
    PRODUCTION_UPDATES = "production_updates"
    PROJECT_WORKBOOK = "project_workbook"


class ImportStatus(str, enum.Enum):
    UPLOADED = "uploaded"
    VALIDATED = "validated"
    COMMITTED = "committed"
    FAILED = "failed"
    CANCELLED = "cancelled"


class ImportRowStatus(str, enum.Enum):
    PENDING = "pending"
    VALID = "valid"
    ERROR = "error"
    DUPLICATE = "duplicate"
    COMMITTED = "committed"
    SKIPPED = "skipped"


class AuditAction(str, enum.Enum):
    CREATE = "CREATE"
    UPDATE = "UPDATE"
    DELETE = "DELETE"
    PERMANENT_DELETE = "PERMANENT_DELETE"
    IMPORT = "IMPORT"
    EXPORT = "EXPORT"
    LOGIN = "LOGIN"
    LOGOUT = "LOGOUT"


class ThemeChoice(str, enum.Enum):
    LIGHT = "light"
    DARK = "dark"
    SYSTEM = "system"
