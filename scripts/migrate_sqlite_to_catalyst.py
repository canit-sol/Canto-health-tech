#!/usr/bin/env python3
"""
CANTO Health Tech — Verified Data Migration (Pre-Migration Backup -> Live Zoho Catalyst Data Store)

Migrates ONLY approved genuine records from the pre-migration SQLite backup into Zoho Catalyst Data Store:
  1. Preserved Super Admin (`usr-super-ee4d37f6`, `jaishreeb21@gmail.com`) with EXACT id, email,
     name, bcrypt password_hash, and `super_admin` user_role (`ur-fee97681`).
  2. Canonical reference tables: `roles` (5), global `specialities` (8), `reserved_slugs` (46).
  3. Genuine hospital `RPS` (`hosp-0aa7b24f`) + `RPS Main Branch` (`branch-1818915b`) + any
     linked hospital_specialities / admins / doctors if present.
  4. Strictly EXCLUDES test fixtures (`hosp-a` Apollo, `hosp-b` Manipal, `superadmin@canto.test`,
     `dr.onboarding@apollo.test`, `empty.hash@apollo.test`, test appointments).

Idempotent: skips any row that already exists in Catalyst Data Store.
"""

import argparse
import json
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from catalyst_store import CatalystDuplicateError, catalyst_store


EXCLUDED_TEST_EMAILS = {
    "superadmin@canto.test",
    "admin@apollo.test",
    "admin@manipal.test",
    "dr.ramesh@apollo.test",
    "dr.sunil@manipal.test",
    "dr.onboarding@apollo.test",
    "empty.hash@apollo.test",
}
APPROVED_HOSPITAL_IDS = {"hosp-0aa7b24f"}
APPROVED_SUPER_ADMIN_ID = "usr-super-ee4d37f6"


def migrate(backup_db_path: Path) -> dict:
    if not backup_db_path.is_file():
        raise FileNotFoundError(f"Backup database not found: {backup_db_path}")

    conn = sqlite3.connect(f"file:{backup_db_path}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row

    report = {
        "migrated_at": datetime.now(timezone.utc).isoformat(),
        "source_backup": str(backup_db_path),
        "target_environment": catalyst_store._live._env_name(),
        "tables": {},
        "super_admin_verified": False,
    }

    def _upsert_idempotent(table_name: str, pk_col: str, rows: list[dict]) -> dict:
        existing = catalyst_store.list_all(table_name)
        existing_pks = {str(r.get(pk_col)) for r in existing if r.get(pk_col) is not None}
        to_insert = [r for r in rows if str(r.get(pk_col)) not in existing_pks]
        inserted_count = 0
        skipped_count = len(rows) - len(to_insert)
        if to_insert:
            try:
                catalyst_store.insert_many(table_name, to_insert)
                inserted_count = len(to_insert)
            except CatalystDuplicateError:
                # Fallback row-by-row if a secondary unique column already exists
                for r in to_insert:
                    try:
                        catalyst_store.insert(table_name, r)
                        inserted_count += 1
                    except CatalystDuplicateError:
                        skipped_count += 1
        final_count = catalyst_store.count(table_name)
        info = {
            "source_approved": len(rows),
            "inserted": inserted_count,
            "skipped_existing": skipped_count,
            "catalyst_live_count": final_count,
        }
        report["tables"][table_name] = info
        print(f"  [{table_name:22}] approved={len(rows):2d} | inserted={inserted_count:2d} | skipped={skipped_count:2d} | live_total={final_count}")
        return info

    print("=== MIGRATING APPROVED RECORDS TO LIVE ZOHO CATALYST DATA STORE ===")

    # 1. Roles (5)
    role_rows = [
        {
            "id": r["id"],
            "role_name": r["id"].replace("_", " ").title(),
            "description": r["description"] or "",
        }
        for r in conn.execute("SELECT id, description FROM roles ORDER BY id").fetchall()
    ]
    _upsert_idempotent("roles", "id", role_rows)

    # 2. Global Specialities reference data (8)
    spec_rows = [
        {
            "id": r["id"],
            "name": r["name"],
            "slug": r["slug"],
            "description": r["description"] or "",
            "icon_name": r["icon_name"] or "Stethoscope",
            "is_active": True,
        }
        for r in conn.execute("SELECT id, name, slug, description, icon_name FROM specialities ORDER BY id").fetchall()
    ]
    _upsert_idempotent("specialities", "id", spec_rows)

    # 3. Reserved Slugs (46)
    res_slug_rows = [
        {
            "slug": r["slug"],
            "reason": r["reason"] or "System route",
            "created_at": r["created_at"] or datetime.now(timezone.utc).isoformat(),
        }
        for r in conn.execute("SELECT slug, reason, created_at FROM reserved_slugs ORDER BY slug").fetchall()
    ]
    _upsert_idempotent("reserved_slugs", "slug", res_slug_rows)

    # 4. Preserved Super Admin (exact id, email, name, bcrypt password_hash, role_id)
    sa_profile = conn.execute(
        "SELECT * FROM profiles WHERE id = ?", (APPROVED_SUPER_ADMIN_ID,)
    ).fetchone()
    if not sa_profile:
        raise RuntimeError(f"Preserved Super Admin '{APPROVED_SUPER_ADMIN_ID}' not found in backup!")

    sa_full_name = f"{sa_profile['first_name'] or ''} {sa_profile['last_name'] or ''}".strip() or sa_profile["email"]
    user_rows = [
        {
            "id": sa_profile["id"],
            "role_id": "super_admin",
            "name": sa_full_name,
            "first_name": sa_profile["first_name"] or "",
            "last_name": sa_profile["last_name"] or "",
            "email": sa_profile["email"],
            "username": sa_profile["username"] if "username" in sa_profile.keys() else None,
            "phone": sa_profile["phone"] or "",
            "avatar_url": sa_profile["avatar_url"] or "",
            "password_hash": sa_profile["password_hash"],
            "is_active": True,
            "created_at": sa_profile["created_at"],
            "updated_at": sa_profile["updated_at"],
        }
    ]
    _upsert_idempotent("users", "id", user_rows)

    sa_roles = [
        {
            "id": r["id"],
            "user_id": r["user_id"],
            "role_id": r["role_id"],
            "hospital_id": r["hospital_id"],
            "branch_id": r["branch_id"],
            "granted_at": r["granted_at"],
            "composite_key": f"{r['user_id']}_{r['role_id']}_{r['hospital_id'] or 'global'}_{r['branch_id'] or 'all'}",
        }
        for r in conn.execute("SELECT * FROM user_roles WHERE user_id = ?", (APPROVED_SUPER_ADMIN_ID,)).fetchall()
    ]
    _upsert_idempotent("user_roles", "id", sa_roles)

    # 5. Approved Genuine Hospital(s) (RPS) & Branches
    hosp_rows = []
    for h in conn.execute("SELECT * FROM hospitals WHERE id IN ('hosp-0aa7b24f')").fetchall():
        h_dict = dict(h)
        hosp_rows.append({
            "id": h_dict["id"],
            "name": h_dict["name"],
            "code": f"RPS-{h_dict['id'][-4:].upper()}",
            "legal_name": h_dict.get("legal_name") or h_dict["name"],
            "license_number": h_dict.get("license_number") or "",
            "slug": h_dict["slug"],
            "phone": h_dict.get("contact_phone") or "",
            "contact_phone": h_dict.get("contact_phone") or "",
            "contact_email": h_dict.get("contact_email") or "",
            "city": h_dict.get("city") or "",
            "state": h_dict.get("state") or "",
            "postal_code": h_dict.get("postal_code") or "",
            "timezone": h_dict.get("timezone") or "Asia/Kolkata",
            "tagline": h_dict.get("tagline") or "",
            "description": h_dict.get("description") or "",
            "quote": h_dict.get("quote") or "",
            "about": h_dict.get("about") or "",
            "logo_url": h_dict.get("logo_url") or "",
            "hero_image_url": h_dict.get("hero_image_url") or "",
            "hero_layout": h_dict.get("hero_layout") or "image_right",
            "landing_template": h_dict.get("landing_template") or "default",
            "social_links": h_dict.get("social_links") or "{}",
            "is_published": bool(h_dict.get("is_published")),
            "is_active": bool(h_dict.get("is_active", 1)),
            "status": "active" if h_dict.get("is_active", 1) else "inactive",
            "is_demo": False,
            "created_at": h_dict.get("created_at"),
            "updated_at": h_dict.get("updated_at"),
        })
    _upsert_idempotent("hospitals", "id", hosp_rows)

    branch_rows = []
    for b in conn.execute("SELECT * FROM branches WHERE hospital_id IN ('hosp-0aa7b24f')").fetchall():
        b_dict = dict(b)
        branch_rows.append({
            "id": b_dict["id"],
            "hospital_id": b_dict["hospital_id"],
            "name": b_dict["name"],
            "branch_name": b_dict["name"],
            "code": b_dict.get("code") or f"BR-{b_dict['id'][-6:].upper()}",
            "slug": b_dict.get("slug") or "",
            "address": b_dict.get("address_line1") or "-",
            "address_line1": b_dict.get("address_line1") or "-",
            "city": b_dict.get("city") or "-",
            "state": b_dict.get("state") or "",
            "postal_code": b_dict.get("postal_code") or "",
            "timezone": b_dict.get("timezone") or "Asia/Kolkata",
            "phone": b_dict.get("phone") or "-",
            "email": b_dict.get("email") or "",
            "image_url": b_dict.get("image_url") or "",
            "map_url": b_dict.get("map_url") or "",
            "category": b_dict.get("category") or "",
            "operating_hours": b_dict.get("operating_hours") or "",
            "emergency_phone": b_dict.get("emergency_phone") or "",
            "description": b_dict.get("description") or "",
            "emergency24x7": False,
            "status": "active" if b_dict.get("is_active", 1) else "inactive",
            "is_active": bool(b_dict.get("is_active", 1)),
            "created_at": b_dict.get("created_at"),
        })
    _upsert_idempotent("branches", "id", branch_rows)

    # Verify Super Admin byte-for-byte hash preservation in live Catalyst Dev
    live_sa = catalyst_store.find_one("users", id=APPROVED_SUPER_ADMIN_ID)
    live_sa_role = catalyst_store.find_one("user_roles", user_id=APPROVED_SUPER_ADMIN_ID, role_id="super_admin")
    hash_matches = bool(live_sa and live_sa.get("password_hash") == sa_profile["password_hash"])
    email_matches = bool(live_sa and live_sa.get("email") == sa_profile["email"])
    role_ok = bool(live_sa_role and live_sa_role.get("role_id") == "super_admin")
    report["super_admin_verified"] = hash_matches and email_matches and role_ok
    report["super_admin_summary"] = {
        "id": APPROVED_SUPER_ADMIN_ID,
        "email": sa_profile["email"],
        "password_hash_preserved_exact": hash_matches,
        "super_admin_role_verified": role_ok,
    }

    conn.close()
    print("\n=== SUPER ADMIN PRESERVATION VERIFICATION ===")
    print(f"  ID={APPROVED_SUPER_ADMIN_ID} | email={sa_profile['email']} | hash_exact={hash_matches} | role_ok={role_ok}")
    if not report["super_admin_verified"]:
        raise RuntimeError("Super Admin verification failed after migration!")

    # Save migration report inside git-ignored backend/backups/
    rep_path = backup_db_path.parent / "migration_report.json"
    rep_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"Migration report saved to: {rep_path}")
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--backup",
        default=str(ROOT / "backend" / "backups" / "pre_catalyst_migration_20261208_115152.db"),
    )
    args = parser.parse_args()
    migrate(Path(args.backup))
