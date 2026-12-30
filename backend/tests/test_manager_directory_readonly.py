"""Regression tests for read-only manager employee directory and atomic project sync.

All fixtures are created inside the test's transaction and rolled back, so these
tests work identically against local PostgreSQL and the disposable CI database.
"""

from __future__ import annotations

import uuid
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

import pytest
from fastapi import HTTPException
from sqlalchemy import event, text
from sqlalchemy.exc import OperationalError

from app.api.deps import CurrentUser
from app.api.routes.evaluations import (
    manager_employee_directory,
    manager_employee_projects,
    sync_manager_directory_projects,
)
from app.db.session import SessionLocal, engine
from app.services.directory_projects import (
    directory_legacy_id,
    directory_project_code,
    insert_directory_project_atomically,
    load_directory_project_index,
    sync_directory_projects,
)


def _db_available() -> bool:
    try:
        assert engine.url.host in {"localhost", "127.0.0.1"}, "tests must only run against local PostgreSQL"
        db = SessionLocal()
        db.execute(text("select 1"))
        db.close()
        return True
    except Exception:
        return False


pytestmark = pytest.mark.skipif(not _db_available(), reason="local PostgreSQL unavailable")


def _user(*, superuser: bool = True, employee_id: uuid.UUID | None = None) -> CurrentUser:
    return CurrentUser(
        id=uuid.uuid4(),
        email="directory-test@example.com",
        full_name="Directory Test",
        role="SUPERUSER" if superuser else "MANAGER",
        employee_id=employee_id,
        permissions={"evaluations.read", "evaluations.write"},
    )


def _call_directory(db, current=None, **kwargs):
    defaults = dict(
        search=None,
        projectId=None,
        designation=None,
        gradingStatus=None,
        managerEmployeeId=None,
        page=1,
        pageSize=500,
    )
    defaults.update(kwargs)
    return manager_employee_directory(db=db, current=current or _user(), **defaults)


def _write_statements():
    seen = []

    def _capture(conn, cursor, statement, parameters, context, executemany):
        verb = statement.lstrip().split(None, 1)[0].upper()
        if verb in {"INSERT", "UPDATE", "DELETE", "TRUNCATE", "CREATE", "DROP", "ALTER"}:
            seen.append((verb, statement[:200]))

    return seen, _capture


def _project_count(db) -> int:
    return db.execute(text("select count(*) from projects")).scalar()


def _make_scope(db, *, report_count: int = 3):
    """Create an isolated manager + reports + shared directory project (rolled back)."""
    tag = uuid.uuid4().hex[:10]
    # Put the unique tag early so both legacy_id and project_code stay unique.
    name = f"Dir {tag} Fixture"
    legacy_id = directory_legacy_id(name)
    project_code = directory_project_code(name)
    project_id = db.execute(
        text("""
            insert into projects (
                id, legacy_id, project_code, name, priority, lifecycle_status,
                lifecycle_classification, is_draft_pipeline, needs_review,
                last_updated_at, created_at, updated_at
            ) values (
                gen_random_uuid(), :lid, :code, :name, 'medium', 'active',
                'active', false, false,
                now(), now(), now()
            ) returning id
        """),
        {"lid": legacy_id, "code": project_code, "name": name},
    ).scalar()

    manager_code = f"DIRMGR-{tag}"
    manager_id = db.execute(
        text("""
            insert into employees (
                id, employee_code, full_name, email, manager_id,
                weekly_capacity_hours, expected_aht_seconds, actual_aht_seconds,
                production_progress, employment_status, created_at, updated_at
            ) values (
                gen_random_uuid(), :code, :name, :email, null,
                40, 0, 0, 0, 'ACTIVE', now(), now()
            ) returning id
        """),
        {"code": manager_code, "name": f"Directory Manager {tag}", "email": f"dirmgr-{tag}@example.com"},
    ).scalar()

    if report_count:
        db.execute(
            text("""
                insert into employees (
                    id, employee_code, full_name, email, manager_id, lob,
                    weekly_capacity_hours, expected_aht_seconds, actual_aht_seconds,
                    production_progress, employment_status, created_at, updated_at
                )
                select
                    gen_random_uuid(),
                    :prefix || '-' || g::text,
                    'Directory Report ' || :tag || ' ' || g::text,
                    'dirrep-' || :tag || '-' || g::text || '@example.com',
                    :manager_id,
                    :project_name,
                    40, 0, 0, 0, 'ACTIVE',
                    now(), now()
                from generate_series(1, :count) as g
            """),
            {
                "prefix": f"DIRREP-{tag}",
                "tag": tag,
                "manager_id": manager_id,
                "project_name": name,
                "count": report_count,
            },
        )
    db.flush()
    return {
        "tag": tag,
        "project_id": str(project_id),
        "project_name": name,
        "legacy_id": legacy_id,
        "project_code": project_code,
        "manager_id": manager_id,
        "manager_code": manager_code,
        "report_prefix": f"DIRREP-{tag}",
    }


def test_repeated_get_requests_are_identical_and_read_only():
    db = SessionLocal()
    try:
        scope = _make_scope(db, report_count=3)
        seen, listener = _write_statements()
        event.listen(engine, "before_cursor_execute", listener)
        try:
            before = _project_count(db)
            first = _call_directory(db)
            second = _call_directory(db)
            assert first == second
            assert _project_count(db) == before
            assert seen == [], f"GET issued writes: {seen}"
            assert first["total"] >= 3
            rows = [r for r in first["data"] if r["employeeId"].startswith(scope["report_prefix"])]
            assert len(rows) == 3
            for row in rows:
                assert any(p["projectUuid"] == scope["project_id"] for p in row["projects"])
        finally:
            event.remove(engine, "before_cursor_execute", listener)
    finally:
        db.rollback()
        db.close()


def test_existing_directory_project_resolves_without_creation():
    db = SessionLocal()
    try:
        scope = _make_scope(db, report_count=0)
        seen, listener = _write_statements()
        event.listen(engine, "before_cursor_execute", listener)
        try:
            index = load_directory_project_index(db)
            match = index.get(scope["project_name"])
            assert match is not None and str(match.id) == scope["project_id"]
            by_legacy = index.get(scope["legacy_id"])
            assert by_legacy is not None and str(by_legacy.id) == scope["project_id"]
            assert directory_legacy_id(scope["project_name"]) == scope["legacy_id"]
            assert directory_project_code(scope["project_name"]) == scope["project_code"]
            assert seen == []
        finally:
            event.remove(engine, "before_cursor_execute", listener)
    finally:
        db.rollback()
        db.close()


def test_missing_directory_project_is_not_created_by_get_then_created_by_explicit_sync():
    name = f"Sync Smoke {uuid.uuid4().hex[:8]}"
    legacy = directory_legacy_id(name)
    db = SessionLocal()
    seen, listener = _write_statements()
    event.listen(engine, "before_cursor_execute", listener)
    try:
        assert load_directory_project_index(db).get(name) is None
        assert db.execute(text("select id from projects where legacy_id = :lid"), {"lid": legacy}).first() is None
        assert seen == []
    finally:
        event.remove(engine, "before_cursor_execute", listener)
        db.rollback()
        db.close()

    created_ids: list[str] = []
    try:
        result = sync_directory_projects([name])
        assert result["created"] == 1
        with SessionLocal() as verify:
            row = verify.execute(
                text("select id, legacy_id, name from projects where legacy_id = :lid"),
                {"lid": legacy},
            ).first()
            assert row is not None
            created_ids.append(str(row[0]))
            assert row[1] == legacy
            assert row[2] == name

        # Second sync reuses the existing project (no duplicate, UUID preserved).
        second = sync_directory_projects([name])
        assert second["created"] == 0
        assert second["matched"] == 1
        assert second["projects"][0]["projectUuid"] == created_ids[0]
    finally:
        if created_ids:
            with SessionLocal() as cleanup:
                cleanup.execute(text("delete from projects where id::text = any(:ids)"), {"ids": created_ids})
                cleanup.commit()


def test_concurrent_sync_creates_exactly_one_project():
    name = f"Concurrent Directory {uuid.uuid4().hex[:8]}"
    legacy = directory_legacy_id(name)
    code = directory_project_code(name)
    db = SessionLocal()
    try:
        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(lambda _i: sync_directory_projects([name]), range(8)))

        rows = db.execute(
            text("select id, legacy_id, project_code from projects where legacy_id like :prefix or project_code like :prefix_code"),
            {"prefix": f"{legacy}%", "prefix_code": f"{code}%"},
        ).all()
        assert len(rows) == 1, f"expected one project, got {rows}"
        assert sum(r["created"] for r in results) == 1
        assert sum(r["matched"] for r in results) == 7
        assert {r["projects"][0]["projectUuid"] for r in results} == {str(rows[0][0])}

        # Concurrent GETs see consistent mappings without issuing writes.
        seen, listener = _write_statements()
        event.listen(engine, "before_cursor_execute", listener)
        try:
            with ThreadPoolExecutor(max_workers=4) as pool:
                responses = list(pool.map(lambda _i: _call_directory(db=SessionLocal()), range(4)))
            assert all(r["total"] == responses[0]["total"] for r in responses)
            assert seen == []
        finally:
            event.remove(engine, "before_cursor_execute", listener)
    finally:
        with SessionLocal() as cleanup:
            cleanup.execute(
                text("delete from projects where legacy_id like :prefix and name = :name"),
                {"prefix": f"{legacy}%", "name": name},
            )
            cleanup.commit()
        db.close()


def test_large_employee_dataset_and_shared_project_mapping():
    db = SessionLocal()
    try:
        scope = _make_scope(db, report_count=750)
        seen, listener = _write_statements()
        statements = []

        def _count(conn, cursor, statement, parameters, context, executemany):
            statements.append(statement)

        event.listen(engine, "before_cursor_execute", listener)
        event.listen(engine, "before_cursor_execute", _count)
        try:
            result = _call_directory(db, pageSize=500)
            remaining = result["total"] - 500
            pages = [result["data"]]
            page_no = 2
            while remaining > 0:
                nxt = _call_directory(db, page=page_no, pageSize=500)
                pages.append(nxt["data"])
                remaining -= len(nxt["data"])
                page_no += 1
            assert result["total"] >= 750
            assert len(pages[0]) == 500
            assert len(statements) < 50, f"N+1 queries detected: {len(statements)}"
            assert seen == [], f"GET issued writes: {seen}"

            loaded = [r for page in pages for r in page if r["employeeId"].startswith(scope["report_prefix"])]
            assert len(loaded) == 750
            for row in loaded:
                assert row["currentProject"] == scope["project_name"]
                assert any(
                    p["projectUuid"] == scope["project_id"] and p["projectId"] == scope["legacy_id"]
                    for p in row["projects"]
                ), f"missing shared project mapping for {row['employeeId']}"
        finally:
            event.remove(engine, "before_cursor_execute", listener)
            event.remove(engine, "before_cursor_execute", _count)
    finally:
        db.rollback()
        db.close()


def test_multiple_employees_same_project_and_manager_scope_read_only():
    db = SessionLocal()
    try:
        scope = _make_scope(db, report_count=4)
        seen, listener = _write_statements()
        event.listen(engine, "before_cursor_execute", listener)
        try:
            super_result = _call_directory(db)
            by_project: dict[str, set[str]] = {}
            for row in super_result["data"]:
                for p in row["projects"]:
                    by_project.setdefault(p["projectUuid"], set()).add(row["employeeUuid"])
            assert len(by_project[scope["project_id"]]) == 4

            mgr_user = _user(superuser=True, employee_id=scope["manager_id"])
            manager_scope = _call_directory(db, current=mgr_user, managerEmployeeId=scope["manager_code"])
            assert manager_scope["scope"] == "manager"
            assert manager_scope["total"] == 4
            assert all(
                any(p["projectUuid"] == scope["project_id"] for p in row["projects"])
                for row in manager_scope["data"]
            )
            assert seen == []
        finally:
            event.remove(engine, "before_cursor_execute", listener)
    finally:
        db.rollback()
        db.close()


def test_project_history_snapshots_resolve_read_only():
    db = SessionLocal()
    try:
        scope = _make_scope(db, report_count=1)
        # Clear lob so mapping comes purely from EmployeeProjectHistory slots.
        db.execute(
            text("update employees set lob = null where employee_code = :code"),
            {"code": f"{scope['report_prefix']}-1"},
        )
        db.execute(
            text("""
                insert into employee_project_history (
                    id, employee_id, slot, project_id, project_name_snapshot, source_name_raw, created_at, updated_at
                )
                select
                    gen_random_uuid(), e.id, s.slot,
                    case when s.slot = 1 then cast(:project_id as uuid) else null end,
                    :project_name, :project_name, now(), now()
                from employees e
                cross join (select 1 as slot union all select 2 as slot) s
                where e.employee_code = :code
            """),
            {
                "project_id": scope["project_id"],
                "project_name": scope["project_name"],
                "code": f"{scope['report_prefix']}-1",
            },
        )
        db.flush()

        seen, listener = _write_statements()
        event.listen(engine, "before_cursor_execute", listener)
        try:
            mgr_user = _user(superuser=True, employee_id=scope["manager_id"])
            result = _call_directory(db, current=mgr_user, managerEmployeeId=scope["manager_code"])
            row = result["data"][0]
            assert any(p["projectUuid"] == scope["project_id"] for p in row["projects"])
            assert row["projectHistorySlots"] == {"1": scope["project_id"]}
            assert seen == []
        finally:
            event.remove(engine, "before_cursor_execute", listener)
    finally:
        db.rollback()
        db.close()


def test_manager_employee_projects_endpoint_is_read_only():
    db = SessionLocal()
    try:
        scope = _make_scope(db, report_count=1)
        seen, listener = _write_statements()
        event.listen(engine, "before_cursor_execute", listener)
        try:
            result = manager_employee_projects(
                employee_code=f"{scope['report_prefix']}-1",
                db=db,
                current=_user(superuser=True, employee_id=scope["manager_id"]),
            )
            assert result["data"]
            assert any(p["projectUuid"] == scope["project_id"] for p in result["data"])
            assert seen == []
        finally:
            event.remove(engine, "before_cursor_execute", listener)
    finally:
        db.rollback()
        db.close()


def test_operational_error_rolls_back_and_leaves_session_usable():
    db = SessionLocal()
    try:
        with patch(
            "app.api.routes.evaluations.load_directory_project_index",
            side_effect=OperationalError("statement timeout", {}, Exception("timeout")),
        ):
            with pytest.raises(HTTPException) as exc:
                _call_directory(db)
        assert exc.value.status_code == 503
        assert db.execute(text("select 1")).scalar() == 1
    finally:
        db.rollback()
        db.close()


def test_failed_sync_rolls_back_partial_creations():
    first_name = f"Rollback First {uuid.uuid4().hex[:8]}"
    second_name = f"Rollback Second {uuid.uuid4().hex[:8]}"
    real_insert = insert_directory_project_atomically

    def _fail_second(db, display_name, *, index=None):
        if display_name == second_name:
            raise OperationalError("lock timeout", {}, Exception("timeout"))
        return real_insert(db, display_name, index=index)

    with patch("app.services.directory_projects.insert_directory_project_atomically", side_effect=_fail_second):
        with pytest.raises(OperationalError):
            sync_directory_projects([first_name, second_name])

    db = SessionLocal()
    try:
        for name in (first_name, second_name):
            assert db.execute(
                text("select id from projects where legacy_id = :lid"),
                {"lid": directory_legacy_id(name)},
            ).first() is None, f"partial creation persisted for {name}"
        assert db.execute(text("select 1")).scalar() == 1
    finally:
        db.rollback()
        db.close()


def test_explicit_sync_endpoint_is_idempotent():
    db = SessionLocal()
    created_ids = []
    missing_name = f"Endpoint Sync {uuid.uuid4().hex[:8]}"
    scope = None
    try:
        scope = _make_scope(db, report_count=1)
        db.execute(
            text("update employees set lob = :lob where employee_code = :code"),
            {"lob": missing_name, "code": f"{scope['report_prefix']}-1"},
        )
        db.flush()

        # Endpoint reads names from the request session (sees flushed fixture) and
        # syncs via its own session; it must create the missing project once.
        first = sync_manager_directory_projects(db=db, current=_user())
        created_ids = [p["projectUuid"] for p in first["projects"] if p["created"]]
        missing_rows = [p for p in first["projects"] if p["name"] == missing_name]
        assert len(missing_rows) == 1
        assert missing_rows[0]["created"] is True
        assert missing_rows[0]["projectUuid"] in created_ids
        after_first = _project_count(db)

        second = sync_manager_directory_projects(db=db, current=_user())
        missing_second = [p for p in second["projects"] if p["name"] == missing_name]
        assert len(missing_second) == 1
        assert missing_second[0]["created"] is False
        assert missing_second[0]["projectUuid"] == missing_rows[0]["projectUuid"]
        assert _project_count(db) == after_first
    finally:
        db.rollback()
        db.close()
        # The sync endpoint commits the request session by design; clean up any
        # fixture rows that were committed as a side effect.
        if scope is not None:
            with SessionLocal() as cleanup:
                cleanup.execute(
                    text("delete from employee_project_history where employee_id in (select id from employees where employee_code like :pfx)"),
                    {"pfx": f"{scope['report_prefix']}%"},
                )
                cleanup.execute(
                    text("delete from employees where employee_code like :pfx or employee_code = :mgr"),
                    {"pfx": f"{scope['report_prefix']}%", "mgr": scope["manager_code"]},
                )
                cleanup.execute(
                    text("delete from projects where id::text = any(:ids) or legacy_id = :legacy"),
                    {"ids": created_ids or [str(uuid.uuid4())], "legacy": scope["legacy_id"]},
                )
                cleanup.commit()
