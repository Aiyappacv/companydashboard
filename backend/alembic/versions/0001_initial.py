"""initial baseline schema (core tables)

Revision ID: 0001_initial
Revises:
Create Date: 2026-12-03 00:00:00

Creates the foundational PostgreSQL enums and core tables required before
incremental migrations 0002-0018 run. This is the real bootstrap baseline for
an empty database.

Notes:
- Uses IF NOT EXISTS / guarded enum creation so it is safe when objects already
  exist in environments that were previously bootstrapped outside Alembic.
- Does NOT create tables added by later migrations (0003+); those remain owned by
  their original migrations.
- Does NOT use SQLAlchemy metadata.create_all() at runtime; DDL is explicit/stable.
"""
from __future__ import annotations

from alembic import op

revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None

_BASELINE_SQL = r"""
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'audit_action') THEN
        CREATE TYPE audit_action AS ENUM ('CREATE', 'UPDATE', 'DELETE', 'PERMANENT_DELETE', 'IMPORT', 'EXPORT', 'LOGIN', 'LOGOUT');
    END IF;
END$$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'alert_severity') THEN
        CREATE TYPE alert_severity AS ENUM ('critical', 'high', 'medium', 'low');
    END IF;
END$$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'notification_frequency') THEN
        CREATE TYPE notification_frequency AS ENUM ('immediate', 'hourly', 'daily', 'weekly');
    END IF;
END$$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'report_category') THEN
        CREATE TYPE report_category AS ENUM ('delivery', 'workforce', 'capacity', 'productivity', 'governance');
    END IF;
END$$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'employment_type') THEN
        CREATE TYPE employment_type AS ENUM ('FTE', 'CONTRACT', 'OTHER');
    END IF;
END$$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'manager_role') THEN
        CREATE TYPE manager_role AS ENUM ('PM', 'AM', 'OM', 'SM');
    END IF;
END$$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'employee_lifecycle') THEN
        CREATE TYPE employee_lifecycle AS ENUM ('ACTIVE', 'ON_LEAVE', 'EXITED');
    END IF;
END$$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'import_entity_type') THEN
        CREATE TYPE import_entity_type AS ENUM ('employees', 'projects', 'assignments', 'movements', 'production_updates', 'project_workbook');
    END IF;
END$$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'import_status') THEN
        CREATE TYPE import_status AS ENUM ('uploaded', 'validated', 'committed', 'failed', 'cancelled');
    END IF;
END$$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'alert_category') THEN
        CREATE TYPE alert_category AS ENUM ('eta_risk', 'headcount_shortage', 'excess_capacity', 'aht_threshold', 'progress_behind', 'utilization', 'missing_update', 'operational');
    END IF;
END$$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'report_format') THEN
        CREATE TYPE report_format AS ENUM ('CSV', 'XLSX', 'PDF');
    END IF;
END$$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'report_run_status') THEN
        CREATE TYPE report_run_status AS ENUM ('queued', 'generated', 'failed');
    END IF;
END$$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'permission_effect') THEN
        CREATE TYPE permission_effect AS ENUM ('GRANT', 'DENY');
    END IF;
END$$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'theme_choice') THEN
        CREATE TYPE theme_choice AS ENUM ('light', 'dark', 'system');
    END IF;
END$$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'import_row_status') THEN
        CREATE TYPE import_row_status AS ENUM ('pending', 'valid', 'error', 'duplicate', 'committed', 'skipped');
    END IF;
END$$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'work_type') THEN
        CREATE TYPE work_type AS ENUM ('voice', 'non_voice', 'back_office', 'quality', 'data', 'blended');
    END IF;
END$$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'priority') THEN
        CREATE TYPE priority AS ENUM ('high', 'medium', 'low');
    END IF;
END$$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'project_lifecycle') THEN
        CREATE TYPE project_lifecycle AS ENUM ('active', 'completed', 'on_hold', 'cancelled');
    END IF;
END$$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'alert_status') THEN
        CREATE TYPE alert_status AS ENUM ('open', 'acknowledged', 'resolved');
    END IF;
END$$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'movement_type') THEN
        CREATE TYPE movement_type AS ENUM ('transfer', 'promotion', 'allocation_change', 'onboarding', 'release');
    END IF;
END$$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'milestone_status') THEN
        CREATE TYPE milestone_status AS ENUM ('complete', 'in_progress', 'pending', 'missed');
    END IF;
END$$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'phase_name') THEN
        CREATE TYPE phase_name AS ENUM ('feasibility', 'pilot', 'production', 'rework');
    END IF;
END$$;


CREATE TABLE IF NOT EXISTS app_users (
	id UUID NOT NULL, 
	email VARCHAR(255) NOT NULL, 
	password_hash TEXT NOT NULL, 
	full_name VARCHAR(120) NOT NULL, 
	role VARCHAR(64) NOT NULL, 
	employee_id UUID, 
	is_active BOOLEAN NOT NULL, 
	must_change_password BOOLEAN NOT NULL, 
	last_login_at TIMESTAMP WITH TIME ZONE, 
	deleted_at TIMESTAMP WITH TIME ZONE, 
	created_by_user_id UUID, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_app_users PRIMARY KEY (id), 
	CONSTRAINT uq_app_users_email UNIQUE (email), 
	CONSTRAINT uq_app_users_employee_id UNIQUE (employee_id), 
	CONSTRAINT fk_app_users_created_by_user_id_app_users FOREIGN KEY(created_by_user_id) REFERENCES app_users (id) ON DELETE SET NULL
);


CREATE TABLE IF NOT EXISTS audit_logs (
	id BIGSERIAL NOT NULL, 
	actor_user_id UUID, 
	actor_email VARCHAR(255), 
	action audit_action NOT NULL, 
	entity_type VARCHAR(60) NOT NULL, 
	entity_id TEXT, 
	previous_values JSONB, 
	new_values JSONB, 
	changed_fields TEXT[], 
	request_id UUID, 
	ip_address INET, 
	user_agent TEXT, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_audit_logs PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS ix_audit_logs_actor ON audit_logs (actor_user_id, created_at);

CREATE INDEX IF NOT EXISTS ix_audit_logs_created_at ON audit_logs (created_at);

CREATE INDEX IF NOT EXISTS ix_audit_logs_entity ON audit_logs (entity_type, entity_id, created_at);

CREATE INDEX IF NOT EXISTS ix_audit_logs_action ON audit_logs (action, created_at);


CREATE TABLE IF NOT EXISTS business_units (
	id SMALLSERIAL NOT NULL, 
	name VARCHAR(120) NOT NULL, 
	is_active BOOLEAN NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_business_units PRIMARY KEY (id), 
	CONSTRAINT uq_business_units_name UNIQUE (name)
);


CREATE TABLE IF NOT EXISTS capacity_assumptions (
	id SMALLINT NOT NULL, 
	hours_per_day NUMERIC(4, 2) NOT NULL, 
	target_utilization NUMERIC(5, 4) NOT NULL, 
	contract_fte_factor NUMERIC(5, 4) NOT NULL, 
	add_threshold NUMERIC(4, 2) NOT NULL, 
	reduce_threshold NUMERIC(4, 2) NOT NULL, 
	aht_tolerance NUMERIC(5, 4) NOT NULL, 
	updated_by_user_id UUID, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_capacity_assumptions PRIMARY KEY (id), 
	CONSTRAINT ck_capacity_assumptions_ck_capacity_assumptions_singleton CHECK (id = 1), 
	CONSTRAINT ck_capacity_assumptions_ck_capacity_assumptions_hours CHECK (hours_per_day >= 0 AND hours_per_day <= 24), 
	CONSTRAINT ck_capacity_assumptions_ck_capacity_assumptions_target CHECK (target_utilization >= 0 AND target_utilization <= 1), 
	CONSTRAINT ck_capacity_assumptions_ck_capacity_assumptions_contract CHECK (contract_fte_factor >= 0 AND contract_fte_factor <= 1), 
	CONSTRAINT ck_capacity_assumptions_ck_capacity_assumptions_add CHECK (add_threshold >= 0), 
	CONSTRAINT ck_capacity_assumptions_ck_capacity_assumptions_reduce CHECK (reduce_threshold >= 0), 
	CONSTRAINT ck_capacity_assumptions_ck_capacity_assumptions_aht CHECK (aht_tolerance >= 0 AND aht_tolerance <= 1)
);


CREATE TABLE IF NOT EXISTS clients (
	id SMALLSERIAL NOT NULL, 
	name VARCHAR(120) NOT NULL, 
	is_active BOOLEAN NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_clients PRIMARY KEY (id), 
	CONSTRAINT uq_clients_name UNIQUE (name)
);


CREATE TABLE IF NOT EXISTS designations (
	id SMALLSERIAL NOT NULL, 
	name VARCHAR(64) NOT NULL, 
	level SMALLINT NOT NULL, 
	is_leadership BOOLEAN NOT NULL, 
	sort_order SMALLINT NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_designations PRIMARY KEY (id), 
	CONSTRAINT uq_designations_name UNIQUE (name)
);


CREATE TABLE IF NOT EXISTS locations (
	id SMALLSERIAL NOT NULL, 
	name VARCHAR(64) NOT NULL, 
	region VARCHAR(64), 
	timezone VARCHAR(64), 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_locations PRIMARY KEY (id), 
	CONSTRAINT uq_locations_name UNIQUE (name)
);


CREATE TABLE IF NOT EXISTS notification_settings (
	id SMALLINT NOT NULL, 
	company_email VARCHAR(255) NOT NULL, 
	minimum_severity alert_severity NOT NULL, 
	frequency notification_frequency NOT NULL, 
	escalation_after_minutes SMALLINT NOT NULL, 
	escalation_recipients TEXT[] NOT NULL, 
	include_project_details BOOLEAN NOT NULL, 
	send_critical_immediately BOOLEAN NOT NULL, 
	quiet_hours_enabled BOOLEAN NOT NULL, 
	quiet_hours_start TIME WITHOUT TIME ZONE NOT NULL, 
	quiet_hours_end TIME WITHOUT TIME ZONE NOT NULL, 
	updated_by_user_id UUID, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_notification_settings PRIMARY KEY (id), 
	CONSTRAINT ck_notification_settings_ck_notification_settings_singleton CHECK (id = 1), 
	CONSTRAINT ck_notification_settings_ck_notification_settings_escalation CHECK (escalation_after_minutes >= 0 AND escalation_after_minutes <= 1440)
);


CREATE TABLE IF NOT EXISTS permissions (
	key VARCHAR(80) NOT NULL, 
	description TEXT NOT NULL, 
	category VARCHAR(40) NOT NULL, 
	is_sensitive BOOLEAN NOT NULL, 
	CONSTRAINT pk_permissions PRIMARY KEY (key)
);


CREATE TABLE IF NOT EXISTS report_definitions (
	id VARCHAR(80) NOT NULL, 
	title VARCHAR(160) NOT NULL, 
	description TEXT NOT NULL, 
	category report_category NOT NULL, 
	owner VARCHAR(120) NOT NULL, 
	preview_columns JSONB NOT NULL, 
	is_active BOOLEAN NOT NULL, 
	sort_order SMALLINT NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_report_definitions PRIMARY KEY (id)
);


CREATE TABLE IF NOT EXISTS skills (
	id SERIAL NOT NULL, 
	name VARCHAR(80) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_skills PRIMARY KEY (id), 
	CONSTRAINT uq_skills_name UNIQUE (name)
);


CREATE TABLE IF NOT EXISTS employees (
	id UUID NOT NULL, 
	employee_code VARCHAR(32) NOT NULL, 
	full_name VARCHAR(255) NOT NULL, 
	email VARCHAR(255) NOT NULL, 
	designation_id SMALLINT, 
	employment_type employment_type, 
	manager_id UUID, 
	manager_role manager_role, 
	location_id SMALLINT, 
	joined_on DATE, 
	weekly_capacity_hours NUMERIC(5, 2) NOT NULL, 
	expected_aht_seconds NUMERIC(8, 2) NOT NULL, 
	actual_aht_seconds NUMERIC(8, 2) NOT NULL, 
	production_progress NUMERIC(6, 4) NOT NULL, 
	employment_status employee_lifecycle NOT NULL, 
	avatar_tint VARCHAR(7), 
	notes TEXT, 
	deleted_at TIMESTAMP WITH TIME ZONE, 
	created_by_user_id UUID, 
	updated_by_user_id UUID, 
	source_sno INTEGER, 
	source_employee_id VARCHAR(64), 
	manager_name VARCHAR(255), 
	lob VARCHAR(120), 
	employment_category VARCHAR(64), 
	official_email VARCHAR(255), 
	location_name VARCHAR(120), 
	normalized_location VARCHAR(120), 
	source_status VARCHAR(120), 
	notice_status VARCHAR(64), 
	first_lwd DATE, 
	second_lwd DATE, 
	third_lwd DATE, 
	first_lwd_raw VARCHAR(120), 
	second_lwd_raw VARCHAR(120), 
	third_lwd_raw VARCHAR(120), 
	ops_sheet_status VARCHAR(64), 
	comments TEXT, 
	ops_comments TEXT, 
	work_mode VARCHAR(40), 
	employment_end_date DATE, 
	sap_status VARCHAR(120), 
	language VARCHAR(120), 
	tech_language VARCHAR(120), 
	source_row_number INTEGER, 
	import_batch_id UUID, 
	needs_review BOOLEAN DEFAULT false NOT NULL, 
	review_reason TEXT, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_employees PRIMARY KEY (id), 
	CONSTRAINT ck_employees_ck_employees_manager_not_self CHECK (manager_id IS DISTINCT FROM id), 
	CONSTRAINT ck_employees_ck_employees_weekly_capacity CHECK (weekly_capacity_hours >= 0 AND weekly_capacity_hours <= 168), 
	CONSTRAINT ck_employees_ck_employees_expected_aht CHECK (expected_aht_seconds >= 0), 
	CONSTRAINT ck_employees_ck_employees_actual_aht CHECK (actual_aht_seconds >= 0), 
	CONSTRAINT ck_employees_ck_employees_progress CHECK (production_progress >= 0 AND production_progress <= 1.2), 
	CONSTRAINT uq_employees_employee_code UNIQUE (employee_code), 
	CONSTRAINT uq_employees_email UNIQUE (email), 
	CONSTRAINT fk_employees_designation_id_designations FOREIGN KEY(designation_id) REFERENCES designations (id) ON DELETE RESTRICT, 
	CONSTRAINT fk_employees_manager_id_employees FOREIGN KEY(manager_id) REFERENCES employees (id) ON DELETE SET NULL, 
	CONSTRAINT fk_employees_location_id_locations FOREIGN KEY(location_id) REFERENCES locations (id) ON DELETE RESTRICT, 
	CONSTRAINT fk_employees_created_by_user_id_app_users FOREIGN KEY(created_by_user_id) REFERENCES app_users (id) ON DELETE SET NULL, 
	CONSTRAINT fk_employees_updated_by_user_id_app_users FOREIGN KEY(updated_by_user_id) REFERENCES app_users (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS ix_employees_source_employee_id ON employees (source_employee_id);

CREATE INDEX IF NOT EXISTS ix_employees_manager_id ON employees (manager_id);

CREATE INDEX IF NOT EXISTS ix_employees_designation_id ON employees (designation_id);

CREATE INDEX IF NOT EXISTS ix_employees_employment_status ON employees (employment_status);

CREATE INDEX IF NOT EXISTS ix_employees_deleted_at ON employees (deleted_at);

CREATE INDEX IF NOT EXISTS ix_employees_official_email ON employees (official_email);

CREATE INDEX IF NOT EXISTS ix_employees_employment_category ON employees (employment_category);

CREATE INDEX IF NOT EXISTS ix_employees_manager_role ON employees (manager_role);


CREATE TABLE IF NOT EXISTS import_batches (
	id UUID NOT NULL, 
	entity_type import_entity_type NOT NULL, 
	original_file_name VARCHAR(255) NOT NULL, 
	sheet_name VARCHAR(120), 
	header_row SMALLINT NOT NULL, 
	column_mapping JSONB NOT NULL, 
	status import_status NOT NULL, 
	total_rows INTEGER NOT NULL, 
	valid_rows INTEGER NOT NULL, 
	error_rows INTEGER NOT NULL, 
	duplicate_rows INTEGER NOT NULL, 
	inserted_rows INTEGER NOT NULL, 
	updated_rows INTEGER NOT NULL, 
	skipped_rows INTEGER NOT NULL, 
	summary JSONB NOT NULL, 
	error_message TEXT, 
	uploaded_by_user_id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	validated_at TIMESTAMP WITH TIME ZONE, 
	committed_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT pk_import_batches PRIMARY KEY (id), 
	CONSTRAINT fk_import_batches_uploaded_by_user_id_app_users FOREIGN KEY(uploaded_by_user_id) REFERENCES app_users (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_import_batches_status_created ON import_batches (status, created_at);

CREATE INDEX IF NOT EXISTS ix_import_batches_user ON import_batches (uploaded_by_user_id);


CREATE TABLE IF NOT EXISTS import_mappings (
	id UUID NOT NULL, 
	name VARCHAR(120) NOT NULL, 
	entity_type import_entity_type NOT NULL, 
	mapping JSONB NOT NULL, 
	is_default BOOLEAN NOT NULL, 
	created_by_user_id UUID, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_import_mappings PRIMARY KEY (id), 
	CONSTRAINT uq_import_mappings_entity_name UNIQUE (entity_type, name), 
	CONSTRAINT fk_import_mappings_created_by_user_id_app_users FOREIGN KEY(created_by_user_id) REFERENCES app_users (id) ON DELETE SET NULL
);


CREATE TABLE IF NOT EXISTS notification_setting_categories (
	setting_id SMALLINT NOT NULL, 
	category alert_category NOT NULL, 
	CONSTRAINT pk_notification_setting_categories PRIMARY KEY (setting_id, category), 
	CONSTRAINT fk_notification_setting_categories_setting_id_notificat_533a FOREIGN KEY(setting_id) REFERENCES notification_settings (id) ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS report_definition_formats (
	report_id VARCHAR(80) NOT NULL, 
	format report_format NOT NULL, 
	CONSTRAINT pk_report_definition_formats PRIMARY KEY (report_id, format), 
	CONSTRAINT fk_report_definition_formats_report_id_report_definitions FOREIGN KEY(report_id) REFERENCES report_definitions (id) ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS report_runs (
	id UUID NOT NULL, 
	report_id VARCHAR(80) NOT NULL, 
	requested_by_user_id UUID, 
	format report_format NOT NULL, 
	filters JSONB NOT NULL, 
	row_count INTEGER NOT NULL, 
	file_name VARCHAR(200), 
	storage_key TEXT, 
	status report_run_status NOT NULL, 
	error_message TEXT, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	completed_at TIMESTAMP WITH TIME ZONE, 
	expires_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT pk_report_runs PRIMARY KEY (id), 
	CONSTRAINT fk_report_runs_report_id_report_definitions FOREIGN KEY(report_id) REFERENCES report_definitions (id) ON DELETE RESTRICT, 
	CONSTRAINT fk_report_runs_requested_by_user_id_app_users FOREIGN KEY(requested_by_user_id) REFERENCES app_users (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS ix_report_runs_report_created ON report_runs (report_id, created_at);

CREATE INDEX IF NOT EXISTS ix_report_runs_user ON report_runs (requested_by_user_id);


CREATE TABLE IF NOT EXISTS roles (
	key VARCHAR(64) NOT NULL, 
	name VARCHAR(80) NOT NULL, 
	description TEXT, 
	is_system BOOLEAN NOT NULL, 
	is_active BOOLEAN NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	created_by_user_id UUID, 
	CONSTRAINT pk_roles PRIMARY KEY (key), 
	CONSTRAINT uq_roles_name UNIQUE (name), 
	CONSTRAINT fk_roles_created_by_user_id_app_users FOREIGN KEY(created_by_user_id) REFERENCES app_users (id) ON DELETE SET NULL
);


CREATE TABLE IF NOT EXISTS user_permission_overrides (
	user_id UUID NOT NULL, 
	permission_key VARCHAR(80) NOT NULL, 
	effect permission_effect NOT NULL, 
	granted_by_user_id UUID, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_user_permission_overrides PRIMARY KEY (user_id, permission_key), 
	CONSTRAINT fk_user_permission_overrides_user_id_app_users FOREIGN KEY(user_id) REFERENCES app_users (id) ON DELETE CASCADE, 
	CONSTRAINT fk_user_permission_overrides_permission_key_permissions FOREIGN KEY(permission_key) REFERENCES permissions (key) ON DELETE CASCADE, 
	CONSTRAINT fk_user_permission_overrides_granted_by_user_id_app_users FOREIGN KEY(granted_by_user_id) REFERENCES app_users (id) ON DELETE SET NULL
);


CREATE TABLE IF NOT EXISTS user_preferences (
	user_id UUID NOT NULL, 
	theme theme_choice NOT NULL, 
	accent_hex VARCHAR(7), 
	fernly_workspace_name VARCHAR(120), 
	fernly_user_name VARCHAR(120), 
	fernly_theme theme_choice, 
	dashboard_filters JSONB, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_user_preferences PRIMARY KEY (user_id), 
	CONSTRAINT uq_user_preferences_user_id UNIQUE (user_id), 
	CONSTRAINT fk_user_preferences_user_id_app_users FOREIGN KEY(user_id) REFERENCES app_users (id) ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS user_sessions (
	id UUID NOT NULL, 
	user_id UUID NOT NULL, 
	refresh_token_hash TEXT NOT NULL, 
	expires_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	revoked_at TIMESTAMP WITH TIME ZONE, 
	ip_address INET, 
	user_agent TEXT, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_user_sessions PRIMARY KEY (id), 
	CONSTRAINT fk_user_sessions_user_id_app_users FOREIGN KEY(user_id) REFERENCES app_users (id) ON DELETE CASCADE, 
	CONSTRAINT uq_user_sessions_refresh_token_hash UNIQUE (refresh_token_hash)
);


CREATE TABLE IF NOT EXISTS employee_skills (
	employee_id UUID NOT NULL, 
	skill_id INTEGER NOT NULL, 
	proficiency SMALLINT CONSTRAINT ck_employee_skills_ck_employee_skills_proficiency CHECK (proficiency BETWEEN 1 AND 5), 
	CONSTRAINT pk_employee_skills PRIMARY KEY (employee_id, skill_id), 
	CONSTRAINT fk_employee_skills_employee_id_employees FOREIGN KEY(employee_id) REFERENCES employees (id) ON DELETE CASCADE, 
	CONSTRAINT fk_employee_skills_skill_id_skills FOREIGN KEY(skill_id) REFERENCES skills (id) ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS import_rows (
	id BIGSERIAL NOT NULL, 
	batch_id UUID NOT NULL, 
	row_number INTEGER NOT NULL, 
	raw_data JSONB NOT NULL, 
	normalized_data JSONB, 
	status import_row_status NOT NULL, 
	duplicate_entity_id TEXT, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_import_rows PRIMARY KEY (id), 
	CONSTRAINT uq_import_rows_batch_row UNIQUE (batch_id, row_number), 
	CONSTRAINT fk_import_rows_batch_id_import_batches FOREIGN KEY(batch_id) REFERENCES import_batches (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS ix_import_rows_batch_status ON import_rows (batch_id, status);


CREATE TABLE IF NOT EXISTS projects (
	id UUID NOT NULL, 
	legacy_id VARCHAR(40) NOT NULL, 
	project_code VARCHAR(24) NOT NULL, 
	name VARCHAR(160) NOT NULL, 
	client_id SMALLINT, 
	business_unit_id SMALLINT, 
	work_type work_type, 
	priority priority NOT NULL, 
	lifecycle_status project_lifecycle NOT NULL, 
	manager_employee_id UUID, 
	assistant_manager_employee_id UUID, 
	operations_manager_employee_id UUID, 
	senior_manager_employee_id UUID, 
	start_date DATE, 
	end_date DATE, 
	eta_date DATE, 
	project_aht_seconds NUMERIC(8, 2), 
	actual_aht_seconds NUMERIC(8, 2), 
	planned_production_units BIGINT, 
	actual_production_units BIGINT, 
	last_updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	tint_hex VARCHAR(7), 
	notes TEXT, 
	deleted_at TIMESTAMP WITH TIME ZONE, 
	created_by_user_id UUID, 
	updated_by_user_id UUID, 
	source_workbook VARCHAR(255), 
	source_worksheet VARCHAR(120), 
	source_row_number INTEGER, 
	raw_source JSONB, 
	client_name_raw VARCHAR(255), 
	entity_raw VARCHAR(255), 
	project_type_raw TEXT, 
	project_sub_type_raw TEXT, 
	asset_type_raw TEXT, 
	language_count_raw VARCHAR(80), 
	inhouse_vendor_raw TEXT, 
	client_lead_raw TEXT, 
	hd_manager_raw TEXT, 
	project_current_stage_raw TEXT, 
	project_status_raw TEXT, 
	rag_raw VARCHAR(60), 
	work_type_raw TEXT, 
	sla_raw VARCHAR(120), 
	rfi_date_raw VARCHAR(120), 
	rfi_date DATE, 
	rfi_closure_date_raw VARCHAR(120), 
	rfi_closure_date DATE, 
	pilot_start_date_raw VARCHAR(120), 
	pilot_start_date DATE, 
	pilot_eta_date_raw VARCHAR(120), 
	pilot_eta_date DATE, 
	pilot_actual_closure_date_raw VARCHAR(120), 
	pilot_actual_closure_date DATE, 
	production_start_date_raw VARCHAR(120), 
	production_start_date DATE, 
	production_eta_date_raw VARCHAR(120), 
	production_eta_date DATE, 
	project_actual_closure_date_raw VARCHAR(120), 
	project_actual_closure_date DATE, 
	current_headcount_reported_raw VARCHAR(80), 
	current_headcount_reported INTEGER, 
	total_project_volume_raw VARCHAR(80), 
	closed_volume_raw VARCHAR(80), 
	client_backlog_raw VARCHAR(80), 
	planned_volume_raw VARCHAR(80), 
	ingested_volume_raw VARCHAR(80), 
	planned_volume_minutes_raw VARCHAR(80), 
	ingested_volume_minutes_raw VARCHAR(80), 
	headcount_required_raw VARCHAR(80), 
	headcount_allocated_raw VARCHAR(80), 
	average_aht_minutes_raw VARCHAR(80), 
	rate_per_task_raw VARCHAR(80), 
	billing_raw VARCHAR(120), 
	pilot_duration_days_raw VARCHAR(80), 
	project_duration_days_raw VARCHAR(80), 
	project_comments_raw TEXT, 
	hd_poc_email_raw TEXT, 
	vendor_poc_email_raw TEXT, 
	client_poc_email_raw TEXT, 
	is_draft_pipeline BOOLEAN NOT NULL, 
	lifecycle_classification_raw TEXT, 
	lifecycle_classification VARCHAR(40), 
	needs_review BOOLEAN NOT NULL, 
	review_reason TEXT, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_projects PRIMARY KEY (id), 
	CONSTRAINT ck_projects_ck_projects_dates CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date), 
	CONSTRAINT ck_projects_ck_projects_project_aht CHECK (project_aht_seconds IS NULL OR project_aht_seconds > 0), 
	CONSTRAINT ck_projects_ck_projects_actual_aht CHECK (actual_aht_seconds IS NULL OR actual_aht_seconds >= 0), 
	CONSTRAINT ck_projects_ck_projects_planned_units CHECK (planned_production_units IS NULL OR planned_production_units >= 0), 
	CONSTRAINT ck_projects_ck_projects_actual_units CHECK (actual_production_units IS NULL OR actual_production_units >= 0), 
	CONSTRAINT uq_projects_legacy_id UNIQUE (legacy_id), 
	CONSTRAINT uq_projects_project_code UNIQUE (project_code), 
	CONSTRAINT fk_projects_client_id_clients FOREIGN KEY(client_id) REFERENCES clients (id) ON DELETE RESTRICT, 
	CONSTRAINT fk_projects_business_unit_id_business_units FOREIGN KEY(business_unit_id) REFERENCES business_units (id) ON DELETE RESTRICT, 
	CONSTRAINT fk_projects_manager_employee_id_employees FOREIGN KEY(manager_employee_id) REFERENCES employees (id) ON DELETE RESTRICT, 
	CONSTRAINT fk_projects_assistant_manager_employee_id_employees FOREIGN KEY(assistant_manager_employee_id) REFERENCES employees (id) ON DELETE RESTRICT, 
	CONSTRAINT fk_projects_operations_manager_employee_id_employees FOREIGN KEY(operations_manager_employee_id) REFERENCES employees (id) ON DELETE RESTRICT, 
	CONSTRAINT fk_projects_senior_manager_employee_id_employees FOREIGN KEY(senior_manager_employee_id) REFERENCES employees (id) ON DELETE RESTRICT, 
	CONSTRAINT fk_projects_created_by_user_id_app_users FOREIGN KEY(created_by_user_id) REFERENCES app_users (id) ON DELETE SET NULL, 
	CONSTRAINT fk_projects_updated_by_user_id_app_users FOREIGN KEY(updated_by_user_id) REFERENCES app_users (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS ix_projects_deleted_at ON projects (deleted_at);

CREATE INDEX IF NOT EXISTS ix_projects_priority ON projects (priority);

CREATE INDEX IF NOT EXISTS ix_projects_lifecycle_status ON projects (lifecycle_status);

CREATE INDEX IF NOT EXISTS ix_projects_business_unit_id ON projects (business_unit_id);

CREATE INDEX IF NOT EXISTS ix_projects_eta_date ON projects (eta_date);

CREATE INDEX IF NOT EXISTS ix_projects_manager_employee_id ON projects (manager_employee_id);

CREATE INDEX IF NOT EXISTS ix_projects_client_id ON projects (client_id);


CREATE TABLE IF NOT EXISTS role_permissions (
	role VARCHAR(64) NOT NULL, 
	permission_key VARCHAR(80) NOT NULL, 
	CONSTRAINT pk_role_permissions PRIMARY KEY (role, permission_key), 
	CONSTRAINT fk_role_permissions_role_roles FOREIGN KEY(role) REFERENCES roles (key) ON DELETE CASCADE, 
	CONSTRAINT fk_role_permissions_permission_key_permissions FOREIGN KEY(permission_key) REFERENCES permissions (key) ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS alerts (
	id UUID NOT NULL, 
	legacy_id VARCHAR(80), 
	alert_code VARCHAR(160) NOT NULL, 
	project_id UUID NOT NULL, 
	severity alert_severity NOT NULL, 
	category alert_category NOT NULL, 
	title VARCHAR(240) NOT NULL, 
	description TEXT NOT NULL, 
	detected_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	owner_employee_id UUID, 
	metric_text VARCHAR(160) NOT NULL, 
	threshold_text VARCHAR(160) NOT NULL, 
	recommended_action TEXT NOT NULL, 
	status alert_status NOT NULL, 
	source VARCHAR(40) NOT NULL, 
	first_seen_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	last_seen_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	resolved_at TIMESTAMP WITH TIME ZONE, 
	resolved_by_user_id UUID, 
	deleted_at TIMESTAMP WITH TIME ZONE, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_alerts PRIMARY KEY (id), 
	CONSTRAINT uq_alerts_legacy_id UNIQUE (legacy_id), 
	CONSTRAINT uq_alerts_alert_code UNIQUE (alert_code), 
	CONSTRAINT fk_alerts_project_id_projects FOREIGN KEY(project_id) REFERENCES projects (id) ON DELETE RESTRICT, 
	CONSTRAINT fk_alerts_owner_employee_id_employees FOREIGN KEY(owner_employee_id) REFERENCES employees (id) ON DELETE SET NULL, 
	CONSTRAINT fk_alerts_resolved_by_user_id_app_users FOREIGN KEY(resolved_by_user_id) REFERENCES app_users (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS ix_alerts_status_severity_detected ON alerts (status, severity, detected_at);

CREATE INDEX IF NOT EXISTS ix_alerts_category ON alerts (category);

CREATE INDEX IF NOT EXISTS ix_alerts_project_status ON alerts (project_id, status);

CREATE INDEX IF NOT EXISTS ix_alerts_deleted_at ON alerts (deleted_at);

CREATE INDEX IF NOT EXISTS ix_alerts_owner ON alerts (owner_employee_id);


CREATE TABLE IF NOT EXISTS employee_movements (
	id UUID NOT NULL, 
	legacy_id VARCHAR(40), 
	employee_id UUID NOT NULL, 
	movement_type movement_type NOT NULL, 
	previous_project_id UUID, 
	new_project_id UUID, 
	previous_designation_id SMALLINT NOT NULL, 
	new_designation_id SMALLINT NOT NULL, 
	effective_date DATE NOT NULL, 
	allocation_before NUMERIC(5, 2) NOT NULL, 
	allocation_after NUMERIC(5, 2) NOT NULL, 
	reason TEXT NOT NULL, 
	approved_by_employee_id UUID, 
	approved_by_user_id UUID, 
	created_by_user_id UUID, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_employee_movements PRIMARY KEY (id), 
	CONSTRAINT ck_employee_movements_ck_movements_alloc_before CHECK (allocation_before >= 0 AND allocation_before <= 100), 
	CONSTRAINT ck_employee_movements_ck_movements_alloc_after CHECK (allocation_after >= 0 AND allocation_after <= 100), 
	CONSTRAINT uq_employee_movements_legacy_id UNIQUE (legacy_id), 
	CONSTRAINT fk_employee_movements_employee_id_employees FOREIGN KEY(employee_id) REFERENCES employees (id) ON DELETE RESTRICT, 
	CONSTRAINT fk_employee_movements_previous_project_id_projects FOREIGN KEY(previous_project_id) REFERENCES projects (id) ON DELETE RESTRICT, 
	CONSTRAINT fk_employee_movements_new_project_id_projects FOREIGN KEY(new_project_id) REFERENCES projects (id) ON DELETE RESTRICT, 
	CONSTRAINT fk_employee_movements_previous_designation_id_designations FOREIGN KEY(previous_designation_id) REFERENCES designations (id) ON DELETE RESTRICT, 
	CONSTRAINT fk_employee_movements_new_designation_id_designations FOREIGN KEY(new_designation_id) REFERENCES designations (id) ON DELETE RESTRICT, 
	CONSTRAINT fk_employee_movements_approved_by_employee_id_employees FOREIGN KEY(approved_by_employee_id) REFERENCES employees (id) ON DELETE SET NULL, 
	CONSTRAINT fk_employee_movements_approved_by_user_id_app_users FOREIGN KEY(approved_by_user_id) REFERENCES app_users (id) ON DELETE SET NULL, 
	CONSTRAINT fk_employee_movements_created_by_user_id_app_users FOREIGN KEY(created_by_user_id) REFERENCES app_users (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS ix_movements_employee_effective ON employee_movements (employee_id, effective_date);

CREATE INDEX IF NOT EXISTS ix_movements_new_project_effective ON employee_movements (new_project_id, effective_date);

CREATE INDEX IF NOT EXISTS ix_movements_previous_project_effective ON employee_movements (previous_project_id, effective_date);


CREATE TABLE IF NOT EXISTS employee_productivity_snapshots (
	id UUID NOT NULL, 
	employee_id UUID NOT NULL, 
	project_id UUID, 
	week_start_date DATE NOT NULL, 
	week_end_date DATE NOT NULL, 
	expected_aht_seconds NUMERIC(8, 2) NOT NULL, 
	actual_aht_seconds NUMERIC(8, 2) NOT NULL, 
	units_processed BIGINT NOT NULL, 
	allocation_percent NUMERIC(5, 2) NOT NULL, 
	source VARCHAR(24) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_employee_productivity_snapshots PRIMARY KEY (id), 
	CONSTRAINT ck_employee_productivity_snapshots_ck_snapshots_week_dates CHECK (week_end_date >= week_start_date), 
	CONSTRAINT ck_employee_productivity_snapshots_ck_snapshots_expected_aht CHECK (expected_aht_seconds >= 0), 
	CONSTRAINT ck_employee_productivity_snapshots_ck_snapshots_actual_aht CHECK (actual_aht_seconds >= 0), 
	CONSTRAINT ck_employee_productivity_snapshots_ck_snapshots_units CHECK (units_processed >= 0), 
	CONSTRAINT ck_employee_productivity_snapshots_ck_snapshots_allocation CHECK (allocation_percent >= 0 AND allocation_percent <= 100), 
	CONSTRAINT fk_employee_productivity_snapshots_employee_id_employees FOREIGN KEY(employee_id) REFERENCES employees (id) ON DELETE RESTRICT, 
	CONSTRAINT fk_employee_productivity_snapshots_project_id_projects FOREIGN KEY(project_id) REFERENCES projects (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_snapshots_employee_week ON employee_productivity_snapshots (employee_id, week_start_date);

CREATE INDEX IF NOT EXISTS ix_snapshots_project_week ON employee_productivity_snapshots (project_id, week_start_date);


CREATE TABLE IF NOT EXISTS import_row_errors (
	id BIGSERIAL NOT NULL, 
	batch_id UUID NOT NULL, 
	import_row_id BIGINT, 
	column_name VARCHAR(80), 
	error_code VARCHAR(60) NOT NULL, 
	message TEXT NOT NULL, 
	severity VARCHAR(10) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_import_row_errors PRIMARY KEY (id), 
	CONSTRAINT fk_import_row_errors_batch_id_import_batches FOREIGN KEY(batch_id) REFERENCES import_batches (id) ON DELETE CASCADE, 
	CONSTRAINT fk_import_row_errors_import_row_id_import_rows FOREIGN KEY(import_row_id) REFERENCES import_rows (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS ix_import_row_errors_row ON import_row_errors (import_row_id);

CREATE INDEX IF NOT EXISTS ix_import_row_errors_batch ON import_row_errors (batch_id);


CREATE TABLE IF NOT EXISTS project_assignments (
	id UUID NOT NULL, 
	legacy_id VARCHAR(40), 
	project_id UUID NOT NULL, 
	employee_id UUID NOT NULL, 
	role_designation_id SMALLINT NOT NULL, 
	allocation_percent NUMERIC(5, 2) NOT NULL, 
	start_date DATE NOT NULL, 
	end_date DATE, 
	employment_type employment_type NOT NULL, 
	allocation_status VARCHAR(30) NOT NULL, 
	source VARCHAR(30) NOT NULL, 
	manager_name_raw VARCHAR(255), 
	designation_raw VARCHAR(120), 
	is_primary BOOLEAN NOT NULL, 
	notes TEXT, 
	deleted_at TIMESTAMP WITH TIME ZONE, 
	created_by_user_id UUID, 
	updated_by_user_id UUID, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_project_assignments PRIMARY KEY (id), 
	CONSTRAINT ck_project_assignments_ck_assignments_allocation CHECK (allocation_percent >= 0 AND allocation_percent <= 100), 
	CONSTRAINT ck_project_assignments_ck_assignments_dates CHECK (end_date IS NULL OR end_date >= start_date), 
	CONSTRAINT uq_project_assignments_legacy_id UNIQUE (legacy_id), 
	CONSTRAINT fk_project_assignments_project_id_projects FOREIGN KEY(project_id) REFERENCES projects (id) ON DELETE RESTRICT, 
	CONSTRAINT fk_project_assignments_employee_id_employees FOREIGN KEY(employee_id) REFERENCES employees (id) ON DELETE RESTRICT, 
	CONSTRAINT fk_project_assignments_role_designation_id_designations FOREIGN KEY(role_designation_id) REFERENCES designations (id) ON DELETE RESTRICT, 
	CONSTRAINT fk_project_assignments_created_by_user_id_app_users FOREIGN KEY(created_by_user_id) REFERENCES app_users (id) ON DELETE SET NULL, 
	CONSTRAINT fk_project_assignments_updated_by_user_id_app_users FOREIGN KEY(updated_by_user_id) REFERENCES app_users (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS ix_assignments_project_end ON project_assignments (project_id, end_date);

CREATE INDEX IF NOT EXISTS ix_assignments_deleted_at ON project_assignments (deleted_at);

CREATE INDEX IF NOT EXISTS ix_assignments_employee_start ON project_assignments (employee_id, start_date);

CREATE UNIQUE INDEX IF NOT EXISTS uq_employee_active_primary_assignment ON project_assignments (employee_id) WHERE is_primary AND end_date IS NULL AND deleted_at IS NULL;


CREATE TABLE IF NOT EXISTS project_daily_metrics (
	id BIGSERIAL NOT NULL, 
	project_id UUID NOT NULL, 
	metric_date DATE NOT NULL, 
	cumulative_production_units BIGINT NOT NULL, 
	actual_aht_seconds NUMERIC(8, 2) NOT NULL, 
	source VARCHAR(24) NOT NULL, 
	reported_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	notes TEXT, 
	created_by_user_id UUID, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_project_daily_metrics PRIMARY KEY (id), 
	CONSTRAINT uq_project_daily_metrics_project_date UNIQUE (project_id, metric_date), 
	CONSTRAINT ck_project_daily_metrics_ck_project_daily_metrics_units CHECK (cumulative_production_units >= 0), 
	CONSTRAINT ck_project_daily_metrics_ck_project_daily_metrics_aht CHECK (actual_aht_seconds >= 0), 
	CONSTRAINT fk_project_daily_metrics_project_id_projects FOREIGN KEY(project_id) REFERENCES projects (id) ON DELETE CASCADE, 
	CONSTRAINT fk_project_daily_metrics_created_by_user_id_app_users FOREIGN KEY(created_by_user_id) REFERENCES app_users (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS ix_project_daily_metrics_project_date ON project_daily_metrics (project_id, metric_date);


CREATE TABLE IF NOT EXISTS project_milestones (
	id UUID NOT NULL, 
	legacy_id VARCHAR(40), 
	project_id UUID NOT NULL, 
	name VARCHAR(160) NOT NULL, 
	due_date DATE NOT NULL, 
	status milestone_status NOT NULL, 
	progress NUMERIC(5, 4) NOT NULL, 
	sequence SMALLINT NOT NULL, 
	completed_at TIMESTAMP WITH TIME ZONE, 
	deleted_at TIMESTAMP WITH TIME ZONE, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_project_milestones PRIMARY KEY (id), 
	CONSTRAINT ck_project_milestones_ck_project_milestones_progress CHECK (progress >= 0 AND progress <= 1), 
	CONSTRAINT uq_project_milestones_legacy_id UNIQUE (legacy_id), 
	CONSTRAINT fk_project_milestones_project_id_projects FOREIGN KEY(project_id) REFERENCES projects (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS ix_project_milestones_status ON project_milestones (status);

CREATE INDEX IF NOT EXISTS ix_project_milestones_project_sequence ON project_milestones (project_id, sequence);


CREATE TABLE IF NOT EXISTS project_phases (
	id UUID NOT NULL, 
	legacy_id VARCHAR(40), 
	project_id UUID NOT NULL, 
	phase_name phase_name NOT NULL, 
	start_date DATE NOT NULL, 
	end_date DATE NOT NULL, 
	status milestone_status NOT NULL, 
	sequence SMALLINT NOT NULL, 
	deleted_at TIMESTAMP WITH TIME ZONE, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_project_phases PRIMARY KEY (id), 
	CONSTRAINT uq_project_phases_project_phase UNIQUE (project_id, phase_name), 
	CONSTRAINT ck_project_phases_ck_project_phases_dates CHECK (end_date >= start_date), 
	CONSTRAINT uq_project_phases_legacy_id UNIQUE (legacy_id), 
	CONSTRAINT fk_project_phases_project_id_projects FOREIGN KEY(project_id) REFERENCES projects (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS ix_project_phases_project_sequence ON project_phases (project_id, sequence);


CREATE TABLE IF NOT EXISTS alert_events (
	id UUID NOT NULL, 
	legacy_id VARCHAR(80), 
	alert_id UUID NOT NULL, 
	occurred_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	actor_user_id UUID, 
	actor_label VARCHAR(120) NOT NULL, 
	action VARCHAR(80) NOT NULL, 
	note TEXT, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT pk_alert_events PRIMARY KEY (id), 
	CONSTRAINT fk_alert_events_alert_id_alerts FOREIGN KEY(alert_id) REFERENCES alerts (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS ix_alert_events_alert_occurred ON alert_events (alert_id, occurred_at);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_app_users_employee_id') THEN
    ALTER TABLE app_users
      ADD CONSTRAINT fk_app_users_employee_id
      FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE SET NULL;
  END IF;
END $$;

"""


def upgrade() -> None:
    # Ensure alembic_version can store long revision IDs (default VARCHAR(32) is too small).
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_name = 'alembic_version'
                  AND column_name = 'version_num'
                  AND character_maximum_length IS NOT NULL
                  AND character_maximum_length < 64
            ) THEN
                ALTER TABLE alembic_version ALTER COLUMN version_num TYPE VARCHAR(64);
            END IF;
        END $$;
    """)
    # Execute statement-by-statement; DO $$ blocks contain semicolons internally,
    # so we split on semicolons only when not inside a dollar-quoted block.
    stmts: list[str] = []
    buf: list[str] = []
    in_dollar = False
    i = 0
    s = _BASELINE_SQL
    while i < len(s):
        if s.startswith('$$', i):
            in_dollar = not in_dollar
            buf.append('$$')
            i += 2
            continue
        ch = s[i]
        if ch == ';' and not in_dollar:
            stmt = ''.join(buf).strip()
            if stmt:
                stmts.append(stmt)
            buf = []
            i += 1
            continue
        buf.append(ch)
        i += 1
    tail = ''.join(buf).strip()
    if tail:
        stmts.append(tail)

    for stmt in stmts:
        op.execute(stmt)


def downgrade() -> None:
    # Baseline downgrade is intentionally non-destructive/no-op.
    pass
