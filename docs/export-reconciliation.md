# Project Dashboard export reconciliation

Generated from the local PostgreSQL database on **2026-12-04** against the latest committed project-workbook import batch at generation time (`f9826112-57d1-4ae7-bf42-fdd4ecf7fb94`; the report records the exact batch id in `export-reconciliation.json`).

- Artifact: `Project_Dashboard_Export_2026-12-04.xlsx`
- MIME type: `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`
- Worksheets: 11 / 11 with original names
- Result: **OK** — 0 header issues, 0 row-count issues, 0 value mismatches
- Detailed machine-readable result: [`export-reconciliation.json`](./export-reconciliation.json)
- Worksheet/column/database mapping: [`export-mapping.md`](./export-mapping.md)

| Worksheet | Rows exported | Database cells compared | Mismatches | Formula cells preserved |
| --- | ---: | ---: | ---: | ---: |
| Dashboard | 41 | 173 | 0 | 23 |
| Draft | 23 | 221 | 0 | 0 |
| Active Projects | 21 | 315 | 0 | 14 |
| Quality Charter | 25 | 79 | 0 | 0 |
| Language Codes | 9 | 18 | 0 | 0 |
| Daily Report | 23 | 235 | 0 | 0 |
| Deprioritized Projects | 2 | 23 | 0 | 0 |
| Not Feasible | 2 | 23 | 0 | 0 |
| Details | 18 | 79 | 0 | 0 |
| TL FMEA | 12 | 32 | 0 | 0 |
| MOM Format | 14 | 28 | 0 | 0 |

The reconciliation rebuilds the workbook from the latest committed project-workbook import batch, overlays current canonical project values, reopens the generated `.xlsx`, and compares every cell whose value came from a database record.

## Verified behaviour

- All eleven original worksheets are present in the original order with original headers (including trailing spaces and the two `Status/Comments` columns in Daily Report).
- All imported rows are present at their original source row numbers; no pagination or visibility filters are applied.
- Values match the original workbook cells after import (dates, statuses, RAG values, blank cells, trailing whitespace).
- Canvas formatting is inherited from the template: worksheet names, widths, hidden columns, frozen panes, auto filters, merged cells, data validations, conditional formatting and table definitions.
- Formula cells are preserved and the workbook is marked `fullCalcOnLoad`; Excel recalculates Dashboard and Active Projects formulas when opened.
- The only difference from the original workbook's cached values is the 37 formula results (Dashboard 23, Active Projects 14). The formulas themselves are intact, so Excel/LibreOffice compute the same results on open; the exporter does not flatten them to values.
- Project names keep the original workbook whitespace when the stored canonical name differs only by whitespace; genuine renames still override it.
- Daily Report dated updates are preserved from `project_daily_reports`; the first duplicate `Status/Comments` column is restored from the template because JSONB cannot store duplicate header keys.
- An edit to a canonical project (`Client` changed in memory) appears in the next generated workbook at the existing row.
- A project created after the import is appended to the correct worksheet with the next `S.No` (tested against Active Projects, then rolled back — no database records were changed).
- `unzip -t` and `openpyxl.load_workbook` both open the generated file without errors.

## Commands

```bash
cd backend
./venv/bin/python -m app.scripts.export_reconciliation ../docs/export-reconciliation.json
./venv/bin/python -m pytest -q
```

Endpoint:

```http
GET /api/v1/projects/export
Authorization: Bearer <token>
```

Requires the `projects.export` permission and returns the dated `.xlsx` download with `Content-Disposition: attachment; filename="Project_Dashboard_Export_YYYY-MM-DD.xlsx"`.

## Notes

- The template is shipped at `backend/app/templates/Project Dashboard_V1.1.xlsx` and included in the Python package (`pyproject.toml` + `MANIFEST.in`).
- Cross-sheet duplicate projects (for example a project present in both Draft and Not Feasible) keep each worksheet's own source row values; the canonical project overlay applies to the row recorded as its primary source so distinct source rows are not collapsed.
