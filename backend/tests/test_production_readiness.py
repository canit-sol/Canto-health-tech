"""
Comprehensive Production Readiness Automated Test Suite for CANTO Health Tech.
Tests all requirements:
1. Route 401 Audit (All non-public endpoints require authentication)
2. Cross-Tenant Isolation (Hospital A Admin gets 403/404 on Hospital B resources)
3. Password Security & Token Lifecycle (Min 8 chars, common/email rejection, bcrypt, one-time set-password, reset flow)
4. Rate Limiting (5 failed logins per 5 mins per IP -> 429, X-Forwarded-For proxy support)
5. Full Booking Journey & CRM Tenancy Scoping (Slot disappears, CRM contacts scoped to (hospital_id, phone))
6. Concurrent Double Booking (Simultaneous booking race condition -> exactly one 201, one 409)
7. Schedule Exception / Doctor Leave (Suppresses all slots on leave dates)
8. Non-Blocking Database Backup & Restore with Integrity Verification
"""

import os
import re
import time
import shutil
import unittest
from pathlib import Path
from datetime import date, datetime, timedelta, timezone
from concurrent.futures import ThreadPoolExecutor

TEST_DB_PATH = Path(__file__).resolve().parent / "test_prod_readiness.db"
os.environ["CANTO_DB_PATH"] = str(TEST_DB_PATH)
os.environ["TRUST_PROXY_HEADERS"] = "true"

from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from backend.main import app
from backend.database import get_db, init_db
from backend.auth import (
    create_user_session, hash_password, reset_rate_limit_stores
)
from backend.routers.patient_flow import reset_booking_rate_limits
from backend.scripts.backup_database import create_backup
from backend.scripts.restore_database import restore_database


class TestProductionReadiness(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        os.environ["CANTO_DB_PATH"] = str(TEST_DB_PATH)
        # 1. Clean previous test artifacts
        for p in [TEST_DB_PATH, Path(str(TEST_DB_PATH) + "-wal"), Path(str(TEST_DB_PATH) + "-shm")]:
            if p.exists():
                try:
                    p.unlink()
                except Exception:
                    pass

        # 2. Initialize fresh database schema
        init_db()

        # 3. Seed isolated multi-hospital test fixtures
        now_iso = datetime.now(timezone.utc).isoformat()
        with get_db(immediate=True) as conn:
            # Platform Super Admin
            sa_pw = hash_password("SuperAdminSecretPass123!")
            conn.execute("""
                INSERT INTO profiles (id, email, first_name, last_name, phone, password_hash, created_at, updated_at)
                VALUES ('usr-test-sa', 'superadmin@canto.test', 'Platform', 'SuperAdmin', '+91 99999 00001', ?, ?, ?)
            """, (sa_pw, now_iso, now_iso))
            conn.execute("""
                INSERT INTO user_roles (id, user_id, role_id, granted_at)
                VALUES ('ur-test-sa', 'usr-test-sa', 'super_admin', ?)
            """, (now_iso,))

            # Hospital A
            conn.execute("""
                INSERT INTO hospitals (
                    id, name, legal_name, license_number, slug, tagline, description,
                    contact_email, contact_phone, city, state, postal_code, timezone,
                    is_published, is_active, created_at, updated_at
                ) VALUES (
                    'hosp-a', 'Apollo Hospitals Bangalore', 'Apollo Health Ltd', 'LIC-APOLLO-001',
                    'apollo-bangalore', 'Touching Lives', 'Premier tertiary care hospital.',
                    'admin@apollo.test', '+91 80 2630 4000', 'Bangalore', 'Karnataka', '560076',
                    'Asia/Kolkata', 1, 1, ?, ?
                )
            """, (now_iso, now_iso))

            # Hospital A Branch
            conn.execute("""
                INSERT INTO branches (
                    id, hospital_id, name, code, address_line1, city, state, postal_code,
                    timezone, phone, email, is_active, created_at, slug
                ) VALUES (
                    'br-a1', 'hosp-a', 'Jayanagar Branch', 'JAYANAGAR', '14th Main, 4th Block, Jayanagar',
                    'Bangalore', 'Karnataka', '560011', 'Asia/Kolkata', '+91 80 2630 4001',
                    'jayanagar@apollo.test', 1, ?, 'jayanagar'
                )
            """, (now_iso,))

            # Hospital A Department & Branch Department
            conn.execute("""
                INSERT INTO departments (id, name, code, description, is_active, hospital_id)
                VALUES ('dept-a1', 'Cardiology Department', 'CARDIO', 'Heart & Vascular Care', 1, 'hosp-a')
            """)
            conn.execute("""
                INSERT INTO branch_departments (id, branch_id, department_id, is_active)
                VALUES ('bd-a1', 'br-a1', 'dept-a1', 1)
            """)
            conn.execute("""
                INSERT INTO hospital_specialities (id, hospital_id, speciality_id, name, slug, is_active, created_at)
                VALUES ('hs-a1', 'hosp-a', 'spec-1', 'Cardiology', 'cardiology', 1, ?)
            """, (now_iso,))

            # Hospital A Doctor
            doc_a_pw = hash_password("DoctorPass123456!")
            conn.execute("""
                INSERT INTO profiles (id, email, first_name, last_name, phone, password_hash, created_at, updated_at)
                VALUES ('doc-a1', 'dr.ramesh@apollo.test', 'Ramesh', 'Babu', '+91 98888 11111', ?, ?, ?)
            """, (doc_a_pw, now_iso, now_iso))
            conn.execute("""
                INSERT INTO doctors (
                    id, medical_license_number, qualification, experience_years, bio,
                    consultation_fee, is_verified, created_at
                ) VALUES (
                    'doc-a1', 'KMC-12345', 'MBBS, MD (Med), DM (Cardiology)', 18,
                    'Senior Interventional Cardiologist.', 1000.0, 1, ?
                )
            """, (now_iso,))
            conn.execute("""
                INSERT INTO hospital_doctor_slugs (id, hospital_id, doctor_id, slug, created_at)
                VALUES ('hds-a1', 'hosp-a', 'doc-a1', 'dr-ramesh-babu', ?)
            """, (now_iso,))
            conn.execute("""
                INSERT INTO doctor_assignments (
                    id, doctor_id, branch_department_id, speciality_id, consultation_fee,
                    consultation_mode, start_date, is_active, created_at
                ) VALUES (
                    'da-a1', 'doc-a1', 'bd-a1', 'spec-1', 1000.0,
                    'in_person', '2026-01-01', 1, ?
                )
            """, (now_iso,))
            # Schedule Rule for Doctor A on Mondays (day_of_week=1)
            conn.execute("""
                INSERT INTO schedule_rules (
                    id, doctor_assignment_id, day_of_week, session_type, start_time,
                    end_time, slot_duration_minutes, is_active
                ) VALUES (
                    'sr-a1', 'da-a1', 1, 'morning', '09:00', '17:00', 20, 1
                )
            """)

            # Hospital A Admin Profile and Role
            admin_a_pw = hash_password("AdminAPassword123!")
            conn.execute("""
                INSERT INTO profiles (id, email, first_name, last_name, phone, password_hash, created_at, updated_at)
                VALUES ('usr-admin-a', 'admin@apollo.test', 'Apollo', 'Admin', '+91 99999 11111', ?, ?, ?)
            """, (admin_a_pw, now_iso, now_iso))
            conn.execute("""
                INSERT INTO user_roles (id, user_id, role_id, hospital_id, granted_at)
                VALUES ('ur-admin-a', 'usr-admin-a', 'hospital_admin', 'hosp-a', ?)
            """, (now_iso,))

            # -------------------------------------------------------------
            # Hospital B
            # -------------------------------------------------------------
            conn.execute("""
                INSERT INTO hospitals (
                    id, name, legal_name, license_number, slug, tagline, description,
                    contact_email, contact_phone, city, state, postal_code, timezone,
                    is_published, is_active, created_at, updated_at
                ) VALUES (
                    'hosp-b', 'Manipal Hospitals Bangalore', 'Manipal Health Ltd', 'LIC-MANIPAL-002',
                    'manipal-hospital', 'Lifes On', 'Renowned quaternary healthcare network.',
                    'admin@manipal.test', '+91 80 2502 4444', 'Bangalore', 'Karnataka', '560017',
                    'Asia/Kolkata', 1, 1, ?, ?
                )
            """, (now_iso, now_iso))

            # Hospital B Branch
            conn.execute("""
                INSERT INTO branches (
                    id, hospital_id, name, code, address_line1, city, state, postal_code,
                    timezone, phone, email, is_active, created_at, slug
                ) VALUES (
                    'br-b1', 'hosp-b', 'Old Airport Road', 'AIRPORT-RD', '98, HAL Old Airport Rd, Kodihalli',
                    'Bangalore', 'Karnataka', '560017', 'Asia/Kolkata', '+91 80 2502 4445',
                    'airportrd@manipal.test', 1, ?, 'old-airport-rd'
                )
            """, (now_iso,))

            # Hospital B Department & Branch Department
            conn.execute("""
                INSERT INTO departments (id, name, code, description, is_active, hospital_id)
                VALUES ('dept-b1', 'Manipal Cardiology Department', 'MANIPAL-CARDIO', 'Heart Center', 1, 'hosp-b')
            """)
            conn.execute("""
                INSERT INTO branch_departments (id, branch_id, department_id, is_active)
                VALUES ('bd-b1', 'br-b1', 'dept-b1', 1)
            """)
            conn.execute("""
                INSERT INTO hospital_specialities (id, hospital_id, speciality_id, name, slug, is_active, created_at)
                VALUES ('hs-b1', 'hosp-b', 'spec-1', 'Cardiology', 'cardiology', 1, ?)
            """, (now_iso,))

            # Hospital B Doctor
            doc_b_pw = hash_password("DoctorPassB123456!")
            conn.execute("""
                INSERT INTO profiles (id, email, first_name, last_name, phone, password_hash, created_at, updated_at)
                VALUES ('doc-b1', 'dr.sunil@manipal.test', 'Sunil', 'Rao', '+91 97777 22222', ?, ?, ?)
            """, (doc_b_pw, now_iso, now_iso))
            conn.execute("""
                INSERT INTO doctors (
                    id, medical_license_number, qualification, experience_years, bio,
                    consultation_fee, is_verified, created_at
                ) VALUES (
                    'doc-b1', 'KMC-67890', 'MBBS, MD, DM (Cardiology)', 14,
                    'Senior Consultant Cardiologist.', 1200.0, 1, ?
                )
            """, (now_iso,))
            conn.execute("""
                INSERT INTO hospital_doctor_slugs (id, hospital_id, doctor_id, slug, created_at)
                VALUES ('hds-b1', 'hosp-b', 'doc-b1', 'dr-sunil-rao', ?)
            """, (now_iso,))
            conn.execute("""
                INSERT INTO doctor_assignments (
                    id, doctor_id, branch_department_id, speciality_id, consultation_fee,
                    consultation_mode, start_date, is_active, created_at
                ) VALUES (
                    'da-b1', 'doc-b1', 'bd-b1', 'spec-1', 1200.0,
                    'in_person', '2026-01-01', 1, ?
                )
            """, (now_iso,))
            # Schedule Rule for Doctor B on Mondays (day_of_week=1)
            conn.execute("""
                INSERT INTO schedule_rules (
                    id, doctor_assignment_id, day_of_week, session_type, start_time,
                    end_time, slot_duration_minutes, is_active
                ) VALUES (
                    'sr-b1', 'da-b1', 1, 'morning', '09:00', '17:00', 20, 1
                )
            """)

            # Hospital B Admin Profile and Role
            admin_b_pw = hash_password("AdminBPassword123!")
            conn.execute("""
                INSERT INTO profiles (id, email, first_name, last_name, phone, password_hash, created_at, updated_at)
                VALUES ('usr-admin-b', 'admin@manipal.test', 'Manipal', 'Admin', '+91 99999 22222', ?, ?, ?)
            """, (admin_b_pw, now_iso, now_iso))
            conn.execute("""
                INSERT INTO user_roles (id, user_id, role_id, hospital_id, granted_at)
                VALUES ('ur-admin-b', 'usr-admin-b', 'hospital_admin', 'hosp-b', ?)
            """, (now_iso,))

            # Hospital B Appointment
            conn.execute("""
                INSERT INTO appointments (
                    id, booking_reference, digital_token, patient_id, doctor_id,
                    hospital_id, branch_id, doctor_assignment_id, slot_id,
                    appointment_date, start_time, end_time, consultation_type,
                    consultation_fee, currency, status, chief_complaint,
                    patient_name, patient_phone, patient_notes, created_at, updated_at
                ) VALUES (
                    'appt-b1', 'CANTO-MANIPAL-01', 'TK-01', '', 'doc-b1',
                    'hosp-b', 'br-b1', 'da-b1', 'slot-b1',
                    '2026-12-07', '09:00', '09:20', 'in_person',
                    1200.0, 'INR', 'booked', 'Chest pain check',
                    'Anand Verma', '+91 94444 33333', 'Referred by GP', ?, ?
                )
            """, (now_iso, now_iso))

            # Hospital B CRM Contact
            conn.execute("""
                INSERT INTO crm_contacts (
                    id, hospital_id, phone, name, branch_id, doctor_id, source,
                    last_booking_date, booking_count, created_at, updated_at
                ) VALUES (
                    'crm-b1', 'hosp-b', '+91 94444 33333', 'Anand Verma',
                    'br-b1', 'doc-b1', 'patient_booking',
                    '2026-12-07', 1, ?, ?
                )
            """, (now_iso, now_iso))

        # 4. Generate persistent sessions
        cls.client = TestClient(app)
        cls.sa_token = create_user_session("usr-test-sa")
        cls.admin_a_token = create_user_session("usr-admin-a")
        cls.admin_b_token = create_user_session("usr-admin-b")

    @classmethod
    def tearDownClass(cls):
        os.environ.pop("CANTO_DB_PATH", None)
        for p in [TEST_DB_PATH, Path(str(TEST_DB_PATH) + "-wal"), Path(str(TEST_DB_PATH) + "-shm")]:
            if p.exists():
                try:
                    p.unlink()
                except Exception:
                    pass

    def setUp(self):
        os.environ["CANTO_DB_PATH"] = str(TEST_DB_PATH)
        reset_rate_limit_stores()
        reset_booking_rate_limits()

    # =========================================================================
    # TEST 1: ROUTE 401 AUDIT
    # =========================================================================
    def test_01_route_401_audit(self):
        """
        Enumerate all routes in app. Every route except public patient flow,
        health, and login/password endpoints must return 401 without a valid token.
        """
        all_routes = []
        for r in app.routes:
            if isinstance(r, APIRoute):
                all_routes.append((list(r.methods), r.path))
            elif hasattr(r, "original_router"):
                for sub in r.original_router.routes:
                    if isinstance(sub, APIRoute):
                        all_routes.append((list(sub.methods), sub.path))

        public_patterns = [
            r"^/api/health$",
            r"^/api/catalyst/health$",
            r"^/api/auth/login$",
            r"^/api/auth/forgot-password$",
            r"^/api/auth/reset-password$",
            r"^/api/auth/set-password$",
            r"^/api/catalyst/developer/login$",
            r"^/api/catalyst/hospital-admin/login$",
            r"^/api/catalyst/hospital-admin/invite/",
            r"^/api/catalyst/hospital-admin/activate$",
            r"^/api/catalyst/public/doctors/",
            r"^/api/catalyst/public/hospitals/",
            r"^/api/catalyst/public/flow/(?!admin/)",
        ]

        def is_public(path: str) -> bool:
            return any(re.search(pat, path) for pat in public_patterns)

        unprotected = []
        for methods, path in all_routes:
            if is_public(path):
                continue
            sample_path = re.sub(r"\{[^}]+\}", "test-sample-id", path)
            for m in methods:
                if m in ("OPTIONS", "HEAD"):
                    continue
                func = getattr(self.client, m.lower())
                resp = func(sample_path)
                if resp.status_code != 401:
                    unprotected.append((m, path, resp.status_code, resp.text[:100]))

        self.assertEqual(
            len(unprotected), 0,
            f"The following routes failed the 401 security audit: {unprotected}"
        )

    # =========================================================================
    # TEST 2: CROSS-TENANT ISOLATION (Hospital A vs Hospital B)
    # =========================================================================
    def test_02_cross_tenant_isolation(self):
        """
        Hospital A Admin must receive 403 Forbidden or 404 Not Found when attempting
        to access, create, or query Hospital B's branches, doctors, appointments, or CRM contacts.
        """
        headers_a = {"Authorization": f"Bearer {self.admin_a_token}"}

        # 1. Access Hospital B profile
        res = self.client.get("/api/hospitals/manipal-hospital", headers=headers_a)
        self.assertEqual(res.status_code, 403)

        # 2. Filter branches by Hospital B
        res = self.client.get("/api/branches?hospital_id=hosp-b", headers=headers_a)
        self.assertEqual(res.status_code, 403)

        # 3. Access Hospital B branch by ID
        res = self.client.get("/api/branches/br-b1", headers=headers_a)
        self.assertEqual(res.status_code, 403)

        # 4. Attempt to create branch under Hospital B
        res = self.client.post("/api/branches", headers=headers_a, json={
            "hospital_id": "hosp-b",
            "name": "Unauthorized Rogue Branch",
            "code": "ROGUE",
            "address_line1": "Unknown",
            "city": "Bangalore",
            "state": "Karnataka",
            "postal_code": "560001",
            "timezone": "Asia/Kolkata",
            "phone": "+91 99999 99999",
            "email": "rogue@test.com"
        })
        self.assertEqual(res.status_code, 403)

        # 5. Filter doctors by Hospital B
        res = self.client.get("/api/doctors?hospital_id=hosp-b", headers=headers_a)
        self.assertEqual(res.status_code, 403)

        # 6. Access Hospital B doctor details
        res = self.client.get("/api/doctors/doc-b1", headers=headers_a)
        self.assertEqual(res.status_code, 403)

        # 7. Attempt to create doctor under Hospital B
        res = self.client.post("/api/doctors", headers=headers_a, json={
            "hospital_id": "hosp-b",
            "email": "rogue.doctor@test.com",
            "first_name": "Rogue",
            "last_name": "Doctor",
            "phone": "+91 99999 88888",
            "medical_license_number": "LIC-ROGUE-01",
            "qualification": "MBBS",
            "experience_years": 5,
            "bio": "Unauthorized doctor.",
            "consultation_fee": 500.0,
            "branch_id": "br-b1",
            "department_id": "dept-b1",
            "speciality_id": "spec-1"
        })
        self.assertEqual(res.status_code, 403)

        # 8. Filter appointments by Hospital B
        res = self.client.get("/api/appointments?hospital_id=hosp-b", headers=headers_a)
        self.assertEqual(res.status_code, 403)

        # 9. Access Hospital B appointment by ID
        res = self.client.get("/api/appointments/appt-b1", headers=headers_a)
        self.assertEqual(res.status_code, 403)

        # 10. Filter CRM contacts by Hospital B
        res = self.client.get("/api/crm/contacts?hospital_id=hosp-b", headers=headers_a)
        self.assertEqual(res.status_code, 403)

        # 11. Access Hospital B CRM contact by ID
        res = self.client.get("/api/crm/contacts/crm-b1", headers=headers_a)
        self.assertEqual(res.status_code, 403)

        # 12. Create schedule rule under Hospital B assignment
        res = self.client.post("/api/schedules/rules", headers=headers_a, json={
            "doctor_assignment_id": "da-b1",
            "day_of_week": 2,
            "session_type": "morning",
            "start_time": "09:00",
            "end_time": "13:00",
            "slot_duration_minutes": 20
        })
        self.assertEqual(res.status_code, 403)

        # 13. Create schedule exception for Hospital B
        res = self.client.post("/api/schedules/exceptions", headers=headers_a, json={
            "hospital_id": "hosp-b",
            "exception_date": "2026-12-25",
            "session_type": "full_day",
            "exception_type": "hospital_holiday",
            "reason": "Christmas Holiday"
        })
        self.assertEqual(res.status_code, 403)

    # =========================================================================
    # TEST 3: PASSWORD SECURITY & TOKEN LIFECYCLE
    # =========================================================================
    def test_03_password_security_and_token_lifecycle(self):
        """
        - Empty or NULL password_hash rejects login (HTTP 401).
        - Minimum password length >= 8 characters (HTTP 422).
        - Rejects common passwords and passwords matching user email (HTTP 422).
        - One-time set-password token generated on admin creation, expires/single-use.
        - Password reset flow works and invalidates old credentials.
        """
        now_iso = datetime.now(timezone.utc).isoformat()
        with get_db(immediate=True) as conn:
            # User with empty password hash
            conn.execute("""
                INSERT INTO profiles (id, email, first_name, last_name, phone, password_hash, created_at, updated_at)
                VALUES ('usr-empty-pw', 'empty.hash@apollo.test', 'Empty', 'Hash', '+91 91111 00000', '', ?, ?)
            """, (now_iso, now_iso))
            conn.execute("""
                INSERT INTO user_roles (id, user_id, role_id, hospital_id, granted_at)
                VALUES ('ur-empty-pw', 'usr-empty-pw', 'hospital_admin', 'hosp-a', ?)
            """, (now_iso,))

        # 1. Login with empty hash must be rejected
        res = self.client.post("/api/auth/login", json={
            "email": "empty.hash@apollo.test",
            "password": "AnyRandomPassword123!"
        })
        self.assertEqual(res.status_code, 401)

        # 2. Reject short password (< 8 chars)
        res_short = self.client.post("/api/auth/set-password", json={
            "token": "dummy-token",
            "new_password": "7charss"
        })
        self.assertEqual(res_short.status_code, 422)

        # 2b. Reject common password
        res_common = self.client.post("/api/auth/set-password", json={
            "token": "dummy-token",
            "new_password": "password123"
        })
        self.assertEqual(res_common.status_code, 422)
        self.assertIn("common", res_common.json()["detail"].lower())

        # 3. Create new hospital admin and verify 24h set-password link
        headers_a = {"Authorization": f"Bearer {self.admin_a_token}"}
        res_create_admin = self.client.post("/api/hospitals/hosp-a/admins", headers=headers_a, json={
            "email": "dr.onboarding@apollo.test",
            "first_name": "Onboarding",
            "last_name": "Clinician",
            "phone": "+91 92222 33333"
        })
        self.assertEqual(res_create_admin.status_code, 200)
        data = res_create_admin.json()
        self.assertTrue(data.get("set_password_token"))
        token = data["set_password_token"]

        # 3b. Reject password equal to user's email address (token must remain unused)
        res_email_pw = self.client.post("/api/auth/set-password", json={
            "token": token,
            "new_password": "DR.ONBOARDING@APOLLO.TEST"
        })
        self.assertEqual(res_email_pw.status_code, 422)
        self.assertIn("email", res_email_pw.json()["detail"].lower())

        # Activate with valid 8-char password (first use -> 200)
        res_activate = self.client.post("/api/auth/set-password", json={
            "token": token,
            "new_password": "Ck9!mPx2"
        })
        self.assertEqual(res_activate.status_code, 200)

        # Reusing the one-time token must fail (HTTP 400)
        res_reuse = self.client.post("/api/auth/set-password", json={
            "token": token,
            "new_password": "Ck9!mPx2"
        })
        self.assertEqual(res_reuse.status_code, 400)

        # Successfully log in with new 8-char password
        res_login_new = self.client.post("/api/auth/login", json={
            "email": "dr.onboarding@apollo.test",
            "password": "Ck9!mPx2"
        })
        self.assertEqual(res_login_new.status_code, 200)
        self.assertTrue(res_login_new.json().get("token"))

        # 4. Password reset flow
        res_forgot = self.client.post("/api/auth/forgot-password", json={
            "email": "dr.onboarding@apollo.test"
        })
        self.assertEqual(res_forgot.status_code, 200)
        reset_token = res_forgot.json().get("reset_token")
        self.assertTrue(reset_token)

        # Reject common password on reset-password without consuming token
        res_reset_common = self.client.post("/api/auth/reset-password", json={
            "token": reset_token,
            "new_password": "12345678"
        })
        self.assertEqual(res_reset_common.status_code, 422)

        # Complete reset with strong password
        res_reset = self.client.post("/api/auth/reset-password", json={
            "token": reset_token,
            "new_password": "UpdatedPassword999!"
        })
        self.assertEqual(res_reset.status_code, 200)

        # Old password must now fail
        res_old_fail = self.client.post("/api/auth/login", json={
            "email": "dr.onboarding@apollo.test",
            "password": "Ck9!mPx2"
        })
        self.assertEqual(res_old_fail.status_code, 401)

        # New password succeeds
        res_new_succ = self.client.post("/api/auth/login", json={
            "email": "dr.onboarding@apollo.test",
            "password": "UpdatedPassword999!"
        })
        self.assertEqual(res_new_succ.status_code, 200)

        # 5. Verify setup_super_admin rules too
        from scripts.setup_super_admin import setup_super_admin
        with self.assertRaises(ValueError):
            setup_super_admin("Admin", "sa.check@canto.test", "short")
        with self.assertRaises(ValueError):
            setup_super_admin("Admin", "sa.check@canto.test", "welcome123")
        with self.assertRaises(ValueError):
            setup_super_admin("Admin", "sa.check@canto.test", "sa.check@canto.test")

    # =========================================================================
    # TEST 4: RATE LIMITING & PROXY IP EXTRACTION
    # =========================================================================
    def test_04_rate_limiting(self):
        """
        - 5 failed login attempts per 5 minutes per IP -> 6th attempt returns HTTP 429.
        - Respects X-Forwarded-For client IP when behind proxy.
        - Different client IP is not blocked.
        """
        test_ip = "198.51.100.1"
        alt_ip = "198.51.100.2"
        headers_proxy = {"X-Forwarded-For": f"{test_ip}, 10.0.0.1"}

        # 5 failed login attempts
        for i in range(5):
            res = self.client.post(
                "/api/auth/login",
                headers=headers_proxy,
                json={"email": "admin@apollo.test", "password": "WrongPassword999!"}
            )
            self.assertEqual(res.status_code, 401, f"Attempt {i+1} should return 401")

        # 6th attempt from the same client IP must be rate-limited (HTTP 429)
        res_blocked = self.client.post(
            "/api/auth/login",
            headers=headers_proxy,
            json={"email": "admin@apollo.test", "password": "WrongPassword999!"}
        )
        self.assertEqual(res_blocked.status_code, 429)

        # A different client IP is NOT blocked
        res_alt = self.client.post(
            "/api/auth/login",
            headers={"X-Forwarded-For": f"{alt_ip}, 10.0.0.1"},
            json={"email": "alt.doctor@apollo.test", "password": "WrongPassword999!"}
        )
        self.assertEqual(res_alt.status_code, 401)

    # =========================================================================
    # TEST 5: FULL BOOKING JOURNEY & CRM ISOLATION
    # =========================================================================
    def test_05_full_booking_journey_and_crm_isolation(self):
        """
        End-to-end patient booking journey:
        Hospital -> Branch -> Speciality -> Doctor -> Slots -> Book
        - Confirms slot disappears after booking
        - Confirms patient name and phone appear in crm_contacts with hospital, branch, doctor
        - Confirms double-booking the same slot fails (HTTP 409)
        - Patient booking at Hospital B with same phone does NOT overwrite Hospital A's contact
        - Hospital A Admin can only see Hospital A's CRM contact
        """
        # 1. Fetch available slots for Doctor A on strictly future Monday
        today_d = date.today()
        future_monday = (today_d + timedelta(days=(7 - today_d.weekday()) or 7)).isoformat()
        res_slots = self.client.get(
            f"/api/catalyst/public/flow/apollo-bangalore/doctors/dr-ramesh-babu/slots?branch_slug=jayanagar&date={future_monday}"
        )
        self.assertEqual(res_slots.status_code, 200)
        slots_data = res_slots.json()
        slot_times = [s["start_time"] for s in slots_data.get("slots", [])]
        self.assertIn("10:00", slot_times)

        # 2. Book slot 10:00
        patient_phone = "+91 98765 12345"
        book_payload = {
            "hospital_slug": "apollo-bangalore",
            "branch_slug": "jayanagar",
            "speciality_slug": "cardiology",
            "doctor_slug": "dr-ramesh-babu",
            "appointment_date": future_monday,
            "start_time": "10:00",
            "end_time": "10:20",
            "patient_name": "Priya Sharma",
            "patient_phone": patient_phone,
            "patient_notes": "Cardiac palpitation consultation"
        }
        res_book = self.client.post("/api/catalyst/public/flow/book", json=book_payload)
        self.assertEqual(res_book.status_code, 201)
        data = res_book.json()
        self.assertTrue(data.get("success"))
        self.assertTrue(data.get("digital_token").startswith("TK-"))

        # 3. Confirm slot 10:00 disappeared from available slots
        res_slots_after = self.client.get(
            f"/api/catalyst/public/flow/apollo-bangalore/doctors/dr-ramesh-babu/slots?branch_slug=jayanagar&date={future_monday}"
        )
        slots_after = [s["start_time"] for s in res_slots_after.json().get("slots", [])]
        self.assertNotIn("10:00", slots_after)

        # 4. Verify CRM contact in database
        with get_db() as conn:
            crm_row = conn.execute(
                "SELECT * FROM crm_contacts WHERE hospital_id = 'hosp-a' AND phone = ?",
                (patient_phone,)
            ).fetchone()
            self.assertIsNotNone(crm_row)
            self.assertEqual(crm_row["name"], "Priya Sharma")
            self.assertEqual(crm_row["branch_id"], "br-a1")
            self.assertEqual(crm_row["doctor_id"], "doc-a1")

        # 5. Attempting to double-book the same slot fails (HTTP 409 Conflict)
        res_double_book = self.client.post("/api/catalyst/public/flow/book", json=book_payload)
        self.assertEqual(res_double_book.status_code, 409)

        # 6. Same patient phone books at Hospital B -> must create separate row scoped to hosp-b
        book_payload_b = {
            "hospital_slug": "manipal-hospital",
            "branch_slug": "old-airport-rd",
            "speciality_slug": "cardiology",
            "doctor_slug": "dr-sunil-rao",
            "appointment_date": future_monday,
            "start_time": "10:00",
            "end_time": "10:20",
            "patient_name": "Priya Sharma (Manipal)",
            "patient_phone": patient_phone,
            "patient_notes": "Second opinion"
        }
        res_book_b = self.client.post("/api/catalyst/public/flow/book", json=book_payload_b)
        self.assertEqual(res_book_b.status_code, 201)

        # Verify BOTH CRM rows exist independently in SQLite
        with get_db() as conn:
            rows = conn.execute(
                "SELECT hospital_id, name, phone FROM crm_contacts WHERE phone = ? ORDER BY hospital_id ASC",
                (patient_phone,)
            ).fetchall()
            self.assertEqual(len(rows), 2)
            self.assertEqual(rows[0]["hospital_id"], "hosp-a")
            self.assertEqual(rows[0]["name"], "Priya Sharma")
            self.assertEqual(rows[1]["hospital_id"], "hosp-b")
            self.assertEqual(rows[1]["name"], "Priya Sharma (Manipal)")

        # 7. Scoped CRM API listing: Hospital A Admin only sees Hospital A contacts
        headers_a = {"Authorization": f"Bearer {self.admin_a_token}"}
        res_crm_a = self.client.get("/api/crm/contacts", headers=headers_a)
        self.assertEqual(res_crm_a.status_code, 200)
        contacts_a = res_crm_a.json()
        for c in contacts_a:
            self.assertEqual(c["hospital_id"], "hosp-a")

        headers_b = {"Authorization": f"Bearer {self.admin_b_token}"}
        res_crm_b = self.client.get("/api/crm/contacts", headers=headers_b)
        self.assertEqual(res_crm_b.status_code, 200)
        contacts_b = res_crm_b.json()
        for c in contacts_b:
            self.assertEqual(c["hospital_id"], "hosp-b")

    # =========================================================================
    # TEST 6: CONCURRENT DOUBLE-BOOKING RACE CONDITION
    # =========================================================================
    def test_06_concurrent_double_booking(self):
        """
        Two simultaneous booking requests for the exact same slot:
        Exactly one must succeed (HTTP 201) and the second must receive HTTP 409 Conflict.
        """
        today_d = date.today()
        future_monday = (today_d + timedelta(days=(7 - today_d.weekday()) or 7)).isoformat()
        target_slot = "14:00"
        payload_1 = {
            "hospital_slug": "apollo-bangalore",
            "branch_slug": "jayanagar",
            "speciality_slug": "cardiology",
            "doctor_slug": "dr-ramesh-babu",
            "appointment_date": future_monday,
            "start_time": target_slot,
            "end_time": "14:20",
            "patient_name": "Concurrent Patient One",
            "patient_phone": "+91 97777 00001",
            "patient_notes": "First caller"
        }
        payload_2 = {
            "hospital_slug": "apollo-bangalore",
            "branch_slug": "jayanagar",
            "speciality_slug": "cardiology",
            "doctor_slug": "dr-ramesh-babu",
            "appointment_date": future_monday,
            "start_time": target_slot,
            "end_time": "14:20",
            "patient_name": "Concurrent Patient Two",
            "patient_phone": "+91 97777 00002",
            "patient_notes": "Second caller"
        }

        def make_booking(payload):
            client = TestClient(app)
            return client.post("/api/catalyst/public/flow/book", json=payload)

        with ThreadPoolExecutor(max_workers=2) as executor:
            f1 = executor.submit(make_booking, payload_1)
            f2 = executor.submit(make_booking, payload_2)
            r1 = f1.result()
            r2 = f2.result()

        status_codes = sorted([r1.status_code, r2.status_code])
        self.assertEqual(
            status_codes, [201, 409],
            f"Expected exactly one 201 and one 409 under concurrency, got: {[r1.status_code, r2.status_code]}"
        )

        # Verify only 1 appointment exists in database for this assignment & slot
        with get_db() as conn:
            appts = conn.execute(
                """
                SELECT id, patient_name FROM appointments
                WHERE doctor_assignment_id = 'da-a1' AND appointment_date = ? AND start_time = ?
                """,
                (future_monday, target_slot)
            ).fetchall()
            self.assertEqual(len(appts), 1)

    # =========================================================================
    # TEST 7: SCHEDULE EXCEPTION / DOCTOR LEAVE SUPPRESSION
    # =========================================================================
    def test_07_schedule_exception_leave_suppression(self):
        """
        Creating a doctor leave exception for a date suppresses all slots for that doctor on that date.
        """
        # 1. Verify slots exist on future Monday (+7 days after future_monday)
        today_d = date.today()
        future_monday = today_d + timedelta(days=(7 - today_d.weekday()) or 7)
        leave_monday = (future_monday + timedelta(days=7)).isoformat()
        res_before = self.client.get(
            f"/api/catalyst/public/flow/apollo-bangalore/doctors/dr-ramesh-babu/slots?branch_slug=jayanagar&date={leave_monday}"
        )
        self.assertEqual(res_before.status_code, 200)
        self.assertGreater(res_before.json().get("available_count", 0), 0)

        # 2. Add doctor leave exception
        headers_a = {"Authorization": f"Bearer {self.admin_a_token}"}
        res_ex = self.client.post("/api/schedules/exceptions", headers=headers_a, json={
            "doctor_assignment_id": "da-a1",
            "hospital_id": "hosp-a",
            "branch_id": "br-a1",
            "exception_date": leave_monday,
            "session_type": "full_day",
            "exception_type": "doctor_leave",
            "reason": "Attending Annual Cardiology Conference"
        })
        self.assertEqual(res_ex.status_code, 200)

        # 3. Verify all slots on that date are now suppressed
        res_after = self.client.get(
            f"/api/catalyst/public/flow/apollo-bangalore/doctors/dr-ramesh-babu/slots?branch_slug=jayanagar&date={leave_monday}"
        )
        self.assertEqual(res_after.status_code, 200)
        data = res_after.json()
        self.assertEqual(data.get("available_count"), 0)
        self.assertEqual(len(data.get("slots", [])), 0)

    # =========================================================================
    # TEST 8: NON-BLOCKING BACKUP & RESTORE INTEGRITY
    # =========================================================================
    def test_08_backup_and_restore_verification(self):
        """
        Create non-blocking backup with conn.backup(), verify PRAGMA integrity check,
        compress to .db.gz, then restore into a staging DB and verify integrity.
        """
        backup_dir = Path(__file__).resolve().parent / "test_backups"
        restored_db = Path(__file__).resolve().parent / "test_restored.db"

        try:
            # 1. Create backup
            gz_path = create_backup(
                db_path=TEST_DB_PATH,
                backup_dir=backup_dir,
                retention_count=5
            )
            self.assertTrue(gz_path.exists())
            self.assertGreater(gz_path.stat().st_size, 0)

            # 2. Restore into target DB
            restore_database(
                backup_file=gz_path,
                target_db=restored_db
            )
            self.assertTrue(restored_db.exists())

            # 3. Verify data in restored database
            os.environ["CANTO_DB_PATH"] = str(restored_db)
            with get_db() as conn:
                hosp_count = conn.execute("SELECT COUNT(*) FROM hospitals").fetchone()[0]
                self.assertEqual(hosp_count, 2)
                branch_count = conn.execute("SELECT COUNT(*) FROM branches").fetchone()[0]
                self.assertEqual(branch_count, 2)
                integrity = conn.execute("PRAGMA integrity_check").fetchone()[0]
                self.assertEqual(integrity, "ok")
        finally:
            os.environ["CANTO_DB_PATH"] = str(TEST_DB_PATH)
            if backup_dir.exists():
                shutil.rmtree(backup_dir, ignore_errors=True)
            for p in [restored_db, Path(str(restored_db) + "-pre_restore_bak")]:
                if p.exists():
                    try:
                        p.unlink()
                    except Exception:
                        pass

    # =========================================================================
    # TEST 9: SETUP SUPER ADMIN TRANSACTIONALITY, IDEMPOTENCY & CLEANUP
    # =========================================================================
    def test_09_setup_super_admin_transactional_and_idempotent(self):
        """
        - Fresh init_db() must never create usr-super-admin.
        - setup_super_admin inserts all required user_roles columns (including granted_at UTC ISO).
        - Cleans usr-super-admin, duplicate email profiles, and orphan profiles with no role.
        - Re-running with the same email updates the existing profile and keeps exactly 1 super_admin role.
        - A mid-transaction failure rolls back completely without leaving half-created profiles.
        """
        import sqlite3
        from backend.auth import verify_password
        from scripts.setup_super_admin import setup_super_admin

        temp_db = Path(__file__).resolve().parent / "test_setup_sa.db"
        orig_env = os.environ.get("CANTO_DB_PATH")
        try:
            for p in [temp_db, Path(str(temp_db) + "-wal"), Path(str(temp_db) + "-shm")]:
                if p.exists():
                    p.unlink()

            os.environ["CANTO_DB_PATH"] = str(temp_db)
            init_db()

            with get_db(immediate=True, db_path=temp_db) as conn:
                self.assertIsNone(
                    conn.execute("SELECT 1 FROM profiles WHERE id = 'usr-super-admin'").fetchone(),
                    "init_db must never seed usr-super-admin"
                )
                now_iso = datetime.now(timezone.utc).isoformat()
                # Seed legacy demo account, case-variant duplicate, and orphan profile
                conn.execute(
                    "INSERT INTO profiles (id, email, first_name, last_name, created_at, updated_at) VALUES ('usr-super-admin', 'admin@cantohealth.io', 'Demo', 'Admin', ?, ?)",
                    (now_iso, now_iso)
                )
                conn.execute(
                    "INSERT INTO user_roles (id, user_id, role_id, granted_at) VALUES ('ur-demo', 'usr-super-admin', 'super_admin', ?)",
                    (now_iso,)
                )
                conn.execute(
                    "INSERT INTO profiles (id, email, first_name, last_name, created_at, updated_at) VALUES ('usr-dup-1', 'sa.throwaway@canto.test', 'Old', 'One', ?, ?)",
                    (now_iso, now_iso)
                )
                conn.execute(
                    "INSERT INTO profiles (id, email, first_name, last_name, created_at, updated_at) VALUES ('usr-dup-2', 'SA.Throwaway@Canto.Test', 'Old', 'Two', ?, ?)",
                    (now_iso, now_iso)
                )
                conn.execute(
                    "INSERT INTO profiles (id, email, first_name, last_name, created_at, updated_at) VALUES ('usr-orphan', 'orphan.user@canto.test', 'Orphan', 'User', ?, ?)",
                    (now_iso, now_iso)
                )

            # First run: updates/deduplicates target, assigns super_admin with granted_at, cleans demo + orphan
            uid1 = setup_super_admin(
                "Throwaway Admin",
                "sa.throwaway@canto.test",
                "Str0ng!Pass#1",
                db_path=str(temp_db)
            )

            with get_db(db_path=temp_db) as conn:
                self.assertIsNone(conn.execute("SELECT 1 FROM profiles WHERE id = 'usr-super-admin'").fetchone())
                self.assertIsNone(conn.execute("SELECT 1 FROM profiles WHERE id = 'usr-orphan'").fetchone())

                prows = conn.execute(
                    "SELECT * FROM profiles WHERE lower(email) = 'sa.throwaway@canto.test'"
                ).fetchall()
                self.assertEqual(len(prows), 1)
                self.assertEqual(prows[0]["id"], uid1)
                self.assertTrue(verify_password("Str0ng!Pass#1", prows[0]["password_hash"]))

                rrows = conn.execute(
                    "SELECT * FROM user_roles WHERE user_id = ? AND role_id = 'super_admin'",
                    (uid1,)
                ).fetchall()
                self.assertEqual(len(rrows), 1)
                self.assertTrue(rrows[0]["granted_at"])
                parsed_dt = datetime.fromisoformat(rrows[0]["granted_at"])
                self.assertIsNotNone(parsed_dt.tzinfo)

                # Simulate an active session to confirm re-run invalidates it
                conn.execute(
                    "INSERT INTO user_sessions (token, user_id, expires_at, created_at) VALUES ('tok-old-sa', ?, '2099-01-01T00:00:00+00:00', ?)",
                    (uid1, rrows[0]["granted_at"])
                )

            # Second run (re-runnable idempotency): updates name & password, keeps same profile and 1 role row
            uid2 = setup_super_admin(
                "Updated Admin",
                "SA.THROWAWAY@CANTO.TEST",
                "N3wStr0ng!Pass#2",
                db_path=str(temp_db)
            )
            self.assertEqual(uid1, uid2)

            with get_db(db_path=temp_db) as conn:
                prows = conn.execute("SELECT * FROM profiles WHERE lower(email) = 'sa.throwaway@canto.test'").fetchall()
                self.assertEqual(len(prows), 1)
                self.assertEqual(prows[0]["first_name"], "Updated")
                self.assertEqual(prows[0]["last_name"], "Admin")
                self.assertEqual(prows[0]["email"], "sa.throwaway@canto.test")
                self.assertTrue(verify_password("N3wStr0ng!Pass#2", prows[0]["password_hash"]))
                self.assertFalse(verify_password("Str0ng!Pass#1", prows[0]["password_hash"]))

                rrows = conn.execute(
                    "SELECT * FROM user_roles WHERE user_id = ? AND role_id = 'super_admin'",
                    (uid2,)
                ).fetchall()
                self.assertEqual(len(rrows), 1)
                self.assertIsNone(conn.execute("SELECT 1 FROM user_sessions WHERE token = 'tok-old-sa'").fetchone())

            # Simulated failure inside user_roles insert must roll back the entire profile creation too
            with get_db(immediate=True, db_path=temp_db) as conn:
                conn.execute("""
                    CREATE TRIGGER fail_role_insert BEFORE INSERT ON user_roles
                    BEGIN
                        SELECT RAISE(ABORT, 'simulated user_roles failure');
                    END;
                """)

            with self.assertRaises(sqlite3.IntegrityError):
                setup_super_admin(
                    "Rollback User",
                    "rollback.sa@canto.test",
                    "R0llback!Pass#3",
                    db_path=str(temp_db)
                )

            with get_db(db_path=temp_db) as conn:
                self.assertIsNone(
                    conn.execute("SELECT 1 FROM profiles WHERE lower(email) = 'rollback.sa@canto.test'").fetchone(),
                    "Transaction failure must roll back profile creation cleanly"
                )
        finally:
            if orig_env is not None:
                os.environ["CANTO_DB_PATH"] = orig_env
            elif "CANTO_DB_PATH" in os.environ:
                del os.environ["CANTO_DB_PATH"]
            for p in [temp_db, Path(str(temp_db) + "-wal"), Path(str(temp_db) + "-shm")]:
                if p.exists():
                    try:
                        p.unlink()
                    except Exception:
                        pass


if __name__ == "__main__":
    unittest.main()
