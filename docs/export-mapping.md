# Project Dashboard export — worksheet, column and database mapping

Generated from `backend/app/templates/Project Dashboard_V1.1.xlsx` and `backend/app/services/project_workbook_export.py`.

Every exported worksheet keeps the original Excel header spelling and column order. Values come from the database entity listed below; columns without an explicit field are reproduced from the stored raw source row (`project_source_rows.original_row` / `operational_reference_rows.original_row`).

## Dashboard

**Database entity:** `projects + project_source_rows`  
**Header row:** 1

| Column | Original Excel header | Database field / source |
| --- | --- | --- |
| A | S.No | computed from the raw `S.No`; new projects receive the next serial |
| B | Client | `projects.client_name_raw` |
| C | Project Name | `projects.name` |
| D | Project Type | `projects.project_type_raw` |
| E | Project Sub Type | `projects.project_sub_type_raw` |
| F | InHouse/Vendor | `projects.inhouse_vendor_raw` |
| G | RFI Date | `projects.rfi_date_raw` |
| H | RFI Closure date | `projects.rfi_closure_date_raw` |
| I | Pilot Start Date | `projects.pilot_start_date_raw` |
| J | Pilot Duration in Days | `projects.pilot_duration_days_raw` |
| K | Pilot ETA Date | `projects.pilot_eta_date_raw` |
| L | Pilot Actual Closure Date | `projects.pilot_actual_closure_date_raw` |
| M | Pilot Status | `projects.pilot_status_raw` |
| N | Pilot Comments | `projects.pilot_comments_raw` |
| O | Project Start Date | `projects.production_start_date_raw` |
| P | Project Duration in Days | `projects.project_duration_days_raw` |
| Q | Project ETA Date | `projects.production_eta_date_raw` |
| R | Project Actual Closure Date | `projects.project_actual_closure_date_raw` |
| S | Project Status | `projects.project_status_raw` |
| T | Project Comments | `projects.project_comments_raw` |
| U | HD POC Email | `projects.hd_poc_email_raw` |
| V | Vendor POC Email | `projects.vendor_poc_email_raw` |
| W | Client POC Email | `projects.client_poc_email_raw` |
| X | Language Count | `projects.language_count_raw` |
| Y | Planned Volume | `projects.planned_volume_raw` |
| Z | Ingested Volume | `projects.ingested_volume_raw` |
| AA | Planned Volume (In Minutes) | `projects.planned_volume_minutes_raw` |
| AB | Ingested Volume (In Minutes) | `projects.ingested_volume_minutes_raw` |
| AC | Headcount Required  | `projects.headcount_required_raw` |
| AD | Headcount Allocated | `projects.headcount_allocated_raw` |
| AE | Average AHT in Minutes | `projects.average_aht_minutes_raw` |
| AF | Rate per task | `projects.rate_per_task_raw` |
| AG | Billing | `projects.billing_raw` |

## Draft

**Database entity:** `project_pipeline_records + project_source_rows (+ projects)`  
**Header row:** 1

| Column | Original Excel header | Database field / source |
| --- | --- | --- |
| A | S.No | `project_pipeline_records.sno_raw` |
| B | Client | `projects.client_name_raw` (overlaid with `project_pipeline_records.client_raw` when present) |
| C | Entity | `projects.entity_raw` (overlaid with `project_pipeline_records.entity_raw` when present) |
| D | Project Name | `projects.name` (overlaid with `project_pipeline_records.project_name_raw` when present) |
| E | Project Type | `projects.project_type_raw` (overlaid with `project_pipeline_records.project_type_raw` when present) |
| F | Asset Type | `projects.asset_type_raw` (overlaid with `project_pipeline_records.asset_type_raw` when present) |
| G | Language Count | `projects.language_count_raw` (overlaid with `project_pipeline_records.language_count_raw` when present) |
| H | InHouse/Vendor | `projects.inhouse_vendor_raw` (overlaid with `project_pipeline_records.inhouse_vendor_raw` when present) |
| I | HD Manager | `projects.hd_manager_raw` (overlaid with `project_pipeline_records.hd_manager_raw` when present) |
| J | RFI Date | `projects.rfi_date_raw` (overlaid with `project_pipeline_records.rfi_date_raw` when present) |
| K | RFI Closure date | `projects.rfi_closure_date_raw` (overlaid with `project_pipeline_records.rfi_closure_date_raw` when present) |
| L | RFI Comments | `projects.rfi_comments_raw` (overlaid with `project_pipeline_records.rfi_comments_raw` when present) |
| M | Pilot Start Date | `projects.pilot_start_date_raw` (overlaid with `project_pipeline_records.pilot_start_date_raw` when present) |
| N | Pilot ETA Date | `projects.pilot_eta_date_raw` (overlaid with `project_pipeline_records.pilot_eta_date_raw` when present) |
| O | Pilot Actual Closure Date | `projects.pilot_actual_closure_date_raw` (overlaid with `project_pipeline_records.pilot_actual_closure_date_raw` when present) |
| P | Pilot Status | `projects.pilot_status_raw` (overlaid with `project_pipeline_records.pilot_status_raw` when present) |
| Q | Pilot Comments | `projects.pilot_comments_raw` (overlaid with `project_pipeline_records.pilot_comments_raw` when present) |
| R | Project Start Date | `projects.production_start_date_raw` (overlaid with `project_pipeline_records.project_start_date_raw` when present) |
| S | Project ETA Date | `projects.production_eta_date_raw` (overlaid with `project_pipeline_records.project_eta_date_raw` when present) |
| T | Project Actual Closure Date | `projects.project_actual_closure_date_raw` (overlaid with `project_pipeline_records.project_actual_closure_date_raw` when present) |
| U | Project Status | `projects.project_status_raw` (overlaid with `project_pipeline_records.project_status_raw` when present) |
| V | Project Comments | `projects.project_comments_raw` (overlaid with `project_pipeline_records.project_comments_raw` when present) |
| W | Vendor POC Email | `projects.vendor_poc_email_raw` (overlaid with `project_pipeline_records.vendor_poc_email_raw` when present) |
| X | Client POC Email | `projects.client_poc_email_raw` (overlaid with `project_pipeline_records.client_poc_email_raw` when present) |

## Active Projects

**Database entity:** `projects + project_source_rows`  
**Header row:** 1

| Column | Original Excel header | Database field / source |
| --- | --- | --- |
| A | S.No | computed from the raw `S.No`; new projects receive the next serial |
| B | Client | `projects.client_name_raw` |
| C | Project Name | `projects.name` |
| D | InHouse/Vendor | `projects.inhouse_vendor_raw` |
| E | Client Lead | `projects.client_lead_raw` |
| F | HD Manager | `projects.hd_manager_raw` |
| G | Project Current Stage | `projects.project_current_stage_raw` |
| H | RFI Date | `projects.rfi_date_raw` |
| I | RFI Closure date | `projects.rfi_closure_date_raw` |
| J | RFI/RFP Status | `project_source_rows.original_row["RFI/RFP Status"]` |
| K | RFI Comments | `projects.rfi_comments_raw` |
| L | Pilot Start Date | `projects.pilot_start_date_raw` |
| M | Pilot ETA Date | `projects.pilot_eta_date_raw` |
| N | Pilot Actual Closure Date | `projects.pilot_actual_closure_date_raw` |
| O | Pilot Status | `projects.pilot_status_raw` |
| P | Pilot Comments | `projects.pilot_comments_raw` |
| Q | Production Start Date | `projects.production_start_date_raw` |
| R | Production ETA Date | `projects.production_eta_date_raw` |
| S | Project Actual Closure Date | `projects.project_actual_closure_date_raw` |
| T | Project Status | `projects.project_status_raw` |
| U | Work Type | `projects.work_type_raw` |
| V | Current Headcount | `projects.current_headcount_reported_raw` |
| W | Total Project Volume | `projects.total_project_volume_raw` |
| X | Closed Volume | `projects.closed_volume_raw` |
| Y | Client Backlog | `projects.client_backlog_raw` |
| Z | SLA | `projects.sla_raw` |

## Quality Charter

**Database entity:** `project_quality_charter_items`  
**Header row:** 3

| Column | Original Excel header | Database field / source |
| --- | --- | --- |
| A | Phase 1 – Feasibility Assessment | `project_quality_charter_items.activity_raw` / `phase_raw` |
| B | Due Date | `project_quality_charter_items.due_date_raw` / `due_date` |
| C | Status | `project_quality_charter_items.status_raw` |
| D | Enabler | `project_quality_charter_items.enabler_raw` |

## Language Codes

**Database entity:** `language_codes`  
**Header row:** 1

| Column | Original Excel header | Database field / source |
| --- | --- | --- |
| A | Languages | `language_codes.language` |
| B | Code | `language_codes.code` |

## Daily Report

**Database entity:** `project_daily_reports`  
**Header row:** 2

| Column | Original Excel header | Database field / source |
| --- | --- | --- |
| A | Sl.No | `project_daily_reports.*_raw` |
| B | Project | `project_daily_reports.*_raw` |
| C | Stage | `project_daily_reports.*_raw` |
| D | Status | `project_daily_reports.*_raw` |
| E | Vendor / In house | `project_daily_reports.*_raw` |
| F | Manager | `project_daily_reports.*_raw` |
| G | Status/Comments | `project_daily_reports.report_date` → dated column, value `project_daily_reports.status_comment_raw` |
| H | RAG | `project_daily_reports.*_raw` |
| I | Status/Comments | `project_daily_reports.report_date` → dated column, value `project_daily_reports.status_comment_raw` |
| J | Client Escalation Count | `project_daily_reports.*_raw` |
| K | Escalation Status | `project_daily_reports.*_raw` |

## Deprioritized Projects

**Database entity:** `projects + project_source_rows`  
**Header row:** 1

| Column | Original Excel header | Database field / source |
| --- | --- | --- |
| A | S.No | computed from the raw `S.No`; new projects receive the next serial |
| B | Client | `projects.client_name_raw` |
| C | Project Name | `projects.name` |
| D | InHouse/Vendor | `projects.inhouse_vendor_raw` |
| E | HD Manager | `projects.hd_manager_raw` |
| F | Project Current Stage | `projects.project_current_stage_raw` |
| G | RFI Date | `projects.rfi_date_raw` |
| H | RFI Closure date | `projects.rfi_closure_date_raw` |
| I | RFI/RFP Status | `project_source_rows.original_row["RFI/RFP Status"]` |
| J | RFI Comments | `projects.rfi_comments_raw` |
| K | Pilot Start Date | `projects.pilot_start_date_raw` |
| L | Pilot ETA Date | `projects.pilot_eta_date_raw` |
| M | Pilot Actual Closure Date | `projects.pilot_actual_closure_date_raw` |
| N | Pilot Status | `projects.pilot_status_raw` |
| O | Pilot Comments | `projects.pilot_comments_raw` |
| P | Project Start Date | `projects.production_start_date_raw` |
| Q | Project ETA Date | `projects.production_eta_date_raw` |
| R | Project Actual Closure Date | `projects.project_actual_closure_date_raw` |
| S | Project Status | `projects.project_status_raw` |
| T | Project Comments | `projects.project_comments_raw` |
| U | Vendor POC Email | `projects.vendor_poc_email_raw` |
| V | Client POC Email | `projects.client_poc_email_raw` |

## Not Feasible

**Database entity:** `projects + project_source_rows`  
**Header row:** 1

| Column | Original Excel header | Database field / source |
| --- | --- | --- |
| A | S.No | computed from the raw `S.No`; new projects receive the next serial |
| B | Client | `projects.client_name_raw` |
| C | Project Name | `projects.name` |
| D | InHouse/Vendor | `projects.inhouse_vendor_raw` |
| E | HD Manager | `projects.hd_manager_raw` |
| F | Project Current Stage | `projects.project_current_stage_raw` |
| G | RFI Date | `projects.rfi_date_raw` |
| H | RFI Closure date | `projects.rfi_closure_date_raw` |
| I | RFI/RFP Status | `project_source_rows.original_row["RFI/RFP Status"]` |
| J | RFI Comments | `projects.rfi_comments_raw` |
| K | Pilot Start Date | `projects.pilot_start_date_raw` |
| L | Pilot ETA Date | `projects.pilot_eta_date_raw` |
| M | Pilot Actual Closure Date | `projects.pilot_actual_closure_date_raw` |
| N | Pilot Status | `projects.pilot_status_raw` |
| O | Pilot Comments | `projects.pilot_comments_raw` |
| P | Project Start Date | `projects.production_start_date_raw` |
| Q | Project ETA Date | `projects.production_eta_date_raw` |
| R | Project Actual Closure Date | `projects.project_actual_closure_date_raw` |
| S | Project Status | `projects.project_status_raw` |
| T | Project Comments | `projects.project_comments_raw` |
| U | Vendor POC Email | `projects.vendor_poc_email_raw` |
| V | Client POC Email | `projects.client_poc_email_raw` |

## Details

**Database entity:** `project_contacts`  
**Header row:** 1

| Column | Original Excel header | Database field / source |
| --- | --- | --- |
| A | Project Name | `project_contacts.project_name_raw` |
| B | Team Lead Email | `project_contacts.team_lead_email` |
| C | QA Lead Email | `project_contacts.qa_lead_email` |
| D | Training Lead Email | `project_contacts.training_lead_email` |
| E | Work Type | `project_contacts.work_type_raw` |
| F | Language | `project_contacts.language_raw` |

## TL FMEA

**Database entity:** `operational_reference_rows`  
**Header row:** 1

| Column | Original Excel header | Database field / source |
| --- | --- | --- |
| A | # | `operational_reference_rows.original_row` |
| B | Responsibility | `operational_reference_rows.original_row` |
| C | Daily Action | `operational_reference_rows.original_row` |

## MOM Format

**Database entity:** `operational_reference_rows`  
**Header row:** 1

| Column | Original Excel header | Database field / source |
| --- | --- | --- |
| A | Project Name | `operational_reference_rows.original_row` |
| B | [GR16] Data Collection for Prompt Attack - Project Intake (07/22) | `operational_reference_rows.original_row` |

## Notes on sheet-specific reconstruction

- **Dashboard / Draft / Active Projects / Deprioritized Projects / Not Feasible** — rows are reconstructed from the latest committed `project_source_rows` import batch, then current `projects` values are overlaid so edits appear. New projects created after that import are appended to the worksheet selected by `source_worksheet`, then lifecycle classification (`deprioritized`, `not_feasible`, `draft`, default `Active Projects`).
- **Draft** — `project_pipeline_records` fields take precedence over the raw source row where present.
- **Quality Charter** — reconstructed from explicit fields (`activity_raw`, `due_date_raw`, `status_raw`, `enabler_raw`, `phase_raw`, `is_phase_header`) because the flattened header mapping cannot represent the title/phase/activity rows unambiguously.
- **Daily Report** — the original workbook has two columns both headed `Status/Comments`. JSONB collapses duplicate keys, so the earlier dated column is restored from the workbook template, and each dated column is written from `project_daily_reports.report_date` + `status_comment_raw`. All dated updates are preserved.
- **Details** — one row per `project_contacts` record; `original_row` fills any column that has no explicit field.
- **TL FMEA / MOM Format** — free-form worksheets written back in original column order from `operational_reference_rows.original_row`. MOM Format row labels (for example `Date`) are used to restore date cell types.
- **Formula cells** — Dashboard and Active Projects formulas are left in place and the workbook is marked for full recalculation on open. Formula results are therefore recalculated by Excel rather than overwritten with cached values.
- **Formatting** — worksheet names, header text, column widths, hidden columns, frozen panes, auto filters, merged cells, data validations, conditional formatting and table definitions are inherited from the original template.
