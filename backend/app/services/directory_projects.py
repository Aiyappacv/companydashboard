"""Read-only resolution and explicit synchronization of directory (dir-*) projects.

GET endpoints must only call ``load_directory_project_index`` (one SELECT with
eager relationships suppressed). Creation of missing directory projects belongs
exclusively to ``sync_directory_projects``, an explicit operation that uses
PostgreSQL ``INSERT ... ON CONFLICT DO NOTHING`` so concurrent syncs can never
create duplicate rows or block read requests on ``uq_projects_legacy_id``.
"""

from __future__ import annotations

import logging
import re
import uuid
from dataclasses import dataclass, field
from datetime import date
from typing import Any, Iterable

from sqlalchemy import func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import OperationalError, SQLAlchemyError
from sqlalchemy.orm import Session, lazyload

from app.core.time import utcnow
from app.db.session import SessionLocal
from app.models import Project
from app.models.enums import ProjectLifecycle

log = logging.getLogger(__name__)

MAX_LEGACY_ID_LEN = 50
MAX_PROJECT_CODE_LEN = 24
MAX_CONFLICT_ATTEMPTS = 10


def normalize_directory_name(value: str | None) -> str:
    """Canonical key used consistently for names, legacy IDs, and lookups."""
    return " ".join((value or "").strip().lower().split())


def directory_legacy_id(raw_name: str) -> str:
    """Stable legacy ID for a workforce/directory project name."""
    norm = normalize_directory_name(raw_name)
    slug = re.sub(r"[^a-z0-9]+", "-", norm).strip("-")[:30] or "project"
    return f"dir-{slug}"[:MAX_LEGACY_ID_LEN]


def directory_project_code(raw_name: str) -> str:
    base = re.sub(r"[^A-Z0-9]+", "", (raw_name or "").upper())[:12] or "PRJ"
    return f"DIR-{base}"[:MAX_PROJECT_CODE_LEN]


def _suffixed(value: str, n: int, max_len: int) -> str:
    if n <= 1:
        return value[:max_len]
    suffix = f"-{n}"
    return f"{value[: max(1, max_len - len(suffix))]}{suffix}"


@dataclass
class DirectoryProjectIndex:
    """Per-request cache of active projects keyed by ID, name, legacy ID, and code."""

    by_id: dict[str, Project] = field(default_factory=dict)
    by_name: dict[str, Project] = field(default_factory=dict)
    by_legacy_id: dict[str, Project] = field(default_factory=dict)
    by_code: dict[str, Project] = field(default_factory=dict)

    def add(self, project: Project) -> None:
        self.by_id.setdefault(str(project.id), project)
        for key, target in (
            (normalize_directory_name(project.name), self.by_name),
            (normalize_directory_name(project.legacy_id), self.by_legacy_id),
            (normalize_directory_name(project.project_code), self.by_code),
        ):
            if key:
                target.setdefault(key, project)

    def get(self, raw_name: str | None) -> Project | None:
        norm = normalize_directory_name(raw_name)
        if not norm:
            return None
        return (
            self.by_name.get(norm)
            or self.by_legacy_id.get(norm)
            or self.by_legacy_id.get(directory_legacy_id(norm))
            or self.by_code.get(norm)
            or self.by_code.get(directory_project_code(norm))
        )


def load_directory_project_index(db: Session) -> DirectoryProjectIndex:
    """Load all active projects in ONE query, suppressing eager relationship loads.

    ``Project.register_values`` is ``lazy="selectin"`` and several relationships
    are ``lazy="joined"``; a plain ``select(Project)`` triggers one extra SELECT per
    query execution (an N+1 explosion inside employee loops).
    """
    idx = DirectoryProjectIndex()
    rows = db.execute(
        select(Project).where(Project.deleted_at.is_(None)).options(lazyload("*"))
    ).scalars().all()
    for project in rows:
        idx.add(project)
    return idx


def insert_directory_project_atomically(
    db: Session, display_name: str, *, index: DirectoryProjectIndex | None = None
) -> tuple[Project | None, bool]:
    """Insert one missing directory project using atomic ON CONFLICT handling.

    Does not call ``db.flush()`` or ``db.commit()``; caller owns the transaction
    so a batch sync commits once (or rolls back completely on failure).
    Returns ``(project, created)`` where ``created`` is True only when this call
    actually inserted the row; on conflict an existing row's UUID is reused.
    """
    norm = normalize_directory_name(display_name)
    if not norm:
        return None, False
    base_legacy = directory_legacy_id(norm)
    base_code = directory_project_code(norm)

    for attempt in range(1, MAX_CONFLICT_ATTEMPTS + 1):
        legacy = _suffixed(base_legacy, attempt, MAX_LEGACY_ID_LEN)
        code = _suffixed(base_code, attempt, MAX_PROJECT_CODE_LEN)
        now = utcnow()
        stmt = (
            pg_insert(Project)
            .values(
                id=uuid.uuid4(),
                legacy_id=legacy,
                project_code=code,
                name=display_name.strip(),
                lifecycle_status=ProjectLifecycle.ACTIVE,
                project_status_raw="Active (Workforce Dump)",
                lifecycle_classification="active",
                is_draft_pipeline=False,
                needs_review=False,
                last_updated_at=now,
                created_at=now,
                updated_at=now,
            )
            .on_conflict_do_nothing()
            .returning(Project.id)
        )
        inserted_id = db.execute(stmt).scalar_one_or_none()
        if inserted_id is not None:
            row = db.execute(
                select(Project)
                .where(Project.id == inserted_id)
                .options(lazyload("*"))
            ).scalar_one()
            if index is not None:
                index.add(row)
            return row, True

        # Conflict on uq_projects_legacy_id or uq_projects_project_code.
        # Reuse an existing row only when it is the SAME directory project
        # (same normalized name or legacy identity). A code collision with a
        # different project must not be merged; retry with a suffixed identifier.
        conflicts = db.execute(
            select(Project)
            .where(
                Project.deleted_at.is_(None),
                or_(
                    Project.legacy_id == legacy,
                    Project.project_code == code,
                    func.lower(func.trim(Project.name)) == norm,
                ),
            )
            .options(lazyload("*"))
            .limit(10)
        ).scalars().all()
        for row in conflicts:
            row_norm = normalize_directory_name(row.name)
            row_legacy = normalize_directory_name(row.legacy_id)
            if row_norm == norm or row_legacy in {normalize_directory_name(legacy), normalize_directory_name(base_legacy)}:
                if index is not None:
                    index.add(row)
                return row, False
        # Identifier owned by a different project (e.g. shared code prefix) — retry.
        continue
    return None, False


def sync_directory_projects(raw_names: Iterable[str | None]) -> dict[str, Any]:
    """Explicitly materialize missing directory projects in a dedicated transaction.

    Never called from GET requests. Uses its own short-lived session so any
    timeout/lock error rolls back cleanly without poisoning the caller's session.
    """
    display_by_key: dict[str, str] = {}
    for raw in raw_names:
        norm = normalize_directory_name(raw)
        if norm and norm not in display_by_key:
            display_by_key[norm] = " ".join((raw or "").strip().split())

    result: dict[str, Any] = {
        "matched": 0,
        "created": 0,
        "skipped": [],
        "projects": [],
        "total": len(display_by_key),
    }
    if not display_by_key:
        return result

    with SessionLocal() as sync_db:
        try:
            index = load_directory_project_index(sync_db)
            missing: list[str] = []
            for norm, display in display_by_key.items():
                existing = index.get(norm)
                if existing is not None:
                    result["matched"] += 1
                    result["projects"].append({
                        "name": display,
                        "legacyId": existing.legacy_id,
                        "projectUuid": str(existing.id),
                        "created": False,
                    })
                else:
                    missing.append(norm)

            for norm in missing:
                row, was_created = insert_directory_project_atomically(
                    sync_db, display_by_key[norm], index=index
                )
                if row is not None:
                    if was_created:
                        result["created"] += 1
                    else:
                        result["matched"] += 1
                    result["projects"].append({
                        "name": display_by_key[norm],
                        "legacyId": row.legacy_id,
                        "projectUuid": str(row.id),
                        "created": was_created,
                    })
                else:
                    result["skipped"].append(display_by_key[norm])

            if result["created"]:
                sync_db.commit()
            else:
                sync_db.rollback()
        except OperationalError:
            sync_db.rollback()
            log.warning("directory_projects.sync aborted by database timeout/lock")
            raise
        except SQLAlchemyError:
            sync_db.rollback()
            log.exception("directory_projects.sync failed")
            raise
    return result


def load_headcount_end_dates(db: Session) -> dict[str, date]:
    """Batch-load project headcount end dates (one query, no per-project savepoints)."""
    from app.models import ProjectHeadcountRow

    out: dict[str, date] = {}
    try:
        with db.begin_nested():
            rows = db.execute(
                select(
                    ProjectHeadcountRow.project_name_normalized,
                    ProjectHeadcountRow.project_name,
                    ProjectHeadcountRow.end_date,
                )
                .where(ProjectHeadcountRow.end_date.is_not(None))
                .order_by(
                    ProjectHeadcountRow.updated_at.desc(),
                    ProjectHeadcountRow.created_at.desc(),
                )
            ).all()
        for norm, raw, end_date in rows:
            if not end_date:
                continue
            for key in (normalize_directory_name(norm), normalize_directory_name(raw)):
                if key and key not in out:
                    out[key] = end_date
    except Exception:
        # Savepoint rolls back; legacy per-project fallback remains available.
        log.debug("project headcount end dates unavailable", exc_info=True)
        return {}
    return out
