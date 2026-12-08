"""
Verifies real branch_name propagation across Hospital Admin, Doctor Workspace, and Super Admin
/api/appointments queries (never falling back to a hardcoded 'Main Branch').
"""

import os
import unittest
from datetime import datetime, timezone
from pathlib import Path
from fastapi.testclient import TestClient

TEST_DB_PATH = Path(__file__).resolve().parent / "test_branch_name.db"
os.environ.setdefault("CANTO_MASTER_KEY", "branch-name-test-master-key-min-32chars!")

from backend.main import app
from backend.database import get_db, init_db
from backend.auth import create_user_session, reset_rate_limit_stores
from backend.routers.patient_flow import reset_booking_rate_limits


class TestBranchNameResolution(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._prev_db = os.environ.get("CANTO_DB_PATH")
        os.environ["CANTO_DB_PATH"] = str(TEST_DB_PATH)
        for p in (TEST_DB_PATH, Path(str(TEST_DB_PATH) + "-wal"), Path(str(TEST_DB_PATH) + "-shm")):
            if p.exists():
                p.unlink()

        init_db()
        cls.client = TestClient(app)

        now_iso = datetime.now(timezone.utc).isoformat()
        with get_db(immediate=True) as conn:
            conn.execute(
                "INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at) VALUES ('usr-sa-bn', 'sa@bn.test', 'Super', 'Admin', '+91 90000 00010', ?, ?)",
                (now_iso, now_iso),
            )
            conn.execute(
                "INSERT INTO user_roles (id, user_id, role_id, granted_at) VALUES ('ur-sa-bn', 'usr-sa-bn', 'super_admin', ?)",
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at) VALUES ('usr-ha-bn', 'ha@bn.test', 'Hosp', 'Admin', '+91 90000 00011', ?, ?)",
                (now_iso, now_iso),
            )
            conn.execute(
                """
                INSERT INTO hospitals (
                    id, name, legal_name, license_number, slug, quote,
                    contact_email, contact_phone, city, state, postal_code, timezone,
                    is_published, is_active, created_at, updated_at
                ) VALUES (
                    'hosp-bn', 'Apollo BN', 'Apollo BN Ltd', 'LIC-BN-1',
                    'apollo-bn', 'Care quote', 'bn@apollo.test', '+91 80 2630 4000',
                    'Bengaluru', 'KA', '560041', 'Asia/Kolkata', 1, 1, ?, ?
                )
                """,
                (now_iso, now_iso),
            )
            conn.execute(
                "INSERT INTO user_roles (id, user_id, role_id, hospital_id, granted_at) VALUES ('ur-ha-bn', 'usr-ha-bn', 'hospital_admin', 'hosp-bn', ?)",
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO branches (
                    id, hospital_id, name, code, address_line1, city, state, postal_code,
                    timezone, phone, email, is_active, created_at, slug
                ) VALUES (
                    'br-bn-jay', 'hosp-bn', 'Jayanagar Branch', 'JAY', '14th Main',
                    'Bengaluru', 'KA', '560041', 'Asia/Kolkata', '+91 80 2630 4001',
                    'jay@apollo.test', 1, ?, 'jayanagar'
                )
                """,
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO departments (id, name, code, is_active, hospital_id) VALUES ('dept-bn', 'Cardio', 'BN-C', 1, 'hosp-bn')"
            )
            conn.execute(
                "INSERT INTO branch_departments (id, branch_id, department_id, is_active) VALUES ('bd-bn', 'br-bn-jay', 'dept-bn', 1)"
            )
            conn.execute(
                "INSERT INTO hospital_specialities (id, hospital_id, speciality_id, name, slug, is_active, created_at) VALUES ('hs-bn-1', 'hosp-bn', 'spec-1', 'Cardiology', 'cardiology', 1, ?)",
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at) VALUES ('doc-bn', 'doc@bn.test', 'Ramesh', 'Babu', '+91 98000 00012', ?, ?)",
                (now_iso, now_iso),
            )
            conn.execute(
                "INSERT INTO doctors (id, medical_license_number, qualification, experience_years, consultation_fee, is_verified, created_at) VALUES ('doc-bn', 'KMC-BN-1', 'MBBS, DM', 18, 1000.0, 1, ?)",
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO user_roles (id, user_id, role_id, hospital_id, branch_id, granted_at) VALUES ('ur-doc-bn', 'doc-bn', 'doctor', 'hosp-bn', 'br-bn-jay', ?)",
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO hospital_doctor_slugs (id, hospital_id, doctor_id, slug, created_at) VALUES ('hds-bn', 'hosp-bn', 'doc-bn', 'dr-ramesh-babu', ?)",
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO doctor_assignments (
                    id, doctor_id, branch_department_id, speciality_id, consultation_fee,
                    consultation_mode, start_date, is_active, created_at
                ) VALUES ('da-bn', 'doc-bn', 'bd-bn', 'spec-1', 1000.0, 'in_person', '2026-01-01', 1, ?)
                """,
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO schedule_rules (id, doctor_assignment_id, day_of_week, session_type, start_time, end_time, slot_duration_minutes, is_active) VALUES ('sr-bn', 'da-bn', 1, 'morning', '09:00', '17:00', 20, 1)"
            )

        cls.sa_token = create_user_session("usr-sa-bn")
        cls.ha_token = create_user_session("usr-ha-bn")
        cls.doc_token = create_user_session("doc-bn")

    @classmethod
    def tearDownClass(cls):
        if cls._prev_db is None:
            os.environ.pop("CANTO_DB_PATH", None)
        else:
            os.environ["CANTO_DB_PATH"] = cls._prev_db
        for p in (TEST_DB_PATH, Path(str(TEST_DB_PATH) + "-wal"), Path(str(TEST_DB_PATH) + "-shm")):
            if p.exists():
                try:
                    p.unlink()
                except Exception:
                    pass

    def setUp(self):
        os.environ["CANTO_DB_PATH"] = str(TEST_DB_PATH)
        reset_rate_limit_stores()
        reset_booking_rate_limits()

    def test_appointments_endpoint_returns_real_branch_name_for_all_roles(self):
        r_book = self.client.post("/api/catalyst/public/flow/book", json={
            "hospital_slug": "apollo-bn",
            "branch_slug": "jayanagar",
            "speciality_slug": "cardiology",
            "doctor_slug": "dr-ramesh-babu",
            "appointment_date": "2026-12-07",
            "start_time": "10:20",
            "end_time": "10:40",
            "patient_first_name": "Kiran",
            "patient_last_name": "Rao",
            "patient_age": 40,
            "patient_gender": "Male",
            "patient_phone": "9876500001",
        })
        self.assertEqual(r_book.status_code, 201)
        ref = r_book.json()["booking_reference"]

        for label, tok, params in (
            ("hospital_admin", self.ha_token, {"hospital_id": "hosp-bn"}),
            ("doctor", self.doc_token, {}),
            ("super_admin", self.sa_token, {}),
        ):
            r = self.client.get("/api/appointments", headers={"Authorization": f"Bearer {tok}"}, params=params)
            self.assertEqual(r.status_code, 200, label)
            items = r.json()
            match = next((a for a in items if a["booking_reference"] == ref), None)
            self.assertIsNotNone(match, label)
            self.assertEqual(match["branch_name"], "Jayanagar Branch", label)
            self.assertEqual(match["branch"]["name"], "Jayanagar Branch", label)
            self.assertEqual(match["speciality_name"], "Cardiology", label)
