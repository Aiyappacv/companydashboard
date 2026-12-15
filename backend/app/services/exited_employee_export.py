from __future__ import annotations

import io
from datetime import date, datetime
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

# Preserve the source workbook's original column names wherever possible.
EXITED_EMPLOYEE_EXPORT_COLUMNS: list[tuple[str, str]] = [
    ("S.No", "sourceSno"),
    ("EMP ID", "empId"),
    ("Name", "name"),
    ("Manager", "manager"),
    ("Current Project", "currentProject"),
    ("Role", "role"),
    ("Official Email ID", "officialEmail"),
    ("Designation", "designation"),
    ("Work Mode", "workMode"),
    ("Work Location", "workLocation"),
    ("Start Date", "startDate"),
    ("End date", "endDate"),
    ("1st Latest LWD", "latestLwd1"),
    ("2nd Latest LWD", "latestLwd2"),
    ("3rd LWD", "latestLwd3"),
    ("Notice/Status", "noticeStatus"),
    ("SAP Status", "sapStatus"),
    ("Project 1", "project1"),
    ("Project 2", "project2"),
    ("Project 3", "project3"),
    ("Project 4", "project4"),
    ("Project 5", "project5"),
    ("Language", "language"),
    ("Ops sheet", "opsSheet"),
    ("Comments", "comments"),
    ("Ops Comments", "opsComments"),
    ("Source Workbook", "sourceWorkbook"),
    ("Source Sheet", "sourceSheet"),
    ("Source Row", "sourceRowNumber"),
    ("Import Batch ID", "importBatchId"),
    ("Imported At", "createdAt"),
]


def _date_value(value: Any) -> Any:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        text = value.strip()
        try:
            return datetime.fromisoformat(text.replace("Z", "+00:00")).date()
        except ValueError:
            try:
                return date.fromisoformat(text[:10])
            except ValueError:
                return value
    return value


def build_exited_employee_export_workbook(
    employees: list[dict[str, Any]],
    *,
    sheet_name: str = "Exited Employees",
) -> bytes:
    """Build a formatted XLSX workbook from already-filtered database rows."""
    wb = Workbook()
    ws = wb.active
    ws.title = sheet_name[:31]
    headers = [header for header, _ in EXITED_EMPLOYEE_EXPORT_COLUMNS]
    ws.append(headers)

    header_fill = PatternFill("solid", fgColor="DCEBDD")
    for cell in ws[1]:
        cell.font = Font(bold=True, color="17372C")
        cell.fill = header_fill
        cell.alignment = Alignment(vertical="center")

    for index, employee in enumerate(employees, start=2):
        row: list[Any] = []
        for _, key in EXITED_EMPLOYEE_EXPORT_COLUMNS:
            value = employee.get(key)
            if key.endswith("Date") or "Lwd" in key or key == "latestLwd1" or key == "latestLwd2" or key == "createdAt":
                value = _date_value(value)
            row.append(value)
        ws.append(row)

    date_columns = {
        index + 1
        for index, (_, key) in enumerate(EXITED_EMPLOYEE_EXPORT_COLUMNS)
        if key in {"startDate", "endDate", "latestLwd1", "latestLwd2", "latestLwd3", "createdAt"}
    }
    for row in ws.iter_rows(min_row=2):
        for cell in row:
            if cell.column in date_columns and isinstance(cell.value, (date, datetime)):
                cell.number_format = "yyyy-mm-dd"
            cell.alignment = Alignment(vertical="top", wrap_text=False)

    widths = [22, 14, 26, 26, 22, 16, 30, 18, 14, 18, 14, 14, 16, 16, 14, 20, 14, 18, 18, 18, 18, 18, 16, 14, 34, 34, 26, 20, 12, 24, 22]
    for index, width in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(index)].width = width
    ws.freeze_panes = "C2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(headers))}{max(ws.max_row, 1)}"

    buffer = io.BytesIO()
    wb.save(buffer)
    buffer.seek(0)
    return buffer.getvalue()
