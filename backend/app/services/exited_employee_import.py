from __future__ import annotations

import io
import re
import uuid
from collections import Counter
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

from openpyxl import Workbook, load_workbook
from openpyxl.utils.datetime import from_excel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.time import utcnow
from app.models import AuditLog, ExitedEmployee, ExitedEmployeeImportBatch
from app.models.enums import AuditAction

DEFAULT_EXIT_SHEET = "Overall_Exit-List"

# Sheets that are summaries/source data, never employee exit records.
_EXCLUDED_SHEET_PATTERNS = (
    re.compile(r"^\s*pivot", re.I),
    re.compile(r"^\s*raw[_ ]?data", re.I),
    re.compile(r"^\s*export\s+summary", re.I),
)

# Original Excel header (normalized) -> database field.
_HEADER_MAP: dict[str, str] = {
    "s no": "source_sno",
    "sno": "source_sno",
    "emp id": "emp_id",
    "employee id": "emp_id",
    "empid": "emp_id",
    "name": "name",
    "employee name": "name",
    "manager": "manager",
    "current project": "current_project",
    "project": "current_project",
    "lob": "current_project",
    "role": "role",
    "official email id": "official_email",
    "official email": "official_email",
    "official id": "official_email",
    "email": "official_email",
    "designation": "designation",
    "work mode": "work_mode",
    "work location": "work_location",
    "location": "work_location",
    "start date": "start_date",
    "doj": "start_date",
    "end date": "end_date",
    "exit date": "end_date",
    "1st latest lwd": "latest_lwd_1",
    "2nd latest lwd": "latest_lwd_2",
    "1st lwd": "latest_lwd_1",
    "2nd lwd": "latest_lwd_2",
    "3rd lwd": "latest_lwd_3",
    "notice not in notice": "notice_status",
    "notice": "notice_status",
    "notice status": "notice_status",
    "sap status": "sap_status",
    "project 1": "project_1",
    "project 2": "project_2",
    "project 3": "project_3",
    "project 4": "project_4",
    "project 5": "project_5",
    "language": "language",
    "ops sheet": "ops_sheet",
    "comments": "comments",
    "ops comments": "ops_comments",
}

_DATE_FIELDS = {"start_date", "end_date", "latest_lwd_1", "latest_lwd_2", "latest_lwd_3"}
_TEXT_FIELDS = {
    "source_sno", "emp_id", "name", "manager", "current_project", "role", "official_email",
    "designation", "work_mode", "work_location", "notice_status", "sap_status", "project_1",
    "project_2", "project_3", "project_4", "project_5", "language", "ops_sheet", "comments",
    "ops_comments",
}

# The supplied Overall_Exit-List has a header row that is offset from its data
# from column J onward: a "Notice/Not in Notice" column and a 3rd LWD column are
# present in the data but have no header. We map those columns positionally so
# dates never land in the wrong field. This profile is activated only when the
# header signature matches that workbook.
_SHIFTED_PROFILE: dict[str, int] = {
    "work_location": None,  # no work-location data in this layout
    "start_date": 9,
    "end_date": 10,
    "notice_status": 11,
    "latest_lwd_1": 12,
    "latest_lwd_2": 13,
    "latest_lwd_3": 14,
}


def normalize_header(value: Any) -> str:
    text = "" if value is None else str(value)
    text = text.replace("\xa0", " ").strip().casefold()
    return re.sub(r"[\s_/\\-]+", " ", text).strip()


def clean_text(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).replace("\xa0", " ").strip()
    if text.casefold() in {"", "-", "--", "n/a", "na", "none", "null", "nan"}:
        return None
    return re.sub(r"\s+", " ", text)


def normalize_emp_id(value: Any) -> str | None:
    text = clean_text(value)
    if not text:
        return None
    return re.sub(r"\s+", "", text).upper()


_DATE_PLACEHOLDERS = {
    "-", "--", "n/a", "na", "none", "null", "nan",
    "ongoing", "present", "current", "tbd", "to be decided", "not decided",
}


def parse_date(value: Any) -> tuple[date | None, str | None]:
    """Return (date, error). Handles Excel serials, datetimes and common strings."""
    if value is None:
        return None, None
    if isinstance(value, datetime):
        return value.date(), None
    if isinstance(value, date):
        return value, None
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        try:
            converted = from_excel(value)
            return (converted.date() if isinstance(converted, datetime) else converted), None
        except Exception:  # noqa: BLE001 - invalid serial numbers reported per row
            return None, "invalid date"
    text = clean_text(value)
    if not text or text.casefold() in _DATE_PLACEHOLDERS:
        return None, None
    for fmt in (
        "%Y-%m-%d", "%Y/%m/%d", "%d-%m-%Y", "%d/%m/%Y", "%d.%m.%Y",
        "%d-%b-%Y", "%d-%b-%y", "%d %b %Y", "%b %d, %Y", "%m/%d/%Y",
    ):
        try:
            return datetime.strptime(text, fmt).date(), None
        except ValueError:
            continue
    return None, f"invalid date: {text}"


@dataclass
class ParsedRow:
    row_number: int
    values: dict[str, Any] = field(default_factory=dict)
    errors: list[str] = field(default_factory=list)
    raw: dict[str, Any] = field(default_factory=dict)
    status: str = "invalid"
    action: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "rowNumber": self.row_number,
            "status": self.status,
            "action": self.action,
            "errors": self.errors,
            "values": _json_values(self.values),
            "raw": _json_values(self.raw),
        }


@dataclass
class ParsedWorkbook:
    file_name: str
    sheet_name: str
    sheets: list[dict[str, Any]]
    headers: list[str | None]
    rows: list[ParsedRow]
    duplicate_emp_ids: list[str]
    summary: dict[str, int]

    def to_dict(self, preview_limit: int = 50) -> dict[str, Any]:
        return {
            "fileName": self.file_name,
            "sheetName": self.sheet_name,
            "defaultSheet": DEFAULT_EXIT_SHEET,
            "sheets": self.sheets,
            "headers": self.headers,
            "summary": self.summary,
            "duplicateEmpIds": self.duplicate_emp_ids,
            "rows": [row.to_dict() for row in self.rows[:preview_limit]],
        }


def _json_values(values: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for key, value in values.items():
        if isinstance(value, (date, datetime)):
            out[key] = value.isoformat()
        else:
            out[key] = value
    return out


def open_workbook(data: bytes, file_name: str | None = None):
    """Load .xlsx/.xlsm or legacy .xls workbooks into a uniform openpyxl object.

    ``read_only`` avoids the pivot-cache extension bug in the supplied workbook.
    Legacy .xls files are converted to in-memory openpyxl sheets using xlrd,
    which is already a backend dependency.
    """
    name = (file_name or "").casefold()
    is_legacy_xls = name.endswith(".xls") or (
        not name and data[:8] == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
    )
    if not is_legacy_xls:
        return load_workbook(io.BytesIO(data), read_only=True, data_only=True)

    import xlrd  # local import: only legacy uploads need it
    from xlrd import XL_CELL_DATE

    source = xlrd.open_workbook(file_contents=data)
    converted = Workbook()
    converted.remove(converted.active)
    for source_sheet in source.sheets():
        target = converted.create_sheet(source_sheet.name[:31])
        for row_idx in range(source_sheet.nrows):
            for col_idx in range(source_sheet.ncols):
                cell = source_sheet.cell(row_idx, col_idx)
                value = cell.value
                if cell.ctype == XL_CELL_DATE:
                    value = xlrd.xldate.xldate_as_datetime(value, source.datemode)
                elif cell.ctype == xlrd.XL_CELL_BOOLEAN:
                    value = bool(value)
                target.cell(row=row_idx + 1, column=col_idx + 1, value=value or None)
    return converted


def _sheet_header_map(ws: Any) -> dict[str, int]:
    first = next(ws.iter_rows(min_row=1, max_row=1, values_only=True), ())
    mapping: dict[str, int] = {}
    for idx, value in enumerate(first):
        key = normalize_header(value)
        if key in _HEADER_MAP and key not in mapping:
            mapping[key] = idx
    return mapping


def _column_for_field(header_map: dict[str, int], field: str) -> int | None:
    for header, mapped in _HEADER_MAP.items():
        if mapped == field and header in header_map:
            return header_map[header]
    return None


def _mapped_fields(header_map: dict[str, int]) -> set[str]:
    return {_HEADER_MAP[key] for key in header_map if key in _HEADER_MAP}


def _is_employee_sheet(name: str, header_map: dict[str, int]) -> bool:
    if any(pattern.match(name) for pattern in _EXCLUDED_SHEET_PATTERNS):
        return False
    fields = _mapped_fields(header_map)
    has_identity = "emp_id" in fields and "name" in fields
    has_exit_context = bool(
        {"start_date", "end_date", "latest_lwd_1", "sap_status"} & fields
    ) or "current_project" in fields
    return has_identity and has_exit_context


def list_sheets(data: bytes, file_name: str = "") -> list[dict[str, Any]]:
    """Return only genuine candidate employee sheets, never pivots/metadata/raw HC."""
    wb = open_workbook(data, file_name)
    options: list[dict[str, Any]] = []
    for ws in wb.worksheets:
        header_map = _sheet_header_map(ws)
        if not _is_employee_sheet(ws.title, header_map):
            continue
        detected = 0
        emp_col = _column_for_field(header_map, "emp_id")
        for row in ws.iter_rows(min_row=2, values_only=True):
            if not any(value is not None and str(value).strip() for value in row):
                continue
            if emp_col is None or emp_col >= len(row):
                continue
            if normalize_emp_id(row[emp_col]):
                detected += 1
        options.append({
            "name": ws.title,
            "recordCount": detected,
            "isDefault": ws.title.casefold() == DEFAULT_EXIT_SHEET.casefold(),
        })
    wb.close()
    # Preferred sheet first, then by sheet order from the workbook.
    options.sort(key=lambda item: (not item["isDefault"],))
    return options


def _resolve_sheet(wb: Any, requested: str | None) -> Any:
    if requested:
        for ws in wb.worksheets:
            if ws.title == requested:
                return ws
        for ws in wb.worksheets:
            if ws.title.casefold() == requested.casefold():
                return ws
    for ws in wb.worksheets:
        if ws.title.casefold() == DEFAULT_EXIT_SHEET.casefold():
            return ws
    raise ValueError(f"Worksheet '{requested or DEFAULT_EXIT_SHEET}' was not found")


def _uses_shifted_profile(header_map: dict[str, int]) -> bool:
    fields = _mapped_fields(header_map)
    # Overall_Exit-List: has "1st Latest LWD" headers but no SAP Status / plain
    # "1st LWD" header. Its data has an extra Notice column before the LWDs.
    return (
        "latest_lwd_1" in fields
        and "sap_status" not in fields
        and "1st lwd" not in header_map
        and "notice not in notice" not in header_map
    )


def _field_column(field: str, header_map: dict[str, int], shifted: bool, max_col: int) -> int | None:
    if shifted and field in _SHIFTED_PROFILE:
        idx = _SHIFTED_PROFILE[field]
        return idx if idx is not None and idx < max_col else None
    return _column_for_field(header_map, field)


def _build_values(
    row: tuple[Any, ...],
    header_map: dict[str, int],
    headers: list[str | None],
    shifted: bool,
) -> tuple[dict[str, Any], dict[str, Any], list[str]]:
    values: dict[str, Any] = {}
    raw: dict[str, Any] = {}
    errors: list[str] = []
    max_col = len(row)

    for idx, header in enumerate(headers):
        if header is not None and idx < max_col and row[idx] is not None:
            raw[header] = _json_values({"v": row[idx]})["v"]

    for field in sorted(set(_HEADER_MAP.values()) | set(_SHIFTED_PROFILE)):
        idx = _field_column(field, header_map, shifted, max_col)
        if idx is None or idx >= max_col:
            continue
        value = row[idx]
        if field in _DATE_FIELDS:
            parsed, error = parse_date(value)
            values[field] = parsed
            if error:
                errors.append(f"{field}: {error}")
        else:
            values[field] = clean_text(value)

    raw_emp = clean_text(values.get("emp_id"))
    emp_norm = normalize_emp_id(values.get("emp_id"))
    if not emp_norm:
        errors.append("emp_id: missing or placeholder value")
    else:
        values["emp_id"] = emp_norm
        values["source_emp_id"] = raw_emp
    return values, raw, errors


def parse_workbook(
    data: bytes,
    file_name: str,
    sheet_name: str | None = None,
    existing_emp_ids: set[str] | None = None,
    preview_limit: int = 50,
) -> ParsedWorkbook:
    wb = open_workbook(data, file_name)
    ws = _resolve_sheet(wb, sheet_name)
    sheets = list_sheets(data, file_name)
    headers = list(next(ws.iter_rows(min_row=1, max_row=1, values_only=True), ()))
    header_map = _sheet_header_map(ws)
    shifted = _uses_shifted_profile(header_map)

    parsed_rows: list[ParsedRow] = []
    seen: Counter[str] = Counter()
    duplicates: list[str] = []
    existing = existing_emp_ids or set()

    for row_number, row in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2):
        if not any(value is not None and str(value).strip() for value in row):
            continue
        values, raw, errors = _build_values(row, header_map, headers, shifted)
        emp_id = values.get("emp_id")
        if emp_id:
            seen[emp_id] += 1
            if seen[emp_id] > 1:
                errors.append("emp_id: duplicate within uploaded file")
                if emp_id not in duplicates:
                    duplicates.append(emp_id)
        row_obj = ParsedRow(row_number=row_number, values=values, raw=raw, errors=errors)
        parsed_rows.append(row_obj)

    for row_obj in parsed_rows:
        emp_id = row_obj.values.get("emp_id")
        if row_obj.errors:
            row_obj.status = "invalid"
        elif duplicates and emp_id in duplicates:
            row_obj.status = "invalid"
        else:
            row_obj.status = "valid"
            row_obj.action = "update" if emp_id in existing else "new"

    valid = sum(1 for row in parsed_rows if row.status == "valid")
    invalid = len(parsed_rows) - valid
    summary = {
        "totalRows": len(parsed_rows),
        "validRows": valid,
        "invalidRows": invalid,
        "duplicateEmpIds": len(duplicates),
        "newRecords": sum(1 for row in parsed_rows if row.action == "new"),
        "existingRecords": sum(1 for row in parsed_rows if row.action == "update"),
    }
    result = ParsedWorkbook(
        file_name=file_name,
        sheet_name=ws.title,
        sheets=sheets,
        headers=[normalize_header(h) if h is not None else None for h in headers],
        rows=parsed_rows,
        duplicate_emp_ids=duplicates,
        summary=summary,
    )
    wb.close()
    return result


def existing_emp_ids(db: Session) -> set[str]:
    return set(db.execute(select(ExitedEmployee.emp_id)).scalars().all())


def serialize_exited_employee(row: ExitedEmployee) -> dict[str, Any]:
    def iso(value: Any) -> str | None:
        return value.isoformat() if isinstance(value, (date, datetime)) else (str(value) if value is not None else None)

    return {
        "id": str(row.id),
        "empId": row.emp_id,
        "sourceEmpId": row.source_emp_id,
        "sourceSno": row.source_sno,
        "name": row.name,
        "manager": row.manager,
        "currentProject": row.current_project,
        "role": row.role,
        "officialEmail": row.official_email,
        "designation": row.designation,
        "workMode": row.work_mode,
        "workLocation": row.work_location,
        "startDate": iso(row.start_date),
        "endDate": iso(row.end_date),
        "noticeStatus": row.notice_status,
        "latestLwd1": iso(row.latest_lwd_1),
        "latestLwd2": iso(row.latest_lwd_2),
        "latestLwd3": iso(row.latest_lwd_3),
        "sapStatus": row.sap_status,
        "project1": row.project_1,
        "project2": row.project_2,
        "project3": row.project_3,
        "project4": row.project_4,
        "project5": row.project_5,
        "language": row.language,
        "opsSheet": row.ops_sheet,
        "comments": row.comments,
        "opsComments": row.ops_comments,
        "sourceWorkbook": row.source_workbook,
        "sourceSheet": row.source_sheet,
        "sourceRowNumber": row.source_row_number,
        "sourceHeaders": row.source_headers,
        "importBatchId": row.import_batch_id,
        "createdAt": iso(row.created_at),
        "updatedAt": iso(row.updated_at),
    }


def serialize_import_batch(row: ExitedEmployeeImportBatch) -> dict[str, Any]:
    return {
        "id": str(row.id),
        "batchId": row.batch_key,
        "fileName": row.file_name,
        "sheetName": row.sheet_name,
        "status": row.status,
        "totalRows": row.total_rows,
        "validRows": row.valid_rows,
        "invalidRows": row.invalid_rows,
        "newEmployees": row.new_employees,
        "updatedEmployees": row.updated_employees,
        "failedRows": row.failed_rows,
        "importedBy": row.imported_by,
        "importedByEmail": row.imported_by,
        "importedAt": row.created_at.isoformat() if row.created_at else None,
        "details": row.details,
    }


def commit_parsed(
    db: Session,
    parsed: ParsedWorkbook,
    actor: Any,
    file_name: str,
) -> dict[str, Any]:
    """Upsert valid rows in one transaction; invalid rows are never written."""
    batch_key = f"exit-{uuid.uuid4().hex}"
    valid_rows = [row for row in parsed.rows if row.status == "valid"]
    batch = ExitedEmployeeImportBatch(
        batch_key=batch_key,
        file_name=file_name,
        sheet_name=parsed.sheet_name,
        status="committed",
        total_rows=parsed.summary["totalRows"],
        valid_rows=len(valid_rows),
        invalid_rows=parsed.summary["invalidRows"],
        new_employees=0,
        updated_employees=0,
        failed_rows=0,
        imported_by=getattr(actor, "email", None),
        imported_by_id=getattr(actor, "id", None),
        details={
            "defaultSheet": DEFAULT_EXIT_SHEET,
            "sheets": parsed.sheets,
            "headers": parsed.headers,
            "duplicateEmpIds": parsed.duplicate_emp_ids,
            "rows": [row.to_dict() for row in parsed.rows],
        },
    )
    try:
        db.add(batch)
        db.flush()
        known = set(db.execute(select(ExitedEmployee.emp_id)).scalars().all())
        new_count = 0
        updated_count = 0
        for row in valid_rows:
            emp_id = str(row.values["emp_id"])
            current = db.execute(
                select(ExitedEmployee).where(ExitedEmployee.emp_id == emp_id)
            ).scalar_one_or_none()
            payload = dict(row.values)
            payload.pop("emp_id", None)
            payload.update({
                "import_batch_id": batch_key,
                "source_workbook": file_name,
                "source_sheet": parsed.sheet_name,
                "source_row_number": row.row_number,
                "source_headers": {str(k): str(v) for k, v in enumerate(parsed.headers) if v},
            })
            fields = {k: v for k, v in payload.items() if hasattr(ExitedEmployee, k) and k != "emp_id"}
            if current is None:
                db.add(ExitedEmployee(emp_id=emp_id, **fields))
                known.add(emp_id)
                new_count += 1
            else:
                for key, value in fields.items():
                    setattr(current, key, value)
                current.updated_at = utcnow()
                updated_count += 1
        batch.new_employees = new_count
        batch.updated_employees = updated_count
        db.add(AuditLog(
            actor_user_id=getattr(actor, "id", None),
            actor_email=getattr(actor, "email", None),
            action=AuditAction.CREATE,
            entity_type="exited_employee_import",
            entity_id=batch_key,
            new_values={
                "fileName": file_name,
                "sheetName": parsed.sheet_name,
                "newEmployees": new_count,
                "updatedEmployees": updated_count,
            },
            created_at=utcnow(),
        ))
        db.commit()
    except Exception:
        db.rollback()
        raise
    return {
        "batchId": batch_key,
        "inserted": new_count,
        "updated": updated_count,
        "skipped": parsed.summary["invalidRows"],
        "totalRows": parsed.summary["totalRows"],
        "totalExitedEmployees": len(known),
    }
