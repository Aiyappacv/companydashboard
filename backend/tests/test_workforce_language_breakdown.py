from __future__ import annotations

import pytest
from sqlalchemy import text

from app.api.routes.workforce import workforce_language_breakdown
from app.db.session import SessionLocal


def _db_available() -> bool:
    try:
        db = SessionLocal()
        db.execute(text("select 1"))
        db.close()
        return True
    except Exception:
        return False


pytestmark = pytest.mark.skipif(not _db_available(), reason="PostgreSQL is not available")


def test_language_breakdown_returns_real_employee_language_records() -> None:
    db = SessionLocal()
    try:
        res = workforce_language_breakdown(
            dateRange="all",
            projectId="all",
            designation="all",
            managerId="all",
            employmentType="all",
            search="",
            q="",
            page=1,
            pageSize=25,
            db=db,
            _user=None,
        )["data"]
    finally:
        db.close()

    assert res["totalScopedEmployees"] >= 0
    assert res["employeesWithLanguageInfo"] <= res["totalScopedEmployees"]
    assert res["totalRows"] == res["employeesWithLanguageInfo"]
    assert len(res["rows"]) <= 25
    assert res["page"] == 1

    # Every row exposes the three required categories plus identity fields.
    for row in res["rows"]:
        assert set(["employeeId", "employeeName", "english", "multilingual", "tech"]).issubset(row.keys())

    # KPI count must equal unique employees in scope that have any language info.
    # Verify by fetching all rows.
    db = SessionLocal()
    try:
        all_rows = []
        page = 1
        while True:
            page_res = workforce_language_breakdown(
                dateRange="all", projectId="all", designation="all", managerId="all",
                employmentType="all", search="", q="", page=page, pageSize=200, db=db, _user=None,
            )["data"]
            all_rows.extend(page_res["rows"])
            if len(all_rows) >= page_res["totalRows"] or not page_res["rows"]:
                break
            page += 1
        count_with_info = sum(1 for row in all_rows if row.get("english") or row.get("multilingual") or row.get("tech"))
    finally:
        db.close()

    assert res["employeesWithLanguageInfo"] == count_with_info

    # Real data sanity: known English records exist in this environment.
    english_rows = [r for r in all_rows if r.get("english") == "English"]
    assert len(english_rows) >= 1
    # Non-English real values are surfaced (not fabricated) when present.
    non_english = [r for r in all_rows if r.get("multilingual") and r.get("multilingual") != "English"]
    # Current DB has non-English language values; if present they must be real strings.
    for row in non_english:
        assert isinstance(row["multilingual"], str) and row["multilingual"].strip()


def test_language_breakdown_search_filters_by_name_or_id() -> None:
    db = SessionLocal()
    try:
        base = workforce_language_breakdown(
            dateRange="all", projectId="all", designation="all", managerId="all",
            employmentType="all", search="", q="", page=1, pageSize=200, db=db, _user=None,
        )["data"]
        # pick a real employee
        candidate = None
        for row in base["rows"]:
            if row.get("employeeName"):
                candidate = row
                break
        if candidate is None:
            pytest.skip("No employees in DB")

        by_name = workforce_language_breakdown(
            dateRange="all", projectId="all", designation="all", managerId="all",
            employmentType="all", search="", q=str(candidate["employeeName"])[:6], page=1, pageSize=25, db=db, _user=None,
        )["data"]
        assert by_name["totalRows"] >= 1
        assert any(str(candidate["employeeName"]).lower()[:6] in str(r.get("employeeName") or "").lower() for r in by_name["rows"])

        if candidate.get("employeeId"):
            by_id = workforce_language_breakdown(
                dateRange="all", projectId="all", designation="all", managerId="all",
                employmentType="all", search="", q=str(candidate["employeeId"]), page=1, pageSize=25, db=db, _user=None,
            )["data"]
            assert by_id["totalRows"] >= 1
            assert all(str(candidate["employeeId"]).lower() in str(r.get("employeeId") or "").lower() for r in by_id["rows"])
    finally:
        db.close()
