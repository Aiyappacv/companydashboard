"""rbac roles and custom permissions

Revision ID: 0013_rbac_roles_custom_permissions
Revises: 0012_employment_lifecycle_evaluations
Create Date: 2026-12-16 00:00:00
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0013_rbac_roles_custom_permissions"
down_revision = "0012_employment_lifecycle_evaluations"
branch_labels = None
depends_on = None


def _has_table(inspector, name: str) -> bool:
    return name in inspector.get_table_names()


def _has_column(inspector, table: str, column: str) -> bool:
    if not _has_table(inspector, table):
        return False
    return any(c["name"] == column for c in inspector.get_columns(table))


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    # 1) roles table
    if not _has_table(inspector, "roles"):
        op.create_table(
            "roles",
            sa.Column("key", sa.String(length=64), primary_key=True, nullable=False),
            sa.Column("name", sa.String(length=80), nullable=False),
            sa.Column("description", sa.Text(), nullable=True),
            sa.Column("is_system", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
            sa.Column("created_by_user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("app_users.id", ondelete="SET NULL"), nullable=True),
            sa.UniqueConstraint("name", name="uq_roles_name"),
        )

    # 2) seed system roles (idempotent)
    op.execute(
        """
        INSERT INTO roles (key, name, description, is_system, is_active, created_at, updated_at)
        VALUES
          ('SUPERUSER','Superuser','Unrestricted system access', True, True, now(), now()),
          ('ADMIN','Admin','Configurable administrative access', True, True, now(), now()),
          ('MANAGER','Manager','Access to permitted modules and own team data', True, True, now(), now()),
          ('VIEWER','Viewer','Read-only access to explicitly permitted modules', True, True, now(), now())
        ON CONFLICT (key) DO NOTHING
        """
    )

    # 3) Convert role_permissions.role from enum to varchar and FK to roles.key
    if _has_table(inspector, "role_permissions"):
        # drop old PK if needed by recreating column type safely
        op.execute("ALTER TABLE role_permissions ALTER COLUMN role TYPE VARCHAR(64) USING role::text")
        # add FK if not exists
        op.execute(
            """
            DO $$
            BEGIN
              IF NOT EXISTS (
                SELECT 1 FROM pg_constraint WHERE conname = 'fk_role_permissions_role_roles'
              ) THEN
                ALTER TABLE role_permissions
                ADD CONSTRAINT fk_role_permissions_role_roles
                FOREIGN KEY (role) REFERENCES roles(key) ON DELETE CASCADE;
              END IF;
            END $$;
            """
        )

    # 4) Convert app_users.role from enum to varchar
    if _has_table(inspector, "app_users") and _has_column(inspector, "app_users", "role"):
        op.execute("ALTER TABLE app_users ALTER COLUMN role TYPE VARCHAR(64) USING role::text")
        op.execute("ALTER TABLE app_users ALTER COLUMN role SET DEFAULT 'VIEWER'")

    # 5) Ensure permissions catalog rows exist (idempotent)
    perms = [
        ('dashboard.read','View overview dashboard','overview',False),
        ('projects.read','Read projects','projects',False),
        ('projects.write','Create and edit projects','projects',False),
        ('projects.delete','Delete projects','projects',True),
        ('projects.export','Export projects','projects',False),
        ('projects.import','Import projects','projects',True),
        ('alerts.read','Read alerts','alerts',False),
        ('alerts.write','Acknowledge/assign/resolve alerts','alerts',False),
        ('employees.read','Read employees and workforce views','employees',False),
        ('employees.write','Create and edit employees','employees',False),
        ('employees.delete','Delete employees','employees',True),
        ('employees.import','Import employees','employees',True),
        ('employees.export','Export employees','employees',False),
        ('assignments.read','Read assignments','assignments',False),
        ('assignments.write','Create and edit assignments','assignments',False),
        ('assignments.delete','Delete assignments','assignments',True),
        ('movements.read','Read movements','movements',False),
        ('movements.write','Create and edit movements','movements',False),
        ('contractors.read','Read contractors','contractors',False),
        ('contractors.write','Create and edit contractors','contractors',False),
        ('contractors.delete','Delete contractors','contractors',True),
        ('contractors.export','Export contractors','contractors',False),
        ('exited_employees.read','Read exited employees','exited_employees',False),
        ('exited_employees.write','Create and edit exited employees','exited_employees',False),
        ('exited_employees.export','Export exited employees','exited_employees',False),
        ('evaluations.read','Read employment lifecycle evaluations','evaluations',False),
        ('evaluations.write','Submit employment lifecycle evaluations','evaluations',False),
        ('evaluations.admin','Administer all employment lifecycle evaluations','evaluations',True),
        ('settings.read','Read settings','settings',False),
        ('settings.write','Write settings','settings',False),
        ('users.read','Read users and roles','users',True),
        ('users.write','Create and edit users and role assignments','users',True),
        ('users.delete','Delete/deactivate users','users',True),
        ('audit.read','Read audit logs','audit',True),
        ('audit.export','Export audit logs','audit',True),
        ('imports.read','Read imports','imports',False),
        ('imports.write','Run imports','imports',False),
        ('exports.run','Run exports','exports',False),
        ('capacity.read','Read capacity','capacity',False),
        ('capacity.write','Write capacity','capacity',False),
        ('reports.read','Read reports','reports',False),
        ('reports.export','Export reports','reports',False),
        ('productivity.read','Read productivity','productivity',False),
        ('workforce.read','Read workforce','workforce',False)
    ]
    for key, desc, cat, sensitive in perms:
        op.execute(
            sa.text(
                """
                INSERT INTO permissions (key, description, category, is_sensitive)
                VALUES (:k, :d, :c, :s)
                ON CONFLICT (key) DO NOTHING
                """
            ).bindparams(k=key, d=desc, c=cat, s=sensitive)
        )

    # 6) Default role-permission grants (idempotent). SUPERUSER gets all.
    op.execute(
        """
        INSERT INTO role_permissions (role, permission_key)
        SELECT 'SUPERUSER', p.key FROM permissions p
        ON CONFLICT DO NOTHING
        """
    )
    # ADMIN defaults: everything except users.delete? keep users.write/read but not forced; include audit.read/users.read.
    op.execute(
        """
        INSERT INTO role_permissions (role, permission_key)
        SELECT 'ADMIN', p.key FROM permissions p
        WHERE p.key NOT IN ('users.delete')
        ON CONFLICT DO NOTHING
        """
    )
    # MANAGER defaults
    op.execute(
        """
        INSERT INTO role_permissions (role, permission_key)
        SELECT 'MANAGER', p.key FROM permissions p
        WHERE p.key IN (
            'dashboard.read','projects.read','alerts.read','employees.read','workforce.read',
            'evaluations.read','evaluations.write','reports.read','productivity.read','capacity.read',
            'assignments.read','movements.read','settings.read','contractors.read','exited_employees.read'
        )
        ON CONFLICT DO NOTHING
        """
    )
    # VIEWER defaults
    op.execute(
        """
        INSERT INTO role_permissions (role, permission_key)
        SELECT 'VIEWER', p.key FROM permissions p
        WHERE p.key LIKE '%.read' OR p.key IN ('reports.export','exports.run')
        ON CONFLICT DO NOTHING
        """
    )

    # 7) Normalize existing user role values
    op.execute("UPDATE app_users SET role = UPPER(TRIM(role)) WHERE role IS NOT NULL")
    op.execute("UPDATE app_users SET role = 'VIEWER' WHERE role IS NULL OR TRIM(role) = ''")
    # Any unknown role becomes VIEWER to avoid lockout from broken data (superusers preserved)
    op.execute("UPDATE app_users SET role = 'VIEWER' WHERE role NOT IN (SELECT key FROM roles) AND role <> 'SUPERUSER'")


def downgrade() -> None:
    # Non-destructive downgrade: keep data/table. Converting back to enum is unsafe.
    pass
