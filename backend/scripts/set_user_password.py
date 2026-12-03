"""
Local development utility to set or reset a bcrypt password hash on an existing profile
in SQLite while enforcing the platform's 8-character and common-password rules.

Usage:
    python backend/scripts/set_user_password.py --db backend/canto.db --email admin@apollo.test --password MyStrongPassword1!
"""

import argparse
import os
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path

_SCRIPT_DIR = Path(__file__).resolve().parent
_BACKEND_DIR = _SCRIPT_DIR.parent
_ROOT_DIR = _BACKEND_DIR.parent
for _p in (str(_BACKEND_DIR), str(_ROOT_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from auth import check_password_rules, hash_password


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Set a bcrypt password hash for an existing profile in SQLite."
    )
    parser.add_argument(
        "--db",
        default="backend/canto.db",
        help="Path to the SQLite database file (default: backend/canto.db).",
    )
    parser.add_argument("--email", required=True, help="Existing user email in profiles table.")
    parser.add_argument("--password", required=True, help="New password to hash and store.")
    args = parser.parse_args()

    db_path = Path(args.db)
    if not db_path.is_file():
        print(f"Error: Database file not found at '{db_path}'.", file=sys.stderr)
        return 1

    email_norm = args.email.strip().lower()
    if not email_norm:
        print("Error: --email cannot be empty.", file=sys.stderr)
        return 1

    rule_error = check_password_rules(args.password, email=email_norm)
    if rule_error:
        print(f"Error: {rule_error}", file=sys.stderr)
        return 1

    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    try:
        profile = conn.execute(
            "SELECT id, email FROM profiles WHERE lower(email) = ?",
            (email_norm,),
        ).fetchone()
        if not profile:
            print(f"Error: No profile found with email '{args.email}'. Refusing to create a new user.", file=sys.stderr)
            return 1

        pw_hash = hash_password(args.password, email=profile["email"])
        now_iso = datetime.now(timezone.utc).isoformat()
        conn.execute(
            "UPDATE profiles SET password_hash = ?, updated_at = ? WHERE id = ?",
            (pw_hash, now_iso, profile["id"]),
        )
        conn.commit()
        print(f"Password updated for '{profile['email']}' (id={profile['id']}).")
        return 0
    finally:
        conn.close()


if __name__ == "__main__":
    raise SystemExit(main())
