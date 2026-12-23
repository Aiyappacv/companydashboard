from __future__ import annotations

import io
import uuid
from datetime import date

import pytest
from openpyxl import Workbook
from sqlalchemy import select, text

from app.core.time import utcnow
from app.db.session import SessionLocal
from app.models import AuditLog, Employee, EmployeeProjectHistory, ImportBatch, ProjectAssignment
from app.models.enums import EmployeeLifecycle, ImportEntityType, ImportStatus
from app.services.employee_directory_import import (
    EXPECTED_HEADERS,
    build_directory_preview,
    commit_employee_directory,
    read_employee_directory_workbook,
    validate_employee_directory,
)


def _db_available() -> bool:
    try:
        db = SessionLocal()
        db.execute(text("select 1"))
        db.close()
        return True
    except Exception:
        return False


def _workbook(rows: list[list], mark_hc: list[list] | None = None) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Dashboard_Template"
    ws.append(EXPECTED_HEADERS)
    for row in rows:
        ws.append(row)
    mh = wb.create_sheet("Mark_HC_Split")
    mh.append(["Queue Name", "Project Name", "HC", "Allocated HC", "Start Date", "End Date", "Stage", "Comments"])
    for row in mark_hc or []:
        mh.append(row)
    pv = wb.create_sheet("Pivot")
    pv.append(["Project", "SAP Status", "Notice", "End Date", "Current Project"])
    buffer = io.BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


def _row(emp_id: str, name: str, project: str = "ZZZ Test Project") -> list:
    return [
        1,
        emp_id,
        name,
        "Manager A",
        project,
        "Permanent",
        f"{emp_id.lower()}@example.com",
        "Analyst",
        "Hybrid",
        "Bengaluru",
        date(2024, 1, 5),
        None,
        "Active",
        None,
        None,
        None,
        project,
        "Other Project",
        None,
        None,
        None,
        "English",
        "Ops note",
    ]


def test_dashboard_template_headers_and_normalization():
    content = _workbook([_row("31348", "Sanjay D G")])
    parsed = read_employee_directory_workbook(content)

    assert parsed is not None
    assert parsed["sheet"] == "Dashboard_Template"
    assert parsed["headers"] == EXPECTED_HEADERS
    assert len(EXPECTED_HEADERS) == 23

    validation = validate_employee_directory(parsed["rows"])
    assert validation["summary"]["totalRows"] == 1
    assert validation["summary"]["validRows"] == 1
    normalized = validation["rows"][0]["normalized"]
    assert normalized["source_employee_id"] == "31348"
    assert normalized["employment_category"] == "Permanent"
    assert normalized["sap_status"] == "Active"
    assert normalized["date_of_joining"] == "2024-01-05"
    assert normalized["project_slots"][0]["name"] == "ZZZ Test Project"
    assert normalized["project_slots"][1]["name"] == "Other Project"


def test_placeholder_values_are_preserved_as_missing_dates():
    row = _row("31349", "Placeholder Dates")
    row[10] = "-"
    row[12] = "-"
    row[13] = "-"
    parsed = read_employee_directory_workbook(_workbook([row]))
    assert parsed is not None
    normalized = validate_employee_directory(parsed["rows"])["rows"][0]["normalized"]
    assert normalized["date_of_joining"] is None
    assert normalized["sap_status"] is None
    assert normalized["first_lwd"] is None
    assert normalized["first_lwd_raw"] == "-"


def test_duplicate_emp_ids_are_errors_and_missing_ids_are_email_keyed():
    missing_both = _row("", "Missing Id")
    missing_both[6] = ""
    parsed = read_employee_directory_workbook(
        _workbook(
            [
                _row("31350", "Duplicate One"),
                _row("31350", "Duplicate Two"),
                _row("", "Missing Id"),
                missing_both,
            ]
        )
    )
    assert parsed is not None
    validation = validate_employee_directory(parsed["rows"])
    codes = {error["code"] for error in validation["errors"]}
    assert "duplicate_emp_id" in codes
    assert "missing_emp_id" in codes
    assert "required" in codes
    # Two duplicate rows are hard errors; the email-only row is reviewable;
    # the row missing both identifiers is a hard error.
    assert validation["summary"]["errorRows"] == 3
    assert validation["summary"]["reviewRows"] == 1
    assert validation["summary"]["missingEmpIdRows"] == 2


def test_lob_reconciliation_flags_workbook_variance():
    parsed = read_employee_directory_workbook(
        _workbook(
            [_row("31351", "One"), _row("31352", "Two")],
            mark_hc=[["LOB A", "ZZZ Test Project", 3, 2, None, None, "Active", ""]],
        )
    )
    assert parsed is not None
    db = SessionLocal()
    try:
        preview = build_directory_preview(db, parsed)
    finally:
        db.close()
    reconciliation = preview["lobReconciliation"]
    assert reconciliation["employeeTotal"] == 2
    assert reconciliation["workbookHcTotal"] == 3
    assert reconciliation["discrepancyCount"] == 1
    assert reconciliation["discrepancies"][0]["status"] == "mismatch"


@pytest.mark.skipif(not _db_available(), reason="PostgreSQL is not available")
def test_commit_is_append_only_and_does_not_overwrite_existing_records():
    suffix = uuid.uuid4().hex[:8].upper()
    emp_id = f"TEST-{suffix}"
    file_name = f"employee-directory-test-{suffix}.xlsx"
    row = _row(emp_id, "Directory Test Employee")
    row[12] = "Inactive"  # SAP status must not overwrite employment_status
    content = _workbook([row], mark_hc=[["LOB A", "ZZZ Test Project", 1, 1, None, None, "Active", ""]])
    parsed = read_employee_directory_workbook(content)
    assert parsed is not None

    db = SessionLocal()
    try:
        user_id = db.execute(
            text("select id from app_users where email = :email"),
            {"email": "ananya.rao@fallkm.tech"},
        ).scalar()
        if user_id is None:
            pytest.skip("Seed superuser is not present")

        preview = build_directory_preview(db, parsed)

        def _batch() -> ImportBatch:
            batch = ImportBatch(
                id=uuid.uuid4(),
                entity_type=ImportEntityType.EMPLOYEES,
                original_file_name=file_name,
                sheet_name="Dashboard_Template",
                header_row=1,
                column_mapping={},
                status=ImportStatus.VALIDATED,
                total_rows=1,
                valid_rows=1,
                uploaded_by_user_id=user_id,
                created_at=utcnow(),
                validated_at=utcnow(),
                summary={"importFormat": "dashboard_template"},
            )
            db.add(batch)
            db.flush()
            return batch

        first = commit_employee_directory(
            db, preview["rows"], _batch(), actor_user_id=user_id, actor_email="ananya.rao@fallkm.tech"
        )
        assert first["inserted"] == 1
        assert first["updated"] == 0
        assert first["skipped"] == 0

        employee = db.execute(
            select(Employee).where(Employee.source_employee_id == emp_id)
        ).scalar_one()
        assert employee.employee_code == emp_id
        assert employee.sap_status == "Inactive"
        assert employee.employment_status == EmployeeLifecycle.ACTIVE
        assert [(h.slot, h.project_name_snapshot) for h in employee.project_history] == [
            (1, "ZZZ Test Project"),
            (2, "Other Project"),
        ]

        # Second import of same row is a conflict (no overwrite): no duplicate insert, no update.
        second_preview = build_directory_preview(db, parsed)
        assert second_preview["summary"]["insertCandidates"] == 0
        assert second_preview["summary"]["updateCandidates"] == 0
        assert second_preview["summary"]["conflictRows"] == 1
        second = commit_employee_directory(
            db,
            second_preview["rows"],
            _batch(),
            actor_user_id=user_id,
            actor_email="ananya.rao@fallkm.tech",
        )
        assert second["inserted"] == 0
        assert second["updated"] == 0
        assert second["skipped"] == 1
        assert len(second["conflicts"]) == 1
        count = db.execute(
            select(Employee).where(Employee.source_employee_id == emp_id)
        ).scalars().all()
        assert len(count) == 1
        # Existing record was not overwritten.
        employee2 = db.execute(select(Employee).where(Employee.source_employee_id == emp_id)).scalar_one()
        assert employee2.full_name == "Directory Test Employee" 
    finally:
        try:
            employees = db.execute(
                select(Employee).where(Employee.source_employee_id == emp_id)
            ).scalars().all()
            employee_ids = [employee.id for employee in employees]
            if employee_ids:
                db.execute(
                    ProjectAssignment.__table__.delete().where(
                        ProjectAssignment.employee_id.in_(employee_ids)
                    )
                )
                db.execute(
                    EmployeeProjectHistory.__table__.delete().where(
                        EmployeeProjectHistory.employee_id.in_(employee_ids)
                    )
                )
            batches = db.execute(
                select(ImportBatch).where(ImportBatch.original_file_name == file_name)
            ).scalars().all()
            batch_ids = [str(batch.id) for batch in batches]
            if batch_ids:
                db.execute(
                    AuditLog.__table__.delete().where(
                        AuditLog.entity_type == "employee_directory",
                        AuditLog.entity_id.in_(batch_ids),
                    )
                )
            db.execute(
                Employee.__table__.delete().where(Employee.source_employee_id == emp_id)
            )
            db.execute(
                ImportBatch.__table__.delete().where(ImportBatch.original_file_name == file_name)
            )
            db.commit()
        except Exception:
            db.rollback()
        finally:
            db.close()


@pytest.mark.skipif(not _db_available(), reason="PostgreSQL is not available")
def test_email_keyed_rows_insert_then_conflict_without_overwrite():
    suffix = uuid.uuid4().hex[:8].upper()
    email = f"pytest.directory.{suffix.lower()}@example.com"
    file_name = f"employee-directory-email-{suffix}.xlsx"
    row = _row("", "Email Only Employee")
    row[6] = email  # EMP ID intentionally missing; email is the fallback key
    parsed = read_employee_directory_workbook(_workbook([row]))
    assert parsed is not None
    assert validate_employee_directory(parsed["rows"])["summary"]["errorRows"] == 0

    db = SessionLocal()
    try:
        user_id = db.execute(
            text("select id from app_users where email = :email"),
            {"email": "ananya.rao@fallkm.tech"},
        ).scalar()
        if user_id is None:
            pytest.skip("Seed superuser is not present")

        def _batch() -> ImportBatch:
            batch = ImportBatch(
                id=uuid.uuid4(),
                entity_type=ImportEntityType.EMPLOYEES,
                original_file_name=file_name,
                sheet_name="Dashboard_Template",
                header_row=1,
                column_mapping={},
                status=ImportStatus.VALIDATED,
                total_rows=1,
                valid_rows=1,
                uploaded_by_user_id=user_id,
                created_at=utcnow(),
                validated_at=utcnow(),
                summary={"importFormat": "dashboard_template"},
            )
            db.add(batch)
            db.flush()
            return batch

        preview = build_directory_preview(db, parsed)
        assert preview["summary"]["insertCandidates"] == 1
        first = commit_employee_directory(
            db, preview["rows"], _batch(), actor_user_id=user_id, actor_email="ananya.rao@fallkm.tech"
        )
        assert first["inserted"] == 1
        assert first["updated"] == 0

        employee = db.execute(select(Employee).where(Employee.email == email)).scalar_one()
        assert employee.source_employee_id is None
        assert employee.employee_code.startswith("E-")

        # Append-only: re-import is reported as conflict and skipped (no overwrite, no duplicate).
        second_preview = build_directory_preview(db, parsed)
        assert second_preview["summary"]["insertCandidates"] == 0
        assert second_preview["summary"]["updateCandidates"] == 0
        assert second_preview["summary"]["conflictRows"] == 1
        second = commit_employee_directory(
            db,
            second_preview["rows"],
            _batch(),
            actor_user_id=user_id,
            actor_email="ananya.rao@fallkm.tech",
        )
        assert second["inserted"] == 0
        assert second["updated"] == 0
        assert second["skipped"] == 1
        assert len(db.execute(select(Employee).where(Employee.email == email)).scalars().all()) == 1
    finally:
        try:
            employees = db.execute(select(Employee).where(Employee.email == email)).scalars().all()
            employee_ids = [employee.id for employee in employees]
            if employee_ids:
                db.execute(
                    ProjectAssignment.__table__.delete().where(
                        ProjectAssignment.employee_id.in_(employee_ids)
                    )
                )
                db.execute(
                    EmployeeProjectHistory.__table__.delete().where(
                        EmployeeProjectHistory.employee_id.in_(employee_ids)
                    )
                )
            batches = db.execute(
                select(ImportBatch).where(ImportBatch.original_file_name == file_name)
            ).scalars().all()
            batch_ids = [str(batch.id) for batch in batches]
            if batch_ids:
                db.execute(
                    AuditLog.__table__.delete().where(
                        AuditLog.entity_type == "employee_directory",
                        AuditLog.entity_id.in_(batch_ids),
                    )
                )
            db.execute(Employee.__table__.delete().where(Employee.email == email))
            db.execute(
                ImportBatch.__table__.delete().where(ImportBatch.original_file_name == file_name)
            )
            db.commit()
        except Exception:
            db.rollback()
        finally:
            db.close()


@pytest.mark.skipif(not _db_available(), reason="PostgreSQL is not available")
def test_location_reuse_case_whitespace_and_no_duplicates():
    suffix = uuid.uuid4().hex[:8].upper()
    file_name = f"employee-directory-loc-{suffix}.xlsx"
    loc_name = f"TestLoc_{suffix}"
    row = _row(f"LOC-{suffix}", "Location Reuse Employee", project="ZZZ Test Project")
    row[9] = f"  {loc_name.lower()}  "
    parsed = read_employee_directory_workbook(_workbook([row], mark_hc=[["LOB A", "ZZZ Test Project", 1, 1, None, None, "Active", ""]]))
    assert parsed is not None

    db = SessionLocal()
    try:
        user_id = db.execute(text("select id from app_users where email = :email"), {"email": "ananya.rao@fallkm.tech"}).scalar()
        if user_id is None:
            pytest.skip("Seed superuser is not present")

        from app.models import Location
        db.add(Location(name=loc_name))
        db.commit()
        existing_id = db.execute(text("select id from locations where lower(name)=lower(:n) order by id asc limit 1"), {"n": loc_name}).scalar()

        preview = build_directory_preview(db, parsed)
        batch = ImportBatch(
            id=uuid.uuid4(), entity_type=ImportEntityType.EMPLOYEES,
            original_file_name=file_name, sheet_name="Dashboard_Template", header_row=1,
            column_mapping={}, status=ImportStatus.VALIDATED, total_rows=1, valid_rows=1,
            uploaded_by_user_id=user_id, created_at=utcnow(), validated_at=utcnow(),
            summary={"importFormat": "dashboard_template"},
        )
        db.add(batch); db.flush()
        result = commit_employee_directory(db, preview["rows"], batch, actor_user_id=user_id, actor_email="ananya.rao@fallkm.tech")
        assert result["inserted"] == 1

        count = db.execute(text("select count(*) from locations where lower(trim(name))=lower(trim(:n))"), {"n": loc_name}).scalar()
        assert int(count or 0) == 1
        emp_loc = db.execute(text("select location_id from employees where source_employee_id = :c"), {"c": f"LOC-{suffix}"}).scalar()
        assert int(emp_loc) == int(existing_id)
    finally:
        db.rollback()
        db.execute(text("delete from audit_logs where entity_type='employee_directory' and entity_id in (select id::text from import_batches where original_file_name=:fn)"), {"fn": file_name})
        db.execute(text("delete from project_assignments where employee_id in (select id from employees where employee_code like :pfx)"), {"pfx": f"LOC-{suffix}%"})
        db.execute(text("delete from employee_project_history where employee_id in (select id from employees where employee_code like :pfx)"), {"pfx": f"LOC-{suffix}%"})
        db.execute(text("delete from employees where employee_code like :pfx"), {"pfx": f"LOC-{suffix}%"})
        db.execute(text("delete from import_row_errors where batch_id in (select id from import_batches where original_file_name = :fn)"), {"fn": file_name})
        db.execute(text("delete from import_rows where batch_id in (select id from import_batches where original_file_name = :fn)"), {"fn": file_name})
        db.execute(text("delete from import_batches where original_file_name = :fn"), {"fn": file_name})
        db.execute(text("delete from locations where lower(trim(name))=lower(trim(:n))"), {"n": loc_name})
        db.commit()
        db.close()


@pytest.mark.skipif(not _db_available(), reason="PostgreSQL is not available")
def test_location_created_when_missing_and_repeated_import_no_duplicate():
    suffix = uuid.uuid4().hex[:8].upper()
    file_name = f"employee-directory-locnew-{suffix}.xlsx"
    loc_name = f"NewCity_{suffix}"
    row = _row(f"NEWLOC-{suffix}", "New Location Employee", project="ZZZ Test Project")
    row[9] = loc_name
    content = _workbook([row], mark_hc=[["LOB A", "ZZZ Test Project", 1, 1, None, None, "Active", ""]])
    parsed = read_employee_directory_workbook(content)
    assert parsed is not None

    db = SessionLocal()
    try:
        user_id = db.execute(text("select id from app_users where email = :email"), {"email": "ananya.rao@fallkm.tech"}).scalar()
        if user_id is None:
            pytest.skip("Seed superuser is not present")
        before = int(db.execute(text("select count(*) from locations where lower(trim(name))=lower(trim(:n))"), {"n": loc_name}).scalar() or 0)
        assert before == 0

        for i in range(2):
            preview = build_directory_preview(db, parsed)
            batch = ImportBatch(
                id=uuid.uuid4(), entity_type=ImportEntityType.EMPLOYEES,
                original_file_name=f"{file_name}-{i}", sheet_name="Dashboard_Template", header_row=1,
                column_mapping={}, status=ImportStatus.VALIDATED, total_rows=1, valid_rows=1,
                uploaded_by_user_id=user_id, created_at=utcnow(), validated_at=utcnow(),
                summary={"importFormat": "dashboard_template"},
            )
            db.add(batch); db.flush()
            commit_employee_directory(db, preview["rows"], batch, actor_user_id=user_id, actor_email="ananya.rao@fallkm.tech")

        count = db.execute(text("select count(*) from locations where lower(trim(name))=lower(trim(:n))"), {"n": loc_name}).scalar()
        assert int(count or 0) == 1
    finally:
        db.rollback()
        db.execute(text("delete from audit_logs where entity_type='employee_directory' and entity_id in (select id::text from import_batches where original_file_name like :fn)"), {"fn": f"{file_name}%"})
        db.execute(text("delete from project_assignments where employee_id in (select id from employees where employee_code like :pfx)"), {"pfx": f"NEWLOC-{suffix}%"})
        db.execute(text("delete from employee_project_history where employee_id in (select id from employees where employee_code like :pfx)"), {"pfx": f"NEWLOC-{suffix}%"})
        db.execute(text("delete from employees where employee_code like :pfx"), {"pfx": f"NEWLOC-{suffix}%"})
        db.execute(text("delete from import_row_errors where batch_id in (select id from import_batches where original_file_name like :fn)"), {"fn": f"{file_name}%"})
        db.execute(text("delete from import_rows where batch_id in (select id from import_batches where original_file_name like :fn)"), {"fn": f"{file_name}%"})
        db.execute(text("delete from import_batches where original_file_name like :fn"), {"fn": f"{file_name}%"})
        db.execute(text("delete from locations where lower(trim(name))=lower(trim(:n))"), {"n": loc_name})
        db.commit()
        db.close()
