"""
CANTO Health Flow — Live Stratus Upload, Retrieval, Restart Persistence & Delete Verification
Targets AppSail Development (https://canto-backend-50047883962.development.catalystappsail.in).
"""
from __future__ import annotations

import argparse
import base64
import os
import secrets
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

os.environ.setdefault("CANTO_TEST_MODE", "0")
os.environ.setdefault("CANTO_ENV", "Development")

from catalyst_store import catalyst_store  # noqa: E402

BASE_URL = "https://canto-backend-50047883962.development.catalystappsail.in"
TINY_PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
TINY_PNG_BYTES = base64.b64decode(TINY_PNG_B64)


def phase_upload() -> int:
    run_id = secrets.token_hex(4)
    sa_id = f"test-stratus-sa-{run_id}"
    tok = f"test-stratus-tok-{secrets.token_hex(12)}"
    expires = (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()

    catalyst_store.insert("users", {
        "id": sa_id,
        "email": f"{sa_id}@test.invalid",
        "first_name": "Stratus",
        "last_name": "Verify",
        "role_id": "super_admin",
        "is_active": True,
    })
    catalyst_store.insert("user_roles", {
        "id": f"test-stratus-ur-{run_id}",
        "user_id": sa_id,
        "role_id": "super_admin",
    })
    catalyst_store.insert("user_sessions", {
        "token": tok,
        "user_id": sa_id,
        "expires_at": expires,
    })

    hdrs = {"Authorization": f"Bearer {tok}"}
    r_up = requests.post(
        f"{BASE_URL}/api/uploads/image",
        headers=hdrs,
        json={
            "category": "hospitals",
            "entity_id": f"test-hosp-{run_id}",
            "hospital_id": f"test-hosp-{run_id}",
            "filename": f"test-stratus-{run_id}.png",
            "data": f"data:image/png;base64,{TINY_PNG_B64}",
        },
        timeout=30,
    )
    print("UPLOAD_STATUS", r_up.status_code, r_up.text)
    assert r_up.status_code in (200, 201), f"Upload failed: {r_up.status_code} {r_up.text}"
    up_json = r_up.json()
    img_url = up_json.get("url") or ""
    key = up_json.get("storage_key") or up_json.get("key") or ""
    fetch_url = f"{BASE_URL}{img_url}" if img_url.startswith("/") else img_url
    r_get = requests.get(fetch_url, timeout=30)
    print("PRE_RESTART_GET", r_get.status_code, "bytes_match=", r_get.content == TINY_PNG_BYTES, "len=", len(r_get.content))
    assert r_get.status_code == 200 and r_get.content == TINY_PNG_BYTES
    print(f"STATE run_id={run_id} key={key} fetch_url={fetch_url} token={tok}")
    return 0


def phase_verify_and_cleanup(run_id: str, key: str, fetch_url: str, token: str) -> int:
    hdrs = {"Authorization": f"Bearer {token}"}
    try:
        r_get = requests.get(fetch_url, timeout=30)
        print("POST_RESTART_GET", r_get.status_code, "bytes_match=", r_get.content == TINY_PNG_BYTES, "len=", len(r_get.content))
        assert r_get.status_code == 200 and r_get.content == TINY_PNG_BYTES

        fname = key.rsplit("/", 1)[-1]
        r_del = requests.delete(f"{BASE_URL}/api/uploads/media/{fname}", headers=hdrs, timeout=30)
        print("DELETE_STATUS", r_del.status_code, r_del.text)
        assert r_del.status_code in (200, 204), f"Delete failed: {r_del.status_code} {r_del.text}"

        r_after = requests.get(fetch_url, timeout=30)
        print("POST_DELETE_GET", r_after.status_code)
        assert r_after.status_code == 404
        return 0
    finally:
        for tbl in ("media_files", "user_sessions", "user_roles", "users"):
            for row in catalyst_store.list_all(tbl):
                if run_id in str(row) and row.get("ROWID"):
                    catalyst_store.delete_by_rowid(tbl, row["ROWID"])
        print("CLEANUP_DONE")


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--phase", required=True, choices=["upload", "verify-and-cleanup"])
    p.add_argument("--run-id", default="")
    p.add_argument("--key", default="")
    p.add_argument("--fetch-url", default="")
    p.add_argument("--token", default="")
    args = p.parse_args()
    if args.phase == "upload":
        return phase_upload()
    return phase_verify_and_cleanup(args.run_id, args.key, args.fetch_url, args.token)


if __name__ == "__main__":
    raise SystemExit(main())
