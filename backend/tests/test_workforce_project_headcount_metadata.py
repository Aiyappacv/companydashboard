from __future__ import annotations

import uuid
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from sqlalchemy import text

from app.api.deps import CurrentUser, require_permissions
from app.api.routes.workforce import (
    ProjectHeadcountMetadataIn,
    ProjectHeadcountMetadataItem,
    save_project_headcount_metadata,
)
from app.db.session import SessionLocal
from app.models import ProjectHeadcountRow


def _db_available() -> bool:
    try:
        db = SessionLocal()
        db.execute(text("select 1"))
        db.close()
        return True
    except Exception:
        return False


pytestmark = pytest.mark.skipif(not _db_available(), reason="PostgreSQL is not available")


def _actor() -> SimpleNamespace:
    return SimpleNamespace(id=uuid.uuid4(), email="headcount-test@example.com")


def _request() -> SimpleNamespace:
    return SimpleNamespace(client=None, headers={})


def test_metadata_endpoint_creates_row_for_employee_only_project() -> None:
    db = SessionLocal()
    # Keep the test isolated: the endpoint's commit is replaced with flush and
    # everything is rolled back, so no project/headcount data is persisted.
    db.commit = db.flush  # type: ignore[method-assign]
    project_name = f"Metadata Test {uuid.uuid4().hex}"
    try:
        result = save_project_headcount_metadata(
            payload=ProjectHeadcountMetadataIn(items=[
                ProjectHeadcountMetadataItem(
                    projectName=project_name,
                    projectNameNormalized=project_name.casefold(),
                    startDate="2026-01-15",
                    endDate="2026-03-31",
                    stage="Planning",
                    actionNeeded="Confirm owner",
                )
            ]),
            request=_request(),
            db=db,
            current=_actor(),
        )
        assert result["data"]["updated"] == 1
        assert result["data"]["ignored"] == 0

        saved = db.get(ProjectHeadcountRow, uuid.UUID(result["data"]["items"][0]["id"]))
        assert saved is not None
        assert saved.project_name == project_name
        assert saved.head_count is None
        assert saved.start_date is not None and saved.start_date.isoformat() == "2026-01-15"
        assert saved.end_date is not None and saved.end_date.isoformat() == "2026-03-31"
        assert saved.stage == "Planning"
        assert saved.action_needed == "Confirm owner"
        assert saved.action_needed_is_manual is True
    finally:
        db.rollback()
        db.close()

    verify = SessionLocal()
    try:
        exists = verify.execute(
            text("select 1 from project_headcount_rows where project_name = :name"),
            {"name": project_name},
        ).first()
        assert exists is None
    finally:
        verify.close()


def test_metadata_endpoint_rejects_invalid_date() -> None:
    db = SessionLocal()
    try:
        with pytest.raises(HTTPException) as exc:
            save_project_headcount_metadata(
                payload=ProjectHeadcountMetadataIn(items=[
                    ProjectHeadcountMetadataItem(
                        projectName=f"Invalid Date {uuid.uuid4().hex}",
                        startDate="15-01-2026",
                    )
                ]),
                request=_request(),
                db=db,
                current=_actor(),
            )
        assert exc.value.status_code == 422
        assert "startDate" in str(exc.value.detail)
    finally:
        db.rollback()
        db.close()


def test_metadata_permission_dependency_preserves_rbac() -> None:
    dependency = require_permissions("projects.write")
    user_id = uuid.uuid4()

    superuser = CurrentUser(
        id=user_id,
        email="superuser@example.com",
        full_name="Superuser",
        role="SUPERUSER",
        employee_id=None,
        permissions=set(),
    )
    assert dependency(superuser) is superuser

    viewer = CurrentUser(
        id=user_id,
        email="viewer@example.com",
        full_name="Viewer",
        role="VIEWER",
        employee_id=None,
        permissions={"projects.read"},
    )
    with pytest.raises(HTTPException) as exc:
        dependency(viewer)
    assert exc.value.status_code == 403
    assert "projects.write" in str(exc.value.detail)
