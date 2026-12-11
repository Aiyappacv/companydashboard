from __future__ import annotations

import io
from datetime import date, datetime
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

# Standardised export columns (exact order requested).
EMPLOYEE_EXPORT_COLUMNS: list[tuple[str, str]] = [
    ("EMP ID", "emp_id"),
    ("Name", "name"),
    ("Manager", "manager"),
    ("Current Project", "current_project"),
    ("Role", "role"),
    ("Official Email ID", "official_email"),
    ("Designation", "designation"),
    ("Work Mode", "work_mode"),
    ("Work Location", "work_location"),
    ("Start Date", "start_date"),
    ("End Date", "end_date"),
    ("SAP Status", "sap_status"),
    ("1st LWD", "first_lwd"),
    ("2nd LWD", "second_lwd"),
    ("3rd LWD", "third_lwd"),
    ("Project 1", "project_1"),
    ("Project 2", "project_2"),
    ("Project 3", "project_3"),
    ("Project 4", "project_4"),
    ("Project 5", "project_5"),
    ("Language", "language"),
    ("Ops Comments", "ops_comments"),
    ("ACTIONS", "actions"),
]

HEADER_FONT = Font(bold=True, color="FFFFFF")
HEADER_FILL = PatternFill("solid", fgColor="1F4E79")
TEXT_ALIGN = Alignment(vertical="top", wrap_text=False)
DATE_FMT = "yyyy-mm-dd"


def _clean(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, str):
        v = value.strip()
        if not v or v.lower() in {"-", "n/a", "na", "none", "null"}:
            return None
        return v
    return str(value)


def _date_value(raw: Any) -> date | str | None:
    """Return an Excel-friendly date (date object) or a preserved string."""
    if raw is None:
        return None
    if isinstance(raw, datetime):
        return raw.date()
    if isinstance(raw, date):
        return raw
    if isinstance(raw, str):
        v = raw.strip()
        if not v or v.lower() in {"-", "n/a", "na", "none", "null"}:
            return None
        # Preserve ISO dates as real Excel dates.
        try:
            return date.fromisoformat(v[:10])
        except Exception:
            return v
    return str(raw)


def employee_to_export_row(employee: dict[str, Any]) -> dict[str, Any]:
    """Map a dashboard/registry employee record to the standard 23-column export row.

    Source of truth: Employee Directory / Employee Registry fields.
    Missing values are left blank (None) rather than fabricated.
    """
    history = employee.get("projectHistory") or []
    slots: dict[int, str | None] = {}
    if isinstance(history, list):
        for item in history:
            if not isinstance(item, dict):
                continue
            try:
                slot = int(item.get("slot"))
            except Exception:
                continue
            name = _clean(item.get("projectName"))
            if name:
                slots[slot] = name

    # Prefer actual registry fields; fall back only to equivalent known fields.
    emp_id = _clean(employee.get("sourceEmployeeId")) or _clean(employee.get("employeeCode")) or _clean(employee.get("id"))
    name = _clean(employee.get("name"))
    manager = _clean(employee.get("managerName")) or _clean(employee.get("manager"))
    current_project = _clean(employee.get("lob")) or _clean(employee.get("currentProject"))
    role = _clean(employee.get("employmentCategory")) or _clean(employee.get("role"))
    official_email = _clean(employee.get("officialEmail")) or _clean(employee.get("email"))
    designation = _clean(employee.get("designation"))
    work_mode = _clean(employee.get("workMode"))
    work_location = _clean(employee.get("normalizedLocation")) or _clean(employee.get("location")) or _clean(employee.get("workLocation"))
    start_date = _date_value(employee.get("joinedOn"))
    end_date = _date_value(employee.get("employmentEndDate"))
    sap_status = _clean(employee.get("sapStatus"))
    first_lwd = _date_value(employee.get("firstLwd") or employee.get("firstLwdRaw"))
    second_lwd = _date_value(employee.get("secondLwd") or employee.get("secondLwdRaw"))
    third_lwd = _date_value(employee.get("thirdLwd") or employee.get("thirdLwdRaw"))
    language = _clean(employee.get("language"))
    ops_comments = _clean(employee.get("opsComments"))

    return {
        "emp_id": emp_id,
        "name": name,
        "manager": manager,
        "current_project": current_project,
        "role": role,
        "official_email": official_email,
        "designation": designation,
        "work_mode": work_mode,
        "work_location": work_location,
        "start_date": start_date,
        "end_date": end_date,
        "sap_status": sap_status,
        "first_lwd": first_lwd,
        "second_lwd": second_lwd,
        "third_lwd": third_lwd,
        "project_1": slots.get(1),
        "project_2": slots.get(2),
        "project_3": slots.get(3),
        "project_4": slots.get(4),
        "project_5": slots.get(5),
        "language": language,
        "ops_comments": ops_comments,
        "actions": None,
    }


def build_employee_export_workbook(
    employees: list[dict[str, Any]],
    *,
    sheet_name: str = "Employees",
) -> bytes:
    """Build a professional .xlsx workbook using the standard 23-column layout."""
    wb = Workbook()
    ws = wb.active
    ws.title = (sheet_name or "Employees")[:31]

    headers = [label for label, _ in EMPLOYEE_EXPORT_COLUMNS]
    keys = [key for _, key in EMPLOYEE_EXPORT_COLUMNS]
    ws.append(headers)

    for col_idx, header in enumerate(headers, start=1):
        cell = ws.cell(row=1, column=col_idx)
        cell.font = HEADER_FONT
        cell.fill = HEADER_FILL
        cell.alignment = Alignment(vertical="top")

    date_keys = {"start_date", "end_date", "first_lwd", "second_lwd", "third_lwd"}
    for emp in employees:
        row = employee_to_export_row(emp)
        values: list[Any] = []
        for key in keys:
            value = row.get(key)
            values.append(value)
        ws.append(values)
        row_idx = ws.max_row
        for col_idx, key in enumerate(keys, start=1):
            cell = ws.cell(row=row_idx, column=col_idx)
            cell.alignment = TEXT_ALIGN
            if key in date_keys and isinstance(cell.value, date):
                cell.number_format = DATE_FMT

    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(headers))}{max(ws.max_row, 1)}"

    # Readable widths; keep long text columns wider.
    widths = {
        "A": 14,  # EMP ID
        "B": 28,  # Name
        "C": 24,  # Manager
        "D": 28,  # Current Project
        "E": 16,  # Role
        "F": 34,  # Official Email ID
        "G": 22,  # Designation
        "H": 14,  # Work Mode
        "I": 18,  # Work Location
        "J": 14,  # Start Date
        "K": 14,  # End Date
        "L": 16,  # SAP Status
        "M": 14,  # 1st LWD
        "N": 14,  # 2nd LWD
        "O": 14,  # 3rd LWD
        "P": 28,  # Project 1
        "Q": 28,  # Project 2
        "R": 28,  # Project 3
        "S": 28,  # Project 4
        "T": 28,  # Project 5
        "U": 18,  # Language
        "V": 36,  # Ops Comments
        "W": 14,  # ACTIONS
    }
    for col, width in widths.items():
        ws.column_dimensions[col].width = width

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf.getvalue()
