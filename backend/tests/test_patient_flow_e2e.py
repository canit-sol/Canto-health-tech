"""
End-to-end automated verification test suite for CANTO Patient-Facing Slug Flow.
Tests all requirements specified by the user.
"""

import os
import shutil
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from fastapi.testclient import TestClient

TEST_DB_PATH = Path(__file__).resolve().parent / "test_canto.db"
os.environ["CANTO_DB_PATH"] = str(TEST_DB_PATH)

from backend.main import app
from backend.database import get_db, init_db

class TestPatientFlowE2E(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        os.environ["CANTO_DB_PATH"] = str(TEST_DB_PATH)
        # Ensure clean test DB
        for p in [TEST_DB_PATH, Path(str(TEST_DB_PATH) + "-wal"), Path(str(TEST_DB_PATH) + "-shm")]:
            if p.exists():
                try:
                    p.unlink()
                except Exception:
                    pass

        init_db()

        # Seed isolated test fixtures
        now_iso = datetime.now(timezone.utc).isoformat()
        with get_db(immediate=True) as conn:
            # 0. Super admin profile and role
            conn.execute("""
                INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at)
                VALUES ('usr-test-super-admin', 'testadmin@canto.test', 'Test', 'Admin', '+91 99999 00000', ?, ?)
            """, (now_iso, now_iso))
            conn.execute("""
                INSERT INTO user_roles (id, user_id, role_id, granted_at)
                VALUES ('ur-test-sa', 'usr-test-super-admin', 'super_admin', ?)
            """, (now_iso,))

            # 1. Hospital
            conn.execute("""
                INSERT INTO hospitals (
                    id, name, legal_name, license_number, slug, tagline, description,
                    contact_email, contact_phone, city, state, postal_code, timezone,
                    is_published, is_active, created_at, updated_at
                ) VALUES (
                    'hosp-1', 'Canto Central Test Hospital', 'Canto Central Health Ltd', 'LIC-CANTO-001',
                    'canto-central', 'Leading Care', 'Test hospital description',
                    'admin@canto.test', '+91 99999 11111', 'Bangalore', 'Karnataka', '560038',
                    'Asia/Kolkata', 1, 1, ?, ?
                )
            """, (now_iso, now_iso))

            # 2. Branch
            conn.execute("""
                INSERT INTO branches (
                    id, hospital_id, name, code, address_line1, city, state, postal_code,
                    timezone, phone, email, is_active, created_at, slug
                ) VALUES (
                    'br-1', 'hosp-1', 'Indiranagar', 'INDIRANAGAR', '12th Main Indiranagar',
                    'Bangalore', 'Karnataka', '560038', 'Asia/Kolkata', '+91 99999 22222',
                    'indiranagar@canto.test', 1, ?, 'indiranagar'
                )
            """, (now_iso,))

            # 3. Department & Branch Department
            conn.execute("""
                INSERT INTO departments (id, name, code, description, is_active, hospital_id)
                VALUES ('dept-1', 'Cardiology Department', 'CARDIO', 'Heart Care', 1, 'hosp-1')
            """)
            conn.execute("""
                INSERT INTO branch_departments (id, branch_id, department_id, is_active)
                VALUES ('bd-1', 'br-1', 'dept-1', 1)
            """)
            conn.execute("""
                INSERT INTO hospital_specialities (id, hospital_id, speciality_id, name, slug, is_active, created_at)
                VALUES ('hs-1', 'hosp-1', 'spec-1', 'Cardiology', 'cardiology', 1, ?)
            """, (now_iso,))

            # 4. Doctor Profile & Doctor
            conn.execute("""
                INSERT OR IGNORE INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at)
                VALUES ('doc-2', 'rohit@test.com', 'Dr. Rohit', 'Menon', '+91 99999 88888', ?, ?)
            """, (now_iso, now_iso))
            conn.execute("""
                INSERT INTO doctors (
                    id, medical_license_number, qualification, experience_years, bio,
                    consultation_fee, is_verified, created_at
                ) VALUES (
                    'doc-2', 'LIC-ROHIT-001', 'MBBS, MD, DM (Cardiology)', 15,
                    'Senior Cardiologist with 15+ years experience.', 800.0, 1, ?
                )
            """, (now_iso,))

            # 5. Doctor hospital slug
            conn.execute("""
                INSERT INTO hospital_doctor_slugs (id, hospital_id, doctor_id, slug, created_at)
                VALUES ('hds-1', 'hosp-1', 'doc-2', 'dr-rohit-menon', ?)
            """, (now_iso,))

            # 6. Doctor assignment to branch department and cardiology speciality
            conn.execute("""
                INSERT INTO doctor_assignments (
                    id, doctor_id, branch_department_id, speciality_id, consultation_fee,
                    consultation_mode, start_date, is_active, created_at
                ) VALUES (
                    'da-1', 'doc-2', 'bd-1', 'spec-1', 800.0,
                    'both', '2026-01-01', 1, ?
                )
            """, (now_iso,))

            # 7. Doctor schedule rule (day_of_week=1 is Monday for 2026-12-07)
            conn.execute("""
                INSERT INTO schedule_rules (
                    id, doctor_assignment_id, day_of_week, session_type, start_time,
                    end_time, slot_duration_minutes, is_active
                ) VALUES (
                    'sr-1', 'da-1', 1, 'morning', '09:00', '17:00', 20, 1
                )
            """)

        from backend.auth import create_user_session
        cls.client = TestClient(app)
        cls.admin_token = create_user_session("usr-test-super-admin")

    @classmethod
    def tearDownClass(cls):
        # Clean up test DB
        for p in [TEST_DB_PATH, Path(str(TEST_DB_PATH) + "-wal"), Path(str(TEST_DB_PATH) + "-shm")]:
            if p.exists():
                try:
                    p.unlink()
                except Exception:
                    pass

    def setUp(self):
        os.environ["CANTO_DB_PATH"] = str(TEST_DB_PATH)
        from backend.auth import reset_rate_limit_stores
        from backend.routers.patient_flow import reset_booking_rate_limits
        reset_rate_limit_stores()
        reset_booking_rate_limits()

    def test_01_reserved_slug_resolution(self):
        """Reserved slugs from DB table must return type: 'reserved'."""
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
            "new_slug": "dr-rohit-v1"
        })
        self.assertEqual(res1.status_code, 200)

        # 2. Update doc-2 in hosp-1 from dr-rohit-v1 to dr-rohit-v2
        res2 = self.client.post("/api/catalyst/public/flow/admin/update-slug", headers=headers, json={
            "entity_type": "doctor",
            "entity_id": "doc-2",
            "hospital_id": "hosp-1",
            "new_slug": "dr-rohit-v2"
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
            "new_slug": "dr-rohit-menon"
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
            "patient_notes": "Hypertension routine check"
        }

        res = self.client.post("/api/catalyst/public/flow/book", json=payload)
        self.assertEqual(res.status_code, 201)
        data = res.json()
        self.assertTrue(data.get("success"))
        self.assertTrue(data.get("digital_token").startswith("TK-"))
        self.assertEqual(data.get("patient_name"), "Kavitha Ramanathan")

        # Verify in SQLite database directly
        with get_db() as conn:
            appt = conn.execute("SELECT * FROM appointments WHERE id = ?", (data["appointment_id"],)).fetchone()
            self.assertIsNotNone(appt)
            self.assertEqual(appt["patient_name"], "Kavitha Ramanathan")
            self.assertEqual(appt["patient_phone"], unique_phone)
            self.assertEqual(appt["patient_notes"], "Hypertension routine check")

            # Verify CRM contact was upserted
            crm = conn.execute("SELECT * FROM crm_contacts WHERE phone = ?", (unique_phone,)).fetchone()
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
            "patient_phone": "+91 98888 11111"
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
