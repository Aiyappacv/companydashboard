"""Add permanent delete audit action and exited-employee delete permission.

Revision ID: 0017_exited_employee_permanent_delete
Revises: 0016_sync_state
Create Date: 2026-03-21
"""

from __future__ import annotations

from alembic import op
from sqlalchemy import text

revision = "0017_exited_employee_permanent_delete"
down_revision = "0016_sync_state"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Add the enum value used by permanent delete audit records.
    # PostgreSQL requires enum additions to run outside a transaction block.
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        with op.get_context().autocommit_block():
            op.execute(text("ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'PERMANENT_DELETE'"))

    # Add a dedicated permission key. Schema must match existing RBAC tables
    # (permissions.key is PK; role_permissions is composite role+permission_key).
    op.execute(
        """
        INSERT INTO permissions (key, description, category, is_sensitive)
        VALUES ('exited_employees.delete', 'Permanently delete exited employees', 'exited_employees', TRUE)
        ON CONFLICT (key) DO NOTHING;
        """
    )
    op.execute(
        """
        INSERT INTO role_permissions (role, permission_key)
        VALUES ('SUPERUSER', 'exited_employees.delete')
        ON CONFLICT DO NOTHING;
        """
    )


def downgrade() -> None:
    # PostgreSQL enum values cannot be removed safely; keep PERMANENT_DELETE.
    op.execute("DELETE FROM role_permissions WHERE permission_key = 'exited_employees.delete';")
    op.execute("DELETE FROM permissions WHERE key = 'exited_employees.delete';")
