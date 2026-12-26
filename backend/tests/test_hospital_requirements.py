"""
Automated tests for the Hospital Requirements Questionnaire API:
- Public submission persists in hospital_requirements WITHOUT creating hospitals/doctors/branches/users
- Conditional HIS integration cleared when uses_his is False
- Duplicate prevention (idempotency submission_key & 24h email+hospital 409)
- Validation & HTML/script sanitization
- Super Admin list, filter, status PATCH, and CSV export (with formula neutralization)
- RBAC (401 unauthenticated, 403 hospital_admin on admin endpoints)
"""

import os
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "requirements-test-master-key-min-32!")
os.environ.setdefault("CANTO_CRON_SECRET", "canto-isolated-test-cron-secret-value")

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
for _p in (str(BACKEND_DIR), str(ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from fastapi.testclient import TestClient

from auth import create_user_session, reset_rate_limit_stores
from catalyst_store import catalyst_store
from main import app


class TestHospitalRequirements(unittest.TestCase):
    def setUp(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)
        catalyst_store.reset_test_store()
        reset_rate_limit_stores()
        self.client = TestClient(app)

        now_iso = datetime.now(timezone.utc).isoformat()
        for rid in ("super_admin", "hospital_admin"):
            catalyst_store.insert("roles", {"id": rid, "role_name": rid, "description": rid})

        catalyst_store.insert(
            "users",
            {
                "id": "usr-req-sa",
                "role_id": "super_admin",
                "email": "sa@req.test",
                "first_name": "Super",
                "last_name": "Admin",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {"id": "ur-req-sa", "user_id": "usr-req-sa", "role_id": "super_admin", "granted_at": now_iso},
        )
        catalyst_store.insert(
            "users",
            {
                "id": "usr-req-ha",
                "role_id": "hospital_admin",
                "email": "ha@req.test",
                "first_name": "Hosp",
                "last_name": "Admin",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-req-ha",
                "user_id": "usr-req-ha",
                "role_id": "hospital_admin",
                "hospital_id": "hosp-1",
                "granted_at": now_iso,
            },
        )
        self.sa_headers = {"Authorization": f"Bearer {create_user_session('usr-req-sa')}"}
        self.ha_headers = {"Authorization": f"Bearer {create_user_session('usr-req-ha')}"}

    def _base_payload(self, **overrides):
        data = {
            "hospital_name": "Sunrise Multi-Speciality",
            "contact_person": "Dr. Meera Nair",
            "designation": "Medical Director",
            "official_email": "meera@sunrise.in",
            "contact_number": "9876543210",
            "city": "Chennai",
            "state": "Tamil Nadu",
            "branch_count": "2-3",
            "specialities": ["Cardiology", "Orthopaedics"],
            "doctor_count": "16-50",
            "doctors_across_branches": True,
            "current_management": ["phone_calls", "walk_ins"],
            "wants_online_booking": True,
            "wants_reschedule_cancel": True,
            "reminder_channels": ["whatsapp", "sms"],
            "doctors_manage_schedules": True,
            "wants_doctor_profiles": True,
            "doctors_access_appointments": True,
            "uses_his": True,
            "wants_his_integration": "yes",
            "specific_requirements": "Need multi-branch queue sync.",
            "additional_notes": "Looking to launch next month.",
        }
        data.update(overrides)
        return data

    def test_01_submit_never_creates_hospital_or_accounts_and_dedupes(self):
        payload = self._base_payload(submission_key="idem-key-001")
        r1 = self.client.post("/api/requirements/submit", json=payload)
        self.assertEqual(r1.status_code, 201, r1.text)
        ref_id = r1.json()["reference_id"]
        self.assertTrue(ref_id.startswith("req-"))

        # Crucial requirement: zero hospitals/doctors/branches created
        self.assertEqual(len(catalyst_store.select("hospitals")), 0)
        self.assertEqual(len(catalyst_store.select("branches")), 0)
        self.assertEqual(len(catalyst_store.select("doctors")), 0)

        # Replay with same idempotency key returns 201 duplicate=True cleanly
        r_dup_key = self.client.post("/api/requirements/submit", json=payload)
        self.assertEqual(r_dup_key.status_code, 201)
        self.assertTrue(r_dup_key.json().get("duplicate"))
        self.assertEqual(r_dup_key.json()["reference_id"], ref_id)

        # New key with same hospital + email within 24h returns 409
        r_dup_24h = self.client.post(
            "/api/requirements/submit",
            json=self._base_payload(submission_key="idem-key-002"),
        )
        self.assertEqual(r_dup_24h.status_code, 409)

    def test_02_conditional_his_validation_and_sanitization(self):
        r = self.client.post(
            "/api/requirements/submit",
            json=self._base_payload(
                hospital_name="=EVIL<script>alert(1)</script>Hospital",
                official_email="evil@test.in",
                uses_his=False,
                wants_his_integration="yes",
            ),
        )
        self.assertEqual(r.status_code, 201, r.text)

        lst = self.client.get("/api/requirements", headers=self.sa_headers)
        self.assertEqual(lst.status_code, 200)
        item = lst.json()["submissions"][0]
        self.assertEqual(item["wants_his_integration"], "")
        self.assertNotIn("<script>", item["hospital_name"])
        self.assertNotIn("alert(1)", item["hospital_name"])

        # CSV export neutralizes leading '=' formula injection
        csv_res = self.client.get("/api/requirements/export.csv", headers=self.sa_headers)
        self.assertEqual(csv_res.status_code, 200)
        self.assertIn("'=EVILHospital", csv_res.text)

        # Bad phone rejected with 422
        bad = self.client.post(
            "/api/requirements/submit",
            json=self._base_payload(official_email="bad@test.in", contact_number="12345"),
        )
        self.assertEqual(bad.status_code, 422)

    def test_03_rbac_and_status_updates(self):
        r = self.client.post("/api/requirements/submit", json=self._base_payload())
        self.assertEqual(r.status_code, 201)
        ref_id = r.json()["reference_id"]

        # Unauthenticated -> 401
        self.assertEqual(self.client.get("/api/requirements").status_code, 401)
        self.assertEqual(self.client.get("/api/requirements/export.csv").status_code, 401)
        self.assertEqual(self.client.patch(f"/api/requirements/{ref_id}", json={"status": "reviewed"}).status_code, 401)

        # Hospital Admin -> 403
        self.assertEqual(self.client.get("/api/requirements", headers=self.ha_headers).status_code, 403)
        self.assertEqual(self.client.get("/api/requirements/export.csv", headers=self.ha_headers).status_code, 403)

        # Super Admin can list, filter, update status
        upd = self.client.patch(
            f"/api/requirements/{ref_id}",
            headers=self.sa_headers,
            json={"status": "onboarding"},
        )
        self.assertEqual(upd.status_code, 200, upd.text)
        self.assertEqual(upd.json()["submission"]["status"], "onboarding")

        filtered = self.client.get("/api/requirements?status=onboarding", headers=self.sa_headers)
        self.assertEqual(filtered.json()["total"], 1)


if __name__ == "__main__":
    unittest.main()
