"""Securely reset an existing app_users password hash.

Usage (run from backend/ with production/staging env loaded):
  python -m app.scripts.reset_user_password --email user@example.com

The password is read from NEW_PASSWORD env var or prompted interactively.
No password/hash is printed. Existing user ID/role/permissions are preserved.
"""
from __future__ import annotations

import argparse
import getpass
import os

from sqlalchemy import select

from app.core.security import hash_password
from app.db.session import SessionLocal
from app.models import AppUser


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--email", required=True, help="Existing user email")
    args = parser.parse_args()

    email = args.email.strip().lower()
    new_password = os.environ.get("NEW_PASSWORD") or getpass.getpass("New password: ")
    if not new_password:
        raise SystemExit("Password cannot be empty")

    db = SessionLocal()
    try:
        user = db.execute(select(AppUser).where(AppUser.email == email, AppUser.deleted_at.is_(None))).scalar_one_or_none()
        if not user:
            raise SystemExit("User not found (or deleted)")
        user.password_hash = hash_password(new_password)
        user.must_change_password = False
        db.add(user)
        db.commit()
        print(f"Password updated for user_id={user.id} email={email}")
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
