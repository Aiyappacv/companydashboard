"""Write the project workbook export reconciliation report.

Usage (from ``backend``):

    ./venv/bin/python -m app.scripts.export_reconciliation [output.json]

The script rebuilds the workbook from PostgreSQL and compares every exported
cell that came from a database record with the value in the generated file.
It exits non-zero when the reconciliation finds a mismatch.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from app.db.session import SessionLocal
from app.services.project_workbook_export import export_reconciliation_report


def main() -> int:
    output = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("export-reconciliation.json")
    db = SessionLocal()
    try:
        report = export_reconciliation_report(db)
    finally:
        db.close()
    output.write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")
    print(f"Reconciliation written to {output}")
    print(f"worksheets={report['sheetCount']} ok={report['ok']} issues={len(report['issues'])}")
    for sheet, entry in report["sheets"].items():
        print(
            f"  {sheet}: rows={entry['rowCount']} cells={entry['cellsCompared']} "
            f"mismatches={entry['valueMismatches']} formulas={entry.get('formulaCellsPreserved', 0)}"
        )
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
