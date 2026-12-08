"""
Tests for canonical 'booked' appointment status:
- SQLite schema default & CHECK constraint + table rebuild migration from 'confirmed' -> 'booked'
- Preservation of other statuses ('completed', 'cancelled', 'no_show') and child FK rows
- catalyst_schema.py default status
- Patient flow & authenticated booking endpoints + slot-lock + status transition guards
"""

import os
import sqlite3
import unittest
from datetime import datetime, timezone
from pathlib import Path
from fastapi.testclient import TestClient

MIGRATED_DB_PATH = Path(__file__).resolve().parent / "test_booked_migrated.db"
TEST_DB_PATH = Path(__file__).resolve().parent / "test_booked_flow.db"
os.environ.setdefault("CANTO_MASTER_KEY", "booked-status-test-master-key-32chars!")

from backend.main import app
from backend.database import get_db, init_db
from backend.auth import create_user_session, reset_rate_limit_stores
from backend.routers.patient_flow import reset_booking_rate_limits
from backend.catalyst_schema import CATALYST_TABLE_SCHEMAS


class TestCanonicalBookedStatus(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._prev_db = os.environ.get("CANTO_DB_PATH")
        for base in (MIGRATED_DB_PATH, TEST_DB_PATH):
            for suffix in ("", "-wal", "-shm"):
                p = Path(str(base) + suffix)
                if p.exists():
                    p.unlink()

        os.environ["CANTO_DB_PATH"] = str(TEST_DB_PATH)
        init_db()
        cls.client = TestClient(app)

        now_iso = datetime.now(timezone.utc).isoformat()
        with get_db(immediate=True) as conn:
            conn.execute(
                "INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at) VALUES ('usr-sa-bk', 'sa@bk.test', 'SA', 'User', '+91 90000 00001', ?, ?)",
                (now_iso, now_iso),
            )
            conn.execute(
                "INSERT INTO user_roles (id, user_id, role_id, granted_at) VALUES ('ur-sa-bk', 'usr-sa-bk', 'super_admin', ?)",
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO hospitals (
                    id, name, legal_name, license_number, slug, quote,
                    contact_email, contact_phone, city, state, postal_code, timezone,
                    is_published, is_active, created_at, updated_at
                ) VALUES (
                    'hosp-bk', 'Booked Clinic', 'Booked Pvt Ltd', 'LIC-BK-1',
                    'booked-clinic', 'Care Quote', 'bk@clinic.test', '+91 80 1234 5678',
                    'Bengaluru', 'KA', '560001', 'Asia/Kolkata', 1, 1, ?, ?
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
                    'br-bk', 'hosp-bk', 'Jayanagar Branch', 'BK-JAY', '14th Main',
                    'Bengaluru', 'KA', '560041', 'Asia/Kolkata', '+91 80 1234 5679',
                    'jay@clinic.test', 1, ?, 'jayanagar'
                )
                """,
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO departments (id, name, code, is_active, hospital_id) VALUES ('dept-bk', 'Cardiology', 'BK-CARD', 1, 'hosp-bk')"
            )
            conn.execute(
                "INSERT INTO branch_departments (id, branch_id, department_id, is_active) VALUES ('bd-bk', 'br-bk', 'dept-bk', 1)"
            )
            conn.execute(
                "INSERT INTO hospital_specialities (id, hospital_id, speciality_id, name, slug, is_active, created_at) VALUES ('hs-bk-1', 'hosp-bk', 'spec-1', 'Cardiology', 'cardiology', 1, ?)",
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at) VALUES ('doc-bk', 'doc@bk.test', 'Ramesh', 'Babu', '+91 98000 44444', ?, ?)",
                (now_iso, now_iso),
            )
            conn.execute(
                "INSERT INTO doctors (id, medical_license_number, qualification, experience_years, consultation_fee, is_verified, created_at) VALUES ('doc-bk', 'KMC-BK-1', 'MBBS, DM', 12, 1000.0, 1, ?)",
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO hospital_doctor_slugs (id, hospital_id, doctor_id, slug, created_at) VALUES ('hds-bk', 'hosp-bk', 'doc-bk', 'dr-ramesh-babu', ?)",
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO doctor_assignments (
                    id, doctor_id, branch_department_id, speciality_id, consultation_fee,
                    consultation_mode, start_date, is_active, created_at
                ) VALUES ('da-bk', 'doc-bk', 'bd-bk', 'spec-1', 1000.0, 'in_person', '2026-01-01', 1, ?)
                """,
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO schedule_rules (id, doctor_assignment_id, day_of_week, session_type, start_time, end_time, slot_duration_minutes, is_active) VALUES ('sr-bk', 'da-bk', 1, 'morning', '09:00', '17:00', 20, 1)"
            )
            conn.execute(
                """
                INSERT INTO appointment_slots (
                    id, doctor_assignment_id, slot_date, start_time, end_time,
                    start_timestamp_utc, end_timestamp_utc, status, created_at
                ) VALUES (
                    'slot-bk-1', 'da-bk', '2026-12-07', '11:00', '11:20',
                    '2026-12-07T05:30:00Z', '2026-12-07T05:50:00Z', 'available', ?
                )
                """,
                (now_iso,),
            )
        cls.sa_token = create_user_session("usr-sa-bk")

    @classmethod
    def tearDownClass(cls):
        if cls._prev_db is None:
            os.environ.pop("CANTO_DB_PATH", None)
        else:
            os.environ["CANTO_DB_PATH"] = cls._prev_db
        for base in (MIGRATED_DB_PATH, TEST_DB_PATH):
            for suffix in ("", "-wal", "-shm"):
                p = Path(str(base) + suffix)
                if p.exists():
                    try:
                        p.unlink()
                    except Exception:
                        pass

    def setUp(self):
        os.environ["CANTO_DB_PATH"] = str(TEST_DB_PATH)
        reset_rate_limit_stores()
        reset_booking_rate_limits()

    def test_01_catalyst_schema_uses_booked_default(self):
        status_col = next(c for c in CATALYST_TABLE_SCHEMAS["appointments"]["columns"] if c["name"] == "status")
        self.assertEqual(status_col["default"], "booked")

    def test_02_sqlite_table_rebuild_migrates_confirmed_to_booked_preserving_history(self):
        """Legacy DB with CHECK(status IN ('confirmed',...)) rebuilds cleanly and preserves other statuses & FKs."""
        prev_env = os.environ.get("CANTO_DB_PATH")
        try:
            os.environ["CANTO_DB_PATH"] = str(MIGRATED_DB_PATH)
            conn = sqlite3.connect(str(MIGRATED_DB_PATH))
            conn.executescript("""
                PRAGMA foreign_keys = ON;
                CREATE TABLE roles (id TEXT PRIMARY KEY, description TEXT NOT NULL);
                CREATE TABLE profiles (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, first_name TEXT NOT NULL, last_name TEXT NOT NULL, phone TEXT, avatar_url TEXT, is_super_admin INTEGER DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
                CREATE TABLE hospitals (id TEXT PRIMARY KEY, name TEXT NOT NULL, legal_name TEXT NOT NULL, license_number TEXT NOT NULL UNIQUE, slug TEXT NOT NULL UNIQUE, tagline TEXT, description TEXT, logo_url TEXT, cover_image_url TEXT, website_url TEXT, contact_email TEXT NOT NULL, contact_phone TEXT NOT NULL, city TEXT NOT NULL, state TEXT NOT NULL, postal_code TEXT, timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata', accreditations TEXT NOT NULL DEFAULT '[]', is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
                CREATE TABLE branches (id TEXT PRIMARY KEY, hospital_id TEXT NOT NULL REFERENCES hospitals(id), name TEXT NOT NULL, code TEXT NOT NULL, address_line1 TEXT NOT NULL, city TEXT NOT NULL, state TEXT NOT NULL, postal_code TEXT NOT NULL, timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata', phone TEXT NOT NULL, email TEXT, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
                CREATE TABLE doctors (id TEXT PRIMARY KEY REFERENCES profiles(id), medical_license_number TEXT NOT NULL UNIQUE, qualification TEXT NOT NULL, experience_years INTEGER NOT NULL DEFAULT 0, bio TEXT, consultation_fee REAL NOT NULL DEFAULT 500.0, is_verified INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
                CREATE TABLE departments (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, code TEXT NOT NULL UNIQUE, description TEXT, is_active INTEGER NOT NULL DEFAULT 1);
                CREATE TABLE branch_departments (id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches(id), department_id TEXT NOT NULL REFERENCES departments(id), is_active INTEGER NOT NULL DEFAULT 1);
                CREATE TABLE specialities (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, slug TEXT NOT NULL UNIQUE, description TEXT, icon_name TEXT, is_active INTEGER NOT NULL DEFAULT 1);
                CREATE TABLE doctor_specialities (id TEXT PRIMARY KEY, doctor_id TEXT NOT NULL REFERENCES doctors(id), speciality_id TEXT NOT NULL REFERENCES specialities(id), is_primary INTEGER DEFAULT 0);
                CREATE TABLE doctor_assignments (id TEXT PRIMARY KEY, doctor_id TEXT NOT NULL REFERENCES doctors(id), branch_department_id TEXT NOT NULL REFERENCES branch_departments(id), consultation_fee REAL, consultation_mode TEXT DEFAULT 'both', start_date TEXT NOT NULL, end_date TEXT, is_active INTEGER DEFAULT 1, created_at TEXT NOT NULL);
                CREATE TABLE schedule_rules (id TEXT PRIMARY KEY, doctor_assignment_id TEXT NOT NULL REFERENCES doctor_assignments(id), day_of_week INTEGER NOT NULL, session_type TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL, break_start_time TEXT, break_end_time TEXT, slot_duration_minutes INTEGER DEFAULT 20, is_active INTEGER DEFAULT 1);
                CREATE TABLE schedule_exceptions (id TEXT PRIMARY KEY, hospital_id TEXT, branch_id TEXT, doctor_assignment_id TEXT, exception_date TEXT NOT NULL, session_type TEXT DEFAULT 'full_day', exception_type TEXT NOT NULL CHECK (exception_type IN ('doctor_leave','hospital_holiday','branch_closure','modified_hours','additional_session','break_override')), start_time TEXT, end_time TEXT, break_start_time TEXT, break_end_time TEXT, slot_duration_minutes INTEGER, reason TEXT, is_facility_closure INTEGER DEFAULT 0, created_at TEXT NOT NULL);
                CREATE TABLE appointments (
                    id TEXT PRIMARY KEY,
                    booking_reference TEXT NOT NULL UNIQUE,
                    digital_token TEXT,
                    patient_id TEXT,
                    doctor_id TEXT NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
                    hospital_id TEXT NOT NULL REFERENCES hospitals(id) ON DELETE RESTRICT,
                    branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
                    doctor_assignment_id TEXT NOT NULL REFERENCES doctor_assignments(id) ON DELETE RESTRICT,
                    slot_id TEXT,
                    appointment_date TEXT NOT NULL,
                    start_time TEXT NOT NULL,
                    end_time TEXT NOT NULL,
                    consultation_type TEXT NOT NULL DEFAULT 'in_person',
                    consultation_fee REAL NOT NULL,
                    currency TEXT NOT NULL DEFAULT 'INR',
                    status TEXT NOT NULL DEFAULT 'confirmed' CHECK (
                        status IN ('requested', 'confirmed', 'in_consultation', 'completed', 'cancelled', 'no_show')
                    ),
                    chief_complaint TEXT NOT NULL,
                    symptoms TEXT,
                    cancellation_reason TEXT,
                    cancelled_at TEXT,
                    cancelled_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
                    payment_status TEXT NOT NULL DEFAULT 'pending',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE whatsapp_notifications (
                    id TEXT PRIMARY KEY,
                    appointment_id TEXT REFERENCES appointments(id) ON DELETE RESTRICT,
                    patient_id TEXT NOT NULL,
                    patient_phone TEXT NOT NULL,
                    template_id TEXT NOT NULL,
                    template_params TEXT NOT NULL,
                    simulated_message_id TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'queued',
                    attempt_count INTEGER NOT NULL DEFAULT 0,
                    submitted_at TEXT,
                    delivered_at TEXT,
                    created_at TEXT NOT NULL
                );

                INSERT INTO profiles VALUES ('doc-m', 'doc@mig.test', 'Doc', 'M', '+91 90000 1', NULL, 0, '2026-01-01', '2026-01-01');
                INSERT INTO doctors VALUES ('doc-m', 'LIC-M', 'MBBS', 5, NULL, 500, 1, '2026-01-01');
                INSERT INTO hospitals VALUES ('hosp-m', 'Mig H', 'Mig L', 'HL-M', 'mig-h', NULL, NULL, NULL, NULL, NULL, 'h@mig.test', '+91 80', 'BLR', 'KA', '560001', 'Asia/Kolkata', '[]', 1, '2026-01-01', '2026-01-01');
                INSERT INTO branches VALUES ('br-m', 'hosp-m', 'Jayanagar Branch', 'BRM', 'Addr', 'BLR', 'KA', '560041', 'Asia/Kolkata', '+91 80', NULL, 1, '2026-01-01');
                INSERT INTO departments VALUES ('dept-m', 'Dept M', 'DM', NULL, 1);
                INSERT INTO branch_departments VALUES ('bd-m', 'br-m', 'dept-m', 1);
                INSERT INTO doctor_assignments VALUES ('da-m', 'doc-m', 'bd-m', 500, 'in_person', '2026-01-01', NULL, 1, '2026-01-01');

                INSERT INTO appointments (id, booking_reference, patient_id, doctor_id, hospital_id, branch_id, doctor_assignment_id, appointment_date, start_time, end_time, consultation_fee, status, chief_complaint, created_at, updated_at)
                VALUES
                    ('a-conf', 'REF-1', '', 'doc-m', 'hosp-m', 'br-m', 'da-m', '2026-12-07', '09:00', '09:20', 500, 'confirmed', 'Fever', '2026-01-01', '2026-01-01'),
                    ('a-comp', 'REF-2', '', 'doc-m', 'hosp-m', 'br-m', 'da-m', '2026-12-07', '09:20', '09:40', 500, 'completed', 'Followup', '2026-01-01', '2026-01-01'),
                    ('a-canc', 'REF-3', '', 'doc-m', 'hosp-m', 'br-m', 'da-m', '2026-12-07', '09:40', '10:00', 500, 'cancelled', 'Cold', '2026-01-01', '2026-01-01'),
                    ('a-nosh', 'REF-4', '', 'doc-m', 'hosp-m', 'br-m', 'da-m', '2026-12-07', '10:00', '10:20', 500, 'no_show', 'Check', '2026-01-01', '2026-01-01');

                INSERT INTO whatsapp_notifications VALUES ('wn-m', 'a-conf', 'pat-1', '+91 98', 'tpl', '{}', 'sim1', 'delivered', 1, '2026-01-01', '2026-01-01', '2026-01-01');
            """)
            conn.commit()
            conn.close()

            init_db()

            with get_db() as mconn:
                statuses = {
                    r["id"]: r["status"]
                    for r in mconn.execute("SELECT id, status FROM appointments").fetchall()
                }
                self.assertEqual(statuses["a-conf"], "booked")
                self.assertEqual(statuses["a-comp"], "completed")
                self.assertEqual(statuses["a-canc"], "cancelled")
                self.assertEqual(statuses["a-nosh"], "no_show")
                self.assertEqual(mconn.execute("SELECT COUNT(*) FROM whatsapp_notifications WHERE appointment_id = 'a-conf'").fetchone()[0], 1)

                tbl_sql = mconn.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='appointments'").fetchone()["sql"]
                self.assertIn("DEFAULT 'booked'", tbl_sql)
                with self.assertRaises(sqlite3.IntegrityError):
                    mconn.execute(
                        "INSERT INTO appointments (id, booking_reference, patient_id, doctor_id, hospital_id, branch_id, doctor_assignment_id, appointment_date, start_time, end_time, consultation_fee, status, chief_complaint, created_at, updated_at) VALUES ('a-bad', 'REF-BAD', '', 'doc-m', 'hosp-m', 'br-m', 'da-m', '2026-12-07', '10:20', '10:40', 500, 'confirmed', 'X', '2026-01-01', '2026-01-01')"
                    )
        finally:
            if prev_env is None:
                os.environ.pop("CANTO_DB_PATH", None)
            else:
                os.environ["CANTO_DB_PATH"] = prev_env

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
