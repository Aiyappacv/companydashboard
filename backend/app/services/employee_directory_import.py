from __future__ import annotations

"""Employee directory import for the December 2026 Overall HC workbook.

The authoritative employee-level source is the ``Dashboard_Template`` sheet.
``Mark_HC_Split`` is used for LOB/project headcount reconciliation and
``Pivot`` is kept as a read-only reference. Pivot totals are never imported as
employees.
"""

import io
import re
import uuid
from collections import Counter, defaultdict
from datetime import date, datetime
from typing import Any

from openpyxl import load_workbook
import time
import logging


def _safe_load_workbook(content: bytes):
    try:
        return load_workbook(io.BytesIO(content), data_only=True)
    except TypeError as e:
        # Some workbooks contain pivot-cache extensions where Extension.uri is None.
        # openpyxl's descriptor rejects None; relax and retry once.
        if "Extension" in str(e) and "uri" in str(e):
            try:
                from openpyxl.descriptors.excel import Extension
                from openpyxl.descriptors.base import String
                if hasattr(Extension, "uri"):
                    Extension.uri = String(allow_none=True)
                return load_workbook(io.BytesIO(content), data_only=True)
            except Exception:
                pass
        raise
from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.core.time import utcnow
from app.models import (
    AppUser as _AppUser,
    AuditLog,
    Designation,
    Employee,
    EmployeeProjectHistory,
    ImportBatch,
    Location,
    Project,
    ProjectAssignment,
    ProjectHeadcountRow,
)
from app.models.enums import (
    AuditAction,
    EmployeeLifecycle,
    EmploymentType,
    ImportRowStatus,
    ImportStatus,
)
from app.services.employment import lifecycle_for_dates
from app.services.employment_movement_service import record_employee_movement
from app.services.workforce_dump_update import record_workforce_dump_update

DIRECTORY_SHEET = "Dashboard_Template"
MARK_HC_SHEET = "Mark_HC_Split"
PIVOT_SHEET = "Pivot"

EXPECTED_HEADERS = [
    "S.No",
    "EMP ID",
    "Name",
    "Manager",
    "Current Project",
    "Role",
    "Official Email ID",
    "Designation",
    "Work Mode",
    "Work Location",
    "Start Date",
    "End date",
    "SAP Status",
    "1st LWD",
    "2nd LWD",
    "3rd LWD",
    "Project 1",
    "Project 2",
    "Project 3",
    "Project 4",
    "Project 5",
    "Language",
    "Ops Comments",
]

HEADER_ALIASES = {
    "official id": "Official Email ID",
    "official email": "Official Email ID",
    "official email id ": "Official Email ID",
    "email": "Official Email ID",
    "end date": "End date",
    "end_date": "End date",
    "ops comments": "Ops Comments",
    "ops comments ": "Ops Comments",
    "ops_comment": "Ops Comments",
    "emp id ": "EMP ID",
    "employee id": "EMP ID",
    "employee code": "EMP ID",
    "current project ": "Current Project",
    "work location ": "Work Location",
    "start date ": "Start Date",
    "sap status ": "SAP Status",
    "tech language": "Tech Language",
    "technical language": "Tech Language",
    "technical languages": "Tech Language",
    "tech_language": "Tech Language",
}

PLACEHOLDER_VALUES = {"-", "na", "n/a", "none", "null", "nan"}

CATEGORY_MAP = {
    "permanent": ("FTE", "Permanent"),
    "freelancer": ("CONTRACT", "Freelancer"),
    "ongoing": ("OTHER", "Ongoing"),
    "internship": ("OTHER", "Internship"),
}


# ---------------------------------------------------------------------------
# Cell helpers
# ---------------------------------------------------------------------------


def _clean_text(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, str):
        text = value.strip()
        if not text or text.lower() in PLACEHOLDER_VALUES:
            return None
        return text
    if isinstance(value, bool):
        return "Yes" if value else "No"
    if isinstance(value, float):
        return str(int(value)) if value.is_integer() else str(value)
    return str(value).strip()


def _raw_text(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, str):
        text = value.strip()
        return text or None
    if isinstance(value, float):
        return str(int(value)) if value.is_integer() else str(value)
    return str(value)


def _employee_id(value: Any) -> str | None:
    """Preserve the workbook identifier exactly (never scientific notation)."""

    if value is None:
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        return str(int(value)) if value.is_integer() else format(value, "f").rstrip("0").rstrip(".")
    if isinstance(value, str):
        text = value.strip()
        if not text or text.lower() in {"-", "na", "n/a", "none", "null", "nan"}:
            return None
        # Excel sometimes writes integer identifiers as "31348.0".
        if re.fullmatch(r"\d+\.0+", text):
            return text.split(".")[0]
        return text
    return str(value).strip() or None


def _to_int(value: Any) -> int | None:
    if value is None:
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        return int(value) if value.is_integer() else None
    text = str(value).strip().replace(",", "")
    if not text or text.lower() in PLACEHOLDER_VALUES:
        return None
    try:
        return int(float(text))
    except (TypeError, ValueError):
        return None


def _parse_date(value: Any) -> tuple[date | None, str | None]:
    raw = _raw_text(value)
    if value is None:
        return None, None
    if isinstance(value, datetime):
        return value.date(), raw
    if isinstance(value, date):
        return value, raw
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        # Excel serial date fallback for workbooks not formatted as dates.
        try:
            from openpyxl.utils.datetime import from_excel

            parsed = from_excel(value)
            if isinstance(parsed, datetime):
                return parsed.date(), raw
            if isinstance(parsed, date):
                return parsed, raw
        except Exception:
            return None, raw
    text = (raw or "").strip()
    if not text or text.lower() in PLACEHOLDER_VALUES:
        return None, raw
    normalized = text.replace("T", " ").split("T")[0].strip()
    for fmt in (
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d",
        "%Y/%m/%d",
        "%d-%m-%Y",
        "%d/%m/%Y",
        "%m/%d/%Y",
        "%d-%b-%Y",
        "%d-%b-%y",
        "%d %b %Y",
        "%b %d, %Y",
        "%d.%m.%Y",
    ):
        try:
            return datetime.strptime(normalized, fmt).date(), raw
        except ValueError:
            continue
    return None, raw


def _norm_key(value: str | None) -> str:
    if not value:
        return ""
    return re.sub(r"[^a-z0-9]+", "", value.casefold())


def _norm_project_name(value: str | None) -> str:
    """Normalize project names for cross-sheet matching (trim + casefold + collapse space)."""
    if not value:
        return ""
    return re.sub(r"\s+", " ", value).strip().casefold()


def _mark_hc_project_lookup(mark_hc: dict | None) -> dict[str, dict[str, Any]]:
    lookup: dict[str, dict[str, Any]] = {}
    if not mark_hc:
        return lookup
    for row in mark_hc.get("rows", []) or []:
        name = _clean_text(row.get("project_name") or row.get("queue_name"))
        if not name:
            continue
        key = _norm_project_name(name)
        if not key or key in lookup:
            continue
        lookup[key] = {
            "project_name": name,
            "head_count": row.get("hc"),
            "start_date": _clean_text(row.get("start_date")),
            "end_date": _clean_text(row.get("end_date")),
            "stage": _clean_text(row.get("stage")),
            "action_needed": _clean_text(row.get("comments")),
            "source_row_number": row.get("source_row_number"),
        }
    return lookup


def _parse_iso_date(value: str | None):
    if not value:
        return None
    text = str(value).strip()
    if not text:
        return None
    try:
        return date.fromisoformat(text[:10])
    except Exception:
        pass
    for fmt in ("%d-%m-%Y", "%d/%m/%Y", "%m/%d/%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(text, fmt).date()
        except Exception:
            continue
    return None


def _upsert_project_headcount_rows_from_mark_hc(db: Session, mark_hc: dict | None, workbook_name: str | None) -> dict[str, int]:
    """Persist Mark_HC_Split project details so APIs can resolve employee project dates.

    Idempotent by normalized project name. Does not fabricate values.
    """
    lookup = _mark_hc_project_lookup(mark_hc)
    if not lookup:
        return {"inserted": 0, "updated": 0, "total": 0}

    existing = {
        row.project_name_normalized: row
        for row in db.execute(
            select(ProjectHeadcountRow).where(
                ProjectHeadcountRow.source_sheet.in_([MARK_HC_SHEET, "project_headcount"])
            )
        ).scalars().all()
    }
    inserted = updated = 0
    for key, item in lookup.items():
        row = existing.get(key)
        start_date = _parse_iso_date(item.get("start_date"))
        end_date = _parse_iso_date(item.get("end_date"))
        hc = item.get("head_count")
        try:
            hc_val = int(hc) if hc is not None and str(hc).strip() != "" else None
        except Exception:
            hc_val = None
        if row is None:
            row = ProjectHeadcountRow(
                id=uuid.uuid4(),
                project_name=item["project_name"],
                project_name_normalized=key,
                head_count=hc_val,
                start_date=start_date,
                end_date=end_date,
                stage=item.get("stage"),
                action_needed=item.get("action_needed"),
                source_workbook=workbook_name,
                source_sheet=MARK_HC_SHEET,
                source_row_number=item.get("source_row_number"),
                action_needed_is_manual=False,
            )
            db.add(row)
            existing[key] = row
            inserted += 1
        else:
            row.project_name = item["project_name"]
            row.head_count = hc_val
            row.start_date = start_date
            row.end_date = end_date
            row.stage = item.get("stage")
            if not row.action_needed_is_manual:
                row.action_needed = item.get("action_needed")
            row.source_workbook = workbook_name or row.source_workbook
            row.source_sheet = MARK_HC_SHEET
            row.source_row_number = item.get("source_row_number")
            row.updated_at = utcnow()
            updated += 1
    return {"inserted": inserted, "updated": updated, "total": len(lookup)}


def _normalize_header(value: Any) -> str:
    text = "" if value is None else str(value).strip()
    return HEADER_ALIASES.get(text.casefold(), text)


# ---------------------------------------------------------------------------
# Workbook readers
# ---------------------------------------------------------------------------


def _find_sheet(wb, name: str):
    target = name.casefold()
    for sheet in wb.worksheets:
        if sheet.title.strip().casefold() == target:
            return sheet
    for sheet in wb.worksheets:
        if target in sheet.title.strip().casefold():
            return sheet
    return None


def _find_header_row(ws, required: tuple[str, ...], max_scan: int = 12) -> tuple[int, list[str]]:
    for idx, row in enumerate(ws.iter_rows(min_row=1, max_row=max_scan, values_only=True), start=1):
        headers = [_normalize_header(cell) for cell in row]
        present = {h.casefold() for h in headers if h}
        if all(item.casefold() in present for item in required):
            return idx, headers
    return 0, []


def _rows_after_header(ws, header_row: int, headers: list[str]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for row_number, values in enumerate(ws.iter_rows(min_row=header_row + 1, values_only=True), start=header_row + 1):
        record: dict[str, Any] = {}
        all_empty = True
        for index, header in enumerate(headers):
            if not header:
                continue
            value = values[index] if index < len(values) else None
            if value is not None and not (isinstance(value, str) and not value.strip()):
                all_empty = False
            record[header] = value
        if all_empty:
            continue
        record["_row"] = row_number
        rows.append(record)
    return rows


def read_mark_hc_split(wb) -> dict | None:
    ws = _find_sheet(wb, MARK_HC_SHEET)
    if ws is None:
        return None
    header_row, headers = _find_header_row(ws, ("Project Name", "HC"))
    if not header_row:
        header_row, headers = _find_header_row(ws, ("Queue Name", "Allocated HC"))
    if not header_row:
        header_row, headers = _find_header_row(ws, ("Queue Name", "HC"))
    if not header_row:
        return {"sheet": ws.title, "headers": [], "rows": [], "queue_rows": []}

    def column(name: str) -> int | None:
        for index, header in enumerate(headers):
            if header and header.strip().casefold() == name.casefold():
                return index + 1
        return None

    def is_total(value: str | None) -> bool:
        return bool(value) and value.strip().casefold() in {"grand total", "total", "sub total", "subtotal"}

    project_col = column("Project Name")
    hc_col = column("HC")
    queue_col = column("Queue Name")
    allocated_col = column("Allocated HC")
    start_col = column("Start Date")
    end_col = column("End Date")
    stage_col = column("Stage")
    comments_col = column("Comments")

    def cell(row_number: int, col: int | None):
        return ws.cell(row=row_number, column=col).value if col else None

    # The sheet contains two side-by-side blocks: Queue/Allocated HC and
    # Project/HC. Read them independently so rows cannot cross-contaminate.
    queue_rows: list[dict[str, Any]] = []
    allocated_by_name: dict[str, int | None] = {}
    if queue_col and allocated_col:
        for row_number in range(header_row + 1, ws.max_row + 1):
            name = _clean_text(cell(row_number, queue_col))
            if not name or is_total(name):
                continue
            key = _norm_key(name)
            if not key:
                continue
            allocated = _to_int(cell(row_number, allocated_col))
            allocated_by_name[key] = allocated
            queue_rows.append(
                {
                    "queue_name": name,
                    "allocated_hc": allocated,
                    "source_row_number": row_number,
                }
            )

    rows: list[dict[str, Any]] = []
    seen: set[str] = set()
    if project_col:
        for row_number in range(header_row + 1, ws.max_row + 1):
            name = _clean_text(cell(row_number, project_col))
            if not name or is_total(name):
                continue
            key = _norm_key(name)
            if not key or key in seen:
                continue
            seen.add(key)
            rows.append(
                {
                    "queue_name": None,
                    "allocated_hc": allocated_by_name.get(key),
                    "project_name": name,
                    "hc": _to_int(cell(row_number, hc_col)),
                    "start_date": _clean_text(cell(row_number, start_col)),
                    "end_date": _clean_text(cell(row_number, end_col)),
                    "stage": _clean_text(cell(row_number, stage_col)),
                    "comments": _clean_text(cell(row_number, comments_col)),
                    "source_row_number": row_number,
                }
            )
    if not rows:
        for row in queue_rows:
            rows.append(
                {
                    **row,
                    "project_name": row["queue_name"],
                    "hc": None,
                    "start_date": None,
                    "end_date": None,
                    "stage": None,
                    "comments": None,
                }
            )
    return {"sheet": ws.title, "headers": headers, "rows": rows, "queue_rows": queue_rows}


def read_pivot_reference(wb) -> dict | None:
    ws = _find_sheet(wb, PIVOT_SHEET)
    if ws is None:
        return None
    max_col = ws.max_column or 1
    first_row = next(ws.iter_rows(min_row=1, max_row=1), None)
    if first_row is None:
        return {"sheet": ws.title, "headers": [], "rows": [], "columnCount": max_col}
    headers = [
        str(cell.value).strip() if cell.value is not None else f"Column {index + 1}"
        for index, cell in enumerate(first_row)
    ]
    rows = []
    for values in ws.iter_rows(min_row=2, values_only=True):
        if not any(v is not None and not (isinstance(v, str) and not v.strip()) for v in values):
            continue
        record = {}
        for index, header in enumerate(headers):
            record[header] = _clean_text(values[index] if index < len(values) else None)
        rows.append(record)
    # Do not cap the reference; it is only returned to the admin preview.
    return {"sheet": ws.title, "headers": headers, "rows": rows, "columnCount": max_col}


def read_employee_directory_workbook(content: bytes) -> dict | None:
    """Return parsed workbook data when ``Dashboard_Template`` is present."""

    try:
        wb = _safe_load_workbook(content)
    except Exception:
        return None
    ws = _find_sheet(wb, DIRECTORY_SHEET)
    if ws is None:
        return None
    header_row, headers = _find_header_row(ws, ("EMP ID", "Name"))
    if not header_row:
        return None
    rows = _rows_after_header(ws, header_row, headers)
    return {
        "format": "dashboard_template",
        "sheet": ws.title,
        "headerRow": header_row,
        "headers": headers,
        "expected": EXPECTED_HEADERS,
        "rows": rows,
        "mark_hc": read_mark_hc_split(wb),
        "pivot": read_pivot_reference(wb),
        "sheets": wb.sheetnames,
    }


# ---------------------------------------------------------------------------
# Validation / normalization
# ---------------------------------------------------------------------------


def _normalized_row(record: dict[str, Any]) -> dict[str, Any]:
    emp_id = _employee_id(record.get("EMP ID"))
    official_email = _clean_text(record.get("Official Email ID"))
    joined_on, joined_raw = _parse_date(record.get("Start Date"))
    end_on, end_raw = _parse_date(record.get("End date"))
    first_lwd, first_raw = _parse_date(record.get("1st LWD"))
    second_lwd, second_raw = _parse_date(record.get("2nd LWD"))
    third_lwd, third_raw = _parse_date(record.get("3rd LWD"))
    slots = []
    for slot in range(1, 6):
        name = _clean_text(record.get(f"Project {slot}"))
        slots.append({"slot": slot, "name": name, "raw": _raw_text(record.get(f"Project {slot}"))})
    return {
        "source_sno": _to_int(record.get("S.No")),
        "source_employee_id": emp_id,
        "employee_name": _clean_text(record.get("Name")),
        "manager_name": _clean_text(record.get("Manager")),
        "current_project": _clean_text(record.get("Current Project")),
        "employment_category": _clean_text(record.get("Role")),
        "official_email": official_email.lower() if official_email else None,
        "designation_name": _clean_text(record.get("Designation")),
        "work_mode": _clean_text(record.get("Work Mode")),
        "work_location": _clean_text(record.get("Work Location")),
        "date_of_joining": joined_on.isoformat() if joined_on else None,
        "date_of_joining_raw": joined_raw,
        "employment_end_date": end_on.isoformat() if end_on else None,
        "employment_end_date_raw": end_raw,
        "sap_status": _clean_text(record.get("SAP Status")),
        "first_lwd": first_lwd.isoformat() if first_lwd else None,
        "second_lwd": second_lwd.isoformat() if second_lwd else None,
        "third_lwd": third_lwd.isoformat() if third_lwd else None,
        "first_lwd_raw": first_raw,
        "second_lwd_raw": second_raw,
        "third_lwd_raw": third_raw,
        "project_slots": slots,
        "language": _clean_text(record.get("Language")),
        "tech_language": _clean_text(record.get("Tech Language")),
        "ops_comments": _clean_text(record.get("Ops Comments")),
        "source_row_number": record.get("_row"),
    }


_DATE_FIELDS = (
    ("Start Date", "date_of_joining", "date_of_joining_raw"),
    ("End date", "employment_end_date", "employment_end_date_raw"),
    ("1st LWD", "first_lwd", "first_lwd_raw"),
    ("2nd LWD", "second_lwd", "second_lwd_raw"),
    ("3rd LWD", "third_lwd", "third_lwd_raw"),
)


def validate_employee_directory(rows: list[dict[str, Any]]) -> dict:
    emp_counts = Counter(
        emp for emp in (_employee_id(row.get("EMP ID")) for row in rows) if emp is not None
    )
    email_counts = Counter(
        email.lower()
        for email in (_clean_text(row.get("Official Email ID")) for row in rows)
        if email is not None
    )

    preview_rows: list[dict[str, Any]] = []
    errors: list[dict[str, Any]] = []
    valid = invalid = review = 0

    for record in rows:
        row_number = int(record.get("_row") or 0)
        row_errors: list[tuple[str, str, str]] = []
        row_warnings: list[tuple[str, str, str]] = []
        normalized = _normalized_row(record)

        name = normalized["employee_name"]
        emp_id = normalized["source_employee_id"]
        email = normalized["official_email"]
        role = normalized["employment_category"]

        if not name:
            row_errors.append(("Name", "required", "Name is required"))
        if not emp_id:
            if not email or "@" not in email:
                row_errors.append(
                    ("EMP ID", "required", "EMP ID is required when Official Email ID is also missing")
                )
            else:
                row_warnings.append(
                    (
                        "EMP ID",
                        "missing_emp_id",
                        "EMP ID is blank; record will be keyed by Official Email ID and flagged for review",
                    )
                )
        elif emp_counts.get(emp_id, 0) > 1:
            row_errors.append(
                ("EMP ID", "duplicate_emp_id", f"Duplicate EMP ID '{emp_id}' in workbook")
            )
        if not email or "@" not in email:
            row_errors.append(("Official Email ID", "invalid_email", "A valid Official Email ID is required"))
        elif email_counts.get(email, 0) > 1:
            row_errors.append(
                ("Official Email ID", "duplicate_official_id", f"Duplicate Official Email ID '{email}' appears multiple times in the uploaded file")
            )

        if not role:
            row_warnings.append(("Role", "missing_role", "Role is blank; employment category will not be inferred"))
        elif role.strip().casefold() not in CATEGORY_MAP:
            row_warnings.append(("Role", "unknown_role", f"Role '{role}' is not one of Permanent/Freelancer/Ongoing/Internship"))

        if not normalized["designation_name"]:
            row_warnings.append(("Designation", "missing_designation", "Designation is blank"))
        if not normalized["work_location"]:
            row_warnings.append(("Work Location", "missing_location", "Work Location is blank"))
        if not normalized["work_mode"]:
            row_warnings.append(("Work Mode", "missing_work_mode", "Work Mode is blank"))
        if not normalized["current_project"]:
            row_warnings.append(("Current Project", "missing_current_project", "Current Project is blank"))

        for header, parsed_key, raw_key in _DATE_FIELDS:
            raw = normalized.get(raw_key)
            if raw and raw.strip().lower() not in PLACEHOLDER_VALUES and not normalized.get(parsed_key):
                row_warnings.append((header, "unparsed_date", f"{header} value '{raw}' preserved as text; no date parsed"))

        for slot in normalized["project_slots"]:
            if slot["raw"] and not slot["name"]:
                row_warnings.append(
                    (f"Project {slot['slot']}", "blank_project", f"Project {slot['slot']} is blank and will not replace an existing value")
                )

        reasons = [message for _, _, message in row_errors + row_warnings]
        normalized["needs_review"] = bool(row_warnings)
        normalized["review_reason"] = "; ".join(reasons) if reasons else None

        status = "error" if row_errors else ("review" if row_warnings else "valid")
        if status == "valid":
            valid += 1
        elif status == "error":
            invalid += 1
        else:
            review += 1

        for column, code, message in row_errors:
            errors.append({"row": row_number, "column": column, "code": code, "message": message, "severity": "error"})
        for column, code, message in row_warnings:
            errors.append({"row": row_number, "column": column, "code": code, "message": message, "severity": "warning"})

        preview_rows.append(
            {
                "rowNumber": row_number,
                "status": status,
                "errors": [e for e in errors if e["row"] == row_number and e["severity"] == "error"],
                "warnings": [e for e in errors if e["row"] == row_number and e["severity"] == "warning"],
                "raw": {key: _raw_text(value) for key, value in record.items() if key != "_row"},
                "normalized": normalized,
            }
        )

    duplicate_email_ids = sorted({email for email, count in email_counts.items() if count > 1})
    summary = {
        "totalRows": len(rows),
        "validRows": valid,
        "errorRows": invalid,
        "reviewRows": review,
        "duplicateEmpIdRows": sum(1 for row in preview_rows if any(w["code"] == "duplicate_emp_id" for w in row["warnings"] + row["errors"])),
        "missingEmpIdRows": sum(
            1 for row in preview_rows if not (row["normalized"].get("source_employee_id") or "").strip()
        ),
        "duplicateOfficialIdRows": sum(1 for row in preview_rows if any(w["code"] == "duplicate_official_id" for w in row["warnings"] + row["errors"])),
        "duplicateEmailIds": duplicate_email_ids,
        "uniqueOfficialIds": len(email_counts),
        "uniqueEmpIds": len(emp_counts),
    }
    return {
        "summary": summary,
        "rows": preview_rows,
        "errors": errors,
        "empIdCounts": emp_counts,
        "officialIdCounts": email_counts,
    }


# ---------------------------------------------------------------------------
# Database-aware preview and reconciliation
# ---------------------------------------------------------------------------


def _project_lookup(db: Session) -> dict[str, Project]:
    projects = db.execute(select(Project).where(Project.deleted_at.is_(None))).scalars().all()
    lookup: dict[str, Project] = {}
    for project in projects:
        for value in (project.name, project.project_code, project.legacy_id):
            key = _norm_key(value)
            if key:
                lookup.setdefault(key, project)
    return lookup


def _resolve_project(name: str | None, lookup: dict[str, Project]) -> Project | None:
    key = _norm_key(name)
    if not key:
        return None
    if key in lookup:
        return lookup[key]
    # Conservative containment match for workbook labels such as
    # "[HD] Textract ..." versus "Textract- Annotation".
    candidates = [
        project
        for lookup_key, project in lookup.items()
        if len(lookup_key) >= 6 and (lookup_key in key or key in lookup_key)
    ]
    if len({str(project.id) for project in candidates}) == 1:
        return candidates[0]
    return None


def _designation_names(db: Session) -> dict[str, str]:
    return {row.name.strip().casefold(): row.name for row in db.execute(select(Designation)).scalars().all()}


def _location_names(db: Session) -> dict[str, str]:
    return {row.name.strip().casefold(): row.name for row in db.execute(select(Location)).scalars().all()}


def build_lob_reconciliation(directory_rows: list[dict[str, Any]], mark_hc: dict | None) -> dict:
    employee_counts: Counter[str] = Counter()
    display: dict[str, str] = {}
    for row in directory_rows:
        normalized = row.get("normalized") or _normalized_row(row)
        project = normalized.get("current_project")
        if not project:
            continue
        key = _norm_project_name(project)
        if not key:
            continue
        employee_counts[key] += 1
        display.setdefault(key, project)

    workbook_hc: Counter[str] = Counter()
    workbook_allocated: Counter[str] = Counter()
    allocated_total: int | None = None
    if mark_hc:
        for row in mark_hc.get("rows", []):
            name = row.get("project_name") or row.get("queue_name")
            if not name:
                continue
            key = _norm_project_name(name)
            display.setdefault(key, name)
            if row.get("hc") is not None:
                workbook_hc[key] += int(row["hc"])
            if row.get("allocated_hc") is not None:
                workbook_allocated[key] += int(row["allocated_hc"])
        queue_rows = mark_hc.get("queue_rows") or []
        if queue_rows:
            allocated_total = sum(
                int(row["allocated_hc"])
                for row in queue_rows
                if row.get("allocated_hc") is not None
            )

    items = []
    for key in sorted(set(employee_counts) | set(workbook_hc) | set(workbook_allocated)):
        employees = employee_counts.get(key, 0)
        hc = workbook_hc.get(key, 0)
        allocated = workbook_allocated.get(key, 0)
        variance = employees - hc if hc else None
        status = "match"
        if hc and employees != hc:
            status = "mismatch"
        elif not hc and employees:
            status = "missing_workbook_hc"
        elif hc and not employees:
            status = "no_employee_assignments"
        items.append(
            {
                "project": display.get(key, key),
                "employeeCount": employees,
                "workbookHc": hc,
                "workbookAllocatedHc": allocated,
                "variance": variance,
                "status": status,
            }
        )

    discrepancies = [item for item in items if item["status"] != "match"]
    return {
        "items": items,
        "discrepancies": discrepancies,
        "employeeTotal": sum(employee_counts.values()),
        "workbookHcTotal": sum(workbook_hc.values()),
        "workbookAllocatedTotal": allocated_total
        if allocated_total is not None
        else sum(workbook_allocated.values()),
        "projectCount": len(items),
        "discrepancyCount": len(discrepancies),
    }


def build_project_match_validation(rows: list[dict[str, Any]], mark_hc: dict | None) -> dict:
    lookup = _mark_hc_project_lookup(mark_hc)
    matched = 0
    unmatched: list[dict[str, Any]] = []
    seen: set[str] = set()
    for row in rows:
        normalized = row.get("normalized") or _normalized_row(row)
        project = normalized.get("current_project")
        if not project:
            continue
        key = _norm_project_name(project)
        if not key or key in seen:
            continue
        seen.add(key)
        if key in lookup:
            matched += 1
        else:
            unmatched.append({
                "projectName": project,
                "employeeCount": 0,
            })
    # count employees per unmatched project
    counts: Counter[str] = Counter()
    for row in rows:
        normalized = row.get("normalized") or _normalized_row(row)
        project = normalized.get("current_project")
        key = _norm_project_name(project)
        if project and key and key not in lookup:
            counts[project] += 1
    unmatched_rows = [
        {"projectName": name, "employeeCount": count}
        for name, count in sorted(counts.items(), key=lambda x: (-x[1], x[0].lower()))
    ]
    return {
        "projectRecordsInMarkHcSplit": len(lookup),
        "employeeProjectRefs": len(seen),
        "matchedProjectRefs": matched,
        "unmatchedProjectRefs": len(seen) - matched,
        "unmatchedProjects": unmatched_rows,
    }


def build_directory_preview(db: Session, workbook: dict) -> dict:
    validation = validate_employee_directory(workbook["rows"])
    rows = validation["rows"]
    project_lookup = _project_lookup(db)
    designations = _designation_names(db)
    locations = _location_names(db)

    emp_ids = [row["normalized"].get("source_employee_id") for row in rows if row["normalized"].get("source_employee_id")]
    emails = [row["normalized"].get("official_email") for row in rows if row["normalized"].get("official_email")]
    existing_by_emp: dict[str, Employee] = {}
    existing_by_email: dict[str, Employee] = {}
    if emp_ids:
        for employee in db.execute(
            select(Employee).where(Employee.source_employee_id.in_(emp_ids), Employee.deleted_at.is_(None))
        ).scalars().all():
            if employee.source_employee_id:
                existing_by_emp[employee.source_employee_id] = employee
    if emails:
        for employee in db.execute(
            select(Employee).where(Employee.email.in_(emails), Employee.deleted_at.is_(None))
        ).scalars().all():
            existing_by_email[employee.email.lower()] = employee

    insert_candidates = update_candidates = skipped_candidates = 0
    lookup_summary = {"newDesignations": set(), "newLocations": set(), "unresolvedProjects": set()}
    duplicate_email_details: list[dict[str, Any]] = []
    seen_db_duplicate_rows: set[tuple[int, str]] = set()

    for row in rows:
        normalized = row["normalized"]
        emp_id = normalized.get("source_employee_id")
        email = (normalized.get("official_email") or "").strip().lower() or None
        existing = existing_by_emp.get(emp_id) if emp_id else None
        matched_by = "emp_id" if existing is not None else None
        if existing is None and email:
            existing = existing_by_email.get(email)
            if existing is not None:
                matched_by = "email"
        normalized["_existingEmployeeCode"] = existing.employee_code if existing else None
        normalized["_matchedBy"] = matched_by

        # Duplicate email check against DB (different employee).
        existing_email_owner = existing_by_email.get(email) if email else None
        if email and existing_email_owner:
            same_person = bool(existing and str(existing.id) == str(existing_email_owner.id))
            # If same record (matched by EMP ID and email belongs to same record), not a duplicate-email problem.
            # If email belongs to another DB employee, flag as duplicate email.
            if not same_person:
                detail_key = (int(row.get("rowNumber") or 0), email)
                if detail_key not in seen_db_duplicate_rows:
                    seen_db_duplicate_rows.add(detail_key)
                    duplicate_email_details.append({
                        "email": email,
                        "employeeName": normalized.get("employee_name") or "",
                        "empId": emp_id or "",
                        "rowNumber": row.get("rowNumber"),
                        "duplicateSource": "Existing database",
                        "existingEmployeeCode": existing_email_owner.employee_code,
                        "existingEmployeeName": existing_email_owner.full_name,
                        "message": f"Email '{email}' already exists in the employee database ({existing_email_owner.employee_code} - {existing_email_owner.full_name}).",
                    })
                row.setdefault("errors" if not existing else "warnings", []).append({
                    "column": "Official Email ID",
                    "code": "duplicate_email_database",
                    "message": f"Official Email ID '{email}' already exists in the employee database ({existing_email_owner.employee_code} - {existing_email_owner.full_name}).",
                    "severity": "error" if not existing else "warning",
                })
                row["status"] = "error" if not existing else "review"
                normalized["needs_review"] = True
                normalized["review_reason"] = ((normalized.get("review_reason") or "") + f"; duplicate official email exists in database ({existing_email_owner.employee_code})").strip("; ")
                if not existing:
                    normalized["_action"] = "skip"
                    skipped_candidates += 1
                    # Skip the normal action assignment below.
                    # Add lookup tracking still needed.
                    designation = normalized.get("designation_name")
                    if designation and designation.strip().casefold() not in designations:
                        lookup_summary["newDesignations"].add(designation)
                    location = normalized.get("work_location")
                    if location and location.strip().casefold() not in locations:
                        lookup_summary["newLocations"].add(location)
                    project_name = normalized.get("current_project")
                    continue

        # In-file duplicate email details for popup.
        if email and any(w.get("code") == "duplicate_official_id" for w in (row.get("errors") or []) + (row.get("warnings") or [])):
            duplicate_email_details.append({
                "email": email,
                "employeeName": normalized.get("employee_name") or "",
                "empId": emp_id or "",
                "rowNumber": row.get("rowNumber"),
                "duplicateSource": "Duplicate in uploaded file",
                "message": f"Email '{email}' is repeated in the uploaded file (row {row.get('rowNumber')}).",
            })

        if row["status"] == "error":
            normalized["_action"] = "skip"
            skipped_candidates += 1
        elif existing:
            # No overwriting: existing EMP ID/email match is a conflict (skipped). No duplicates created.
            normalized["_action"] = "conflict"
            row["status"] = "review"
            row.setdefault("warnings", []).append({
                "column": "EMP ID/Official Email ID",
                "code": "conflict_existing_employee",
                "message": f"Existing employee {existing.employee_code} matches this row (matched by {'EMP ID' if matched_by == 'emp_id' else 'official email'}). No overwrite; row will be skipped unless conflict resolution is selected.",
                "severity": "warning",
            })
            normalized["needs_review"] = True
            normalized["review_reason"] = ((normalized.get("review_reason") or "") + "; conflicts with existing employee record (no overwrite)").strip("; ")
            skipped_candidates += 1
        else:
            normalized["_action"] = "insert"
            insert_candidates += 1

        designation = normalized.get("designation_name")
        if designation and designation.strip().casefold() not in designations:
            lookup_summary["newDesignations"].add(designation)
        location = normalized.get("work_location")
        if location and location.strip().casefold() not in locations:
            lookup_summary["newLocations"].add(location)
        project_name = normalized.get("current_project")
        mark_hc_lookup = _mark_hc_project_lookup(workbook.get("mark_hc"))
        if project_name:
            key = _norm_project_name(project_name)
            if key and key not in mark_hc_lookup:
                row.setdefault("warnings", []).append({
                    "column": "Current Project",
                    "code": "project_not_matched_mark_hc",
                    "message": f"Current Project '{project_name}' was not matched to Mark_HC_Split.Project Name (normalized). Project start/end dates will show '—'.",
                    "severity": "warning",
                })
                normalized["needs_review"] = True
                normalized["review_reason"] = ((normalized.get("review_reason") or "") + "; current project not matched in Mark_HC_Split").strip("; ")
                if row.get("status") == "valid":
                    row["status"] = "review"
            if _resolve_project(project_name, project_lookup) is None:
                lookup_summary["unresolvedProjects"].add(project_name)
        for slot in normalized.get("project_slots", []):
            name = slot.get("name")
            if name and _resolve_project(name, project_lookup) is None:
                lookup_summary["unresolvedProjects"].add(name)

    conflict_rows = sum(1 for row in rows if (row.get("normalized") or {}).get("_action") == "conflict")
    # Recompute counts from final row statuses (DB duplicate checks may have changed them).
    error_rows_count = sum(1 for row in rows if row.get("status") == "error")
    review_rows_count = sum(1 for row in rows if row.get("status") == "review")
    # rows ready to import = rows the commit flow will actually insert (action insert and not error)
    ready_rows_count = sum(1 for row in rows if (row.get("normalized") or {}).get("_action") == "insert" and row.get("status") != "error")
    # "validRows" = importable rows (no blocking errors). Warning-only rows are importable.
    valid_rows_count = sum(1 for row in rows if row.get("status") != "error" and (row.get("normalized") or {}).get("_action") == "insert")
    warning_rows_count = sum(
        1 for row in rows
        if row.get("status") != "error" and len(row.get("warnings") or []) > 0
    )
    summary = dict(validation["summary"])
    summary["validRows"] = valid_rows_count
    summary["warningRows"] = warning_rows_count
    summary["reviewRows"] = review_rows_count
    summary["errorRows"] = error_rows_count
    summary["duplicateEmailRows"] = sum(
        1 for row in rows
        if any(issue.get("code") in {"duplicate_official_id", "duplicate_email_database"} for issue in (row.get("errors") or []) + (row.get("warnings") or []))
    )
    summary["rowsReadyToImport"] = ready_rows_count
    summary["rowsSkippedOrNeedsCorrection"] = summary["totalRows"] - ready_rows_count
    summary["blockingErrorRows"] = error_rows_count
    summary.update(
        {
            "insertCandidates": insert_candidates,
            "updateCandidates": update_candidates,
            "skippedCandidates": skipped_candidates,
            "conflictRows": conflict_rows,
        }
    )
    project_match = build_project_match_validation(rows, workbook.get("mark_hc"))
    summary["matchedProjectRefs"] = project_match["matchedProjectRefs"]
    summary["unmatchedProjectRefs"] = project_match["unmatchedProjectRefs"]
    reconciliation = {
        "totalRows": summary["totalRows"],
        "validRows": summary["validRows"],
        "reviewRows": summary["reviewRows"],
        "errorRows": summary["errorRows"],
        "insertCandidates": insert_candidates,
        "updateCandidates": update_candidates,
        "skippedCandidates": skipped_candidates,
        "conflictRows": conflict_rows,
        "uniqueEmpIds": summary["uniqueEmpIds"],
        "duplicateEmpIdRows": summary["duplicateEmpIdRows"],
        "missingEmpIdRows": summary["missingEmpIdRows"],
        "duplicateOfficialIdRows": summary["duplicateOfficialIdRows"],
        "duplicateEmailRows": summary["duplicateEmailRows"],
        "rowsReadyToImport": summary["rowsReadyToImport"],
        "matchedProjectRefs": project_match["matchedProjectRefs"],
        "unmatchedProjectRefs": project_match["unmatchedProjectRefs"],
        "projectRecordsInMarkHcSplit": project_match["projectRecordsInMarkHcSplit"],
    }
    # Dedupe details for stable UI rendering.
    deduped_details: list[dict[str, Any]] = []
    seen_detail_keys: set[tuple[Any, ...]] = set()
    for d in duplicate_email_details:
        key = (d.get("email"), d.get("rowNumber"), d.get("duplicateSource"), d.get("existingEmployeeCode"))
        if key in seen_detail_keys:
            continue
        seen_detail_keys.add(key)
        deduped_details.append(d)
    return {
        "importFormat": "dashboard_template",
        "sheet": workbook["sheet"],
        "headers": workbook["headers"],
        "expectedHeaders": workbook["expected"],
        "missingHeaders": [header for header in workbook["expected"] if header not in workbook["headers"]],
        "extraHeaders": [header for header in workbook["headers"] if header and header not in workbook["expected"]],
        "summary": summary,
        "reconciliation": reconciliation,
        "projectMatch": project_match,
        "lobReconciliation": build_lob_reconciliation(rows, workbook.get("mark_hc")),
        "markHcSplit": workbook.get("mark_hc"),
        "pivot": workbook.get("pivot"),
        "lookups": {
            "newDesignations": sorted(lookup_summary["newDesignations"]),
            "newLocations": sorted(lookup_summary["newLocations"]),
            "unresolvedProjects": sorted(lookup_summary["unresolvedProjects"]),
        },
        "duplicateEmailDetails": deduped_details,
        "rows": rows,
        "errors": validation["errors"],
    }


# ---------------------------------------------------------------------------
# Commit
# ---------------------------------------------------------------------------


def _employment_type(role: str | None) -> EmploymentType | None:
    if not role:
        return None
    mapped = CATEGORY_MAP.get(role.strip().casefold())
    if not mapped:
        return None
    return EmploymentType(mapped[0])


def _norm_lookup_name(name: str | None) -> str:
    return " ".join((name or "").strip().split()).casefold()


class _ReferenceResolver:
    """Bulk-prefetched, per-import reference resolver.

    Avoids per-row SELECT/INSERT/flush patterns that can hold locks and hit
    statement timeouts under production load. Never assigns manual IDs (the DB
    owns SERIAL/identity sequences) and never deletes/renames existing rows.
    """

    @staticmethod
    def _looks_like_pk_sequence_conflict(exc: Exception) -> bool:
        msg = str(exc).lower()
        # psycopg/SQLAlchemy may wrap the real DB error; inspect message safely.
        return (
            "duplicate key value violates unique constraint" in msg
            and ("pkey" in msg or "pk_locations" in msg or "pk_designations" in msg)
        ) or "locations_pkey" in msg or "designations_pkey" in msg

    def __init__(self, db: Session):
        self.db = db
        self._designations: dict[str, Designation] = {}
        self._locations: dict[str, Location] = {}
        self._designation_creates = 0
        self._location_creates = 0
        self._designation_lookup_ms = 0.0
        self._location_lookup_ms = 0.0
        self.refresh()

    def refresh(self) -> None:
        self._designations = {}
        for row in self.db.execute(select(Designation)).scalars().all():
            key = _norm_lookup_name(row.name)
            if key and key not in self._designations:
                self._designations[key] = row
        self._locations = {}
        for row in self.db.execute(select(Location)).scalars().all():
            key = _norm_lookup_name(row.name)
            if key and key not in self._locations:
                self._locations[key] = row

    def stats(self) -> dict[str, Any]:
        return {
            "designationCreates": self._designation_creates,
            "locationCreates": self._location_creates,
            "designationLookupMs": round(self._designation_lookup_ms, 2),
            "locationLookupMs": round(self._location_lookup_ms, 2),
            "cachedDesignations": len(self._designations),
            "cachedLocations": len(self._locations),
        }

    def get_or_create_designation(self, name: str | None) -> tuple[Designation | None, bool]:
        started = time.perf_counter()
        try:
            return self._get_or_create_designation(name)
        finally:
            self._designation_lookup_ms += (time.perf_counter() - started) * 1000

    def _get_or_create_designation(self, name: str | None) -> tuple[Designation | None, bool]:
        clean = " ".join((name or "").strip().split())[:64]
        key = _norm_lookup_name(clean)
        if not key:
            return None, False
        existing = self._designations.get(key)
        if existing is not None:
            return existing, False

        # DB lookup first (handles case/spacing variants and concurrent creators).
        row = self._find_designation_by_name(clean, key)
        if row is not None:
            self._designations[key] = row
            return row, False

        # Insert without manual ID (DB sequence owns PK). No ON CONFLICT target assumption:
        # production schema drift/missing constraint would break ON CONFLICT; plain insert +
        # savepoint + lookup is portable and still race-safe.
        insert_error: Exception | None = None
        try:
            with self.db.begin_nested():
                stmt = (
                    pg_insert(Designation)
                    .values(
                        name=clean,
                        level=max((d.level or 0) for d in self._designations.values()) + 1 if self._designations else 1,
                        is_leadership=False,
                        sort_order=max((d.sort_order or 0) for d in self._designations.values()) + 1 if self._designations else 1,
                    )
                    .returning(Designation.id)
                )
                inserted_id = self.db.execute(stmt).scalar_one_or_none()
        except Exception as exc:
            insert_error = exc
            inserted_id = None
            log.warning("designation insert conflict for %r; falling back to lookup", clean, exc_info=True)

        if inserted_id is None and insert_error is not None and self._looks_like_pk_sequence_conflict(insert_error):
            for attempt in range(5):
                try:
                    with self.db.begin_nested():
                        stmt = (
                            pg_insert(Designation)
                            .values(
                                name=clean,
                                level=max((d.level or 0) for d in self._designations.values()) + 1 if self._designations else 1,
                                is_leadership=False,
                                sort_order=max((d.sort_order or 0) for d in self._designations.values()) + 1 if self._designations else 1,
                            )
                            .returning(Designation.id)
                        )
                        inserted_id = self.db.execute(stmt).scalar_one_or_none()
                        insert_error = None
                    if inserted_id is not None:
                        break
                except Exception as retry_exc:
                    insert_error = retry_exc
                    inserted_id = None
                    if not self._looks_like_pk_sequence_conflict(retry_exc):
                        break
            if inserted_id is None and insert_error is not None and self._looks_like_pk_sequence_conflict(insert_error):
                try:
                    with self.db.begin_nested():
                        self.db.execute(text(
                            "SELECT setval(pg_get_serial_sequence('designations', 'id'), "
                            "COALESCE((SELECT MAX(id) FROM designations), 1), true)"
                        ))
                        stmt = (
                            pg_insert(Designation)
                            .values(
                                name=clean,
                                level=max((d.level or 0) for d in self._designations.values()) + 1 if self._designations else 1,
                                is_leadership=False,
                                sort_order=max((d.sort_order or 0) for d in self._designations.values()) + 1 if self._designations else 1,
                            )
                            .returning(Designation.id)
                        )
                        inserted_id = self.db.execute(stmt).scalar_one_or_none()
                        insert_error = None
                except Exception as retry_exc:
                    insert_error = retry_exc
                    inserted_id = None
                    log.warning("designation sequence-repair retry failed for %r; falling back to lookup", clean, exc_info=True)

        if inserted_id is not None:
            row = self.db.get(Designation, inserted_id)
            if row is None:
                row = self.db.execute(select(Designation).where(Designation.id == inserted_id)).scalars().first()
            if row is not None:
                self._designations[_norm_lookup_name(row.name) or key] = row
                self._designation_creates += 1
                return row, True

        # Conflict/race/schema-drift path: reuse existing row.
        row = self._find_designation_by_name(clean, key, refresh_cache=True)
        if row is None:
            detail = f" db_error={type(insert_error).__name__}" if insert_error else ""
            raise RuntimeError(f"Designation upsert lookup failed for name={clean!r}{detail}")
        self._designations[key] = row
        return row, False

    def _find_designation_by_name(self, clean: str, key: str, *, refresh_cache: bool = False) -> Designation | None:
        row = self.db.execute(
            select(Designation).where(func.lower(Designation.name) == clean.casefold())
        ).scalars().first()
        if row is not None:
            return row
        # Normalized fallback for odd spacing/case variants.
        candidates = self.db.execute(select(Designation)).scalars().all()
        if refresh_cache:
            for candidate in candidates:
                k = _norm_lookup_name(candidate.name)
                if k and k not in self._designations:
                    self._designations[k] = candidate
        for candidate in candidates:
            if _norm_lookup_name(candidate.name) == key:
                return candidate
        return None

    def get_or_create_location(self, name: str | None) -> tuple[Location | None, bool]:
        started = time.perf_counter()
        try:
            return self._get_or_create_location(name)
        finally:
            self._location_lookup_ms += (time.perf_counter() - started) * 1000

    def _get_or_create_location(self, name: str | None) -> tuple[Location | None, bool]:
        clean = " ".join((name or "").strip().split())[:64]
        key = _norm_lookup_name(clean)
        if not key:
            return None, False
        existing = self._locations.get(key)
        if existing is not None:
            return existing, False

        # DB lookup first: reuses existing location (incl. case/spacing variants) and
        # makes repeated imports/concurrent creators safe even if schema drift exists.
        row = self._find_location_by_name(clean, key)
        if row is not None:
            self._locations[key] = row
            return row, False

        # Serialize same-normalized-name creation across concurrent transactions to avoid
        # case-variant duplicates (DB unique(name) is case-sensitive) and reduce lock churn.
        try:
            self.db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": f"location:{key}"})
        except Exception:
            # Non-fatal (e.g. limited DB role); savepoint+lookup still protects correctness.
            log.debug("location advisory lock unavailable for %r", clean, exc_info=True)

        # Re-check after lock.
        row = self._find_location_by_name(clean, key, refresh_cache=True)
        if row is not None:
            self._locations[key] = row
            return row, False

        # Insert without manual ID; DB sequence owns PK.
        # Prefer ON CONFLICT (name) DO NOTHING when supported (prevents duplicate races).
        # If production schema lacks the matching unique constraint/index (drift), fall back
        # to plain INSERT + SAVEPOINT + lookup. Never delete/rename existing rows.
        inserted_id = None
        insert_error: Exception | None = None
        try:
            with self.db.begin_nested():
                stmt = (
                    pg_insert(Location)
                    .values(name=clean)
                    .on_conflict_do_nothing(index_elements=[Location.name])
                    .returning(Location.id)
                )
                inserted_id = self.db.execute(stmt).scalar_one_or_none()
        except Exception as exc:
            insert_error = exc
            inserted_id = None
            msg = str(exc).lower()
            conflict_target_unsupported = "no unique or exclusion constraint matching the on conflict specification" in msg
            if conflict_target_unsupported:
                # Schema drift: unique constraint missing/mismatched in prod. Retry with plain insert.
                log.warning("location ON CONFLICT unsupported for %r; retrying plain insert", clean)
                try:
                    with self.db.begin_nested():
                        stmt = pg_insert(Location).values(name=clean).returning(Location.id)
                        inserted_id = self.db.execute(stmt).scalar_one_or_none()
                        insert_error = None
                except Exception as exc2:
                    insert_error = exc2
                    inserted_id = None
                    log.warning("location plain insert failed for %r; falling back to lookup", clean, exc_info=True)
            else:
                # Safe to log name only (no secrets). Savepoint rolled back the failed insert.
                log.warning("location insert failed for %r; falling back to lookup", clean, exc_info=True)

        # Legacy/manual-ID drift can leave locations_id_seq behind MAX(id), causing a PK
        # collision on INSERT for a genuinely new name. Postgres sequences advance even when
        # the INSERT fails, so retrying consumes the conflicting id and moves forward. This
        # works without sequence-ownership privileges (important on Supabase).
        if inserted_id is None and insert_error is not None and self._looks_like_pk_sequence_conflict(insert_error):
            for attempt in range(5):
                try:
                    with self.db.begin_nested():
                        stmt = pg_insert(Location).values(name=clean).returning(Location.id)
                        inserted_id = self.db.execute(stmt).scalar_one_or_none()
                        insert_error = None
                    if inserted_id is not None:
                        log.info("location insert succeeded after PK-sequence retry attempt=%s name=%r", attempt + 1, clean)
                        break
                except Exception as retry_exc:
                    insert_error = retry_exc
                    inserted_id = None
                    if not self._looks_like_pk_sequence_conflict(retry_exc):
                        log.warning("location insert retry failed (non-PK) for %r; falling back to lookup", clean, exc_info=True)
                        break
            # Best-effort sequence repair (no row data changes). May fail on restricted DB roles.
            if inserted_id is None and insert_error is not None and self._looks_like_pk_sequence_conflict(insert_error):
                try:
                    with self.db.begin_nested():
                        self.db.execute(text(
                            "SELECT setval(pg_get_serial_sequence('locations', 'id'), "
                            "COALESCE((SELECT MAX(id) FROM locations), 1), true)"
                        ))
                        stmt = pg_insert(Location).values(name=clean).returning(Location.id)
                        inserted_id = self.db.execute(stmt).scalar_one_or_none()
                        insert_error = None
                        log.info("location sequence repaired and insert retried for %r", clean)
                except Exception as retry_exc:
                    insert_error = retry_exc
                    inserted_id = None
                    log.warning("location sequence-repair retry failed for %r; falling back to lookup", clean, exc_info=True)

        if inserted_id is not None:
            row = self.db.get(Location, inserted_id)
            if row is None:
                row = self.db.execute(select(Location).where(Location.id == inserted_id)).scalars().first()
            if row is not None:
                self._locations[_norm_lookup_name(row.name) or key] = row
                self._location_creates += 1
                return row, True

        # If insert returned no row or conflicted (race/duplicate/sequence issue), lookup again.
        row = self._find_location_by_name(clean, key, refresh_cache=True)
        if row is None:
            detail = f" db_error={type(insert_error).__name__}" if insert_error else ""
            raise RuntimeError(f"Location upsert lookup failed for name={clean!r}{detail}")
        self._locations[key] = row
        return row, False

    def _find_location_by_name(self, clean: str, key: str, *, refresh_cache: bool = False) -> Location | None:
        # Case-insensitive SQL lookup (works for Bangalore/bangalore/BANGALORE).
        row = self.db.execute(
            select(Location).where(func.lower(Location.name) == clean.casefold())
        ).scalars().first()
        if row is not None:
            return row

        # Trim+lower fallback for values with stray spaces in DB.
        row = self.db.execute(
            select(Location).where(func.lower(func.trim(Location.name)) == clean.casefold())
        ).scalars().first()
        if row is not None:
            return row

        # Normalized fallback for odd spacing/case variants.
        candidates = self.db.execute(select(Location)).scalars().all()
        for candidate in candidates:
            k = _norm_lookup_name(candidate.name)
            if refresh_cache and k and k not in self._locations:
                self._locations[k] = candidate
            if k == key:
                return candidate
        return None


def _get_or_create_designation(db: Session, name: str | None) -> tuple[Designation | None, bool]:
    # Backward-compatible wrapper; prefer _ReferenceResolver for batch imports.
    return _ReferenceResolver(db).get_or_create_designation(name)


def _get_or_create_location(db: Session, name: str | None) -> tuple[Location | None, bool]:
    # Backward-compatible wrapper; prefer _ReferenceResolver for batch imports.
    return _ReferenceResolver(db).get_or_create_location(name)


def _email_employee_code(email: str) -> str:
    """Build a stable employee code for workbook rows that have no EMP ID yet."""

    local = email.split("@", 1)[0]
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "", local).strip("._-")
    return f"E-{cleaned or 'employee'}"[:32]


def _unique_employee_code(db: Session, emp_id: str) -> str:
    base = emp_id.strip()[:32]
    candidate = base
    suffix = 1
    while db.execute(select(Employee.id).where(Employee.employee_code == candidate)).scalars().first():
        suffix += 1
        candidate = f"{base}-{suffix}"[:32]
    return candidate


def _unique_employee_code_cached(existing_codes: set[str], emp_id: str) -> str:
    base = emp_id.strip()[:32]
    candidate = base
    suffix = 1
    while candidate in existing_codes:
        suffix += 1
        candidate = f"{base}-{suffix}"[:32]
    existing_codes.add(candidate)
    return candidate


def _upsert_project_history(
    db: Session,
    employee: Employee,
    slots: list[dict[str, Any]],
    project_lookup: dict[str, Project],
) -> None:
    existing = {
        row.slot: row
        for row in db.execute(
            select(EmployeeProjectHistory).where(EmployeeProjectHistory.employee_id == employee.id)
        ).scalars().all()
    }
    for slot in slots:
        name = slot.get("name")
        if not name:
            continue
        project = _resolve_project(name, project_lookup)
        row = existing.get(int(slot["slot"]))
        if row is None:
            row = EmployeeProjectHistory(
                id=uuid.uuid4(),
                employee_id=employee.id,
                slot=int(slot["slot"]),
                project_name_snapshot=name[:255],
            )
            db.add(row)
            existing[int(slot["slot"])] = row
        row.project_name_snapshot = name[:255]
        row.source_name_raw = (slot.get("raw") or name)[:255]
        row.project_id = project.id if project else None


def _ensure_current_assignment(
    db: Session,
    employee: Employee,
    project: Project | None,
    normalized: dict[str, Any],
    designation_id: int | None,
    employment_type: EmploymentType | None,
) -> str | None:
    """Create a primary assignment only when it cannot conflict with an existing one."""

    if project is None:
        return None
    existing_assignments = db.execute(
        select(ProjectAssignment).where(
            ProjectAssignment.employee_id == employee.id,
            ProjectAssignment.deleted_at.is_(None),
        )
    ).scalars().all()
    for assignment in existing_assignments:
        if assignment.project_id == project.id and assignment.end_date is None:
            return None
    active_primary = next(
        (a for a in existing_assignments if a.is_primary and a.end_date is None),
        None,
    )
    if active_primary is not None:
        return "existing primary assignment retained"
    if designation_id is None:
        return "designation unresolved; assignment not created"
    joined = normalized.get("date_of_joining")
    start = date.fromisoformat(joined) if joined else utcnow().date()
    end = normalized.get("employment_end_date")
    end_date = date.fromisoformat(end) if end else None
    if end_date is not None and end_date < start:
        end_date = None
    assignment = ProjectAssignment(
        id=uuid.uuid4(),
        legacy_id=f"asg-{uuid.uuid4().hex[:12]}",
        project_id=project.id,
        employee_id=employee.id,
        role_designation_id=designation_id,
        allocation_percent=100,
        start_date=start,
        end_date=end_date,
        employment_type=employment_type or EmploymentType.OTHER,
        allocation_status="active",
        source="employee_directory",
        designation_raw=normalized.get("designation_name"),
        manager_name_raw=normalized.get("manager_name"),
        is_primary=True,
    )
    db.add(assignment)
    return None


log = logging.getLogger(__name__)


def commit_employee_directory(
    db: Session,
    rows: list[dict[str, Any]],
    batch: ImportBatch,
    actor_user_id=None,
    actor_email=None,
    request=None,
) -> dict:
    t_total = time.perf_counter()
    inserted = updated = skipped = 0
    conflicts: list[dict[str, Any]] = []
    inserted_rows: list[dict[str, Any]] = []
    updated_rows: list[dict[str, Any]] = []
    skipped_rows: list[dict[str, Any]] = []
    created_designations: set[str] = set()
    created_locations: set[str] = set()
    unresolved_projects: set[str] = set()
    t0 = time.perf_counter()
    project_lookup = _project_lookup(db)
    project_lookup_ms = (time.perf_counter() - t0) * 1000
    mark_hc = (batch.summary or {}).get("markHcSplit")
    mark_hc_lookup = _mark_hc_project_lookup(mark_hc)
    workbook_name = getattr(batch, "original_file_name", None)
    project_match_stats = _upsert_project_headcount_rows_from_mark_hc(db, mark_hc, workbook_name)
    refs = _ReferenceResolver(db)
    actor = db.get(_AppUser, actor_user_id) if actor_user_id else None
    manager_cache: dict[str, tuple[uuid.UUID | None, str | None]] = {}
    employee_code_cache: set[str] | None = None
    rows_processed = 0
    employee_processing_ms = 0.0

    try:
        # Revalidate in-file duplicate emails at commit time (stale/tampered preview guard).
        commit_email_counts: dict[str, int] = {}
        emp_ids: list[str] = []
        emails: list[str] = []
        for row in rows:
            normalized = row.get("normalized") or row
            email = (normalized.get("official_email") or "").strip().lower()
            if email:
                commit_email_counts[email] = commit_email_counts.get(email, 0) + 1
                emails.append(email)
            emp_id = normalized.get("source_employee_id")
            if emp_id:
                emp_ids.append(str(emp_id))

        # Bulk prefetch to avoid per-row SELECTs (safe read-only optimization).
        existing_by_emp: dict[str, Employee] = {}
        if emp_ids:
            for e in db.execute(select(Employee).where(Employee.source_employee_id.in_(list(set(emp_ids))), Employee.deleted_at.is_(None))).scalars().all():
                if e.source_employee_id and e.source_employee_id not in existing_by_emp:
                    existing_by_emp[str(e.source_employee_id)] = e
        existing_by_email: dict[str, Employee] = {}
        if emails:
            for e in db.execute(select(Employee).where(func.lower(Employee.email).in_(list(set(emails))), Employee.deleted_at.is_(None))).scalars().all():
                k = (e.email or "").strip().lower()
                if k and k not in existing_by_email:
                    existing_by_email[k] = e

        t_rows_start = time.perf_counter()
        for row in rows:
            normalized = row.get("normalized") or row
            status = row.get("status") or normalized.get("_previewStatus")
            action = normalized.get("_action")
            email = (normalized.get("official_email") or "").strip().lower()
            if email and commit_email_counts.get(email, 0) > 1:
                # Hard block: never create duplicates from a file containing repeated emails.
                skipped_rows.append({
                    "empId": normalized.get("source_employee_id"),
                    "email": email,
                    "name": normalized.get("employee_name"),
                    "row": normalized.get("source_row_number"),
                    "reason": f"Duplicate Official Email ID '{email}' appears multiple times in uploaded file (commit revalidation).",
                    "action": "skipped_duplicate_email",
                })
                skipped += 1
                continue
            if status == "error" or action == "conflict":
                # No-overwrite import: never overwrite existing employee records.
                if action == "conflict":
                    conflict = {
                        "empId": normalized.get("source_employee_id"),
                        "email": (normalized.get("official_email") or "").strip().lower(),
                        "name": normalized.get("employee_name"),
                        "row": normalized.get("source_row_number"),
                        "reason": "Existing employee record conflict (no overwrite, no duplicate)",
                        "existingEmployeeCode": normalized.get("_existingEmployeeCode"),
                    }
                    conflicts.append(conflict)
                    skipped_rows.append({**conflict, "action": "skipped_conflict"})
                else:
                    skipped_rows.append({
                        "empId": normalized.get("source_employee_id"),
                        "email": (normalized.get("official_email") or "").strip().lower(),
                        "name": normalized.get("employee_name"),
                        "row": normalized.get("source_row_number"),
                        "reason": "Validation error / invalid row",
                        "action": "skipped_error",
                    })
                skipped += 1
                continue

            emp_id = normalized.get("source_employee_id")
            email = (normalized.get("official_email") or "").strip().lower()
            if not email:
                skipped += 1
                continue

            existing = None
            matched_by = None
            if emp_id:
                existing = existing_by_emp.get(str(emp_id))
                if existing is not None:
                    matched_by = "emp_id"
            if existing is None:
                email_match = existing_by_email.get(email)
                if email_match is not None:
                    existing = email_match
                    matched_by = "email"

            # Existing employee: do not duplicate. Update only manager/project when changed
            # so movement detection works for Excel imports/commits (append-only history).
            if existing is not None:
                prev_manager_name = (existing.manager.full_name if existing.manager else None) or existing.manager_name
                prev_manager_id = existing.manager_id
                prev_project = existing.lob
                new_manager_name = normalized.get("manager_name") or prev_manager_name
                new_project_name = normalized.get("current_project") or prev_project

                # Resolve manager id by name when possible (no fabrication of names).
                new_manager_id = prev_manager_id
                if normalized.get("manager_name"):
                    mgr_key = str(normalized.get("manager_name")).strip().lower()
                    if mgr_key in manager_cache:
                        new_manager_id, cached_name = manager_cache[mgr_key]
                        if cached_name:
                            new_manager_name = cached_name
                    else:
                        mgr_match = db.execute(select(Employee).where(Employee.deleted_at.is_(None), func.lower(Employee.full_name) == mgr_key)).scalars().all()
                        if len(mgr_match) == 1:
                            new_manager_id = mgr_match[0].id
                            new_manager_name = mgr_match[0].full_name
                            manager_cache[mgr_key] = (new_manager_id, new_manager_name)
                        else:
                            # keep snapshot name only
                            new_manager_id = None
                            manager_cache[mgr_key] = (None, None)

                manager_changed = _norm_project_name(prev_manager_name) != _norm_project_name(new_manager_name) if (normalized.get("manager_name") is not None) else False
                project_changed = _norm_project_name(prev_project) != _norm_project_name(new_project_name) if (normalized.get("current_project") is not None) else False
                if manager_changed or project_changed:
                    ev = record_employee_movement(
                        db,
                        employee=existing,
                        previous_manager_name=prev_manager_name,
                        previous_manager_id=prev_manager_id,
                        new_manager_name=new_manager_name,
                        new_manager_id=new_manager_id,
                        previous_project_name=prev_project,
                        new_project_name=new_project_name,
                        effective_date=utcnow().date(),
                        reason="Updated via employee directory import",
                        actor=actor,
                        source="directory_import",
                        dedupe_key=f"import:{batch.id}:{existing.id}:{(prev_manager_name or '').lower()}->{(new_manager_name or '').lower()}:{(prev_project or '').lower()}->{(new_project_name or '').lower()}",
                    )
                    if normalized.get("manager_name") is not None:
                        existing.manager_name = normalized.get("manager_name")
                        existing.manager_id = new_manager_id
                    if normalized.get("current_project") is not None:
                        existing.lob = normalized.get("current_project")
                    existing.updated_by_user_id = actor_user_id
                    existing.updated_at = utcnow()
                    updated += 1
                    updated_rows.append({
                        "empId": existing.source_employee_id or existing.employee_code,
                        "employeeCode": existing.employee_code,
                        "name": existing.full_name,
                        "email": existing.email,
                        "currentProject": existing.lob,
                        "manager": existing.manager_name,
                        "row": normalized.get("source_row_number"),
                        "action": "updated_manager_project",
                        "movementRecorded": bool(ev),
                    })
                else:
                    skipped_rows.append({
                        "empId": emp_id,
                        "email": email,
                        "name": normalized.get("employee_name"),
                        "row": normalized.get("source_row_number"),
                        "reason": "Existing employee unchanged (no manager/project change detected)",
                        "existingEmployeeCode": existing.employee_code,
                        "action": "skipped_unchanged",
                    })
                    skipped += 1
                continue
            designation, designation_created = refs.get_or_create_designation(normalized.get("designation_name"))
            if designation_created and designation:
                created_designations.add(designation.name)
            location, location_created = refs.get_or_create_location(normalized.get("work_location"))
            if location_created and location:
                created_locations.add(location.name)

            current_project_name = normalized.get("current_project")
            current_project = _resolve_project(current_project_name, project_lookup)
            if current_project_name and current_project is None:
                unresolved_projects.add(current_project_name)
            if current_project_name:
                key = _norm_project_name(current_project_name)
                if key and key not in mark_hc_lookup:
                    # keep record, but flag for review (no fabricated project dates)
                    normalized["needs_review"] = True
                    normalized["review_reason"] = ((normalized.get("review_reason") or "") + "; current project not matched in Mark_HC_Split").strip("; ")

            payload: dict[str, Any] = {
                "source_sno": normalized.get("source_sno")
                if normalized.get("source_sno") is not None
                else (existing.source_sno if existing else None),
                "source_employee_id": emp_id
                or (
                    _employee_id(existing.source_employee_id)
                    if existing and _employee_id(existing.source_employee_id)
                    else None
                ),
                "full_name": normalized.get("employee_name") or (existing.full_name if existing else "Imported employee"),
                "manager_name": normalized.get("manager_name"),
                "lob": current_project_name,
                "employment_category": normalized.get("employment_category"),
                "official_email": email,
                "email": email,
                "designation_id": designation.id if designation else (existing.designation_id if existing else None),
                "location_id": location.id if location else (existing.location_id if existing else None),
                "location_name": normalized.get("work_location") or (existing.location_name if existing else None),
                "normalized_location": normalized.get("work_location") or (existing.normalized_location if existing else None),
                "work_mode": normalized.get("work_mode"),
                "employment_end_date": date.fromisoformat(normalized["employment_end_date"]) if normalized.get("employment_end_date") else None,
                "sap_status": normalized.get("sap_status"),
                "joined_on": date.fromisoformat(normalized["date_of_joining"]) if normalized.get("date_of_joining") else (existing.joined_on if existing else None),
                "first_lwd": date.fromisoformat(normalized["first_lwd"]) if normalized.get("first_lwd") else None,
                "second_lwd": date.fromisoformat(normalized["second_lwd"]) if normalized.get("second_lwd") else None,
                "third_lwd": date.fromisoformat(normalized["third_lwd"]) if normalized.get("third_lwd") else None,
                "first_lwd_raw": normalized.get("first_lwd_raw"),
                "second_lwd_raw": normalized.get("second_lwd_raw"),
                "third_lwd_raw": normalized.get("third_lwd_raw"),
                "language": normalized.get("language"),
                "tech_language": normalized.get("tech_language"),
                "ops_comments": normalized.get("ops_comments"),
                "source_row_number": normalized.get("source_row_number"),
                "import_batch_id": batch.id,
                "needs_review": bool(normalized.get("needs_review")),
                "review_reason": normalized.get("review_reason"),
            }
            employment_type = _employment_type(normalized.get("employment_category"))
            if employment_type is not None:
                payload["employment_type"] = employment_type

            # No overwriting / no duplicates: insert only genuinely new employee records.
            # (Movement events are not fabricated for brand-new inserts because there is no prior state.)
            if employee_code_cache is None:
                employee_code_cache = set(
                    db.execute(select(Employee.employee_code)).scalars().all()
                )
            employee = Employee(
                id=uuid.uuid4(),
                employee_code=_unique_employee_code_cached(
                    employee_code_cache, emp_id or _email_employee_code(email)
                ),
                weekly_capacity_hours=40,
                expected_aht_seconds=0,
                actual_aht_seconds=0,
                production_progress=0,
                employment_status=EmployeeLifecycle(
                    lifecycle_for_dates(
                        first_lwd=normalized.get("first_lwd"),
                        second_lwd=normalized.get("second_lwd"),
                        third_lwd=normalized.get("third_lwd"),
                        employment_end_date=normalized.get("employment_end_date"),
                    )
                ),
                created_by_user_id=actor_user_id,
                updated_by_user_id=actor_user_id,
                **payload,
            )
            db.add(employee)
            inserted += 1
            inserted_rows.append({
                "empId": employee.source_employee_id or employee.employee_code,
                "employeeCode": employee.employee_code,
                "name": employee.full_name,
                "email": employee.email,
                "designation": normalized.get("designation_name"),
                "currentProject": current_project_name,
                "manager": normalized.get("manager_name"),
                "row": normalized.get("source_row_number"),
                "action": "inserted",
            })

            _upsert_project_history(db, employee, normalized.get("project_slots") or [], project_lookup)
            assignment_note = _ensure_current_assignment(
                db,
                employee,
                current_project,
                normalized,
                employee.designation_id,
                employment_type or employee.employment_type,
            )
            if assignment_note:
                employee.needs_review = True
                employee.review_reason = ((employee.review_reason or "") + f"; {assignment_note}").strip("; ")

        rows_processed = len(rows)
        employee_processing_ms = (time.perf_counter() - t_rows_start) * 1000

        batch.status = ImportStatus.COMMITTED
        batch.inserted_rows = inserted
        batch.updated_rows = updated
        batch.skipped_rows = skipped
        batch.error_rows = skipped
        batch.committed_at = utcnow()
        mark_hc = (batch.summary or {}).get("markHcSplit")
        project_match = build_project_match_validation(rows, mark_hc)
        batch.summary = {
            "importFormat": "dashboard_template",
            "appendOnly": True,
            "inserted": inserted,
            "updated": updated,
            "skipped": skipped,
            "conflicts": conflicts,
            "createdDesignations": sorted(created_designations),
            "createdLocations": sorted(created_locations),
            "unresolvedProjects": sorted(unresolved_projects),
            "projectMatch": project_match,
            "projectHeadcountRowsUpserted": project_match_stats,
            "lobReconciliation": (batch.summary or {}).get("lobReconciliation"),
            "markHcSplit": mark_hc,
        }
        db.add(
            AuditLog(
                actor_user_id=actor_user_id,
                actor_email=actor_email,
                action=AuditAction.IMPORT,
                entity_type="employee_directory",
                entity_id=str(batch.id),
                new_values=batch.summary,
                created_at=utcnow(),
                ip_address=request.client.host if request and request.client else None,
                user_agent=request.headers.get("user-agent") if request else None,
            )
        )
        record_workforce_dump_update(
            db,
            actor_user_id=actor_user_id,
            actor_label=actor_email,
            source="import",
        )
        t_commit = time.perf_counter()
        db.commit()
        commit_ms = (time.perf_counter() - t_commit) * 1000
        total_ms = (time.perf_counter() - t_total) * 1000
        timing = {
            "rowsProcessed": rows_processed,
            "projectLookupMs": round(project_lookup_ms, 2),
            "employeeProcessingMs": round(employee_processing_ms, 2),
            "commitMs": round(commit_ms, 2),
            "totalMs": round(total_ms, 2),
            **refs.stats(),
        }
        log.info("employee_directory_import.commit timing=%s batch_id=%s", timing, batch.id)
    except Exception:
        db.rollback()
        log.exception("employee_directory_import.commit failed batch_id=%s rows=%s", getattr(batch, "id", None), len(rows))
        raise

    return {
        "batchId": str(batch.id),
        "inserted": inserted,
        "updated": updated,
        "skipped": skipped,
        "conflicts": conflicts,
        "insertedRows": inserted_rows,
        "updatedRowsDetail": updated_rows,
        "skippedRows": skipped_rows,
        "createdDesignations": sorted(created_designations),
        "createdLocations": sorted(created_locations),
        "unresolvedProjects": sorted(unresolved_projects),
        "projectMatch": project_match,
        "projectHeadcountRowsUpserted": project_match_stats,
        "lobReconciliation": batch.summary.get("lobReconciliation") if batch.summary else None,
        "markHcSplit": mark_hc,
        "timing": timing,
    }
