"""
Automated tests for Step 2:
- Unpublished hospital defaults (is_published = 0) & Coming Soon payload on EVERY public endpoint
- Older DB migration + one-time active-hospital backfill + API-level hero_layout validation
- Hospital Admin publish checklist enforcement, HTML-stripping on quote/about, HTTPS hero_image_url, and Super Admin unpublish
- Slug redirects across /<slug>, /<slug>/book, /<slug>/<doctor>, /<slug>/<doctor>/book and reserved slugs
"""

import os
import sqlite3
import unittest
from datetime import datetime, timezone
from pathlib import Path
from fastapi.testclient import TestClient

TEST_DB_PATH = Path(__file__).resolve().parent / "test_landing_publish.db"
MIGRATED_DB_PATH = Path(__file__).resolve().parent / "test_landing_migrated.db"
os.environ.setdefault("CANTO_MASTER_KEY", "landing-publish-test-master-key-min-32!")

from backend.main import app
from backend.database import get_db, init_db
from backend.auth import create_user_session, reset_rate_limit_stores
from backend.routers.patient_flow import reset_booking_rate_limits
from catalyst_client import catalyst_client
from catalyst_auth import create_catalyst_admin_session


class TestHospitalLandingAndPublishing(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._prev_db_path = os.environ.get("CANTO_DB_PATH")
        os.environ["CANTO_DB_PATH"] = str(TEST_DB_PATH)
        for base in (TEST_DB_PATH, MIGRATED_DB_PATH):
            for suffix in ("", "-wal", "-shm"):
                p = Path(str(base) + suffix)
                if p.exists():
                    p.unlink()

        init_db()
        cls.client = TestClient(app)

        cls._saved_tables = {
            name: dict(tbl._rows) for name, tbl in catalyst_client.datastore()._tables.items()
        }

        now_iso = datetime.now(timezone.utc).isoformat()
        with get_db(immediate=True) as conn:
            # Users
            conn.execute(
                """
                INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at)
                VALUES ('usr-sa-pub', 'sa-pub@canto.test', 'Super', 'Admin', '+91 90000 10001', ?, ?)
                """,
                (now_iso, now_iso),
            )
            conn.execute(
                """
                INSERT INTO user_roles (id, user_id, role_id, granted_at)
                VALUES ('ur-sa-pub', 'usr-sa-pub', 'super_admin', ?)
                """,
                (now_iso,),
            )

            # Unpublished hospital (default is_published = 0) WITH full clinical schedule behind it
            conn.execute(
                """
                INSERT INTO hospitals (
                    id, name, legal_name, license_number, slug, tagline, description,
                    contact_email, contact_phone, city, state, postal_code, timezone,
                    is_active, created_at, updated_at
                ) VALUES (
                    'hosp-unpub', 'Horizon Care Hospital', 'Horizon Care Pvt Ltd', 'LIC-UNPUB-01',
                    'horizon-care', 'Old Tagline', 'Old Desc',
                    'hello@horizon.test', '+91 80 4444 5555', 'Bengaluru', 'KA', '560001',
                    'Asia/Kolkata', 1, ?, ?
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
                    'br-unpub-1', 'hosp-unpub', 'MG Road', 'MGROAD', '10 MG Road',
                    'Bengaluru', 'KA', '560001', 'Asia/Kolkata', '+91 80 4444 5556',
                    'mg@horizon.test', 1, ?, 'mg-road'
                )
                """,
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO departments (id, name, code, description, is_active, hospital_id)
                VALUES ('dept-unpub-1', 'Horizon Cardiology', 'HORIZON-CARDIO', 'Heart Care', 1, 'hosp-unpub')
                """
            )
            conn.execute(
                """
                INSERT INTO branch_departments (id, branch_id, department_id, is_active)
                VALUES ('bd-unpub-1', 'br-unpub-1', 'dept-unpub-1', 1)
                """
            )
            conn.execute(
                """
                INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at)
                VALUES ('doc-unpub-1', 'dr.a@horizon.test', 'Asha', 'Rao', '+91 98000 22222', ?, ?)
                """,
                (now_iso, now_iso),
            )
            conn.execute(
                """
                INSERT INTO doctors (
                    id, medical_license_number, qualification, experience_years, bio,
                    consultation_fee, is_verified, created_at
                ) VALUES (
                    'doc-unpub-1', 'KMC-UNPUB-1', 'MBBS, MD', 10, 'Consultant', 800.0, 1, ?
                )
                """,
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO hospital_doctor_slugs (id, hospital_id, doctor_id, slug, created_at)
                VALUES ('hds-unpub-1', 'hosp-unpub', 'doc-unpub-1', 'dr-asha-rao', ?)
                """,
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO doctor_assignments (
                    id, doctor_id, branch_department_id, speciality_id, consultation_fee,
                    consultation_mode, start_date, is_active, created_at
                ) VALUES (
                    'da-unpub-1', 'doc-unpub-1', 'bd-unpub-1', 'spec-1', 800.0,
                    'in_person', '2026-01-01', 1, ?
                )
                """,
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO schedule_rules (
                    id, doctor_assignment_id, day_of_week, session_type, start_time,
                    end_time, slot_duration_minutes, is_active
                ) VALUES (
                    'sr-unpub-1', 'da-unpub-1', 1, 'morning', '09:00', '13:00', 20, 1
                )
                """
            )

            # Empty unpublished hospital for checklist testing ('hosp-chk')
            conn.execute(
                """
                INSERT INTO hospitals (
                    id, name, legal_name, license_number, slug,
                    contact_email, contact_phone, city, state, postal_code, timezone,
                    is_active, created_at, updated_at
                ) VALUES (
                    'hosp-chk', 'Checklist Clinic', 'Checklist Health', 'LIC-CHK-01',
                    'checklist-clinic', 'chk@clinic.test', '+91 80 1111 2222',
                    'Bengaluru', 'KA', '560001', 'Asia/Kolkata', 1, ?, ?
                )
                """,
                (now_iso, now_iso),
            )
            conn.execute(
                """
                INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at)
                VALUES ('usr-ha-chk', 'ha-chk@clinic.test', 'Clinic', 'Admin', '+91 90000 10002', ?, ?)
                """,
                (now_iso, now_iso),
            )
            conn.execute(
                """
                INSERT INTO user_roles (id, user_id, role_id, hospital_id, granted_at)
                VALUES ('ur-ha-chk', 'usr-ha-chk', 'hospital_admin', 'hosp-chk', ?)
                """,
                (now_iso,),
            )

        cls.sa_token = create_user_session("usr-sa-pub")
        cls.ha_chk_token = create_user_session("usr-ha-chk")

        # Also seed unpublished hospital into Catalyst mock datastore
        ds = catalyst_client.datastore()
        cls.cat_unpub_hosp = ds.table("hospitals").insert_row({
            "id": "cat-hosp-unpub",
            "name": "Catalyst Horizon Hospital",
            "code": "CATHOR",
            "slug": "catalyst-horizon",
            "city": "Bengaluru",
            "phone": "+91 80 3333 4444",
            "contact_email": "cat@horizon.test",
            "is_active": True,
        })
        cat_ha_user = ds.table("users").insert_row({
            "id": "cat-usr-ha-unpub",
            "email": "ha@catalyst-horizon.test",
            "name": "Catalyst Horizon Admin",
            "is_active": True,
        })
        ds.table("hospital_admins").insert_row({
            "user_id": cat_ha_user["ROWID"],
            "hospital_id": cls.cat_unpub_hosp["ROWID"],
            "role": "primary_admin",
            "permissions": '["all"]',
            "status": "active",
        })
        cls.cat_admin_token = create_catalyst_admin_session(
            user_rowid=cat_ha_user["ROWID"],
            hospital_id=cls.cat_unpub_hosp["ROWID"],
            role="primary_admin",
            email="ha@catalyst-horizon.test",
        )

    @classmethod
    def tearDownClass(cls):
        for name, rows in cls._saved_tables.items():
            tbl = catalyst_client.datastore().table(name)
            tbl._rows = dict(rows)

        if cls._prev_db_path is None:
            os.environ.pop("CANTO_DB_PATH", None)
        else:
            os.environ["CANTO_DB_PATH"] = cls._prev_db_path

        for base in (TEST_DB_PATH, MIGRATED_DB_PATH):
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

    def test_01_unpublished_hospital_returns_coming_soon_on_every_public_endpoint(self):
        """New hospitals default to is_published = 0 and return Coming Soon across ALL public endpoints."""
        with get_db() as conn:
            row = conn.execute("SELECT is_published FROM hospitals WHERE id = 'hosp-unpub'").fetchone()
            self.assertEqual(row["is_published"], 0)

        # 1. Resolver endpoints
        for route_path in (
            "horizon-care",
            "horizon-care/book",
            "horizon-care/dr-asha-rao",
            "horizon-care/dr-asha-rao/book",
        ):
            r = self.client.get(f"/api/catalyst/public/flow/resolve/{route_path}")
            self.assertEqual(r.status_code, 200, route_path)
            data = r.json()
            self.assertEqual(data.get("type"), "coming_soon", route_path)
            self.assertTrue(data.get("coming_soon"), route_path)
            self.assertFalse(data.get("is_published"), route_path)

        # 2. Landing & branches
        r_landing = self.client.get("/api/catalyst/public/flow/horizon-care")
        self.assertEqual(r_landing.status_code, 200)
        self.assertTrue(r_landing.json()["coming_soon"])
        self.assertFalse(r_landing.json()["is_published"])
        self.assertEqual(r_landing.json()["branches"], [])

        # 3. Specialities
        r_spec = self.client.get("/api/catalyst/public/flow/horizon-care/branches/mg-road/specialities")
        self.assertEqual(r_spec.status_code, 200)
        self.assertTrue(r_spec.json()["coming_soon"])
        self.assertEqual(r_spec.json()["specialities"], [])

        # 4. Doctors list
        r_docs = self.client.get("/api/catalyst/public/flow/horizon-care/branches/mg-road/specialities/cardiology/doctors")
        self.assertEqual(r_docs.status_code, 200)
        self.assertTrue(r_docs.json()["coming_soon"])
        self.assertEqual(r_docs.json()["doctors"], [])

        # 5. Doctor profile
        r_doc_prof = self.client.get("/api/catalyst/public/flow/horizon-care/doctors/dr-asha-rao")
        self.assertEqual(r_doc_prof.status_code, 200)
        self.assertTrue(r_doc_prof.json()["coming_soon"])
        self.assertIsNone(r_doc_prof.json()["doctor"])
        self.assertEqual(r_doc_prof.json()["branches"], [])

        # 6. Slots
        r_slots = self.client.get("/api/catalyst/public/flow/horizon-care/doctors/dr-asha-rao/slots?branch_slug=mg-road&date=2026-12-07")
        self.assertEqual(r_slots.status_code, 200)
        self.assertTrue(r_slots.json()["coming_soon"])
        self.assertEqual(r_slots.json()["slots"], [])

        # 7. Booking POST
        r_book = self.client.post("/api/catalyst/public/flow/book", json={
            "hospital_slug": "horizon-care",
            "branch_slug": "mg-road",
            "speciality_slug": "cardiology",
            "doctor_slug": "dr-asha-rao",
            "appointment_date": "2026-12-07",
            "start_time": "09:00",
            "end_time": "09:20",
            "patient_first_name": "Kiran",
            "patient_last_name": "Test",
            "patient_age": 30,
            "patient_gender": "Male",
            "patient_phone": "9876543210",
        })
        self.assertEqual(r_book.status_code, 403)
        self.assertTrue(r_book.json()["coming_soon"])
        self.assertFalse(r_book.json()["is_published"])

        with get_db() as conn:
            cnt = conn.execute("SELECT COUNT(*) FROM appointments WHERE hospital_id = 'hosp-unpub'").fetchone()[0]
            self.assertEqual(cnt, 0)

        # 8. Catalyst public hospital specialities & doctor endpoints
        r_cat_spec = self.client.get("/api/catalyst/public/hospitals/catalyst-horizon/specialities")
        self.assertEqual(r_cat_spec.status_code, 200)
        self.assertTrue(r_cat_spec.json()["coming_soon"])

        r_cat_doc = self.client.get("/api/catalyst/public/doctors/catalyst-horizon/any-doctor")
        self.assertEqual(r_cat_doc.status_code, 200)
        self.assertTrue(r_cat_doc.json()["coming_soon"])

    def test_02_migrated_older_db_backfill_once_and_api_rejects_invalid_hero_layout(self):
        """
        Migrating an older SQLite DB (without hero_layout CHECK constraint):
        - Backfills active hospitals to is_published = 1 once (not on future restarts)
        - Rejects invalid hero_layout values through the API on both SQLite and Catalyst endpoints.
        """
        prev_env = os.environ.get("CANTO_DB_PATH")
        try:
            # Build an older-version DB lacking the 6 new hospitals columns
            conn = sqlite3.connect(str(MIGRATED_DB_PATH))
            conn.executescript("""
                CREATE TABLE hospitals (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    legal_name TEXT NOT NULL,
                    license_number TEXT NOT NULL UNIQUE,
                    slug TEXT NOT NULL UNIQUE,
                    tagline TEXT,
                    description TEXT,
                    logo_url TEXT,
                    cover_image_url TEXT,
                    website_url TEXT,
                    contact_email TEXT NOT NULL,
                    contact_phone TEXT NOT NULL,
                    city TEXT NOT NULL,
                    state TEXT NOT NULL,
                    postal_code TEXT,
                    timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
                    accreditations TEXT NOT NULL DEFAULT '[]',
                    is_active INTEGER NOT NULL DEFAULT 1,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                INSERT INTO hospitals (
                    id, name, legal_name, license_number, slug, contact_email,
                    contact_phone, city, state, is_active, created_at, updated_at
                ) VALUES (
                    'mig-active', 'Migrated Active', 'Mig Pvt', 'LIC-MIG-1',
                    'mig-active', 'a@mig.test', '+91 80 1234 0001', 'BLR', 'KA', 1, '2026-01-01', '2026-01-01'
                );
                INSERT INTO hospitals (
                    id, name, legal_name, license_number, slug, contact_email,
                    contact_phone, city, state, is_active, created_at, updated_at
                ) VALUES (
                    'mig-inactive', 'Migrated Inactive', 'Mig Pvt', 'LIC-MIG-2',
                    'mig-inactive', 'b@mig.test', '+91 80 1234 0002', 'BLR', 'KA', 0, '2026-01-01', '2026-01-01'
                );
            """)
            conn.commit()
            conn.close()

            os.environ["CANTO_DB_PATH"] = str(MIGRATED_DB_PATH)
            init_db()

            now_iso = datetime.now(timezone.utc).isoformat()
            with get_db(immediate=True) as mconn:
                r_act = mconn.execute("SELECT is_published FROM hospitals WHERE id = 'mig-active'").fetchone()
                r_inact = mconn.execute("SELECT is_published FROM hospitals WHERE id = 'mig-inactive'").fetchone()
                self.assertEqual(r_act["is_published"], 1)
                self.assertEqual(r_inact["is_published"], 0)

                mconn.execute(
                    "INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at) VALUES ('usr-mig-ha', 'ha@mig.test', 'Mig', 'Admin', '+91 90000 00099', ?, ?)",
                    (now_iso, now_iso),
                )
                mconn.execute(
                    "INSERT INTO user_roles (id, user_id, role_id, hospital_id, granted_at) VALUES ('ur-mig-ha', 'usr-mig-ha', 'hospital_admin', 'mig-active', ?)",
                    (now_iso,),
                )
                mconn.execute(
                    "INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at) VALUES ('usr-mig-sa', 'sa@mig.test', 'Mig', 'Super', '+91 90000 00098', ?, ?)",
                    (now_iso, now_iso),
                )
                mconn.execute(
                    "INSERT INTO user_roles (id, user_id, role_id, granted_at) VALUES ('ur-mig-sa', 'usr-mig-sa', 'super_admin', ?)",
                    (now_iso,),
                )

            mig_ha_token = create_user_session("usr-mig-ha")
            mig_sa_token = create_user_session("usr-mig-sa")

            # Unpublish via API, re-run init_db(), confirm backfill does NOT re-run
            r_unpub = self.client.put(
                "/api/hospitals/mig-active/profile",
                headers={"Authorization": f"Bearer {mig_ha_token}"},
                json={"is_published": False},
            )
            self.assertEqual(r_unpub.status_code, 200)
            init_db()
            with get_db() as mconn:
                self.assertEqual(
                    mconn.execute("SELECT is_published FROM hospitals WHERE id = 'mig-active'").fetchone()["is_published"],
                    0,
                )

            # Confirm SQLite migrated column accepts invalid values without DB CHECK — API must reject them!
            for bad_layout in ("center", "image_top", "left", ""):
                r_ha_bad = self.client.put(
                    "/api/hospitals/mig-active/profile",
                    headers={"Authorization": f"Bearer {mig_ha_token}"},
                    json={"hero_layout": bad_layout},
                )
                self.assertEqual(r_ha_bad.status_code, 422, f"Profile endpoint allowed {bad_layout!r}")

                r_sa_bad = self.client.put(
                    "/api/hospitals/mig-active",
                    headers={"Authorization": f"Bearer {mig_sa_token}"},
                    json={"hero_layout": bad_layout},
                )
                self.assertEqual(r_sa_bad.status_code, 422, f"SuperAdmin endpoint allowed {bad_layout!r}")

                r_cat_bad = self.client.put(
                    f"/api/catalyst/hospital-admin/hospitals/{self.cat_unpub_hosp['ROWID']}/profile",
                    headers={"Authorization": f"Bearer {self.cat_admin_token}"},
                    json={"hero_layout": bad_layout},
                )
                self.assertEqual(r_cat_bad.status_code, 422, f"Catalyst endpoint allowed {bad_layout!r}")

            # Valid layouts succeed
            r_ok = self.client.put(
                "/api/hospitals/mig-active/profile",
                headers={"Authorization": f"Bearer {mig_ha_token}"},
                json={"hero_layout": "image_left"},
            )
            self.assertEqual(r_ok.status_code, 200)
            self.assertEqual(r_ok.json()["hospital"]["hero_layout"], "image_left")
        finally:
            if prev_env is None:
                os.environ.pop("CANTO_DB_PATH", None)
            else:
                os.environ["CANTO_DB_PATH"] = prev_env

    def test_03_publish_checklist_html_stripping_https_and_super_admin_unpublish(self):
        """Hospital admin cannot publish until quote, branch, and doctor schedule exist; HTML is stripped; SA can unpublish."""
        ha_headers = {"Authorization": f"Bearer {self.ha_chk_token}"}
        sa_headers = {"Authorization": f"Bearer {self.sa_token}"}

        # Attempt publish with all 3 missing
        r_fail_all = self.client.put("/api/hospitals/hosp-chk/profile", headers=ha_headers, json={"is_published": True})
        self.assertEqual(r_fail_all.status_code, 422)
        missing = r_fail_all.json()["detail"]["missing"]
        self.assertEqual(len(missing), 3)

        # Hospital admin cannot change slug
        r_slug_forbid = self.client.put("/api/hospitals/hosp-chk/profile", headers=ha_headers, json={"slug": "other-slug"})
        self.assertEqual(r_slug_forbid.status_code, 403)

        # Reject non-HTTPS hero_image_url
        r_bad_img = self.client.put(
            "/api/hospitals/hosp-chk/profile",
            headers=ha_headers,
            json={"hero_image_url": "http://example.com/pic.jpg"},
        )
        self.assertEqual(r_bad_img.status_code, 422)

        # Add branch + doctor assignment + schedule rule to 'hosp-chk'
        now_iso = datetime.now(timezone.utc).isoformat()
        with get_db(immediate=True) as conn:
            conn.execute(
                """
                INSERT INTO branches (
                    id, hospital_id, name, code, address_line1, city, state, postal_code,
                    timezone, phone, email, is_active, created_at, slug
                ) VALUES (
                    'br-chk-1', 'hosp-chk', 'Indiranagar', 'CHK-IND', '100ft Road',
                    'Bengaluru', 'KA', '560038', 'Asia/Kolkata', '+91 80 1111 2223',
                    'ind@clinic.test', 1, ?, 'indiranagar'
                )
                """,
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO departments (id, name, code, is_active, hospital_id) VALUES ('dept-chk-1', 'Chk Dept', 'CHK-DEPT', 1, 'hosp-chk')"
            )
            conn.execute(
                "INSERT INTO branch_departments (id, branch_id, department_id, is_active) VALUES ('bd-chk-1', 'br-chk-1', 'dept-chk-1', 1)"
            )
            conn.execute(
                """
                INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at)
                VALUES ('doc-chk-1', 'doc@clinic.test', 'Meera', 'Nair', '+91 98000 33333', ?, ?)
                """,
                (now_iso, now_iso),
            )
            conn.execute(
                "INSERT INTO doctors (id, medical_license_number, qualification, experience_years, consultation_fee, is_verified, created_at) VALUES ('doc-chk-1', 'KMC-CHK-001', 'MBBS', 5, 600, 1, ?)",
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO hospital_doctor_slugs (id, hospital_id, doctor_id, slug, created_at) VALUES ('hds-chk-1', 'hosp-chk', 'doc-chk-1', 'dr-meera-nair', ?)",
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO doctor_assignments (
                    id, doctor_id, branch_department_id, speciality_id, consultation_fee,
                    consultation_mode, start_date, is_active, created_at
                ) VALUES ('da-chk-1', 'doc-chk-1', 'bd-chk-1', 'spec-1', 600, 'in_person', '2026-01-01', 1, ?)
                """,
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO schedule_rules (id, doctor_assignment_id, day_of_week, session_type, start_time, end_time, slot_duration_minutes, is_active) VALUES ('sr-chk-1', 'da-chk-1', 1, 'morning', '09:00', '12:00', 20, 1)"
            )

        # Still missing quote -> rejected with only quote missing
        r_fail_quote = self.client.put("/api/hospitals/hosp-chk/profile", headers=ha_headers, json={"is_published": True})
        self.assertEqual(r_fail_quote.status_code, 422)
        self.assertEqual(r_fail_quote.json()["detail"]["missing"], ["Set hospital quote"])

        # Save HTML quote + about + https image + image_left + publish -> succeeds & strips HTML preserving breaks
        r_pub = self.client.put(
            "/api/hospitals/hosp-chk/profile",
            headers=ha_headers,
            json={
                "quote": "<p>Care <b>Always</b></p><script>alert(1)</script><br>Every Day",
                "about": "<div>First paragraph</div><p>Second line</p>",
                "hero_image_url": "https://cdn.example.com/checklist-hero.jpg",
                "hero_layout": "image_left",
                "landing_template": "default",
                "is_published": True,
            },
        )
        self.assertEqual(r_pub.status_code, 200)
        hosp_out = r_pub.json()["hospital"]
        self.assertEqual(hosp_out["quote"], "Care Always\n\nEvery Day")
        self.assertEqual(hosp_out["about"], "First paragraph\nSecond line")
        self.assertEqual(hosp_out["hero_layout"], "image_left")
        self.assertTrue(hosp_out["is_published"])

        # Public landing endpoint now returns published data
        r_live = self.client.get("/api/catalyst/public/flow/checklist-clinic")
        self.assertEqual(r_live.status_code, 200)
        self.assertFalse(r_live.json()["coming_soon"])
        self.assertEqual(r_live.json()["hospital"]["quote"], "Care Always\n\nEvery Day")

        # Super Admin can always unpublish
        r_sa_unpub = self.client.put(
            "/api/hospitals/hosp-chk",
            headers=sa_headers,
            json={"is_published": False},
        )
        self.assertEqual(r_sa_unpub.status_code, 200)
        self.assertFalse(r_sa_unpub.json()["hospital"]["is_published"])
        r_after_unpub = self.client.get("/api/catalyst/public/flow/checklist-clinic")
        self.assertTrue(r_after_unpub.json()["coming_soon"])

    def test_04_slug_redirects_across_all_four_routes_and_reserved_words(self):
        """Old hospital/doctor slugs redirect across landing, /book, /doctor, /doctor/book; reserved words cannot be slugs."""
        sa_headers = {"Authorization": f"Bearer {self.sa_token}"}

        # All reserved words resolve as reserved and are rejected on hospital slug change
        reserved_words = (
            "privacy", "login", "signin", "auth", "developer", "hospital-admin",
            "design-system", "dev", "book", "about", "doctors", "branches", "contact",
        )
        for word in reserved_words:
            r_res = self.client.get(f"/api/catalyst/public/flow/resolve/{word}")
            self.assertEqual(r_res.status_code, 200, word)
            self.assertEqual(r_res.json().get("type"), "reserved", word)

            r_put = self.client.put("/api/hospitals/hosp-chk", headers=sa_headers, json={"slug": word})
            self.assertEqual(r_put.status_code, 400, f"Reserved slug accepted: {word}")

        # Ensure hosp-chk is published and change hospital slug + doctor slug via Super Admin
        r_hosp_rename = self.client.put(
            "/api/hospitals/hosp-chk",
            headers=sa_headers,
            json={"slug": "checklist-new", "is_published": True},
        )
        self.assertEqual(r_hosp_rename.status_code, 200)

        r_doc_rename = self.client.post(
            "/api/catalyst/public/flow/admin/update-slug",
            headers=sa_headers,
            json={
                "entity_type": "doctor",
                "entity_id": "doc-chk-1",
                "hospital_id": "hosp-chk",
                "new_slug": "dr-meera-new",
            },
        )
        self.assertEqual(r_doc_rename.status_code, 200)

        # Old hospital slug redirects on all 4 route patterns
        for src_path, expected_target in (
            ("checklist-clinic", "/checklist-new"),
            ("checklist-clinic/book", "/checklist-new/book"),
            ("checklist-clinic/dr-meera-new", "/checklist-new/dr-meera-new"),
            ("checklist-clinic/dr-meera-new/book", "/checklist-new/dr-meera-new/book"),
        ):
            r = self.client.get(f"/api/catalyst/public/flow/resolve/{src_path}")
            self.assertEqual(r.status_code, 200, src_path)
            data = r.json()
            self.assertEqual(data.get("type"), "redirect", src_path)
            self.assertEqual(data.get("redirect_to"), expected_target, src_path)

        # Old doctor slug redirects on both doctor profile and doctor/book
        for src_doc, expected_target in (
            ("checklist-new/dr-meera-nair", "/checklist-new/dr-meera-new"),
            ("checklist-new/dr-meera-nair/book", "/checklist-new/dr-meera-new/book"),
        ):
            r = self.client.get(f"/api/catalyst/public/flow/resolve/{src_doc}")
            self.assertEqual(r.status_code, 200, src_doc)
            data = r.json()
            self.assertEqual(data.get("type"), "redirect", src_doc)
            self.assertEqual(data.get("redirect_to"), expected_target, src_doc)

        # Active route types for new slugs
        self.assertEqual(self.client.get("/api/catalyst/public/flow/resolve/checklist-new").json()["type"], "hospital")
        self.assertEqual(self.client.get("/api/catalyst/public/flow/resolve/checklist-new/book").json()["type"], "hospital_book")
        self.assertEqual(self.client.get("/api/catalyst/public/flow/resolve/checklist-new/dr-meera-new").json()["type"], "doctor")
        self.assertEqual(self.client.get("/api/catalyst/public/flow/resolve/checklist-new/dr-meera-new/book").json()["type"], "doctor_book")

    def test_05_retired_public_routes_return_404_or_reserved(self):
        """Old directory/public routes are no longer served on backend."""
        for old_path in (
            "/directory",
            "/hospital/checklist-new",
            "/hospitals/checklist-new",
            "/hospital/checklist-new/doctors",
            "/doctors/dr-meera-new",
            "/book/date",
        ):
            r = self.client.get(old_path)
            self.assertEqual(r.status_code, 404, f"Expected 404 for {old_path}, got {r.status_code}")

        for retired_prefix in ("directory", "hospital", "hospitals", "doctors", "book"):
            r_res = self.client.get(f"/api/catalyst/public/flow/resolve/{retired_prefix}")
            self.assertEqual(r_res.status_code, 200)
            self.assertEqual(r_res.json().get("type"), "reserved")

    def test_06_inactive_hospital_cannot_be_booked_and_404s_publicly(self):
        """A hospital with is_active = 0 (even if is_published = 1) cannot be resolved or booked on any endpoint."""
        now_iso = datetime.now(timezone.utc).isoformat()
        with get_db(immediate=True) as conn:
            conn.execute(
                """
                INSERT INTO hospitals (
                    id, name, legal_name, license_number, slug, quote,
                    contact_email, contact_phone, city, state, postal_code, timezone,
                    is_published, is_active, created_at, updated_at
                ) VALUES (
                    'hosp-inact', 'Deactivated Hospital', 'Deactivated Pvt Ltd', 'LIC-INACT-01',
                    'deactivated-hosp', 'Care quote',
                    'inact@hosp.test', '+91 80 7777 8888', 'Bengaluru', 'KA', '560001',
                    'Asia/Kolkata', 1, 0, ?, ?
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
                    'br-inact-1', 'hosp-inact', 'Main Branch', 'INACT-M', '1 Main St',
                    'Bengaluru', 'KA', '560001', 'Asia/Kolkata', '+91 80 7777 8889',
                    'main@inact.test', 1, ?, 'main-branch'
                )
                """,
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO departments (id, name, code, is_active, hospital_id) VALUES ('dept-inact-1', 'Inact Cardio', 'INACT-CARD', 1, 'hosp-inact')"
            )
            conn.execute(
                "INSERT INTO branch_departments (id, branch_id, department_id, is_active) VALUES ('bd-inact-1', 'br-inact-1', 'dept-inact-1', 1)"
            )
            conn.execute(
                """
                INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at)
                VALUES ('doc-inact-1', 'doc@inact.test', 'Kiran', 'Dev', '+91 98000 55555', ?, ?)
                """,
                (now_iso, now_iso),
            )
            conn.execute(
                "INSERT INTO doctors (id, medical_license_number, qualification, experience_years, consultation_fee, is_verified, created_at) VALUES ('doc-inact-1', 'KMC-INACT-1', 'MBBS', 8, 700, 1, ?)",
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO hospital_doctor_slugs (id, hospital_id, doctor_id, slug, created_at) VALUES ('hds-inact-1', 'hosp-inact', 'doc-inact-1', 'dr-kiran-dev', ?)",
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO doctor_assignments (
                    id, doctor_id, branch_department_id, speciality_id, consultation_fee,
                    consultation_mode, start_date, is_active, created_at
                ) VALUES ('da-inact-1', 'doc-inact-1', 'bd-inact-1', 'spec-1', 700, 'in_person', '2026-01-01', 1, ?)
                """,
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO schedule_rules (id, doctor_assignment_id, day_of_week, session_type, start_time, end_time, slot_duration_minutes, is_active) VALUES ('sr-inact-1', 'da-inact-1', 1, 'morning', '09:00', '12:00', 20, 1)"
            )
            conn.execute(
                """
                INSERT INTO appointment_slots (
                    id, doctor_assignment_id, slot_date, start_time, end_time,
                    start_timestamp_utc, end_timestamp_utc, status, created_at
                )
                VALUES (
                    'slot-inact-1', 'da-inact-1', '2026-12-07', '09:00', '09:20',
                    '2026-12-07T03:30:00Z', '2026-12-07T03:50:00Z', 'available', ?
                )
                """,
                (now_iso,),
            )

        # Resolver returns 404 across all 4 routes
        for path in (
            "deactivated-hosp",
            "deactivated-hosp/book",
            "deactivated-hosp/dr-kiran-dev",
            "deactivated-hosp/dr-kiran-dev/book",
        ):
            r = self.client.get(f"/api/catalyst/public/flow/resolve/{path}")
            self.assertEqual(r.status_code, 200, path)
            self.assertEqual(r.json().get("type"), "404", path)

        # All public endpoints 404
        for ep in (
            "/api/catalyst/public/flow/deactivated-hosp",
            "/api/catalyst/public/flow/deactivated-hosp/branches/main-branch/specialities",
            "/api/catalyst/public/flow/deactivated-hosp/branches/main-branch/specialities/cardiology/doctors",
            "/api/catalyst/public/flow/deactivated-hosp/doctors/dr-kiran-dev",
            "/api/catalyst/public/flow/deactivated-hosp/doctors/dr-kiran-dev/slots?branch_slug=main-branch&date=2026-12-07",
        ):
            r = self.client.get(ep)
            self.assertEqual(r.status_code, 404, ep)

        # Public booking POST returns 404 and inserts 0 appointments
        r_book = self.client.post("/api/catalyst/public/flow/book", json={
            "hospital_slug": "deactivated-hosp",
            "branch_slug": "main-branch",
            "speciality_slug": "cardiology",
            "doctor_slug": "dr-kiran-dev",
            "appointment_date": "2026-12-07",
            "start_time": "09:00",
            "end_time": "09:20",
            "patient_first_name": "Blocked",
            "patient_last_name": "Patient",
            "patient_age": 32,
            "patient_gender": "Male",
            "patient_phone": "9876543210",
        })
        self.assertEqual(r_book.status_code, 404)

        # Staff /api/appointments/book on inactive hospital slot also returns 404
        r_staff_book = self.client.post(
            "/api/appointments/book",
            headers={"Authorization": f"Bearer {self.sa_token}"},
            json={
                "slot_id": "slot-inact-1",
                "chief_complaint": "Chest pain",
                "consultation_type": "in_person",
            },
        )
        self.assertEqual(r_staff_book.status_code, 404)

        with get_db() as conn:
            cnt = conn.execute("SELECT COUNT(*) FROM appointments WHERE hospital_id = 'hosp-inact'").fetchone()[0]
            self.assertEqual(cnt, 0)

        # Catalyst mock inactive hospital also returns 404
        ds = catalyst_client.datastore()
        cat_inact = ds.table("hospitals").insert_row({
            "id": "cat-hosp-inact",
            "name": "Catalyst Inactive Hospital",
            "code": "CATINACT",
            "slug": "catalyst-inactive",
            "city": "Bengaluru",
            "is_published": True,
            "is_active": False,
        })
        self.assertEqual(self.client.get("/api/catalyst/public/hospitals/catalyst-inactive/specialities").status_code, 404)
        self.assertEqual(self.client.get("/api/catalyst/public/doctors/catalyst-inactive/any-doc").status_code, 404)
        self.assertIsNotNone(cat_inact)
