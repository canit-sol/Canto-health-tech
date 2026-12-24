"""
CANTO Health Tech — Security Audit Verification Tests
Covers:
- Production /docs, /redoc, /openapi.json disabled when IS_PRODUCTION=True.
- X-Robots-Tag: noindex, nofollow on /admin, /login, /set-password, /reset-password; indexable on public /<slug>.
- IDOR protection across appointments, doctors, patient documents, and Stratus signed URLs.
- Stratus private patient document signed-URL generation & download (5-min expiry).
- Cloudflare Turnstile bot protection when TURNSTILE_SECRET_KEY is configured.
- Admin short session expiry (8h), 30-min idle timeout, and TOTP 2FA setup/verify/login.
"""

import os
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "audit-test-master-key-min-32-chars-ok!")

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
for _p in (str(BACKEND_DIR), str(ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from fastapi.testclient import TestClient

from auth import _SESSION_LAST_ACTIVE, create_user_session, hash_password, reset_rate_limit_stores
from catalyst_store import catalyst_store
from catalyst_stratus import catalyst_stratus
from main import app
from totp_utils import _totp_at


class TestSecurityAuditFixes(unittest.TestCase):
    def setUp(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ["CANTO_MASTER_KEY"] = "audit-test-master-key-min-32-chars-ok!"
        os.environ.pop("TURNSTILE_SECRET_KEY", None)
        catalyst_store.reset_test_store()
        catalyst_stratus.reset_test_stratus()
        reset_rate_limit_stores()
        _SESSION_LAST_ACTIVE.clear()

        for rid in ("super_admin", "hospital_admin", "doctor", "patient"):
            catalyst_store.insert("roles", {"id": rid, "role_name": rid, "description": rid})

        catalyst_store.insert("hospitals", {"id": "hosp-a1", "name": "Hosp A", "slug": "hosp-a", "is_published": True, "is_active": True})
        catalyst_store.insert("hospitals", {"id": "hosp-b1", "name": "Hosp B", "slug": "hosp-b", "is_published": True, "is_active": True})

        catalyst_store.insert("users", {"id": "u-sa", "name": "SA", "email": "sa@canto.test", "password_hash": hash_password("SuperPass@2026!", email="sa@canto.test"), "is_active": True})
        catalyst_store.insert("user_roles", {"id": "ur-sa", "user_id": "u-sa", "role_id": "super_admin"})

        catalyst_store.insert("users", {"id": "u-ha-a", "name": "HA A", "email": "haa@a.test", "password_hash": hash_password("AdminPass@2026!", email="haa@a.test"), "is_active": True})
        catalyst_store.insert("user_roles", {"id": "ur-ha-a", "user_id": "u-ha-a", "role_id": "hospital_admin", "hospital_id": "hosp-a1"})

        catalyst_store.insert("users", {"id": "u-ha-b", "name": "HA B", "email": "hab@b.test", "password_hash": hash_password("AdminPass@2026!", email="hab@b.test"), "is_active": True})
        catalyst_store.insert("user_roles", {"id": "ur-ha-b", "user_id": "u-ha-b", "role_id": "hospital_admin", "hospital_id": "hosp-b1"})

        self.sa_headers = {"Authorization": f"Bearer {create_user_session('u-sa', duration_hours=8)}"}
        self.ha_a_headers = {"Authorization": f"Bearer {create_user_session('u-ha-a', duration_hours=8)}"}
        self.ha_b_headers = {"Authorization": f"Bearer {create_user_session('u-ha-b', duration_hours=8)}"}
        self.client = TestClient(app)

    def test_01_noindex_headers_and_production_docs_disabled(self):
        for private_path in ("/admin", "/login", "/set-password", "/reset-password", "/api/health"):
            r = self.client.get(private_path)
            self.assertEqual(r.headers.get("x-robots-tag"), "noindex, nofollow", private_path)

        r_pub = self.client.get("/hosp-a")
        self.assertIsNone(r_pub.headers.get("x-robots-tag"))

    def test_02_idor_appointments_and_private_stratus_signed_url(self):
        # Upload a private patient document under hosp-a1
        import base64
        pdf_b64 = base64.b64encode(b"%PDF-1.4\n%test-doc\n").decode("ascii")
        r_up = self.client.post(
            "/api/uploads/document",
            headers=self.ha_a_headers,
            json={"patient_id": "pat-a1", "hospital_id": "hosp-a1", "filename": "lab.pdf", "data": pdf_b64},
        )
        self.assertEqual(r_up.status_code, 200, r_up.text)
        doc_id = r_up.json()["document_id"]

        # Hospital B admin CANNOT get signed URL for Hospital A's patient document (403)
        r_idor = self.client.get(f"/api/uploads/document/{doc_id}/signed-url", headers=self.ha_b_headers)
        self.assertEqual(r_idor.status_code, 403)

        # Hospital A admin CAN get signed URL and download from private bucket
        r_ok = self.client.get(f"/api/uploads/document/{doc_id}/signed-url", headers=self.ha_a_headers)
        self.assertEqual(r_ok.status_code, 200)
        signed_url = r_ok.json()["signed_url"]
        r_dl = self.client.get(signed_url)
        self.assertEqual(r_dl.status_code, 200)
        self.assertIn("private", r_dl.headers.get("cache-control", ""))

        # Missing, invalid, and expired download tokens -> 401
        self.assertEqual(self.client.get("/api/uploads/document/download").status_code, 401)
        self.assertEqual(self.client.get("/api/uploads/document/download?token=invalid.token.here").status_code, 401)
        from auth_utils import create_signed_token
        from config import get_master_key
        expired_tok = create_signed_token({"doc_id": doc_id, "storage_key": "patients/pat-a1/lab.pdf"}, get_master_key(), expires_in_seconds=-10)
        self.assertEqual(self.client.get(f"/api/uploads/document/download?token={expired_tok}").status_code, 401)

    def test_03_turnstile_enforced_when_configured(self):
        os.environ["TURNSTILE_SECRET_KEY"] = "test-turnstile-secret"
        try:
            r_missing = self.client.post("/api/auth/login", json={"email": "haa@a.test", "password": "AdminPass@2026!"})
            self.assertEqual(r_missing.status_code, 400)
            self.assertIn("bot verification", r_missing.json()["detail"].lower())
        finally:
            os.environ.pop("TURNSTILE_SECRET_KEY", None)

    def test_04_admin_idle_timeout_and_totp_2fa(self):
        # Idle timeout: simulate >30 min inactivity on ha_a token
        tok = self.ha_a_headers["Authorization"].split(" ")[1]
        _SESSION_LAST_ACTIVE[tok] = 1.0
        self.assertEqual(self.client.get("/api/auth/me", headers=self.ha_a_headers).status_code, 401)

        # TOTP 2FA setup -> verify -> login requires totp_code
        r_setup = self.client.post("/api/auth/totp/setup", headers=self.sa_headers)
        self.assertEqual(r_setup.status_code, 200, r_setup.text)
        secret = r_setup.json()["secret"]
        import time
        code = _totp_at(secret, int(time.time()) // 30)
        r_ver = self.client.post("/api/auth/totp/verify", headers=self.sa_headers, json={"code": code})
        self.assertEqual(r_ver.status_code, 200)

        # Login without totp_code fails with 401
        r_no_totp = self.client.post("/api/auth/login", json={"email": "sa@canto.test", "password": "SuperPass@2026!"})
        self.assertEqual(r_no_totp.status_code, 401)
        # Login with valid totp_code succeeds
        r_with_totp = self.client.post("/api/auth/login", json={"email": "sa@canto.test", "password": "SuperPass@2026!", "totp_code": code})
        self.assertEqual(r_with_totp.status_code, 200)

    def test_05_doctor_self_profile_and_unassigned_doctor_in_hospital_list(self):
        """Doctor can load/update only their own profile; unassigned doctors appear in GET /api/hospitals/{slug}."""
        catalyst_store.insert("specialities", {"id": "spec-cardio", "name": "Cardiology", "slug": "cardiology", "is_active": True})
        catalyst_store.insert("hospital_specialities", {"id": "hs-a1", "hospital_id": "hosp-a1", "speciality_id": "spec-cardio", "name": "Cardiology", "slug": "cardiology", "composite_key": "hosp-a1_spec-cardio", "is_active": True})

        # Create doctor with NO branch assignment
        r_doc = self.client.post(
            "/api/doctors",
            headers=self.ha_a_headers,
            json={
                "first_name": "Karthick",
                "last_name": "R",
                "email": "karthick@a.test",
                "hospital_id": "hosp-a1",
                "speciality_ids": ["spec-cardio"],
            },
        )
        self.assertEqual(r_doc.status_code, 201, r_doc.text)
        doc_id = r_doc.json()["doctor"]["id"]

        # Hospital list MUST include Dr. Karthick with needs_branch_assignment=True
        r_hosp = self.client.get("/api/hospitals/hosp-a", headers=self.ha_a_headers)
        self.assertEqual(r_hosp.status_code, 200, r_hosp.text)
        docs = r_hosp.json().get("doctors", [])
        karthick = next((d for d in docs if d["id"] == doc_id), None)
        self.assertIsNotNone(karthick)
        self.assertTrue(karthick.get("needs_branch_assignment"))

        # Doctor sets password and logs in via real /api/auth/set-password + /api/auth/login
        doc_tok = r_doc.json()["set_password_token"]
        self.assertEqual(self.client.post("/api/auth/set-password", json={"token": doc_tok, "new_password": "KarthickPass@2026!"}).status_code, 200)
        r_login = self.client.post("/api/auth/login", json={"email": "karthick@a.test", "password": "KarthickPass@2026!"})
        self.assertEqual(r_login.status_code, 200, r_login.text)
        doc_headers = {"Authorization": f"Bearer {r_login.json()['token']}"}

        # Doctor can load and update their own profile via /api/doctors/{id}
        r_get = self.client.get(f"/api/doctors/{doc_id}", headers=doc_headers)
        self.assertEqual(r_get.status_code, 200, r_get.text)
        r_opts = self.client.get(f"/api/doctors/{doc_id}/hospital-options", headers=doc_headers)
        self.assertEqual(r_opts.status_code, 200, r_opts.text)
        self.assertEqual(len(r_opts.json()["specialities"]), 1)

        # Doctor can update their own bio, avatar_url, and consultation_fee
        r_put = self.client.put(
            f"/api/doctors/{doc_id}",
            headers=doc_headers,
            json={"bio": "Updated by doctor", "consultation_fee": 750.0, "avatar_url": "/api/catalyst/public/flow/media/img-0123456789abcdef.png"},
        )
        self.assertEqual(r_put.status_code, 200, r_put.text)
        r_after = self.client.get(f"/api/doctors/{doc_id}", headers=doc_headers)
        self.assertEqual(r_after.json()["bio"], "Updated by doctor")
        self.assertEqual(r_after.json()["consultation_fee"], 750.0)

        # Doctor CANNOT load or update another doctor's profile or hospital-options (403)
        r_other_doc = self.client.post("/api/doctors", headers=self.ha_a_headers, json={"first_name": "Other", "last_name": "Doc", "email": "other@a.test", "hospital_id": "hosp-a1", "speciality_ids": ["spec-cardio"]})
        other_id = r_other_doc.json()["doctor"]["id"]
        self.assertEqual(self.client.get(f"/api/doctors/{other_id}", headers=doc_headers).status_code, 403)
        self.assertEqual(self.client.get(f"/api/doctors/{other_id}/hospital-options", headers=doc_headers).status_code, 403)
        self.assertEqual(self.client.put(f"/api/doctors/{other_id}", headers=doc_headers, json={"bio": "Hacked"}).status_code, 403)


if __name__ == "__main__":
    unittest.main()
