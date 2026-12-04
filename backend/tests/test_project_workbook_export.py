from __future__ import annotations

import io

import openpyxl
import pytest
from sqlalchemy import text

from app.db.session import SessionLocal
from app.services.project_workbook_export import (
    WORKSHEETS,
    _latest_batch,
    build_project_workbook,
)


def _db_available() -> bool:
    try:
        db = SessionLocal()
        db.execute(text("select 1"))
        db.close()
        return True
    except Exception:
        return False


pytestmark = pytest.mark.skipif(not _db_available(), reason="PostgreSQL is not available")


def test_export_contains_all_original_worksheets_and_reconciles() -> None:
    db = SessionLocal()
    try:
        if _latest_batch(db) is None:
            pytest.skip("No committed project workbook import found")
        result = build_project_workbook(db, include_reconciliation=True)
    finally:
        db.close()

    workbook = openpyxl.load_workbook(io.BytesIO(result.content))
    assert workbook.sheetnames[0] == "Project Register"
    for name in WORKSHEETS:
        assert name in workbook.sheetnames
    assert result.content[:2] == b"PK"
    assert result.filename.startswith("FALLKM_Project_Register_")
    assert result.reconciliation["ok"] is True, result.reconciliation["issues"]
    assert all(
        sheet["headersMatch"] and sheet["valueMismatches"] == 0
        for sheet in result.reconciliation["sheets"].values()
    )
