"""
Utility to set or reset a bcrypt password hash on an existing user in Zoho Catalyst Data Store
while enforcing the platform's 8-character and common-password rules.

Usage:
    python backend/scripts/set_user_password.py --email user@hospital.org --password MyStrongPassword1!
"""

import argparse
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
from catalyst_store import catalyst_store


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Set a bcrypt password hash for an existing user in Zoho Catalyst Data Store."
    )
    parser.add_argument("--email", required=True, help="Existing user email in Catalyst users table.")
    parser.add_argument("--password", required=True, help="New password to hash and store.")
    args = parser.parse_args()

    email_norm = args.email.strip().lower()
    if not email_norm:
        print("Error: --email cannot be empty.", file=sys.stderr)
        return 1

    rule_error = check_password_rules(args.password, email=email_norm)
    if rule_error:
        print(f"Error: {rule_error}", file=sys.stderr)
        return 1

    profile = next(
        (u for u in catalyst_store.list_all("users") if (u.get("email") or "").strip().lower() == email_norm),
        None,
    )
    if not profile:
        print(f"Error: No user found with email '{args.email}' in Catalyst Data Store.", file=sys.stderr)
        return 1

    pw_hash = hash_password(args.password, email=profile["email"])
    now_iso = datetime.now(timezone.utc).isoformat()
    catalyst_store.update_by_rowid(
        "users",
        str(profile["ROWID"]),
        {"password_hash": pw_hash, "updated_at": now_iso},
    )
    print(f"Password updated in Catalyst Data Store for '{profile['email']}' (id={profile['id']}).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
