"""exited employees module

Revision ID: 0011_exited_employees
Revises: 0010_employee_tech_language
Create Date: 2026-12-15 00:00:00

Additive only: creates two dedicated tables. No existing table or row is touched.
"""
from alembic import op

revision = "0011_exited_employees"
down_revision = "0010_employee_tech_language"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS exited_employees (
            id UUID PRIMARY KEY,
            emp_id VARCHAR(64) NOT NULL UNIQUE,
            source_emp_id VARCHAR(64) NULL,
            source_sno VARCHAR(32) NULL,
            name VARCHAR(255) NULL,
            manager VARCHAR(255) NULL,
            current_project VARCHAR(255) NULL,
            role VARCHAR(120) NULL,
            official_email VARCHAR(255) NULL,
            designation VARCHAR(255) NULL,
            work_mode VARCHAR(120) NULL,
            work_location VARCHAR(255) NULL,
            start_date DATE NULL,
            end_date DATE NULL,
            notice_status VARCHAR(160) NULL,
            latest_lwd_1 DATE NULL,
            latest_lwd_2 DATE NULL,
            latest_lwd_3 DATE NULL,
            sap_status VARCHAR(80) NULL,
            project_1 VARCHAR(255) NULL,
            project_2 VARCHAR(255) NULL,
            project_3 VARCHAR(255) NULL,
            project_4 VARCHAR(255) NULL,
            project_5 VARCHAR(255) NULL,
            language VARCHAR(255) NULL,
            ops_sheet VARCHAR(120) NULL,
            comments TEXT NULL,
            ops_comments TEXT NULL,
            source_workbook VARCHAR(255) NULL,
            source_sheet VARCHAR(120) NULL,
            source_row_number INTEGER NULL,
            source_headers JSONB NULL,
            import_batch_id VARCHAR(64) NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """
    )
    for index, columns in [
        ("ix_exited_employees_manager", "manager"),
        ("ix_exited_employees_current_project", "current_project"),
        ("ix_exited_employees_role", "role"),
        ("ix_exited_employees_designation", "designation"),
        ("ix_exited_employees_work_location", "work_location"),
        ("ix_exited_employees_end_date", "end_date"),
        ("ix_exited_employees_sap_status", "sap_status"),
        ("ix_exited_employees_import_batch_id", "import_batch_id"),
    ]:
        op.execute(f"CREATE INDEX IF NOT EXISTS {index} ON exited_employees ({columns})")

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS exited_employee_import_batches (
            id UUID PRIMARY KEY,
            batch_key VARCHAR(64) NOT NULL UNIQUE,
            file_name VARCHAR(255) NULL,
            sheet_name VARCHAR(120) NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'committed',
            total_rows INTEGER NOT NULL DEFAULT 0,
            valid_rows INTEGER NOT NULL DEFAULT 0,
            invalid_rows INTEGER NOT NULL DEFAULT 0,
            new_employees INTEGER NOT NULL DEFAULT 0,
            updated_employees INTEGER NOT NULL DEFAULT 0,
            failed_rows INTEGER NOT NULL DEFAULT 0,
            imported_by VARCHAR(255) NULL,
            imported_by_id UUID NULL,
            details JSONB NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_exited_employee_import_batches_status "
        "ON exited_employee_import_batches (status)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_exited_employee_import_batches_created_at "
        "ON exited_employee_import_batches (created_at)"
    )


def downgrade() -> None:
    # Provided for tooling completeness only; never run in production.
    op.execute("DROP TABLE IF EXISTS exited_employee_import_batches")
    op.execute("DROP TABLE IF EXISTS exited_employees")
