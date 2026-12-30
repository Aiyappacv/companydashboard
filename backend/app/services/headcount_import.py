from __future__ import annotations

import io
import uuid
from collections import Counter
from datetime import date, datetime
from typing import Any

from openpyxl import load_workbook


def _safe_load_workbook(content: bytes):
    try:
        return load_workbook(io.BytesIO(content), data_only=True)
    except TypeError as e:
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
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.time import utcnow
from app.models import AuditLog, Employee, ImportBatch, ImportRow, ImportRowError
from app.models.enums import AuditAction, EmployeeLifecycle, EmploymentType, ImportEntityType, ImportRowStatus, ImportStatus
from app.services.employment import effective_last_working_date, employment_ended
from app.services.workforce_dump_update import record_workforce_dump_update

EXPECTED_HEADERS = [
    "S.No", "EMP ID", "Name", "Manager", "LOB", "Role", "Official ID", "Location", "DOJ",
    "Status", "Notice/Not in Notice", "1st LWD", "2nd LWD", "3rd LWD", "Ops sheet", "Comments", "Ops Comments "
]
# accept minor trailing-space variant
HEADER_ALIASES = {"Ops Comments": "Ops Comments "}

CATEGORY_MAP = {
    "permanent": ("FTE", "Permanent"),
    "freelancer": ("CONTRACT", "Freelancer"),
    "ongoing": ("OTHER", "Ongoing"),
    "internship": ("OTHER", "Internship"),
}

NORMALIZED_LOCATION_MAP = {
    "wfh": "WFH",
    "wfo": "WFO",
    "remote": "Remote",
    "bangalore": "Bangalore",
    "coimbatore": "Coimbatore",
    "tirunelveli": "Tirunelveli",
}


def _norm(v: Any) -> str | None:
    if v is None:
        return None
    if isinstance(v, str):
        s = v.strip()
        return s if s != "" else None
    if isinstance(v, datetime):
        return v.isoformat()
    if isinstance(v, date):
        return v.isoformat()
    return str(v).strip() or None


def _raw(v: Any) -> str | None:
    if v is None:
        return None
    if isinstance(v, datetime):
        return v.strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(v, date):
        return v.isoformat()
    if isinstance(v, str):
        s = v.strip()
        return s if s != "" else None
    return str(v)


def _parse_date(v: Any) -> tuple[date | None, str | None]:
    raw = _raw(v)
    if raw is None:
        return None, None
    if isinstance(v, datetime):
        return v.date(), raw
    if isinstance(v, date):
        return v, raw
    s = raw.strip()
    if s in {"-", "NA", "N/A", "Not in Notice", "Permanent"}:
        return None, s
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%m/%d/%Y", "%d-%b-%Y", "%d-%b-%y"):
        try:
            return datetime.strptime(s, fmt).date(), raw
        except Exception:
            pass
    return None, raw


def _normalize_location(loc: str | None) -> str | None:
    if not loc:
        return None
    s = loc.strip()
    return NORMALIZED_LOCATION_MAP.get(s.lower(), s)


def _normalize_operational_status(ops_sheet_status: str | None) -> str | None:
    if not ops_sheet_status:
        return None
    s = ops_sheet_status.strip()
    if s.lower() == "active":
        return "Active"
    return s


def _normalize_notice_status(notice_status: str | None) -> str | None:
    # Preserve original classification. "Permanent" must remain Permanent.
    if notice_status is None:
        return None
    s = notice_status.strip()
    if not s:
        return None
    low = s.lower()
    if low == "notice":
        return "Notice"
    if low == "not in notice":
        return "Not in Notice"
    if low == "permanent":
        return "Permanent"
    return s


def _normalize_status(
    source_status: str | None,
    notice_status: str | None,
    ops_sheet_status: str | None,
    *,
    first_lwd: str | None = None,
    second_lwd: str | None = None,
    third_lwd: str | None = None,
    employment_end_date: date | None = None,
) -> EmployeeLifecycle:
    # Preserve the source classification in its own columns. Lifecycle is
    # derived from the latest known exit date (LWD stages plus the directory
    # End date, which may carry a later extension). ``source_status`` itself is
    # usually the original notice date, not the current exit date.
    _ = source_status, notice_status, ops_sheet_status
    if employment_ended(
        first_lwd=first_lwd,
        second_lwd=second_lwd,
        third_lwd=third_lwd,
        employment_end_date=employment_end_date,
    ):
        return EmployeeLifecycle.EXITED
    return EmployeeLifecycle.ACTIVE


def read_headcount_workbook(content: bytes) -> dict:
    wb = _safe_load_workbook(content)
    sheet_name = "Raw_data_HC" if "Raw_data_HC" in wb.sheetnames else wb.sheetnames[0]
    ws = wb[sheet_name]
    headers = [str(c.value).strip() if c.value is not None else "" for c in ws[1]]
    # normalize known alias
    norm_headers = [HEADER_ALIASES.get(h, h) for h in headers]
    rows = []
    for idx, r in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2):
        rec = {}
        all_empty = True
        for i, h in enumerate(norm_headers):
            if not h:
                continue
            val = r[i] if i < len(r) else None
            if val is not None and not (isinstance(val, str) and val.strip() == ""):
                all_empty = False
            rec[h] = val
        if all_empty:
            continue
        rec["_row"] = idx
        rows.append(rec)

    pivot = None
    if "Pivot_Raw_data" in wb.sheetnames:
        pws = wb["Pivot_Raw_data"]
        p_headers = [str(c.value).strip() if c.value is not None else f"Column {i+1}" for i, c in enumerate(pws[1])]
        p_rows = []
        for r in pws.iter_rows(min_row=2, values_only=True):
            row_obj = {}
            all_empty = True
            for i, h in enumerate(p_headers):
                val = r[i] if i < len(r) else None
                if val is not None and not (isinstance(val, str) and val.strip() == ""):
                    all_empty = False
                row_obj[h] = _raw(val)
            if not all_empty:
                p_rows.append(row_obj)
        pivot = {"sheet": "Pivot_Raw_data", "headers": p_headers, "rows": p_rows}

    return {"sheet": sheet_name, "headers": norm_headers, "expected": EXPECTED_HEADERS, "rows": rows, "pivot": pivot}


def validate_headcount(rows: list[dict]) -> dict:
    header_issues = []
    present = set(rows[0].keys()) if rows else set()
    # header validation done by caller with actual headers; here validate rows
    emp_id_values = []
    official_values = []
    for r in rows:
        emp = _norm(r.get("EMP ID"))
        if emp is not None:
            emp_id_values.append(emp)
        off = _norm(r.get("Official ID"))
        if off is not None:
            official_values.append(off.lower())
    emp_counts = Counter(emp_id_values)
    off_counts = Counter(official_values)

    preview_rows = []
    errors = []
    valid = invalid = dup = review = 0
    for r in rows:
        rownum = r["_row"]
        row_errors = []
        row_warnings = []
        source_emp_id = _norm(r.get("EMP ID"))
        official_email = _norm(r.get("Official ID"))
        name = _norm(r.get("Name"))
        role = _norm(r.get("Role"))
        doj, doj_raw = _parse_date(r.get("DOJ"))
        first_lwd, first_lwd_raw = _parse_date(r.get("1st LWD"))
        second_lwd, second_lwd_raw = _parse_date(r.get("2nd LWD"))
        third_lwd, third_lwd_raw = _parse_date(r.get("3rd LWD"))

        if not name:
            row_errors.append(("Name", "required", "Name is required"))
        if not official_email or "@" not in official_email:
            row_errors.append(("Official ID", "invalid_email", "Official ID/email is required"))
        if not role:
            row_errors.append(("Role", "required", "Role is required"))
        role_key = (role or "").strip().lower()
        if role_key and role_key not in CATEGORY_MAP:
            row_errors.append(("Role", "invalid_category", f"Unsupported Role '{role}'"))

        needs_review = False
        reasons = []
        if source_emp_id is None:
            needs_review = True
            reasons.append("Missing EMP ID")
            row_warnings.append(("EMP ID", "missing_emp_id", "EMP ID is missing"))
        elif source_emp_id == "-":
            needs_review = True
            reasons.append("Placeholder EMP ID '-'")
            row_warnings.append(("EMP ID", "placeholder_emp_id", "EMP ID is '-' placeholder"))
        elif emp_counts.get(source_emp_id, 0) > 1:
            needs_review = True
            reasons.append(f"Duplicate EMP ID '{source_emp_id}' in workbook")
            row_warnings.append(("EMP ID", "duplicate_emp_id", f"Duplicate EMP ID '{source_emp_id}'"))

        if official_email and off_counts.get(official_email.lower(), 0) > 1:
            needs_review = True
            reasons.append(f"Duplicate Official ID '{official_email}' in workbook")
            row_warnings.append(("Official ID", "duplicate_official_id", f"Duplicate Official ID '{official_email}'"))

        for fld, raw in [("1st LWD", _raw(r.get("1st LWD"))), ("2nd LWD", _raw(r.get("2nd LWD"))), ("3rd LWD", _raw(r.get("3rd LWD")))]:
            if raw and raw not in {"-", "NA", "N/A"}:
                # parsed above; if could not parse as date and is not known placeholder, flag
                parsed, _ = _parse_date(raw)
                if parsed is None and raw not in {"Not in Notice", "Permanent"}:
                    row_warnings.append((fld, "unparsed_date", f"{fld} value '{raw}' preserved as raw text; no date parsed"))

        normalized = {
            "source_sno": r.get("S.No"),
            "source_employee_id": source_emp_id,
            "employee_name": name,
            "manager_name": _norm(r.get("Manager")),
            "lob": _norm(r.get("LOB")),
            "employment_category": role,
            "official_email": official_email.lower() if official_email else None,
            "location": _norm(r.get("Location")),
            "normalized_location": _normalize_location(_norm(r.get("Location"))),
            "date_of_joining": doj.isoformat() if doj else None,
            "source_status": _raw(r.get("Status")),
            "notice_status": _raw(r.get("Notice/Not in Notice")),
            "first_lwd": first_lwd.isoformat() if first_lwd else None,
            "second_lwd": second_lwd.isoformat() if second_lwd else None,
            "third_lwd": third_lwd.isoformat() if third_lwd else None,
            "first_lwd_raw": first_lwd_raw,
            "second_lwd_raw": second_lwd_raw,
            "third_lwd_raw": third_lwd_raw,
            "ops_sheet_status": _raw(r.get("Ops sheet")),
            "comments": _raw(r.get("Comments")),
            "ops_comments": _raw(r.get("Ops Comments ")) or _raw(r.get("Ops Comments")),
            "source_row_number": rownum,
            "needs_review": needs_review,
            "review_reason": "; ".join(reasons) if reasons else None,
        }

        status = "error" if row_errors else ("review" if needs_review else "valid")
        if status == "valid":
            valid += 1
        elif status == "error":
            invalid += 1
        else:
            review += 1
        for col, code, msg in row_errors:
            errors.append({"row": rownum, "column": col, "code": code, "message": msg, "severity": "error"})
        for col, code, msg in row_warnings:
            errors.append({"row": rownum, "column": col, "code": code, "message": msg, "severity": "warning"})

        preview_rows.append({
            "rowNumber": rownum,
            "status": status,
            "errors": [e for e in errors if e["row"] == rownum and e["severity"] == "error"],
            "warnings": [w for w in errors if w["row"] == rownum and w["severity"] == "warning"],
            "raw": {k: _raw(v) for k, v in r.items() if k != "_row"},
            "normalized": normalized,
        })

    summary = {
        "totalRows": len(rows),
        "validRows": valid,
        "errorRows": invalid,
        "reviewRows": review,
        "duplicateEmpIdRows": sum(1 for r in preview_rows if any(w["code"] in ("duplicate_emp_id", "placeholder_emp_id") for w in r["warnings"])),
        "missingEmpIdRows": sum(1 for r in preview_rows if any(w["code"] == "missing_emp_id" for w in r["warnings"])),
        "duplicateOfficialIdRows": sum(1 for r in preview_rows if any(w["code"] == "duplicate_official_id" for w in r["warnings"])),
        "uniqueOfficialIds": len(off_counts),
        "uniqueEmpIds": len([k for k in emp_counts.keys() if k != "-"]),
    }
    return {"summary": summary, "rows": preview_rows, "errors": errors, "headerIssues": header_issues, "empIdCounts": emp_counts, "officialIdCounts": off_counts}


def commit_headcount_import(db: Session, rows: list[dict], batch: ImportBatch, actor_user_id=None, actor_email=None, request=None) -> dict:
    inserted = updated = skipped = 0
    conflicts = []
    for r in rows:
        n = r["normalized"]
        official = (n.get("official_email") or "").lower().strip()
        if not official:
            skipped += 1
            continue
        if r["status"] == "error":
            skipped += 1
            continue

        # upsert by official_email (approved reconciliation key). Never silently merge conflicting records.
        existing = db.execute(select(Employee).where(Employee.official_email == official)).scalar_one_or_none()
        if existing is None:
            # fallback: match by email
            existing = db.execute(select(Employee).where(Employee.email == official)).scalar_one_or_none()

        role = (n.get("employment_category") or "").strip().lower()
        emp_type, _ = CATEGORY_MAP.get(role, (None, n.get("employment_category")))
        employment_type = EmploymentType(emp_type) if emp_type else None

        derived_status = _normalize_status(
            n.get("source_status"),
            n.get("notice_status"),
            n.get("ops_sheet_status"),
            first_lwd=n.get("first_lwd"),
            second_lwd=n.get("second_lwd"),
            third_lwd=n.get("third_lwd"),
            employment_end_date=existing.employment_end_date if existing else None,
        )
        if (
            existing is not None
            and existing.employment_status == EmployeeLifecycle.EXITED
            and derived_status == EmployeeLifecycle.ACTIVE
            and effective_last_working_date(
                first_lwd=n.get("first_lwd"),
                second_lwd=n.get("second_lwd"),
                third_lwd=n.get("third_lwd"),
                employment_end_date=existing.employment_end_date,
            )
            is None
        ):
            # No exit-date signal in the row: keep a manually recorded closure.
            derived_status = EmployeeLifecycle.EXITED

        payload = dict(
            source_sno=int(n["source_sno"]) if n.get("source_sno") is not None else None,
            source_employee_id=n.get("source_employee_id"),
            full_name=n.get("employee_name") or existing.full_name if existing else n.get("employee_name"),
            manager_name=n.get("manager_name"),
            lob=n.get("lob"),
            employment_category=n.get("employment_category"),
            official_email=official,
            email=official,
            location_name=n.get("location"),
            normalized_location=n.get("normalized_location"),
            joined_on=datetime.fromisoformat(n["date_of_joining"]).date() if n.get("date_of_joining") else (existing.joined_on if existing else None),
            source_status=n.get("source_status"),
            notice_status=n.get("notice_status"),
            first_lwd=datetime.fromisoformat(n["first_lwd"]).date() if n.get("first_lwd") else None,
            second_lwd=datetime.fromisoformat(n["second_lwd"]).date() if n.get("second_lwd") else None,
            third_lwd=datetime.fromisoformat(n["third_lwd"]).date() if n.get("third_lwd") else None,
            first_lwd_raw=n.get("first_lwd_raw"),
            second_lwd_raw=n.get("second_lwd_raw"),
            third_lwd_raw=n.get("third_lwd_raw"),
            ops_sheet_status=n.get("ops_sheet_status"),
            comments=n.get("comments"),
            ops_comments=n.get("ops_comments"),
            source_row_number=n.get("source_row_number"),
            import_batch_id=batch.id,
            needs_review=bool(n.get("needs_review")),
            review_reason=n.get("review_reason"),
            employment_type=employment_type,
            employment_status=derived_status,
        )

        if existing:
            # conflict check: if existing has a different non-empty source_employee_id that is real, flag
            existing_emp_id = (existing.source_employee_id or "").strip()
            incoming_emp_id = (payload.get("source_employee_id") or "").strip()
            if existing_emp_id and incoming_emp_id and existing_emp_id not in {"-"} and incoming_emp_id not in {"-"} and existing_emp_id != incoming_emp_id:
                conflicts.append({"officialEmail": official, "row": n.get("source_row_number"), "reason": f"EMP ID conflict existing={existing_emp_id} incoming={incoming_emp_id}"})
                existing.needs_review = True
                existing.review_reason = ((existing.review_reason or "") + f"; EMP ID conflict incoming {incoming_emp_id}").strip("; ")
                skipped += 1
                continue
            for k, v in payload.items():
                setattr(existing, k, v)
            existing.updated_by_user_id = actor_user_id
            updated += 1
        else:
            # generate internal employee_code
            base_code = (n.get("source_employee_id") or "").strip()
            if base_code and base_code != "-":
                employee_code = f"EMP-{base_code}"
            else:
                employee_code = f"HC-{n.get('source_row_number')}"
            # ensure uniqueness
            candidate = employee_code
            i = 1
            while db.execute(select(Employee.id).where(Employee.employee_code == candidate)).scalar_one_or_none():
                i += 1
                candidate = f"{employee_code}-{i}"
            emp = Employee(
                id=uuid.uuid4(),
                employee_code=candidate,
                weekly_capacity_hours=40,
                expected_aht_seconds=0,
                actual_aht_seconds=0,
                production_progress=0,
                **payload,
            )
            db.add(emp)
            inserted += 1

    batch.status = ImportStatus.COMMITTED
    batch.inserted_rows = inserted
    batch.updated_rows = updated
    batch.error_rows = skipped
    batch.committed_at = utcnow()
    batch.summary = {"inserted": inserted, "updated": updated, "skipped": skipped, "conflicts": conflicts}
    db.add(AuditLog(actor_user_id=actor_user_id, actor_email=actor_email, action=AuditAction.IMPORT, entity_type="employee_headcount", entity_id=str(batch.id), new_values=batch.summary, created_at=utcnow(), ip_address=request.client.host if request and request.client else None, user_agent=request.headers.get("user-agent") if request else None))
    record_workforce_dump_update(
        db,
        actor_user_id=actor_user_id,
        actor_label=actor_email,
        source="import",
    )
    db.commit()
    return {"batchId": str(batch.id), "inserted": inserted, "updated": updated, "skipped": skipped, "conflicts": conflicts}
