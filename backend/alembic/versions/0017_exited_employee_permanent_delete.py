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
        with bind.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
            conn.execute(text("ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'PERMANENT_DELETE'"))

    # Add a dedicated permission key. We keep existing keys intact and only
    # grant this destructive permission to SUPERUSER by default.
    op.execute(
        """
        INSERT INTO permissions (id, key, label, module, is_system, created_at)
        VALUES (gen_random_uuid(), 'exited_employees.delete', 'Permanently delete exited employees', 'exited_employees', TRUE, now())
        ON CONFLICT (key) DO NOTHING;
        """
    )
    op.execute(
        """
        INSERT INTO role_permissions (id, role_key, permission_id, effect, created_at)
        SELECT gen_random_uuid(), 'SUPERUSER', p.id, 'GRANT', now()
        FROM permissions p
        WHERE p.key = 'exited_employees.delete'
          AND NOT EXISTS (
              SELECT 1 FROM role_permissions rp
              WHERE rp.role_key = 'SUPERUSER' AND rp.permission_id = p.id
          );
        """
    )


def downgrade() -> None:
    # PostgreSQL enum values cannot be removed safely; keep PERMANENT_DELETE.
    op.execute(
        """
        DELETE FROM role_permissions rp
        USING permissions p
        WHERE rp.permission_id = p.id AND p.key = 'exited_employees.delete';
        """
    )
    op.execute("DELETE FROM permissions WHERE key = 'exited_employees.delete';")
