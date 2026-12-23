from __future__ import annotations

import uuid

import pytest
from sqlalchemy import text

from app.api.deps import CurrentUser
from app.api.routes.evaluations import admin_manager_directory, manager_employee_directory
from app.db.session import SessionLocal

SUBMITTED_STATUSES = ("SUBMITTED", "SUPERUSER_EDITED")


def _db_available() -> bool:
    try:
        db = SessionLocal()
        db.execute(text("select 1"))
        db.close()
        return True
    except Exception:
        return False


def _counts(db) -> dict[str, int]:
    return {
        table: db.execute(text(f"select count(*) from {table}")).scalar()
        for table in (
            "employees",
            "projects",
            "performance_evaluations",
            "performance_evaluation_audits",
            "audit_logs",
        )
    }


@pytest.mark.skipif(not _db_available(), reason="PostgreSQL test database unavailable")
def test_manager_directory_counts_match_submitted_grade_records():
    """Manager cards and the all-managers view must reflect persisted grades.

    The check is read-only: it uses the live database when available and rolls
    back every query session so no employee, project, or grading row is changed.
    """
    db = SessionLocal()
    current = CurrentUser(
        id=uuid.uuid4(),
        email="grading-qa@example.com",
        full_name="Grading QA",
        role="SUPERUSER",
        employee_id=None,
        permissions={"evaluations.read", "evaluations.write"},
    )

    try:
        before = _counts(db)

        first = admin_manager_directory(db=db, current=current)
        second = admin_manager_directory(db=db, current=current)
        # Directory aggregation is deterministic for an unchanged database.
        assert first == second

        summary = first["summary"]
        cards = {card["employeeUuid"]: card for card in first["data"]}
        assert len(cards) == len(first["data"])

        total_employees_db = db.execute(
            text("select count(*) from employees where deleted_at is null")
        ).scalar()
        assert summary["totalEmployees"] == total_employees_db
        assert summary["totalManagers"] == len(cards)
        assert 0 <= summary["gradedEmployees"] <= summary["totalEmployees"]
        assert summary["pendingEmployees"] == max(
            summary["totalEmployees"] - summary["gradedEmployees"], 0
        )
        for card in cards.values():
            assert card["totalProjects"] == len(card["projects"])
            assert card["gradedEmployees"] >= 0
            assert card["pendingEmployees"] >= 0

        rows: list[dict] = []
        page = 1
        while True:
            response = manager_employee_directory(
                search=None,
                projectId=None,
                designation=None,
                gradingStatus=None,
                managerEmployeeId=None,
                page=page,
                pageSize=500,
                db=db,
                current=current,
            )
            rows.extend(response["data"])
            if not response["data"] or len(rows) >= response["total"]:
                break
            page += 1

        assert len({row["employeeUuid"] for row in rows}) == len(rows)
        by_employee = {row["employeeId"]: row for row in rows}

        submitted_pairs = db.execute(
            text(
                """
                select e.employee_code, p.legacy_id, p.id
                from performance_evaluations pe
                join employees e on e.id = pe.employee_id and e.deleted_at is null
                join projects p on p.id = pe.project_id and p.deleted_at is null
                where pe.submitted_at is not null
                  and upper(coalesce(pe.status, '')) in ('SUBMITTED', 'SUPERUSER_EDITED')
                """
            )
        ).all()
        for employee_code, project_legacy_id, project_uuid in submitted_pairs:
            row = by_employee.get(employee_code)
            assert row is not None, f"submitted employee {employee_code} missing from grading rows"
            project = next(
                (
                    item
                    for item in row["projects"]
                    if item.get("projectId") == project_legacy_id
                    or item.get("projectUuid") == str(project_uuid)
                ),
                None,
            )
            assert project is not None, f"submitted project {project_legacy_id} missing for {employee_code}"
            assert project["gradingStatus"] in SUBMITTED_STATUSES
            assert row["submittedCount"] >= 1
    finally:
        db.rollback()
        after = _counts(db)
        db.close()

    assert before == after, (before, after)
