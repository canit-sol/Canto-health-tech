"""
CANTO Health Flow — Phase 2 Live Catalyst Development Verification
Tests against live AppSail Dev (https://canto-backend-50047883962.development.catalystappsail.in)
using an isolated test- hospital. Never touches RPS or real user records, and cleans up in finally.
"""
from __future__ import annotations

import base64
import os
import secrets
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

os.environ.setdefault("CANTO_TEST_MODE", "0")
os.environ.setdefault("CANTO_ENV", "Development")

from catalyst_store import catalyst_store  # noqa: E402

BASE_URL = os.environ.get(
    "APPSAIL_BASE_URL",
    "https://canto-backend-50047883962.development.catalystappsail.in",
).rstrip("/")

# Valid 1x1 transparent PNG
TINY_PNG_B64 = (
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
)


def percentile(values: list[float], p: float) -> float:
    if not values:
        return 0.0
    s = sorted(values)
    idx = min(len(s) - 1, max(0, int(round((p / 100.0) * (len(s) - 1)))))
    return round(s[idx], 1)


def timed_request(method: str, path: str, **kwargs) -> tuple[requests.Response, float]:
    t0 = time.perf_counter()
    resp = requests.request(method, f"{BASE_URL}{path}", timeout=30, **kwargs)
    ms = (time.perf_counter() - t0) * 1000.0
    return resp, ms


def main() -> int:
    run_id = secrets.token_hex(4)
    sa_user_id = f"test-sa-{run_id}"
    sa_token = f"test-tok-{secrets.token_hex(16)}"
    slug = f"test-p2-{run_id}"
    created: dict[str, list[str]] = {
        "users": [],
        "user_roles": [],
        "user_sessions": [],
        "hospitals": [],
        "branches": [],
        "hospital_specialities": [],
        "doctors": [],
        "doctor_specialities": [],
        "doctor_assignments": [],
        "schedule_rules": [],
        "appointment_slots": [],
        "appointments": [],
        "slot_reservations": [],
        "media_files": [],
        "audit_logs": [],
        "reserved_slugs": [],
    }

    try:
        print(f"=== Phase 2 Live Catalyst Dev Verification (run={run_id}) ===")
        # 0. Health latencies
        health_lat = []
        for _ in range(5):
            r, ms = timed_request("GET", "/api/health")
            assert r.status_code == 200, f"/api/health failed: {r.status_code} {r.text}"
            health_lat.append(ms)
        print(f"/api/health (5x): p50={percentile(health_lat, 50)}ms p95={percentile(health_lat, 95)}ms")

        # 1. Create temporary test- Super Admin session in Catalyst Dev Data Store
        expires = (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()
        catalyst_store.insert("users", {
            "id": sa_user_id,
            "email": f"{sa_user_id}@test.invalid",
            "first_name": "Test",
            "last_name": "SuperAdmin",
            "role_id": "super_admin",
            "is_active": True,
        })
        created["users"].append(sa_user_id)

        ur = catalyst_store.insert("user_roles", {
            "id": f"test-ur-{run_id}",
            "user_id": sa_user_id,
            "role_id": "super_admin",
        })
        created["user_roles"].append(ur["id"])

        catalyst_store.insert("user_sessions", {
            "token": sa_token,
            "user_id": sa_user_id,
            "expires_at": expires,
        })
        created["user_sessions"].append(sa_token)

        hdrs = {"Authorization": f"Bearer {sa_token}"}

        # 2. Create test- hospital via AppSail API
        r_hosp, ms_hosp = timed_request(
            "POST",
            "/api/hospitals",
            headers=hdrs,
            json={
                "name": f"Test Phase2 Hospital {run_id}",
                "legal_name": f"Test Phase2 Healthcare {run_id}",
                "slug": slug,
                "city": "Bengaluru",
                "state": "Karnataka",
                "country": "India",
                "contact_email": f"admin-{run_id}@test.invalid",
                "contact_phone": "+91 9999900000",
                "admin_first_name": "Test",
                "admin_last_name": "Admin",
                "admin_email": f"admin-{run_id}@test.invalid",
            },
        )
        assert r_hosp.status_code in (200, 201), f"Create hospital failed: {r_hosp.status_code} {r_hosp.text}"
        hosp_data = r_hosp.json()
        hosp_id = (hosp_data.get("hospital") or {}).get("id") or hosp_data.get("id")
        created["hospitals"].append(hosp_id)
        if hosp_data.get("admin_user_id"):
            created["users"].append(hosp_data["admin_user_id"])
        print(f"POST /api/hospitals: {r_hosp.status_code} ({ms_hosp:.1f}ms) id={hosp_id}")

        # Publish test- hospital
        r_pub, _ = timed_request(
            "PUT",
            f"/api/hospitals/{hosp_id}",
            headers=hdrs,
            json={"is_published": True, "is_active": True, "status": "active"},
        )
        assert r_pub.status_code == 200, f"Publish hospital failed: {r_pub.status_code} {r_pub.text}"

        # 3. Create branch
        r_br, ms_br = timed_request(
            "POST",
            "/api/branches",
            headers=hdrs,
            json={
                "hospital_id": hosp_id,
                "name": f"Test Branch {run_id}",
                "slug": f"test-br-{run_id}",
                "city": "Bengaluru",
                "state": "Karnataka",
                "address_line1": "1 Test Road",
                "phone": "+91 9999900001",
            },
        )
        assert r_br.status_code in (200, 201), f"Create branch failed: {r_br.status_code} {r_br.text}"
        br_id = (r_br.json().get("branch") or {}).get("id") or r_br.json().get("id")
        created["branches"].append(br_id)
        print(f"POST /api/branches: {r_br.status_code} ({ms_br:.1f}ms) id={br_id}")

        # 4. Create speciality
        r_sp, ms_sp = timed_request(
            "POST",
            f"/api/hospitals/{hosp_id}/specialities",
            headers=hdrs,
            json={"name": f"Test Cardiology {run_id}"},
        )
        assert r_sp.status_code in (200, 201), f"Create speciality failed: {r_sp.status_code} {r_sp.text}"
        sp_id = (r_sp.json().get("speciality") or {}).get("id") or r_sp.json().get("id")
        created["hospital_specialities"].append(sp_id)
        print(f"POST /api/specialities: {r_sp.status_code} ({ms_sp:.1f}ms) id={sp_id}")

        # 5. Create doctor
        r_doc, ms_doc = timed_request(
            "POST",
            "/api/doctors",
            headers=hdrs,
            json={
                "first_name": "Test",
                "last_name": f"Doctor{run_id}",
                "email": f"doc-{run_id}@test.invalid",
                "medical_license_number": f"TMC-{run_id}",
                "qualification": "MBBS, MD",
                "hospital_id": hosp_id,
                "branch_id": br_id,
                "primary_speciality_id": sp_id,
            },
        )
        assert r_doc.status_code in (200, 201), f"Create doctor failed: {r_doc.status_code} {r_doc.text}"
        doc_id = (r_doc.json().get("doctor") or {}).get("id") or r_doc.json().get("doctor_id") or r_doc.json().get("id")
        created["doctors"].append(doc_id)
        created["users"].append(doc_id)
        da = catalyst_store.find_one("doctor_assignments", doctor_id=doc_id)
        assign_id = da["id"]
        created["doctor_assignments"].append(assign_id)
        print(f"POST /api/doctors: {r_doc.status_code} ({ms_doc:.1f}ms) doc={doc_id} assign={assign_id}")

        # 6. Slot-duration / overlap protection test
        r_ov, ms_ov = timed_request(
            "PUT",
            f"/api/schedules/assignments/{assign_id}/day-wise",
            headers=hdrs,
            json={
                "days": [{
                    "day_of_week": 1,
                    "is_active": True,
                    "slot_duration_minutes": 20,
                    "sessions": [
                        {"session_type": "morning", "start_time": "09:00", "end_time": "12:00"},
                        {"session_type": "afternoon", "start_time": "11:30", "end_time": "14:00"},
                    ],
                }]
            },
        )
        assert r_ov.status_code == 409, f"Expected 409 overlap rejection, got {r_ov.status_code}: {r_ov.text}"
        print(f"Overlap protection: HTTP {r_ov.status_code} ({ms_ov:.1f}ms) PASS")

        # Valid schedule save
        r_sched, ms_sched = timed_request(
            "PUT",
            f"/api/schedules/assignments/{assign_id}/day-wise",
            headers=hdrs,
            json={
                "days": [{
                    "day_of_week": 1,
                    "is_active": True,
                    "slot_duration_minutes": 30,
                    "sessions": [
                        {"session_type": "morning", "start_time": "09:00", "end_time": "12:00"},
                    ],
                }]
            },
        )
        assert r_sched.status_code == 200, f"Schedule save failed: {r_sched.status_code} {r_sched.text}"
        for rule in r_sched.json().get("rules", []):
            created["schedule_rules"].append(rule["id"])
        print(f"PUT day-wise schedule: {r_sched.status_code} ({ms_sched:.1f}ms)")

        # 7. Public flow latency (5x)
        flow_lat = []
        for _ in range(5):
            r_fl, ms_fl = timed_request("GET", f"/api/catalyst/public/flow/{slug}")
            assert r_fl.status_code == 200, f"Public flow failed: {r_fl.status_code} {r_fl.text}"
            flow_lat.append(ms_fl)
        print(f"GET /api/catalyst/public/flow/{slug} (5x): p50={percentile(flow_lat, 50)}ms p95={percentile(flow_lat, 95)}ms")

        # 8. 20-request concurrent double-booking test
        next_mon = datetime.now(timezone(timedelta(hours=5, minutes=30))).date() + timedelta(days=1)
        while next_mon.weekday() != 0:
            next_mon += timedelta(days=1)
        slot_id = f"test-slot-{run_id}"
        mon_str = next_mon.strftime("%Y-%m-%d")
        catalyst_store.insert("appointment_slots", {
            "id": slot_id,
            "doctor_assignment_id": assign_id,
            "slot_date": mon_str,
            "start_time": "10:00",
            "end_time": "10:30",
            "start_timestamp_utc": f"{mon_str} 04:30:00",
            "end_timestamp_utc": f"{mon_str} 05:00:00",
            "status": "available",
        })
        created["appointment_slots"].append(slot_id)

        def _book_one(_idx: int):
            return timed_request(
                "POST",
                "/api/appointments/book",
                headers=hdrs,
                json={"slot_id": slot_id, "chief_complaint": "Concurrency test checkup"},
            )

        with ThreadPoolExecutor(max_workers=20) as pool:
            results = list(pool.map(_book_one, range(20)))

        codes = [r.status_code for r, _ in results]
        lats = [ms for _, ms in results]
        ok_count = sum(1 for c in codes if c == 200)
        conflict_count = sum(1 for c in codes if c == 409)
        other_msgs = [(r.status_code, r.text[:150]) for r, _ in results if r.status_code not in (200, 409)]
        print(
            f"20-request double-booking: 200={ok_count}, 409={conflict_count}, other={other_msgs} "
            f"| p50={percentile(lats, 50)}ms p95={percentile(lats, 95)}ms"
        )
        assert ok_count == 1 and (ok_count + conflict_count + len(other_msgs) == 20), f"Double-booking failed! codes={codes}"

        # 9. Stratus upload test via AppSail
        r_up, ms_up = timed_request(
            "POST",
            "/api/uploads/image",
            headers=hdrs,
            json={
                "category": "hospitals",
                "entity_id": hosp_id,
                "hospital_id": hosp_id,
                "filename": f"test-{run_id}.png",
                "data": f"data:image/png;base64,{TINY_PNG_B64}",
            },
        )
        print(f"POST /api/uploads/image: {r_up.status_code} ({ms_up:.1f}ms) body={r_up.text[:250]}")
        if r_up.status_code in (200, 201):
            up_url = r_up.json().get("url") or ""
            if up_url.startswith("/"):
                r_get, ms_get = timed_request("GET", up_url)
                print(f"GET {up_url}: {r_get.status_code} ({ms_get:.1f}ms) len={len(r_get.content)}")
            elif up_url.startswith("http"):
                r_get = requests.get(up_url, timeout=20)
                print(f"GET {up_url}: {r_get.status_code} len={len(r_get.content)}")

        print("=== Phase 2 Live Verification PASSED ===")
        return 0
    finally:
        # Clean up all test- records from Catalyst Dev Data Store
        print("Cleaning up test- records...")
        for tbl in ("appointments", "slot_reservations", "appointment_slots", "schedule_rules", "doctor_assignments", "doctor_specialities", "doctors", "hospital_specialities", "branches", "hospitals", "user_sessions", "user_roles", "users", "media_files", "audit_logs", "reserved_slugs"):
            try:
                rows = catalyst_store.list_all(tbl)
                for row in rows:
                    s_row = str(row)
                    if run_id in s_row or str(row.get("id") or "").startswith("test-"):
                        if row.get("ROWID"):
                            catalyst_store.delete_by_rowid(tbl, row["ROWID"])
            except Exception as exc:
                print(f"Cleanup warning on {tbl}: {exc}")


if __name__ == "__main__":
    raise SystemExit(main())
