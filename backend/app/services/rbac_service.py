from __future__ import annotations

import uuid
from dataclasses import dataclass

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.time import utcnow
from app.models import AppUser, Permission, Role, RolePermission, UserPermissionOverride
from app.models.enums import PermissionEffect

SYSTEM_ROLES = ["SUPERUSER", "ADMIN", "MANAGER", "VIEWER"]

# Module/action permission catalog. Keys must match what routes enforce.
PERMISSION_CATALOG: list[dict[str, object]] = [
    # overview/dashboard
    {"key": "dashboard.read", "description": "View overview dashboard", "category": "overview", "is_sensitive": False},
    # projects
    {"key": "projects.read", "description": "Read projects", "category": "projects", "is_sensitive": False},
    {"key": "projects.write", "description": "Create and edit projects", "category": "projects", "is_sensitive": False},
    {"key": "projects.delete", "description": "Delete projects", "category": "projects", "is_sensitive": True},
    {"key": "projects.export", "description": "Export projects", "category": "projects", "is_sensitive": False},
    {"key": "projects.import", "description": "Import projects", "category": "projects", "is_sensitive": True},
    # alerts
    {"key": "alerts.read", "description": "Read alerts", "category": "alerts", "is_sensitive": False},
    {"key": "alerts.write", "description": "Acknowledge/assign/resolve alerts", "category": "alerts", "is_sensitive": False},
    # workforce/employees
    {"key": "employees.read", "description": "Read employees and workforce views", "category": "employees", "is_sensitive": False},
    {"key": "employees.write", "description": "Create and edit employees", "category": "employees", "is_sensitive": False},
    {"key": "employees.delete", "description": "Delete employees", "category": "employees", "is_sensitive": True},
    {"key": "employees.import", "description": "Import employees", "category": "employees", "is_sensitive": True},
    {"key": "employees.export", "description": "Export employees", "category": "employees", "is_sensitive": False},
    # assignments/movements
    {"key": "assignments.read", "description": "Read assignments", "category": "assignments", "is_sensitive": False},
    {"key": "assignments.write", "description": "Create and edit assignments", "category": "assignments", "is_sensitive": False},
    {"key": "assignments.delete", "description": "Delete assignments", "category": "assignments", "is_sensitive": True},
    {"key": "movements.read", "description": "Read movements", "category": "movements", "is_sensitive": False},
    {"key": "movements.write", "description": "Create and edit movements", "category": "movements", "is_sensitive": False},
    # contractors
    {"key": "contractors.read", "description": "Read contractors", "category": "contractors", "is_sensitive": False},
    {"key": "contractors.write", "description": "Create and edit contractors", "category": "contractors", "is_sensitive": False},
    {"key": "contractors.delete", "description": "Delete contractors", "category": "contractors", "is_sensitive": True},
    {"key": "contractors.export", "description": "Export contractors", "category": "contractors", "is_sensitive": False},
    # exited employees
    {"key": "exited_employees.read", "description": "Read exited employees", "category": "exited_employees", "is_sensitive": False},
    {"key": "exited_employees.write", "description": "Create and edit exited employees", "category": "exited_employees", "is_sensitive": False},
    {"key": "exited_employees.delete", "description": "Permanently delete exited employees", "category": "exited_employees", "is_sensitive": True},
    {"key": "exited_employees.export", "description": "Export exited employees", "category": "exited_employees", "is_sensitive": False},
    # evaluations / employment lifecycle
    {"key": "evaluations.read", "description": "Read employment lifecycle evaluations", "category": "evaluations", "is_sensitive": False},
    {"key": "evaluations.write", "description": "Submit employment lifecycle evaluations", "category": "evaluations", "is_sensitive": False},
    {"key": "evaluations.admin", "description": "Administer all employment lifecycle evaluations", "category": "evaluations", "is_sensitive": True},
    # settings
    {"key": "settings.read", "description": "Read settings", "category": "settings", "is_sensitive": False},
    {"key": "settings.write", "description": "Write settings", "category": "settings", "is_sensitive": False},
    # users/rbac
    {"key": "users.read", "description": "Read users and roles", "category": "users", "is_sensitive": True},
    {"key": "users.write", "description": "Create and edit users and role assignments", "category": "users", "is_sensitive": True},
    {"key": "users.delete", "description": "Delete/deactivate users", "category": "users", "is_sensitive": True},
    # audit
    {"key": "audit.read", "description": "Read audit logs", "category": "audit", "is_sensitive": True},
    {"key": "audit.export", "description": "Export audit logs", "category": "audit", "is_sensitive": True},
    # imports/exports/capacity/reports (used by backend modules)
    {"key": "imports.read", "description": "Read imports", "category": "imports", "is_sensitive": False},
    {"key": "imports.write", "description": "Run imports", "category": "imports", "is_sensitive": False},
    {"key": "exports.run", "description": "Run exports", "category": "exports", "is_sensitive": False},
    {"key": "capacity.read", "description": "Read capacity", "category": "capacity", "is_sensitive": False},
    {"key": "capacity.write", "description": "Write capacity", "category": "capacity", "is_sensitive": False},
    {"key": "reports.read", "description": "Read reports", "category": "reports", "is_sensitive": False},
    {"key": "reports.export", "description": "Export reports", "category": "reports", "is_sensitive": False},
    {"key": "productivity.read", "description": "Read productivity", "category": "productivity", "is_sensitive": False},
    {"key": "workforce.read", "description": "Read workforce", "category": "workforce", "is_sensitive": False},
]


def _rbac_schema_needs_ddl(db: Session) -> bool:
    """Detect whether legacy enum->varchar RBAC normalization is needed."""
    bind = db.get_bind()
    if bind is None or bind.dialect.name != "postgresql":
        return False

    roles_exists = db.execute(
        text("SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='roles')")
    ).scalar()
    if not roles_exists:
        return True

    cols = db.execute(text("""
        SELECT table_name, column_name, data_type, udt_name
        FROM information_schema.columns
        WHERE table_schema='public'
          AND ((table_name='app_users' AND column_name='role')
            OR (table_name='role_permissions' AND column_name='role'))
    """)).mappings().all()
    by_key = {(r["table_name"], r["column_name"]): r for r in cols}
    for key in (("app_users", "role"), ("role_permissions", "role")):
        row = by_key.get(key)
        if not row:
            continue
        udt = str(row.get("udt_name") or "")
        dt = str(row.get("data_type") or "")
        # Legacy schema uses enum udt_name app_role; normalized schema uses varchar.
        if udt == "app_role" or dt == "USER-DEFINED":
            return True

    fk_exists = db.execute(text("""
        SELECT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'fk_role_permissions_role_roles'
        )
    """)).scalar()
    if not fk_exists:
        # Also ensure table exists before claiming FK needed.
        rp_exists = db.execute(
            text("SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='role_permissions')")
        ).scalar()
        if rp_exists:
            return True
    return False


def _normalize_rbac_ddl(db: Session) -> None:
    """Idempotent DDL normalization for existing DBs.

    Handles the case where role columns are still PostgreSQL enum type (app_role)
    from the pre-custom-role schema. Safe to run repeatedly.
    Uses advisory lock + needs-check to avoid deadlocks on concurrent startup/login.
    """
    bind = db.get_bind()
    if bind is None or bind.dialect.name != "postgresql":
        return
    if not _rbac_schema_needs_ddl(db):
        return

    # Serialize DDL across processes/requests.
    db.execute(text("SELECT pg_advisory_xact_lock(913001337)"))
    if not _rbac_schema_needs_ddl(db):
        return

    # Ensure roles table exists (older DBs may not have migration 0013 yet).
    db.execute(text("""
        CREATE TABLE IF NOT EXISTS roles (
            key VARCHAR(64) PRIMARY KEY,
            name VARCHAR(80) NOT NULL UNIQUE,
            description TEXT NULL,
            is_system BOOLEAN NOT NULL DEFAULT false,
            is_active BOOLEAN NOT NULL DEFAULT true,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            created_by_user_id UUID NULL REFERENCES app_users(id) ON DELETE SET NULL
        )
    """))
    db.execute(text("""
        INSERT INTO roles (key, name, description, is_system, is_active, created_at, updated_at)
        VALUES
          ('SUPERUSER','Superuser','Unrestricted system access', true, true, now(), now()),
          ('ADMIN','Admin','Configurable administrative access', true, true, now(), now()),
          ('MANAGER','Manager','Access to permitted modules and own team data', true, true, now(), now()),
          ('VIEWER','Viewer','Read-only access to explicitly permitted modules', true, true, now(), now())
        ON CONFLICT (key) DO NOTHING
    """))

    # Convert enum role columns to varchar only when still enum-typed.
    db.execute(text("""
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema='public' AND table_name='role_permissions' AND column_name='role' AND udt_name='app_role'
          ) THEN
            ALTER TABLE role_permissions ALTER COLUMN role TYPE VARCHAR(64) USING role::text;
          END IF;
        END $$;
    """))
    db.execute(text("""
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='role_permissions')
             AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_role_permissions_role_roles') THEN
            ALTER TABLE role_permissions
            ADD CONSTRAINT fk_role_permissions_role_roles
            FOREIGN KEY (role) REFERENCES roles(key) ON DELETE CASCADE;
          END IF;
        END $$;
    """))
    db.execute(text("""
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema='public' AND table_name='app_users' AND column_name='role' AND udt_name='app_role'
          ) THEN
            ALTER TABLE app_users ALTER COLUMN role TYPE VARCHAR(64) USING role::text;
          END IF;
        END $$;
    """))
    db.execute(text("ALTER TABLE IF EXISTS app_users ALTER COLUMN role SET DEFAULT 'VIEWER'"))


def ensure_rbac_schema(db: Session) -> None:
    """Idempotent bootstrap/repair for RBAC tables and defaults.

    Safe for existing DBs: uses INSERT/SELECT checks, no drops.
    """
    _normalize_rbac_ddl(db)
    now = utcnow()
    # permissions
    existing_perm_keys = set(db.execute(select(Permission.key)).scalars().all())
    for p in PERMISSION_CATALOG:
        if p["key"] in existing_perm_keys:
            continue
        db.add(Permission(key=str(p["key"]), description=str(p["description"]), category=str(p["category"]), is_sensitive=bool(p["is_sensitive"])))
    db.flush()

    # roles
    existing_roles = {r.key for r in db.execute(select(Role)).scalars().all()}
    role_defs = [
        ("SUPERUSER", "Superuser", "Unrestricted system access", True),
        ("ADMIN", "Admin", "Configurable administrative access", True),
        ("MANAGER", "Manager", "Access to permitted modules and own team data", True),
        ("VIEWER", "Viewer", "Read-only access to explicitly permitted modules", True),
    ]
    for key, name, desc, is_system in role_defs:
        if key in existing_roles:
            continue
        db.add(Role(key=key, name=name, description=desc, is_system=is_system, is_active=True, created_at=now, updated_at=now, created_by_user_id=None))
    db.flush()

    # role permissions defaults (only insert missing)
    all_keys = [str(p["key"]) for p in PERMISSION_CATALOG]
    existing_pairs = set(db.execute(select(RolePermission.role, RolePermission.permission_key)).all())
    def grant(role: str, key: str):
        if (role, key) not in existing_pairs:
            db.add(RolePermission(role=role, permission_key=key))
            existing_pairs.add((role, key))

    for k in all_keys:
        grant("SUPERUSER", k)

    # Grading/evaluation access is restricted by default to MANAGER + SUPERUSER.
    grading_keys = {"evaluations.read", "evaluations.write", "evaluations.admin"}

    admin_defaults = [k for k in all_keys if not k.startswith("users.") and not k.startswith("audit.") and k not in grading_keys]
    # admins can see audit/users read by default? keep conservative but useful
    admin_defaults += ["users.read", "audit.read"]
    for k in sorted(set(admin_defaults)):
        grant("ADMIN", k)

    manager_defaults = [
        "dashboard.read", "projects.read", "alerts.read", "employees.read", "workforce.read",
        "evaluations.read", "evaluations.write", "reports.read", "productivity.read", "capacity.read",
        "assignments.read", "movements.read", "settings.read",
    ]
    for k in manager_defaults:
        if k in set(all_keys):
            grant("MANAGER", k)

    viewer_defaults = [k for k in all_keys if (k.endswith(".read") or k in {"reports.export", "exports.run"}) and k not in grading_keys]
    for k in viewer_defaults:
        grant("VIEWER", k)

    # ensure existing users' role strings are valid; unknown roles fall back to VIEWER (except keep value)
    known = {r.key for r in db.execute(select(Role)).scalars().all()}
    users = db.execute(select(AppUser).where(AppUser.deleted_at.is_(None))).scalars().all()
    for u in users:
        role = (u.role or "VIEWER").strip().upper()
        if role == "SUPERUSER":
            u.role = "SUPERUSER"
        elif role in known:
            u.role = role
        else:
            # preserve unknown custom key by creating inactive placeholder role? safer to map to VIEWER.
            u.role = "VIEWER"
    db.flush()


def get_role_or_404(db: Session, role_key: str) -> Role:
    role = db.get(Role, role_key)
    if not role:
        raise ValueError("Role not found")
    return role


def effective_permissions(db: Session, user: AppUser) -> set[str]:
    # Superuser always full access (including any future permissions).
    if (user.role or "").upper() == "SUPERUSER":
        return set(db.execute(select(Permission.key)).scalars().all())

    role_key = (user.role or "VIEWER").upper()
    role_rows = db.execute(select(RolePermission.permission_key).where(RolePermission.role == role_key)).scalars().all()
    perms = set(role_rows)
    overrides = db.execute(select(UserPermissionOverride).where(UserPermissionOverride.user_id == user.id)).scalars().all()
    for ov in overrides:
        if ov.effect == PermissionEffect.GRANT:
            perms.add(ov.permission_key)
        elif ov.effect == PermissionEffect.DENY:
            perms.discard(ov.permission_key)
    return perms


def role_permission_keys(db: Session, role_key: str) -> list[str]:
    rows = db.execute(select(RolePermission.permission_key).where(RolePermission.role == role_key)).scalars().all()
    return sorted(set(rows))


def set_role_permissions(db: Session, role_key: str, keys: list[str]) -> None:
    wanted = {k.strip() for k in keys if k and k.strip()}
    valid = set(db.execute(select(Permission.key)).scalars().all())
    wanted &= valid
    existing = set(db.execute(select(RolePermission.permission_key).where(RolePermission.role == role_key)).scalars().all())
    for k in sorted(existing - wanted):
        db.execute(RolePermission.__table__.delete().where(RolePermission.role == role_key, RolePermission.permission_key == k))
    for k in sorted(wanted - existing):
        db.add(RolePermission(role=role_key, permission_key=k))


def serialize_role(db: Session, role: Role) -> dict:
    return {
        "key": role.key,
        "name": role.name,
        "description": role.description,
        "isSystem": role.is_system,
        "isActive": role.is_active,
        "permissions": role_permission_keys(db, role.key),
    }
