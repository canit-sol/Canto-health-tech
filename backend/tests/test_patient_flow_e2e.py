"""
End-to-end automated verification test suite for CANTO Patient-Facing Slug Flow
(100% isolated pure-RAM Zoho Catalyst test store).
Tests all requirements specified by the user.
"""

import os
import sys
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "canto-isolated-test-master-key-min-32-chars!")
os.environ.setdefault("CATALYST_CRON_SECRET", "canto-isolated-test-cron-secret-value")

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
for _p in (str(BACKEND_DIR), str(ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from fastapi.testclient import TestClient

from auth import create_user_session, reset_rate_limit_stores
from catalyst_store import catalyst_store
from catalyst_stratus import catalyst_stratus
from main import app
from routers.patient_flow import reset_booking_rate_limits
from slug_utils import RESERVED_SLUGS


class TestPatientFlowE2E(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)

        catalyst_store.reset_test_store()
        catalyst_stratus.reset_test_stratus()
        reset_rate_limit_stores()
        reset_booking_rate_limits()

        for rid, desc in (
            ("super_admin", "Platform Super Administrator"),
            ("hospital_admin", "Hospital Administrator"),
            ("branch_admin", "Branch Administrator"),
            ("doctor", "Medical Doctor"),
            ("patient", "Patient"),
        ):
            catalyst_store.insert(
                "roles",
                {"id": rid, "role_name": rid.replace("_", " ").title(), "description": desc},
            )

        for slug in sorted(RESERVED_SLUGS):
            catalyst_store.insert("reserved_slugs", {"slug": slug, "reason": "System route"})

        catalyst_store.insert(
            "specialities",
            {
                "id": "spec-1",
                "name": "Cardiology",
                "slug": "cardiology",
                "icon_name": "Heart",
                "is_active": True,
            },
        )

        # Seed isolated test fixtures
        now_iso = datetime.now(timezone.utc).isoformat()

        # 0. Super admin profile and role
        catalyst_store.insert(
            "users",
            {
                "id": "usr-test-super-admin",
                "role_id": "super_admin",
                "email": "testadmin@canto.test",
                "first_name": "Test",
                "last_name": "Admin",
                "phone": "+91 99999 00000",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-test-sa",
                "user_id": "usr-test-super-admin",
                "role_id": "super_admin",
                "granted_at": now_iso,
            },
        )

        # 1. Hospital
        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-1",
                "name": "Canto Central Test Hospital",
                "legal_name": "Canto Central Health Ltd",
                "license_number": "LIC-CANTO-001",
                "slug": "canto-central",
                "tagline": "Leading Care",
                "description": "Test hospital description",
                "contact_email": "admin@canto.test",
                "contact_phone": "+91 99999 11111",
                "city": "Bangalore",
                "state": "Karnataka",
                "postal_code": "560038",
                "timezone": "Asia/Kolkata",
                "is_published": True,
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )

        # 2. Branch
        catalyst_store.insert(
            "branches",
            {
                "id": "br-1",
                "hospital_id": "hosp-1",
                "name": "Indiranagar",
                "code": "INDIRANAGAR",
                "address_line1": "12th Main Indiranagar",
                "city": "Bangalore",
                "state": "Karnataka",
                "postal_code": "560038",
                "timezone": "Asia/Kolkata",
                "phone": "+91 99999 22222",
                "email": "indiranagar@canto.test",
                "is_active": True,
                "created_at": now_iso,
                "slug": "indiranagar",
            },
        )

        # 3. Department & Branch Department & Hospital Speciality
        catalyst_store.insert(
            "departments",
            {
                "id": "dept-1",
                "name": "Cardiology Department",
                "code": "CARDIO",
                "description": "Heart Care",
                "is_active": True,
                "hospital_id": "hosp-1",
            },
        )
        catalyst_store.insert(
            "branch_departments",
            {
                "id": "bd-1",
                "branch_id": "br-1",
                "department_id": "dept-1",
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "hospital_specialities",
            {
                "id": "hs-1",
                "hospital_id": "hosp-1",
                "speciality_id": "spec-1",
                "name": "Cardiology",
                "slug": "cardiology",
                "is_active": True,
                "created_at": now_iso,
            },
        )

        # 4. Doctor Profile & Doctor
        catalyst_store.insert(
            "users",
            {
                "id": "doc-2",
                "role_id": "doctor",
                "email": "rohit@test.com",
                "first_name": "Dr. Rohit",
                "last_name": "Menon",
                "phone": "+91 99999 88888",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctors",
            {
                "id": "doc-2",
                "user_id": "doc-2",
                "hospital_id": "hosp-1",
                "medical_license_number": "LIC-ROHIT-001",
                "qualification": "MBBS, MD, DM (Cardiology)",
                "experience_years": 15,
                "bio": "Senior Cardiologist with 15+ years experience.",
                "consultation_fee": 800.0,
                "is_verified": True,
                "created_at": now_iso,
            },
        )

        # 5. Doctor hospital slug
        catalyst_store.insert(
            "hospital_doctor_slugs",
            {
                "id": "hds-1",
                "hospital_id": "hosp-1",
                "doctor_id": "doc-2",
                "slug": "dr-rohit-menon",
                "created_at": now_iso,
            },
        )

        # 6. Doctor assignment to branch department and cardiology speciality
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": "da-1",
                "doctor_id": "doc-2",
                "branch_department_id": "bd-1",
                "speciality_id": "spec-1",
                "consultation_fee": 800.0,
                "consultation_mode": "both",
                "start_date": "2026-01-01",
                "is_active": True,
                "created_at": now_iso,
            },
        )

        # 7. Doctor schedule rule (day_of_week=1 is Monday)
        catalyst_store.insert(
            "schedule_rules",
            {
                "id": "sr-1",
                "doctor_assignment_id": "da-1",
                "day_of_week": 1,
                "session_type": "morning",
                "start_time": "09:00",
                "end_time": "17:00",
                "slot_duration_minutes": 20,
                "is_active": True,
            },
        )

        cls.client = TestClient(app)
        cls.admin_token = create_user_session("usr-test-super-admin")

    def setUp(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)
        reset_rate_limit_stores()
        reset_booking_rate_limits()

    def test_01_reserved_slug_resolution(self):
        """Reserved slugs from Catalyst reserved_slugs table must return type: 'reserved'."""
        for reserved in ["admin", "login", "api", "developer", "hospital-admin", "directory"]:
            res = self.client.get(f"/api/catalyst/public/flow/resolve/{reserved}")
            self.assertEqual(res.status_code, 200)
            data = res.json()
            self.assertEqual(data.get("type"), "reserved", f"Failed for reserved word: {reserved}")

    def test_02_unknown_slug_returns_404(self):
        """Unknown hospital slug must return type: '404'."""
        res = self.client.get("/api/catalyst/public/flow/resolve/completely-fake-hospital-xyz")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data.get("type"), "404")

    def test_03_hospital_slug_resolution(self):
        """Valid hospital slug must return hospital details."""
        res = self.client.get("/api/catalyst/public/flow/resolve/canto-central")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data.get("type"), "hospital")
        self.assertEqual(data.get("hospital_slug"), "canto-central")

    def test_04_slug2_hospital_doctor_slugs_resolution(self):
        """Slug 2 must resolve strictly through hospital_doctor_slugs."""
        res = self.client.get("/api/catalyst/public/flow/resolve/canto-central/dr-rohit-menon")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data.get("type"), "doctor")
        self.assertEqual(data.get("doctor_slug"), "dr-rohit-menon")
        self.assertEqual(data.get("doctor_id"), "doc-2")

        # In a hospital where doctor is NOT assigned, must return 404
        res_fake = self.client.get("/api/catalyst/public/flow/resolve/canto-central/dr-nonexistent")
        self.assertEqual(res_fake.status_code, 200)
        self.assertEqual(res_fake.json().get("type"), "404")

    def test_05_redirect_compaction(self):
        """When slug changes, older redirects must be updated to point directly to the newest slug."""
        headers = {"Authorization": f"Bearer {self.admin_token}"}
        # 1. Update doc-2 in hosp-1 from dr-rohit-menon to dr-rohit-v1
        res1 = self.client.post("/api/catalyst/public/flow/admin/update-slug", headers=headers, json={
            "entity_type": "doctor",
            "entity_id": "doc-2",
            "hospital_id": "hosp-1",
            "new_slug": "dr-rohit-v1",
        })
        self.assertEqual(res1.status_code, 200)

        # 2. Update doc-2 in hosp-1 from dr-rohit-v1 to dr-rohit-v2
        res2 = self.client.post("/api/catalyst/public/flow/admin/update-slug", headers=headers, json={
            "entity_type": "doctor",
            "entity_id": "doc-2",
            "hospital_id": "hosp-1",
            "new_slug": "dr-rohit-v2",
        })
        self.assertEqual(res2.status_code, 200)

        # 3. Oldest slug (dr-rohit-menon) must redirect directly to newest (dr-rohit-v2) without chain
        res_redir = self.client.get("/api/catalyst/public/flow/resolve/canto-central/dr-rohit-menon")
        self.assertEqual(res_redir.status_code, 200)
        data = res_redir.json()
        self.assertEqual(data.get("type"), "redirect")
        self.assertEqual(data.get("new_slug"), "dr-rohit-v2")
        self.assertEqual(data.get("redirect_to"), "/canto-central/dr-rohit-v2")

        # 4. Restore original slug
        self.client.post("/api/catalyst/public/flow/admin/update-slug", headers=headers, json={
            "entity_type": "doctor",
            "entity_id": "doc-2",
            "hospital_id": "hosp-1",
            "new_slug": "dr-rohit-menon",
        })

    def test_06_branch_specialities_active_only(self):
        """Specialities per branch come only from active doctor assignments at that branch."""
        res = self.client.get("/api/catalyst/public/flow/canto-central/branches/indiranagar/specialities")
        self.assertEqual(res.status_code, 200)
        specs = res.json().get("specialities", [])
        self.assertGreater(len(specs), 0)
        for s in specs:
            self.assertGreater(s["doctor_count"], 0, f"Speciality {s['name']} has 0 doctors but appeared!")

    @staticmethod
    def _next_monday() -> str:
        today = date.today()
        days_ahead = (0 - today.weekday()) % 7
        if days_ahead == 0:
            days_ahead = 7
        return (today + timedelta(days=days_ahead)).isoformat()

    def test_07_server_side_slot_generation(self):
        """Slots must be computed server-side in branch timezone minus leaves/appointments."""
        monday = self._next_monday()
        res = self.client.get(f"/api/catalyst/public/flow/canto-central/doctors/dr-rohit-menon/slots?branch_slug=indiranagar&date={monday}")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertIn("slots", data)
        self.assertGreater(data.get("available_count", 0), 0)
        first_slot = data["slots"][0]
        self.assertIn("start_time", first_slot)
        self.assertIn("end_time", first_slot)
        self.assertIn("duration_minutes", first_slot)

    def test_08_accountless_booking_and_crm_upsert(self):
        """Booking must store patient_name and phone directly on appointment and upsert CRM contact."""
        monday = self._next_monday()
        unique_phone = f"+91 99000 {datetime.now().strftime('%H%M%S')}"
        payload = {
            "hospital_slug": "canto-central",
            "branch_slug": "indiranagar",
            "speciality_slug": "cardiology",
            "doctor_slug": "dr-rohit-menon",
            "appointment_date": monday,
            "start_time": "10:10",
            "end_time": "10:30",
            "patient_name": "Kavitha Ramanathan",
            "patient_phone": unique_phone,
            "patient_notes": "Hypertension routine check",
        }

        res = self.client.post("/api/catalyst/public/flow/book", json=payload)
        self.assertEqual(res.status_code, 201)
        data = res.json()
        self.assertTrue(data.get("success"))
        self.assertTrue(data.get("digital_token").startswith("TK-"))
        self.assertEqual(data.get("patient_name"), "Kavitha Ramanathan")

        # Verify in Catalyst Data Store directly
        appt = catalyst_store.find_one("appointments", id=data["appointment_id"])
        self.assertIsNotNone(appt)
        self.assertEqual(appt["patient_name"], "Kavitha Ramanathan")
        self.assertEqual(appt["patient_phone"], unique_phone)
        self.assertEqual(appt["patient_notes"], "Hypertension routine check")

        # Verify CRM contact was upserted
        crm = catalyst_store.find_one("crm_contacts", phone=unique_phone)
        self.assertIsNotNone(crm)
        self.assertEqual(crm["name"], "Kavitha Ramanathan")
        self.assertEqual(crm["source"], "patient_booking")

    def test_09_double_booking_protection(self):
        """Attempting to book the same slot must return HTTP 409 Conflict."""
        monday = self._next_monday()
        payload = {
            "hospital_slug": "canto-central",
            "branch_slug": "indiranagar",
            "speciality_slug": "cardiology",
            "doctor_slug": "dr-rohit-menon",
            "appointment_date": monday,
            "start_time": "10:30",
            "end_time": "10:50",
            "patient_name": "Patient Alpha",
            "patient_phone": "+91 98888 11111",
        }

        # First booking succeeds
        res1 = self.client.post("/api/catalyst/public/flow/book", json=payload)
        self.assertEqual(res1.status_code, 201)

        # Second booking with same slot must fail with 409
        res2 = self.client.post("/api/catalyst/public/flow/book", json=payload)
        self.assertEqual(res2.status_code, 409)
        self.assertIn("booked", res2.json().get("detail", "").lower())


if __name__ == "__main__":
    unittest.main()
