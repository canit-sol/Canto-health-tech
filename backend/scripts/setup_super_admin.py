#!/usr/bin/env python3
"""
CANTO Health Tech — Super Administrator Setup Script (100% Zoho Catalyst Data Store)
Allows platform owner to configure their real name, email, and password.
Enforces bcrypt hashing (12 rounds), minimum 8-character password, and common/email password checks.
Removes any legacy demo superadmin identity from users, user_roles, and user_sessions.
"""

import sys
import argparse
import getpass
import secrets
from pathlib import Path
from datetime import datetime, timezone
from typing import Optional

# Add backend directory to sys.path
backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from catalyst_store import catalyst_store, CatalystDuplicateError
from auth import hash_password, check_password_rules


def setup_super_admin(name: str, email: str, password: str, db_path: Optional[str] = None):
    # 1. Validation
    name = name.strip()
    if not name:
        raise ValueError("Name cannot be empty.")

    parts = name.split(None, 1)
    first_name = parts[0]
    last_name = parts[1] if len(parts) > 1 else ""
    full_name = f"{first_name} {last_name}".strip()

    email = email.strip().lower()
    if "@" not in email or "." not in email:
        raise ValueError(f"Invalid email address: '{email}'")

    err = check_password_rules(password, email=email)
    if err:
        raise ValueError(err)

    hashed_password = hash_password(password, email=email)
    now_iso = datetime.now(timezone.utc).isoformat()
    new_user_id = f"usr-super-{secrets.token_hex(4)}"

    env_label = "In-Memory Test Store" if catalyst_store.is_test_mode else "Zoho Catalyst Data Store"
    print(f"[SETUP] Configuring Super Administrator in {env_label}...")

    actions = []

    # Ensure canonical super_admin role definition exists
    if not catalyst_store.find_one("roles", id="super_admin"):
        try:
            catalyst_store.insert(
                "roles",
                {
                    "id": "super_admin",
                    "role_name": "Super Admin",
                    "description": "Platform Super Administrator",
                },
            )
        except CatalystDuplicateError:
            pass

    # 2. Remove legacy demo super admin identities
    demo_emails = {"admin@cantohealth.io", "developer@cantohealth.io", "siddharth@cantohealth.io"}
    demo_user_ids = {"usr-super-admin"}

    all_users = catalyst_store.list_all("users")
    for row in all_users:
        uid = row.get("id")
        u_email = (row.get("email") or "").strip().lower()
        if u_email in demo_emails or uid in demo_user_ids:
            catalyst_store.delete_where("user_sessions", {"user_id": uid})
            catalyst_store.delete_where("user_roles", {"user_id": uid})
            catalyst_store.delete_by_rowid("users", str(row["ROWID"]))
            actions.append(f"  Removed demo identity: {uid}")

    # 3. Upsert user for target email (deduplicating any case-variant rows)
    current_users = catalyst_store.list_all("users")
    users_with_roles = {
        r.get("user_id") for r in catalyst_store.list_all("user_roles") if r.get("user_id")
    }
    matching_rows = [
        u for u in current_users if (u.get("email") or "").strip().lower() == email
    ]
    matching_rows.sort(
        key=lambda u: (
            0 if u.get("id") in users_with_roles else 1,
            str(u.get("created_at") or ""),
            str(u.get("id") or ""),
        )
    )

    if matching_rows:
        primary_user = matching_rows[0]
        user_id = primary_user["id"]
        for dup in matching_rows[1:]:
            dup_id = dup["id"]
            catalyst_store.delete_where("user_sessions", {"user_id": dup_id})
            catalyst_store.delete_where("user_roles", {"user_id": dup_id})
            catalyst_store.delete_by_rowid("users", str(dup["ROWID"]))
            actions.append(f"  Removed duplicate profile for {email}: {dup_id}")

        catalyst_store.update_by_rowid(
            "users",
            str(primary_user["ROWID"]),
            {
                "email": email,
                "name": full_name or email,
                "first_name": first_name,
                "last_name": last_name,
                "role_id": "super_admin",
                "password_hash": hashed_password,
                "is_active": True,
                "updated_at": now_iso,
            },
        )
        actions.append(f"  Updated existing profile for {email} ({user_id})")
    else:
        user_id = new_user_id
        catalyst_store.insert(
            "users",
            {
                "id": user_id,
                "role_id": "super_admin",
                "name": full_name or email,
                "email": email,
                "first_name": first_name,
                "last_name": last_name,
                "password_hash": hashed_password,
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        actions.append(f"  Created new super admin profile for {email} ({user_id})")

    # 4. Ensure exactly one super_admin role row exists in user_roles (including required granted_at)
    role_rows = catalyst_store.select(
        "user_roles", where={"user_id": user_id, "role_id": "super_admin"}
    )
    role_rows.sort(key=lambda r: (str(r.get("granted_at") or ""), str(r.get("id") or "")))

    if role_rows:
        keep_role = role_rows[0]
        if len(role_rows) > 1:
            for extra in role_rows[1:]:
                catalyst_store.delete_by_rowid("user_roles", str(extra["ROWID"]))
            actions.append(
                f"  Cleaned {len(role_rows) - 1} duplicate 'super_admin' role row(s) for {user_id}"
            )
        catalyst_store.update_by_rowid(
            "user_roles",
            str(keep_role["ROWID"]),
            {
                "hospital_id": None,
                "branch_id": None,
                "composite_key": f"{user_id}_super_admin_global_all",
                "granted_at": now_iso,
            },
        )
        actions.append(f"  Verified 'super_admin' role for {user_id}")
    else:
        catalyst_store.insert(
            "user_roles",
            {
                "id": f"ur-{secrets.token_hex(4)}",
                "user_id": user_id,
                "role_id": "super_admin",
                "hospital_id": None,
                "branch_id": None,
                "composite_key": f"{user_id}_super_admin_global_all",
                "granted_at": now_iso,
            },
        )
        actions.append(f"  Assigned 'super_admin' role to {user_id}")

    # 5. Clean up orphan profiles left without any role (preserving linked doctor/patient records)
    role_user_ids = {
        r.get("user_id") for r in catalyst_store.list_all("user_roles") if r.get("user_id")
    }
    doctor_ids = {d.get("id") for d in catalyst_store.list_all("doctors") if d.get("id")}
    patient_ids = {p.get("id") for p in catalyst_store.list_all("patients") if p.get("id")}

    for urow in catalyst_store.list_all("users"):
        oid = urow.get("id")
        if (
            oid != user_id
            and oid not in role_user_ids
            and oid not in doctor_ids
            and oid not in patient_ids
        ):
            catalyst_store.delete_where("user_sessions", {"user_id": oid})
            catalyst_store.delete_by_rowid("users", str(urow["ROWID"]))
            actions.append(f"  Removed orphan profile with no role: {oid} ({urow.get('email')})")

    # 6. Invalidate old sessions for this user to force fresh authentication with new password
    catalyst_store.delete_where("user_sessions", {"user_id": user_id})

    for line in actions:
        print(line)

    print("\n[SUCCESS] Super administrator successfully configured!")
    print(f"  Name:     {full_name}")
    print(f"  Email:    {email}")
    print(f"  User ID:  {user_id}")
    print(f"  Password: [SECURED — {len(password)} characters, bcrypt 12-round hashed]")
    print("  Role:     super_admin (Global Platform Command)")
    return user_id


def main():
    parser = argparse.ArgumentParser(description="CANTO Health Tech — Super Admin Setup Script")
    parser.add_argument("--name", help="Super admin full name")
    parser.add_argument("--email", help="Super admin email address")
    parser.add_argument("--password", help="Super admin password (minimum 8 characters)")
    parser.add_argument("--db", help="Deprecated/ignored (Zoho Catalyst Data Store is used)")
    args = parser.parse_args()

    name = args.name
    email = args.email
    password = args.password

    # Interactive prompt if not supplied via arguments
    if not name:
        name = input("Enter Super Admin Full Name: ").strip()
    if not email:
        email = input("Enter Super Admin Email: ").strip()
    if not password:
        while True:
            password = getpass.getpass("Enter Super Admin Password (min 8 chars): ")
            rule_err = check_password_rules(password, email=email)
            if rule_err:
                print(f"Error: {rule_err}")
                continue
            confirm = getpass.getpass("Confirm Super Admin Password: ")
            if password != confirm:
                print("Error: Passwords do not match. Please try again.")
                continue
            break

    try:
        setup_super_admin(name=name, email=email, password=password, db_path=args.db)
    except Exception as e:
        print(f"\n[ERROR] Setup failed: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
