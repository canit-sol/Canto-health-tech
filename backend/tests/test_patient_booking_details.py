"""
Tests for structured patient booking details, schema updates, server-side
validation, CRM name preservation, conditional WhatsApp notifications, and
doctor next-available slot computation without placeholder fallbacks.
"""

import os
import unittest
from datetime import datetime, timezone
from pathlib import Path
from fastapi.testclient import TestClient

TEST_DB_PATH = Path(__file__).resolve().parent / "test_canto_details.db"
os.environ["CANTO_DB_PATH"] = str(TEST_DB_PATH)

from backend.main import app
from backend.database import get_db, init_db
from backend.catalyst_schema import CATALYST_TABLE_SCHEMAS


class TestPatientBookingDetails(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        os.environ["CANTO_DB_PATH"] = str(TEST_DB_PATH)
        for p in [TEST_DB_PATH, Path(str(TEST_DB_PATH) + "-wal"), Path(str(TEST_DB_PATH) + "-shm")]:
            if p.exists():
                try:
                    p.unlink()
                except Exception:
                    pass

        init_db()
        now_iso = datetime.now(timezone.utc).isoformat()
        with get_db(immediate=True) as conn:
            conn.execute(
                """
                INSERT INTO hospitals (
                    id, name, legal_name, license_number, slug, tagline, description,
                    contact_email, contact_phone, city, state, postal_code, timezone,
                    is_published, is_active, created_at, updated_at
                ) VALUES (
                    'hosp-det-1', 'Test Care Hospital', 'Test Care Health Pvt Ltd', 'LIC-DET-001',
                    'test-care', 'Clinical Excellence', 'Details test hospital',
                    'care@test.com', '+91 98000 00000', 'Bangalore', 'Karnataka', '560001',
                    'Asia/Kolkata', 1, 1, ?, ?
                )
                """,
                (now_iso, now_iso),
            )
            conn.execute(
                """
                INSERT INTO branches (
                    id, hospital_id, name, code, address_line1, city, state, postal_code,
                    timezone, phone, email, is_active, created_at, slug
                ) VALUES (
                    'br-det-1', 'hosp-det-1', 'Indiranagar', 'INDIRANAGAR', '42 100ft Road',
                    'Bangalore', 'Karnataka', '560038', 'Asia/Kolkata', '+91 98000 11111',
                    'branch@test.com', 1, ?, 'indiranagar'
                )
                """,
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO departments (id, name, code, description, is_active, hospital_id)
                VALUES ('dept-det-1', 'Cardiology', 'CARDIO', 'Heart Care', 1, 'hosp-det-1')
                """
            )
            conn.execute(
                """
                INSERT INTO branch_departments (id, branch_id, department_id, is_active)
                VALUES ('bd-det-1', 'br-det-1', 'dept-det-1', 1)
                """
            )
            conn.execute(
                """
                INSERT INTO hospital_specialities (id, hospital_id, speciality_id, name, slug, is_active, created_at)
                VALUES ('hs-det-1', 'hosp-det-1', 'spec-1', 'Cardiology', 'cardiology', 1, ?)
                """,
                (now_iso,),
            )
            # Doctor 1: complete profile + weekly schedule across all days so next_available always resolves
            conn.execute(
                """
                INSERT OR IGNORE INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at)
                VALUES ('doc-det-1', 'ananya@test.com', 'Ananya', 'Rao', '+91 98000 22222', ?, ?)
                """,
                (now_iso, now_iso),
            )
            conn.execute(
                """
                INSERT INTO doctors (
                    id, medical_license_number, qualification, experience_years, bio,
                    consultation_fee, is_verified, created_at
                ) VALUES (
                    'doc-det-1', 'LIC-ANANYA-1', 'MBBS, DM (Cardiology)', 12,
                    'Interventional cardiologist focused on preventive cardiac care.', 950.0, 1, ?
                )
                """,
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO hospital_doctor_slugs (id, hospital_id, doctor_id, slug, created_at)
                VALUES ('hds-det-1', 'hosp-det-1', 'doc-det-1', 'dr-ananya-rao', ?)
                """,
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO doctor_assignments (
                    id, doctor_id, branch_department_id, speciality_id, consultation_fee,
                    consultation_mode, start_date, is_active, created_at
                ) VALUES (
                    'da-det-1', 'doc-det-1', 'bd-det-1', 'spec-1', 950.0,
                    'in_person', '2026-01-01', 1, ?
                )
                """,
                (now_iso,),
            )
            for dow in range(7):
                conn.execute(
                    """
                    INSERT INTO schedule_rules (
                        id, doctor_assignment_id, day_of_week, session_type, start_time,
                        end_time, slot_duration_minutes, is_active
                    ) VALUES (?, 'da-det-1', ?, 'morning', '09:00', '17:00', 30, 1)
                    """,
                    (f"sr-det-{dow}", dow),
                )

            # Doctor 2: minimal metadata (no qualification, no bio, no schedule rules)
            conn.execute(
                """
                INSERT OR IGNORE INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at)
                VALUES ('doc-det-2', 'vikram@test.com', 'Vikram', 'Seth', '+91 98000 33333', ?, ?)
                """,
                (now_iso, now_iso),
            )
            conn.execute(
                """
                INSERT INTO doctors (
                    id, medical_license_number, qualification, experience_years, bio,
                    consultation_fee, is_verified, created_at
                ) VALUES (
                    'doc-det-2', 'LIC-VIKRAM-2', '', 0, NULL, 700.0, 1, ?
                )
                """,
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO hospital_doctor_slugs (id, hospital_id, doctor_id, slug, created_at)
                VALUES ('hds-det-2', 'hosp-det-1', 'doc-det-2', 'dr-vikram-seth', ?)
                """,
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO doctor_assignments (
                    id, doctor_id, branch_department_id, speciality_id, consultation_fee,
                    consultation_mode, start_date, is_active, created_at
                ) VALUES (
                    'da-det-2', 'doc-det-2', 'bd-det-1', 'spec-1', 700.0,
                    'in_person', '2026-01-01', 1, ?
                )
                """,
                (now_iso,),
            )

        cls.client = TestClient(app)

    @classmethod
    def tearDownClass(cls):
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

    def test_01_schema_columns_present_in_sqlite_and_catalyst(self):
        expected_cols = {
            "patient_first_name",
            "patient_last_name",
            "patient_age",
            "patient_gender",
            "patient_city",
            "patient_pin_code",
            "whatsapp_consent",
            "whatsapp_consent_at",
            "booking_for_self",
        }
        with get_db() as conn:
            sqlite_cols = {
                r["name"] for r in conn.execute("PRAGMA table_info(appointments);").fetchall()
            }
        self.assertTrue(expected_cols.issubset(sqlite_cols))

        catalyst_cols = {c["name"] for c in CATALYST_TABLE_SCHEMAS["appointments"]["columns"]}
        self.assertTrue(expected_cols.issubset(catalyst_cols))

    def test_02_doctor_listing_returns_next_available_and_no_placeholders(self):
        res = self.client.get(
            "/api/catalyst/public/flow/test-care/branches/indiranagar/specialities/cardiology/doctors"
        )
        self.assertEqual(res.status_code, 200)
        docs = res.json()["doctors"]
        by_slug = {d["doctor_slug"]: d for d in docs}

        ananya = by_slug["dr-ananya-rao"]
        self.assertIsNone(ananya["designation"])
        self.assertEqual(ananya["branch_name"], "Indiranagar")
        self.assertEqual(ananya["branch_address"], "42 100ft Road, Bangalore")
        self.assertEqual(ananya["speciality_name"], "Cardiology")
        self.assertEqual(ananya["slot_duration_minutes"], 30)
        self.assertIsNotNone(ananya["next_available"])
        self.assertIn("label", ananya["next_available"])

        vikram = by_slug["dr-vikram-seth"]
        self.assertIsNone(vikram["designation"])
        self.assertFalse(vikram["qualification"])
        self.assertIsNone(vikram["bio"])
        self.assertIsNone(vikram["slot_duration_minutes"])
        self.assertIsNone(vikram["next_available"])

    def test_03_structured_booking_whatsapp_consent_and_crm_non_overwrite(self):
        # First booking for self WITH WhatsApp consent checked
        payload1 = {
            "hospital_slug": "test-care",
            "branch_slug": "indiranagar",
            "speciality_slug": "cardiology",
            "doctor_slug": "dr-ananya-rao",
            "appointment_date": "2026-12-10",
            "start_time": "10:00",
            "end_time": "10:30",
            "booking_for_self": True,
            "patient_first_name": "Meera",
            "patient_last_name": "Nair",
            "patient_age": 34,
            "patient_gender": "Female",
            "patient_phone": "+91 9845011223",
            "patient_email": "meera@example.com",
            "patient_notes": "<script>alert(1)</script>Mild chest tightness <b>2 days</b>",
            "patient_city": "Bengaluru",
            "patient_pin_code": "560038",
            "whatsapp_consent": True,
        }
        res1 = self.client.post("/api/catalyst/public/flow/book", json=payload1)
        self.assertEqual(res1.status_code, 201, res1.text)
        data1 = res1.json()
        self.assertTrue(data1["whatsapp_consent"])
        self.assertTrue(data1["whatsapp_sent"])
        self.assertEqual(data1["patient_age"], 34)

        with get_db() as conn:
            appt1 = conn.execute("SELECT * FROM appointments WHERE id = ?", (data1["appointment_id"],)).fetchone()
            self.assertEqual(appt1["patient_first_name"], "Meera")
            self.assertEqual(appt1["patient_last_name"], "Nair")
            self.assertEqual(appt1["patient_name"], "Meera Nair")
            self.assertEqual(appt1["patient_age"], 34)
            self.assertEqual(appt1["patient_gender"], "Female")
            self.assertEqual(appt1["patient_city"], "Bengaluru")
            self.assertEqual(appt1["patient_pin_code"], "560038")
            self.assertEqual(appt1["booking_for_self"], 1)
            self.assertEqual(appt1["whatsapp_consent"], 1)
            self.assertIsNotNone(appt1["whatsapp_consent_at"])
            self.assertNotIn("<script>", appt1["patient_notes"])
            self.assertNotIn("<b>", appt1["patient_notes"])

            notif1 = conn.execute(
                "SELECT * FROM whatsapp_notifications WHERE appointment_id = ?",
                (data1["appointment_id"],),
            ).fetchall()
            self.assertEqual(len(notif1), 1)

        # Second booking with SAME phone number for another family member, WhatsApp UNCHECKED
        payload2 = {
            "hospital_slug": "test-care",
            "branch_slug": "indiranagar",
            "speciality_slug": "cardiology",
            "doctor_slug": "dr-ananya-rao",
            "appointment_date": "2026-12-10",
            "start_time": "10:30",
            "end_time": "11:00",
            "booking_for_self": False,
            "patient_first_name": "Raghav",
            "patient_last_name": "Nair",
            "patient_age": 68,
            "patient_gender": "Male",
            "patient_phone": "+91 9845011223",
            "whatsapp_consent": False,
        }
        res2 = self.client.post("/api/catalyst/public/flow/book", json=payload2)
        self.assertEqual(res2.status_code, 201, res2.text)
        data2 = res2.json()
        self.assertFalse(data2["whatsapp_consent"])
        self.assertFalse(data2["whatsapp_sent"])

        with get_db() as conn:
            appt2 = conn.execute("SELECT * FROM appointments WHERE id = ?", (data2["appointment_id"],)).fetchone()
            self.assertEqual(appt2["patient_name"], "Raghav Nair")
            self.assertEqual(appt2["patient_age"], 68)
            self.assertEqual(appt2["booking_for_self"], 0)
            self.assertEqual(appt2["whatsapp_consent"], 0)
            self.assertIsNone(appt2["whatsapp_consent_at"])

            # WhatsApp must NOT be queued when consent is unchecked
            notif2 = conn.execute(
                "SELECT * FROM whatsapp_notifications WHERE appointment_id = ?",
                (data2["appointment_id"],),
            ).fetchall()
            self.assertEqual(len(notif2), 0)

            # CRM contact keyed by (hospital_id, phone) must retain original Meera Nair name
            crm = conn.execute(
                "SELECT * FROM crm_contacts WHERE hospital_id = 'hosp-det-1' AND phone = ?",
                ("+91 9845011223",),
            ).fetchone()
            self.assertEqual(crm["name"], "Meera Nair")
            self.assertEqual(crm["booking_count"], 2)

    def test_04_server_side_validation_rejects_invalid_fields(self):
        base = {
            "hospital_slug": "test-care",
            "branch_slug": "indiranagar",
            "speciality_slug": "cardiology",
            "doctor_slug": "dr-ananya-rao",
            "appointment_date": "2026-12-11",
            "start_time": "11:00",
            "end_time": "11:30",
            "booking_for_self": True,
            "patient_first_name": "Arjun",
            "patient_last_name": "Verma",
            "patient_age": 30,
            "patient_gender": "Male",
            "patient_phone": "+91 9876543210",
            "whatsapp_consent": False,
        }

        invalid_cases = [
            {**base, "patient_age": -1},
            {**base, "patient_age": 121},
            {**base, "patient_gender": "Invalid"},
            {**base, "patient_phone": "+91 5123456789"},
            {**base, "patient_phone": "+91 98765"},
            {**base, "patient_email": "not-an-email"},
            {**base, "patient_pin_code": "56003"},
            {**base, "patient_notes": "a" * 301},
        ]

        for idx, bad_payload in enumerate(invalid_cases):
            res = self.client.post("/api/catalyst/public/flow/book", json=bad_payload)
            self.assertEqual(res.status_code, 422, f"Case {idx} should fail 422, got {res.status_code}: {res.text}")


if __name__ == "__main__":
    unittest.main()
