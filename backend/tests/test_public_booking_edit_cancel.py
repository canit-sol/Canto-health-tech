"""
Automated tests for public appointment rescheduling (Edit Appointment) and cancellation
on the patient confirmation flow (/api/catalyst/public/flow/appointments/{ref}/reschedule & /cancel):
- Patient mobile number verification & HMAC manage_token verification (403 on mismatch)
- Atomic Catalyst slot lock swap on reschedule (old slot immediately freed, new slot locked)
- Double-booking prevention (409 Conflict when target slot is already booked)
- Digital queue token recalculation when rescheduling to a new date
- Cancellation status update, slot release, status history audit, and post-cancel guards
"""

import os
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "canto-isolated-test-master-key-min-32-chars!")
os.environ.setdefault("CANTO_CRON_SECRET", "canto-isolated-test-cron-secret-value")

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
for _p in (str(BACKEND_DIR), str(ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from fastapi.testclient import TestClient

from auth import reset_rate_limit_stores
from catalyst_store import catalyst_store
from catalyst_stratus import catalyst_stratus
from main import app
from routers.patient_flow import reset_booking_rate_limits


class TestPublicBookingEditAndCancel(unittest.TestCase):
    def setUp(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)

        catalyst_store.reset_test_store()
        catalyst_stratus.reset_test_stratus()
        reset_rate_limit_stores()
        reset_booking_rate_limits()

        self.client = TestClient(app)
        now_iso = datetime.now(timezone.utc).isoformat()
        ist_now = datetime.now(timezone(timedelta(hours=5, minutes=30))).date()
        self.day_a = (ist_now + timedelta(days=2)).strftime("%Y-%m-%d")
        self.day_b = (ist_now + timedelta(days=3)).strftime("%Y-%m-%d")

        for rid in ("super_admin", "hospital_admin", "doctor", "patient"):
            catalyst_store.insert(
                "roles",
                {"id": rid, "role_name": rid.replace("_", " ").title(), "description": rid},
            )

        catalyst_store.insert(
            "specialities",
            {
                "id": "spec-cardio",
                "name": "Cardiology",
                "slug": "cardiology",
                "icon_name": "Heart",
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-mc-1",
                "name": "RPS Care Hospital",
                "slug": "rps-mc",
                "city": "Chennai",
                "state": "Tamil Nadu",
                "timezone": "Asia/Kolkata",
                "is_published": True,
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "branches",
            {
                "id": "br-mc-1",
                "hospital_id": "hosp-mc-1",
                "name": "Main Campus",
                "code": "MAIN",
                "address_line1": "12 Anna Salai",
                "city": "Chennai",
                "state": "Tamil Nadu",
                "timezone": "Asia/Kolkata",
                "phone": "+91 98400 11111",
                "is_active": True,
                "slug": "main-campus",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "departments",
            {
                "id": "dept-mc-1",
                "name": "Cardiology",
                "code": "CARDIO",
                "hospital_id": "hosp-mc-1",
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "branch_departments",
            {
                "id": "bd-mc-1",
                "branch_id": "br-mc-1",
                "department_id": "dept-mc-1",
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "hospital_specialities",
            {
                "id": "hs-mc-1",
                "hospital_id": "hosp-mc-1",
                "speciality_id": "spec-cardio",
                "name": "Cardiology",
                "slug": "cardiology",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "users",
            {
                "id": "doc-mc-1",
                "role_id": "doctor",
                "email": "jaishree@rps.test",
                "first_name": "Jaishree",
                "last_name": "Baskaran",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctors",
            {
                "id": "doc-mc-1",
                "user_id": "doc-mc-1",
                "hospital_id": "hosp-mc-1",
                "speciality_id": "spec-cardio",
                "medical_license_number": "REG-MC-1001",
                "qualification": "MBBS, MD",
                "experience_years": 8,
                "consultation_fee": 900.0,
                "is_verified": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctor_specialities",
            {
                "id": "ds-mc-1",
                "doctor_id": "doc-mc-1",
                "hospital_id": "hosp-mc-1",
                "speciality_id": "spec-cardio",
                "is_primary": True,
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "hospital_doctor_slugs",
            {
                "id": "hds-mc-1",
                "hospital_id": "hosp-mc-1",
                "doctor_id": "doc-mc-1",
                "slug": "dr-jaishree",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": "da-mc-1",
                "doctor_id": "doc-mc-1",
                "branch_department_id": "bd-mc-1",
                "branch_id": "br-mc-1",
                "speciality_id": "spec-cardio",
                "consultation_fee": 900.0,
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
                    "id": f"sr-mc-{dow}",
                    "doctor_assignment_id": "da-mc-1",
                    "weekday": dow,
                    "day_of_week": dow,
                    "session": "morning",
                    "session_type": "morning",
                    "start_time": "09:00",
                    "end_time": "13:00",
                    "slot_duration": 20,
                    "slot_duration_minutes": 20,
                    "is_active": True,
                },
            )

    def _book(self, date_str: str, start_time: str, end_time: str, phone: str, first_name: str = "Jaishree"):
        res = self.client.post(
            "/api/catalyst/public/flow/book",
            json={
                "hospital_slug": "rps-mc",
                "branch_slug": "main-campus",
                "speciality_slug": "cardiology",
                "doctor_slug": "dr-jaishree",
                "appointment_date": date_str,
                "start_time": start_time,
                "end_time": end_time,
                "booking_for_self": True,
                "patient_first_name": first_name,
                "patient_last_name": "Patient",
                "patient_age": 24,
                "patient_gender": "Female",
                "patient_phone": phone,
                "whatsapp_consent": True,
            },
        )
        self.assertEqual(res.status_code, 201, res.text)
        return res.json()

    def test_01_reschedule_verification_slot_swap_and_conflict_guard(self):
        # Patient A books 10:00-10:20 on day_a -> TK-01
        receipt_a = self._book(self.day_a, "10:00", "10:20", "+91 9876543210", "Jaishree")
        ref_a = receipt_a["booking_reference"]
        tok_a = receipt_a["manage_token"]
        self.assertEqual(receipt_a["digital_token"], "TK-01")
        self.assertTrue(tok_a)

        # Patient B books 11:00-11:20 on day_b -> TK-01 on day_b
        receipt_b = self._book(self.day_b, "11:00", "11:20", "+91 9123456789", "Karthick")
        self.assertEqual(receipt_b["digital_token"], "TK-01")

        # 1. Unauthorized reschedule with wrong phone rejected with 403
        bad_phone = self.client.post(
            f"/api/catalyst/public/flow/appointments/{ref_a}/reschedule",
            json={
                "patient_phone": "9999999999",
                "appointment_date": self.day_a,
                "start_time": "10:20",
            },
        )
        self.assertEqual(bad_phone.status_code, 403, bad_phone.text)

        # 2. Tampered manage_token rejected with 403
        bad_token = self.client.post(
            f"/api/catalyst/public/flow/appointments/{ref_a}/reschedule",
            json={
                "patient_phone": "9876543210",
                "appointment_date": self.day_a,
                "start_time": "10:20",
                "manage_token": tok_a + "tampered",
            },
        )
        self.assertEqual(bad_token.status_code, 403, bad_token.text)

        # 3. Rescheduling into Patient B's already-booked slot on day_b returns 409 Conflict
        conflict = self.client.post(
            f"/api/catalyst/public/flow/appointments/{ref_a}/reschedule",
            json={
                "patient_phone": "9876543210",
                "appointment_date": self.day_b,
                "start_time": "11:00",
                "manage_token": tok_a,
            },
        )
        self.assertEqual(conflict.status_code, 409, conflict.text)

        # 4. Valid reschedule to 11:20 on day_b succeeds, updates token to TK-02, and frees 10:00 on day_a
        ok_resched = self.client.post(
            f"/api/catalyst/public/flow/appointments/{ref_a}/reschedule",
            json={
                "patient_phone": "+91 98765 43210",
                "appointment_date": self.day_b,
                "start_time": "11:20",
                "manage_token": tok_a,
            },
        )
        self.assertEqual(ok_resched.status_code, 200, ok_resched.text)
        updated = ok_resched.json()
        self.assertEqual(updated["appointment_date"], self.day_b)
        self.assertEqual(updated["start_time"], "11:20")
        self.assertEqual(updated["end_time"], "11:40")
        self.assertEqual(updated["digital_token"], "TK-02")

        # 5. Old slot (day_a 10:00) is now free and bookable by another patient!
        rebook_old = self._book(self.day_a, "10:00", "10:20", "+91 9345678901", "Meera")
        self.assertEqual(rebook_old["appointment_date"], self.day_a)

        # 6. New slot (day_b 11:20) is locked against double booking (409)
        dup_new = self.client.post(
            "/api/catalyst/public/flow/book",
            json={
                "hospital_slug": "rps-mc",
                "branch_slug": "main-campus",
                "speciality_slug": "cardiology",
                "doctor_slug": "dr-jaishree",
                "appointment_date": self.day_b,
                "start_time": "11:20",
                "end_time": "11:40",
                "booking_for_self": True,
                "patient_first_name": "Arun",
                "patient_last_name": "Kumar",
                "patient_age": 31,
                "patient_gender": "Male",
                "patient_phone": "+91 9456789012",
                "whatsapp_consent": False,
            },
        )
        self.assertEqual(dup_new.status_code, 409, dup_new.text)

    def test_02_cancel_verification_slot_release_and_post_cancel_guards(self):
        receipt = self._book(self.day_a, "09:20", "09:40", "+91 9765432109", "Divya")
        ref = receipt["booking_reference"]
        tok = receipt["manage_token"]

        # 1. Wrong phone rejected with 403
        wrong_phone = self.client.post(
            f"/api/catalyst/public/flow/appointments/{ref}/cancel",
            json={"patient_phone": "9000000001", "reason": "Unauthorized attempt"},
        )
        self.assertEqual(wrong_phone.status_code, 403, wrong_phone.text)

        # 2. Valid phone + confirmation cancels booking and releases slot lock
        ok_cancel = self.client.post(
            f"/api/catalyst/public/flow/appointments/{ref}/cancel",
            json={
                "patient_phone": "9765432109",
                "reason": "<b>Schedule</b> changed",
                "manage_token": tok,
            },
        )
        self.assertEqual(ok_cancel.status_code, 200, ok_cancel.text)
        data = ok_cancel.json()
        self.assertEqual(data["status"], "cancelled")
        self.assertEqual(data["cancellation_reason"], "Schedule changed")

        # Verify Data Store state & status history
        stored = catalyst_store.find_one("appointments", booking_reference=ref)
        self.assertEqual(stored["status"], "cancelled")
        history = catalyst_store.select("appointment_status_history", where={"appointment_id": stored["id"]})
        self.assertEqual(len(history), 1)
        self.assertEqual(history[0]["new_status"], "cancelled")

        # 3. Double cancel and post-cancel reschedule both rejected with 400
        again = self.client.post(
            f"/api/catalyst/public/flow/appointments/{ref}/cancel",
            json={"patient_phone": "9765432109"},
        )
        self.assertEqual(again.status_code, 400)

        resched_after_cancel = self.client.post(
            f"/api/catalyst/public/flow/appointments/{ref}/reschedule",
            json={
                "patient_phone": "9765432109",
                "appointment_date": self.day_a,
                "start_time": "10:00",
            },
        )
        self.assertEqual(resched_after_cancel.status_code, 400)

        # 4. Released slot (day_a 09:20) is immediately available in /slots and bookable by another patient!
        slots_res = self.client.get(
            f"/api/catalyst/public/flow/rps-mc/doctors/dr-jaishree/slots?branch_slug=main-campus&date={self.day_a}"
        )
        self.assertEqual(slots_res.status_code, 200)
        avail_starts = [s["start_time"] for s in slots_res.json()["slots"]]
        self.assertIn("09:20", avail_starts)

        rebooked = self._book(self.day_a, "09:20", "09:40", "+91 9654321098", "Suresh")
        self.assertEqual(rebooked["status"], "booked")


if __name__ == "__main__":
    unittest.main()
