"""
Comprehensive Production Readiness Automated Test Suite for CANTO Health Tech
(100% isolated pure-RAM Zoho Catalyst test store).
Tests all requirements:
1. Route 401 Audit (All non-public endpoints require authentication)
2. Cross-Tenant Isolation (Hospital A Admin gets 403/404 on Hospital B resources)
3. Password Security & Token Lifecycle (Min 8 chars, common/email rejection, bcrypt, one-time set-password, reset flow)
4. Rate Limiting (5 failed logins per 5 mins per IP -> 429, X-Forwarded-For proxy support)
5. Full Booking Journey & CRM Tenancy Scoping (Slot disappears, CRM contacts scoped to (hospital_id, phone))
6. Concurrent Double Booking (Simultaneous booking race condition -> exactly one 201, one 409)
7. Schedule Exception / Doctor Leave (Suppresses all slots on leave dates)
8. Catalyst Data Store Unique-Key Enforcement & Outage Fail-Loudly 503 (Zero Local Fallback)
9. Super Admin Setup Idempotency, Cleanup & Outage Protection
"""

import os
import re
import sys
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
os.environ["TRUST_PROXY_HEADERS"] = "true"
os.environ.setdefault("CANTO_MASTER_KEY", "canto-isolated-test-master-key-min-32-chars!")
os.environ.setdefault("CANTO_CRON_SECRET", "canto-isolated-test-cron-secret-value")

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
for _p in (str(BACKEND_DIR), str(ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from auth import create_user_session, hash_password, reset_rate_limit_stores, verify_password
from catalyst_store import CatalystDuplicateError, CatalystUnavailableError, catalyst_store
from catalyst_stratus import catalyst_stratus
from main import app
from routers.patient_flow import reset_booking_rate_limits
from scripts.setup_super_admin import setup_super_admin
from slug_utils import RESERVED_SLUGS


class TestProductionReadiness(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ["TRUST_PROXY_HEADERS"] = "true"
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

        # Seed isolated multi-hospital test fixtures
        now_iso = datetime.now(timezone.utc).isoformat()

        # Platform Super Admin
        sa_pw = hash_password("SuperAdminSecretPass123!")
        catalyst_store.insert(
            "users",
            {
                "id": "usr-test-sa",
                "role_id": "super_admin",
                "email": "superadmin@canto.test",
                "first_name": "Platform",
                "last_name": "SuperAdmin",
                "phone": "+91 99999 00001",
                "password_hash": sa_pw,
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-test-sa",
                "user_id": "usr-test-sa",
                "role_id": "super_admin",
                "granted_at": now_iso,
            },
        )

        # Hospital A
        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-a",
                "name": "Apollo Hospitals Bangalore",
                "legal_name": "Apollo Health Ltd",
                "license_number": "LIC-APOLLO-001",
                "slug": "apollo-bangalore",
                "tagline": "Touching Lives",
                "description": "Premier tertiary care hospital.",
                "contact_email": "admin@apollo.test",
                "contact_phone": "+91 80 2630 4000",
                "city": "Bangalore",
                "state": "Karnataka",
                "postal_code": "560076",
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
                "id": "br-a1",
                "hospital_id": "hosp-a",
                "name": "Jayanagar Branch",
                "code": "JAYANAGAR",
                "address_line1": "14th Main, 4th Block, Jayanagar",
                "city": "Bangalore",
                "state": "Karnataka",
                "postal_code": "560011",
                "timezone": "Asia/Kolkata",
                "phone": "+91 80 2630 4001",
                "email": "jayanagar@apollo.test",
                "is_active": True,
                "created_at": now_iso,
                "slug": "jayanagar",
            },
        )
        catalyst_store.insert(
            "departments",
            {
                "id": "dept-a1",
                "name": "Cardiology Department",
                "code": "CARDIO",
                "description": "Heart & Vascular Care",
                "is_active": True,
                "hospital_id": "hosp-a",
            },
        )
        catalyst_store.insert(
            "branch_departments",
            {
                "id": "bd-a1",
                "branch_id": "br-a1",
                "department_id": "dept-a1",
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "hospital_specialities",
            {
                "id": "hs-a1",
                "hospital_id": "hosp-a",
                "speciality_id": "spec-1",
                "name": "Cardiology",
                "slug": "cardiology",
                "is_active": True,
                "created_at": now_iso,
            },
        )

        # Hospital A Doctor
        doc_a_pw = hash_password("DoctorPass123456!")
        catalyst_store.insert(
            "users",
            {
                "id": "doc-a1",
                "role_id": "doctor",
                "email": "dr.ramesh@apollo.test",
                "first_name": "Ramesh",
                "last_name": "Babu",
                "phone": "+91 98888 11111",
                "password_hash": doc_a_pw,
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctors",
            {
                "id": "doc-a1",
                "user_id": "doc-a1",
                "hospital_id": "hosp-a",
                "medical_license_number": "KMC-12345",
                "qualification": "MBBS, MD (Med), DM (Cardiology)",
                "experience_years": 18,
                "bio": "Senior Interventional Cardiologist.",
                "consultation_fee": 1000.0,
                "is_verified": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospital_doctor_slugs",
            {
                "id": "hds-a1",
                "hospital_id": "hosp-a",
                "doctor_id": "doc-a1",
                "slug": "dr-ramesh-babu",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": "da-a1",
                "doctor_id": "doc-a1",
                "branch_department_id": "bd-a1",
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
                "id": "sr-a1",
                "doctor_assignment_id": "da-a1",
                "day_of_week": 1,
                "session_type": "morning",
                "start_time": "09:00",
                "end_time": "17:00",
                "slot_duration_minutes": 20,
                "is_active": True,
            },
        )

        # Hospital A Admin Profile and Role
        admin_a_pw = hash_password("AdminAPassword123!")
        catalyst_store.insert(
            "users",
            {
                "id": "usr-admin-a",
                "role_id": "hospital_admin",
                "email": "admin@apollo.test",
                "first_name": "Apollo",
                "last_name": "Admin",
                "phone": "+91 99999 11111",
                "password_hash": admin_a_pw,
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-admin-a",
                "user_id": "usr-admin-a",
                "role_id": "hospital_admin",
                "hospital_id": "hosp-a",
                "granted_at": now_iso,
            },
        )

        # -------------------------------------------------------------
        # Hospital B
        # -------------------------------------------------------------
        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-b",
                "name": "Manipal Hospitals Bangalore",
                "legal_name": "Manipal Health Ltd",
                "license_number": "LIC-MANIPAL-002",
                "slug": "manipal-hospital",
                "tagline": "Lifes On",
                "description": "Renowned quaternary healthcare network.",
                "contact_email": "admin@manipal.test",
                "contact_phone": "+91 80 2502 4444",
                "city": "Bangalore",
                "state": "Karnataka",
                "postal_code": "560017",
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
                "id": "br-b1",
                "hospital_id": "hosp-b",
                "name": "Old Airport Road",
                "code": "AIRPORT-RD",
                "address_line1": "98, HAL Old Airport Rd, Kodihalli",
                "city": "Bangalore",
                "state": "Karnataka",
                "postal_code": "560017",
                "timezone": "Asia/Kolkata",
                "phone": "+91 80 2502 4445",
                "email": "airportrd@manipal.test",
                "is_active": True,
                "created_at": now_iso,
                "slug": "old-airport-rd",
            },
        )
        catalyst_store.insert(
            "departments",
            {
                "id": "dept-b1",
                "name": "Manipal Cardiology Department",
                "code": "MANIPAL-CARDIO",
                "description": "Heart Center",
                "is_active": True,
                "hospital_id": "hosp-b",
            },
        )
        catalyst_store.insert(
            "branch_departments",
            {
                "id": "bd-b1",
                "branch_id": "br-b1",
                "department_id": "dept-b1",
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "hospital_specialities",
            {
                "id": "hs-b1",
                "hospital_id": "hosp-b",
                "speciality_id": "spec-1",
                "name": "Cardiology",
                "slug": "cardiology",
                "is_active": True,
                "created_at": now_iso,
            },
        )

        # Hospital B Doctor
        doc_b_pw = hash_password("DoctorPassB123456!")
        catalyst_store.insert(
            "users",
            {
                "id": "doc-b1",
                "role_id": "doctor",
                "email": "dr.sunil@manipal.test",
                "first_name": "Sunil",
                "last_name": "Rao",
                "phone": "+91 97777 22222",
                "password_hash": doc_b_pw,
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctors",
            {
                "id": "doc-b1",
                "user_id": "doc-b1",
                "hospital_id": "hosp-b",
                "medical_license_number": "KMC-67890",
                "qualification": "MBBS, MD, DM (Cardiology)",
                "experience_years": 14,
                "bio": "Senior Consultant Cardiologist.",
                "consultation_fee": 1200.0,
                "is_verified": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospital_doctor_slugs",
            {
                "id": "hds-b1",
                "hospital_id": "hosp-b",
                "doctor_id": "doc-b1",
                "slug": "dr-sunil-rao",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": "da-b1",
                "doctor_id": "doc-b1",
                "branch_department_id": "bd-b1",
                "speciality_id": "spec-1",
                "consultation_fee": 1200.0,
                "consultation_mode": "in_person",
                "start_date": "2026-01-01",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "schedule_rules",
            {
                "id": "sr-b1",
                "doctor_assignment_id": "da-b1",
                "day_of_week": 1,
                "session_type": "morning",
                "start_time": "09:00",
                "end_time": "17:00",
                "slot_duration_minutes": 20,
                "is_active": True,
            },
        )

        # Hospital B Admin Profile and Role
        admin_b_pw = hash_password("AdminBPassword123!")
        catalyst_store.insert(
            "users",
            {
                "id": "usr-admin-b",
                "role_id": "hospital_admin",
                "email": "admin@manipal.test",
                "first_name": "Manipal",
                "last_name": "Admin",
                "phone": "+91 99999 22222",
                "password_hash": admin_b_pw,
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-admin-b",
                "user_id": "usr-admin-b",
                "role_id": "hospital_admin",
                "hospital_id": "hosp-b",
                "granted_at": now_iso,
            },
        )

        # Hospital B Appointment
        catalyst_store.insert(
            "appointments",
            {
                "id": "appt-b1",
                "booking_reference": "CANTO-MANIPAL-01",
                "digital_token": "TK-01",
                "patient_id": "guest",
                "doctor_id": "doc-b1",
                "hospital_id": "hosp-b",
                "branch_id": "br-b1",
                "doctor_assignment_id": "da-b1",
                "slot_id": "slot-b1",
                "appointment_date": "2026-12-07",
                "start_time": "09:00",
                "end_time": "09:20",
                "consultation_type": "in_person",
                "consultation_fee": 1200.0,
                "currency": "INR",
                "status": "booked",
                "chief_complaint": "Chest pain check",
                "patient_name": "Anand Verma",
                "patient_phone": "+91 94444 33333",
                "patient_notes": "Referred by GP",
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )

        # Hospital B CRM Contact
        catalyst_store.insert(
            "crm_contacts",
            {
                "id": "crm-b1",
                "hospital_id": "hosp-b",
                "phone": "+91 94444 33333",
                "name": "Anand Verma",
                "branch_id": "br-b1",
                "doctor_id": "doc-b1",
                "source": "patient_booking",
                "last_booking_date": "2026-12-07",
                "booking_count": 1,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )

        # Generate persistent sessions
        cls.client = TestClient(app)
        cls.sa_token = create_user_session("usr-test-sa")
        cls.admin_a_token = create_user_session("usr-admin-a")
        cls.admin_b_token = create_user_session("usr-admin-b")

    def setUp(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)
        reset_rate_limit_stores()
        reset_booking_rate_limits()

    def tearDown(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)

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
            r"^/$",
            r"^/health$",
            r"^/\{full_path:path\}$",
            r"^/api/health$",
            r"^/api/catalyst/health$",
            r"^/api/auth/login$",
            r"^/api/auth/forgot-password$",
            r"^/api/auth/resend-invite$",
            r"^/api/auth/reset-password$",
            r"^/api/auth/set-password$",
            r"^/api/catalyst/developer/login$",
            r"^/api/catalyst/hospital-admin/login$",
            r"^/api/catalyst/hospital-admin/invite/",
            r"^/api/catalyst/hospital-admin/activate$",
            r"^/api/catalyst/public/doctors/",
            r"^/api/catalyst/public/hospitals/",
            r"^/api/catalyst/public/flow/(?!admin/)",
            r"^/api/uploads/document/download$",
            r"^/api/requirements/submit$",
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
            "email": "rogue@test.com",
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
            "speciality_id": "spec-1",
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
            "slot_duration_minutes": 20,
        })
        self.assertEqual(res.status_code, 403)

        # 13. Create schedule exception for Hospital B
        res = self.client.post("/api/schedules/exceptions", headers=headers_a, json={
            "hospital_id": "hosp-b",
            "exception_date": "2026-12-25",
            "session_type": "full_day",
            "exception_type": "hospital_holiday",
            "reason": "Christmas Holiday",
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
        catalyst_store.insert(
            "users",
            {
                "id": "usr-empty-pw",
                "role_id": "hospital_admin",
                "email": "empty.hash@apollo.test",
                "first_name": "Empty",
                "last_name": "Hash",
                "phone": "+91 91111 00000",
                "password_hash": "",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-empty-pw",
                "user_id": "usr-empty-pw",
                "role_id": "hospital_admin",
                "hospital_id": "hosp-a",
                "granted_at": now_iso,
            },
        )

        # 1. Login with empty hash must be rejected
        res = self.client.post("/api/auth/login", json={
            "email": "empty.hash@apollo.test",
            "password": "AnyRandomPassword123!",
        })
        self.assertEqual(res.status_code, 401)

        # 2. Reject short password (< 8 chars)
        res_short = self.client.post("/api/auth/set-password", json={
            "token": "dummy-token",
            "new_password": "7charss",
        })
        self.assertEqual(res_short.status_code, 422)

        # 2b. Reject common password
        res_common = self.client.post("/api/auth/set-password", json={
            "token": "dummy-token",
            "new_password": "password123",
        })
        self.assertEqual(res_common.status_code, 422)
        self.assertIn("common", res_common.json()["detail"].lower())

        # 3. Only Super Admin can create hospital admins (Hospital Admin gets 403)
        headers_a = {"Authorization": f"Bearer {self.admin_a_token}"}
        res_ha_denied = self.client.post("/api/hospitals/hosp-a/admins", headers=headers_a, json={
            "email": "dr.onboarding@apollo.test",
            "first_name": "Onboarding",
            "last_name": "Clinician",
            "phone": "+91 92222 33333",
        })
        self.assertEqual(res_ha_denied.status_code, 403)

        sa_headers = {"Authorization": f"Bearer {create_user_session('usr-test-sa')}"}
        res_create_admin = self.client.post("/api/hospitals/hosp-a/admins", headers=sa_headers, json={
            "email": "dr.onboarding@apollo.test",
            "first_name": "Onboarding",
            "last_name": "Clinician",
            "phone": "+91 92222 33333",
        })
        self.assertEqual(res_create_admin.status_code, 200)
        data = res_create_admin.json()
        self.assertTrue(data.get("set_password_token"))
        token = data["set_password_token"]

        # 3b. Reject password equal to user's email address (token must remain unused)
        res_email_pw = self.client.post("/api/auth/set-password", json={
            "token": token,
            "new_password": "DR.ONBOARDING@APOLLO.TEST",
        })
        self.assertEqual(res_email_pw.status_code, 422)
        self.assertIn("email", res_email_pw.json()["detail"].lower())

        # Activate with valid 8-char password (first use -> 200)
        res_activate = self.client.post("/api/auth/set-password", json={
            "token": token,
            "new_password": "Ck9!mPx2",
        })
        self.assertEqual(res_activate.status_code, 200)

        # Reusing the one-time token must fail (HTTP 400)
        res_reuse = self.client.post("/api/auth/set-password", json={
            "token": token,
            "new_password": "Ck9!mPx2",
        })
        self.assertEqual(res_reuse.status_code, 400)

        # Successfully log in with new 8-char password
        res_login_new = self.client.post("/api/auth/login", json={
            "email": "dr.onboarding@apollo.test",
            "password": "Ck9!mPx2",
        })
        self.assertEqual(res_login_new.status_code, 200)
        self.assertTrue(res_login_new.json().get("token"))

        # 4. Password reset flow
        res_forgot = self.client.post("/api/auth/forgot-password", json={
            "email": "dr.onboarding@apollo.test",
        })
        self.assertEqual(res_forgot.status_code, 200)
        reset_token = res_forgot.json().get("reset_token")
        self.assertTrue(reset_token)

        # Reject common password on reset-password without consuming token
        res_reset_common = self.client.post("/api/auth/reset-password", json={
            "token": reset_token,
            "new_password": "12345678",
        })
        self.assertEqual(res_reset_common.status_code, 422)

        # Complete reset with strong password
        res_reset = self.client.post("/api/auth/reset-password", json={
            "token": reset_token,
            "new_password": "UpdatedPassword999!",
        })
        self.assertEqual(res_reset.status_code, 200)

        # Old password must now fail
        res_old_fail = self.client.post("/api/auth/login", json={
            "email": "dr.onboarding@apollo.test",
            "password": "Ck9!mPx2",
        })
        self.assertEqual(res_old_fail.status_code, 401)

        # New password succeeds
        res_new_succ = self.client.post("/api/auth/login", json={
            "email": "dr.onboarding@apollo.test",
            "password": "UpdatedPassword999!",
        })
        self.assertEqual(res_new_succ.status_code, 200)

        # 5. Verify setup_super_admin rules too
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
        - Never trusts spoofed leftmost X-Forwarded-For values; uses trusted-proxy-appended IP (TRUSTED_PROXY_COUNT=1).
        - Supports configurable TRUSTED_PROXY_COUNT and falls back to socket address when TRUSTED_PROXY_COUNT=0.
        - Different client IP is not blocked.
        """
        test_ip = "198.51.100.1"
        alt_ip = "198.51.100.2"

        # 5 failed login attempts with DIFFERENT spoofed leftmost X-Forwarded-For IPs
        # All must resolve to the trusted-proxy-appended IP (test_ip)
        for i in range(5):
            res = self.client.post(
                "/api/auth/login",
                headers={"X-Forwarded-For": f"203.0.113.{10 + i}, {test_ip}"},
                json={"email": "admin@apollo.test", "password": "WrongPassword999!"},
            )
            self.assertEqual(res.status_code, 401, f"Attempt {i+1} should return 401")

        # 6th attempt from the same real client IP (even with a new spoofed leftmost IP) must be rate-limited (HTTP 429)
        res_blocked = self.client.post(
            "/api/auth/login",
            headers={"X-Forwarded-For": f"203.0.113.99, {test_ip}"},
            json={"email": "admin@apollo.test", "password": "WrongPassword999!"},
        )
        self.assertEqual(res_blocked.status_code, 429)

        # A different client IP at the trusted proxy position is NOT blocked
        res_alt = self.client.post(
            "/api/auth/login",
            headers={"X-Forwarded-For": f"203.0.113.99, {alt_ip}"},
            json={"email": "alt.doctor@apollo.test", "password": "WrongPassword999!"},
        )
        self.assertEqual(res_alt.status_code, 401)

        # Verify TRUSTED_PROXY_COUNT=2 picks the second-from-right IP and TRUSTED_PROXY_COUNT=0 falls back to socket
        from types import SimpleNamespace
        from auth import get_client_ip
        fake_req = SimpleNamespace(
            headers={"x-forwarded-for": "1.1.1.1, 198.51.100.77, 10.0.0.2"},
            client=SimpleNamespace(host="127.0.0.9"),
        )
        old_val = os.environ.get("TRUSTED_PROXY_COUNT")
        try:
            os.environ["TRUSTED_PROXY_COUNT"] = "2"
            self.assertEqual(get_client_ip(fake_req), "198.51.100.77")
            os.environ["TRUSTED_PROXY_COUNT"] = "0"
            self.assertEqual(get_client_ip(fake_req), "127.0.0.9")
        finally:
            if old_val is None:
                os.environ.pop("TRUSTED_PROXY_COUNT", None)
            else:
                os.environ["TRUSTED_PROXY_COUNT"] = old_val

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
            "patient_notes": "Cardiac palpitation consultation",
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

        # 4. Verify CRM contact in Catalyst Data Store
        crm_row = catalyst_store.find_one("crm_contacts", hospital_id="hosp-a", phone=patient_phone)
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
            "patient_notes": "Second opinion",
        }
        res_book_b = self.client.post("/api/catalyst/public/flow/book", json=book_payload_b)
        self.assertEqual(res_book_b.status_code, 201)

        # Verify BOTH CRM rows exist independently in Catalyst Data Store
        rows = catalyst_store.select(
            "crm_contacts",
            where={"phone": patient_phone},
            order_by="hospital_id",
        )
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
            "patient_notes": "First caller",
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
            "patient_notes": "Second caller",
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

        # Verify only 1 appointment exists in Catalyst Data Store for this assignment & slot
        appts = catalyst_store.select(
            "appointments",
            where={
                "doctor_assignment_id": "da-a1",
                "appointment_date": future_monday,
                "start_time": target_slot,
            },
        )
        self.assertEqual(len(appts), 1)

    # =========================================================================
    # TEST 7: SCHEDULE EXCEPTION / DOCTOR LEAVE SUPPRESSION
    # =========================================================================
    def test_07_schedule_exception_leave_suppression(self):
        """
        Creating a doctor leave exception for a date suppresses all slots for that doctor on that date.
        """
        today_d = date.today()
        future_monday = today_d + timedelta(days=(7 - today_d.weekday()) or 7)
        leave_monday = (future_monday + timedelta(days=7)).isoformat()
        res_before = self.client.get(
            f"/api/catalyst/public/flow/apollo-bangalore/doctors/dr-ramesh-babu/slots?branch_slug=jayanagar&date={leave_monday}"
        )
        self.assertEqual(res_before.status_code, 200)
        self.assertGreater(res_before.json().get("available_count", 0), 0)

        # Add doctor leave exception
        headers_a = {"Authorization": f"Bearer {self.admin_a_token}"}
        res_ex = self.client.post("/api/schedules/exceptions", headers=headers_a, json={
            "doctor_assignment_id": "da-a1",
            "hospital_id": "hosp-a",
            "branch_id": "br-a1",
            "exception_date": leave_monday,
            "session_type": "full_day",
            "exception_type": "doctor_leave",
            "reason": "Attending Annual Cardiology Conference",
        })
        self.assertEqual(res_ex.status_code, 200)

        # Verify all slots on that date are now suppressed
        res_after = self.client.get(
            f"/api/catalyst/public/flow/apollo-bangalore/doctors/dr-ramesh-babu/slots?branch_slug=jayanagar&date={leave_monday}"
        )
        self.assertEqual(res_after.status_code, 200)
        data = res_after.json()
        self.assertEqual(data.get("available_count"), 0)
        self.assertEqual(len(data.get("slots", [])), 0)

    # =========================================================================
    # TEST 8: CATALYST UNIQUE-KEY ENFORCEMENT & OUTAGE 503 (ZERO LOCAL FALLBACK)
    # =========================================================================
    def test_08_catalyst_unique_key_enforcement_and_outage_503(self):
        """
        Verify Catalyst Data Store enforces unique keys (hospitals.slug, slot_reservations.slot_rowid),
        reports accurate table counts, and fails loudly with HTTP 503 CATALYST_UNAVAILABLE during outage
        with zero silent fallback to local files.
        """
        counts = catalyst_store.table_counts()
        self.assertEqual(counts["hospitals"], 2)
        self.assertEqual(counts["branches"], 2)

        # 1. Duplicate unique hospital slug raises CatalystDuplicateError
        with self.assertRaises(CatalystDuplicateError):
            catalyst_store.insert(
                "hospitals",
                {
                    "id": "hosp-dup-slug",
                    "name": "Duplicate Slug Hospital",
                    "slug": "apollo-bangalore",
                    "contact_email": "dup@apollo.test",
                    "phone": "+91 80 0000 0000",
                    "city": "Bangalore",
                },
            )

        # 2. Atomic slot lock enforces unique slot_reservations.slot_rowid
        lock_key = "da-a1_2026-12-28_11:00"
        catalyst_store.acquire_slot_lock(lock_key, "tok-1")
        try:
            with self.assertRaises(CatalystDuplicateError):
                catalyst_store.acquire_slot_lock(lock_key, "tok-2")
        finally:
            self.assertTrue(catalyst_store.release_slot_lock(lock_key))

        # 3. Simulated Catalyst outage fails loudly with HTTP 503 CATALYST_UNAVAILABLE
        os.environ["CANTO_TEST_MODE"] = "0"
        os.environ["CATALYST_SIMULATE_OUTAGE"] = "1"
        try:
            r_auth = self.client.get("/api/hospitals", headers={"Authorization": f"Bearer {self.sa_token}"})
            self.assertEqual(r_auth.status_code, 503, r_auth.text)
            self.assertEqual(r_auth.json().get("code"), "CATALYST_UNAVAILABLE")

            r_pub = self.client.get("/api/catalyst/public/flow/apollo-bangalore")
            self.assertEqual(r_pub.status_code, 503, r_pub.text)
            self.assertEqual(r_pub.json().get("code"), "CATALYST_UNAVAILABLE")
        finally:
            os.environ["CANTO_TEST_MODE"] = "1"
            os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)

    # =========================================================================
    # TEST 9: SETUP SUPER ADMIN IDEMPOTENCY, CLEANUP & OUTAGE SAFETY
    # =========================================================================
    def test_09_setup_super_admin_idempotent_cleanup_and_outage_safety(self):
        """
        - Fresh Catalyst test store must never contain usr-super-admin.
        - setup_super_admin inserts required user_roles columns (including granted_at).
        - Cleans usr-super-admin, duplicate email profiles, and orphan profiles with no role.
        - Re-running with the same email updates the existing profile and keeps exactly 1 super_admin role.
        - A Catalyst outage fails loudly without creating a partial profile.
        """
        # Snapshot current RAM store so other tests remain isolated
        saved_tables = {k: [dict(r) for r in v] for k, v in catalyst_store._mem._tables.items()}
        saved_seq = catalyst_store._mem._seq
        try:
            catalyst_store.reset_test_store()
            self.assertIsNone(
                catalyst_store.find_one("users", id="usr-super-admin"),
                "Clean Catalyst store must never seed usr-super-admin",
            )

            now_iso = datetime.now(timezone.utc).isoformat()
            # Seed legacy demo account, case-variant duplicate, and orphan profile
            catalyst_store.insert(
                "users",
                {
                    "id": "usr-super-admin",
                    "role_id": "super_admin",
                    "email": "admin@cantohealth.io",
                    "first_name": "Demo",
                    "last_name": "Admin",
                    "created_at": now_iso,
                    "updated_at": now_iso,
                },
            )
            catalyst_store.insert(
                "user_roles",
                {
                    "id": "ur-demo",
                    "user_id": "usr-super-admin",
                    "role_id": "super_admin",
                    "granted_at": now_iso,
                },
            )
            catalyst_store.insert(
                "users",
                {
                    "id": "usr-dup-1",
                    "role_id": "patient",
                    "email": "sa.throwaway@canto.test",
                    "first_name": "Old",
                    "last_name": "One",
                    "created_at": now_iso,
                    "updated_at": now_iso,
                },
            )
            catalyst_store.insert(
                "users",
                {
                    "id": "usr-dup-2",
                    "role_id": "patient",
                    "email": "SA.Throwaway@Canto.Test",
                    "first_name": "Old",
                    "last_name": "Two",
                    "created_at": now_iso,
                    "updated_at": now_iso,
                },
            )
            catalyst_store.insert(
                "users",
                {
                    "id": "usr-orphan",
                    "role_id": "patient",
                    "email": "orphan.user@canto.test",
                    "first_name": "Orphan",
                    "last_name": "User",
                    "created_at": now_iso,
                    "updated_at": now_iso,
                },
            )

            # First run: updates/deduplicates target, assigns super_admin with granted_at, cleans demo + orphan
            uid1 = setup_super_admin("Throwaway Admin", "sa.throwaway@canto.test", "Str0ng!Pass#1")

            self.assertIsNone(catalyst_store.find_one("users", id="usr-super-admin"))
            self.assertIsNone(catalyst_store.find_one("users", id="usr-orphan"))

            prows = [
                u for u in catalyst_store.list_all("users")
                if (u.get("email") or "").strip().lower() == "sa.throwaway@canto.test"
            ]
            self.assertEqual(len(prows), 1)
            self.assertEqual(prows[0]["id"], uid1)
            self.assertTrue(verify_password("Str0ng!Pass#1", prows[0]["password_hash"]))

            rrows = catalyst_store.select("user_roles", where={"user_id": uid1, "role_id": "super_admin"})
            self.assertEqual(len(rrows), 1)
            self.assertTrue(rrows[0]["granted_at"])
            self.assertIsNotNone(datetime.fromisoformat(rrows[0]["granted_at"]))

            # Simulate an active session to confirm re-run invalidates it
            catalyst_store.insert(
                "user_sessions",
                {
                    "token": "tok-old-sa",
                    "user_id": uid1,
                    "expires_at": "2099-01-01T00:00:00+00:00",
                    "created_at": now_iso,
                },
            )

            # Second run (re-runnable idempotency): updates name & password, keeps same profile and 1 role row
            uid2 = setup_super_admin("Updated Admin", "SA.THROWAWAY@CANTO.TEST", "N3wStr0ng!Pass#2")
            self.assertEqual(uid1, uid2)

            prows2 = [
                u for u in catalyst_store.list_all("users")
                if (u.get("email") or "").strip().lower() == "sa.throwaway@canto.test"
            ]
            self.assertEqual(len(prows2), 1)
            self.assertEqual(prows2[0]["first_name"], "Updated")
            self.assertEqual(prows2[0]["last_name"], "Admin")
            self.assertEqual(prows2[0]["email"], "sa.throwaway@canto.test")
            self.assertTrue(verify_password("N3wStr0ng!Pass#2", prows2[0]["password_hash"]))
            self.assertFalse(verify_password("Str0ng!Pass#1", prows2[0]["password_hash"]))

            rrows2 = catalyst_store.select("user_roles", where={"user_id": uid2, "role_id": "super_admin"})
            self.assertEqual(len(rrows2), 1)
            self.assertIsNone(catalyst_store.find_one("user_sessions", token="tok-old-sa"))

            # Simulated Catalyst outage fails loudly without creating a partial profile
            os.environ["CATALYST_SIMULATE_OUTAGE"] = "1"
            try:
                with self.assertRaises(CatalystUnavailableError):
                    setup_super_admin("Rollback User", "rollback.sa@canto.test", "R0llback!Pass#3")
            finally:
                os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)

            self.assertIsNone(
                catalyst_store.find_one("users", email="rollback.sa@canto.test"),
                "Catalyst outage must fail loudly without leaving partial profiles",
            )
        finally:
            os.environ["CANTO_TEST_MODE"] = "1"
            os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)
            catalyst_store._mem._tables = saved_tables
            catalyst_store._mem._seq = saved_seq


if __name__ == "__main__":
    unittest.main()
