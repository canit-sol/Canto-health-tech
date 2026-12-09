"""
Automated security tests for default-deny RBAC and doctor tenant/self isolation:
- Authenticated user with zero rows in user_roles receives 403 across all data routers
- Doctor sees only their own appointments and schedule, never another hospital's or doctor's
- Doctor creation always inserts a 'doctor' row in user_roles (with hospital_id)
"""

import os
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "default-deny-test-master-key-min-32!")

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


class TestDefaultDenyAndDoctorIsolation(unittest.TestCase):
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

        # Hospitals A & B
        for hid, name, lic, slug in (
            ("hosp-dd-a", "Hospital A", "LIC-DD-A", "hosp-dd-a"),
            ("hosp-dd-b", "Hospital B", "LIC-DD-B", "hosp-dd-b"),
        ):
            catalyst_store.insert(
                "hospitals",
                {
                    "id": hid,
                    "name": name,
                    "legal_name": f"{name} Ltd",
                    "license_number": lic,
                    "slug": slug,
                    "contact_email": "admin@dd.test",
                    "contact_phone": "+91 80 0000 0000",
                    "city": "Bengaluru",
                    "state": "KA",
                    "timezone": "Asia/Kolkata",
                    "is_published": True,
                    "is_active": True,
                    "created_at": now_iso,
                    "updated_at": now_iso,
                },
            )

        # Branches & Departments
        catalyst_store.insert(
            "branches",
            {
                "id": "br-dd-a",
                "hospital_id": "hosp-dd-a",
                "name": "Branch A",
                "code": "BRA",
                "address_line1": "Addr A",
                "city": "BLR",
                "state": "KA",
                "postal_code": "560001",
                "timezone": "Asia/Kolkata",
                "phone": "9999999901",
                "email": "a@dd.test",
                "is_active": True,
                "created_at": now_iso,
                "slug": "branch-a",
            },
        )
        catalyst_store.insert(
            "branches",
            {
                "id": "br-dd-b",
                "hospital_id": "hosp-dd-b",
                "name": "Branch B",
                "code": "BRB",
                "address_line1": "Addr B",
                "city": "BLR",
                "state": "KA",
                "postal_code": "560002",
                "timezone": "Asia/Kolkata",
                "phone": "9999999902",
                "email": "b@dd.test",
                "is_active": True,
                "created_at": now_iso,
                "slug": "branch-b",
            },
        )
        catalyst_store.insert("departments", {"id": "dept-dd-a", "name": "Dept A", "code": "DDA", "is_active": True, "hospital_id": "hosp-dd-a"})
        catalyst_store.insert("departments", {"id": "dept-dd-b", "name": "Dept B", "code": "DDB", "is_active": True, "hospital_id": "hosp-dd-b"})
        catalyst_store.insert("branch_departments", {"id": "bd-dd-a", "branch_id": "br-dd-a", "department_id": "dept-dd-a", "is_active": True})
        catalyst_store.insert("branch_departments", {"id": "bd-dd-b", "branch_id": "br-dd-b", "department_id": "dept-dd-b", "is_active": True})

        # Users: No-role user (0 rows in user_roles), Hospital A admin, Doctor A1, Doctor B1
        catalyst_store.insert(
            "users",
            {
                "id": "usr-norole",
                "email": "norole@dd.test",
                "first_name": "No",
                "last_name": "Role",
                "phone": "+91 90000 00001",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "users",
            {
                "id": "usr-ha-a",
                "role_id": "hospital_admin",
                "email": "ha-a@dd.test",
                "first_name": "Admin",
                "last_name": "A",
                "phone": "+91 90000 00002",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-ha-a",
                "user_id": "usr-ha-a",
                "role_id": "hospital_admin",
                "hospital_id": "hosp-dd-a",
                "granted_at": now_iso,
            },
        )

        # Doctor A1 (Hospital A)
        catalyst_store.insert(
            "users",
            {
                "id": "doc-dd-a1",
                "role_id": "doctor",
                "email": "doc.a1@dd.test",
                "first_name": "Ramesh",
                "last_name": "A",
                "phone": "+91 90000 00003",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctors",
            {
                "id": "doc-dd-a1",
                "user_id": "doc-dd-a1",
                "hospital_id": "hosp-dd-a",
                "medical_license_number": "KMC-DD-A1",
                "qualification": "MBBS, MD",
                "experience_years": 10,
                "bio": "Bio A",
                "consultation_fee": 900.0,
                "is_verified": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-doc-a1",
                "user_id": "doc-dd-a1",
                "role_id": "doctor",
                "hospital_id": "hosp-dd-a",
                "branch_id": "br-dd-a",
                "granted_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": "da-dd-a1",
                "doctor_id": "doc-dd-a1",
                "branch_department_id": "bd-dd-a",
                "speciality_id": "spec-1",
                "consultation_fee": 900.0,
                "consultation_mode": "in_person",
                "start_date": "2026-01-01",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "schedule_rules",
            {
                "id": "sr-dd-a1",
                "doctor_assignment_id": "da-dd-a1",
                "day_of_week": 1,
                "session_type": "morning",
                "start_time": "09:00",
                "end_time": "12:00",
                "slot_duration_minutes": 20,
                "is_active": True,
            },
        )

        # Doctor B1 (Hospital B)
        catalyst_store.insert(
            "users",
            {
                "id": "doc-dd-b1",
                "role_id": "doctor",
                "email": "doc.b1@dd.test",
                "first_name": "Sunil",
                "last_name": "B",
                "phone": "+91 90000 00004",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctors",
            {
                "id": "doc-dd-b1",
                "user_id": "doc-dd-b1",
                "hospital_id": "hosp-dd-b",
                "medical_license_number": "KMC-DD-B1",
                "qualification": "MBBS, MS",
                "experience_years": 12,
                "bio": "Bio B",
                "consultation_fee": 1100.0,
                "is_verified": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-doc-b1",
                "user_id": "doc-dd-b1",
                "role_id": "doctor",
                "hospital_id": "hosp-dd-b",
                "branch_id": "br-dd-b",
                "granted_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": "da-dd-b1",
                "doctor_id": "doc-dd-b1",
                "branch_department_id": "bd-dd-b",
                "speciality_id": "spec-1",
                "consultation_fee": 1100.0,
                "consultation_mode": "in_person",
                "start_date": "2026-01-01",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "schedule_rules",
            {
                "id": "sr-dd-b1",
                "doctor_assignment_id": "da-dd-b1",
                "day_of_week": 2,
                "session_type": "morning",
                "start_time": "10:00",
                "end_time": "13:00",
                "slot_duration_minutes": 20,
                "is_active": True,
            },
        )

        # Appointments for Doc A1 (Hospital A) and Doc B1 (Hospital B)
        catalyst_store.insert(
            "appointments",
            {
                "id": "appt-dd-a1",
                "booking_reference": "CANTO-DD-A1",
                "digital_token": "TK-01",
                "patient_id": "guest",
                "doctor_id": "doc-dd-a1",
                "hospital_id": "hosp-dd-a",
                "branch_id": "br-dd-a",
                "doctor_assignment_id": "da-dd-a1",
                "slot_id": "slot-dd-a1",
                "appointment_date": "2026-12-07",
                "start_time": "09:00",
                "end_time": "09:20",
                "consultation_type": "in_person",
                "consultation_fee": 900.0,
                "currency": "INR",
                "status": "booked",
                "chief_complaint": "Checkup",
                "patient_name": "Patient A",
                "patient_phone": "+91 98111 00001",
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "appointments",
            {
                "id": "appt-dd-b1",
                "booking_reference": "CANTO-DD-B1",
                "digital_token": "TK-02",
                "patient_id": "guest",
                "doctor_id": "doc-dd-b1",
                "hospital_id": "hosp-dd-b",
                "branch_id": "br-dd-b",
                "doctor_assignment_id": "da-dd-b1",
                "slot_id": "slot-dd-b1",
                "appointment_date": "2026-12-08",
                "start_time": "10:00",
                "end_time": "10:20",
                "consultation_type": "in_person",
                "consultation_fee": 1100.0,
                "currency": "INR",
                "status": "booked",
                "chief_complaint": "Consult",
                "patient_name": "Patient B",
                "patient_phone": "+91 98111 00002",
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )

        self.norole_token = create_user_session("usr-norole")
        self.ha_a_token = create_user_session("usr-ha-a")
        self.doc_a1_token = create_user_session("doc-dd-a1")
        self.client = TestClient(app)

    def test_01_account_with_no_role_gets_403_everywhere(self):
        """An authenticated user with zero roles gets 403 across every protected router."""
        headers = {"Authorization": f"Bearer {self.norole_token}"}

        get_endpoints = [
            "/api/hospitals",
            "/api/hospitals/hosp-dd-a",
            "/api/hospitals/hosp-dd-a/profile",
            "/api/branches",
            "/api/branches?hospital_id=hosp-dd-a",
            "/api/branches/br-dd-a",
            "/api/specialities",
            "/api/doctors",
            "/api/doctors/doc-dd-a1",
            "/api/schedules/assignments/da-dd-a1",
            "/api/assignments",
            "/api/assignments/da-dd-a1",
            "/api/appointments",
            "/api/appointments/appt-dd-a1",
            "/api/slots",
            "/api/crm/contacts",
            "/api/notifications",
        ]
        for ep in get_endpoints:
            r = self.client.get(ep, headers=headers)
            self.assertEqual(r.status_code, 403, f"Expected 403 for no-role GET {ep}, got {r.status_code}: {r.text}")

        write_checks = [
            ("POST", "/api/appointments/appt-dd-a1/status", {"status": "completed"}),
            ("POST", "/api/appointments/appt-dd-a1/cancel", {"reason": "test cancel"}),
            ("POST", "/api/schedules/rules", {
                "doctor_assignment_id": "da-dd-a1",
                "day_of_week": 3,
                "session_type": "morning",
                "start_time": "09:00",
                "end_time": "11:00",
                "slot_duration_minutes": 20,
            }),
            ("POST", "/api/schedules/exceptions", {
                "doctor_assignment_id": "da-dd-a1",
                "exception_date": "2026-12-25",
                "exception_type": "doctor_leave",
            }),
            ("PUT", "/api/doctors/doc-dd-a1/social", {"show_social_public": True}),
            ("PUT", "/api/hospitals/hosp-dd-a/profile", {"landing_template": "default"}),
        ]
        for method, ep, body in write_checks:
            r = getattr(self.client, method.lower())(ep, headers=headers, json=body)
            self.assertEqual(r.status_code, 403, f"Expected 403 for no-role {method} {ep}, got {r.status_code}: {r.text}")

    def test_02_doctor_sees_only_own_data_and_never_other_hospital(self):
        """Doctor reads only own schedule & appointments; cross-hospital and cross-doctor requests return 403."""
        headers = {"Authorization": f"Bearer {self.doc_a1_token}"}

        # Allowed: own profile, own schedule, own appointments, own assignments
        self.assertEqual(self.client.get("/api/doctors/doc-dd-a1", headers=headers).status_code, 200)
        self.assertEqual(self.client.get("/api/schedules/assignments/da-dd-a1", headers=headers).status_code, 200)
        self.assertEqual(self.client.get("/api/appointments/appt-dd-a1", headers=headers).status_code, 200)

        r_appts = self.client.get("/api/appointments", headers=headers)
        self.assertEqual(r_appts.status_code, 200)
        self.assertEqual([a["id"] for a in r_appts.json()], ["appt-dd-a1"])

        r_docs = self.client.get("/api/doctors", headers=headers)
        self.assertEqual(r_docs.status_code, 200)
        self.assertEqual([d["id"] for d in r_docs.json()], ["doc-dd-a1"])

        r_assigns = self.client.get("/api/assignments", headers=headers)
        self.assertEqual(r_assigns.status_code, 200)
        self.assertEqual([a["id"] for a in r_assigns.json()], ["da-dd-a1"])

        # Blocked (403): other hospital / other doctor data
        forbidden_gets = [
            "/api/doctors/doc-dd-b1",
            "/api/doctors?hospital_id=hosp-dd-b",
            "/api/schedules/assignments/da-dd-b1",
            "/api/appointments/appt-dd-b1",
            "/api/appointments?hospital_id=hosp-dd-b",
            "/api/appointments?doctor_id=doc-dd-b1",
            "/api/branches?hospital_id=hosp-dd-b",
            "/api/branches/br-dd-b",
            "/api/hospitals/hosp-dd-b",
            "/api/hospitals/hosp-dd-a/profile",
            "/api/hospitals/hosp-dd-b/profile",
            "/api/assignments/da-dd-b1",
            "/api/assignments?hospital_id=hosp-dd-b",
            "/api/assignments?doctor_id=doc-dd-b1",
            "/api/crm/contacts",
            "/api/notifications?hospital_id=hosp-dd-b",
        ]
        for ep in forbidden_gets:
            r = self.client.get(ep, headers=headers)
            self.assertEqual(r.status_code, 403, f"Doctor unexpectedly allowed GET {ep}: {r.status_code}")

        # Blocked (403): mutating other doctor / hospital resources
        self.assertEqual(
            self.client.post("/api/appointments/appt-dd-b1/status", headers=headers, json={"status": "completed"}).status_code,
            403,
        )
        self.assertEqual(
            self.client.put("/api/doctors/doc-dd-b1/social", headers=headers, json={"show_social_public": False}).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                "/api/schedules/rules",
                headers=headers,
                json={
                    "doctor_assignment_id": "da-dd-b1",
                    "day_of_week": 3,
                    "session_type": "morning",
                    "start_time": "09:00",
                    "end_time": "11:00",
                    "slot_duration_minutes": 20,
                },
            ).status_code,
            403,
        )

    def test_03_doctor_creation_always_creates_role_row(self):
        """Doctor B1 has hospital-scoped 'doctor' role in Catalyst, and POST /api/doctors inserts role_id='doctor'."""
        b1_role = catalyst_store.find_one("user_roles", user_id="doc-dd-b1", role_id="doctor")
        self.assertIsNotNone(b1_role)
        self.assertEqual(b1_role["hospital_id"], "hosp-dd-b")

        r_create = self.client.post(
            "/api/doctors",
            headers={"Authorization": f"Bearer {self.ha_a_token}"},
            json={
                "first_name": "Kavya",
                "last_name": "Shetty",
                "email": "kavya@dd.test",
                "medical_license_number": "KMC-DD-NEW-1",
                "qualification": "MBBS, DNB",
                "experience_years": 7,
                "consultation_fee": 750,
            },
        )
        self.assertEqual(r_create.status_code, 201, r_create.text)
        new_doc_id = r_create.json()["doctor"]["id"]

        role = catalyst_store.find_one("user_roles", user_id=new_doc_id)
        self.assertIsNotNone(role)
        self.assertEqual(role["role_id"], "doctor")
        self.assertEqual(role["hospital_id"], "hosp-dd-a")


if __name__ == "__main__":
    unittest.main()
