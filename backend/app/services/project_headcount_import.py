from __future__ import annotations

"""Import Project Headcount Overview rows from Mark_HC_Split workbook.

Source of truth (inspected workbook Overall_HC_Details_Dec'26-2.xlsx):
- Sheet: Mark_HC_Split
- Project block (right side) headers: Project Name, HC, Start Date, End Date, Stage, Comments
- Queue block (left side): Queue Name, Allocated HC (used only for reconciliation context)

Mapping (actual workbook -> DB/frontend):
- Project Name  -> project_name
- HC            -> head_count (integer; project-level allocation count from workbook)
- Start Date    -> start_date (DATE)
- End Date      -> end_date (DATE)
- Stage         -> stage
- Comments      -> action_needed (workbook has no dedicated "Action Needed" column; Comments carries
                   pending action/operational notes. If a future workbook includes Action Needed, it is used.)

No values are fabricated. Missing/unparseable fields are stored as NULL and reported.
Project allocation totals are NOT treated as unique workforce totals.
"""

import io
import re
import uuid
from datetime import date, datetime
from typing import Any

from openpyxl import load_workbook
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.time import utcnow
from app.models import AuditLog, ImportBatch, ProjectHeadcountRow
from app.models.enums import AuditAction, ImportEntityType, ImportStatus

# Original source was Mark_HC_Split, but imports may use any workbook/sheet name
# as long as column structure matches.
PREFERRED_SHEET = "Mark_HC_Split"
CANONICAL_SOURCE_SHEET = "project_headcount"
MARK_HC_SHEET = PREFERRED_SHEET  # backward-compat alias


def _norm(value: Any) -> str:
    if value is None:
        return ""
    return re.sub(r"\s+", " ", str(value)).strip()


def _norm_key(value: Any) -> str:
    return _norm(value).casefold()


def _parse_int(value: Any) -> tuple[int | None, str | None]:
    if value is None or isinstance(value, bool):
        return None, None
    if isinstance(value, int):
        return value, None
    if isinstance(value, float):
        if value.is_integer():
            return int(value), None
        return None, f"Head Count '{value}' is not a whole number"
    text = _norm(value)
    if not text or text in {"-", "—", "N/A", "NA"}:
        return None, None
    cleaned = text.replace(",", "")
    if re.fullmatch(r"[+-]?\d+(?:\.0+)?", cleaned):
        return int(float(cleaned)), None
    return None, f"Head Count '{text}' is not a valid integer"


def _parse_date(value: Any) -> tuple[date | None, str | None, bool]:
    """Return (date, error, preserved_as_text)."""
    if value is None:
        return None, None, False
    if isinstance(value, datetime):
        return value.date(), None, False
    if isinstance(value, date):
        return value, None, False
    if isinstance(value, (int, float)):
        # Excel serials are uncommon here; avoid guessing.
        return None, f"Date '{value}' is not a supported date value", False
    text = _norm(value)
    if not text or text in {"-", "—", "N/A", "NA", "\xa0"}:
        return None, None, False
    # common ISO/DMY formats
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%m/%d/%Y", "%d %b %Y", "%d %B %Y"):
        try:
            return datetime.strptime(text, fmt).date(), None, False
        except ValueError:
            pass
    # try pandas-less ISO-ish prefix
    m = re.match(r"^(\d{4}-\d{2}-\d{2})", text)
    if m:
        try:
            return date.fromisoformat(m.group(1)), None, False
        except ValueError:
            pass
    return None, f"Date '{text}' could not be parsed", False


def _clean_text(value: Any) -> str | None:
    text = _norm(value)
    if not text or text in {"-", "—", "N/A", "NA", "\xa0"}:
        return None
    return text


def _find_header_row(ws) -> tuple[int | None, dict[str, int]]:
    # scan first 10 rows for the project block
    wanted = {
        "project_name": {"project name", "project"},
        "hc": {"hc", "head count", "headcount"},
        "start_date": {"start date"},
        "end_date": {"end date"},
        "stage": {"stage"},
        "action_needed": {"action needed", "action required", "actions needed"},
        "comments": {"comments", "comment", "remarks"},
    }
    for i, row in enumerate(ws.iter_rows(min_row=1, max_row=10), start=1):
        index: dict[str, int] = {}
        for idx, cell in enumerate(row):
            label = _norm_key(cell.value)
            if not label:
                continue
            for key, aliases in wanted.items():
                if label in aliases and key not in index:
                    index[key] = idx
        if "project_name" in index and "hc" in index:
            return i, index
    return None, {}


def _resolve_sheet(wb):
    # Prefer original Mark_HC_Split sheet; otherwise auto-detect by headers.
    names = list(wb.sheetnames)
    if PREFERRED_SHEET in names:
        ws = wb[PREFERRED_SHEET]
        header_row, idx = _find_header_row(ws)
        if header_row is not None:
            return PREFERRED_SHEET, ws, header_row, idx
    for name in names:
        ws = wb[name]
        header_row, idx = _find_header_row(ws)
        if header_row is not None:
            return name, ws, header_row, idx
    # fallback to preferred/first for error message
    fallback = PREFERRED_SHEET if PREFERRED_SHEET in names else names[0]
    ws = wb[fallback]
    header_row, idx = _find_header_row(ws)
    return fallback, ws, header_row, idx


def read_mark_hc_split_workbook(content: bytes) -> dict[str, Any] | None:
    wb = load_workbook(io.BytesIO(content), data_only=True)
    if not wb.sheetnames:
        return None
    sheet_name, ws, header_row, idx = _resolve_sheet(wb)
    if header_row is None:
        return {
            "sheet": sheet_name,
            "headers": [],
            "rows": [],
            "error": "Could not find required project headcount columns (Project Name and HC/Head Count). Ensure the sheet contains the expected headers.",
        }

    # detect action_needed column; fallback to comments.
    action_key = "action_needed" if "action_needed" in idx else ("comments" if "comments" in idx else None)
    # header labels for custom-column passthrough (normalized label -> column index)
    header_labels: list[str] = []
    for cell in ws[header_row]:
        header_labels.append(_norm(cell.value))

    rows: list[dict[str, Any]] = []
    for row_num, row in enumerate(ws.iter_rows(min_row=header_row + 1), start=header_row + 1):
        def cell(key: str) -> Any:
            pos = idx.get(key)
            return row[pos].value if pos is not None and pos < len(row) else None

        project_name = _clean_text(cell("project_name"))
        hc_raw = cell("hc")
        start_raw = cell("start_date")
        end_raw = cell("end_date")
        stage = _clean_text(cell("stage"))
        action_raw = cell(action_key) if action_key else None
        action_needed = _clean_text(action_raw)

        # skip fully empty rows
        if not project_name and _clean_text(hc_raw) is None and _clean_text(start_raw) is None and _clean_text(end_raw) is None and not stage and not action_needed:
            continue
        # skip grand total / summary rows
        if project_name and project_name.strip().lower() in {"grand total", "total"}:
            continue

        custom_values_by_label: dict[str, Any] = {}
        for hidx, hlabel in enumerate(header_labels):
            norm_label = _norm_key(hlabel)
            if not norm_label:
                continue
            # skip known system headers
            if norm_label in {"project name", "project", "hc", "head count", "headcount", "head count (employee directory)", "start date", "end date", "stage", "action needed", "action required", "actions needed", "comments", "comment", "remarks"}:
                continue
            if hidx < len(row):
                v = row[hidx].value
                if v is not None and not (isinstance(v, str) and not v.strip()):
                    custom_values_by_label[hlabel] = v

        rows.append({
            "source_row_number": row_num,
            "project_name": project_name,
            "head_count_raw": hc_raw,
            "start_date_raw": start_raw,
            "end_date_raw": end_raw,
            "stage": stage,
            "action_needed": action_needed,
            "action_needed_source_column": "Action Needed" if action_key == "action_needed" else ("Comments" if action_key == "comments" else None),
            "customValuesByLabel": custom_values_by_label,
        })

    headers_present = [k for k in ["project_name", "hc", "start_date", "end_date", "stage", "action_needed", "comments"] if k in idx]
    return {
        "sheet": sheet_name,
        "headerRow": header_row,
        "headersFound": headers_present,
        "hasActionNeededColumn": "action_needed" in idx,
        "hasCommentsColumn": "comments" in idx,
        "rows": rows,
        "headerLabels": header_labels,
    }


def build_mark_hc_preview(db: Session, parsed: dict[str, Any]) -> dict[str, Any]:
    if parsed.get("error"):
        return {
            "batchId": None,
            "sheet": parsed.get("sheet"),
            "summary": {"totalRows": 0, "validRows": 0, "errorRows": 1, "insertCandidates": 0, "updateCandidates": 0, "skippedRows": 0},
            "rows": [],
            "errors": [{"rowNumber": 0, "field": "sheet", "message": parsed["error"]}],
            "mapping": {},
            "sourceColumns": parsed.get("headersFound", []),
        }

    existing = {
        row.project_name_normalized: row
        for row in db.execute(select(ProjectHeadcountRow).where(ProjectHeadcountRow.source_sheet.in_([CANONICAL_SOURCE_SHEET, PREFERRED_SHEET]))).scalars().all()
    }

    preview_rows: list[dict[str, Any]] = []
    errors: list[dict[str, Any]] = []
    seen_names: set[str] = set()
    insert_candidates = update_candidates = skipped_rows = 0

    for raw in parsed.get("rows", []):
        row_errors: list[str] = []
        project_name = raw.get("project_name")
        if not project_name:
            row_errors.append("Project Name is required")
        head_count, hc_err = _parse_int(raw.get("head_count_raw"))
        if hc_err:
            row_errors.append(hc_err)
        start_date, start_err, _ = _parse_date(raw.get("start_date_raw"))
        if start_err:
            row_errors.append(f"Start Date: {start_err}")
        end_date, end_err, _ = _parse_date(raw.get("end_date_raw"))
        if end_err:
            row_errors.append(f"End Date: {end_err}")
        if start_date and end_date and end_date < start_date:
            row_errors.append("End Date cannot be before Start Date")

        norm_name = _norm_key(project_name)
        if norm_name:
            if norm_name in seen_names:
                row_errors.append(f"Duplicate Project Name '{project_name}' in workbook")
            seen_names.add(norm_name)

        existing_row = existing.get(norm_name) if norm_name else None
        action = "insert" if not existing_row else "update"
        if row_errors:
            action = "error"

        if action == "insert":
            insert_candidates += 1
        elif action == "update":
            update_candidates += 1
        else:
            skipped_rows += 1

        for msg in row_errors:
            errors.append({"rowNumber": raw.get("source_row_number"), "field": "row", "message": msg, "projectName": project_name})

        preview_rows.append({
            "rowNumber": raw.get("source_row_number"),
            "projectName": project_name,
            "headCount": head_count,
            "startDate": start_date.isoformat() if start_date else None,
            "endDate": end_date.isoformat() if end_date else None,
            "stage": raw.get("stage"),
            "actionNeeded": raw.get("action_needed"),
            "actionNeededSourceColumn": raw.get("action_needed_source_column"),
            "action": action,
            "existingId": str(existing_row.id) if existing_row else None,
            "errors": row_errors,
            "customValuesByLabel": raw.get("customValuesByLabel") or {},
        })

    mapping = {
        "project_name": "Project Name",
        "head_count": "HC",
        "start_date": "Start Date",
        "end_date": "End Date",
        "stage": "Stage",
        "action_needed": "Action Needed" if parsed.get("hasActionNeededColumn") else ("Comments (fallback; workbook has no Action Needed column)" if parsed.get("hasCommentsColumn") else "NOT FOUND (nullable)"),
    }

    return {
        "batchId": None,
        "sheet": parsed.get("sheet"),
        "headerRow": parsed.get("headerRow"),
        "sourceColumns": parsed.get("headersFound", []),
        "mapping": mapping,
        "summary": {
            "totalRows": len(preview_rows),
            "validRows": sum(1 for r in preview_rows if r["action"] != "error"),
            "errorRows": sum(1 for r in preview_rows if r["action"] == "error"),
            "insertCandidates": insert_candidates,
            "updateCandidates": update_candidates,
            "skippedRows": skipped_rows,
        },
        "rows": preview_rows,
        "errors": errors,
        "notes": [
            "Project-level headcount comes from the imported workbook project block (Project Name / HC or Head Count).",
            "Project allocation totals may overlap across projects and must not be treated as unique workforce totals.",
            "Re-import is idempotent by normalized Project Name; existing rows are updated, no duplicates created.",
        ],
    }


def commit_mark_hc_import(
    db: Session,
    *,
    rows: list[dict[str, Any]],
    workbook_name: str | None,
    actor_user_id: uuid.UUID | None,
    actor_email: str | None,
    request=None,
) -> dict[str, Any]:
    existing = {
        row.project_name_normalized: row
        for row in db.execute(select(ProjectHeadcountRow).where(ProjectHeadcountRow.source_sheet.in_([CANONICAL_SOURCE_SHEET, PREFERRED_SHEET]))).scalars().all()
    }
    # Map custom headcount columns by normalized label for optional import compatibility.
    # Never overwrite existing custom values; only fill empty/missing values when safe.
    custom_cols = []
    custom_by_label = {}
    _PHCValue = None
    try:
        from app.models.project_workbook import ProjectHeadcountCustomColumn, ProjectHeadcountCustomValue as _PHCValue
        custom_cols = db.execute(select(ProjectHeadcountCustomColumn)).scalars().all()
        custom_by_label = {" ".join((c.label or "").strip().lower().split()): c for c in custom_cols}
    except Exception:
        custom_cols = []
        custom_by_label = {}
        _PHCValue = None
    inserted = updated = skipped = 0
    errors: list[dict[str, Any]] = []

    for r in rows:
        if r.get("action") == "error":
            skipped += 1
            continue
        name = _clean_text(r.get("projectName"))
        if not name:
            skipped += 1
            continue
        norm = _norm_key(name)
        existing_row = existing.get(norm)
        start_date = date.fromisoformat(r["startDate"]) if r.get("startDate") else None
        end_date = date.fromisoformat(r["endDate"]) if r.get("endDate") else None
        head_count = r.get("headCount")
        if head_count is not None:
            head_count = int(head_count)
        stage = _clean_text(r.get("stage"))
        action_needed = _clean_text(r.get("actionNeeded"))

        if existing_row is None:
            obj = ProjectHeadcountRow(
                id=uuid.uuid4(),
                project_name=name,
                project_name_normalized=norm,
                head_count=head_count,
                start_date=start_date,
                end_date=end_date,
                stage=stage,
                action_needed=action_needed,
                source_workbook=workbook_name,
                source_sheet=CANONICAL_SOURCE_SHEET,
                source_row_number=r.get("rowNumber"),
                action_needed_is_manual=False,
            )
            db.add(obj)
            existing[norm] = obj
            inserted += 1
        else:
            existing_row.project_name = name
            existing_row.head_count = head_count
            existing_row.start_date = start_date
            existing_row.end_date = end_date
            existing_row.stage = stage
            # preserve manual action_needed edits
            if not existing_row.action_needed_is_manual:
                existing_row.action_needed = action_needed
            existing_row.source_workbook = workbook_name or existing_row.source_workbook
            existing_row.source_sheet = CANONICAL_SOURCE_SHEET
            existing_row.source_row_number = r.get("rowNumber")
            existing_row.updated_at = utcnow()
            updated += 1

        # Import compatibility: map matching custom-column headers only when the
        # stored custom value is currently empty. Never overwrite existing custom data.
        custom_values_by_label = r.get("customValuesByLabel") or {}
        if custom_values_by_label and custom_by_label and _PHCValue is not None:
            for raw_label, raw_val in custom_values_by_label.items():
                col = custom_by_label.get(" ".join(str(raw_label).strip().lower().split()))
                if not col:
                    continue
                val = _clean_text(raw_val)
                if val is None:
                    continue
                # normalize by type (best-effort); skip invalid rather than corrupting
                if col.data_type == "number":
                    parsed_num, _err = _parse_int(raw_val)
                    if parsed_num is None:
                        # allow decimal numbers too
                        try:
                            float(str(raw_val).strip().replace(",", ""))
                            val = str(raw_val).strip()
                        except Exception:
                            continue
                    else:
                        val = str(parsed_num)
                elif col.data_type == "date":
                    parsed_date, _err, _ = _parse_date(raw_val)
                    if parsed_date is None:
                        continue
                    val = parsed_date.isoformat()
                elif col.data_type == "dropdown":
                    opts = [str(o).strip() for o in (col.options_json or []) if str(o).strip()]
                    if opts and val not in opts:
                        continue
                existing_val = db.execute(
                    select(_PHCValue).where(
                        _PHCValue.column_id == col.id,
                        _PHCValue.project_name_normalized == norm,
                    )
                ).scalar_one_or_none()
                if existing_val is None:
                    db.add(_PHCValue(
                        id=uuid.uuid4(),
                        column_id=col.id,
                        project_name_normalized=norm,
                        value=val,
                    ))
                elif existing_val.value is None or not str(existing_val.value).strip():
                    existing_val.value = val
                    existing_val.updated_at = utcnow()
                # else: preserve existing custom data (no silent overwrite)

    db.add(AuditLog(
        actor_user_id=actor_user_id,
        actor_email=actor_email,
        action=AuditAction.IMPORT,
        entity_type="project_headcount_import",
        entity_id=CANONICAL_SOURCE_SHEET,
        new_values={"inserted": inserted, "updated": updated, "skipped": skipped, "sourceWorkbook": workbook_name},
        created_at=utcnow(),
        ip_address=request.client.host if request and request.client else None,
        user_agent=request.headers.get("user-agent") if request else None,
    ))
    db.commit()

    total_headcount = int(db.execute(select(func.coalesce(func.sum(ProjectHeadcountRow.head_count), 0))).scalar() or 0)
    total_projects = int(db.execute(select(func.count()).select_from(ProjectHeadcountRow)).scalar() or 0)
    return {
        "inserted": inserted,
        "updated": updated,
        "skipped": skipped,
        "errors": errors,
        "totalProjects": total_projects,
        "totalHeadcount": total_headcount,
        "sourceSheet": CANONICAL_SOURCE_SHEET,
        "sourceWorkbook": workbook_name,
    }


def list_project_headcount_rows(db: Session) -> list[ProjectHeadcountRow]:
    return db.execute(
        select(ProjectHeadcountRow)
        .order_by(ProjectHeadcountRow.project_name.asc())
    ).scalars().all()


def serialize_project_headcount_row(row: ProjectHeadcountRow, sno: int) -> dict[str, Any]:
    return {
        "id": str(row.id),
        "sno": sno,
        "projectName": row.project_name,
        "headCount": row.head_count,
        "startDate": row.start_date.isoformat() if row.start_date else None,
        "endDate": row.end_date.isoformat() if row.end_date else None,
        "stage": row.stage,
        "actionNeeded": row.action_needed,
        "sourceWorkbook": row.source_workbook,
        "sourceSheet": row.source_sheet,
        "sourceRowNumber": row.source_row_number,
        "actionNeededIsManual": row.action_needed_is_manual,
        "updatedAt": row.updated_at.isoformat() if row.updated_at else None,
    }
