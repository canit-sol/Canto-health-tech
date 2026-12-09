"""
Tests for structured patient booking details, Catalyst schema columns, server-side
validation, CRM name preservation, conditional WhatsApp notifications, and
doctor next-available slot computation without placeholder fallbacks.
"""

import os
import sys
import unittest
from datetime import datetime, timezone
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

from auth import reset_rate_limit_stores
from catalyst_schema import CATALYST_TABLE_SCHEMAS
from catalyst_store import catalyst_store
from catalyst_stratus import catalyst_stratus
from main import app
from routers.patient_flow import reset_booking_rate_limits
from slug_utils import RESERVED_SLUGS


class TestPatientBookingDetails(unittest.TestCase):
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

        now_iso = datetime.now(timezone.utc).isoformat()
        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-det-1",
                "name": "Test Care Hospital",
                "legal_name": "Test Care Health Pvt Ltd",
                "license_number": "LIC-DET-001",
                "slug": "test-care",
                "tagline": "Clinical Excellence",
                "description": "Details test hospital",
                "contact_email": "care@test.com",
                "contact_phone": "+91 98000 00000",
                "city": "Bangalore",
                "state": "Karnataka",
                "postal_code": "560001",
                "timezone": "Asia/Kolkata",
                "is_published": True,
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "branches",
            {
                "id": "br-det-1",
                "hospital_id": "hosp-det-1",
                "name": "Indiranagar",
                "code": "INDIRANAGAR",
                "address_line1": "42 100ft Road",
                "city": "Bangalore",
                "state": "Karnataka",
                "postal_code": "560038",
                "timezone": "Asia/Kolkata",
                "phone": "+91 98000 11111",
                "email": "branch@test.com",
                "is_active": True,
                "created_at": now_iso,
                "slug": "indiranagar",
            },
        )
        catalyst_store.insert(
            "departments",
            {
                "id": "dept-det-1",
                "name": "Cardiology",
                "code": "CARDIO",
                "description": "Heart Care",
                "is_active": True,
                "hospital_id": "hosp-det-1",
            },
        )
        catalyst_store.insert(
            "branch_departments",
            {
                "id": "bd-det-1",
                "branch_id": "br-det-1",
                "department_id": "dept-det-1",
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "hospital_specialities",
            {
                "id": "hs-det-1",
                "hospital_id": "hosp-det-1",
                "speciality_id": "spec-1",
                "name": "Cardiology",
                "slug": "cardiology",
                "is_active": True,
                "created_at": now_iso,
            },
        )

        # Doctor 1: complete profile + weekly schedule across all days so next_available always resolves
        catalyst_store.insert(
            "users",
            {
                "id": "doc-det-1",
                "role_id": "doctor",
                "email": "ananya@test.com",
                "first_name": "Ananya",
                "last_name": "Rao",
                "phone": "+91 98000 22222",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctors",
            {
                "id": "doc-det-1",
                "user_id": "doc-det-1",
                "hospital_id": "hosp-det-1",
                "medical_license_number": "LIC-ANANYA-1",
                "qualification": "MBBS, DM (Cardiology)",
                "experience_years": 12,
                "bio": "Interventional cardiologist focused on preventive cardiac care.",
                "consultation_fee": 950.0,
                "is_verified": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospital_doctor_slugs",
            {
                "id": "hds-det-1",
                "hospital_id": "hosp-det-1",
                "doctor_id": "doc-det-1",
                "slug": "dr-ananya-rao",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": "da-det-1",
                "doctor_id": "doc-det-1",
                "branch_department_id": "bd-det-1",
                "speciality_id": "spec-1",
                "consultation_fee": 950.0,
                "consultation_mode": "in_person",
                "start_date": "2026-01-01",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        for dow in range(7):
            catalyst_store.insert(
                "schedule_rules",
                {
                    "id": f"sr-det-{dow}",
                    "doctor_assignment_id": "da-det-1",
                    "day_of_week": dow,
                    "session_type": "morning",
                    "start_time": "09:00",
                    "end_time": "17:00",
                    "slot_duration_minutes": 30,
                    "is_active": True,
                },
            )

        # Doctor 2: minimal metadata (no qualification, no bio, no schedule rules)
        catalyst_store.insert(
            "users",
            {
                "id": "doc-det-2",
                "role_id": "doctor",
                "email": "vikram@test.com",
                "first_name": "Vikram",
                "last_name": "Seth",
                "phone": "+91 98000 33333",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctors",
            {
                "id": "doc-det-2",
                "user_id": "doc-det-2",
                "hospital_id": "hosp-det-1",
                "medical_license_number": "LIC-VIKRAM-2",
                "qualification": "",
                "experience_years": 0,
                "bio": None,
                "consultation_fee": 700.0,
                "is_verified": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospital_doctor_slugs",
            {
                "id": "hds-det-2",
                "hospital_id": "hosp-det-1",
                "doctor_id": "doc-det-2",
                "slug": "dr-vikram-seth",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": "da-det-2",
                "doctor_id": "doc-det-2",
                "branch_department_id": "bd-det-1",
                "speciality_id": "spec-1",
                "consultation_fee": 700.0,
                "consultation_mode": "in_person",
                "start_date": "2026-01-01",
                "is_active": True,
                "created_at": now_iso,
            },
        )

        cls.client = TestClient(app)

    def setUp(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)
        reset_rate_limit_stores()
        reset_booking_rate_limits()

    def test_01_schema_columns_present_in_catalyst(self):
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

        appt1 = catalyst_store.find_one("appointments", id=data1["appointment_id"])
        self.assertIsNotNone(appt1)
        self.assertEqual(appt1["patient_first_name"], "Meera")
        self.assertEqual(appt1["patient_last_name"], "Nair")
        self.assertEqual(appt1["patient_name"], "Meera Nair")
        self.assertEqual(appt1["patient_age"], 34)
        self.assertEqual(appt1["patient_gender"], "Female")
        self.assertEqual(appt1["patient_city"], "Bengaluru")
        self.assertEqual(appt1["patient_pin_code"], "560038")
        self.assertTrue(appt1["booking_for_self"])
        self.assertTrue(appt1["whatsapp_consent"])
        self.assertIsNotNone(appt1["whatsapp_consent_at"])
        self.assertNotIn("<script>", appt1["patient_notes"])
        self.assertNotIn("<b>", appt1["patient_notes"])

        notif1 = catalyst_store.select(
            "whatsapp_notifications",
            where={"appointment_id": data1["appointment_id"]},
        )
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

        appt2 = catalyst_store.find_one("appointments", id=data2["appointment_id"])
        self.assertIsNotNone(appt2)
        self.assertEqual(appt2["patient_name"], "Raghav Nair")
        self.assertEqual(appt2["patient_age"], 68)
        self.assertFalse(appt2["booking_for_self"])
        self.assertFalse(appt2["whatsapp_consent"])
        self.assertIsNone(appt2.get("whatsapp_consent_at"))

        # WhatsApp must NOT be queued when consent is unchecked
        notif2 = catalyst_store.select(
            "whatsapp_notifications",
            where={"appointment_id": data2["appointment_id"]},
        )
        self.assertEqual(len(notif2), 0)

        # CRM contact keyed by (hospital_id, phone) must retain original Meera Nair name
        crm = catalyst_store.find_one(
            "crm_contacts",
            hospital_id="hosp-det-1",
            phone="+91 9845011223",
        )
        self.assertIsNotNone(crm)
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
