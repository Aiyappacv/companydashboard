from __future__ import annotations

import hashlib
import io
import re
import uuid
from collections import Counter, defaultdict
from datetime import date, datetime
from typing import Any

from openpyxl import load_workbook
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.time import utcnow
from app.models import (
    AppUser,
    AuditLog,
    ImportBatch,
    ImportRow,
    ImportRowError,
    LanguageCode,
    OperationalReferenceRow,
    Project,
    ProjectContact,
    ProjectDailyReport,
    ProjectMatchReview,
    ProjectPipelineRecord,
    ProjectQualityCharterItem,
    ProjectSourceRow,
)
from app.models.enums import AppRole, AuditAction, ImportEntityType, ImportRowStatus, ImportStatus, ProjectLifecycle

WORKBOOK_NAME = "Project Dashboard_V1.1.xlsx"
SHEETS = [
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

SPECIAL_VALUES = {"TBD", "N/A", "NA", "Not Applicable", "-"}


def _raw(v: Any) -> str | None:
    if v is None:
        return None
    if isinstance(v, datetime):
        return v.isoformat(sep=" ")
    if isinstance(v, date):
        return v.isoformat()
    if isinstance(v, str):
        s = v.strip()
        return s if s != "" else None
    s = str(v).strip()
    return s if s != "" else None


def _norm_name(v: Any) -> str | None:
    s = _raw(v)
    if not s:
        return None
    s = re.sub(r"\s+", " ", s).strip()
    return s


def _norm_key(v: Any) -> str | None:
    s = _norm_name(v)
    if not s:
        return None
    s = s.lower()
    s = re.sub(r"[^a-z0-9]+", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s or None


def _parse_date(v: Any) -> tuple[date | None, str | None, str | None]:
    raw = _raw(v)
    if raw is None:
        return None, None, None
    if isinstance(v, datetime):
        d = v.date()
        warn = "suspicious_year" if d.year < 2000 or d.year > 2035 else None
        return d, raw, warn
    if isinstance(v, date) and not isinstance(v, datetime):
        warn = "suspicious_year" if v.year < 2000 or v.year > 2035 else None
        return v, raw, warn
    s = raw.strip()
    if s in SPECIAL_VALUES:
        return None, s, f"placeholder:{s}"
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%m/%d/%Y", "%d-%b-%Y", "%d %b %Y", "%d-%b-%y"):
        try:
            d = datetime.strptime(s, fmt).date()
            warn = "suspicious_year" if d.year < 2000 or d.year > 2035 else None
            return d, raw, warn
        except Exception:
            pass
    return None, raw, "unparsed_date"


def _parse_int(v: Any) -> tuple[int | None, str | None]:
    raw = _raw(v)
    if raw is None:
        return None, None
    if isinstance(v, bool):
        return int(v), raw
    if isinstance(v, int):
        return v, raw
    if isinstance(v, float):
        if v.is_integer():
            return int(v), raw
        return None, raw
    s = raw.replace(",", "").strip()
    if s in SPECIAL_VALUES:
        return None, raw
    try:
        return int(float(s)), raw
    except Exception:
        return None, raw


def _hash_obj(obj: Any) -> str:
    return hashlib.sha256(repr(obj).encode("utf-8", errors="ignore")).hexdigest()


def _row_dict(headers: list[str], values: list[Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for i, h in enumerate(headers):
        key = h if h and str(h).strip() else f"Column {i+1}"
        out[key] = values[i] if i < len(values) else None
    return out


def _is_empty_row(values: list[Any]) -> bool:
    return all(v is None or (isinstance(v, str) and v.strip() == "") for v in values)


def _detect_header_row(ws, min_cols: int = 2, scan: int = 30) -> int | None:
    for r in range(1, min(ws.max_row, scan) + 1):
        vals = [c.value for c in ws[r]]
        if sum(1 for v in vals if v is not None and str(v).strip() != "") >= min_cols:
            return r
    return None


def _headers_at(ws, row: int) -> list[str]:
    headers = []
    for i, c in enumerate(ws[row], start=1):
        v = c.value
        h = str(v).strip() if v is not None and str(v).strip() != "" else f"Column {i}"
        headers.append(h)
    # trim trailing empty Column N
    while headers and re.fullmatch(r"Column \d+", headers[-1]):
        # check if any data below has value in this col
        col_idx = len(headers) - 1
        has_data = any(
            ws.cell(row=r, column=col_idx + 1).value not in (None, "")
            for r in range(row + 1, min(ws.max_row, row + 40) + 1)
        )
        if has_data:
            break
        headers.pop()
    return headers


def read_project_workbook(content: bytes) -> dict:
    wb = load_workbook(io.BytesIO(content), data_only=True)
    wb_formulas = load_workbook(io.BytesIO(content), data_only=False)
    sheets = {}
    for name in wb.sheetnames:
        ws = wb[name]
        ws_f = wb_formulas[name]
        sheets[name] = {"worksheet": ws, "formulas": ws_f}
    return {"sheetnames": wb.sheetnames, "sheets": sheets}


def _sheet_rows(ws, header_row: int, headers: list[str]) -> list[dict]:
    rows = []
    max_col = len(headers)
    for r in range(header_row + 1, ws.max_row + 1):
        vals = [ws.cell(row=r, column=i + 1).value for i in range(max_col)]
        if _is_empty_row(vals):
            continue
        rows.append({"rowNumber": r, "values": vals, "raw": _row_dict(headers, vals)})
    return rows


def parse_daily_report(ws) -> dict:
    # Row 1 has dates in some cols, row 2 has headers
    if ws.max_row < 2:
        return {"headers": [], "rows": [], "dated_columns": []}
    row2 = [c.value for c in ws[2]]
    headers = []
    for i, v in enumerate(row2, start=1):
        h = str(v).strip() if v is not None and str(v).strip() != "" else f"Column {i}"
        headers.append(h)
    dated_columns = []
    for i, c in enumerate(ws[1], start=1):
        v = c.value
        if isinstance(v, (datetime, date)):
            d = v.date() if isinstance(v, datetime) else v
            hdr = headers[i - 1] if i - 1 < len(headers) else f"Column {i}"
            dated_columns.append({"index": i - 1, "header": hdr, "date": d.isoformat(), "raw": _raw(v)})
    rows = _sheet_rows(ws, 2, headers)
    return {"headers": headers, "rows": rows, "dated_columns": dated_columns, "header_row": 2}


def parse_quality_charter(ws) -> dict:
    # Title row 1, project name row 2, phase blocks starting at row 3
    project_name = None
    for r in range(1, min(ws.max_row, 10) + 1):
        vals = [c.value for c in ws[r]]
        line = " ".join(str(v).strip() for v in vals if v is not None and str(v).strip())
        if "project name" in line.lower():
            # sometimes value in another cell
            for v in vals[1:]:
                if v and str(v).strip() and "project name" not in str(v).lower():
                    project_name = str(v).strip()
    # detect columns by row 3
    header_row = 3 if ws.max_row >= 3 else _detect_header_row(ws)
    headers = _headers_at(ws, header_row) if header_row else ["Phase 1 – Feasibility Assessment", "Due Date", "Status", "Enabler"]
    rows = []
    current_phase = None
    for r in range((header_row or 3) + 1, ws.max_row + 1):
        vals = [ws.cell(row=r, column=i + 1).value for i in range(max(4, len(headers)))]
        if _is_empty_row(vals):
            continue
        first = _norm_name(vals[0])
        due = vals[1] if len(vals) > 1 else None
        status = vals[2] if len(vals) > 2 else None
        enabler = vals[3] if len(vals) > 3 else None
        is_phase = bool(first and re.match(r"^phase\s*\d+", first.lower()))
        if is_phase:
            current_phase = first
            # phase header rows sometimes repeat Due Date/Status/Enabler as values
            if str(due).strip().lower() == "due date":
                rows.append({"rowNumber": r, "values": vals, "raw": _row_dict(headers[:4], vals[:4]), "phase": current_phase, "is_phase_header": True})
                continue
        rows.append({"rowNumber": r, "values": vals, "raw": _row_dict(headers[:4], vals[:4]), "phase": current_phase or headers[0], "is_phase_header": is_phase})
    return {"headers": headers[:4], "rows": rows, "header_row": header_row, "project_name": project_name}


def parse_generic_sheet(ws, name: str) -> dict:
    header_row = _detect_header_row(ws)
    headers = _headers_at(ws, header_row) if header_row else []
    rows = _sheet_rows(ws, header_row, headers) if header_row else []
    return {"headers": headers, "rows": rows, "header_row": header_row}


def detect_non_data_row(sheet: str, raw: dict[str, Any]) -> str | None:
    vals = [str(v).strip().lower() for v in raw.values() if v is not None and str(v).strip()]
    joined = " | ".join(vals)
    if "open, wip, delayed, delivered, not applicable" in joined:
        return "legend_row"
    if sheet == "Active Projects":
        name = _norm_name(raw.get("Project Name"))
        sno = raw.get("S.No")
        client = _norm_name(raw.get("Client"))
        stage = _norm_name(raw.get("Project Current Stage"))
        if name and not client and not stage and sno is None:
            return "action_item_or_note"
        if name and name.lower() in {"manager back ups", "manager backups"}:
            return "action_item_or_note"
        if name and re.match(r"^(dr\d+|talk to |manager )", name.lower()):
            # heuristic; flagged for review, not auto-dropped as project if has other fields
            if not client and not stage:
                return "action_item_or_note"
    return None


def normalize_project_name(name: Any) -> str | None:
    return _norm_key(name)


def project_match_candidates(db: Session, project_name: str | None, client: str | None) -> list[dict]:
    if not project_name:
        return []
    name_key = normalize_project_name(project_name)
    client_key = normalize_project_name(client)
    rows = db.execute(select(Project).where(Project.deleted_at.is_(None))).scalars().all()
    out = []
    for p in rows:
        p_name = p.name or p.project_name_raw or ""
        p_client = p.client_name_raw or (p.client.name if p.client else "")
        p_name_key = normalize_project_name(p_name)
        p_client_key = normalize_project_name(p_client)
        score = None
        reason = None
        if p_name_key and name_key and p_name_key == name_key and client_key and p_client_key == client_key:
            score, reason = "high", "exact_normalized_name_and_client"
        elif p_name_key and name_key and p_name_key == name_key:
            score, reason = ("medium" if not client_key else "medium"), "exact_normalized_name"
        elif p_name_key and name_key and (name_key in p_name_key or p_name_key in name_key):
            score, reason = "low", "partial_name_contains"
        if score:
            out.append({
                "projectId": str(p.id),
                "legacyId": p.legacy_id,
                "code": p.project_code,
                "name": p.name,
                "client": p_client,
                "sourceWorksheet": p.source_worksheet,
                "confidence": score,
                "reason": reason,
            })
    order = {"high": 0, "medium": 1, "low": 2}
    out.sort(key=lambda x: (0 if x.get("sourceWorksheet") == "Active Projects" else 1, order.get(x["confidence"], 9), x["name"]))
    return out


def build_project_preview(db: Session, content: bytes, filename: str) -> dict:
    wb = read_project_workbook(content)
    sheetnames = wb["sheetnames"]
    parsed = {}
    for name in sheetnames:
        ws = wb["sheets"][name]["worksheet"]
        if name == "Daily Report":
            parsed[name] = parse_daily_report(ws)
        elif name == "Quality Charter":
            parsed[name] = parse_quality_charter(ws)
        else:
            parsed[name] = parse_generic_sheet(ws, name)

    all_project_names = []  # (sheet,row,name,client)
    for sheet in ["Active Projects", "Draft", "Dashboard", "Deprioritized Projects", "Not Feasible", "Details"]:
        p = parsed.get(sheet, {})
        headers = p.get("headers", [])
        name_key = "Project Name" if "Project Name" in headers else ("Project" if "Project" in headers else None)
        client_key = "Client" if "Client" in headers else None
        if not name_key:
            continue
        for r in p.get("rows", []):
            raw = r["raw"]
            reason = detect_non_data_row(sheet, raw)
            pn = _norm_name(raw.get(name_key))
            cl = _norm_name(raw.get(client_key)) if client_key else None
            if pn:
                all_project_names.append({
                    "sheet": sheet, "row": r["rowNumber"], "projectName": pn, "client": cl, "reason": reason,
                })

    # build match proposals
    match_reviews = []
    seen_keys = set()
    create_count = update_count = unmatched_count = skipped_count = 0
    for item in all_project_names:
        if item.get("reason") == "legend_row":
            skipped_count += 1
            continue
        candidates = project_match_candidates(db, item["projectName"], item["client"])
        auto = None
        top = candidates[0] if candidates else None
        same_name = [c for c in candidates if c["confidence"] in ("high", "medium")]
        is_master = item["sheet"] == "Active Projects"

        active_master_high = [c for c in candidates if c["confidence"] == "high" and c.get("sourceWorksheet") == "Active Projects"]
        if item.get("reason") == "action_item_or_note":
            status = "skipped"
            action = "skip"
            skipped_count += 1
        elif top and len(same_name) == 1 and top["confidence"] == "high":
            auto = top
            status = "matched"
            action = "update"
            update_count += 1
        elif len(active_master_high) == 1:
            # Prefer canonical Active Projects master over phantom duplicates from old imports.
            auto = active_master_high[0]
            status = "matched"
            action = "update"
            update_count += 1
        elif candidates:
            status = "review"
            action = "review"
            unmatched_count += 1
        elif is_master:
            status = "new"
            action = "create"
            create_count += 1
        else:
            status = "unmatched"
            action = "flag_review"
            unmatched_count += 1

        key = (item["sheet"], item["row"])
        if key in seen_keys:
            continue
        seen_keys.add(key)
        match_reviews.append({
            "sheet": item["sheet"],
            "rowNumber": item["row"],
            "projectName": item["projectName"],
            "client": item["client"],
            "status": status,
            "action": action,
            "willCreateCanonical": bool(is_master and action == "create"),
            "autoMatch": auto,
            "candidates": candidates[:5],
            "note": (
                "Active Projects is the only sheet that creates canonical projects."
                if is_master else
                "Supporting sheet: will match/update existing canonical project only; never creates a new canonical project."
            ),
        })

    # sheet summaries and row issues
    sheet_summaries = []
    preview_rows = {}
    issues = []
    for name in sheetnames:
        p = parsed.get(name, {})
        rows = p.get("rows", [])
        hdrs = p.get("headers", [])
        sheet_issues = []
        valid = 0
        flagged = 0
        excluded = 0
        samples = []
        for r in rows:
            raw = r["raw"]
            reason = detect_non_data_row(name, raw)
            row_issues = []
            if reason:
                row_issues.append({"severity": "warning", "code": reason, "message": f"Row detected as {reason}"})
                if reason == "legend_row":
                    excluded += 1
                else:
                    flagged += 1
            # date checks
            for k, v in raw.items():
                if any(x in k.lower() for x in ["date", "eta", "closure", "doj", "lwd"]):
                    _, rv, warn = _parse_date(v)
                    if warn == "suspicious_year":
                        row_issues.append({"severity": "warning", "code": "suspicious_date", "column": k, "message": f"{k} has suspicious year: {rv}"})
                        flagged += 1 if reason != "legend_row" else 0
                    elif warn and warn.startswith("placeholder"):
                        row_issues.append({"severity": "info", "code": "placeholder_date", "column": k, "message": f"{k} preserved as {rv}"})
                    elif warn == "unparsed_date" and rv:
                        row_issues.append({"severity": "warning", "code": "unparsed_date", "column": k, "message": f"{k} could not be parsed as date: {rv}"})
            if not row_issues and not reason:
                valid += 1
            for i in row_issues:
                issues.append({"sheet": name, "rowNumber": r["rowNumber"], **i})
                sheet_issues.append({"rowNumber": r["rowNumber"], **i})
            if len(samples) < 15:
                samples.append({
                    "rowNumber": r["rowNumber"],
                    "raw": raw,
                    "issues": row_issues,
                    "excluded": reason == "legend_row",
                    "flagged": bool(row_issues) and reason != "legend_row",
                })
        sheet_summaries.append({
            "sheet": name,
            "headerRow": p.get("header_row"),
            "headers": hdrs,
            "totalRows": len(rows),
            "validRows": valid,
            "flaggedRows": flagged,
            "excludedRows": excluded,
            "issueCount": len(sheet_issues),
            "datedColumns": p.get("dated_columns", []),
        })
        preview_rows[name] = samples

    return {
        "fileName": filename,
        "sheetsFound": sheetnames,
        "expectedSheets": SHEETS,
        "missingSheets": [s for s in SHEETS if s not in sheetnames],
        "sheetSummaries": sheet_summaries,
        "previewRows": preview_rows,
        "matchReviews": match_reviews,
        "issues": issues[:500],
        "summary": {
            "totalSheets": len(sheetnames),
            "totalRows": sum(s["totalRows"] for s in sheet_summaries),
            "totalIssues": len(issues),
            "reviewRows": sum(1 for m in match_reviews if m["status"] in {"review", "unmatched"}),
            "matchedRows": sum(1 for m in match_reviews if m["status"] == "matched"),
            "newRows": sum(1 for m in match_reviews if m["status"] == "new"),
            "createCount": create_count,
            "updateCount": update_count,
            "skipCount": skipped_count,
            "unmatchedCount": sum(1 for m in match_reviews if m["status"] == "unmatched"),
            "canonicalCreateSheet": "Active Projects",
            "destructiveReplace": False,
        },
    }


def _project_legacy_id(db: Session, name: str, row_number: int) -> str:
    base = f"wb-{row_number}-{uuid.uuid4().hex[:6]}"
    return base[:40]


def _ensure_project_code(db: Session, used: set[str]) -> str:
    last = db.execute(select(Project.project_code).order_by(Project.project_code.desc())).scalars().first()
    n = 2000
    if last and last.startswith("FKL-"):
        try:
            n = max(n, int(last.split("-")[1]) + 1)
        except Exception:
            pass
    while True:
        code = f"FKL-{n}"
        if code not in used and not db.execute(select(Project.id).where(Project.project_code == code)).scalar_one_or_none():
            used.add(code)
            return code
        n += 1


def _find_canonical_project(db: Session, project_name: str | None, client: str | None, cache: dict[str, Project]) -> Project | None:
    key = f"{normalize_project_name(client)}||{normalize_project_name(project_name)}"
    if key in cache:
        return cache[key]
    candidates = project_match_candidates(db, project_name, client)
    high = [c for c in candidates if c["confidence"] == "high"]
    # Prefer canonical Active Projects master records when duplicates exist.
    if high:
        active_master = [c for c in high if c.get("sourceWorksheet") == "Active Projects"]
        pick = active_master[0] if len(active_master) == 1 else (high[0] if len(high) == 1 else None)
        if pick:
            p = db.get(Project, uuid.UUID(pick["projectId"]))
            if p:
                cache[key] = p
                return p
    return None


CANONICAL_CREATE_SHEETS = {"Active Projects"}
MATCH_ONLY_SHEETS = {"Draft", "Dashboard", "Deprioritized Projects", "Not Feasible", "Details", "Daily Report", "Quality Charter"}
PROJECT_NAME_SHEETS = {"Active Projects", "Draft", "Dashboard", "Deprioritized Projects", "Not Feasible", "Details"}


def _upsert_canonical_project(
    db: Session,
    raw: dict[str, Any],
    sheet: str,
    row_number: int,
    batch: ImportBatch,
    used_codes: set[str],
    cache: dict[str, Project],
    *,
    allow_create: bool = False,
) -> Project | None:
    """Create/update a canonical project.

    Only Active Projects may create new canonical project records. All other
    sheets must match existing canonical projects and enrich them; unmatched
    rows are returned as None and should be flagged for review.
    """
    name = _norm_name(raw.get("Project Name") or raw.get("Project"))
    if not name:
        return None
    client_name = _norm_name(raw.get("Client"))
    non_data = detect_non_data_row(sheet, raw)
    if non_data == "legend_row":
        return None

    existing = _find_canonical_project(db, name, client_name, cache)
    p = existing
    if not p:
        if not allow_create:
            return None
        # Action-item/note rows must not create phantom canonical projects.
        if non_data == "action_item_or_note":
            return None
        code = _ensure_project_code(db, used_codes)
        p = Project(
            id=uuid.uuid4(),
            legacy_id=_project_legacy_id(db, name, row_number),
            project_code=code,
            name=name,
            lifecycle_status=ProjectLifecycle.ACTIVE,
            last_updated_at=utcnow(),
            tint_hex="#c8e7d3",
        )
        db.add(p)
        db.flush()

    is_master = sheet == "Active Projects"
    is_lifecycle_sheet = sheet in {"Deprioritized Projects", "Not Feasible"}

    # Preserve canonical source identity: Active Projects is authoritative master.
    if is_master or not p.source_worksheet:
        p.source_workbook = batch.original_file_name
        p.source_worksheet = sheet
        p.source_row_number = row_number
        p.raw_source = {k: _raw(v) for k, v in raw.items()}

    def set_if_master_or_empty(attr: str, value: str | None) -> None:
        if value is None:
            return
        if is_master or getattr(p, attr) in (None, ""):
            setattr(p, attr, value)

    set_if_master_or_empty("client_name_raw", client_name)
    set_if_master_or_empty("entity_raw", _norm_name(raw.get("Entity")))
    set_if_master_or_empty("project_type_raw", _norm_name(raw.get("Project Type")))
    set_if_master_or_empty("project_sub_type_raw", _norm_name(raw.get("Project Sub Type")))
    set_if_master_or_empty("asset_type_raw", _norm_name(raw.get("Asset Type")))
    set_if_master_or_empty("language_count_raw", _raw(raw.get("Language Count")))
    set_if_master_or_empty("inhouse_vendor_raw", _norm_name(raw.get("InHouse/Vendor")))
    set_if_master_or_empty("client_lead_raw", _norm_name(raw.get("Client Lead")))
    set_if_master_or_empty("hd_manager_raw", _norm_name(raw.get("HD Manager")))
    set_if_master_or_empty("project_current_stage_raw", _norm_name(raw.get("Project Current Stage") or raw.get("Stage")))
    set_if_master_or_empty("project_status_raw", _norm_name(raw.get("Project Status") or raw.get("Status")))
    set_if_master_or_empty("rag_raw", _norm_name(raw.get("RAG")))
    set_if_master_or_empty("work_type_raw", _raw(raw.get("Work Type")))
    set_if_master_or_empty("sla_raw", _raw(raw.get("SLA")))
    set_if_master_or_empty("project_comments_raw", _raw(raw.get("Project Comments") or raw.get("Comments")))
    set_if_master_or_empty("hd_poc_email_raw", _raw(raw.get("HD POC Email")))
    set_if_master_or_empty("vendor_poc_email_raw", _raw(raw.get("Vendor POC Email")))
    set_if_master_or_empty("client_poc_email_raw", _raw(raw.get("Client POC Email")))

    for raw_key, raw_attr, typed_attr in [
        ("RFI Date", "rfi_date_raw", "rfi_date"),
        ("RFI Closure date", "rfi_closure_date_raw", "rfi_closure_date"),
        ("Pilot Start Date", "pilot_start_date_raw", "pilot_start_date"),
        ("Pilot ETA Date", "pilot_eta_date_raw", "pilot_eta_date"),
        ("Pilot Actual Closure Date", "pilot_actual_closure_date_raw", "pilot_actual_closure_date"),
        ("Production Start Date", "production_start_date_raw", "production_start_date"),
        ("Production ETA Date", "production_eta_date_raw", "production_eta_date"),
        ("Project Actual Closure Date", "project_actual_closure_date_raw", "project_actual_closure_date"),
        ("Project Start Date", "production_start_date_raw", "production_start_date"),
        ("Project ETA Date", "production_eta_date_raw", "production_eta_date"),
    ]:
        if raw_key in raw and raw.get(raw_key) is not None:
            d, rv, warn = _parse_date(raw.get(raw_key))
            if is_master or getattr(p, raw_attr) in (None, ""):
                setattr(p, raw_attr, rv)
            if d and (is_master or getattr(p, typed_attr) is None):
                setattr(p, typed_attr, d)
            if warn == "suspicious_year":
                p.needs_review = True
                p.review_reason = (p.review_reason + "; " if p.review_reason else "") + f"{raw_key} suspicious year {rv}"

    # reported metrics - Active Projects is authoritative
    if is_master:
        hc, hc_raw = _parse_int(raw.get("Current Headcount"))
        p.current_headcount_reported_raw = hc_raw if hc_raw is not None else p.current_headcount_reported_raw
        if hc is not None:
            p.current_headcount_reported = hc
        for k, attr in [
            ("Total Project Volume", "total_project_volume_raw"),
            ("Closed Volume", "closed_volume_raw"),
            ("Client Backlog", "client_backlog_raw"),
            ("Planned Volume", "planned_volume_raw"),
            ("Ingested Volume", "ingested_volume_raw"),
            ("Planned Volume (In Minutes)", "planned_volume_minutes_raw"),
            ("Ingested Volume (In Minutes)", "ingested_volume_minutes_raw"),
            ("Headcount Required ", "headcount_required_raw"),
            ("Headcount Required", "headcount_required_raw"),
            ("Headcount Allocated", "headcount_allocated_raw"),
            ("Average AHT in Minutes", "average_aht_minutes_raw"),
            ("Rate per task", "rate_per_task_raw"),
            ("Billing", "billing_raw"),
            ("SLA", "sla_raw"),
            ("Pilot Duration in Days", "pilot_duration_days_raw"),
            ("Project Duration in Days", "project_duration_days_raw"),
        ]:
            if k in raw and raw.get(k) is not None:
                setattr(p, attr, _raw(raw.get(k)))

    # lifecycle classification
    if sheet == "Deprioritized Projects":
        p.lifecycle_classification = "deprioritized"
        p.lifecycle_classification_raw = "Deprioritized Projects"
        p.lifecycle_status = ProjectLifecycle.ON_HOLD
    elif sheet == "Not Feasible":
        p.lifecycle_classification = "not_feasible"
        p.lifecycle_classification_raw = "Not Feasible"
        p.lifecycle_status = ProjectLifecycle.CANCELLED
    elif sheet == "Draft":
        # Draft rows do not create canonical projects; if matched to an existing
        # canonical project, preserve its master identity and do not mark it draft.
        pass
    elif sheet == "Active Projects":
        stage = (p.project_current_stage_raw or "").lower()
        if "production" in stage:
            p.lifecycle_classification = "production"
        elif "pilot" in stage:
            p.lifecycle_classification = "pilot"
        elif "feas" in stage:
            p.lifecycle_classification = "feasibility"
        elif "rfi" in stage or "rfp" in stage:
            p.lifecycle_classification = "rfi_rfp"
        p.is_draft_pipeline = False

    if non_data == "action_item_or_note" and is_master:
        p.needs_review = True
        p.review_reason = (p.review_reason + "; " if p.review_reason else "") + "action_item_or_note_row"

    # if dates parsed, also set main dates where safe
    if p.production_start_date and not p.start_date:
        p.start_date = p.production_start_date
    if p.project_actual_closure_date and not p.end_date:
        p.end_date = p.project_actual_closure_date
    if p.production_eta_date and not p.eta_date:
        p.eta_date = p.production_eta_date

    cache[f"{normalize_project_name(client_name)}||{normalize_project_name(name)}"] = p
    return p


def _resolve_actor(db: Session, actor_user_id):
    if actor_user_id:
        return actor_user_id
    u = db.execute(select(AppUser).where(AppUser.role == AppRole.SUPERUSER)).scalars().first() or db.execute(select(AppUser)).scalars().first()
    return u.id if u else None


def commit_project_workbook(db: Session, content: bytes, filename: str, actor_user_id=None, actor_email=None, request=None) -> dict:
    actor_user_id = _resolve_actor(db, actor_user_id)
    preview = build_project_preview(db, content, filename)
    batch = ImportBatch(
        id=uuid.uuid4(),
        entity_type=ImportEntityType.PROJECT_WORKBOOK,
        original_file_name=filename or WORKBOOK_NAME,
        sheet_name="ALL",
        header_row=1,
        column_mapping={},
        status=ImportStatus.VALIDATED,
        total_rows=preview["summary"]["totalRows"],
        valid_rows=0,
        error_rows=0,
        duplicate_rows=0,
        uploaded_by_user_id=actor_user_id,
        created_at=utcnow(),
        validated_at=utcnow(),
        summary={"preview": preview["summary"]},
    )
    db.add(batch)
    db.flush()

    wb = read_project_workbook(content)
    cache: dict[str, Project] = {}
    used_codes: set[str] = set()
    stats = defaultdict(lambda: Counter())
    errors = []
    seen_project_ids: set[str] = set()
    project_sheets_seen = False

    # canonical projects from Active Projects first, then others
    ordered_sheets = ["Active Projects", "Draft", "Deprioritized Projects", "Not Feasible", "Dashboard", "Details", "Daily Report", "Quality Charter", "Language Codes", "TL FMEA", "MOM Format"]
    for sheet in ordered_sheets:
        if sheet not in wb["sheets"]:
            continue
        ws = wb["sheets"][sheet]["worksheet"]
        if sheet == "Daily Report":
            parsed = parse_daily_report(ws)
        elif sheet == "Quality Charter":
            parsed = parse_quality_charter(ws)
        else:
            parsed = parse_generic_sheet(ws, sheet)
        headers = parsed.get("headers", [])
        rows = parsed.get("rows", [])

        for r in rows:
            raw = r["raw"]
            row_number = r["rowNumber"]
            reason = detect_non_data_row(sheet, raw)
            # store source row always
            sr = ProjectSourceRow(
                import_batch_id=batch.id,
                canonical_project_id=None,
                source_workbook=filename or WORKBOOK_NAME,
                source_worksheet=sheet,
                source_row_number=row_number,
                original_headers=headers,
                original_row={k: _raw(v) for k, v in raw.items()},
                normalized_row={},
                match_status="excluded" if reason == "legend_row" else "pending",
                review_reason=reason,
                imported_at=utcnow(),
            )
            db.add(sr)

            if reason == "legend_row":
                stats[sheet]["excluded"] += 1
                stats[sheet]["total"] += 1
                continue

            stats[sheet]["total"] += 1
            canonical = None
            try:
                pname = _norm_name(raw.get("Project Name") or raw.get("Project"))
                client = _norm_name(raw.get("Client"))

                if sheet == "Active Projects":
                    project_sheets_seen = True
                    if reason == "action_item_or_note":
                        # Action/note rows in Active Projects are preserved as source rows
                        # and flagged for review, but must not create canonical projects.
                        canonical = _find_canonical_project(db, pname, client, cache)
                    else:
                        canonical = _upsert_canonical_project(
                            db, raw, sheet, row_number, batch, used_codes, cache, allow_create=True,
                        )
                    if canonical:
                        seen_project_ids.add(str(canonical.id))
                elif sheet in {"Draft", "Dashboard", "Deprioritized Projects", "Not Feasible"}:
                    # Match-only: never create canonical project records from these sheets.
                    canonical = _upsert_canonical_project(
                        db, raw, sheet, row_number, batch, used_codes, cache, allow_create=False,
                    )
                elif sheet == "Details":
                    # Supporting metadata: match only, update existing contacts/fields.
                    canonical = _upsert_canonical_project(
                        db, raw, sheet, row_number, batch, used_codes, cache, allow_create=False,
                    )
                else:
                    # Daily Report / Quality Charter / reference sheets: link by name only.
                    canonical = _find_canonical_project(db, pname, client, cache)

                if canonical:
                    sr.canonical_project_id = canonical.id
                    sr.match_status = "matched"
                else:
                    # Unmatched non-canonical rows are preserved as source/reference
                    # records but must not create phantom projects.
                    if sheet == "Active Projects" and pname and reason != "action_item_or_note":
                        sr.match_status = "unmatched"
                        sr.review_reason = "active_project_unmatched"
                    elif sheet == "Draft" and pname:
                        sr.match_status = "unmatched"
                        sr.review_reason = "draft_candidate_unmatched"
                    elif sheet in {"Deprioritized Projects", "Not Feasible"} and pname:
                        sr.match_status = "unmatched"
                        sr.review_reason = "lifecycle_candidate_unmatched"
                    elif sheet in {"Details", "Dashboard"} and pname:
                        sr.match_status = "unmatched"
                        sr.review_reason = "supporting_row_unmatched"
                    elif sheet in {"Daily Report", "Quality Charter"} and pname:
                        sr.match_status = "unmatched"
                        sr.review_reason = "supporting_row_unmatched"

                # sheet-specific records
                if sheet == "Draft":
                    db.add(ProjectPipelineRecord(
                        canonical_project_id=canonical.id if canonical else None,
                        import_batch_id=batch.id,
                        source_workbook=filename or WORKBOOK_NAME,
                        source_worksheet=sheet,
                        source_row_number=row_number,
                        sno_raw=_raw(raw.get("S.No")),
                        client_raw=_raw(raw.get("Client")),
                        entity_raw=_raw(raw.get("Entity")),
                        project_name_raw=_raw(raw.get("Project Name")),
                        project_type_raw=_raw(raw.get("Project Type")),
                        asset_type_raw=_raw(raw.get("Asset Type")),
                        language_count_raw=_raw(raw.get("Language Count")),
                        inhouse_vendor_raw=_raw(raw.get("InHouse/Vendor")),
                        hd_manager_raw=_raw(raw.get("HD Manager")),
                        rfi_date_raw=_raw(raw.get("RFI Date")),
                        rfi_closure_date_raw=_raw(raw.get("RFI Closure date")),
                        rfi_comments_raw=_raw(raw.get("RFI Comments")),
                        pilot_start_date_raw=_raw(raw.get("Pilot Start Date")),
                        pilot_eta_date_raw=_raw(raw.get("Pilot ETA Date")),
                        pilot_actual_closure_date_raw=_raw(raw.get("Pilot Actual Closure Date")),
                        pilot_status_raw=_raw(raw.get("Pilot Status")),
                        pilot_comments_raw=_raw(raw.get("Pilot Comments")),
                        project_start_date_raw=_raw(raw.get("Project Start Date")),
                        project_eta_date_raw=_raw(raw.get("Project ETA Date")),
                        project_actual_closure_date_raw=_raw(raw.get("Project Actual Closure Date")),
                        project_status_raw=_raw(raw.get("Project Status")),
                        project_comments_raw=_raw(raw.get("Project Comments")),
                        vendor_poc_email_raw=_raw(raw.get("Vendor POC Email")),
                        client_poc_email_raw=_raw(raw.get("Client POC Email")),
                        original_row={k: _raw(v) for k, v in raw.items()},
                        is_draft_pipeline=True,
                    ))
                    stats[sheet]["imported"] += 1

                elif sheet == "Daily Report":
                    # create records for dated comment columns and base row
                    dated_cols = parsed.get("dated_columns", [])
                    base_fields = dict(
                        canonical_project_id=canonical.id if canonical else None,
                        import_batch_id=batch.id,
                        source_workbook=filename or WORKBOOK_NAME,
                        source_worksheet=sheet,
                        source_row_number=row_number,
                        project_name_raw=_raw(raw.get("Project")),
                        stage_raw=_raw(raw.get("Stage")),
                        status_raw=_raw(raw.get("Status")),
                        vendor_inhouse_raw=_raw(raw.get("Vendor / In house")),
                        manager_raw=_raw(raw.get("Manager")),
                        rag_raw=_raw(raw.get("RAG")),
                        client_escalation_count_raw=_raw(raw.get("Client Escalation Count")),
                        escalation_status_raw=_raw(raw.get("Escalation Status")),
                        original_row={k: _raw(v) for k, v in raw.items()},
                        imported_at=utcnow(),
                    )
                    if dated_cols:
                        for dc in dated_cols:
                            col_name = dc["header"]
                            comment = _raw(raw.get(col_name))
                            if comment is None:
                                continue
                            rd, rd_raw, _ = _parse_date(dc["date"])
                            rec = ProjectDailyReport(
                                **base_fields,
                                report_date=rd,
                                report_date_raw=rd_raw or dc.get("raw"),
                                report_column_header=col_name,
                                is_dated_column=True,
                                status_comment_raw=comment,
                                source_hash=_hash_obj({"sheet": sheet, "row": row_number, "col": col_name, "comment": comment, "date": dc["date"]}),
                            )
                            db.add(rec)
                            stats[sheet]["imported"] += 1
                    else:
                        comment = _raw(raw.get("Status/Comments"))
                        rec = ProjectDailyReport(
                            **base_fields,
                            report_date=None,
                            report_date_raw=None,
                            report_column_header="Status/Comments",
                            is_dated_column=False,
                            status_comment_raw=comment,
                            source_hash=_hash_obj({"sheet": sheet, "row": row_number, "raw": base_fields["original_row"]}),
                        )
                        db.add(rec)
                        stats[sheet]["imported"] += 1

                elif sheet == "Details":
                    db.add(ProjectContact(
                        canonical_project_id=canonical.id if canonical else None,
                        import_batch_id=batch.id,
                        source_worksheet=sheet,
                        source_row_number=row_number,
                        project_name_raw=_raw(raw.get("Project Name")),
                        team_lead_email=_raw(raw.get("Team Lead Email")),
                        qa_lead_email=_raw(raw.get("QA Lead Email")),
                        training_lead_email=_raw(raw.get("Training Lead Email")),
                        work_type_raw=_raw(raw.get("Work Type")),
                        language_raw=_raw(raw.get("Language")),
                        original_row={k: _raw(v) for k, v in raw.items()},
                    ))
                    stats[sheet]["imported"] += 1

                elif sheet == "Quality Charter":
                    phase = r.get("phase")
                    is_phase_header = bool(r.get("is_phase_header"))
                    vals = r.get("values", [])
                    db.add(ProjectQualityCharterItem(
                        canonical_project_id=canonical.id if canonical else None,
                        import_batch_id=batch.id,
                        source_worksheet=sheet,
                        source_row_number=row_number,
                        project_name_raw=parsed.get("project_name"),
                        phase_raw=_raw(phase),
                        activity_raw=_raw(vals[0] if len(vals) > 0 else None),
                        due_date_raw=_raw(vals[1] if len(vals) > 1 else None),
                        due_date=_parse_date(vals[1] if len(vals) > 1 else None)[0],
                        status_raw=_raw(vals[2] if len(vals) > 2 else None),
                        enabler_raw=_raw(vals[3] if len(vals) > 3 else None),
                        is_phase_header=is_phase_header,
                        item_order=row_number,
                        original_row={k: _raw(v) for k, v in raw.items()},
                    ))
                    stats[sheet]["imported"] += 1

                elif sheet == "Language Codes":
                    lang = _norm_name(raw.get("Languages") or raw.get("Language"))
                    code = _norm_name(raw.get("Code"))
                    if lang and code:
                        existing = db.execute(select(LanguageCode).where(LanguageCode.code == code)).scalar_one_or_none()
                        if existing:
                            existing.language = lang
                            existing.original_row = {k: _raw(v) for k, v in raw.items()}
                        else:
                            db.add(LanguageCode(language=lang, code=code, source_worksheet=sheet, source_row_number=row_number, original_row={k: _raw(v) for k, v in raw.items()}))
                        stats[sheet]["imported"] += 1

                elif sheet in {"TL FMEA", "MOM Format"}:
                    db.add(OperationalReferenceRow(
                        import_batch_id=batch.id,
                        source_workbook=filename or WORKBOOK_NAME,
                        source_worksheet=sheet,
                        source_row_number=row_number,
                        original_headers=headers,
                        original_row={k: _raw(v) for k, v in raw.items()},
                        imported_at=utcnow(),
                    ))
                    stats[sheet]["imported"] += 1

                else:
                    # Active Projects, Deprioritized, Not Feasible, Dashboard
                    stats[sheet]["imported"] += 1

                if reason == "action_item_or_note":
                    stats[sheet]["flagged"] += 1
                    sr.match_status = "review"
                    sr.review_reason = reason
                elif sr.match_status == "unmatched":
                    stats[sheet]["flagged"] += 1

            except Exception as exc:
                stats[sheet]["errors"] += 1
                sr.match_status = "error"
                sr.review_reason = str(exc)[:500]
                errors.append({"sheet": sheet, "rowNumber": row_number, "error": str(exc)[:500]})

    db.flush()

    # IMPORTANT: Do not silently replace the portfolio. Active Projects rows
    # create/update canonical projects; supporting sheets enrich or link only.
    # Existing records are preserved unless an admin explicitly uses clear-all.

    batch.status = ImportStatus.COMMITTED
    batch.committed_at = utcnow()
    batch.valid_rows = sum(s.get("imported", 0) for s in stats.values())
    batch.error_rows = sum(s.get("errors", 0) for s in stats.values())
    batch.skipped_rows = sum(s.get("excluded", 0) for s in stats.values())
    batch.duplicate_rows = sum(s.get("flagged", 0) for s in stats.values())
    batch.summary = {
        "sheets": {k: dict(v) for k, v in stats.items()},
        "errors": errors[:200],
        "preview": preview["summary"],
        "replacedPortfolio": False,
        "seenProjects": len(seen_project_ids),
        "canonicalCreateSheets": sorted(CANONICAL_CREATE_SHEETS),
    }
    db.add(AuditLog(
        actor_user_id=actor_user_id,
        actor_email=actor_email,
        action=AuditAction.IMPORT,
        entity_type="project_workbook",
        entity_id=str(batch.id),
        new_values=batch.summary,
        created_at=utcnow(),
        ip_address=request.client.host if request and request.client else None,
        user_agent=request.headers.get("user-agent") if request else None,
    ))
    db.commit()
    return {"batchId": str(batch.id), "status": batch.status.value, "summary": batch.summary, "sheetSummaries": batch.summary["sheets"], "errors": errors[:200]}
