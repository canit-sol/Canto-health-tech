"""
Automated security tests for default-deny RBAC and doctor tenant/self isolation:
- Authenticated user with zero rows in user_roles receives 403 across all data routers
- Doctor sees only their own appointments and schedule, never another hospital's or doctor's
- Doctor creation always inserts a 'doctor' row in user_roles (with hospital_id)
"""

import os
import unittest
from datetime import datetime, timezone
from pathlib import Path
from fastapi.testclient import TestClient

TEST_DB_PATH = Path(__file__).resolve().parent / "test_default_deny.db"
os.environ.setdefault("CANTO_MASTER_KEY", "default-deny-test-master-key-min-32!")

from backend.main import app
from backend.database import get_db, init_db
from backend.auth import create_user_session, reset_rate_limit_stores
from backend.routers.patient_flow import reset_booking_rate_limits


class TestDefaultDenyAndDoctorIsolation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._prev_db_path = os.environ.get("CANTO_DB_PATH")
        os.environ["CANTO_DB_PATH"] = str(TEST_DB_PATH)
        for suffix in ("", "-wal", "-shm"):
            p = Path(str(TEST_DB_PATH) + suffix)
            if p.exists():
                p.unlink()

        init_db()
        cls.client = TestClient(app)

        now_iso = datetime.now(timezone.utc).isoformat()
        with get_db(immediate=True) as conn:
            # Hospitals A & B
            for hid, name, lic, slug in (
                ("hosp-dd-a", "Hospital A", "LIC-DD-A", "hosp-dd-a"),
                ("hosp-dd-b", "Hospital B", "LIC-DD-B", "hosp-dd-b"),
            ):
                conn.execute(
                    """
                    INSERT INTO hospitals (
                        id, name, legal_name, license_number, slug,
                        contact_email, contact_phone, city, state, timezone,
                        is_published, is_active, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, 'admin@dd.test', '+91 80 0000 0000', 'Bengaluru', 'KA', 'Asia/Kolkata', 1, 1, ?, ?)
                    """,
                    (hid, name, f"{name} Ltd", lic, slug, now_iso, now_iso),
                )

            # Branches & Departments
            conn.execute(
                "INSERT INTO branches (id, hospital_id, name, code, address_line1, city, state, postal_code, timezone, phone, email, is_active, created_at, slug) VALUES ('br-dd-a', 'hosp-dd-a', 'Branch A', 'BRA', 'Addr A', 'BLR', 'KA', '560001', 'Asia/Kolkata', '9999999901', 'a@dd.test', 1, ?, 'branch-a')",
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO branches (id, hospital_id, name, code, address_line1, city, state, postal_code, timezone, phone, email, is_active, created_at, slug) VALUES ('br-dd-b', 'hosp-dd-b', 'Branch B', 'BRB', 'Addr B', 'BLR', 'KA', '560002', 'Asia/Kolkata', '9999999902', 'b@dd.test', 1, ?, 'branch-b')",
                (now_iso,),
            )
            conn.execute("INSERT INTO departments (id, name, code, is_active, hospital_id) VALUES ('dept-dd-a', 'Dept A', 'DDA', 1, 'hosp-dd-a')")
            conn.execute("INSERT INTO departments (id, name, code, is_active, hospital_id) VALUES ('dept-dd-b', 'Dept B', 'DDB', 1, 'hosp-dd-b')")
            conn.execute("INSERT INTO branch_departments (id, branch_id, department_id, is_active) VALUES ('bd-dd-a', 'br-dd-a', 'dept-dd-a', 1)")
            conn.execute("INSERT INTO branch_departments (id, branch_id, department_id, is_active) VALUES ('bd-dd-b', 'br-dd-b', 'dept-dd-b', 1)")

            # Users: No-role user, Hospital A admin, Doctor A1, Doctor B1
            conn.execute(
                "INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at) VALUES ('usr-norole', 'norole@dd.test', 'No', 'Role', '+91 90000 00001', ?, ?)",
                (now_iso, now_iso),
            )
            conn.execute(
                "INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at) VALUES ('usr-ha-a', 'ha-a@dd.test', 'Admin', 'A', '+91 90000 00002', ?, ?)",
                (now_iso, now_iso),
            )
            conn.execute(
                "INSERT INTO user_roles (id, user_id, role_id, hospital_id, granted_at) VALUES ('ur-ha-a', 'usr-ha-a', 'hospital_admin', 'hosp-dd-a', ?)",
                (now_iso,),
            )

            # Doctor A1 (with doctor role in user_roles) and Doctor B1 (missing user_roles -> backfilled via init_db)
            conn.execute(
                "INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at) VALUES ('doc-dd-a1', 'doc.a1@dd.test', 'Ramesh', 'A', '+91 90000 00003', ?, ?)",
                (now_iso, now_iso),
            )
            conn.execute(
                "INSERT INTO doctors (id, medical_license_number, qualification, experience_years, bio, consultation_fee, is_verified, created_at) VALUES ('doc-dd-a1', 'KMC-DD-A1', 'MBBS, MD', 10, 'Bio A', 900.0, 1, ?)",
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO user_roles (id, user_id, role_id, hospital_id, branch_id, granted_at) VALUES ('ur-doc-a1', 'doc-dd-a1', 'doctor', 'hosp-dd-a', 'br-dd-a', ?)",
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO doctor_assignments (id, doctor_id, branch_department_id, speciality_id, consultation_fee, consultation_mode, start_date, is_active, created_at) VALUES ('da-dd-a1', 'doc-dd-a1', 'bd-dd-a', 'spec-1', 900.0, 'in_person', '2026-01-01', 1, ?)",
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO schedule_rules (id, doctor_assignment_id, day_of_week, session_type, start_time, end_time, slot_duration_minutes, is_active) VALUES ('sr-dd-a1', 'da-dd-a1', 1, 'morning', '09:00', '12:00', 20, 1)"
            )

            conn.execute(
                "INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at) VALUES ('doc-dd-b1', 'doc.b1@dd.test', 'Sunil', 'B', '+91 90000 00004', ?, ?)",
                (now_iso, now_iso),
            )
            conn.execute(
                "INSERT INTO doctors (id, medical_license_number, qualification, experience_years, bio, consultation_fee, is_verified, created_at) VALUES ('doc-dd-b1', 'KMC-DD-B1', 'MBBS, MS', 12, 'Bio B', 1100.0, 1, ?)",
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO doctor_assignments (id, doctor_id, branch_department_id, speciality_id, consultation_fee, consultation_mode, start_date, is_active, created_at) VALUES ('da-dd-b1', 'doc-dd-b1', 'bd-dd-b', 'spec-1', 1100.0, 'in_person', '2026-01-01', 1, ?)",
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO schedule_rules (id, doctor_assignment_id, day_of_week, session_type, start_time, end_time, slot_duration_minutes, is_active) VALUES ('sr-dd-b1', 'da-dd-b1', 2, 'morning', '10:00', '13:00', 20, 1)"
            )

            # Appointments for Doc A1 (Hospital A) and Doc B1 (Hospital B)
            conn.execute(
                """
                INSERT INTO appointments (
                    id, booking_reference, digital_token, patient_id, doctor_id, hospital_id, branch_id,
                    doctor_assignment_id, slot_id, appointment_date, start_time, end_time,
                    consultation_type, consultation_fee, currency, status, chief_complaint,
                    patient_name, patient_phone, created_at, updated_at
                ) VALUES (
                    'appt-dd-a1', 'CANTO-DD-A1', 'TK-01', '', 'doc-dd-a1', 'hosp-dd-a', 'br-dd-a',
                    'da-dd-a1', 'slot-dd-a1', '2026-12-07', '09:00', '09:20',
                    'in_person', 900.0, 'INR', 'confirmed', 'Checkup',
                    'Patient A', '+91 98111 00001', ?, ?
                )
                """,
                (now_iso, now_iso),
            )
            conn.execute(
                """
                INSERT INTO appointments (
                    id, booking_reference, digital_token, patient_id, doctor_id, hospital_id, branch_id,
                    doctor_assignment_id, slot_id, appointment_date, start_time, end_time,
                    consultation_type, consultation_fee, currency, status, chief_complaint,
                    patient_name, patient_phone, created_at, updated_at
                ) VALUES (
                    'appt-dd-b1', 'CANTO-DD-B1', 'TK-02', '', 'doc-dd-b1', 'hosp-dd-b', 'br-dd-b',
                    'da-dd-b1', 'slot-dd-b1', '2026-12-08', '10:00', '10:20',
                    'in_person', 1100.0, 'INR', 'confirmed', 'Consult',
                    'Patient B', '+91 98111 00002', ?, ?
                )
                """,
                (now_iso, now_iso),
            )

        # Re-running init_db must backfill missing 'doctor' row for doc-dd-b1 automatically
        init_db()

        cls.norole_token = create_user_session("usr-norole")
        cls.ha_a_token = create_user_session("usr-ha-a")
        cls.doc_a1_token = create_user_session("doc-dd-a1")

    @classmethod
    def tearDownClass(cls):
        if cls._prev_db_path is None:
            os.environ.pop("CANTO_DB_PATH", None)
        else:
            os.environ["CANTO_DB_PATH"] = cls._prev_db_path
        for suffix in ("", "-wal", "-shm"):
            p = Path(str(TEST_DB_PATH) + suffix)
            if p.exists():
                try:
                    p.unlink()
                except Exception:
                    pass

    def setUp(self):
        os.environ["CANTO_DB_PATH"] = str(TEST_DB_PATH)
        reset_rate_limit_stores()
        reset_booking_rate_limits()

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

    def test_03_doctor_creation_always_creates_role_row_and_backfills_missing(self):
        """Backfill added 'doctor' role for doc-dd-b1, and POST /api/doctors inserts role_id='doctor'."""
        with get_db() as conn:
            b1_role = conn.execute(
                "SELECT role_id, hospital_id FROM user_roles WHERE user_id = 'doc-dd-b1' AND role_id = 'doctor'"
            ).fetchone()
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
        self.assertEqual(r_create.status_code, 201)
        new_doc_id = r_create.json()["doctor"]["id"]

        with get_db() as conn:
            role = conn.execute(
                "SELECT role_id, hospital_id FROM user_roles WHERE user_id = ?",
                (new_doc_id,),
            ).fetchone()
            self.assertIsNotNone(role)
            self.assertEqual(role["role_id"], "doctor")
            self.assertEqual(role["hospital_id"], "hosp-dd-a")
