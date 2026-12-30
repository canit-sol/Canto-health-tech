"""
Automated tests covering:
1. Doctor profile URL & specialty consistency (no random/default specialty, stable slug across edits, cross-hospital rejection).
2. Automated doctor welcome email on creation, idempotency on retried requests (no duplicate emails), and retry handling.
3. Doctor soft-delete / archival (RBAC + tenant enforcement, historical appointment preservation, removal from all public/admin listings & bookings, audit log).
4. Doctor social profile persistence (Instagram, Facebook, X) with unconfigured platforms omitted.
"""

import os
import sys
import unittest
from datetime import datetime, timezone

os.environ["CANTO_TEST_MODE"] = "1"
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from fastapi.testclient import TestClient

from main import app
from catalyst_store import catalyst_store
from auth import create_user_session, hash_password
from email_service import EmailProvider, send_email
from routers.doctors import reset_doctor_idempotency_store
from routers.patient_flow import invalidate_landing_cache


class _FlakyProvider(EmailProvider):
    def __init__(self, fail_times: int = 1):
        self.fail_times = fail_times
        self.calls = 0

    def deliver(self, to: str, subject: str, text_body: str, html_body: str) -> None:
        self.calls += 1
        if self.calls <= self.fail_times:
            raise RuntimeError("Transient SMTP timeout")


class TestDoctorLifecycleAndConsistency(unittest.TestCase):
    def setUp(self):
        catalyst_store.reset_test_store()
        reset_doctor_idempotency_store()
        invalidate_landing_cache()
        self.client = TestClient(app)
        now_iso = datetime.now(timezone.utc).isoformat()

        # Hospital A (primary test hospital)
        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-a",
                "name": "Alpha Care Hospital",
                "slug": "alpha-care",
                "is_active": True,
                "is_published": True,
                "contact_phone": "+91 9876543210",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "branches",
            {
                "id": "br-a1",
                "hospital_id": "hosp-a",
                "name": "Alpha Main Branch",
                "branch_name": "Alpha Main Branch",
                "slug": "alpha-main",
                "address_line1": "10 MG Road",
                "city": "Chennai",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        # Hospital B (for cross-tenant isolation tests)
        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-b",
                "name": "Beta Hospital",
                "slug": "beta-hosp",
                "is_active": True,
                "is_published": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "branches",
            {
                "id": "br-b1",
                "hospital_id": "hosp-b",
                "name": "Beta Branch",
                "branch_name": "Beta Branch",
                "slug": "beta-main",
                "is_active": True,
                "created_at": now_iso,
            },
        )

        # Specialities for Hospital A
        for sid, name, slug in [
            ("spec-cardio", "Cardiology", "cardiology"),
            ("spec-neuro", "Neurology", "neurology"),
        ]:
            catalyst_store.insert(
                "specialities",
                {"id": sid, "name": name, "slug": slug, "icon_name": "Stethoscope", "created_at": now_iso},
            )
            catalyst_store.insert(
                "hospital_specialities",
                {
                    "id": f"hs-{sid}",
                    "hospital_id": "hosp-a",
                    "speciality_id": sid,
                    "name": name,
                    "slug": slug,
                    "is_active": True,
                    "created_at": now_iso,
                },
            )

        # Hospital A Admin
        catalyst_store.insert(
            "users",
            {
                "id": "adm-a",
                "email": "admin@alpha.test",
                "first_name": "Alpha",
                "last_name": "Admin",
                "password_hash": hash_password("StrongPass!123"),
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-adm-a",
                "user_id": "adm-a",
                "role_id": "hospital_admin",
                "hospital_id": "hosp-a",
                "composite_key": "adm-a_hospital_admin_hosp-a_all",
                "granted_at": now_iso,
            },
        )
        self.adm_a_token = create_user_session("adm-a")

        # Hospital B Admin
        catalyst_store.insert(
            "users",
            {
                "id": "adm-b",
                "email": "admin@beta.test",
                "first_name": "Beta",
                "last_name": "Admin",
                "password_hash": hash_password("StrongPass!123"),
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-adm-b",
                "user_id": "adm-b",
                "role_id": "hospital_admin",
                "hospital_id": "hosp-b",
                "composite_key": "adm-b_hospital_admin_hosp-b_all",
                "granted_at": now_iso,
            },
        )
        self.adm_b_token = create_user_session("adm-b")

    def test_01_specialty_and_url_consistency_and_no_random_specialty(self):
        headers = {"Authorization": f"Bearer {self.adm_a_token}"}

        # Create doctor with NO specialty -> must NOT auto-assign a random specialty
        no_spec_res = self.client.post(
            "/api/doctors",
            headers=headers,
            json={
                "first_name": "Meera",
                "last_name": "Nair",
                "email": "meera@alpha.test",
                "hospital_id": "hosp-a",
                "branch_id": "br-a1",
                "qualification": "MBBS",
            },
        )
        self.assertEqual(no_spec_res.status_code, 201, no_spec_res.text)
        meera_id = no_spec_res.json()["doctor"]["id"]
        meera_slug = no_spec_res.json()["doctor"]["slug"]

        det = self.client.get(f"/api/doctors/{meera_id}", headers=headers).json()
        self.assertEqual(det["specialities"], [])
        self.assertIsNone(det["primary_speciality_id"])
        self.assertEqual(det["slug"], meera_slug)

        # Landing page must also show empty speciality_name (never "unassigned" or Cardiology)
        landing = self.client.get("/api/catalyst/public/flow/alpha-care/landing").json()
        meera_landing = next(d for d in landing["doctors"] if d["id"] == meera_id)
        self.assertEqual(meera_landing["speciality_name"], "")
        self.assertEqual(meera_landing["slug"], meera_slug)

        # Update doctor's name and assign Neurology -> slug stays mapped to same doctor, specialty reflects Neurology everywhere
        upd = self.client.put(
            f"/api/doctors/{meera_id}",
            headers=headers,
            json={
                "first_name": "Meera Updated",
                "qualification": "MBBS, DM (Neurology)",
                "primary_speciality_id": "spec-neuro",
                "speciality_ids": ["spec-neuro"],
                "hospital_id": "hosp-a",
                "instagram_username": "drmeeranair",
                "instagram_display_name": "Dr. Meera Nair",
                "facebook_url": "https://facebook.com/drmeeranair",
                "x_url": "https://x.com/drmeeranair",
            },
        )
        self.assertEqual(upd.status_code, 200, upd.text)

        # Public doctor profile at original slug still maps to Meera with Neurology & social profiles
        pub = self.client.get(f"/api/catalyst/public/flow/alpha-care/doctors/{meera_slug}").json()
        self.assertEqual(pub["doctor"]["id"], meera_id)
        self.assertEqual(pub["doctor"]["specialities"][0]["name"], "Neurology")
        self.assertEqual(pub["doctor"]["instagram_username"], "drmeeranair")
        self.assertEqual(pub["doctor"]["instagram_display_name"], "Dr. Meera Nair")
        self.assertEqual(pub["doctor"]["facebook_url"], "https://facebook.com/drmeeranair")
        self.assertEqual(pub["doctor"]["x_url"], "https://x.com/drmeeranair")
        self.assertIsNone(pub["doctor"]["youtube_url"])

        # Landing page reflects Neurology too
        landing2 = self.client.get("/api/catalyst/public/flow/alpha-care/landing").json()
        meera_landing2 = next(d for d in landing2["doctors"] if d["id"] == meera_id)
        self.assertEqual(meera_landing2["speciality_name"], "Neurology")

        # Cross-hospital branch assignment must be rejected
        bad_branch = self.client.post(
            "/api/doctors",
            headers=headers,
            json={
                "first_name": "Cross",
                "last_name": "Branch",
                "email": "cross@alpha.test",
                "hospital_id": "hosp-a",
                "branch_id": "br-b1",
            },
        )
        self.assertEqual(bad_branch.status_code, 400)

    def test_02_welcome_email_idempotency_and_retry(self):
        headers = {
            "Authorization": f"Bearer {self.adm_a_token}",
            "Idempotency-Key": "doc-create-retry-key-001",
        }
        payload = {
            "first_name": "Arvind",
            "last_name": "Rao",
            "email": "arvind@alpha.test",
            "hospital_id": "hosp-a",
            "branch_id": "br-a1",
            "primary_speciality_id": "spec-cardio",
            "speciality_ids": ["spec-cardio"],
        }
        r1 = self.client.post("/api/doctors", headers=headers, json=payload)
        self.assertEqual(r1.status_code, 201, r1.text)
        body1 = r1.json()
        self.assertTrue(body1.get("email_log_id"))

        # Retry with the exact same Idempotency-Key -> returns same doctor, NO duplicate email
        r2 = self.client.post("/api/doctors", headers=headers, json=payload)
        self.assertEqual(r2.status_code, 201, r2.text)
        self.assertEqual(r2.json()["doctor"]["id"], body1["doctor"]["id"])

        logs = [
            row
            for row in catalyst_store.list_all("email_log")
            if row.get("recipient") == "arvind@alpha.test" and row.get("template") == "account_invite"
        ]
        self.assertEqual(len(logs), 1, f"Expected exactly 1 welcome email log, got {len(logs)}")

        # Transient SMTP failure retries cleanly and succeeds
        flaky = _FlakyProvider(fail_times=2)
        res = send_email(
            "retry@alpha.test",
            "account_invite",
            {
                "name": "Dr. Retry",
                "hospital_name": "Alpha Care Hospital",
                "role": "Doctor",
                "username": "retry@alpha.test",
                "action_url": "https://app.cantohealthtech.com/set-password?token=secret123",
            },
            provider=flaky,
            max_attempts=3,
        )
        self.assertEqual(res["status"], "sent")
        self.assertEqual(res["attempts"], 3)
        self.assertEqual(flaky.calls, 3)

    def test_03_doctor_soft_delete_rbac_archival_and_public_removal(self):
        adm_a_headers = {"Authorization": f"Bearer {self.adm_a_token}"}
        adm_b_headers = {"Authorization": f"Bearer {self.adm_b_token}"}

        create_res = self.client.post(
            "/api/doctors",
            headers=adm_a_headers,
            json={
                "first_name": "Kiran",
                "last_name": "Menon",
                "email": "kiran@alpha.test",
                "hospital_id": "hosp-a",
                "branch_id": "br-a1",
                "primary_speciality_id": "spec-cardio",
                "speciality_ids": ["spec-cardio"],
            },
        )
        self.assertEqual(create_res.status_code, 201, create_res.text)
        doc_id = create_res.json()["doctor"]["id"]
        doc_slug = create_res.json()["doctor"]["slug"]

        # Seed a historical appointment for this doctor to prove archival preserves records
        catalyst_store.insert(
            "appointments",
            {
                "id": "appt-hist-1",
                "hospital_id": "hosp-a",
                "branch_id": "br-a1",
                "doctor_id": doc_id,
                "appointment_date": "2026-01-10",
                "start_time": "10:00",
                "end_time": "10:20",
                "status": "completed",
            },
        )

        # CORS preflight for DELETE must succeed and allow DELETE (never 405)
        preflight = self.client.options(
            f"/api/doctors/{doc_id}",
            headers={
                "Origin": "http://localhost:5173",
                "Access-Control-Request-Method": "DELETE",
                "Access-Control-Request-Headers": "authorization",
            },
        )
        self.assertEqual(preflight.status_code, 200, preflight.text)
        self.assertIn("DELETE", preflight.headers.get("access-control-allow-methods", ""))

        # Unauthenticated -> 401 (never 405)
        self.assertEqual(self.client.delete(f"/api/doctors/{doc_id}").status_code, 401)

        # Cross-hospital admin -> 403
        self.assertEqual(self.client.delete(f"/api/doctors/{doc_id}", headers=adm_b_headers).status_code, 403)

        # Doctor self -> 403 (only Hospital Admin / Super Admin may delete)
        doc_token = create_user_session(doc_id)
        self.assertEqual(
            self.client.delete(f"/api/doctors/{doc_id}", headers={"Authorization": f"Bearer {doc_token}"}).status_code,
            403,
        )

        # Authorized Hospital Admin deletes doctor -> 200
        del_res = self.client.delete(f"/api/doctors/{doc_id}", headers=adm_a_headers)
        self.assertEqual(del_res.status_code, 200, del_res.text)
        self.assertEqual(del_res.json()["status"], "deleted")

        # Historical appointment is preserved intact
        self.assertIsNotNone(catalyst_store.find_one("appointments", id="appt-hist-1"))

        # Audit log recorded deletion
        audits = [
            a for a in catalyst_store.list_all("audit_logs")
            if a.get("action") == "delete" and a.get("entity_type") == "doctor" and a.get("entity_id") == doc_id
        ]
        self.assertEqual(len(audits), 1)

        # Doctor removed from admin list & detail (404)
        self.assertEqual(self.client.get(f"/api/doctors/{doc_id}", headers=adm_a_headers).status_code, 404)
        doc_list_ids = [d["id"] for d in self.client.get("/api/doctors", headers=adm_a_headers).json()]
        self.assertNotIn(doc_id, doc_list_ids)

        # Doctor removed from ALL public endpoints (resolve, landing, direct profile, slots)
        self.assertEqual(
            self.client.get(f"/api/catalyst/public/flow/resolve/alpha-care/{doc_slug}").json()["type"],
            "404",
        )
        self.assertEqual(
            self.client.get(f"/api/catalyst/public/flow/alpha-care/doctors/{doc_slug}").status_code,
            404,
        )
        self.assertEqual(
            self.client.get(
                f"/api/catalyst/public/flow/alpha-care/doctors/{doc_slug}/slots?branch_slug=alpha-main&date=2026-12-31"
            ).status_code,
            404,
        )
        landing_after = self.client.get("/api/catalyst/public/flow/alpha-care/landing").json()
        self.assertNotIn(doc_id, [d["id"] for d in landing_after["doctors"]])

    def test_04_deleted_doctor_login_token_and_recovery_completely_blocked(self):
        adm_a_headers = {"Authorization": f"Bearer {self.adm_a_token}"}
        create_res = self.client.post(
            "/api/doctors",
            headers=adm_a_headers,
            json={
                "first_name": "Sanjay",
                "last_name": "Verma",
                "email": "sanjay@alpha.test",
                "hospital_id": "hosp-a",
                "branch_id": "br-a1",
                "primary_speciality_id": "spec-cardio",
                "speciality_ids": ["spec-cardio"],
            },
        )
        self.assertEqual(create_res.status_code, 201, create_res.text)
        body = create_res.json()
        doc_id = body["doctor"]["id"]
        invite_token = body["set_password_token"]

        # 1. Doctor sets password & logs in cleanly before deletion
        set_res = self.client.post(
            "/api/auth/set-password",
            json={"token": invite_token, "new_password": "DoctorSecure!2026"},
        )
        self.assertEqual(set_res.status_code, 200, set_res.text)

        login_before = self.client.post(
            "/api/auth/login",
            json={"email": "sanjay@alpha.test", "password": "DoctorSecure!2026"},
        )
        self.assertEqual(login_before.status_code, 200, login_before.text)
        old_token = login_before.json()["token"]

        # Verify old token works before deletion
        me_before = self.client.get(
            f"/api/doctors/{doc_id}",
            headers={"Authorization": f"Bearer {old_token}"},
        )
        self.assertEqual(me_before.status_code, 200, me_before.text)

        # Generate a pre-deletion password reset token to prove recovery is blocked after delete
        fp_before = self.client.post(
            "/api/auth/forgot-password",
            json={"email": "sanjay@alpha.test"},
        )
        self.assertEqual(fp_before.status_code, 200, fp_before.text)
        pre_delete_reset_token = fp_before.json().get("reset_token")
        self.assertTrue(pre_delete_reset_token)

        # 2. Hospital Admin deletes the doctor
        del_res = self.client.delete(f"/api/doctors/{doc_id}", headers=adm_a_headers)
        self.assertEqual(del_res.status_code, 200, del_res.text)

        # 3. Previously issued Bearer token is immediately rejected (401)
        me_after = self.client.get(
            f"/api/doctors/{doc_id}",
            headers={"Authorization": f"Bearer {old_token}"},
        )
        self.assertEqual(me_after.status_code, 401)

        # 4. Actual login attempt with old email + password is blocked (403)
        login_after = self.client.post(
            "/api/auth/login",
            json={"email": "sanjay@alpha.test", "password": "DoctorSecure!2026"},
        )
        self.assertEqual(login_after.status_code, 403, login_after.text)

        # 5. Forgot-password does NOT issue a recovery token for the deleted doctor
        fp_after = self.client.post(
            "/api/auth/forgot-password",
            json={"email": "sanjay@alpha.test"},
        )
        self.assertEqual(fp_after.status_code, 200)
        self.assertNotIn("reset_token", fp_after.json())

        # 6. Pre-deletion reset token cannot restore access
        reset_after = self.client.post(
            "/api/auth/reset-password",
            json={"token": pre_delete_reset_token, "new_password": "NewAttempt!2026"},
        )
        self.assertIn(reset_after.status_code, (400, 403), reset_after.text)

        # 7. Admin cannot re-enable login on a deleted doctor (404)
        reenable = self.client.post(f"/api/doctors/{doc_id}/enable-login", headers=adm_a_headers)
        self.assertEqual(reenable.status_code, 404)


if __name__ == "__main__":
    unittest.main()
