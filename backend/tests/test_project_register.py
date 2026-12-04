from __future__ import annotations

import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.security import create_access_token
from app.db.session import SessionLocal
from app.main import app


def _db_available() -> bool:
    try:
        db = SessionLocal()
        db.execute(text("select 1"))
        db.close()
        return True
    except Exception:
        return False


pytestmark = pytest.mark.skipif(not _db_available(), reason="PostgreSQL is not available")


class _ClientAddress:
    """Give the ASGI app a valid client address so audit rows accept the IP."""

    def __init__(self, asgi_app):
        self.asgi_app = asgi_app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            scope["client"] = ("127.0.0.1", 50555)
        await self.asgi_app(scope, receive, send)


def _superuser_headers() -> dict[str, str]:
    db = SessionLocal()
    try:
        user = db.execute(
            text("select id, role from app_users where email = :email"),
            {"email": "ananya.rao@fallkm.tech"},
        ).first()
    finally:
        db.close()
    if user is None:
        pytest.skip("Seed superuser is not present")
    role = user.role.value if hasattr(user.role, "value") else str(user.role)
    token = create_access_token(str(user.id), role)
    return {"Authorization": f"Bearer {token}"}


def test_register_rows_and_columns_persist_and_delete() -> None:
    headers = _superuser_headers()
    client = TestClient(_ClientAddress(app))
    label = f"Pytest column {uuid.uuid4().hex[:8]}"
    column_id: str | None = None
    project_codes: list[str] = []

    try:
        created = client.post(
            "/api/v1/projects/register/columns",
            headers=headers,
            json={"label": label, "dataType": "text"},
        )
        assert created.status_code == 200, created.text
        column = created.json()["data"]
        column_id = column["id"]
        assert column["label"] == label
        assert column["key"].startswith("custom_")

        listed = client.get("/api/v1/projects/register/columns", headers=headers)
        assert listed.status_code == 200
        assert any(item["id"] == column_id for item in listed.json()["data"])

        rows = client.post(
            "/api/v1/projects/register/rows",
            headers=headers,
            json={"count": 2},
        )
        assert rows.status_code == 200, rows.text
        payload = rows.json()
        assert payload["created"] == 2
        projects = payload["data"]
        project_ids = [project["id"] for project in projects]
        project_codes = [project["code"] for project in projects]
        assert len(set(project_codes)) == 2

        saved = client.patch(
            f"/api/v1/projects/{project_ids[0]}/custom-fields",
            headers=headers,
            json={"values": {column["key"]: "governance owner"}},
        )
        assert saved.status_code == 200, saved.text
        assert saved.json()["data"][column["key"]] == "governance owner"

        dashboard = client.get("/api/v1/dashboard", headers=headers)
        assert dashboard.status_code == 200
        row = next(
            project
            for project in dashboard.json()["data"]["allProjects"]
            if project["id"] == project_ids[0]
        )
        assert row["customFields"][column["key"]] == "governance owner"

        removed = client.request(
            "DELETE",
            "/api/v1/projects/register/rows",
            headers=headers,
            json={"projectIds": project_ids},
        )
        assert removed.status_code == 200, removed.text
        assert removed.json()["deleted"] == 2

        deleted = client.delete(
            f"/api/v1/projects/register/columns/{column_id}", headers=headers
        )
        assert deleted.status_code == 200, deleted.text
        column_id = None
    finally:
        db = SessionLocal()
        try:
            if project_codes:
                db.execute(
                    text(
                        "delete from project_register_values where project_id in "
                        "(select id from projects where project_code = any(:codes))"
                    ),
                    {"codes": project_codes},
                )
                db.execute(
                    text("delete from audit_logs where entity_id = any(:codes)"),
                    {"codes": project_codes},
                )
                db.execute(
                    text("delete from projects where project_code = any(:codes)"),
                    {"codes": project_codes},
                )
            if column_id is not None:
                db.execute(
                    text("delete from project_register_values where column_id = :cid"),
                    {"cid": column_id},
                )
                db.execute(
                    text("delete from audit_logs where entity_id = :cid"),
                    {"cid": column_id},
                )
                db.execute(
                    text("delete from project_register_columns where id = :cid"),
                    {"cid": column_id},
                )
            db.commit()
        finally:
            db.close()


def test_register_columns_requires_authentication() -> None:
    client = TestClient(_ClientAddress(app))
    response = client.get("/api/v1/projects/register/columns")
    assert response.status_code == 401
