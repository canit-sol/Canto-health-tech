"""
Tests for canonical 'booked' appointment status:
- catalyst_schema.py default status ('booked')
- Catalyst Data Store default 'booked' insertion, lifecycle status preservation, child records, and atomic slot locks
- Patient flow & authenticated booking endpoints + slot-lock + status transition guards
"""

import os
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "booked-status-test-master-key-32chars!")

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
for _p in (str(BACKEND_DIR), str(ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from fastapi.testclient import TestClient

from auth import create_user_session, reset_rate_limit_stores
from catalyst_schema import CATALYST_TABLE_SCHEMAS
from catalyst_store import CatalystDuplicateError, catalyst_store
from catalyst_stratus import catalyst_stratus
from main import app
from routers.patient_flow import reset_booking_rate_limits


class TestCanonicalBookedStatus(unittest.TestCase):
    def setUp(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)
        catalyst_store.reset_test_store()
        catalyst_stratus.reset_test_stratus()
        reset_rate_limit_stores()
        reset_booking_rate_limits()

        now_iso = datetime.now(timezone.utc).isoformat()
        for rid in ("super_admin", "hospital_admin", "branch_admin", "doctor", "patient"):
            catalyst_store.insert("roles", {"id": rid, "role_name": rid.replace("_", " ").title(), "description": rid})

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
        catalyst_store.insert(
            "users",
            {
                "id": "usr-sa-bk",
                "role_id": "super_admin",
                "email": "sa@bk.test",
                "first_name": "SA",
                "last_name": "User",
                "phone": "+91 90000 00001",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-sa-bk",
                "user_id": "usr-sa-bk",
                "role_id": "super_admin",
                "granted_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-bk",
                "name": "Booked Clinic",
                "legal_name": "Booked Pvt Ltd",
                "license_number": "LIC-BK-1",
                "slug": "booked-clinic",
                "quote": "Care Quote",
                "contact_email": "bk@clinic.test",
                "contact_phone": "+91 80 1234 5678",
                "city": "Bengaluru",
                "state": "KA",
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
                "id": "br-bk",
                "hospital_id": "hosp-bk",
                "name": "Jayanagar Branch",
                "code": "BK-JAY",
                "address_line1": "14th Main",
                "city": "Bengaluru",
                "state": "KA",
                "postal_code": "560041",
                "timezone": "Asia/Kolkata",
                "phone": "+91 80 1234 5679",
                "email": "jay@clinic.test",
                "is_active": True,
                "created_at": now_iso,
                "slug": "jayanagar",
            },
        )
        catalyst_store.insert(
            "departments",
            {
                "id": "dept-bk",
                "name": "Cardiology",
                "code": "BK-CARD",
                "is_active": True,
                "hospital_id": "hosp-bk",
            },
        )
        catalyst_store.insert(
            "branch_departments",
            {
                "id": "bd-bk",
                "branch_id": "br-bk",
                "department_id": "dept-bk",
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "hospital_specialities",
            {
                "id": "hs-bk-1",
                "hospital_id": "hosp-bk",
                "speciality_id": "spec-1",
                "name": "Cardiology",
                "slug": "cardiology",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "users",
            {
                "id": "doc-bk",
                "role_id": "doctor",
                "email": "doc@bk.test",
                "first_name": "Ramesh",
                "last_name": "Babu",
                "phone": "+91 98000 44444",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctors",
            {
                "id": "doc-bk",
                "user_id": "doc-bk",
                "hospital_id": "hosp-bk",
                "medical_license_number": "KMC-BK-1",
                "qualification": "MBBS, DM",
                "experience_years": 12,
                "consultation_fee": 1000.0,
                "is_verified": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospital_doctor_slugs",
            {
                "id": "hds-bk",
                "hospital_id": "hosp-bk",
                "doctor_id": "doc-bk",
                "slug": "dr-ramesh-babu",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": "da-bk",
                "doctor_id": "doc-bk",
                "branch_department_id": "bd-bk",
                "speciality_id": "spec-1",
                "consultation_fee": 1000.0,
                "consultation_mode": "in_person",
                "start_date": "2026-01-01",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "schedule_rules",
            {
                "id": "sr-bk",
                "doctor_assignment_id": "da-bk",
                "day_of_week": 1,
                "session_type": "morning",
                "start_time": "09:00",
                "end_time": "17:00",
                "slot_duration_minutes": 20,
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "appointment_slots",
            {
                "id": "slot-bk-1",
                "doctor_assignment_id": "da-bk",
                "slot_date": "2026-12-07",
                "start_time": "11:00",
                "end_time": "11:20",
                "start_timestamp_utc": "2026-12-07T05:30:00Z",
                "end_timestamp_utc": "2026-12-07T05:50:00Z",
                "status": "available",
                "created_at": now_iso,
            },
        )

        self.sa_token = create_user_session("usr-sa-bk")
        self.client = TestClient(app)

    def test_01_catalyst_schema_uses_booked_default(self):
        status_col = next(c for c in CATALYST_TABLE_SCHEMAS["appointments"]["columns"] if c["name"] == "status")
        self.assertEqual(status_col["default"], "booked")

    def test_02_catalyst_booked_default_status_transitions_and_slot_locks(self):
        """Catalyst Data Store defaults new appointments to 'booked', preserves statuses/children, and enforces slot locks."""
        now_iso = datetime.now(timezone.utc).isoformat()
        # Inserting an appointment without explicit status applies canonical default 'booked'
        default_appt = catalyst_store.insert(
            "appointments",
            {
                "id": "a-default",
                "booking_reference": "REF-DEF-1",
                "patient_id": "guest",
                "doctor_id": "doc-bk",
                "hospital_id": "hosp-bk",
                "branch_id": "br-bk",
                "doctor_assignment_id": "da-bk",
                "appointment_date": "2026-12-14",
                "start_time": "09:00",
                "end_time": "09:20",
                "consultation_fee": 1000.0,
                "chief_complaint": "Fever",
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        self.assertEqual(default_appt["status"], "booked")

        # Linked child notification is preserved across status transitions
        catalyst_store.insert(
            "whatsapp_notifications",
            {
                "id": "wn-bk-1",
                "appointment_id": "a-default",
                "patient_id": "pat-1",
                "patient_phone": "+91 98000 00001",
                "template_id": "booking_confirmed",
                "template_params": "{}",
                "simulated_message_id": "sim-bk-1",
                "status": "delivered",
                "attempt_count": 1,
                "created_at": now_iso,
            },
        )

        # Distinct lifecycle statuses are stored cleanly
        for aid, ref, st_time, st_val in (
            ("a-comp", "REF-COMP-2", "09:20", "completed"),
            ("a-canc", "REF-CANC-3", "09:40", "cancelled"),
            ("a-nosh", "REF-NOSH-4", "10:00", "no_show"),
        ):
            catalyst_store.insert(
                "appointments",
                {
                    "id": aid,
                    "booking_reference": ref,
                    "patient_id": "guest",
                    "doctor_id": "doc-bk",
                    "hospital_id": "hosp-bk",
                    "branch_id": "br-bk",
                    "doctor_assignment_id": "da-bk",
                    "appointment_date": "2026-12-14",
                    "start_time": st_time,
                    "end_time": "10:20",
                    "consultation_fee": 1000.0,
                    "status": st_val,
                    "chief_complaint": "Checkup",
                    "created_at": now_iso,
                    "updated_at": now_iso,
                },
            )

        statuses = {r["id"]: r["status"] for r in catalyst_store.list_all("appointments")}
        self.assertEqual(statuses["a-default"], "booked")
        self.assertEqual(statuses["a-comp"], "completed")
        self.assertEqual(statuses["a-canc"], "cancelled")
        self.assertEqual(statuses["a-nosh"], "no_show")

        # Valid status transition via API preserves child notification; invalid 'confirmed' rejected with 422
        sa_headers = {"Authorization": f"Bearer {self.sa_token}"}
        self.assertEqual(
            self.client.post("/api/appointments/a-default/status", headers=sa_headers, json={"status": "confirmed"}).status_code,
            422,
        )
        self.assertEqual(
            self.client.post("/api/appointments/a-default/status", headers=sa_headers, json={"status": "in_consultation"}).status_code,
            200,
        )
        self.assertEqual(catalyst_store.find_one("appointments", id="a-default")["status"], "in_consultation")
        self.assertEqual(len(catalyst_store.select("whatsapp_notifications", where={"appointment_id": "a-default"})), 1)

        # Atomic Catalyst slot lock rejects duplicate reservation and allows re-acquisition after release
        lock_key = "da-bk_2026-12-14_09:00"
        catalyst_store.acquire_slot_lock(lock_key, "res-tok-1", "a-default")
        with self.assertRaises(CatalystDuplicateError):
            catalyst_store.acquire_slot_lock(lock_key, "res-tok-2", "a-other")
        self.assertTrue(catalyst_store.release_slot_lock(lock_key))
        catalyst_store.acquire_slot_lock(lock_key, "res-tok-3", "a-rebook")
        self.assertIsNotNone(catalyst_store.find_one("slot_reservations", slot_rowid=lock_key))

    def test_03_booking_endpoints_create_booked_status_and_enforce_slot_locks(self):
        # 1. Public patient booking returns status 'booked'
        r_pub = self.client.post("/api/catalyst/public/flow/book", json={
            "hospital_slug": "booked-clinic",
            "branch_slug": "jayanagar",
            "speciality_slug": "cardiology",
            "doctor_slug": "dr-ramesh-babu",
            "appointment_date": "2026-12-07",
            "start_time": "09:00",
            "end_time": "09:20",
            "patient_first_name": "Asha",
            "patient_last_name": "K",
            "patient_age": 31,
            "patient_gender": "Female",
            "patient_phone": "9876543210",
        })
        self.assertEqual(r_pub.status_code, 201)
        self.assertEqual(r_pub.json()["status"], "booked")
        appt_id = r_pub.json()["appointment_id"]

        # 2. Double booking same slot is blocked with 409
        r_dup = self.client.post("/api/catalyst/public/flow/book", json={
            "hospital_slug": "booked-clinic",
            "branch_slug": "jayanagar",
            "speciality_slug": "cardiology",
            "doctor_slug": "dr-ramesh-babu",
            "appointment_date": "2026-12-07",
            "start_time": "09:00",
            "end_time": "09:20",
            "patient_first_name": "Ravi",
            "patient_last_name": "K",
            "patient_age": 32,
            "patient_gender": "Male",
            "patient_phone": "9876543211",
        })
        self.assertEqual(r_dup.status_code, 409)

        # 3. Authenticated /api/appointments/book also writes 'booked'
        sa_headers = {"Authorization": f"Bearer {self.sa_token}"}
        r_staff = self.client.post("/api/appointments/book", headers=sa_headers, json={
            "slot_id": "slot-bk-1",
            "chief_complaint": "Routine ECG",
            "consultation_type": "in_person",
        })
        self.assertEqual(r_staff.status_code, 200)
        self.assertEqual(r_staff.json()["appointment"]["status"], "booked")

        # 4. Status transition rejects 'confirmed' (422) and accepts 'booked' / 'completed'
        self.assertEqual(
            self.client.post(f"/api/appointments/{appt_id}/status", headers=sa_headers, json={"status": "confirmed"}).status_code,
            422,
        )
        self.assertEqual(
            self.client.post(f"/api/appointments/{appt_id}/status", headers=sa_headers, json={"status": "completed"}).status_code,
            200,
        )


if __name__ == "__main__":
    unittest.main()
