"""employment lifecycle performance evaluations

Revision ID: 0012_employment_lifecycle_evaluations
Revises: 0011_exited_employees
Create Date: 2026-12-16 00:00:00

Additive only: creates evaluation and audit tables. No existing data is modified.
"""
from alembic import op

revision = "0012_employment_lifecycle_evaluations"
down_revision = "0011_exited_employees"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS performance_evaluations (
            id UUID PRIMARY KEY,
            employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
            project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
            manager_id UUID NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
            technical_skills INTEGER NOT NULL,
            productivity INTEGER NOT NULL,
            quality_of_work INTEGER NOT NULL,
            communication INTEGER NOT NULL,
            teamwork INTEGER NOT NULL,
            ownership INTEGER NOT NULL,
            problem_solving INTEGER NOT NULL,
            overall_grade NUMERIC(4,2) NOT NULL,
            overall_feedback TEXT NULL,
            strengths TEXT NULL,
            improvement_areas TEXT NULL,
            recommendations TEXT NULL,
            category_comments JSONB NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'SUBMITTED',
            submitted_at TIMESTAMPTZ NOT NULL,
            submitted_by_user_id UUID NULL REFERENCES app_users(id) ON DELETE SET NULL,
            last_edited_at TIMESTAMPTZ NULL,
            last_edited_by_user_id UUID NULL REFERENCES app_users(id) ON DELETE SET NULL,
            last_edit_reason TEXT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT uq_perf_eval_employee_project_manager UNIQUE (employee_id, project_id, manager_id),
            CONSTRAINT ck_perf_eval_technical CHECK (technical_skills BETWEEN 1 AND 5),
            CONSTRAINT ck_perf_eval_productivity CHECK (productivity BETWEEN 1 AND 5),
            CONSTRAINT ck_perf_eval_quality CHECK (quality_of_work BETWEEN 1 AND 5),
            CONSTRAINT ck_perf_eval_communication CHECK (communication BETWEEN 1 AND 5),
            CONSTRAINT ck_perf_eval_teamwork CHECK (teamwork BETWEEN 1 AND 5),
            CONSTRAINT ck_perf_eval_ownership CHECK (ownership BETWEEN 1 AND 5),
            CONSTRAINT ck_perf_eval_problem_solving CHECK (problem_solving BETWEEN 1 AND 5),
            CONSTRAINT ck_perf_eval_overall CHECK (overall_grade >= 0 AND overall_grade <= 5)
        )
        """
    )
    op.execute("CREATE INDEX IF NOT EXISTS ix_perf_eval_employee_id ON performance_evaluations (employee_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_perf_eval_project_id ON performance_evaluations (project_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_perf_eval_manager_id ON performance_evaluations (manager_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_perf_eval_status ON performance_evaluations (status)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_perf_eval_submitted_at ON performance_evaluations (submitted_at)")

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS performance_evaluation_audits (
            id UUID PRIMARY KEY,
            evaluation_id UUID NOT NULL REFERENCES performance_evaluations(id) ON DELETE CASCADE,
            employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
            project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
            manager_id UUID NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
            action VARCHAR(32) NOT NULL,
            previous_values JSONB NULL,
            new_values JSONB NULL,
            reason TEXT NULL,
            edited_by_user_id UUID NULL REFERENCES app_users(id) ON DELETE SET NULL,
            edited_by_email VARCHAR(255) NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """
    )
    op.execute("CREATE INDEX IF NOT EXISTS ix_perf_eval_audits_eval_id ON performance_evaluation_audits (evaluation_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_perf_eval_audits_created_at ON performance_evaluation_audits (created_at)")

    # Permissions (idempotent)
    op.execute(
        """
        INSERT INTO permissions (key, description, category, is_sensitive)
        VALUES
            ('evaluations.read', 'Read employment lifecycle evaluations', 'evaluations', FALSE),
            ('evaluations.write', 'Submit employment lifecycle evaluations', 'evaluations', FALSE),
            ('evaluations.admin', 'Administer all employment lifecycle evaluations', 'evaluations', TRUE)
        ON CONFLICT (key) DO NOTHING
        """
    )
    op.execute("INSERT INTO role_permissions (role, permission_key) VALUES ('SUPERUSER','evaluations.read') ON CONFLICT DO NOTHING")
    op.execute("INSERT INTO role_permissions (role, permission_key) VALUES ('SUPERUSER','evaluations.write') ON CONFLICT DO NOTHING")
    op.execute("INSERT INTO role_permissions (role, permission_key) VALUES ('SUPERUSER','evaluations.admin') ON CONFLICT DO NOTHING")
    op.execute("INSERT INTO role_permissions (role, permission_key) VALUES ('ADMIN','evaluations.read') ON CONFLICT DO NOTHING")
    op.execute("INSERT INTO role_permissions (role, permission_key) VALUES ('ADMIN','evaluations.write') ON CONFLICT DO NOTHING")
    op.execute("INSERT INTO role_permissions (role, permission_key) VALUES ('VIEWER','evaluations.read') ON CONFLICT DO NOTHING")


def downgrade() -> None:
    # tooling only; do not run in production
    op.execute("DELETE FROM role_permissions WHERE permission_key IN ('evaluations.read','evaluations.write','evaluations.admin')")
    op.execute("DELETE FROM permissions WHERE key IN ('evaluations.read','evaluations.write','evaluations.admin')")
    op.execute("DROP TABLE IF EXISTS performance_evaluation_audits")
    op.execute("DROP TABLE IF EXISTS performance_evaluations")
