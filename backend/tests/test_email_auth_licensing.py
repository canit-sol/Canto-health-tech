"""
CANTO Health Tech — Email Layer, Hospital Admin/Doctor Logins, Lockout & Seat Licensing Tests
Covers:
1. Email service: sandbox logging to `email_log`, retry with backoff on transient errors, all 4 templates.
2. Token security: SHA-256 hashed storage in `password_reset_tokens`, 48h expiry, single-use enforcement.
3. Account lockout: 5 failed login attempts lock account for 15 minutes (`429`); successful login updates `last_login_at`.
4. Hospital Admin management: Super Admin create/deactivate/reactivate/resend-invite/force-reset + audit logs.
5. Doctor login management: auto-invite on create, enable/resend/deactivate/force-reset, `invite_status` on dashboard.
6. Seat licensing: max_doctors enforcement, expired/suspended blocking, 30d/7d/90% warnings, RBAC (`403` for non-Super Admin).
"""

import hashlib
import os
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "licensing-test-master-key-min-32-chars!!")

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
for _p in (str(BACKEND_DIR), str(ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from fastapi.testclient import TestClient

from auth import create_user_session, hash_password, reset_rate_limit_stores
from catalyst_store import catalyst_store
from catalyst_stratus import catalyst_stratus
from email_service import EmailProvider, send_email
from main import app
from routers.auth import create_one_time_token


class _FlakyProvider(EmailProvider):
    def __init__(self, fail_times: int):
        self.fail_times = fail_times
        self.calls = 0

    def deliver(self, to: str, subject: str, text_body: str, html_body: str) -> None:
        self.calls += 1
        if self.calls <= self.fail_times:
            raise RuntimeError("Transient SMTP failure token=secret123")


class TestEmailAuthLicensing(unittest.TestCase):
    def setUp(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)
        os.environ.pop("SMTP_HOST", None)
        os.environ.pop("SMTP_USER", None)
        os.environ.pop("SMTP_PASSWORD", None)
        catalyst_store.reset_test_store()
        catalyst_stratus.reset_test_stratus()
        reset_rate_limit_stores()

        now_iso = datetime.now(timezone.utc).isoformat()
        for rid in ("super_admin", "hospital_admin", "doctor", "patient"):
            catalyst_store.insert("roles", {"id": rid, "role_name": rid, "description": rid})

        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-lic-1",
                "name": "Apex Care Hospital",
                "slug": "apex-care",
                "is_published": True,
                "is_active": True,
                "status": "active",
                "contact_email": "info@apex.test",
                "contact_phone": "+91 80 4000 1000",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-lic-2",
                "name": "Beta Care Hospital",
                "slug": "beta-care",
                "is_published": True,
                "is_active": True,
                "status": "active",
                "contact_email": "info@beta.test",
                "contact_phone": "+91 80 4000 2000",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "branches",
            {
                "id": "br-lic-1",
                "hospital_id": "hosp-lic-1",
                "name": "Apex Main",
                "branch_name": "Apex Main",
                "slug": "apex-main",
                "code": "BR-APX-1",
                "address": "10 Main Rd",
                "address_line1": "10 Main Rd",
                "city": "Bengaluru",
                "state": "Karnataka",
                "phone": "+91 80 4000 1001",
                "is_active": True,
                "status": "active",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "specialities",
            {"id": "spec-cardio", "name": "Cardiology", "slug": "cardiology", "is_active": True},
        )
        catalyst_store.insert(
            "hospital_specialities",
            {
                "id": "hs-lic-1",
                "hospital_id": "hosp-lic-1",
                "speciality_id": "spec-cardio",
                "name": "Cardiology",
                "slug": "cardiology",
                "composite_key": "hosp-lic-1_spec-cardio",
                "is_active": True,
                "created_at": now_iso,
            },
        )

        # Super Admin
        sa_uid = "user-sa-1"
        catalyst_store.insert(
            "users",
            {
                "id": sa_uid,
                "name": "Platform Super Admin",
                "email": "super@canto.test",
                "password_hash": hash_password("SuperPass@2026", email="super@canto.test"),
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-sa-1",
                "user_id": sa_uid,
                "role_id": "super_admin",
                "hospital_id": None,
                "is_active": True,
                "created_at": now_iso,
            },
        )
        self.sa_headers = {"Authorization": f"Bearer {create_user_session(sa_uid)}"}
        self.client = TestClient(app)

    def test_01_email_sandbox_retry_and_templates(self):
        from email_service import _render_template

        # Verify updated account_invite template copy (HTML + plain text) and SUPPORT_EMAIL
        old_support = os.environ.get("SUPPORT_EMAIL")
        old_frontend = os.environ.get("CANTO_FRONTEND_URL")
        os.environ["SUPPORT_EMAIL"] = "help@cantohealth.in"
        os.environ["CANTO_FRONTEND_URL"] = "https://app.canto.in"
        try:
            subj, txt, htm = _render_template(
                "account_invite",
                {
                    "name": "Dr. Test",
                    "hospital_name": "Apex Care",
                    "role": "Doctor",
                    "username": "doc@apex.test",
                    "dashboard_url": "https://app.canto.in/admin/hospital/apex/doctor/dr-test",
                    "action_url": "https://app.canto.in/set-password?token=abc-secret",
                },
            )
            self.assertEqual(subj, "Welcome to CANTO Health Tech, Dr. Test")
            for expected in (
                "Hello Dr. Test",
                "Your Doctor account for Apex Care on CANTO is ready",
                "https://app.canto.in/admin/hospital/apex/doctor/dr-test",
                "doc@apex.test",
                "https://app.canto.in/set-password?token=abc-secret",
                "48 hours",
                "passwords are never sent by email",
                "help@cantohealth.in",
            ):
                self.assertIn(expected, txt)
            self.assertIn("Your <strong>Doctor</strong> account for <strong>Apex Care</strong> on CANTO is ready", htm)
            self.assertIn("Set your password", htm)
            self.assertIn("#021245", htm)
            self.assertIn("canto-logo.png", htm)
            self.assertIn("help@cantohealth.in", htm)
        finally:
            if old_support is None:
                os.environ.pop("SUPPORT_EMAIL", None)
            else:
                os.environ["SUPPORT_EMAIL"] = old_support
            if old_frontend is None:
                os.environ.pop("CANTO_FRONTEND_URL", None)
            else:
                os.environ["CANTO_FRONTEND_URL"] = old_frontend

        # Sandbox mode when SMTP is unset
        res_sb = send_email(
            "doc@apex.test",
            "account_invite",
            {
                "name": "Dr. Test",
                "hospital_name": "Apex Care",
                "role": "Doctor",
                "username": "doc@apex.test",
                "dashboard_url": "https://app.canto.in/admin/hospital/apex/doctor/dr-test",
                "action_url": "https://app.canto.in/set-password?token=abc",
            },
        )
        self.assertEqual(res_sb["status"], "sandbox")

        # Retry succeeds on 3rd attempt
        flaky_ok = _FlakyProvider(fail_times=2)
        res_ok = send_email(
            "admin@apex.test",
            "admin_account_created",
            {"name": "Admin", "hospital_name": "Apex Care", "username": "admin@apex.test"},
            provider=flaky_ok,
            max_attempts=3,
        )
        self.assertEqual(res_ok["status"], "sent")
        self.assertEqual(res_ok["attempts"], 3)

        # Exhausted retries logs sanitized error (never leaks token=)
        flaky_fail = _FlakyProvider(fail_times=5)
        res_fail = send_email(
            "admin@apex.test",
            "password_reset",
            {"name": "Admin", "action_url": "https://app.canto.in/reset-password?token=xyz"},
            provider=flaky_fail,
            max_attempts=3,
        )
        self.assertEqual(res_fail["status"], "failed")
        self.assertNotIn("secret123", res_fail["error"])

        logs = catalyst_store.list_all("email_log")
        self.assertEqual(len(logs), 3)

    def test_02_admin_invite_hashed_token_single_use_expiry_and_lockout(self):
        # Super Admin creates Hospital Admin
        r_create = self.client.post(
            "/api/admin/hospitals/hosp-lic-1/admins",
            headers=self.sa_headers,
            json={"name": "Priya Nair", "email": "priya@apex.test", "phone": "+91 98765 00001"},
        )
        self.assertEqual(r_create.status_code, 201, r_create.text)
        admin_id = r_create.json()["admin"]["id"]

        # Token stored in password_reset_tokens MUST be SHA-256 hashed (not raw invite_...)
        tokens = catalyst_store.select("password_reset_tokens", where={"user_id": admin_id})
        self.assertEqual(len(tokens), 1)
        self.assertFalse(tokens[0]["token"].startswith("invite_"))
        self.assertEqual(len(tokens[0]["token"]), 64)

        # Expired token is rejected
        raw_expired, _ = create_one_time_token(admin_id, token_type="account_invite", ttl_hours=48)
        exp_hash = hashlib.sha256(raw_expired.encode()).hexdigest()
        exp_row = catalyst_store.find_one("password_reset_tokens", token=exp_hash)
        past = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
        catalyst_store.update_by_rowid("password_reset_tokens", str(exp_row["ROWID"]), {"expires_at": past})
        r_exp = self.client.post(
            "/api/auth/set-password",
            json={"token": raw_expired, "new_password": "ValidPassword@2026"},
        )
        self.assertEqual(r_exp.status_code, 400)

        # Valid token works once and is rejected on reuse
        raw_valid, _ = create_one_time_token(admin_id, token_type="account_invite", ttl_hours=48)
        r_set = self.client.post(
            "/api/auth/set-password",
            json={"token": raw_valid, "new_password": "PriyaSecure@2026"},
        )
        self.assertEqual(r_set.status_code, 200, r_set.text)
        r_reuse = self.client.post(
            "/api/auth/set-password",
            json={"token": raw_valid, "new_password": "PriyaSecure2@2026"},
        )
        self.assertEqual(r_reuse.status_code, 400)

        # 5 failed logins lock account for 15 minutes
        for i in range(5):
            r_fail = self.client.post(
                "/api/auth/login",
                json={"email": "priya@apex.test", "password": "WrongPassword!"},
            )
            self.assertEqual(r_fail.status_code, 401, f"Attempt {i+1}: {r_fail.text}")

        r_lock = self.client.post(
            "/api/auth/login",
            json={"email": "priya@apex.test", "password": "WrongPassword!"},
        )
        self.assertEqual(r_lock.status_code, 429)

        # Even the right password is blocked while locked
        r_blocked = self.client.post(
            "/api/auth/login",
            json={"email": "priya@apex.test", "password": "PriyaSecure@2026"},
        )
        self.assertEqual(r_blocked.status_code, 429)

    def test_03_seat_limits_license_permissions_and_doctor_login_controls(self):
        # Create Hospital Admin for hosp-lic-1
        r_adm = self.client.post(
            "/api/admin/hospitals/hosp-lic-1/admins",
            headers=self.sa_headers,
            json={"name": "Apex Admin", "email": "adm@apex.test"},
        )
        self.assertEqual(r_adm.status_code, 201)
        adm_id = r_adm.json()["admin"]["id"]
        adm_headers = {"Authorization": f"Bearer {create_user_session(adm_id)}"}

        # Hospital Admin CANNOT edit licenses or manage hospital admins (403)
        r_forbid_lic = self.client.put(
            "/api/admin/hospitals/hosp-lic-1/license",
            headers=adm_headers,
            json={"plan_name": "Hack", "max_doctors": 999, "status": "active"},
        )
        self.assertEqual(r_forbid_lic.status_code, 403)
        r_forbid_adm = self.client.get("/api/admin/hospitals/hosp-lic-1/admins", headers=adm_headers)
        self.assertEqual(r_forbid_adm.status_code, 403)

        # Super Admin sets license with max_doctors=1, expiring in 5 days (triggers 7d warning)
        soon = (datetime.now(timezone.utc).date() + timedelta(days=5)).isoformat()
        r_lic = self.client.put(
            "/api/admin/hospitals/hosp-lic-1/license",
            headers=self.sa_headers,
            json={
                "plan_name": "Starter 1",
                "max_doctors": 1,
                "valid_until": soon,
                "status": "active",
            },
        )
        self.assertEqual(r_lic.status_code, 200, r_lic.text)

        # Hospital Admin can read own license, but NOT another hospital's license
        r_read_own = self.client.get("/api/admin/hospitals/hosp-lic-1/license", headers=adm_headers)
        self.assertEqual(r_read_own.status_code, 200)
        self.assertEqual(r_read_own.json()["max_doctors"], 1)
        r_read_other = self.client.get("/api/admin/hospitals/hosp-lic-2/license", headers=adm_headers)
        self.assertEqual(r_read_other.status_code, 403)

        # Create doctor #1 succeeds (1/1 seats used)
        r_doc1 = self.client.post(
            "/api/doctors",
            headers=adm_headers,
            json={
                "first_name": "Rohan",
                "last_name": "Verma",
                "email": "rohan@apex.test",
                "medical_license_number": "LIC-9001",
                "qualification": "MBBS, MD",
                "experience_years": 8,
                "hospital_id": "hosp-lic-1",
                "branch_ids": ["br-lic-1"],
                "primary_speciality_id": "spec-cardio",
                "speciality_ids": ["spec-cardio"],
            },
        )
        self.assertEqual(r_doc1.status_code, 201, r_doc1.text)
        doc1_id = r_doc1.json()["doctor"]["id"]
        self.assertEqual(r_doc1.json()["doctor"]["invite_status"], "Pending")

        # Doctor #2 is blocked by seat limit (1/1)
        r_doc2 = self.client.post(
            "/api/doctors",
            headers=adm_headers,
            json={
                "first_name": "Meera",
                "last_name": "Iyer",
                "email": "meera@apex.test",
                "medical_license_number": "LIC-9002",
                "qualification": "MBBS",
                "experience_years": 5,
                "hospital_id": "hosp-lic-1",
                "branch_ids": ["br-lic-1"],
                "primary_speciality_id": "spec-cardio",
                "speciality_ids": ["spec-cardio"],
            },
        )
        self.assertEqual(r_doc2.status_code, 403)
        self.assertIn("seat limit", r_doc2.json()["detail"].lower())

        # Deactivate doctor #1 login -> invite_status = Deactivated
        r_deact = self.client.post(f"/api/doctors/{doc1_id}/deactivate-login", headers=adm_headers)
        self.assertEqual(r_deact.status_code, 200)
        self.assertEqual(r_deact.json()["invite_status"], "Deactivated")

        # Suspend license -> enabling doctor #1 login is blocked with 403
        self.client.put(
            "/api/admin/hospitals/hosp-lic-1/license",
            headers=self.sa_headers,
            json={"plan_name": "Starter 1", "max_doctors": 5, "status": "suspended"},
        )
        r_enable_blocked = self.client.post(f"/api/doctors/{doc1_id}/enable-login", headers=adm_headers)
        self.assertEqual(r_enable_blocked.status_code, 403)

        # Existing doctor remains readable on GET /api/doctors/{id}
        r_read_doc = self.client.get(f"/api/doctors/{doc1_id}", headers=adm_headers)
        self.assertEqual(r_read_doc.status_code, 200)

    def test_05_logout_all_sessions(self):
        """POST /api/auth/logout-all revokes all active sessions for the user."""
        token_a = create_user_session("user-sa-1")
        token_b = create_user_session("user-sa-1")

        res = self.client.post("/api/auth/logout-all", headers={"Authorization": f"Bearer {token_a}"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(self.client.get("/api/auth/me", headers={"Authorization": f"Bearer {token_a}"}).status_code, 401)
        self.assertEqual(self.client.get("/api/auth/me", headers={"Authorization": f"Bearer {token_b}"}).status_code, 401)

    def test_06_null_lockout_fields_and_generic_login_error(self):
        """Null failed_login_attempts/locked_until work cleanly, and unknown/unset/wrong password share one error."""
        catalyst_store.insert(
            "users",
            {
                "id": "u-null-lock",
                "email": "nulllock@example.com",
                "username": "nulllock@example.com",
                "password_hash": "",
                "first_name": "Null",
                "last_name": "Lock",
                "is_active": True,
                "failed_login_attempts": None,
                "locked_until": None,
            },
        )
        r_unknown = self.client.post("/api/auth/login", json={"email": "nobody@example.com", "password": "SomePassword1!"})
        r_unset = self.client.post("/api/auth/login", json={"email": "nulllock@example.com", "password": "SomePassword1!"})
        self.assertEqual(r_unknown.status_code, 401)
        self.assertEqual(r_unset.status_code, 401)
        self.assertEqual(r_unknown.json()["detail"], "Invalid email or password.")
        self.assertEqual(r_unset.json()["detail"], r_unknown.json()["detail"])

    def test_07_hospital_audit_logs_endpoint(self):
        """Super Admin can read per-hospital audit logs; Hospital Admin gets 403."""
        catalyst_store.insert("hospitals", {"id": "hosp-aud-1", "name": "Audit Hosp", "slug": "audit-hosp", "is_published": True})
        catalyst_store.insert("audit_logs", {"id": "aud-1", "user_id": "user-sa-1", "action": "LICENSE_UPDATED", "entity_type": "hospital_license", "entity_id": "hosp-aud-1", "new_values": '{"max_doctors": 5}'})
        r_ok = self.client.get("/api/admin/hospitals/hosp-aud-1/audit-logs", headers=self.sa_headers)
        self.assertEqual(r_ok.status_code, 200)
        self.assertTrue(any(l["id"] == "aud-1" for l in r_ok.json()["logs"]))

        catalyst_store.insert("users", {"id": "u-adm-aud", "email": "admaud@example.com", "username": "admaud@example.com", "password_hash": hash_password("Pass1234!"), "is_active": True})
        catalyst_store.insert("user_roles", {"id": "ur-adm-aud", "user_id": "u-adm-aud", "role_id": "hospital_admin", "hospital_id": "hosp-aud-1"})
        adm_token = create_user_session("u-adm-aud")
        r_forbidden = self.client.get("/api/admin/hospitals/hosp-aud-1/audit-logs", headers={"Authorization": f"Bearer {adm_token}"})
        self.assertEqual(r_forbidden.status_code, 403)

    def test_08_license_warnings_cron_job_idempotent(self):
        """POST /api/catalyst/jobs/license-warnings requires cron secret and is idempotent."""
        from config import CANTO_CRON_SECRET
        r_unauth = self.client.post("/api/catalyst/jobs/license-warnings")
        self.assertEqual(r_unauth.status_code, 401)

        catalyst_store.insert("hospitals", {"id": "hosp-cron-1", "name": "Cron Hosp", "slug": "cron-hosp", "is_published": True})
        catalyst_store.insert("users", {"id": "u-cron-adm", "email": "cronadm@example.com", "username": "cronadm@example.com", "password_hash": hash_password("Pass1234!"), "is_active": True})
        catalyst_store.insert("user_roles", {"id": "ur-cron-adm", "user_id": "u-cron-adm", "role_id": "hospital_admin", "hospital_id": "hosp-cron-1"})
        soon = (datetime.now(timezone.utc) + timedelta(days=5)).date().isoformat()
        catalyst_store.insert(
            "hospital_licenses",
            {
                "id": "lic-cron-1",
                "hospital_id": "hosp-cron-1",
                "plan_name": "Standard",
                "max_doctors": 10,
                "valid_until": soon,
                "status": "active",
                "warn_30d_sent": False,
                "warn_7d_sent": False,
                "warn_90pct_sent": False,
            },
        )
        r1 = self.client.post("/api/catalyst/jobs/license-warnings", headers={"x-catalyst-cron-secret": CANTO_CRON_SECRET})
        self.assertEqual(r1.status_code, 200)
        count_after_first = len([e for e in catalyst_store.list_all("email_log") if e.get("recipient") == "cronadm@example.com"])
        self.assertGreaterEqual(count_after_first, 1)

        r2 = self.client.post("/api/catalyst/jobs/license-warnings", headers={"x-catalyst-cron-secret": CANTO_CRON_SECRET})
        self.assertEqual(r2.status_code, 200)
        count_after_second = len([e for e in catalyst_store.list_all("email_log") if e.get("recipient") == "cronadm@example.com"])
        self.assertEqual(count_after_second, count_after_first)

    def test_09_no_license_configured_allows_unlimited_doctors(self):
        """Hospital with no hospital_licenses row returns unconfigured summary and allows doctor creation."""
        r_lic = self.client.get("/api/admin/hospitals/hosp-lic-1/license", headers=self.sa_headers)
        self.assertEqual(r_lic.status_code, 200)
        lic = r_lic.json()
        self.assertFalse(lic["has_license"])
        self.assertEqual(lic["status"], "unconfigured")
        self.assertIsNone(lic["max_doctors"])

        catalyst_store.insert("users", {"id": "u-unlim-adm", "email": "unlimadm@example.com", "username": "unlimadm@example.com", "password_hash": hash_password("Pass1234!"), "is_active": True})
        catalyst_store.insert("user_roles", {"id": "ur-unlim-adm", "user_id": "u-unlim-adm", "role_id": "hospital_admin", "hospital_id": "hosp-lic-1"})
        adm_token = create_user_session("u-unlim-adm")
        r_doc = self.client.post(
            "/api/doctors",
            headers={"Authorization": f"Bearer {adm_token}"},
            json={
                "first_name": "Unlimited",
                "last_name": "Doctor",
                "email": "drunlim@apex.test",
                "medical_license_number": "LIC-9099",
                "qualification": "MBBS, MD",
                "experience_years": 5,
                "hospital_id": "hosp-lic-1",
                "branch_ids": ["br-lic-1"],
                "primary_speciality_id": "spec-cardio",
                "speciality_ids": ["spec-cardio"],
            },
        )
        self.assertIn(r_doc.status_code, (200, 201), r_doc.text)

    def test_10_super_admin_send_test_email_and_cron_unset_401(self):
        """Super Admin can send a test email and read email_log; unset CANTO_CRON_SECRET always returns 401."""
        r_test = self.client.post(
            "/api/admin/hospitals/hosp-lic-1/test-email",
            headers=self.sa_headers,
            json={"to_email": "smtp-check@apex.test", "template": "admin_account_created"},
        )
        self.assertEqual(r_test.status_code, 200)
        body = r_test.json()
        self.assertTrue(body["success"])
        self.assertIsNotNone(body["email_log"])
        self.assertEqual(body["email_log"]["recipient"], "smtp-check@apex.test")

        # Cron endpoint returns 401 if CANTO_CRON_SECRET is unset
        import routers.catalyst_api as cat_api_mod
        old_secret = cat_api_mod.CANTO_CRON_SECRET
        try:
            cat_api_mod.CANTO_CRON_SECRET = ""
            r_cron = self.client.post("/api/catalyst/jobs/license-warnings", headers={"x-catalyst-cron-secret": ""})
            self.assertEqual(r_cron.status_code, 401)
        finally:
            cat_api_mod.CANTO_CRON_SECRET = old_secret

    def test_11_onboarding_flow_and_error_cases(self):
        """Full hospital -> admin invite -> set-password redirect -> minimal doctor onboarding & error handling."""
        from email_service import _render_template, _smtp_config

        # Verify SMTP_FROM fallback uses noreply@cantohealthtech.com when unset
        old_from = os.environ.pop("SMTP_FROM", None)
        old_zfrom = os.environ.pop("CANTO_ZOHO_MAIL_FROM", None)
        try:
            self.assertEqual(_smtp_config()["from_addr"], "noreply@cantohealthtech.com")
        finally:
            if old_from is not None:
                os.environ["SMTP_FROM"] = old_from
            if old_zfrom is not None:
                os.environ["CANTO_ZOHO_MAIL_FROM"] = old_zfrom

        # account_invite includes public_url + dashboard_url
        subj, txt, htm = _render_template(
            "account_invite",
            {
                "name": "Priya Nair",
                "hospital_name": "Test Sunrise Hospital",
                "public_url": "https://app.cantohealthtech.com/test-sunrise",
                "role": "Hospital Admin",
                "username": "priya@sunrise.test",
                "dashboard_url": "https://app.cantohealthtech.com/admin/hospital/test-sunrise",
                "action_url": "https://app.cantohealthtech.com/set-password?token=inv_secret",
            },
        )
        self.assertEqual(subj, "Welcome to CANTO Health Tech, Priya Nair")
        self.assertIn("https://app.cantohealthtech.com/test-sunrise", txt)
        self.assertIn("https://app.cantohealthtech.com/test-sunrise", htm)

        # Invalid & duplicate emails rejected clearly
        r_bad_email = self.client.post(
            "/api/admin/hospitals/hosp-lic-1/admins",
            headers=self.sa_headers,
            json={"name": "Bad", "email": "not-an-email"},
        )
        self.assertEqual(r_bad_email.status_code, 422)

        # Valid admin invite + simulated SMTP failure logs 'failed' + surfaces error
        import email_service as es_mod
        old_send = es_mod.send_email

        class _BoomSMTP:
            def __init__(self, *a, **kw):
                pass
            def deliver(self, *a, **kw):
                raise RuntimeError("550 Sender domain rejected")

        old_smtp_cls = es_mod.SMTPEmailProvider
        os.environ["SMTP_HOST"] = "smtp.zeptomail.in"
        os.environ["SMTP_USER"] = "emailapikey"
        os.environ["SMTP_PASSWORD"] = "secret-key"
        es_mod.SMTPEmailProvider = _BoomSMTP
        try:
            r_adm_fail = self.client.post(
                "/api/admin/hospitals/hosp-lic-1/admins",
                headers=self.sa_headers,
                json={"name": "Onboard Admin", "email": "onboard.adm@apex.test"},
            )
            self.assertEqual(r_adm_fail.status_code, 201, r_adm_fail.text)
            fail_body = r_adm_fail.json()
            self.assertFalse(fail_body["invite_sent"])
            self.assertEqual(fail_body["email_status"], "failed")
            self.assertIn("550 Sender domain rejected", fail_body["email_error"])
        finally:
            es_mod.SMTPEmailProvider = old_smtp_cls
            os.environ.pop("SMTP_HOST", None)
            os.environ.pop("SMTP_USER", None)
            os.environ.pop("SMTP_PASSWORD", None)
            es_mod.send_email = old_send

        # Hospital email logs endpoint shows failed status
        r_logs = self.client.get("/api/admin/hospitals/hosp-lic-1/email-logs", headers=self.sa_headers)
        self.assertEqual(r_logs.status_code, 200)
        self.assertTrue(
            any(l["recipient"] == "onboard.adm@apex.test" and l["status"] == "failed" for l in r_logs.json()["logs"])
        )

        # Duplicate email rejected cleanly with 409
        r_dup = self.client.post(
            "/api/admin/hospitals/hosp-lic-1/admins",
            headers=self.sa_headers,
            json={"name": "Dup Admin", "email": "onboard.adm@apex.test"},
        )
        self.assertEqual(r_dup.status_code, 409)
        self.assertIn("already in use", r_dup.json()["detail"].lower())

        # Distinct invalid / expired / already-used set-password messages + auto-login redirect
        r_invalid = self.client.post(
            "/api/auth/set-password",
            json={"token": "invite_nonexistent_123", "new_password": "ValidPassword@2026"},
        )
        self.assertEqual(r_invalid.status_code, 400)
        self.assertIn("invalid", r_invalid.json()["detail"].lower())

        adm_id = fail_body["admin"]["id"]
        raw_exp, _ = create_one_time_token(adm_id, token_type="account_invite", ttl_hours=48)
        exp_row = catalyst_store.find_one("password_reset_tokens", token=hashlib.sha256(raw_exp.encode()).hexdigest())
        catalyst_store.update_by_rowid(
            "password_reset_tokens",
            str(exp_row["ROWID"]),
            {"expires_at": (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()},
        )
        r_exp = self.client.post(
            "/api/auth/set-password",
            json={"token": raw_exp, "new_password": "ValidPassword@2026"},
        )
        self.assertEqual(r_exp.status_code, 400)
        self.assertIn("expired", r_exp.json()["detail"].lower())

        raw_ok, _ = create_one_time_token(adm_id, token_type="account_invite", ttl_hours=48)
        r_ok = self.client.post(
            "/api/auth/set-password",
            json={"token": raw_ok, "new_password": "AdmPassword@2026"},
        )
        self.assertEqual(r_ok.status_code, 200, r_ok.text)
        ok_body = r_ok.json()
        self.assertTrue(ok_body.get("token"))
        self.assertTrue(ok_body.get("first_login_welcome"))
        self.assertEqual(ok_body.get("redirect_path"), "/admin/hospital/apex-care?welcome=1")

        r_used = self.client.post(
            "/api/auth/set-password",
            json={"token": raw_ok, "new_password": "AdmPassword2@2026"},
        )
        self.assertEqual(r_used.status_code, 400)
        self.assertIn("already been used", r_used.json()["detail"].lower())

        # Admin uses auto-issued token to add a doctor minimally (name, email, speciality, branch)
        adm_headers = {"Authorization": f"Bearer {ok_body['token']}"}
        r_doc = self.client.post(
            "/api/doctors",
            headers=adm_headers,
            json={
                "first_name": "Meera",
                "last_name": "Iyer",
                "email": "meera@apex.test",
                "hospital_id": "hosp-lic-1",
                "branch_id": "br-lic-1",
                "speciality_ids": ["spec-cardio"],
            },
        )
        self.assertEqual(r_doc.status_code, 201, r_doc.text)
        doc_body = r_doc.json()
        self.assertEqual(doc_body["doctor"]["invite_status"], "Pending")
        doc_tok = doc_body["set_password_token"]

        # Doctor sets password -> redirected straight to canonical doctor dashboard with welcome flag
        r_doc_set = self.client.post(
            "/api/auth/set-password",
            json={"token": doc_tok, "new_password": "DocPassword@2026"},
        )
        self.assertEqual(r_doc_set.status_code, 200, r_doc_set.text)
        doc_set_body = r_doc_set.json()
        self.assertTrue(doc_set_body.get("token"))
        self.assertTrue(doc_set_body.get("first_login_welcome"))
        self.assertIn("/admin/hospital/apex-care/doctor/dr-meera-iyer?welcome=1", doc_set_body.get("redirect_path"))
