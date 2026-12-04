"""Reconstruct the original Project Dashboard workbook from PostgreSQL.

The import pipeline stores two complementary kinds of data:

* ``project_source_rows`` keeps the worksheet, row number and the raw values of
  every row that was present in the original workbook.
* sheet-specific tables (``project_pipeline_records``, ``project_daily_reports``,
  ``project_contacts``, ``project_quality_charter_items`` ...) keep the parsed
  records, and ``projects`` keeps the current editable canonical values.

Export starts from the original workbook template (the same template that was
imported), clears the data region of each worksheet, and writes the current
database values back into the exact original row/column positions.  This keeps
the original worksheet names, headers, column order, widths, frozen panes,
filters, merges, number formats and formulas intact.
"""

from __future__ import annotations

import io
import os
import re
from collections import defaultdict
from copy import copy
from dataclasses import dataclass
from datetime import date, datetime, time
from pathlib import Path
from typing import Any, Iterable

from openpyxl import Workbook, load_workbook
from openpyxl.cell.cell import MergedCell
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.time import utcnow
from app.services import project_analytics
from app.models import (
    ImportBatch,
    LanguageCode,
    OperationalReferenceRow,
    Project,
    ProjectContact,
    ProjectDailyReport,
    ProjectPipelineRecord,
    ProjectQualityCharterItem,
    ProjectRegisterColumn,
    ProjectRegisterValue,
    ProjectSourceRow,
)
from app.models.enums import ImportEntityType, ImportStatus

WORKBOOK_NAME = "Project Dashboard_V1.1.xlsx"
WORKSHEETS = [
    "Dashboard",
    "Draft",
    "Active Projects",
    "Quality Charter",
    "Language Codes",
    "Daily Report",
    "Deprioritized Projects",
    "Not Feasible",
    "Details",
    "TL FMEA",
    "MOM Format",
]

# The row that contains the original column names for each worksheet.
HEADER_ROWS = {
    "Dashboard": 1,
    "Draft": 1,
    "Active Projects": 1,
    "Quality Charter": 3,
    "Language Codes": 1,
    "Daily Report": 2,
    "Deprioritized Projects": 1,
    "Not Feasible": 1,
    "Details": 1,
    "TL FMEA": 1,
    "MOM Format": 1,
}

PROJECT_SHEETS = {
    "Dashboard",
    "Draft",
    "Active Projects",
    "Deprioritized Projects",
    "Not Feasible",
}

# Source worksheet -> database entity.  This is deliberately explicit instead
# of deriving headers from SQLAlchemy column names: the exported headers must
# remain the original Excel headers, not model field names.
SHEET_ENTITY_MAP = {
    "Dashboard": "projects + project_source_rows",
    "Draft": "project_pipeline_records + project_source_rows (+ projects)",
    "Active Projects": "projects + project_source_rows",
    "Quality Charter": "project_quality_charter_items",
    "Language Codes": "language_codes",
    "Daily Report": "project_daily_reports",
    "Deprioritized Projects": "projects + project_source_rows",
    "Not Feasible": "projects + project_source_rows",
    "Details": "project_contacts",
    "TL FMEA": "operational_reference_rows",
    "MOM Format": "operational_reference_rows",
}

# Original Excel column -> editable project field.  The raw fields are used on
# purpose: they preserve the exact source spelling ("TBD", "N/A", blank, ...)
# instead of normalising values.
PROJECT_HEADER_TO_FIELD = {
    "Client": "client_name_raw",
    "Project Name": "name",
    "Project": "name",
    "Entity": "entity_raw",
    "Project Type": "project_type_raw",
    "Project Sub Type": "project_sub_type_raw",
    "Asset Type": "asset_type_raw",
    "Language Count": "language_count_raw",
    "InHouse/Vendor": "inhouse_vendor_raw",
    "Client Lead": "client_lead_raw",
    "HD Manager": "hd_manager_raw",
    "Project Current Stage": "project_current_stage_raw",
    "Project Status": "project_status_raw",
    "RAG": "rag_raw",
    "Work Type": "work_type_raw",
    "SLA": "sla_raw",
    "RFI Date": "rfi_date_raw",
    "RFI Closure date": "rfi_closure_date_raw",
    "Pilot Start Date": "pilot_start_date_raw",
    "Pilot ETA Date": "pilot_eta_date_raw",
    "Pilot Actual Closure Date": "pilot_actual_closure_date_raw",
    "Production Start Date": "production_start_date_raw",
    "Production ETA Date": "production_eta_date_raw",
    "Project Start Date": "production_start_date_raw",
    "Project ETA Date": "production_eta_date_raw",
    "Project Actual Closure Date": "project_actual_closure_date_raw",
    "Project Comments": "project_comments_raw",
    "RFI Comments": "rfi_comments_raw",
    "Pilot Status": "pilot_status_raw",
    "Pilot Comments": "pilot_comments_raw",
    "Pilot Duration in Days": "pilot_duration_days_raw",
    "Project Duration in Days": "project_duration_days_raw",
    "Current Headcount": "current_headcount_reported_raw",
    "Total Project Volume": "total_project_volume_raw",
    "Closed Volume": "closed_volume_raw",
    "Client Backlog": "client_backlog_raw",
    "Planned Volume": "planned_volume_raw",
    "Ingested Volume": "ingested_volume_raw",
    "Planned Volume (In Minutes)": "planned_volume_minutes_raw",
    "Ingested Volume (In Minutes)": "ingested_volume_minutes_raw",
    "Headcount Required": "headcount_required_raw",
    "Headcount Required ": "headcount_required_raw",
    "Headcount Allocated": "headcount_allocated_raw",
    "Average AHT in Minutes": "average_aht_minutes_raw",
    "Rate per task": "rate_per_task_raw",
    "Billing": "billing_raw",
    "HD POC Email": "hd_poc_email_raw",
    "Vendor POC Email": "vendor_poc_email_raw",
    "Client POC Email": "client_poc_email_raw",
}

# Typed fallbacks used when a project was created through the API rather than
# imported from the workbook (the API sets typed dates but not raw dates).
PROJECT_HEADER_TO_TYPED_FIELD = {
    "RFI Date": "rfi_date",
    "RFI Closure date": "rfi_closure_date",
    "Pilot Start Date": "pilot_start_date",
    "Pilot ETA Date": "pilot_eta_date",
    "Pilot Actual Closure Date": "pilot_actual_closure_date",
    "Production Start Date": "production_start_date",
    "Production ETA Date": "production_eta_date",
    "Project Start Date": "production_start_date",
    "Project ETA Date": "production_eta_date",
    "Project Actual Closure Date": "project_actual_closure_date",
}

PIPELINE_HEADER_TO_FIELD = {
    "S.No": "sno_raw",
    "Client": "client_raw",
    "Entity": "entity_raw",
    "Project Name": "project_name_raw",
    "Project Type": "project_type_raw",
    "Asset Type": "asset_type_raw",
    "Language Count": "language_count_raw",
    "InHouse/Vendor": "inhouse_vendor_raw",
    "HD Manager": "hd_manager_raw",
    "RFI Date": "rfi_date_raw",
    "RFI Closure date": "rfi_closure_date_raw",
    "RFI Comments": "rfi_comments_raw",
    "Pilot Start Date": "pilot_start_date_raw",
    "Pilot ETA Date": "pilot_eta_date_raw",
    "Pilot Actual Closure Date": "pilot_actual_closure_date_raw",
    "Pilot Status": "pilot_status_raw",
    "Pilot Comments": "pilot_comments_raw",
    "Project Start Date": "project_start_date_raw",
    "Project ETA Date": "project_eta_date_raw",
    "Project Actual Closure Date": "project_actual_closure_date_raw",
    "Project Status": "project_status_raw",
    "Project Comments": "project_comments_raw",
    "Vendor POC Email": "vendor_poc_email_raw",
    "Client POC Email": "client_poc_email_raw",
}

CONTACT_HEADER_TO_FIELD = {
    "Project Name": "project_name_raw",
    "Team Lead Email": "team_lead_email",
    "QA Lead Email": "qa_lead_email",
    "Training Lead Email": "training_lead_email",
    "Work Type": "work_type_raw",
    "Language": "language_raw",
}

DATE_HEADER_RE = re.compile(r"\b(date|eta|closure|start|end|doj|lwd)\b", re.IGNORECASE)
NUMERIC_HEADER_HINTS = (
    "headcount",
    "volume",
    "duration",
    "rate per task",
    "billing",
    "sla",
    "language count",
    "escalation count",
    "aht",
    "s.no",
    "sl.no",
    "sno",
    "serial",
    "#",
)


@dataclass
class ExportResult:
    content: bytes
    filename: str
    batch_id: str | None
    reconciliation: dict[str, Any]


def _template_candidates(filename: str) -> Iterable[Path]:
    env_path = os.environ.get("PROJECT_WORKBOOK_TEMPLATE")
    if env_path:
        yield Path(env_path)
    here = Path(__file__).resolve()
    yield here.parents[1] / "templates" / filename
    yield here.parents[3] / filename
    yield Path.cwd() / filename
    yield Path.cwd().parent / filename
    yield Path("/app") / filename


def _load_template(filename: str) -> tuple[Any, str | None]:
    for candidate in _template_candidates(filename):
        if candidate.is_file():
            return load_workbook(candidate, data_only=False), str(candidate)
    return None, None


def _latest_batch(db: Session) -> ImportBatch | None:
    return (
        db.execute(
            select(ImportBatch)
            .where(
                ImportBatch.entity_type == ImportEntityType.PROJECT_WORKBOOK,
                ImportBatch.status == ImportStatus.COMMITTED,
            )
            .order_by(ImportBatch.committed_at.desc().nullslast(), ImportBatch.created_at.desc())
            .limit(1)
        )
        .scalars()
        .first()
    )


def _headers(ws, header_row: int) -> list[str]:
    headers: list[str] = []
    for col in range(1, ws.max_column + 1):
        value = ws.cell(header_row, col).value
        if value is None or str(value).strip() == "":
            # Preserve placeholders only until the final real header.
            headers.append(f"Column {col}")
        else:
            headers.append(str(value))
    while headers and headers[-1].startswith("Column "):
        headers.pop()
    return headers


def _lookup(row: dict[str, Any], header: str) -> Any:
    if header in row:
        return row[header]
    stripped = header.strip()
    if stripped in row:
        return row[stripped]
    # Case/space-insensitive last resort for legacy JSON payloads.
    key = re.sub(r"\s+", " ", stripped).strip().lower()
    for k, value in row.items():
        if re.sub(r"\s+", " ", str(k)).strip().lower() == key:
            return value
    return None


def _parse_datetime(value: Any) -> datetime | None:
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        return value
    if isinstance(value, date):
        return datetime.combine(value, time.min)
    text = str(value).strip()
    if not text or text.upper() in {"TBD", "N/A", "NA", "NOT APPLICABLE", "-"}:
        return None
    for fmt in (
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%dT%H:%M:%S",
        "%Y-%m-%d",
        "%d-%m-%Y",
        "%d/%m/%Y",
        "%m/%d/%Y",
        "%d-%b-%Y",
        "%d %b %Y",
        "%d-%b-%y",
    ):
        try:
            return datetime.strptime(text, fmt)
        except ValueError:
            continue
    return None


def _as_number(value: Any) -> int | float | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return value
    text = str(value).strip().replace(",", "")
    if text == "" or text.upper() in {"TBD", "N/A", "NA", "NOT APPLICABLE", "-"}:
        return None
    try:
        number = float(text)
        return int(number) if number.is_integer() else number
    except ValueError:
        return None


def _coerce(value: Any, template_value: Any, header: str) -> Any:
    """Write a DB value back using the original workbook cell's intended type."""
    if value is None:
        return None
    if isinstance(value, (datetime, date)):
        return value
    if isinstance(value, (int, float, bool)):
        return value

    is_date_header = bool(DATE_HEADER_RE.search(header or ""))
    template_is_date = isinstance(template_value, (datetime, date))
    if is_date_header or template_is_date:
        parsed = _parse_datetime(value)
        if parsed is not None:
            return parsed
        # Keep "TBD"/"N/A"/blank-like source text exactly as stored.
        return value

    header_l = (header or "").lower()
    if template_value is not None and isinstance(template_value, (int, float)) and not isinstance(template_value, bool):
        number = _as_number(value)
        if number is not None:
            return number
    if any(hint in header_l for hint in NUMERIC_HEADER_HINTS):
        number = _as_number(value)
        if number is not None:
            return number
    # The import pipeline trims surrounding whitespace. Restore the original
    # spelling when the value is otherwise unchanged so the workbook round
    # trips exactly.
    if isinstance(value, str) and isinstance(template_value, str) and value == template_value.strip() and value != template_value:
        return template_value
    return value


def _is_formula_cell(cell) -> bool:
    return isinstance(cell.value, str) and cell.value.startswith("=")


def _clear_data_region(ws, header_row: int, first_col: int = 1, last_col: int | None = None) -> None:
    last_col = last_col or max(ws.max_column, 1)
    for row in range(header_row + 1, ws.max_row + 1):
        for col in range(first_col, last_col + 1):
            cell = ws.cell(row, col)
            if isinstance(cell, MergedCell) or _is_formula_cell(cell):
                continue
            cell.value = None


def _snapshot_values(ws, first_row: int = 1) -> dict[tuple[int, int], Any]:
    return {
        (row, col): ws.cell(row, col).value
        for row in range(first_row, ws.max_row + 1)
        for col in range(1, ws.max_column + 1)
        if not isinstance(ws.cell(row, col), MergedCell)
    }


def _set_cell(
    ws,
    row: int,
    col: int,
    value: Any,
    header: str,
    template_value: Any = None,
) -> None:
    cell = ws.cell(row, col)
    if isinstance(cell, MergedCell) or _is_formula_cell(cell):
        return
    if template_value is None:
        template_value = None if isinstance(cell, MergedCell) else cell.value
    coerced = _coerce(value, template_value, header)
    cell.value = coerced
    if isinstance(coerced, (datetime, date)) and cell.number_format in (None, "", "General"):
        cell.number_format = _date_format_for_column(ws, col)


def _date_format_for_column(ws, col: int) -> str:
    for row in range(1, ws.max_row + 1):
        fmt = ws.cell(row, col).number_format
        if fmt and fmt != "General" and ("y" in fmt.lower() or "d" in fmt.lower()):
            return fmt
    return "d-mmm-yy"


def _copy_row_style(ws, source_row: int, target_row: int, last_col: int) -> None:
    if source_row < 1 or source_row > ws.max_row:
        return
    for col in range(1, last_col + 1):
        source = ws.cell(source_row, col)
        target = ws.cell(target_row, col)
        if isinstance(target, MergedCell):
            continue
        target._style = copy(source._style)
        if source.has_style:
            target.number_format = source.number_format


def _next_serial(rows: list[ProjectSourceRow], values_by_row: dict[int, dict[str, Any]]) -> int:
    highest = 0
    for source in rows:
        raw = _lookup(values_by_row.get(source.source_row_number, {}), "S.No")
        number = _as_number(raw)
        if isinstance(number, (int, float)):
            highest = max(highest, int(number))
    for values in values_by_row.values():
        number = _as_number(_lookup(values, "S.No"))
        if isinstance(number, (int, float)):
            highest = max(highest, int(number))
    return highest + 1


def _normalise_whitespace(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip()


def _project_value(project: Project, header: str) -> Any:
    attr = PROJECT_HEADER_TO_FIELD.get(header) or PROJECT_HEADER_TO_FIELD.get(header.strip())
    if attr:
        value = getattr(project, attr, None)
        if value is not None:
            return value
    typed = PROJECT_HEADER_TO_TYPED_FIELD.get(header) or PROJECT_HEADER_TO_TYPED_FIELD.get(header.strip())
    if typed:
        value = getattr(project, typed, None)
        if value is not None:
            return value
    raw_source = project.raw_source or {}
    value = _lookup(raw_source, header)
    if value is not None:
        return value
    if header == "Client" and project.client is not None:
        return project.client.name
    return None


def _project_row_values(
    project: Project,
    source_row: ProjectSourceRow,
    sheet: str,
    headers: list[str],
    pipeline: ProjectPipelineRecord | None = None,
) -> dict[str, Any]:
    values = dict(source_row.original_row or {})

    # Draft has a dedicated record table with more complete source fields.
    if pipeline is not None:
        for header, attr in PIPELINE_HEADER_TO_FIELD.items():
            value = getattr(pipeline, attr, None)
            if value is not None:
                values[header] = value

    is_primary_source = (
        project.source_worksheet == sheet
        and project.source_row_number == source_row.source_row_number
    )
    if is_primary_source:
        # Edits made through /projects/{id}/workbook update both the canonical
        # fields and raw_source.  Overlay raw_source first so blanks/clears are
        # honoured, then the canonical fields for the columns the edit endpoint
        # stores directly (notably Project Name).
        if project.raw_source:
            for header, value in project.raw_source.items():
                values[header] = value
        for header in headers:
            value = _project_value(project, header)
            if value is not None:
                values[header] = value
        # The import canonicalises whitespace in project names. Keep the
        # original workbook spelling when the canonical name differs only by
        # whitespace; genuine renames still take precedence.
        for header in headers:
            if header.strip() != "Project Name":
                continue
            raw_name = _lookup(source_row.original_row or {}, header)
            if (
                isinstance(raw_name, str)
                and isinstance(project.name, str)
                and _normalise_whitespace(raw_name) == _normalise_whitespace(project.name)
            ):
                values[header] = raw_name
    return values


def _append_project_row(
    ws,
    row: int,
    project: Project,
    sheet: str,
    headers: list[str],
    serial: int,
) -> dict[str, Any]:
    values: dict[str, Any] = {}
    for header in headers:
        if header == "S.No":
            values[header] = serial
        else:
            values[header] = _project_value(project, header)
    return values


def _write_row(
    ws,
    row: int,
    headers: list[str],
    values: dict[str, Any],
    start_col: int = 1,
    template_values: dict[tuple[int, int], Any] | None = None,
) -> dict[str, Any]:
    written: dict[str, Any] = {}
    for offset, header in enumerate(headers):
        col = start_col + offset
        value = _lookup(values, header)
        template_value = (template_values or {}).get((row, col))
        _set_cell(ws, row, col, value, header, template_value)
        written[header] = None if isinstance(ws.cell(row, col), MergedCell) else ws.cell(row, col).value
    return written


def _project_sheet_rows(
    db: Session,
    batch: ImportBatch,
    sheet: str,
    projects_by_id: dict[Any, Project],
    pipeline_by_row: dict[int, ProjectPipelineRecord],
) -> list[tuple[int, dict[str, Any], Project | None, ProjectSourceRow | None]]:
    source_rows = (
        db.execute(
            select(ProjectSourceRow)
            .where(
                ProjectSourceRow.import_batch_id == batch.id,
                ProjectSourceRow.source_worksheet == sheet,
            )
            .order_by(ProjectSourceRow.source_row_number)
        )
        .scalars()
        .all()
    )
    out: list[tuple[int, dict[str, Any], Project | None, ProjectSourceRow | None]] = []
    for source in source_rows:
        project = projects_by_id.get(source.canonical_project_id)
        pipeline = pipeline_by_row.get(source.source_row_number) if sheet == "Draft" else None
        out.append((source.source_row_number, {}, project, source))
        if project is not None:
            out[-1] = (
                source.source_row_number,
                _project_row_values(project, source, sheet, [], pipeline),
                project,
                source,
            )
    return out


def _linked_project_ids(db: Session, batch_id) -> set[Any]:
    return set(
        db.execute(
            select(ProjectSourceRow.canonical_project_id).where(
                ProjectSourceRow.import_batch_id == batch_id,
                ProjectSourceRow.canonical_project_id.is_not(None),
            )
        ).scalars()
    )


def _new_projects(db: Session, batch: ImportBatch, linked_ids: set[Any]) -> list[Project]:
    cutoff = batch.committed_at or batch.created_at
    rows = (
        db.execute(
            select(Project)
            .where(
                Project.deleted_at.is_(None),
                Project.created_at > cutoff,
            )
            .order_by(Project.created_at, Project.project_code)
        )
        .scalars()
        .all()
    )
    return [p for p in rows if p.id not in linked_ids]


def _target_sheet(project: Project) -> str:
    if project.source_worksheet in PROJECT_SHEETS:
        return project.source_worksheet
    classification = (project.lifecycle_classification or "").lower()
    if classification == "deprioritized":
        return "Deprioritized Projects"
    if classification == "not_feasible":
        return "Not Feasible"
    if project.is_draft_pipeline:
        return "Draft"
    return "Active Projects"


def _ensure_sheet(wb, name: str, headers: list[str] | None = None):
    if name in wb.sheetnames:
        return wb[name]
    ws = wb.create_sheet(name)
    if headers:
        ws.append(headers)
    return ws


def _build_from_scratch(sheet_headers: dict[str, list[str]]) -> Any:
    wb = Workbook()
    wb.remove(wb.active)
    for name in WORKSHEETS:
        ws = wb.create_sheet(name)
        row = HEADER_ROWS.get(name, 1)
        headers = sheet_headers.get(name, [])
        for index, header in enumerate(headers, start=1):
            cell = ws.cell(row, index, header)
            cell.font = Font(bold=True)
            cell.fill = PatternFill("solid", fgColor="D9E1F2")
            cell.alignment = Alignment(wrap_text=True, vertical="top")
            ws.freeze_panes = ws.cell(row + 1, 1)
            ws.column_dimensions[get_column_letter(index)].width = 20
    return wb


def _expected_headers_from_source(
    db: Session,
    batch_id,
    sheet: str,
) -> list[str]:
    row = (
        db.execute(
            select(ProjectSourceRow)
            .where(
                ProjectSourceRow.import_batch_id == batch_id,
                ProjectSourceRow.source_worksheet == sheet,
            )
            .order_by(ProjectSourceRow.source_row_number)
            .limit(1)
        )
        .scalars()
        .first()
    )
    if row and row.original_headers:
        return list(row.original_headers)
    if sheet == "Quality Charter":
        return ["Phase 1 – Feasibility Assessment", "Due Date", "Status", "Enabler"]
    if sheet == "Language Codes":
        return ["Languages", "Code"]
    if sheet == "Details":
        return ["Project Name", "Team Lead Email", "QA Lead Email", "Training Lead Email", "Work Type", "Language"]
    return []


def _daily_columns(ws) -> list[tuple[int, str, date | None]]:
    headers = _headers(ws, 2)
    columns: list[tuple[int, str, date | None]] = []
    for col in range(1, ws.max_column + 1):
        cell = ws.cell(1, col)
        if isinstance(cell, MergedCell):
            continue
        value = cell.value
        header = headers[col - 1] if col - 1 < len(headers) else f"Column {col}"
        day = None
        if isinstance(value, datetime):
            day = value.date()
        elif isinstance(value, date):
            day = value
        else:
            parsed = _parse_datetime(value)
            if parsed is not None and re.search(r"\d", str(value)):
                day = parsed.date()
        if day is not None:
            columns.append((col, header, day))
    return columns


def _daily_rows(
    db: Session,
    batch: ImportBatch,
    source_rows: list[ProjectSourceRow],
) -> tuple[dict[int, dict[str, Any]], dict[int, list[ProjectDailyReport]], set[int]]:
    records = (
        db.execute(
            select(ProjectDailyReport)
            .where(ProjectDailyReport.import_batch_id == batch.id)
            .order_by(ProjectDailyReport.source_row_number, ProjectDailyReport.report_date, ProjectDailyReport.id)
        )
        .scalars()
        .all()
    )
    by_row: dict[int, list[ProjectDailyReport]] = defaultdict(list)
    for record in records:
        if record.source_row_number is not None:
            by_row[record.source_row_number].append(record)

    values_by_row: dict[int, dict[str, Any]] = {}
    for source in source_rows:
        values = dict(source.original_row or {})
        values_by_row[source.source_row_number] = values
    for row_number, row_records in by_row.items():
        if row_number not in values_by_row:
            first = row_records[0]
            values_by_row[row_number] = {
                "Sl.No": None,
                "Project": first.project_name_raw,
                "Stage": first.stage_raw,
                "Status": first.status_raw,
                "Vendor / In house": first.vendor_inhouse_raw,
                "Manager": first.manager_raw,
                "RAG": first.rag_raw,
                "Client Escalation Count": first.client_escalation_count_raw,
                "Escalation Status": first.escalation_status_raw,
                "Status/Comments": None,
            }
        first = row_records[0]
        base = values_by_row[row_number]
        for header, attr in (
            ("Project", "project_name_raw"),
            ("Stage", "stage_raw"),
            ("Status", "status_raw"),
            ("Vendor / In house", "vendor_inhouse_raw"),
            ("Manager", "manager_raw"),
            ("RAG", "rag_raw"),
            ("Client Escalation Count", "client_escalation_count_raw"),
            ("Escalation Status", "escalation_status_raw"),
        ):
            value = getattr(first, attr, None)
            if value is not None:
                base[header] = value
    return values_by_row, by_row, set(values_by_row)


def _write_daily_report(
    ws,
    values_by_row,
    by_row,
    batch_id,
    template_values: dict[tuple[int, int], Any] | None = None,
) -> list[dict[str, Any]]:
    headers = _headers(ws, 2)
    columns = _daily_columns(ws)
    header_counts = defaultdict(int)
    for header in headers:
        header_counts[header] += 1
    seen_count: dict[str, int] = defaultdict(int)
    duplicate_last: dict[int, bool] = {}
    for col, header, _day in columns:
        seen_count[header] += 1
        duplicate_last[col] = seen_count[header] == header_counts[header]

    written_rows: list[dict[str, Any]] = []
    for row_number in sorted(values_by_row):
        values = dict(values_by_row[row_number])
        row_records = by_row.get(row_number, [])
        by_date: dict[date, ProjectDailyReport] = {}
        for record in row_records:
            if record.report_date is not None:
                by_date[record.report_date] = record
        for col, header, day in columns:
            if day is None:
                continue
            record = by_date.get(day)
            if record is None:
                continue
            value = record.status_comment_raw
            # Duplicate Excel headers ("Status/Comments") collapse in JSONB,
            # so the import can only keep the last column.  The earlier
            # duplicate columns are recovered from the stored template row so
            # that neither dated update is lost.
            if not duplicate_last.get(col, True):
                template_value = (template_values or {}).get((row_number, col))
                if template_value not in (None, ""):
                    value = template_value
            values[header] = value
        written = _write_row(ws, row_number, headers, values, template_values=template_values)
        # Duplicate dated headers cannot be written through the values dict
        # (they share the same key), so set every dated column directly.
        for col, header, day in columns:
            if day is None:
                continue
            record = by_date.get(day)
            if record is not None:
                value = record.status_comment_raw
            elif not duplicate_last.get(col, True):
                value = (template_values or {}).get((row_number, col))
            else:
                value = (values_by_row.get(row_number) or {}).get(header)
            if not duplicate_last.get(col, True):
                template_value = (template_values or {}).get((row_number, col))
                if template_value not in (None, ""):
                    value = template_value
            _set_cell(ws, row_number, col, value, header, (template_values or {}).get((row_number, col)))
            written[f"{header} ({ws.cell(1, col).value})" if isinstance(ws.cell(1, col).value, (date, datetime)) else f"{header}@{col}"] = ws.cell(row_number, col).value
        written_rows.append({"rowNumber": row_number, **written})
    return written_rows


def _write_quality_charter(
    ws,
    items: list[ProjectQualityCharterItem],
    template_values: dict[tuple[int, int], Any] | None = None,
) -> list[dict[str, Any]]:
    headers = _headers(ws, HEADER_ROWS["Quality Charter"])[:4]
    if len(headers) < 4:
        headers = ["Phase 1 – Feasibility Assessment", "Due Date", "Status", "Enabler"]
    written_rows: list[dict[str, Any]] = []
    for item in items:
        if item.source_row_number is None:
            continue
        values = {
            headers[0]: item.activity_raw or item.phase_raw,
            headers[1]: item.due_date_raw or (item.due_date.isoformat() if item.due_date else None),
            headers[2]: item.status_raw,
            headers[3]: item.enabler_raw,
        }
        written = _write_row(
            ws, item.source_row_number, headers[:4], values, template_values=template_values
        )
        written_rows.append({"rowNumber": item.source_row_number, **written})
    return written_rows


def _write_details(
    ws,
    contacts: list[ProjectContact],
    template_values: dict[tuple[int, int], Any] | None = None,
) -> list[dict[str, Any]]:
    headers = _headers(ws, HEADER_ROWS["Details"])
    written_rows: list[dict[str, Any]] = []
    for contact in contacts:
        if contact.source_row_number is None:
            continue
        values = {header: getattr(contact, attr, None) for header, attr in CONTACT_HEADER_TO_FIELD.items()}
        for key, value in (contact.original_row or {}).items():
            values.setdefault(key, value)
        written = _write_row(
            ws, contact.source_row_number, headers, values, template_values=template_values
        )
        written_rows.append({"rowNumber": contact.source_row_number, **written})
    return written_rows


def _write_language_codes(
    ws,
    codes: list[LanguageCode],
    template_values: dict[tuple[int, int], Any] | None = None,
) -> list[dict[str, Any]]:
    headers = _headers(ws, HEADER_ROWS["Language Codes"])
    used_rows = {code.source_row_number for code in codes if code.source_row_number}
    next_row = (max(used_rows) + 1) if used_rows else HEADER_ROWS["Language Codes"] + 1
    written_rows: list[dict[str, Any]] = []
    for code in codes:
        row = code.source_row_number or next_row
        if not code.source_row_number:
            next_row += 1
            _copy_row_style(ws, row - 1, row, len(headers))
        written = _write_row(
            ws, row, headers, {"Languages": code.language, "Code": code.code}, template_values=template_values
        )
        written_rows.append({"rowNumber": row, **written})
    return written_rows


def _write_operational(
    ws,
    rows: list[OperationalReferenceRow],
    template_values: dict[tuple[int, int], Any] | None = None,
) -> list[dict[str, Any]]:
    header_row = HEADER_ROWS.get(ws.title, 1)
    headers = _headers(ws, header_row)
    written_rows: list[dict[str, Any]] = []
    for record in rows:
        if record.source_row_number is None:
            continue
        # These worksheets are free-form, so write by original column order
        # rather than relying on JSONB key ordering.
        source_headers = list(record.original_headers or headers)
        values = [record.original_row.get(header) for header in source_headers]
        written: dict[str, Any] = {}
        for index, value in enumerate(values):
            header = headers[index] if index < len(headers) else f"Column {index + 1}"
            # MOM Format and similar free-form sheets use the row label in the
            # first column ("Date", "Agenda", ...) to describe the other cells.
            row_label = values[0] if values else None
            coerce_header = str(row_label) if index > 0 and isinstance(row_label, str) else header
            _set_cell(
                ws,
                record.source_row_number,
                index + 1,
                value,
                coerce_header,
                (template_values or {}).get((record.source_row_number, index + 1)),
            )
            written[header] = ws.cell(record.source_row_number, index + 1).value
        written_rows.append({"rowNumber": record.source_row_number, **written})
    return written_rows


def _project_rows_for_sheet(
    db: Session,
    batch: ImportBatch,
    sheet: str,
    ws,
    projects_by_id: dict[Any, Project],
) -> tuple[list[tuple[int, dict[str, Any]]], list[dict[str, Any]]]:
    headers = _headers(ws, HEADER_ROWS[sheet])
    source_rows = (
        db.execute(
            select(ProjectSourceRow)
            .where(
                ProjectSourceRow.import_batch_id == batch.id,
                ProjectSourceRow.source_worksheet == sheet,
            )
            .order_by(ProjectSourceRow.source_row_number)
        )
        .scalars()
        .all()
    )
    pipeline_by_row: dict[int, ProjectPipelineRecord] = {}
    if sheet == "Draft":
        for record in (
            db.execute(
                select(ProjectPipelineRecord)
                .where(
                    ProjectPipelineRecord.import_batch_id == batch.id,
                    ProjectPipelineRecord.source_worksheet == sheet,
                )
                .order_by(ProjectPipelineRecord.source_row_number)
            )
            .scalars()
            .all()
        ):
            if record.source_row_number is not None:
                pipeline_by_row[record.source_row_number] = record

    rows: list[tuple[int, dict[str, Any]]] = []
    for source in source_rows:
        project = projects_by_id.get(source.canonical_project_id)
        pipeline = pipeline_by_row.get(source.source_row_number)
        if project is not None:
            values = _project_row_values(project, source, sheet, headers, pipeline)
        elif pipeline is not None:
            values = dict(source.original_row or {})
            for header, attr in PIPELINE_HEADER_TO_FIELD.items():
                value = getattr(pipeline, attr, None)
                if value is not None:
                    values[header] = value
        else:
            values = dict(source.original_row or {})
        rows.append((source.source_row_number, values))

    # Projects added through the dashboard after this workbook import are
    # appended to the worksheet that matches their lifecycle classification.
    new_rows: list[dict[str, Any]] = []
    linked_ids = {source.canonical_project_id for source in source_rows if source.canonical_project_id}
    for project in _new_projects(db, batch, _linked_project_ids(db, batch.id)):
        if _target_sheet(project) != sheet:
            continue
        if project.id in linked_ids:
            continue
        serial = _next_serial(source_rows, {row: values for row, values in rows})
        new_row_number = (max((row for row, _ in rows), default=HEADER_ROWS[sheet]) + 1) + len(new_rows)
        values = _append_project_row(ws, new_row_number, project, sheet, headers, serial)
        rows.append((new_row_number, values))
        new_rows.append({"rowNumber": new_row_number, "projectId": str(project.id), "projectName": project.name})
        linked_ids.add(project.id)
        _copy_row_style(ws, new_row_number - 1, new_row_number, len(headers))
    return rows, new_rows


def _update_table_ranges(ws, last_row: int, last_col: int) -> None:
    for name in list(ws.tables.keys()):
        table = ws.tables[name]
        if table.ref is None:
            continue
        try:
            existing_last_row = int(re.search(r"(\d+)$", table.ref).group(1))
        except Exception:
            continue
        if last_row > existing_last_row:
            start = table.ref.split(":")[0]
            table.ref = f"{start}:{get_column_letter(last_col)}{last_row}"


REGISTER_EXPORT_HEADERS = [
    "S.No",
    "Client",
    "Project Name",
    "InHouse/Vendor",
    "Client Lead",
    "HD Manager",
    "Project Current Stage",
    "RFI Date",
    "RFI Closure date",
    "RFI/RFP Status",
    "RFI Comments",
    "Pilot Start Date",
    "Pilot ETA Date",
    "Pilot Actual Closure Date",
    "Pilot Status",
    "Pilot Comments",
    "Production Start Date",
    "Production ETA Date",
    "Project Actual Closure Date",
    "Project Status",
    "Work Type",
    "Current Headcount",
    "Total Project Volume",
    "Closed Volume",
    "Client Backlog",
    "SLA",
]

REGISTER_DATE_HEADERS = {
    "RFI Date", "RFI Closure date", "Pilot Start Date", "Pilot ETA Date",
    "Pilot Actual Closure Date", "Production Start Date", "Production ETA Date",
    "Project Actual Closure Date",
}
REGISTER_NUMBER_HEADERS = {"Current Headcount", "Total Project Volume", "Closed Volume", "Client Backlog"}


def _register_project_value(project: Project, header: str) -> Any:
    # S.No handled by caller
    if header == "S.No":
        return None
    field = PROJECT_HEADER_TO_FIELD.get(header)
    if field:
        value = getattr(project, field, None)
        if value is not None and str(value).strip() != "":
            if header in REGISTER_DATE_HEADERS:
                parsed = _parse_datetime(value)
                return parsed.date() if parsed else value
            if header in REGISTER_NUMBER_HEADERS:
                raw = str(value).replace(",", "").strip()
                try:
                    if "." in raw:
                        return float(raw)
                    return int(raw)
                except Exception:
                    return value
            return value
        typed_field = PROJECT_HEADER_TO_TYPED_FIELD.get(header)
        if typed_field:
            typed = getattr(project, typed_field, None)
            if typed is not None:
                return typed
    # fall back to raw_source
    raw = (project.raw_source or {}).get(header)
    if raw is not None and str(raw).strip() != "":
        if header in REGISTER_DATE_HEADERS:
            parsed = _parse_datetime(raw)
            return parsed.date() if parsed else raw
        if header in REGISTER_NUMBER_HEADERS:
            text = str(raw).replace(",", "").strip()
            try:
                return int(text) if "." not in text else float(text)
            except Exception:
                return raw
        return raw
    return None


def _build_project_register_sheet(
    wb: Workbook,
    db: Session,
    scope: str,
    filters: dict[str, Any] | None,
) -> dict[str, Any]:
    filters = filters or {}
    # Canonical project scope: same as analytics/register.
    q = db.query(Project).filter(
        Project.deleted_at.is_(None),
        Project.source_worksheet == "Active Projects",
    )
    if scope == "current_view":
        q = project_analytics._apply_filters(q, filters)
    projects = q.order_by(Project.source_row_number.asc().nullslast(), Project.created_at.asc()).all()

    if scope == "current_view":
        stage_filter = filters.get("stage")
        status_filter = filters.get("status")
        health_filter = filters.get("health")
        if stage_filter:
            projects = [p for p in projects if project_analytics.canonical_stage(p.project_current_stage_raw) == stage_filter or (p.project_current_stage_raw or "").strip() == stage_filter]
        if status_filter:
            projects = [p for p in projects if project_analytics.canonical_status(p) == status_filter or (p.project_status_raw or "").strip() == status_filter]
        if health_filter == "delayed_at_risk":
            projects = [p for p in projects if project_analytics.is_delayed_or_at_risk(p)]

    custom_columns = db.execute(select(ProjectRegisterColumn).order_by(ProjectRegisterColumn.position, ProjectRegisterColumn.created_at)).scalars().all()
    custom_keys = [c.key for c in custom_columns]
    custom_headers = [c.label for c in custom_columns]

    headers = REGISTER_EXPORT_HEADERS + custom_headers
    ws_name = "Project Register"
    if ws_name in wb.sheetnames:
        del wb[ws_name]
    ws = wb.create_sheet(ws_name, 0)

    header_font = Font(bold=True, color="FFFFFF")
    header_fill = PatternFill("solid", fgColor="1F4E78")
    header_align = Alignment(horizontal="center", vertical="center", wrap_text=True)

    for col_idx, header in enumerate(headers, start=1):
        cell = ws.cell(row=1, column=col_idx, value=header)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = header_align

    # Preload custom values
    project_ids = [p.id for p in projects]
    values_by_project: dict[str, dict[int, str]] = defaultdict(dict)
    if project_ids and custom_columns:
        col_ids = [c.id for c in custom_columns]
        rows = db.execute(
            select(ProjectRegisterValue).where(
                ProjectRegisterValue.project_id.in_(project_ids),
                ProjectRegisterValue.column_id.in_(col_ids),
            )
        ).scalars().all()
        for rv in rows:
            values_by_project[str(rv.project_id)][rv.column_id] = rv.value

    for row_idx, project in enumerate(projects, start=2):
        for col_idx, header in enumerate(headers, start=1):
            if header == "S.No":
                value = row_idx - 1
            elif header in REGISTER_EXPORT_HEADERS:
                value = _register_project_value(project, header)
            else:
                # custom column
                cc_idx = col_idx - len(REGISTER_EXPORT_HEADERS) - 1
                col = custom_columns[cc_idx] if 0 <= cc_idx < len(custom_columns) else None
                value = values_by_project.get(str(project.id), {}).get(col.id) if col else None
                if value is not None and col is not None:
                    if col.data_type == "number":
                        try:
                            value = float(value) if "." in str(value) else int(value)
                        except Exception:
                            pass
                    elif col.data_type == "date":
                        parsed = _parse_datetime(value)
                        value = parsed.date() if parsed else value
            cell = ws.cell(row=row_idx, column=col_idx, value=value)
            if header in REGISTER_DATE_HEADERS or (header in custom_headers and any(c.label == header and c.data_type == "date" for c in custom_columns)):
                if isinstance(value, (datetime, date)):
                    cell.number_format = "yyyy-mm-dd"
            if header in {"RFI Comments", "Pilot Comments"} or (header in custom_headers and any(c.label == header and c.data_type == "text" for c in custom_columns)):
                cell.alignment = Alignment(wrap_text=True, vertical="top")

    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(headers))}{max(len(projects) + 1, 1)}"

    # sensible widths
    for col_idx, header in enumerate(headers, start=1):
        width = 14
        if header in {"Project Name", "RFI Comments", "Pilot Comments"}:
            width = 36
        elif header in {"Client", "HD Manager", "Client Lead", "Work Type", "Project Status"}:
            width = 20
        elif header in custom_headers:
            width = 18
        ws.column_dimensions[get_column_letter(col_idx)].width = width

    return {
        "sheet": ws_name,
        "rows": len(projects),
        "headers": headers,
        "customColumns": custom_headers,
    }


def build_project_workbook(
    db: Session,
    *,
    include_reconciliation: bool = True,
    scope: str = "all",
    filters: dict[str, Any] | None = None,
) -> ExportResult:
    filters = filters or {}
    batch = _latest_batch(db)

    if batch is None:
        wb = Workbook()
        # remove default sheet; we'll add Project Register
        if "Sheet" in wb.sheetnames and len(wb.sheetnames) == 1:
            wb.remove(wb["Sheet"])
        register_info = _build_project_register_sheet(wb, db, scope=scope, filters=filters)
        now = utcnow()
        filename = f"FALLKM_Project_Register_{now.strftime('%Y-%m-%d_%H-%M')}.xlsx"
        buffer = io.BytesIO()
        wb.save(buffer)
        return ExportResult(
            content=buffer.getvalue(),
            filename=filename,
            batch_id=None,
            reconciliation={
                "generatedAt": now.isoformat(),
                "fileName": filename,
                "templateAvailable": False,
                "sheetCount": len(wb.sheetnames),
                "sheetNames": list(wb.sheetnames),
                "rowCount": register_info["rows"],
                "registerSheet": register_info,
                "scope": scope,
                "filters": {k: v for k, v in filters.items() if v},
            },
        )

    template, template_path = _load_template(batch.original_file_name or WORKBOOK_NAME)
    if template is None and (batch.original_file_name or WORKBOOK_NAME) != WORKBOOK_NAME:
        template, template_path = _load_template(WORKBOOK_NAME)
    if template is None:
        sheet_headers = {
            sheet: _expected_headers_from_source(db, batch.id, sheet) for sheet in WORKSHEETS
        }
        wb = _build_from_scratch(sheet_headers)
    else:
        wb = template

    # Ensure all eleven original worksheets exist, even when the template was
    # older/newer than the import metadata.
    for sheet in WORKSHEETS:
        if sheet not in wb.sheetnames:
            _ensure_sheet(wb, sheet, _expected_headers_from_source(db, batch.id, sheet))

    project_ids = set(
        db.execute(
            select(ProjectSourceRow.canonical_project_id).where(
                ProjectSourceRow.import_batch_id == batch.id,
                ProjectSourceRow.canonical_project_id.is_not(None),
            )
        ).scalars()
    )
    project_ids |= {
        p.id
        for p in _new_projects(db, batch, _linked_project_ids(db, batch.id))
    }
    projects = (
        db.execute(select(Project).where(Project.id.in_(project_ids))).scalars().all()
        if project_ids
        else []
    )
    projects_by_id = {project.id: project for project in projects}

    expected: dict[str, dict[str, Any]] = {}
    written_by_sheet: dict[str, list[dict[str, Any]]] = {}
    new_rows_by_sheet: dict[str, list[dict[str, Any]]] = {}

    for sheet in PROJECT_SHEETS:
        ws = wb[sheet]
        header_row = HEADER_ROWS[sheet]
        headers = _headers(ws, header_row)
        sheet_template_values = _snapshot_values(ws, header_row + 1)
        _clear_data_region(ws, header_row)
        rows, new_rows = _project_rows_for_sheet(db, batch, sheet, ws, projects_by_id)
        rows.sort(key=lambda item: item[0])
        written: list[dict[str, Any]] = []
        for row_number, values in rows:
            row_written = _write_row(
                ws, row_number, headers, values, template_values=sheet_template_values
            )
            written.append({"rowNumber": row_number, **row_written})
        last_row = max((row for row, _ in rows), default=header_row)
        _update_table_ranges(ws, last_row, len(headers))
        written_by_sheet[sheet] = written
        new_rows_by_sheet[sheet] = new_rows
        expected[sheet] = {
            "entity": SHEET_ENTITY_MAP[sheet],
            "headerRow": header_row,
            "headers": headers,
            "rows": rows,
            "rowNumbers": [row for row, _ in rows],
            "newRows": new_rows,
        }

    # Quality Charter
    quality_items = (
        db.execute(
            select(ProjectQualityCharterItem)
            .where(ProjectQualityCharterItem.import_batch_id == batch.id)
            .order_by(ProjectQualityCharterItem.item_order, ProjectQualityCharterItem.source_row_number)
        )
        .scalars()
        .all()
    )
    quality_ws = wb["Quality Charter"]
    quality_headers = _headers(quality_ws, HEADER_ROWS["Quality Charter"])[:4]
    quality_template_values = _snapshot_values(quality_ws, HEADER_ROWS["Quality Charter"] + 1)
    _clear_data_region(quality_ws, HEADER_ROWS["Quality Charter"], 1, 4)
    written_by_sheet["Quality Charter"] = _write_quality_charter(
        quality_ws, quality_items, quality_template_values
    )
    quality_rows = [
        (
            item.source_row_number,
            {
                quality_headers[0]: item.activity_raw or item.phase_raw,
                quality_headers[1]: item.due_date_raw or (item.due_date.isoformat() if item.due_date else None),
                quality_headers[2]: item.status_raw,
                quality_headers[3]: item.enabler_raw,
            },
        )
        for item in quality_items
        if item.source_row_number
    ]
    expected["Quality Charter"] = {
        "entity": SHEET_ENTITY_MAP["Quality Charter"],
        "headerRow": HEADER_ROWS["Quality Charter"],
        "headers": quality_headers,
        "rows": quality_rows,
        "rowNumbers": [row for row, _ in quality_rows],
        "items": quality_items,
    }

    # Language Codes (reference table is kept current by upsert; no batch id).
    language_codes = (
        db.execute(select(LanguageCode).order_by(LanguageCode.source_row_number, LanguageCode.id))
        .scalars()
        .all()
    )
    language_ws = wb["Language Codes"]
    language_headers = _headers(language_ws, HEADER_ROWS["Language Codes"])
    language_template_values = _snapshot_values(language_ws, HEADER_ROWS["Language Codes"] + 1)
    _clear_data_region(language_ws, HEADER_ROWS["Language Codes"])
    written_by_sheet["Language Codes"] = _write_language_codes(
        language_ws, language_codes, language_template_values
    )
    language_rows = [
        (code.source_row_number, {"Languages": code.language, "Code": code.code})
        for code in language_codes
        if code.source_row_number
    ]
    expected["Language Codes"] = {
        "entity": SHEET_ENTITY_MAP["Language Codes"],
        "headerRow": HEADER_ROWS["Language Codes"],
        "headers": language_headers,
        "rows": language_rows,
        "rowNumbers": [row for row, _ in language_rows],
        "codes": language_codes,
    }

    # Daily Report
    daily_source_rows = (
        db.execute(
            select(ProjectSourceRow)
            .where(
                ProjectSourceRow.import_batch_id == batch.id,
                ProjectSourceRow.source_worksheet == "Daily Report",
            )
            .order_by(ProjectSourceRow.source_row_number)
        )
        .scalars()
        .all()
    )
    daily_values, daily_records, daily_row_numbers = _daily_rows(db, batch, daily_source_rows)
    daily_ws = wb["Daily Report"]
    daily_headers = _headers(daily_ws, HEADER_ROWS["Daily Report"])
    # Duplicate Excel headers ("Status/Comments") collapse in JSONB during
    # import, so the first dated column keeps only the template value. Capture
    # those cells before clearing the data region.
    daily_template_values = _snapshot_values(daily_ws, HEADER_ROWS["Daily Report"] + 1)
    _clear_data_region(daily_ws, HEADER_ROWS["Daily Report"])
    written_by_sheet["Daily Report"] = _write_daily_report(
        daily_ws, daily_values, daily_records, batch.id, daily_template_values
    )
    expected["Daily Report"] = {
        "entity": SHEET_ENTITY_MAP["Daily Report"],
        "headerRow": HEADER_ROWS["Daily Report"],
        "headers": daily_headers,
        "valuesByRow": daily_values,
        "templateValues": daily_template_values,
        "recordsByRow": daily_records,
        "rowNumbers": sorted(daily_row_numbers),
        "datedColumns": _daily_columns(daily_ws),
        "recordCount": sum(len(rows) for rows in daily_records.values()),
    }

    # Details
    contacts = (
        db.execute(
            select(ProjectContact)
            .where(ProjectContact.import_batch_id == batch.id)
            .order_by(ProjectContact.source_row_number)
        )
        .scalars()
        .all()
    )
    details_ws = wb["Details"]
    details_headers = _headers(details_ws, HEADER_ROWS["Details"])
    details_template_values = _snapshot_values(details_ws, HEADER_ROWS["Details"] + 1)
    _clear_data_region(details_ws, HEADER_ROWS["Details"])
    written_by_sheet["Details"] = _write_details(
        details_ws, contacts, details_template_values
    )
    details_rows = []
    for contact in contacts:
        if not contact.source_row_number:
            continue
        values = {header: getattr(contact, attr, None) for header, attr in CONTACT_HEADER_TO_FIELD.items()}
        for key, value in (contact.original_row or {}).items():
            values.setdefault(key, value)
        details_rows.append((contact.source_row_number, values))
    expected["Details"] = {
        "entity": SHEET_ENTITY_MAP["Details"],
        "headerRow": HEADER_ROWS["Details"],
        "headers": details_headers,
        "rows": details_rows,
        "rowNumbers": [row for row, _ in details_rows],
    }

    # Operational reference worksheets
    for sheet in ("TL FMEA", "MOM Format"):
        records = (
            db.execute(
                select(OperationalReferenceRow)
                .where(
                    OperationalReferenceRow.import_batch_id == batch.id,
                    OperationalReferenceRow.source_worksheet == sheet,
                )
                .order_by(OperationalReferenceRow.source_row_number)
            )
            .scalars()
            .all()
        )
        ws = wb[sheet]
        headers = _headers(ws, HEADER_ROWS[sheet])
        sheet_template_values = _snapshot_values(ws, HEADER_ROWS[sheet] + 1)
        _clear_data_region(ws, HEADER_ROWS[sheet])
        written_by_sheet[sheet] = _write_operational(ws, records, sheet_template_values)
        operational_rows = []
        for record in records:
            if not record.source_row_number:
                continue
            source_headers = list(record.original_headers or headers)
            values = {header: record.original_row.get(header) for header in source_headers}
            operational_rows.append((record.source_row_number, values))
        expected[sheet] = {
            "entity": SHEET_ENTITY_MAP[sheet],
            "headerRow": HEADER_ROWS[sheet],
            "headers": headers,
            "rows": operational_rows,
            "rowNumbers": [row for row, _ in operational_rows],
        }

    # Add canonical Project Register sheet (original 26 + active custom columns).
    register_info = _build_project_register_sheet(wb, db, scope=scope, filters=filters)

    # Recalculate formulas (Dashboard billing, Active Projects backlog, ...)
    try:
        wb.calculation.fullCalcOnLoad = True
    except Exception:
        pass

    buffer = io.BytesIO()
    wb.save(buffer)
    content = buffer.getvalue()
    now = utcnow()
    filename = f"FALLKM_Project_Register_{now.strftime('%Y-%m-%d_%H-%M')}.xlsx"

    reconciliation = {
        "generatedAt": now.isoformat(),
        "fileName": filename,
        "templatePath": template_path,
        "batchId": str(batch.id),
        "templateAvailable": template is not None,
        "sheetCount": len(wb.sheetnames),
        "sheetNames": list(wb.sheetnames),
        "rowCount": register_info["rows"],
        "registerSheet": register_info,
        "scope": scope,
        "filters": {k: v for k, v in filters.items() if v},
        "sheets": {},
    }
    if include_reconciliation:
        reconciliation.update(
            _reconcile(content, expected, written_by_sheet, new_rows_by_sheet)
        )
    return ExportResult(
        content=content,
        filename=filename,
        batch_id=str(batch.id),
        reconciliation=reconciliation,
    )


def _values_match(expected: Any, actual: Any, header: str) -> bool:
    """Compare a database value with the value written to the workbook."""
    if expected is None or expected == "":
        return actual is None or actual == ""
    # Formula cells are intentionally preserved from the template; the
    # workbook recalculates them on open (fullCalcOnLoad).
    if isinstance(actual, str) and actual.startswith("="):
        return True
    if (
        isinstance(expected, (datetime, date))
        or isinstance(actual, (datetime, date))
        or DATE_HEADER_RE.search(header or "")
    ):
        parsed_expected = _parse_datetime(expected)
        parsed_actual = _parse_datetime(actual)
        if parsed_expected is not None and parsed_actual is not None:
            return parsed_expected.date() == parsed_actual.date()
    if isinstance(expected, (int, float)) or isinstance(actual, (int, float)):
        number_expected = _as_number(expected)
        number_actual = _as_number(actual)
        if number_expected is not None and number_actual is not None:
            return float(number_expected) == float(number_actual)
    normalise = lambda value: re.sub(r"\s+", " ", str(value)).strip()  # noqa: E731
    return normalise(expected) == normalise(actual)


def _compare_row_values(
    ws,
    row_number: int,
    headers: list[str],
    values: dict[str, Any],
    *,
    sample_limit: int = 15,
    skip_headers: set[str] | None = None,
) -> tuple[int, int, list[dict[str, Any]]]:
    compared = 0
    mismatches: list[dict[str, Any]] = []
    for index, header in enumerate(headers, start=1):
        if skip_headers and header in skip_headers:
            continue
        expected_value = _lookup(values, header)
        if expected_value is None or expected_value == "":
            continue
        actual_value = ws.cell(row_number, index).value
        compared += 1
        if not _values_match(expected_value, actual_value, header):
            if len(mismatches) < sample_limit:
                mismatches.append(
                    {
                        "coordinate": ws.cell(row_number, index).coordinate,
                        "header": header,
                        "expected": _json_value(expected_value),
                        "actual": _json_value(actual_value),
                    }
                )
    return compared, len(mismatches), mismatches


def _json_value(value: Any) -> Any:
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    return str(value)


def _reconcile(
    content: bytes,
    expected: dict[str, dict[str, Any]],
    written_by_sheet: dict[str, list[dict[str, Any]]],
    new_rows_by_sheet: dict[str, list[dict[str, Any]]],
) -> dict[str, Any]:
    wb = load_workbook(io.BytesIO(content), data_only=False)
    extra_sheets = [s for s in wb.sheetnames if s not in WORKSHEETS]
    missing_sheets = [s for s in WORKSHEETS if s not in wb.sheetnames]
    allowed_extra = {"Project Register"}
    unexpected_extra = [s for s in extra_sheets if s not in allowed_extra]
    report: dict[str, Any] = {
        "workbookSheetNames": wb.sheetnames,
        "worksheetCountMatches": not missing_sheets and not unexpected_extra,
        "issues": [],
        "sheets": {},
    }
    if missing_sheets or unexpected_extra:
        report["issues"].append(
            {"code": "worksheet_names", "expected": WORKSHEETS, "actual": wb.sheetnames, "missing": missing_sheets, "unexpected": unexpected_extra}
        )

    for sheet in WORKSHEETS:
        ws = wb[sheet]
        header_row = expected[sheet]["headerRow"]
        expected_headers = expected[sheet]["headers"]
        actual_headers = _headers(ws, header_row)
        expected_rows = expected[sheet].get("rowNumbers", [])
        written_rows = written_by_sheet.get(sheet, [])
        new_rows = new_rows_by_sheet.get(sheet, [])
        sheet_report: dict[str, Any] = {
            "entity": expected[sheet]["entity"],
            "headerRow": header_row,
            "headerCount": len(actual_headers),
            "headers": actual_headers,
            "headersMatch": actual_headers == expected_headers,
            "rowCount": len(written_rows),
            "expectedRowCount": len(expected_rows),
            "sourceRowNumbers": expected_rows,
            "newRows": new_rows,
            "cellsCompared": 0,
            "valueMismatches": 0,
            "sampleMismatches": [],
        }
        if actual_headers != expected_headers:
            report["issues"].append(
                {
                    "code": "headers",
                    "sheet": sheet,
                    "expected": expected_headers,
                    "actual": actual_headers,
                }
            )
        if len(written_rows) != len(expected_rows):
            report["issues"].append(
                {
                    "code": "row_count",
                    "sheet": sheet,
                    "expected": len(expected_rows),
                    "actual": len(written_rows),
                }
            )

        if sheet == "Daily Report":
            sheet_report["datedColumns"] = [
                {"column": get_column_letter(col), "header": header, "date": day.isoformat()}
                for col, header, day in expected[sheet]["datedColumns"]
            ]
            sheet_report["databaseRecordCount"] = expected[sheet]["recordCount"]
            headers = expected_headers
            header_counts = defaultdict(int)
            for header in headers:
                header_counts[header] += 1
            seen_count: dict[str, int] = defaultdict(int)
            duplicate_last: dict[int, bool] = {}
            for col, header, _day in expected[sheet]["datedColumns"]:
                seen_count[header] += 1
                duplicate_last[col] = seen_count[header] == header_counts[header]
            template_values = expected[sheet]["templateValues"]
            for row_number, values in expected[sheet]["valuesByRow"].items():
                compared, mismatch_count, samples = _compare_row_values(
                    ws, row_number, headers, values, skip_headers={"Status/Comments"}
                )
                sheet_report["cellsCompared"] += compared
                sheet_report["valueMismatches"] += mismatch_count
                sheet_report["sampleMismatches"].extend(samples)
                records_by_date = {
                    record.report_date: record
                    for record in expected[sheet]["recordsByRow"].get(row_number, [])
                    if record.report_date is not None
                }
                for col, header, day in expected[sheet]["datedColumns"]:
                    if duplicate_last.get(col, True):
                        record = records_by_date.get(day)
                        expected_value = (
                            record.status_comment_raw
                            if record is not None
                            else template_values.get((row_number, col))
                        )
                    else:
                        expected_value = template_values.get((row_number, col))
                    if expected_value in (None, ""):
                        continue
                    actual_value = ws.cell(row_number, col).value
                    sheet_report["cellsCompared"] += 1
                    if not _values_match(expected_value, actual_value, header):
                        sheet_report["valueMismatches"] += 1
                        if len(sheet_report["sampleMismatches"]) < 15:
                            sheet_report["sampleMismatches"].append(
                                {
                                    "coordinate": ws.cell(row_number, col).coordinate,
                                    "header": header,
                                    "expected": _json_value(expected_value),
                                    "actual": _json_value(actual_value),
                                }
                            )
        else:
            for row_number, values in expected[sheet].get("rows", []):
                compared, mismatch_count, samples = _compare_row_values(
                    ws, row_number, expected_headers, values
                )
                sheet_report["cellsCompared"] += compared
                sheet_report["valueMismatches"] += mismatch_count
                sheet_report["sampleMismatches"].extend(samples)

        if len(sheet_report["sampleMismatches"]) > 15:
            sheet_report["sampleMismatches"] = sheet_report["sampleMismatches"][:15]
        sheet_report["formulaCellsPreserved"] = sum(
            1
            for row_number in expected_rows
            for col in range(1, len(expected_headers) + 1)
            if isinstance(ws.cell(row_number, col).value, str)
            and ws.cell(row_number, col).value.startswith("=")
        )
        if sheet_report["valueMismatches"]:
            report["issues"].append(
                {
                    "code": "value_mismatch",
                    "sheet": sheet,
                    "count": sheet_report["valueMismatches"],
                    "sample": sheet_report["sampleMismatches"],
                }
            )
        report["sheets"][sheet] = sheet_report

    report["ok"] = not report["issues"]
    return report


def export_reconciliation_report(db: Session) -> dict[str, Any]:
    result = build_project_workbook(db, include_reconciliation=True)
    report = dict(result.reconciliation)
    report["fileName"] = result.filename
    report["fileSizeBytes"] = len(result.content)
    report["mimeType"] = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    for entry in report.get("sheets", {}).values():
        entry.pop("templateValues", None)
        entry.pop("recordsByRow", None)
        entry.pop("valuesByRow", None)
    return report

