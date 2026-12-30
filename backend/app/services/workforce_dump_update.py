from __future__ import annotations

import logging
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.time import app_timezone, utcnow
from app.models import (
    Alert,
    AlertCategory,
    AlertEvent,
    AlertSeverity,
    AlertStatus,
    AppUser,
    ImportBatch,
    WorkforceDumpUpdateState,
)
from app.models.enums import ImportEntityType, ImportStatus
from app.services.sync import touch_sync_state

log = logging.getLogger(__name__)

STALE_AFTER = timedelta(hours=72)
STALE_THRESHOLD_HOURS = 72
STALE_ALERT_CODE = "workforce-dump-stale"
STALE_ALERT_AUDIENCE = "SUPERUSER"
STALE_ALERT_TITLE = "Workforce Dump update overdue"
STALE_ALERT_MESSAGE = (
    "Workforce Dump has not been updated in the last 3 days. "
    "Please upload the latest Workforce Dump to keep workforce records accurate."
)
STALE_ALERT_RECOMMENDED_ACTION = (
    "Upload the latest Workforce Dump to keep workforce records accurate."
)


def _as_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _display_timestamp(value: datetime | None) -> str:
    if value is None:
        return "No successful import recorded"
    tz = app_timezone()
    local = value.astimezone(tz)
    zone = local.strftime("%Z") or str(tz)
    return f"{local.strftime('%d %b %Y, %H:%M:%S')} {zone}"


def get_workforce_dump_update(db: Session) -> dict:
    """Return authoritative last-successful-update info (UTC), never fabricating dates."""
    row = db.get(WorkforceDumpUpdateState, 1)
    last_updated_at: datetime | None = None
    actor_user_id: uuid.UUID | None = None
    actor_label: str | None = None
    source: str | None = None

    if row is not None:
        last_updated_at = _as_utc(row.last_updated_at)
        actor_user_id = row.updated_by_user_id
        actor_label = row.updated_by_label
        source = row.update_source
    else:
        # One-time read fallback for databases created before the backfill migration.
        # Only committed employee imports count as successful updates.
        batch = db.execute(
            select(ImportBatch)
            .where(
                ImportBatch.entity_type == ImportEntityType.EMPLOYEES,
                ImportBatch.status == ImportStatus.COMMITTED,
                ImportBatch.committed_at.is_not(None),
            )
            .order_by(ImportBatch.committed_at.desc(), ImportBatch.created_at.desc())
            .limit(1)
        ).scalar_one_or_none()
        if batch is not None:
            last_updated_at = _as_utc(batch.committed_at)
            actor_user_id = batch.uploaded_by_user_id
            source = "import"

    if actor_user_id is not None:
        user = db.get(AppUser, actor_user_id)
        if user is not None:
            actor_label = (user.full_name or "").strip() or actor_label or user.email

    now = utcnow()
    elapsed_seconds = (
        max(0, int((now - last_updated_at).total_seconds()))
        if last_updated_at is not None
        else None
    )
    is_stale = last_updated_at is None or (now - last_updated_at) > STALE_AFTER
    display = _display_timestamp(last_updated_at)

    return {
        "lastUpdatedAt": last_updated_at.isoformat() if last_updated_at else None,
        "updatedBy": actor_label or None,
        "elapsedSeconds": elapsed_seconds,
        "isStale": is_stale,
        "staleThresholdHours": STALE_THRESHOLD_HOURS,
        "source": source,
        "displayTimestamp": display,
    }


def record_workforce_dump_update(
    db: Session,
    *,
    actor_user_id: uuid.UUID | None,
    actor_label: str | None,
    source: str,
) -> None:
    """Record a successful update inside the caller's transaction (before commit).

    Never commits itself: failed or rolled-back mutations leave no update record.
    Auto-resolves any open/acknowledged Superuser stale alert in the same commit.
    """
    now = utcnow()
    label = (actor_label or "").strip()[:255] or None
    row = db.get(WorkforceDumpUpdateState, 1)
    if row is None:
        db.add(
            WorkforceDumpUpdateState(
                id=1,
                last_updated_at=now,
                updated_by_user_id=actor_user_id,
                updated_by_label=label,
                update_source=source,
                created_at=now,
                updated_at=now,
            )
        )
    else:
        row.last_updated_at = now
        row.updated_by_user_id = actor_user_id
        row.updated_by_label = label
        row.update_source = source
        row.updated_at = now

    stale = db.execute(
        select(Alert).where(
            Alert.alert_code == STALE_ALERT_CODE,
            Alert.status != AlertStatus.RESOLVED,
        )
    ).scalar_one_or_none()
    if stale is not None:
        stale.status = AlertStatus.RESOLVED
        stale.resolved_at = now
        stale.resolved_by_user_id = actor_user_id
        stale.last_seen_at = now
        db.add(
            AlertEvent(
                alert_id=stale.id,
                occurred_at=now,
                actor_user_id=actor_user_id,
                actor_label=(label or "System")[:120],
                action="Resolved",
                note="Workforce Dump updated successfully",
                created_at=now,
            )
        )


def _alert_text(info: dict) -> tuple[str, str]:
    metric = f"Last successful update: {info['displayTimestamp']}"
    description = f"{STALE_ALERT_MESSAGE}\n\n{metric}"
    return metric, description


def ensure_workforce_dump_stale_alert(db: Session, role: str | None) -> Alert | None:
    """Maintain the single Superuser-only stale alert; return it for serialization.

    Creation/reopening is idempotent via the unique alert_code. Acknowledged
    alerts stay dismissed until a successful update (which auto-resolves them).
    """
    if (role or "").upper() != STALE_ALERT_AUDIENCE:
        return None

    info = get_workforce_dump_update(db)
    now = utcnow()
    metric, description = _alert_text(info)
    existing = db.execute(
        select(Alert)
        .options(joinedload(Alert.history))
        .where(Alert.alert_code == STALE_ALERT_CODE)
    ).unique().scalar_one_or_none()

    if not info["isStale"]:
        if existing is not None and existing.status != AlertStatus.RESOLVED:
            existing.status = AlertStatus.RESOLVED
            existing.resolved_at = now
            existing.last_seen_at = now
            db.add(
                AlertEvent(
                    alert_id=existing.id,
                    occurred_at=now,
                    actor_label="System",
                    action="Resolved",
                    note="Workforce Dump is up to date",
                    created_at=now,
                )
            )
            touch_sync_state(db)
            db.commit()
        return None

    if existing is None:
        alert = Alert(
            alert_code=STALE_ALERT_CODE,
            audience=STALE_ALERT_AUDIENCE,
            project_id=None,
            severity=AlertSeverity.CRITICAL,
            category=AlertCategory.MISSING_UPDATE,
            title=STALE_ALERT_TITLE,
            description=description,
            detected_at=now,
            first_seen_at=now,
            last_seen_at=now,
            metric_text=metric,
            threshold_text="72 hours",
            recommended_action=STALE_ALERT_RECOMMENDED_ACTION,
            status=AlertStatus.OPEN,
            source="workforce_dump_stale",
        )
        db.add(alert)
        db.flush()
        db.add(
            AlertEvent(
                alert_id=alert.id,
                occurred_at=now,
                actor_label="System",
                action="Detected",
                note=description,
                created_at=now,
            )
        )
        touch_sync_state(db)
        db.commit()
        return alert

    if existing.status == AlertStatus.RESOLVED:
        # A previously resolved stale alert became stale again; reopen in place.
        existing.status = AlertStatus.OPEN
        existing.resolved_at = None
        existing.resolved_by_user_id = None
        existing.detected_at = now
        existing.first_seen_at = now
        existing.last_seen_at = now
        existing.description = description
        existing.metric_text = metric
        db.add(
            AlertEvent(
                alert_id=existing.id,
                occurred_at=now,
                actor_label="System",
                action="Reopened",
                note=description,
                created_at=now,
            )
        )
        touch_sync_state(db)
        db.commit()
        return existing

    # Open or acknowledged: keep status unchanged, refresh last-update text if needed.
    changed = False
    if existing.metric_text != metric:
        existing.metric_text = metric
        changed = True
    if existing.description != description:
        existing.description = description
        changed = True
    if changed or existing.last_seen_at is None:
        existing.last_seen_at = now
        touch_sync_state(db)
        db.commit()
    return existing
