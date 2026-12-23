from __future__ import annotations

import io

import openpyxl
import pytest
from sqlalchemy import text

from app.api.routes.workforce import export_project_headcount, get_project_headcount_overview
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


def test_project_headcount_export_includes_total_row() -> None:
    db = SessionLocal()
    try:
        overview = get_project_headcount_overview(db=db, _user=None)["data"]
        response = export_project_headcount(db=db, _user=None)
    finally:
        db.close()

    workbook = openpyxl.load_workbook(io.BytesIO(response.body))
    sheet = workbook.active
    total_row = sheet.max_row

    headers = [cell.value for cell in sheet[1]]
    assert headers[0] == "S.No."
    assert headers[1] == "Project Name"
    headcount_col = next(
        idx for idx, header in enumerate(headers, start=1)
        if isinstance(header, str) and header.startswith("Head Count")
    )

    assert sheet.cell(row=total_row, column=2).value == "Total"
    assert sheet.cell(row=total_row, column=headcount_col).value == overview["totalHeadcount"]
    assert overview["totalHeadcount"] == sum(int(row.get("headCount") or 0) for row in overview["items"])
    assert sheet.cell(row=total_row, column=headcount_col).font.bold is True
