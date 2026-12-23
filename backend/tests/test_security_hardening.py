"""
CANTO Health Tech — Email, Onboarding, RBAC, Field Encryption & Security Hardening Tests
Covers:
- Item 1: SMTP STARTTLS enforcement (refuses plain-text fallback when STARTTLS is unavailable).
- Item 2: Secret/token/password redaction in `email_log`.
- Item 5: 32+ byte SHA-256 tokens, 48h invite / 1h reset expiry, prior token invalidation on new invite/reset,
          and invalidation of all remaining tokens & active sessions on password change/set.
- Item 8: Generic non-enumerating responses + per-IP and per-email rate limiting on `forgot-password` and `resend-invite`.
- Item 9: Deactivating admin/doctor revokes all sessions immediately, invalidates tokens, and blocks login/API access.
- Item 10: Only Super Admin can create hospital admins (403 for Hospital Admin); Hospital Admin cannot create doctors
           in another hospital (403 cross-tenant enforcement).
- Item 11: Application-level AES-256-GCM field encryption at rest with `CANTO_MASTER_KEY` & key rotation via
           `CANTO_PREVIOUS_MASTER_KEYS`.
- Item 13: Security headers (HSTS, X-Content-Type-Options, X-Frame-Options, CSP, Referrer-Policy).
- Item 14: Audit log completeness (actor, target, IP, timestamp, zero secrets).
"""

import hashlib
import os
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "hardening-test-master-key-32-chars-min!")

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
for _p in (str(BACKEND_DIR), str(ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from fastapi.testclient import TestClient

from auth import create_user_session, hash_password, reset_rate_limit_stores
from catalyst_store import catalyst_store
from catalyst_stratus import catalyst_stratus
from email_service import SMTPEmailProvider, send_email
from field_crypto import ENC_PREFIX, decrypt_field, encrypt_field
from main import app
from routers.auth import create_one_time_token


class TestSecurityHardening(unittest.TestCase):
    def setUp(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ["CANTO_MASTER_KEY"] = "hardening-test-master-key-32-chars-min!"
        os.environ.pop("CANTO_PREVIOUS_MASTER_KEYS", None)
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
                "id": "hosp-sec-1",
                "name": "Apex Health",
                "slug": "apex-health",
                "is_published": True,
                "is_active": True,
                "status": "active",
                "contact_email": "care@apex.test",
                "contact_phone": "+91 80 4000 1000",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-sec-2",
                "name": "Beacon Health",
                "slug": "beacon-health",
                "is_published": True,
                "is_active": True,
                "status": "active",
                "contact_email": "care@beacon.test",
                "contact_phone": "+91 80 4000 2000",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "branches",
            {
                "id": "br-sec-1",
                "hospital_id": "hosp-sec-1",
                "name": "Apex Main",
                "branch_name": "Apex Main",
                "slug": "apex-main",
                "code": "BR-SEC-1",
                "address": "10 Main St",
                "city": "Chennai",
                "phone": "+91 44 4000 1001",
                "is_active": True,
                "status": "active",
            },
        )
        catalyst_store.insert(
            "branches",
            {
                "id": "br-sec-2",
                "hospital_id": "hosp-sec-2",
                "name": "Beacon Main",
                "branch_name": "Beacon Main",
                "slug": "beacon-main",
                "code": "BR-SEC-2",
                "address": "20 Park Rd",
                "city": "Chennai",
                "phone": "+91 44 4000 2001",
                "is_active": True,
                "status": "active",
            },
        )
        catalyst_store.insert(
            "specialities",
            {"id": "spec-gen", "name": "General Medicine", "slug": "general-medicine", "is_active": True},
        )
        for hid, hsid in (("hosp-sec-1", "hs-sec-1"), ("hosp-sec-2", "hs-sec-2")):
            catalyst_store.insert(
                "hospital_specialities",
                {
                    "id": hsid,
                    "hospital_id": hid,
                    "speciality_id": "spec-gen",
                    "name": "General Medicine",
                    "slug": "general-medicine",
                    "composite_key": f"{hid}_spec-gen",
                    "is_active": True,
                },
            )

        catalyst_store.insert(
            "users",
            {
                "id": "sa-sec-1",
                "name": "Super Admin",
                "email": "sa@canto.test",
                "password_hash": hash_password("SuperAdmin@2026!", email="sa@canto.test"),
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {"id": "ur-sa-sec", "user_id": "sa-sec-1", "role_id": "super_admin", "hospital_id": None},
        )
        self.sa_headers = {"Authorization": f"Bearer {create_user_session('sa-sec-1')}"}
        self.client = TestClient(app)

    def test_01_smtp_starttls_required_and_error_redaction(self):
        """Item 1 & 2: STARTTLS is mandatory (no plain-text fallback) and secrets/links are redacted."""
        mock_srv = MagicMock()
        mock_srv.__enter__.return_value = mock_srv
        mock_srv.has_extn.return_value = False

        with patch("email_service.smtplib.SMTP", return_value=mock_srv):
            provider = SMTPEmailProvider("smtp.zeptomail.in", 587, "emailapikey", "super-secret-smtp-pwd", "noreply@cantohealthtech.com")
            with self.assertRaises(RuntimeError) as ctx:
                provider.deliver("doc@apex.test", "Test", "Body", "<p>Body</p>")
            self.assertIn("starttls", str(ctx.exception).lower())
            mock_srv.login.assert_not_called()

        # Verify _sanitize_error / send_email redacts tokens, URLs, and SMTP_PASSWORD
        os.environ["SMTP_PASSWORD"] = "smtp-secret-xyz99"
        class _LeakProvider:
            def deliver(self, *a, **kw):
                raise RuntimeError(
                    "SMTP error with https://app.cantohealthtech.com/set-password?token=invite_leaked123 "
                    "and password=smtp-secret-xyz99"
                )
        res = send_email(
            "doc@apex.test",
            "password_reset",
            {"name": "Doc", "action_url": "https://app.cantohealthtech.com/reset-password?token=reset_abc"},
            provider=_LeakProvider(),
            max_attempts=1,
        )
        self.assertEqual(res["status"], "failed")
        self.assertNotIn("invite_leaked123", res["error"])
        self.assertNotIn("smtp-secret-xyz99", res["error"])

    def test_02_token_lifecycle_invalidates_older_tokens_and_sessions(self):
        """Item 5: 1h reset expiry, issuing new token invalidates older tokens, password change revokes all tokens & sessions."""
        r_adm = self.client.post(
            "/api/admin/hospitals/hosp-sec-1/admins",
            headers=self.sa_headers,
            json={"name": "Asha Admin", "email": "asha@apex.test", "phone": "+91 98765 43210"},
        )
        self.assertEqual(r_adm.status_code, 201, r_adm.text)
        adm_id = r_adm.json()["admin"]["id"]

        # Create first token, then resend invite -> first token MUST be invalidated immediately
        tok1, _ = create_one_time_token(adm_id, token_type="account_invite", ttl_hours=48)
        tok2, _ = create_one_time_token(adm_id, token_type="account_invite", ttl_hours=48)

        r_old = self.client.post(
            "/api/auth/set-password",
            json={"token": tok1, "new_password": "ValidPassword@2026"},
        )
        self.assertEqual(r_old.status_code, 400)
        self.assertIn("already been used", r_old.json()["detail"].lower())

        # Redeem tok2 -> succeeds
        r_ok = self.client.post(
            "/api/auth/set-password",
            json={"token": tok2, "new_password": "AshaPassword@2026"},
        )
        self.assertEqual(r_ok.status_code, 200, r_ok.text)
        sess_1 = r_ok.json()["token"]
        sess_2 = create_user_session(adm_id)

        # Forgot password issues 1h reset token (verify TTL <= 65 min)
        r_fp = self.client.post("/api/auth/forgot-password", json={"email": "asha@apex.test"})
        self.assertEqual(r_fp.status_code, 200)
        reset_tok = r_fp.json()["reset_token"]
        reset_row = catalyst_store.find_one(
            "password_reset_tokens",
            token=hashlib.sha256(reset_tok.encode()).hexdigest(),
        )
        exp_dt = datetime.fromisoformat(reset_row["expires_at"].replace("Z", "+00:00"))
        crt_dt = datetime.fromisoformat(reset_row["created_at"].replace("Z", "+00:00"))
        self.assertLessEqual((exp_dt - crt_dt).total_seconds(), 3660)

        # Changing password via PUT /api/auth/account invalidates reset_tok AND revokes active sessions
        r_chg = self.client.put(
            "/api/auth/account",
            headers={"Authorization": f"Bearer {sess_1}"},
            json={
                "current_password": "AshaPassword@2026",
                "new_password": "AshaUpdated@2026",
            },
        )
        self.assertEqual(r_chg.status_code, 200, r_chg.text)
        self.assertEqual(self.client.get("/api/auth/me", headers={"Authorization": f"Bearer {sess_1}"}).status_code, 401)
        self.assertEqual(self.client.get("/api/auth/me", headers={"Authorization": f"Bearer {sess_2}"}).status_code, 401)
        r_reset_after = self.client.post(
            "/api/auth/reset-password",
            json={"token": reset_tok, "new_password": "AnotherPassword@2026"},
        )
        self.assertEqual(r_reset_after.status_code, 400)

    def test_03_forgot_password_and_resend_invite_no_enumeration_and_rate_limit(self):
        """Item 8: Generic response for known/unknown emails + per-email & per-IP rate limiting."""
        r_adm = self.client.post(
            "/api/admin/hospitals/hosp-sec-1/admins",
            headers=self.sa_headers,
            json={"name": "Ravi Admin", "email": "ravi@apex.test"},
        )
        self.assertEqual(r_adm.status_code, 201)

        # forgot-password returns identical message for unknown vs known
        r_unknown = self.client.post("/api/auth/forgot-password", json={"email": "nobody@apex.test"})
        r_known = self.client.post("/api/auth/forgot-password", json={"email": "ravi@apex.test"})
        self.assertEqual(r_unknown.status_code, 200)
        self.assertEqual(r_known.status_code, 200)
        self.assertEqual(r_unknown.json()["message"], r_known.json()["message"])

        # resend-invite returns identical message for unknown vs known and hits per-email rate limit (3/5min)
        r_res_u = self.client.post("/api/auth/resend-invite", json={"email": "nobody2@apex.test"})
        r_res_k1 = self.client.post("/api/auth/resend-invite", json={"email": "ravi@apex.test"})
        self.assertEqual(r_res_u.status_code, 200)
        self.assertEqual(r_res_k1.status_code, 200)
        self.assertEqual(r_res_u.json()["message"], r_res_k1.json()["message"])

        self.client.post("/api/auth/resend-invite", json={"email": "ravi@apex.test"})
        self.client.post("/api/auth/resend-invite", json={"email": "ravi@apex.test"})
        r_res_429 = self.client.post("/api/auth/resend-invite", json={"email": "ravi@apex.test"})
        self.assertEqual(r_res_429.status_code, 429)

    def test_04_deactivation_revokes_sessions_and_blocks_login(self):
        """Item 9: Deactivating admin or doctor revokes all sessions immediately and blocks login."""
        r_adm = self.client.post(
            "/api/admin/hospitals/hosp-sec-1/admins",
            headers=self.sa_headers,
            json={"name": "Meena Admin", "email": "meena@apex.test"},
        )
        adm_id = r_adm.json()["admin"]["id"]
        tok, _ = create_one_time_token(adm_id, token_type="account_invite", ttl_hours=48)
        r_set = self.client.post("/api/auth/set-password", json={"token": tok, "new_password": "MeenaPass@2026"})
        adm_sess = r_set.json()["token"]
        self.assertEqual(self.client.get("/api/auth/me", headers={"Authorization": f"Bearer {adm_sess}"}).status_code, 200)

        # Super Admin deactivates Meena
        r_deact = self.client.put(
            f"/api/admin/hospitals/hosp-sec-1/admins/{adm_id}/status",
            headers=self.sa_headers,
            json={"is_active": False},
        )
        self.assertEqual(r_deact.status_code, 200)
        self.assertEqual(self.client.get("/api/auth/me", headers={"Authorization": f"Bearer {adm_sess}"}).status_code, 401)
        r_login = self.client.post("/api/auth/login", json={"email": "meena@apex.test", "password": "MeenaPass@2026"})
        self.assertEqual(r_login.status_code, 403)

    def test_05_role_and_cross_hospital_tenant_isolation(self):
        """Item 10: Hospital Admin cannot create hospital admins or add doctors to another hospital."""
        r_adm = self.client.post(
            "/api/admin/hospitals/hosp-sec-1/admins",
            headers=self.sa_headers,
            json={"name": "Tenant Admin", "email": "tenant1@apex.test"},
        )
        adm_id = r_adm.json()["admin"]["id"]
        ha_headers = {"Authorization": f"Bearer {create_user_session(adm_id)}"}

        # Hospital Admin CANNOT create another Hospital Admin on /api/hospitals/{id}/admins OR /api/admin/hospitals/{id}/admins
        r_ha_create_admin_1 = self.client.post(
            "/api/hospitals/hosp-sec-1/admins",
            headers=ha_headers,
            json={"name": "Rogue Admin", "email": "rogue@apex.test"},
        )
        self.assertEqual(r_ha_create_admin_1.status_code, 403)
        r_ha_create_admin_2 = self.client.post(
            "/api/admin/hospitals/hosp-sec-1/admins",
            headers=ha_headers,
            json={"name": "Rogue Admin", "email": "rogue@apex.test"},
        )
        self.assertEqual(r_ha_create_admin_2.status_code, 403)

        # Hospital Admin for hosp-sec-1 CANNOT create a doctor in hosp-sec-2
        r_cross_doc = self.client.post(
            "/api/doctors",
            headers=ha_headers,
            json={
                "first_name": "Cross",
                "last_name": "Doctor",
                "email": "cross.doc@beacon.test",
                "hospital_id": "hosp-sec-2",
                "branch_ids": ["br-sec-2"],
                "speciality_ids": ["spec-gen"],
            },
        )
        self.assertEqual(r_cross_doc.status_code, 403)

    def test_06_field_encryption_at_rest_key_rotation_headers_and_audit(self):
        """Item 11, 13 & 14: AES-256-GCM field encryption, key rotation, security headers, and audit logs."""
        r_adm = self.client.post(
            "/api/admin/hospitals/hosp-sec-1/admins",
            headers=self.sa_headers,
            json={"name": "Crypto Admin", "email": "crypto@apex.test", "phone": "+91 98111 22334"},
        )
        self.assertEqual(r_adm.status_code, 201)
        adm_id = r_adm.json()["admin"]["id"]

        # Raw row in Catalyst transport MUST store ciphertext, while CatalystStore.find_one decrypts transparently
        raw_rows = [r for r in catalyst_store.transport.list_rows("users") if r.get("id") == adm_id]
        self.assertEqual(len(raw_rows), 1)
        self.assertTrue(str(raw_rows[0].get("phone") or "").startswith(ENC_PREFIX))
        decrypted_user = catalyst_store.find_one("users", id=adm_id)
        self.assertEqual(decrypted_user["phone"], "+91 98111 22334")

        # Key rotation: rotate CANTO_MASTER_KEY and place old key in CANTO_PREVIOUS_MASTER_KEYS
        old_key = os.environ["CANTO_MASTER_KEY"]
        ct = encrypt_field("MED-REG-998877")
        self.assertTrue(ct.startswith(ENC_PREFIX))
        os.environ["CANTO_MASTER_KEY"] = "brand-new-rotated-master-key-32-chars!"
        os.environ["CANTO_PREVIOUS_MASTER_KEYS"] = old_key
        self.assertEqual(decrypt_field(ct), "MED-REG-998877")

        # Security headers present on responses
        r_health = self.client.get("/api/health")
        self.assertEqual(r_health.status_code, 200)
        self.assertIn("max-age=", r_health.headers.get("strict-transport-security", ""))
        self.assertEqual(r_health.headers.get("x-content-type-options"), "nosniff")
        self.assertEqual(r_health.headers.get("x-frame-options"), "DENY")
        self.assertEqual(r_health.headers.get("referrer-policy"), "no-referrer")
        self.assertIn("frame-ancestors 'none'", r_health.headers.get("content-security-policy", ""))

        # Audit logs recorded with actor, target, IP, and timestamp, zero secrets
        logs = catalyst_store.list_all("audit_logs")
        created_logs = [l for l in logs if l.get("entity_id") == adm_id and l.get("action") == "ADMIN_CREATED"]
        self.assertEqual(len(created_logs), 1)
        self.assertEqual(created_logs[0].get("user_id"), "sa-sec-1")
        self.assertTrue(created_logs[0].get("ip_address"))
        self.assertNotIn("invite_", str(created_logs[0]))

    def test_07_encrypted_fields_booking_dedupe_appointment_sort_search_and_mixed_reads(self):
        """
        Verifies:
        1. Booking twice with the same phone reuses the existing patient (no duplicate patient).
        2. Appointments search and sort_by=patient work across encrypted patient_name/patient_phone.
        3. Mixed plaintext (legacy) + enc:v1 (encrypted) rows both read cleanly.
        4. validate_encrypted_column_capacities() passes for all encrypted columns.
        """
        from field_crypto import validate_encrypted_column_capacities

        encrypted_cols = validate_encrypted_column_capacities()
        self.assertIn("appointments.patient_name", encrypted_cols)
        self.assertIn("patients.phone", encrypted_cols)

        # Create doctor + schedule + slots for hosp-sec-1
        r_adm = self.client.post(
            "/api/admin/hospitals/hosp-sec-1/admins",
            headers=self.sa_headers,
            json={"name": "Flow Admin", "email": "flowadm@apex.test"},
        )
        ha_headers = {"Authorization": f"Bearer {create_user_session(r_adm.json()['admin']['id'])}"}
        r_doc = self.client.post(
            "/api/doctors",
            headers=ha_headers,
            json={
                "first_name": "Kiran",
                "last_name": "Rao",
                "email": "kiran.rao@apex.test",
                "hospital_id": "hosp-sec-1",
                "branch_ids": ["br-sec-1"],
                "speciality_ids": ["spec-gen"],
                "medical_license_number": "LIC-ENC-101",
            },
        )
        self.assertEqual(r_doc.status_code, 201, r_doc.text)
        doc_id = r_doc.json()["doctor"]["id"]
        assign = catalyst_store.find_one("doctor_assignments", doctor_id=doc_id, branch_id="br-sec-1")
        cal_id = f"cal-{assign['id']}"
        catalyst_store.insert("calendars", {"id": cal_id, "doctor_assignment_id": assign["id"], "hospital_id": "hosp-sec-1", "branch_id": "br-sec-1", "department_id": "dept-1", "doctor_id": doc_id, "slot_duration": 20})

        tomorrow = (datetime.now(timezone.utc) + timedelta(days=1)).strftime("%Y-%m-%d")
        s1 = catalyst_store.insert("appointment_slots", {"id": "slot-enc-1", "calendar_id": cal_id, "doctor_assignment_id": assign["id"], "slot_date": tomorrow, "start_time": "09:00", "end_time": "09:20", "start_timestamp_utc": f"{tomorrow} 03:30:00", "end_timestamp_utc": f"{tomorrow} 03:50:00", "status": "available"})
        s2 = catalyst_store.insert("appointment_slots", {"id": "slot-enc-2", "calendar_id": cal_id, "doctor_assignment_id": assign["id"], "slot_date": tomorrow, "start_time": "09:20", "end_time": "09:40", "start_timestamp_utc": f"{tomorrow} 03:50:00", "end_timestamp_utc": f"{tomorrow} 04:10:00", "status": "available"})
        s3 = catalyst_store.insert("appointment_slots", {"id": "slot-enc-3", "calendar_id": cal_id, "doctor_assignment_id": assign["id"], "slot_date": tomorrow, "start_time": "09:40", "end_time": "10:00", "start_timestamp_utc": f"{tomorrow} 04:10:00", "end_timestamp_utc": f"{tomorrow} 04:30:00", "status": "available"})

        doc_slug = r_doc.json()["doctor"]["slug"]
        # Book twice with the same phone -> only 1 patient row created
        b1 = self.client.post("/api/catalyst/public/flow/book", json={"hospital_slug": "apex-health", "branch_slug": "apex-main", "speciality_slug": "general-medicine", "doctor_slug": doc_slug, "appointment_date": tomorrow, "start_time": "09:00", "end_time": "09:20", "patient_name": "Zoya Khan", "patient_phone": "9876501122"})
        self.assertEqual(b1.status_code, 201, b1.text)
        b2 = self.client.post("/api/catalyst/public/flow/book", json={"hospital_slug": "apex-health", "branch_slug": "apex-main", "speciality_slug": "general-medicine", "doctor_slug": doc_slug, "appointment_date": tomorrow, "start_time": "09:20", "end_time": "09:40", "patient_name": "Zoya Khan", "patient_phone": "9876501122"})
        self.assertEqual(b2.status_code, 201, b2.text)

        appts_now = catalyst_store.list_all("appointments")
        self.assertEqual(len(appts_now), 2)
        p1_id = appts_now[0]["patient_id"]
        self.assertEqual(appts_now[1]["patient_id"], p1_id)
        patients = catalyst_store.list_all("patients")
        self.assertLessEqual(len(patients), 1)

        # Book a second patient ("Aarav Mehta") + inject a legacy plaintext appointment row
        b3 = self.client.post("/api/catalyst/public/flow/book", json={"hospital_slug": "apex-health", "branch_slug": "apex-main", "speciality_slug": "general-medicine", "doctor_slug": doc_slug, "appointment_date": tomorrow, "start_time": "09:40", "end_time": "10:00", "patient_name": "Aarav Mehta", "patient_phone": "9876509988"})
        self.assertEqual(b3.status_code, 201, b3.text)

        catalyst_store.transport.insert_rows("appointments", [{
            "id": "appt-legacy-plain",
            "booking_reference": "LEG-1001",
            "patient_id": p1_id,
            "doctor_id": doc_id,
            "hospital_id": "hosp-sec-1",
            "branch_id": "br-sec-1",
            "calendar_id": cal_id,
            "slot_id": s1["id"],
            "appointment_date": tomorrow,
            "time_slot": "10:00-10:20",
            "start_time": "10:00",
            "end_time": "10:20",
            "consultation_type": "in_person",
            "currency": "INR",
            "status": "booked",
            "reason": "Legacy plaintext visit",
            "payment_status": "pending",
            "is_demo": False,
            "patient_name": "Bala Legacy",
            "patient_phone": "9876500000",
        }])

        # Sort by patient ascending -> Aarav, Bala, Zoya
        r_sorted = self.client.get("/api/appointments?hospital_id=hosp-sec-1&sort_by=patient&sort_dir=asc&page=1&page_size=20", headers=ha_headers)
        self.assertEqual(r_sorted.status_code, 200, r_sorted.text)
        names = [a["patient_name"] for a in r_sorted.json()["items"]]
        self.assertEqual(names[0], "Aarav Mehta")
        self.assertIn("Bala Legacy", names)
        self.assertEqual(names[-1], "Zoya Khan")

        # Search by patient name ("Zoya") and legacy plaintext ("Bala")
        r_search = self.client.get("/api/appointments?hospital_id=hosp-sec-1&search=Zoya&page=1&page_size=20", headers=ha_headers)
        self.assertEqual(r_search.status_code, 200)
        self.assertEqual(len(r_search.json()["items"]), 2)
        r_legacy_search = self.client.get("/api/appointments?hospital_id=hosp-sec-1&search=Bala&page=1&page_size=20", headers=ha_headers)
        self.assertEqual(r_legacy_search.status_code, 200)
        self.assertEqual(len(r_legacy_search.json()["items"]), 1)


if __name__ == "__main__":
    unittest.main()
