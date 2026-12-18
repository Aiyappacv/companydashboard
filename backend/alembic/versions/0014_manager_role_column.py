"""add manager_role column to employees

Revision ID: 0014_manager_role_column
Revises: 0013_rbac_roles_and_custom_permissions
Create Date: 2026-12-18 00:00:00

Additive and idempotent: production may be missing this column when schema was
managed by Alembic (serverless skips create_all). Existing data is preserved.
"""
from alembic import op

revision = "0014_manager_role_column"
down_revision = "0013_rbac_roles_and_custom_permissions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Create enum type if missing (PostgreSQL).
    op.execute(
        """
        DO $$
        BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'manager_role') THEN
                CREATE TYPE manager_role AS ENUM ('PM', 'AM', 'OM', 'SM');
            END IF;
        END$$;
        """
    )
    op.execute("ALTER TABLE employees ADD COLUMN IF NOT EXISTS manager_role manager_role")
    op.execute("CREATE INDEX IF NOT EXISTS ix_employees_manager_role ON employees (manager_role)")


def downgrade() -> None:
    # Non-destructive downgrade: keep column/type to avoid data loss.
    pass
