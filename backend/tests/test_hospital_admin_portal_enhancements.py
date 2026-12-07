"""
End-to-end tests for Hospital Admin Portal enhancements:
1. WebP / PNG / JPG image upload & doctor profile image set/delete
2. Branch profile image upload/delete + branch location map_url (admin & patient POV)
3. Hospital-scoped specialities CRUD + real doctor assignment reflection (no dummy specialities)
4. 3-session schedule rules (morning, afternoon, evening) + slot generation
5. Hospital profile uploaded hero image & logo, contact email/phone, 5 social links
6. Account security management (username, email, password change, login by username)
7. Forgot-password & reset-password flow end-to-end
"""

import base64
import os
import shutil
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from fastapi.testclient import TestClient

TEST_DB_PATH = Path(__file__).resolve().parent / "test_portal_enhancements.db"
TEST_UPLOADS_DIR = Path(__file__).resolve().parent / "tmp_portal_uploads"
os.environ.setdefault("CANTO_MASTER_KEY", "portal-enhancements-key-min-32-chars!!")

from backend.main import app
from backend.database import get_db, init_db
from backend.auth import create_user_session, hash_password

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
        cls._prev_db_path = os.environ.get("CANTO_DB_PATH")
        cls._prev_uploads_dir = os.environ.get("CANTO_UPLOADS_DIR")
        os.environ["CANTO_DB_PATH"] = str(TEST_DB_PATH)
        os.environ["CANTO_UPLOADS_DIR"] = str(TEST_UPLOADS_DIR)

        for p in [TEST_DB_PATH, Path(str(TEST_DB_PATH) + "-wal"), Path(str(TEST_DB_PATH) + "-shm")]:
            if p.exists():
                p.unlink()
        if TEST_UPLOADS_DIR.exists():
            shutil.rmtree(TEST_UPLOADS_DIR)

        init_db()
        cls.client = TestClient(app)

        now_iso = datetime.now(timezone.utc).isoformat()
        admin_hash = hash_password("AdminPass@2026", email="admin@pe-hosp.test")

        with get_db(immediate=True) as conn:
            conn.execute(
                """
                INSERT INTO hospitals (
                    id, name, legal_name, license_number, slug, contact_email, contact_phone,
                    city, state, timezone, quote, is_published, is_active, created_at, updated_at
                ) VALUES (
                    'hosp-pe', 'PE Care Hospital', 'PE Care Ltd', 'LIC-PE-01', 'pe-care',
                    'care@pe-hosp.test', '+91 80 4000 1000', 'Bengaluru', 'Karnataka',
                    'Asia/Kolkata', 'Trusted multi-speciality care', 1, 1, ?, ?
                )
                """,
                (now_iso, now_iso),
            )
            conn.execute(
                """
                INSERT INTO branches (
                    id, hospital_id, name, slug, code, address_line1, city, state, postal_code,
                    timezone, phone, email, is_active, created_at
                ) VALUES (
                    'br-pe-1', 'hosp-pe', 'PE Central Campus', 'pe-central', 'PE-CEN-01',
                    '42 MG Road', 'Bengaluru', 'Karnataka', '560001',
                    'Asia/Kolkata', '+91 80 4000 1111', 'central@pe-hosp.test', 1, ?
                )
                """,
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO departments (id, name, code, is_active, hospital_id) VALUES ('dept-pe-1', 'General OPD', 'PE-GEN', 1, 'hosp-pe')"
            )
            conn.execute(
                "INSERT INTO branch_departments (id, branch_id, department_id, is_active) VALUES ('bd-pe-1', 'br-pe-1', 'dept-pe-1', 1)"
            )
            # Seed a global dummy speciality that is NOT assigned to hosp-pe
            conn.execute(
                "INSERT OR IGNORE INTO specialities (id, hospital_id, name, slug, icon_name, is_active) VALUES ('spec-dummy-global', NULL, 'Dummy Global Spec', 'dummy-global-spec', 'Stethoscope', 1)"
            )
            # Hospital admin user
            conn.execute(
                """
                INSERT INTO profiles (id, email, first_name, last_name, phone, password_hash, created_at, updated_at)
                VALUES ('usr-pe-admin', 'admin@pe-hosp.test', 'Priya', 'Admin', '+91 90000 11111', ?, ?, ?)
                """,
                (admin_hash, now_iso, now_iso),
            )
            conn.execute(
                "INSERT INTO user_roles (id, user_id, role_id, hospital_id, granted_at) VALUES ('ur-pe-admin', 'usr-pe-admin', 'hospital_admin', 'hosp-pe', ?)",
                (now_iso,),
            )
            # Doctor in hosp-pe
            conn.execute(
                """
                INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at)
                VALUES ('doc-pe-1', 'doc1@pe-hosp.test', 'Arjun', 'Rao', '+91 90000 22222', ?, ?)
                """,
                (now_iso, now_iso),
            )
            conn.execute(
                """
                INSERT INTO doctors (id, medical_license_number, qualification, experience_years, bio, consultation_fee, is_verified, created_at, hospital_id)
                VALUES ('doc-pe-1', 'KMC-PE-101', 'MBBS, MD', 12, 'Senior physician', 800, 1, ?, 'hosp-pe')
                """,
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO user_roles (id, user_id, role_id, hospital_id, granted_at) VALUES ('ur-pe-doc1', 'doc-pe-1', 'doctor', 'hosp-pe', ?)",
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO hospital_doctor_slugs (id, hospital_id, doctor_id, slug, created_at) VALUES ('hds-pe-1', 'hosp-pe', 'doc-pe-1', 'dr-arjun-rao', ?)",
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO doctor_assignments (id, doctor_id, branch_department_id, consultation_fee, consultation_mode, start_date, is_active, created_at)
                VALUES ('assign-pe-1', 'doc-pe-1', 'bd-pe-1', 800, 'both', '2026-01-01', 1, ?)
                """,
                (now_iso,),
            )

        cls.admin_token = create_user_session("usr-pe-admin")
        cls.admin_headers = {"Authorization": f"Bearer {cls.admin_token}"}

    @classmethod
    def tearDownClass(cls):
        if cls._prev_db_path is None:
            os.environ.pop("CANTO_DB_PATH", None)
        else:
            os.environ["CANTO_DB_PATH"] = cls._prev_db_path

        if cls._prev_uploads_dir is None:
            os.environ.pop("CANTO_UPLOADS_DIR", None)
        else:
            os.environ["CANTO_UPLOADS_DIR"] = cls._prev_uploads_dir

        for p in [TEST_DB_PATH, Path(str(TEST_DB_PATH) + "-wal"), Path(str(TEST_DB_PATH) + "-shm")]:
            if p.exists():
                try:
                    p.unlink()
                except Exception:
                    pass
        if TEST_UPLOADS_DIR.exists():
            shutil.rmtree(TEST_UPLOADS_DIR, ignore_errors=True)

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
        # WebP upload works and serves image/webp
        b64_webp = "data:image/webp;base64," + base64.b64encode(VALID_WEBP_BYTES).decode()
        res = self.client.post(
            "/api/uploads/image",
            headers=self.admin_headers,
            json={"filename": "clinic-logo.webp", "data": b64_webp},
        )
        self.assertEqual(res.status_code, 200, res.text)
        webp_url = res.json()["url"]
        self.assertTrue(webp_url.endswith(".webp"))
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
