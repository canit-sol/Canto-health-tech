"""
End-to-end tests for Hospital Admin Portal enhancements (100% Zoho Catalyst RAM test store):
1. WebP / PNG / JPG image upload (Stratus) & doctor profile image set/delete
2. Branch profile image upload/delete + branch location map_url (admin & patient POV)
3. Hospital-scoped specialities CRUD + real doctor assignment reflection (no dummy specialities)
4. 3-session schedule rules (morning, afternoon, evening) + slot generation
5. Hospital profile uploaded hero image & logo, contact email/phone, 5 social links
6. Account security management (username, email, password change, login by username)
7. Forgot-password & reset-password flow end-to-end
"""

import base64
import os
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "portal-enhancements-key-min-32-chars!!")
os.environ.setdefault("CATALYST_CRON_SECRET", "canto-isolated-test-cron-secret-value")

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
for _p in (str(BACKEND_DIR), str(ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from fastapi.testclient import TestClient

from auth import create_user_session, hash_password, reset_rate_limit_stores
from catalyst_store import catalyst_store
from catalyst_stratus import catalyst_stratus
from main import app
from routers.patient_flow import reset_booking_rate_limits
from slug_utils import RESERVED_SLUGS

VALID_PNG_BYTES = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc```\x00\x00"
    b"\x00\x04\x00\x01\xf6\x178U\x00\x00\x00\x00IEND\xaeB`\x82"
)
# Minimal valid RIFF/WEBP header
VALID_WEBP_BYTES = b"RIFF\x1a\x00\x00\x00WEBPVP8 \x0e\x00\x00\x00\x30\x01\x00\x9d\x01\x2a\x01\x00\x01\x00\x02\x00\x34\x25"


class TestHospitalAdminPortalEnhancements(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)

        catalyst_store.reset_test_store()
        catalyst_stratus.reset_test_stratus()
        reset_rate_limit_stores()
        reset_booking_rate_limits()

        cls.client = TestClient(app)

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

        now_iso = datetime.now(timezone.utc).isoformat()
        admin_hash = hash_password("AdminPass@2026", email="admin@pe-hosp.test")

        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-pe",
                "name": "PE Care Hospital",
                "legal_name": "PE Care Ltd",
                "license_number": "LIC-PE-01",
                "slug": "pe-care",
                "contact_email": "care@pe-hosp.test",
                "contact_phone": "+91 80 4000 1000",
                "city": "Bengaluru",
                "state": "Karnataka",
                "timezone": "Asia/Kolkata",
                "quote": "Trusted multi-speciality care",
                "is_published": True,
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "branches",
            {
                "id": "br-pe-1",
                "hospital_id": "hosp-pe",
                "name": "PE Central Campus",
                "slug": "pe-central",
                "code": "PE-CEN-01",
                "address_line1": "42 MG Road",
                "city": "Bengaluru",
                "state": "Karnataka",
                "postal_code": "560001",
                "timezone": "Asia/Kolkata",
                "phone": "+91 80 4000 1111",
                "email": "central@pe-hosp.test",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "departments",
            {
                "id": "dept-pe-1",
                "name": "General OPD",
                "code": "PE-GEN",
                "is_active": True,
                "hospital_id": "hosp-pe",
            },
        )
        catalyst_store.insert(
            "branch_departments",
            {
                "id": "bd-pe-1",
                "branch_id": "br-pe-1",
                "department_id": "dept-pe-1",
                "is_active": True,
            },
        )
        # Seed a global dummy speciality that is NOT assigned to hosp-pe
        catalyst_store.insert(
            "specialities",
            {
                "id": "spec-dummy-global",
                "hospital_id": None,
                "name": "Dummy Global Spec",
                "slug": "dummy-global-spec",
                "icon_name": "Stethoscope",
                "is_active": True,
            },
        )
        # Hospital admin user
        catalyst_store.insert(
            "users",
            {
                "id": "usr-pe-admin",
                "role_id": "hospital_admin",
                "email": "admin@pe-hosp.test",
                "first_name": "Priya",
                "last_name": "Admin",
                "phone": "+91 90000 11111",
                "password_hash": admin_hash,
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-pe-admin",
                "user_id": "usr-pe-admin",
                "role_id": "hospital_admin",
                "hospital_id": "hosp-pe",
                "granted_at": now_iso,
            },
        )
        # Doctor in hosp-pe
        catalyst_store.insert(
            "users",
            {
                "id": "doc-pe-1",
                "role_id": "doctor",
                "email": "doc1@pe-hosp.test",
                "first_name": "Arjun",
                "last_name": "Rao",
                "phone": "+91 90000 22222",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctors",
            {
                "id": "doc-pe-1",
                "user_id": "doc-pe-1",
                "medical_license_number": "KMC-PE-101",
                "qualification": "MBBS, MD",
                "experience_years": 12,
                "bio": "Senior physician",
                "consultation_fee": 800.0,
                "is_verified": True,
                "created_at": now_iso,
                "hospital_id": "hosp-pe",
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-pe-doc1",
                "user_id": "doc-pe-1",
                "role_id": "doctor",
                "hospital_id": "hosp-pe",
                "granted_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospital_doctor_slugs",
            {
                "id": "hds-pe-1",
                "hospital_id": "hosp-pe",
                "doctor_id": "doc-pe-1",
                "slug": "dr-arjun-rao",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": "assign-pe-1",
                "doctor_id": "doc-pe-1",
                "branch_department_id": "bd-pe-1",
                "consultation_fee": 800.0,
                "consultation_mode": "both",
                "start_date": "2026-01-01",
                "is_active": True,
                "created_at": now_iso,
            },
        )

        cls.admin_token = create_user_session("usr-pe-admin")
        cls.admin_headers = {"Authorization": f"Bearer {cls.admin_token}"}

    def setUp(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)
        reset_rate_limit_stores()
        reset_booking_rate_limits()

    def _upload_png(self, name="logo.png") -> str:
        b64 = "data:image/png;base64," + base64.b64encode(VALID_PNG_BYTES).decode()
        res = self.client.post(
            "/api/uploads/image",
            headers=self.admin_headers,
            json={"filename": name, "data": b64},
        )
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()["url"]

    def test_01_webp_upload_and_doctor_avatar_set_and_delete(self):
        # WebP upload works via Catalyst Stratus and serves image/webp
        b64_webp = "data:image/webp;base64," + base64.b64encode(VALID_WEBP_BYTES).decode()
        res = self.client.post(
            "/api/uploads/image",
            headers=self.admin_headers,
            json={"filename": "clinic-logo.webp", "data": b64_webp},
        )
        self.assertEqual(res.status_code, 200, res.text)
        webp_url = res.json()["url"]
        self.assertTrue(webp_url.endswith(".webp"))
        self.assertEqual(res.json().get("storage_provider"), "zoho_catalyst_stratus")
        fetched = self.client.get(webp_url)
        self.assertEqual(fetched.status_code, 200)
        self.assertEqual(fetched.headers["content-type"], "image/webp")

        # Set doctor profile image to uploaded image
        r_set = self.client.put(
            "/api/doctors/doc-pe-1",
            headers=self.admin_headers,
            json={"avatar_url": webp_url, "hospital_id": "hosp-pe"},
        )
        self.assertEqual(r_set.status_code, 200, r_set.text)

        hosp = self.client.get("/api/hospitals/hosp-pe", headers=self.admin_headers).json()
        doc = next(d for d in hosp["doctors"] if d["id"] == "doc-pe-1")
        self.assertEqual(doc["profile"]["avatar_url"], webp_url)

        # Delete doctor profile image by setting empty string
        r_del = self.client.put(
            "/api/doctors/doc-pe-1",
            headers=self.admin_headers,
            json={"avatar_url": "", "hospital_id": "hosp-pe"},
        )
        self.assertEqual(r_del.status_code, 200, r_del.text)
        hosp2 = self.client.get("/api/hospitals/hosp-pe", headers=self.admin_headers).json()
        doc2 = next(d for d in hosp2["doctors"] if d["id"] == "doc-pe-1")
        self.assertIsNone(doc2["profile"]["avatar_url"])

    def test_02_branch_image_and_map_url_reflect_on_patient_pov(self):
        img_url = self._upload_png("branch-photo.png")
        map_url = "https://maps.google.com/?q=12.9716,77.5946"

        res = self.client.put(
            "/api/branches/br-pe-1",
            headers=self.admin_headers,
            json={"image_url": img_url, "map_url": map_url},
        )
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(res.json()["branch"]["image_url"], img_url)
        self.assertEqual(res.json()["branch"]["map_url"], map_url)

        # Verify Patient POV returns branch image_url and map_url
        pub = self.client.get("/api/catalyst/public/flow/pe-care")
        self.assertEqual(pub.status_code, 200, pub.text)
        b_pub = next(b for b in pub.json()["branches"] if b["id"] == "br-pe-1")
        self.assertEqual(b_pub["image_url"], img_url)
        self.assertEqual(b_pub["map_url"], map_url)

        # Direct doctor booking profile also returns branch map_url
        doc_pub = self.client.get("/api/catalyst/public/flow/pe-care/doctors/dr-arjun-rao")
        self.assertEqual(doc_pub.status_code, 200, doc_pub.text)
        self.assertEqual(doc_pub.json()["branches"][0]["map_url"], map_url)

        # Delete branch image
        res_del = self.client.put(
            "/api/branches/br-pe-1",
            headers=self.admin_headers,
            json={"image_url": ""},
        )
        self.assertEqual(res_del.status_code, 200, res_del.text)
        self.assertIsNone(res_del.json()["branch"]["image_url"])

    def test_03_hospital_specialities_sync_doctors_and_exclude_dummy_globals(self):
        # Initially, dummy global speciality is NOT leaked into hosp-pe
        h0 = self.client.get("/api/hospitals/hosp-pe", headers=self.admin_headers).json()
        spec_names_0 = [s["name"] for s in h0["specialities"]]
        self.assertNotIn("Dummy Global Spec", spec_names_0)

        # Create a hospital speciality and assign doc-pe-1
        r_create = self.client.post(
            "/api/hospitals/hosp-pe/specialities",
            headers=self.admin_headers,
            json={
                "name": "Interventional Cardiology",
                "icon_name": "Heart",
                "description": "Heart & vascular procedures",
                "is_active": True,
                "doctor_ids": ["doc-pe-1"],
            },
        )
        self.assertEqual(r_create.status_code, 201, r_create.text)
        spec_id = r_create.json()["speciality"]["id"]

        # Verify doctor assignment immediately reflects on hospital specialities & doctor record
        h1 = self.client.get("/api/hospitals/hosp-pe", headers=self.admin_headers).json()
        sp = next(s for s in h1["specialities"] if s["id"] == spec_id)
        self.assertEqual(sp["assigned_doctor_ids"], ["doc-pe-1"])
        self.assertEqual(len(sp["assigned_doctors"]), 1)
        self.assertEqual(sp["assigned_doctors"][0]["id"], "doc-pe-1")

        # Update speciality to unassign doc-pe-1 and verify reflection
        r_upd = self.client.put(
            f"/api/hospitals/hosp-pe/specialities/{spec_id}",
            headers=self.admin_headers,
            json={
                "name": "Interventional Cardiology",
                "icon_name": "Heart",
                "description": "Updated scope",
                "is_active": True,
                "doctor_ids": [],
            },
        )
        self.assertEqual(r_upd.status_code, 200, r_upd.text)
        h2 = self.client.get("/api/hospitals/hosp-pe", headers=self.admin_headers).json()
        sp2 = next(s for s in h2["specialities"] if s["id"] == spec_id)
        self.assertEqual(sp2["assigned_doctor_ids"], [])

    def test_04_three_sessions_morning_afternoon_evening_schedule(self):
        # Save Session 1 (morning), Session 2 (afternoon), Session 3 (evening) for Monday (day_of_week=1)
        for sess, start, end in [
            ("morning", "09:00", "12:00"),
            ("afternoon", "14:00", "16:00"),
            ("evening", "17:30", "19:30"),
        ]:
            r = self.client.post(
                "/api/schedules/rules",
                headers=self.admin_headers,
                json={
                    "doctor_assignment_id": "assign-pe-1",
                    "day_of_week": 1,
                    "session_type": sess,
                    "start_time": start,
                    "end_time": end,
                    "slot_duration_minutes": 30,
                    "is_active": True,
                },
            )
            self.assertEqual(r.status_code, 200, r.text)

        sched = self.client.get("/api/schedules/assignments/assign-pe-1", headers=self.admin_headers)
        self.assertEqual(sched.status_code, 200)
        sessions = {rule["session_type"] for rule in sched.json()["rules"]}
        self.assertEqual(sessions, {"morning", "afternoon", "evening"})

        # Check live slot generation for next Monday includes slots from all 3 sessions
        today = datetime.now().date()
        days_ahead = (0 - today.weekday()) % 7 or 7
        next_mon = (today + timedelta(days=days_ahead)).strftime("%Y-%m-%d")
        slots_res = self.client.get(
            f"/api/catalyst/public/flow/pe-care/doctors/dr-arjun-rao/slots?branch_slug=pe-central&date={next_mon}"
        )
        self.assertEqual(slots_res.status_code, 200, slots_res.text)
        start_times = {s["start_time"] for s in slots_res.json()["slots"]}
        self.assertIn("09:00", start_times)
        self.assertIn("14:00", start_times)
        self.assertIn("17:30", start_times)

    def test_05_hospital_profile_uploads_contact_and_five_social_links(self):
        hero_url = self._upload_png("hero.png")
        logo_url = self._upload_png("hosp-logo.png")
        socials = {
            "website": "https://pecare.example.org",
            "instagram": "https://instagram.com/pecare",
            "facebook": "https://facebook.com/pecare",
            "linkedin": "https://linkedin.com/company/pecare",
            "youtube": "https://youtube.com/@pecare",
        }

        res = self.client.put(
            "/api/hospitals/hosp-pe/profile",
            headers=self.admin_headers,
            json={
                "quote": "Modern care, human touch",
                "about": "Leading multi-speciality center.",
                "hero_image_url": hero_url,
                "logo_url": logo_url,
                "contact_email": "helpdesk@pecare.example.org",
                "contact_phone": "+91 80 4111 2222",
                "social_links": socials,
                "is_published": True,
            },
        )
        self.assertEqual(res.status_code, 200, res.text)
        h = res.json()["hospital"]
        self.assertEqual(h["hero_image_url"], hero_url)
        self.assertEqual(h["logo_url"], logo_url)
        self.assertEqual(h["contact_email"], "helpdesk@pecare.example.org")
        self.assertEqual(h["contact_phone"], "+91 80 4111 2222")
        self.assertEqual(h["social_links"], socials)

        # Rejects hero quote exceeding 150 characters with 422
        r_long = self.client.put(
            "/api/hospitals/hosp-pe/profile",
            headers=self.admin_headers,
            json={"quote": "A" * 151},
        )
        self.assertEqual(r_long.status_code, 422, r_long.text)

        # Accepts exactly 150 characters
        r_exact = self.client.put(
            "/api/hospitals/hosp-pe/profile",
            headers=self.admin_headers,
            json={"quote": "B" * 150},
        )
        self.assertEqual(r_exact.status_code, 200, r_exact.text)

        # Public flow reflects uploaded hero/logo and 5 social links
        pub = self.client.get("/api/catalyst/public/flow/pe-care").json()["hospital"]
        self.assertEqual(pub["hero_image_url"], hero_url)
        self.assertEqual(pub["logo_url"], logo_url)
        self.assertEqual(pub["social_links"], socials)

    def test_06_security_management_username_password_and_forgot_password(self):
        # Set username + change password via /api/auth/account
        res = self.client.put(
            "/api/auth/account",
            headers=self.admin_headers,
            json={
                "username": "priya.peadmin",
                "email": "admin@pe-hosp.test",
                "current_password": "AdminPass@2026",
                "new_password": "NewSecurePass@2026",
            },
        )
        self.assertEqual(res.status_code, 200, res.text)
        self.assertTrue(res.json()["password_changed"])
        self.assertEqual(res.json()["account"]["username"], "priya.peadmin")

        # Login using the newly configured username + new password
        login_res = self.client.post(
            "/api/auth/login",
            json={"email": "priya.peadmin", "password": "NewSecurePass@2026"},
        )
        self.assertEqual(login_res.status_code, 200, login_res.text)
        self.assertEqual(login_res.json()["user"]["username"], "priya.peadmin")

        # Forgot password -> reset password -> login with reset password
        fp = self.client.post("/api/auth/forgot-password", json={"email": "priya.peadmin"})
        self.assertEqual(fp.status_code, 200, fp.text)
        reset_token = fp.json()["reset_token"]
        self.assertTrue(reset_token.startswith("reset_"))

        rp = self.client.post(
            "/api/auth/reset-password",
            json={"token": reset_token, "new_password": "ResetFinalPass@2026"},
        )
        self.assertEqual(rp.status_code, 200, rp.text)

        login_after = self.client.post(
            "/api/auth/login",
            json={"email": "admin@pe-hosp.test", "password": "ResetFinalPass@2026"},
        )
        self.assertEqual(login_after.status_code, 200, login_after.text)


if __name__ == "__main__":
    unittest.main()
