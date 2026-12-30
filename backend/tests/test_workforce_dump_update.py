"""Workforce Dump last-update tracking and Superuser-only stale alert tests.

Every test runs inside a connection-level transaction that is rolled back at
teardown, so real commits performed by routes behave identically against local
PostgreSQL and the disposable CI database without leaving state behind.
"""

from __future__ import annotations

import io
import uuid
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, get_current_user
from app.core.time import utcnow
from app.db.session import engine, get_db
from app.main import app
from app.models import Alert, AlertStatus, WorkforceDumpUpdateState
from app.services.dashboard_service import build_dashboard_model
from app.services.workforce_dump_update import (
    STALE_ALERT_CODE,
    STALE_ALERT_MESSAGE,
    ensure_workforce_dump_stale_alert,
    get_workforce_dump_update,
    record_workforce_dump_update,
)


def _db_available() -> bool:
    try:
        assert engine.url.host in {"localhost", "127.0.0.1"}
        conn = engine.connect()
        conn.close()
        return True
    except Exception:
        return False


pytestmark = pytest.mark.skipif(not _db_available(), reason="local PostgreSQL unavailable")


@pytest.fixture
def db():
    previous_overrides = app.dependency_overrides.copy()
    connection = engine.connect()
    trans = connection.begin()
    session = Session(bind=connection, join_transaction_mode="create_savepoint")
    try:
        yield session
    finally:
        app.dependency_overrides.clear()
        app.dependency_overrides.update(previous_overrides)
        session.close()
        trans.rollback()
        connection.close()


class _ClientAddress:
    def __init__(self, asgi_app):
        self.asgi_app = asgi_app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            scope["client"] = ("127.0.0.1", 50555)
        await self.asgi_app(scope, receive, send)


def _user(role: str, *, actor_id: uuid.UUID | None = None, actor_name: str | None = None) -> CurrentUser:
    return CurrentUser(
        id=actor_id or uuid.uuid4(),
        email=f"{role.lower()}@example.com",
        full_name=actor_name or f"{role.title()} Tester",
        role=role,
        employee_id=None,
        permissions={"projects.read", "employees.read", "employees.write", "employees.delete", "imports.read", "alerts.read", "alerts.write"},
    )


def _set_state(db: Session, updated_at, label: str = "Import User") -> WorkforceDumpUpdateState:
    row = db.get(WorkforceDumpUpdateState, 1)
    if row is None:
        row = WorkforceDumpUpdateState(id=1, last_updated_at=updated_at, updated_by_label=label, update_source="import")
        db.add(row)
    else:
        row.last_updated_at = updated_at
        row.updated_by_label = label
        row.update_source = "import"
        row.updated_by_user_id = None
    db.flush()
    return row


def _client(db: Session, role: str) -> TestClient:
    from app.models import AppUser
    real_user = db.execute(select(AppUser).limit(1)).scalar_one_or_none()
    user = _user(
        role,
        actor_id=real_user.id if real_user else None,
        actor_name=(real_user.full_name or real_user.email) if real_user else None,
    )
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: user
    return TestClient(_ClientAddress(app))


def test_last_update_utc_elapsed_user_and_72h_rule(db: Session):
    now = utcnow()
    _set_state(db, now - timedelta(hours=2), "Ananya Rao")
    info = get_workforce_dump_update(db)
    assert info["lastUpdatedAt"] is not None
    assert info["updatedBy"] == "Ananya Rao"
    assert info["isStale"] is False
    assert 7100 <= (info["elapsedSeconds"] or 0) <= 7300
    assert info["staleThresholdHours"] == 72
    assert info["displayTimestamp"]

    _set_state(db, now - timedelta(hours=71, minutes=50))
    assert get_workforce_dump_update(db)["isStale"] is False

    _set_state(db, now - timedelta(hours=72, minutes=10))
    assert get_workforce_dump_update(db)["isStale"] is True

    db.execute(WorkforceDumpUpdateState.__table__.delete().where(WorkforceDumpUpdateState.id == 1))
    db.expire_all()
    db.flush()
    empty = get_workforce_dump_update(db)
    # With no singleton row, only real committed employee import history is used.
    assert empty["isStale"] is True
    from sqlalchemy import text
    real_committed = db.execute(text(
        "select max(committed_at) from import_batches "
        "where entity_type = 'employees' and status = 'committed' and committed_at is not null"
    )).scalar()
    if real_committed is None:
        assert empty["lastUpdatedAt"] is None
        assert empty["elapsedSeconds"] is None
    else:
        assert empty["lastUpdatedAt"].startswith(real_committed.isoformat()[:10])


def test_record_update_respects_rollback_and_auto_resolves_alert(db: Session):
    old = utcnow() - timedelta(days=5)
    _set_state(db, old, "Old User")
    alert = ensure_workforce_dump_stale_alert(db, "SUPERUSER")
    assert alert is not None
    assert alert.audience == "SUPERUSER"
    assert alert.status == AlertStatus.OPEN
    assert STALE_ALERT_MESSAGE in alert.description
    assert "Last successful update:" in alert.description

    # Rolling back the surrounding transaction must not record the update.
    savepoint = db.begin_nested()
    record_workforce_dump_update(db, actor_user_id=None, actor_label="Rolled Back User", source="import")
    db.flush()
    assert get_workforce_dump_update(db)["updatedBy"] == "Rolled Back User"
    savepoint.rollback()
    db.expire_all()
    assert get_workforce_dump_update(db)["updatedBy"] == "Old User"

    # Successful commit-equivalent records user + timestamp and resolves the alert.
    with db.begin_nested():
        record_workforce_dump_update(db, actor_user_id=None, actor_label="Fresh User", source="manual_edit")
        db.flush()
        info = get_workforce_dump_update(db)
        assert info["updatedBy"] == "Fresh User"
        assert info["isStale"] is False
        assert info["source"] == "manual_edit"
        assert db.get(Alert, alert.id).status == AlertStatus.RESOLVED
    assert ensure_workforce_dump_stale_alert(db, "SUPERUSER") is None


def test_stale_alert_superuser_only_idempotent_and_acknowledgement(db: Session):
    _set_state(db, utcnow() - timedelta(days=4), "Import User")
    alert = ensure_workforce_dump_stale_alert(db, "SUPERUSER")
    assert alert is not None
    first_id = alert.id
    assert ensure_workforce_dump_stale_alert(db, "SUPERUSER").id == first_id
    assert ensure_workforce_dump_stale_alert(db, "ADMIN") is None

    admin_model = build_dashboard_model(db, {}, role="ADMIN")
    assert all(a.get("audience") != "SUPERUSER" for a in admin_model["alerts"])
    assert all(a.get("id") != STALE_ALERT_CODE for a in admin_model["alerts"])
    assert admin_model["systemAlerts"] == []
    super_model = build_dashboard_model(db, {}, role="SUPERUSER")
    # Contract Alerts feed must never include the Workforce Dump system alert.
    assert all(a.get("id") != STALE_ALERT_CODE for a in super_model["alerts"])
    assert any(a["id"] == STALE_ALERT_CODE and a["audience"] == "SUPERUSER" for a in super_model["systemAlerts"])

    admin = _client(db, "ADMIN")
    denied = admin.post(f"/api/v1/alerts/{STALE_ALERT_CODE}/acknowledge", json={})
    assert denied.status_code == 403
    assert admin.get("/api/v1/workforce-dump/stale-alert").status_code == 403
    exported = admin.get("/api/v1/alerts/export")
    assert exported.status_code == 200, exported.text[:200]
    admin_codes = [row[3] for row in load_workbook(io.BytesIO(exported.content)).active.iter_rows(min_row=2, values_only=True)]
    assert STALE_ALERT_CODE not in admin_codes

    superuser = _client(db, "SUPERUSER")
    # Even Superuser Contract Alerts export must exclude the Workforce Dump system alert.
    super_export = superuser.get("/api/v1/alerts/export")
    assert super_export.status_code == 200, super_export.text[:200]
    super_codes = [row[3] for row in load_workbook(io.BytesIO(super_export.content)).active.iter_rows(min_row=2, values_only=True)]
    assert STALE_ALERT_CODE not in super_codes
    stale_api = superuser.get("/api/v1/workforce-dump/stale-alert")
    assert stale_api.status_code == 200, stale_api.text
    assert STALE_ALERT_MESSAGE in stale_api.json()["data"]["description"]
    assert "Last successful update:" in stale_api.json()["data"]["description"]

    ok = superuser.post(f"/api/v1/alerts/{STALE_ALERT_CODE}/acknowledge", json={})
    assert ok.status_code == 200, ok.text
    # Acknowledgement dismisses the alert without creating a duplicate.
    db.expire_all()
    assert db.get(Alert, first_id).status == AlertStatus.ACKNOWLEDGED
    assert ensure_workforce_dump_stale_alert(db, "SUPERUSER").status == AlertStatus.ACKNOWLEDGED
    count = db.execute(select(Alert).where(Alert.alert_code == STALE_ALERT_CODE)).scalars().all()
    assert len(count) == 1


def test_manual_crud_and_reads_do_not_update_import_timestamp(db: Session):
    _set_state(db, utcnow() - timedelta(days=4), "Old User")
    client = _client(db, "SUPERUSER")

    stale = client.get("/api/v1/workforce-dump/stale-alert")
    assert stale.status_code == 200, stale.text
    assert stale.json()["data"] is not None
    before = client.get("/api/v1/workforce-dump/last-update").json()["data"]
    assert before["isStale"] is True

    # Reads, exports, preview/history, and manual CRUD must NOT change the
    # last-successful-import timestamp. Only a successful import commit does.
    assert client.get("/api/v1/employees").status_code == 200
    assert client.get("/api/v1/employees/export").status_code == 200
    assert client.get("/api/v1/imports/employees/history").status_code == 200
    assert client.get("/api/v1/dashboard").status_code == 200

    email = f"pytest.wd.{uuid.uuid4().hex[:8]}@example.com"
    created = client.post("/api/v1/employees", json={"name": "Workforce Dump Test", "email": email})
    assert created.status_code == 200, created.text
    code = created.json()["data"]["id"]

    edited = client.patch(f"/api/v1/employees/{code}", json={"name": "Workforce Dump Edited", "email": email})
    assert edited.status_code == 200, edited.text

    deleted = client.delete(f"/api/v1/employees/{code}")
    assert deleted.status_code == 200, deleted.text

    after = client.get("/api/v1/workforce-dump/last-update").json()["data"]
    assert after["lastUpdatedAt"] == before["lastUpdatedAt"]
    assert after["updatedBy"] == before["updatedBy"]
    assert after["isStale"] is True
    # Stale notification remains until a successful import updates the timestamp.
    assert client.get("/api/v1/workforce-dump/stale-alert").json()["data"] is not None


def test_last_update_api_returns_expected_fields(db: Session):
    _set_state(db, utcnow() - timedelta(hours=5), "Operator Name")
    client = _client(db, "ADMIN")
    res = client.get("/api/v1/workforce-dump/last-update")
    assert res.status_code == 200, res.text
    data = res.json()["data"]
    assert set(["lastUpdatedAt", "updatedBy", "elapsedSeconds", "isStale"]) <= set(data)
    assert data["updatedBy"] == "Operator Name"
    assert data["isStale"] is False
    assert 17000 <= data["elapsedSeconds"] <= 19000
