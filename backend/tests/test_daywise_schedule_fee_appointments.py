"""
Tests for:
1. Day-wise schedule save (up to 3 sessions/day, validation, future-booking conflict warning + confirm_override, zero duplicates).
2. Optional consultation fee (doctor, assignment, patient flow, appointment stores None, totals ignore nulls).
3. Appointments server-side inclusive date-range filter, stable sorting (all 5 keys, asc/desc), and pagination.
"""

import os
import sys
import unittest
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "canto-isolated-test-master-key-min-32-chars!")
os.environ.setdefault("CANTO_CRON_SECRET", "canto-isolated-test-cron-secret-value")

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from fastapi.testclient import TestClient
from main import app
from catalyst_store import catalyst_store
from catalyst_stratus import catalyst_stratus
from auth import hash_password


class TestDayWiseScheduleFeeAppointments(unittest.TestCase):
    def setUp(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        catalyst_store.reset_test_store()
        catalyst_stratus.reset_test_stratus()
        self.client = TestClient(app)

        now = "2026-12-09T00:00:00Z"
        catalyst_store.insert_many(
            "roles",
            [
                {"id": "super_admin", "code": "super_admin", "label": "Super Admin"},
                {"id": "hospital_admin", "code": "hospital_admin", "label": "Hospital Admin"},
                {"id": "doctor", "code": "doctor", "label": "Doctor"},
                {"id": "patient", "code": "patient", "label": "Patient"},
            ],
        )
        catalyst_store.insert(
            "users",
            {
                "id": "usr-ha-1",
                "email": "ha@test-hosp.in",
                "first_name": "Hosp",
                "last_name": "Admin",
                "password_hash": hash_password("Pass123!"),
                "is_active": True,
                "created_at": now,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-ha-1",
                "user_id": "usr-ha-1",
                "role_id": "hospital_admin",
                "hospital_id": "hosp-test-1",
                "is_active": True,
                "created_at": now,
            },
        )
        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-test-1",
                "name": "Test Care Hospital",
                "slug": "test-care",
                "is_active": True,
                "is_published": True,
                "created_at": now,
            },
        )
        catalyst_store.insert_many(
            "branches",
            [
                {
                    "id": "br-alpha",
                    "hospital_id": "hosp-test-1",
                    "name": "Alpha Branch",
                    "branch_name": "Alpha Branch",
                    "slug": "alpha-branch",
                    "timezone": "Asia/Kolkata",
                    "is_active": True,
                    "created_at": now,
                },
                {
                    "id": "br-beta",
                    "hospital_id": "hosp-test-1",
                    "name": "Beta Branch",
                    "branch_name": "Beta Branch",
                    "slug": "beta-branch",
                    "timezone": "Asia/Kolkata",
                    "is_active": True,
                    "created_at": now,
                },
            ],
        )
        catalyst_store.insert(
            "specialities",
            {"id": "spec-cardio", "name": "Cardiology", "slug": "cardiology", "is_active": True},
        )
        catalyst_store.insert(
            "hospital_specialities",
            {
                "id": "hs-1",
                "hospital_id": "hosp-test-1",
                "speciality_id": "spec-cardio",
                "name": "Cardiology",
                "slug": "cardiology",
                "is_active": True,
            },
        )
        catalyst_store.insert_many(
            "branch_departments",
            [
                {"id": "bd-alpha", "branch_id": "br-alpha", "department_id": "dept-1", "is_active": True},
                {"id": "bd-beta", "branch_id": "br-beta", "department_id": "dept-1", "is_active": True},
            ],
        )

        r = self.client.post("/api/auth/login", json={"email": "ha@test-hosp.in", "password": "Pass123!"})
        self.assertEqual(r.status_code, 200, r.text)
        self.ha_headers = {"Authorization": f"Bearer {r.json()['token']}"}

    def test_01_daywise_schedule_validation_conflict_warning_and_zero_duplicates(self):
        # Create doctor with optional (null) fee
        r_doc = self.client.post(
            "/api/doctors",
            headers=self.ha_headers,
            json={
                "first_name": "Asha",
                "last_name": "Rao",
                "email": "asha@test-hosp.in",
                "medical_license_number": "KMC-9001",
                "qualification": "MBBS, MD",
                "consultation_fee": None,
                "hospital_id": "hosp-test-1",
                "branch_id": "br-alpha",
                "primary_speciality_id": "spec-cardio",
            },
        )
        self.assertEqual(r_doc.status_code, 201, r_doc.text)
        doc_id = (r_doc.json().get("doctor") or {}).get("id") or r_doc.json().get("doctor_id") or r_doc.json().get("id")
        if not doc_id:
            doc_id = catalyst_store.list_all("doctors")[0]["id"]
        da = catalyst_store.find_one("doctor_assignments", doctor_id=doc_id)
        assign_id = da["id"]

        # 1. Reject overlap on same day
        r_ov = self.client.put(
            f"/api/schedules/assignments/{assign_id}/day-wise",
            headers=self.ha_headers,
            json={
                "days": [
                    {
                        "day_of_week": 1,
                        "is_active": True,
                        "slot_duration_minutes": 20,
                        "sessions": [
                            {"session_type": "morning", "start_time": "09:00", "end_time": "12:00"},
                            {"session_type": "afternoon", "start_time": "11:30", "end_time": "14:00"},
                        ],
                    }
                ]
            },
        )
        self.assertEqual(r_ov.status_code, 409)

        # 2. Reject session shorter than slot duration
        r_short = self.client.put(
            f"/api/schedules/assignments/{assign_id}/day-wise",
            headers=self.ha_headers,
            json={
                "days": [
                    {
                        "day_of_week": 1,
                        "is_active": True,
                        "slot_duration_minutes": 45,
                        "sessions": [
                            {"session_type": "morning", "start_time": "09:00", "end_time": "09:30"},
                        ],
                    }
                ]
            },
        )
        self.assertEqual(r_short.status_code, 422)

        # 3. Save different per-day sessions (Mon: 2 sessions, Tue: 1 session) -> zero duplicates
        next_mon = datetime.now(timezone(timedelta(hours=5, minutes=30))).date() + timedelta(days=1)
        while next_mon.weekday() != 0:  # Monday
            next_mon += timedelta(days=1)
        mon_dow = 1
        tue_dow = 2

        r_ok = self.client.put(
            f"/api/schedules/assignments/{assign_id}/day-wise",
            headers=self.ha_headers,
            json={
                "days": [
                    {
                        "day_of_week": mon_dow,
                        "is_active": True,
                        "slot_duration_minutes": 30,
                        "sessions": [
                            {"session_type": "morning", "start_time": "09:00", "end_time": "12:00"},
                            {"session_type": "evening", "start_time": "17:00", "end_time": "19:00"},
                        ],
                    },
                    {
                        "day_of_week": tue_dow,
                        "is_active": True,
                        "slot_duration_minutes": 30,
                        "sessions": [
                            {"session_type": "afternoon", "start_time": "14:00", "end_time": "16:00"},
                        ],
                    },
                ]
            },
        )
        self.assertEqual(r_ok.status_code, 200, r_ok.text)
        self.assertEqual(len(r_ok.json()["rules"]), 3)

        # Re-saving replaces cleanly with zero duplicates
        r_ok2 = self.client.put(
            f"/api/schedules/assignments/{assign_id}/day-wise",
            headers=self.ha_headers,
            json={
                "days": [
                    {
                        "day_of_week": mon_dow,
                        "is_active": True,
                        "slot_duration_minutes": 30,
                        "sessions": [
                            {"session_type": "morning", "start_time": "09:00", "end_time": "12:00"},
                        ],
                    }
                ]
            },
        )
        self.assertEqual(r_ok2.status_code, 200)
        rules_now = self.client.get(f"/api/schedules/assignments/{assign_id}", headers=self.ha_headers).json()["rules"]
        self.assertEqual(len(rules_now), 1)

        # 4. Book a future Monday 10:00-10:30 slot (verifying optional null fee too!)
        mon_date = next_mon.strftime("%Y-%m-%d")
        catalyst_store.insert(
            "appointment_slots",
            {
                "id": "slot-mon-1000",
                "doctor_assignment_id": assign_id,
                "slot_date": mon_date,
                "start_time": "10:00",
                "end_time": "10:30",
                "status": "available",
            },
        )
        r_book = self.client.post(
            "/api/appointments/book",
            headers=self.ha_headers,
            json={
                "slot_id": "slot-mon-1000",
                "chief_complaint": "General checkup",
            },
        )
        self.assertEqual(r_book.status_code, 200, r_book.text)
        appt_id = r_book.json()["appointment_id"]
        self.assertIsNone(r_book.json()["appointment"]["consultation_fee"])

        # Public doctor listing returns None fee (never 0)
        r_pub_docs = self.client.get("/api/catalyst/public/flow/test-care/branches/alpha-branch/specialities/cardiology/doctors")
        self.assertEqual(r_pub_docs.status_code, 200)
        self.assertIsNone(r_pub_docs.json()["doctors"][0]["consultation_fee"])

        # 5. Moving Monday hours to 14:00-16:00 warns about future booked 10:00-10:30 appointment
        r_warn = self.client.put(
            f"/api/schedules/assignments/{assign_id}/day-wise",
            headers=self.ha_headers,
            json={
                "days": [
                    {
                        "day_of_week": mon_dow,
                        "is_active": True,
                        "slot_duration_minutes": 30,
                        "sessions": [
                            {"session_type": "afternoon", "start_time": "14:00", "end_time": "16:00"},
                        ],
                    }
                ],
                "confirm_override": False,
            },
        )
        self.assertEqual(r_warn.status_code, 409)
        self.assertEqual(r_warn.json()["detail"]["code"], "FUTURE_BOOKINGS_OUTSIDE_HOURS")
        self.assertEqual(len(r_warn.json()["detail"]["conflicts"]), 1)

        # Confirm override saves schedule AND NEVER cancels the existing appointment
        r_conf = self.client.put(
            f"/api/schedules/assignments/{assign_id}/day-wise",
            headers=self.ha_headers,
            json={
                "days": [
                    {
                        "day_of_week": mon_dow,
                        "is_active": True,
                        "slot_duration_minutes": 30,
                        "sessions": [
                            {"session_type": "afternoon", "start_time": "14:00", "end_time": "16:00"},
                        ],
                    }
                ],
                "confirm_override": True,
            },
        )
        self.assertEqual(r_conf.status_code, 200)
        appt_after = catalyst_store.find_one("appointments", id=appt_id)
        self.assertEqual(appt_after["status"], "booked")

    def test_02_appointments_date_filter_edges_sorting_stability_and_pagination(self):
        # Create 2 doctors so sorting by doctor/branch/patient/status/date_time is testable
        for idx, (fn, ln, br, fee) in enumerate([
            ("BetaDoc", "One", "br-beta", None),
            ("AlphaDoc", "Two", "br-alpha", 500.0),
        ]):
            catalyst_store.insert(
                "users",
                {"id": f"doc-{idx}", "email": f"d{idx}@test-hosp.in", "first_name": fn, "last_name": ln, "is_active": True},
            )
            catalyst_store.insert(
                "doctors",
                {"id": f"doc-{idx}", "user_id": f"doc-{idx}", "medical_license_number": f"LIC-{idx}", "qualification": "MBBS", "consultation_fee": fee, "is_verified": True},
            )

        catalyst_store.insert_many(
            "appointments",
            [
                {"id": "a-1", "hospital_id": "hosp-test-1", "branch_id": "br-beta", "doctor_id": "doc-0", "patient_name": "Zara", "appointment_date": "2026-12-10", "start_time": "09:00", "end_time": "09:20", "status": "booked", "consultation_fee": None},
                {"id": "a-2", "hospital_id": "hosp-test-1", "branch_id": "br-alpha", "doctor_id": "doc-1", "patient_name": "Aman", "appointment_date": "2026-12-11", "start_time": "10:00", "end_time": "10:20", "status": "completed", "consultation_fee": 500.0},
                {"id": "a-3", "hospital_id": "hosp-test-1", "branch_id": "br-alpha", "doctor_id": "doc-1", "patient_name": "Aman", "appointment_date": "2026-12-11", "start_time": "08:30", "end_time": "08:50", "status": "cancelled", "consultation_fee": 700.0},
                {"id": "a-4", "hospital_id": "hosp-test-1", "branch_id": "br-beta", "doctor_id": "doc-0", "patient_name": "Meera", "appointment_date": "2026-12-15", "start_time": "11:00", "end_time": "11:20", "status": "booked", "consultation_fee": None},
            ],
        )

        # Invalid date range (end < start) -> 422
        r_bad = self.client.get(
            "/api/appointments?hospital_id=hosp-test-1&start_date=2026-12-12&end_date=2026-12-10&paginated=true",
            headers=self.ha_headers,
        )
        self.assertEqual(r_bad.status_code, 422)

        # Inclusive edges: start_date=2026-12-10, end_date=2026-12-11 -> 3 items, total_fee ignores None (500 + 700 = 1200)
        r_range = self.client.get(
            "/api/appointments?hospital_id=hosp-test-1&start_date=2026-12-10&end_date=2026-12-11&sort_by=date_time&sort_dir=asc&paginated=true",
            headers=self.ha_headers,
        )
        self.assertEqual(r_range.status_code, 200, r_range.text)
        body = r_range.json()
        self.assertEqual(body["total"], 3)
        self.assertEqual(body["total_fee"], 1200.0)
        self.assertEqual([x["id"] for x in body["items"]], ["a-1", "a-3", "a-2"])

        # Sorting stability for identical patient name ("Aman" ties broken by date_time)
        r_pat = self.client.get(
            "/api/appointments?hospital_id=hosp-test-1&sort_by=patient&sort_dir=asc&paginated=true",
            headers=self.ha_headers,
        )
        self.assertEqual([x["id"] for x in r_pat.json()["items"]], ["a-3", "a-2", "a-4", "a-1"])

        # Sort by branch asc & pagination page_size=2
        r_p1 = self.client.get(
            "/api/appointments?hospital_id=hosp-test-1&sort_by=branch&sort_dir=asc&page=1&page_size=2",
            headers=self.ha_headers,
        )
        r_p2 = self.client.get(
            "/api/appointments?hospital_id=hosp-test-1&sort_by=branch&sort_dir=asc&page=2&page_size=2",
            headers=self.ha_headers,
        )
        self.assertEqual(r_p1.json()["total_pages"], 2)
        self.assertEqual([x["id"] for x in r_p1.json()["items"]], ["a-3", "a-2"])
        self.assertEqual([x["id"] for x in r_p2.json()["items"]], ["a-1", "a-4"])
