from __future__ import annotations

import io
from datetime import date, datetime

import pytest
from openpyxl import Workbook
from sqlalchemy import func, select, text

from app.db.session import SessionLocal
from app.models import ExitedEmployee, ExitedEmployeeImportBatch
from app.services.exited_employee_import import commit_parsed, existing_emp_ids, list_sheets, parse_workbook


def _db_available() -> bool:
    try:
        db = SessionLocal()
        db.execute(text("select 1"))
        db.close()
        return True
    except Exception:
        return False


def _overall_workbook() -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Overall_Exit-List"
    ws.append([
        "S.No", "EMP ID", "Name", "Manager", "Current Project", "Role",
        "Official Email ID", "Designation", "Work Mode", "Work Location",
        "Start Date", "End date", "1st Latest LWD", "2nd Latest LWD",
        None, "Ops sheet", "Comments", "Ops Comments ",
    ])
    # Row matches the real workbook's shifted layout: J has a date (start),
    # K end date, L notice/status text, M/N/O LWD dates.
    ws.append([
        1, "F0687", "Sandeep R", "Manager A", "OCR", "Freelancer",
        "sandeep.r@example.com", None, "WFH", datetime(2026, 4, 22),
        datetime(2026, 9, 15), "Notice", datetime(2026, 9, 15), None,
        None, "Inactive", "Contract Completion - Given Notice", "Exit - Sep 15",
    ])
    ws.append([
        2, "-", "No Id Person", "Manager A", "OCR", "Freelancer",
        "noid@example.com", None, "WFH", datetime(2026, 4, 22),
        datetime(2026, 9, 15), "Notice", datetime(2026, 9, 15), None,
        None, "Inactive", "Missing id", "Should be invalid",
    ])
    ws.append([
        3, "F0687", "Duplicate Id", "Manager B", "OCR", "Freelancer",
        "dup@example.com", None, "WFH", datetime(2026, 4, 22),
        datetime(2026, 9, 15), "Notice", datetime(2026, 9, 15), None,
        None, "Inactive", "Dup", "Dup",
    ])
    # Add a pivot sheet that must never be offered for import.
    piv = wb.create_sheet("Pivot_Raw_data - PivotTable1")
    piv.append(["Manager", "Count"])
    piv.append(["A", 1])
    raw = wb.create_sheet("Raw_data_HC")
    raw.append(["S.No", "EMP ID", "Name"])
    raw.append([1, "X1", "Raw"])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _exit_inactive_workbook() -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Exit & Inactive_List"
    ws.append([
        "S.No", "EMP ID", "Name", "Manager", "Current Project", "Role",
        "Official Email ID", "Designation", "Work Mode", "Work Location",
        "Start Date", "End date", "SAP Status", "1st LWD", "2nd LWD", "3rd LWD",
        "Project 1", "Project 2", "Project 3", "Project 4", "Project 5", "Language", "Ops Comments ",
    ])
    ws.append([
        1, "F1005", "Ariba Nadir", "Mgr", "GR-18_Eng", "Freelancer",
        "ariba@example.com", "Associate", "WFH", "Remote",
        datetime(2026, 6, 4), datetime(2026, 12, 24), "Exited",
        datetime(2026, 10, 1), datetime(2026, 10, 1), datetime(2026, 12, 24),
        None, None, None, None, None, "English", "Extended",
    ])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_list_sheets_excludes_pivot_and_raw():
    content = _overall_workbook()
    sheets = list_sheets(content, "exited.xlsx")
    names = [s["name"] for s in sheets]
    assert names == ["Overall_Exit-List"]
    assert sheets[0]["isDefault"] is True


def test_parse_overall_exit_list_shifted_layout():
    content = _overall_workbook()
    parsed = parse_workbook(content, "exited.xlsx", "Overall_Exit-List", existing_emp_ids=set())
    assert parsed.summary["totalRows"] == 3
    # Both F0687 rows are excluded because the EMP ID is duplicated in-file.
    assert parsed.summary["validRows"] == 0
    assert parsed.summary["invalidRows"] == 3
    assert parsed.summary["duplicateEmpIds"] == 1

    f0687_rows = [r for r in parsed.rows if r.values.get("emp_id") == "F0687"]
    assert len(f0687_rows) == 2
    assert all(r.status == "invalid" for r in f0687_rows)
    sample = f0687_rows[0]
    assert sample.values["start_date"] == date(2026, 4, 22)
    assert sample.values["end_date"] == date(2026, 9, 15)
    assert sample.values["notice_status"] == "Notice"
    assert sample.values["latest_lwd_1"] == date(2026, 9, 15)
    assert sample.values["ops_sheet"] == "Inactive"

    invalid_messages = [err for r in parsed.rows for err in r.errors]
    assert any("missing or placeholder" in m for m in invalid_messages)
    assert any("duplicate within uploaded file" in m for m in invalid_messages)


def test_parse_exit_inactive_sheet():
    content = _exit_inactive_workbook()
    parsed = parse_workbook(content, "exited.xlsx", "Exit & Inactive_List", existing_emp_ids=set())
    assert parsed.summary["validRows"] == 1
    row = parsed.rows[0]
    assert row.values["emp_id"] == "F1005"
    assert row.values["sap_status"] == "Exited"
    assert row.values["language"] == "English"
    assert row.values["latest_lwd_3"] == date(2026, 12, 24)


class _Actor:
    id = None
    email = "tester@example.com"


@pytest.mark.skipif(not _db_available(), reason="PostgreSQL is not available")
def test_commit_upserts_and_does_not_delete_missing_records():
    # Use a clean workbook (no in-file duplicates) for commit/idempotence.
    wb = Workbook()
    ws = wb.active
    ws.title = "Overall_Exit-List"
    ws.append(["S.No", "EMP ID", "Name", "Manager", "Current Project", "Role", "Official Email ID", "Designation", "Work Mode", "Work Location", "Start Date", "End date", "1st Latest LWD", "2nd Latest LWD", None, "Ops sheet", "Comments", "Ops Comments "])
    ws.append([1, "F0687", "Sandeep R", "Manager A", "OCR", "Freelancer", "sandeep.r@example.com", None, "WFH", datetime(2026, 4, 22), datetime(2026, 9, 15), "Notice", datetime(2026, 9, 15), None, None, "Inactive", "Contract Completion - Given Notice", "Exit - Sep 15"])
    ws.append([2, "-", "No Id Person", "Manager A", "OCR", "Freelancer", "noid@example.com", None, "WFH", datetime(2026, 4, 22), datetime(2026, 9, 15), "Notice", datetime(2026, 9, 15), None, None, "Inactive", "Missing id", "Should be invalid"])
    buf = io.BytesIO(); wb.save(buf)
    content = buf.getvalue()

    db = SessionLocal()
    try:
        before = db.execute(select(func.count()).select_from(ExitedEmployee)).scalar_one()
        parsed = parse_workbook(content, "exited.xlsx", "Overall_Exit-List", existing_emp_ids=existing_emp_ids(db))
        assert parsed.summary["validRows"] == 1
        assert parsed.summary["invalidRows"] == 1
        result = commit_parsed(db, parsed, _Actor(), "exited.xlsx")
        assert result["inserted"] == 1
        assert result["updated"] == 0
        assert result["skipped"] == 1

        row = db.execute(select(ExitedEmployee).where(ExitedEmployee.emp_id == "F0687")).scalar_one()
        assert row.name == "Sandeep R"
        assert row.manager == "Manager A"
        assert row.end_date == date(2026, 9, 15)

        # Re-import same file: update, no duplicate, no delete.
        parsed2 = parse_workbook(content, "exited.xlsx", "Overall_Exit-List", existing_emp_ids=existing_emp_ids(db))
        assert parsed2.summary["existingRecords"] == 1
        result2 = commit_parsed(db, parsed2, _Actor(), "exited.xlsx")
        assert result2["inserted"] == 0
        assert result2["updated"] == 1
        after = db.execute(select(func.count()).select_from(ExitedEmployee)).scalar_one()
        assert after == before + 1

        # A record not present in a later import must remain.
        wb = Workbook()
        ws = wb.active
        ws.title = "Overall_Exit-List"
        ws.append(["S.No", "EMP ID", "Name", "Manager", "Current Project", "Role", "Official Email ID", "Designation", "Work Mode", "Work Location", "Start Date", "End date", "1st Latest LWD", "2nd Latest LWD", None, "Ops sheet", "Comments", "Ops Comments "])
        ws.append([1, "F9999", "Other Person", "M", "P", "Freelancer", "o@example.com", None, "WFH", datetime(2026, 1, 1), datetime(2026, 2, 1), "Notice", datetime(2026, 2, 1), None, None, None, None, None])
        buf = io.BytesIO(); wb.save(buf)
        parsed3 = parse_workbook(buf.getvalue(), "other.xlsx", "Overall_Exit-List", existing_emp_ids=existing_emp_ids(db))
        commit_parsed(db, parsed3, _Actor(), "other.xlsx")
        total = db.execute(select(func.count()).select_from(ExitedEmployee)).scalar_one()
        assert total == before + 2
        assert db.execute(select(func.count()).select_from(ExitedEmployee).where(ExitedEmployee.emp_id == "F0687")).scalar_one() == 1

        batches = db.execute(select(func.count()).select_from(ExitedEmployeeImportBatch).where(ExitedEmployeeImportBatch.imported_by == "tester@example.com")).scalar_one()
        assert batches >= 2
    finally:
        # Clean up only rows created by this test.
        db.execute(text("delete from exited_employee_import_batches where imported_by = 'tester@example.com'"))
        db.execute(text("delete from exited_employees where emp_id in ('F0687','F9999')"))
        db.commit()
        db.close()
