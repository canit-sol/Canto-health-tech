"""
Automated tests for Hospital Landing Pages & Publishing (100% Zoho Catalyst RAM test store):
- Unpublished hospital defaults (is_published = False) & Coming Soon payload on EVERY public endpoint
- Publish state persistence & API-level hero_layout validation across all profile/admin endpoints
- Hospital Admin publish checklist enforcement, HTML-stripping on quote/about, HTTPS hero_image_url, and Super Admin unpublish
- Slug redirects across /<slug>, /<slug>/book, /<slug>/<doctor>, /<slug>/<doctor>/book and reserved slugs
- Retired public routes & inactive hospital 404/booking blocks
"""

import os
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "landing-publish-test-master-key-min-32!")
os.environ.setdefault("CANTO_CRON_SECRET", "canto-isolated-test-cron-secret-value")

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
for _p in (str(BACKEND_DIR), str(ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from fastapi.testclient import TestClient

from auth import create_user_session, reset_rate_limit_stores
from catalyst_auth import create_catalyst_admin_session
from catalyst_client import catalyst_client
from catalyst_store import catalyst_store
from catalyst_stratus import catalyst_stratus
from main import app
from routers.patient_flow import reset_booking_rate_limits
from slug_utils import RESERVED_SLUGS


class TestHospitalLandingAndPublishing(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)

        catalyst_store.reset_test_store()
        catalyst_stratus.reset_test_stratus()
        reset_rate_limit_stores()
        reset_booking_rate_limits()

        cls.client = TestClient(app)

        cls._saved_tables = {
            name: dict(tbl._rows) for name, tbl in catalyst_client.datastore()._tables.items()
        }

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

        now_iso = datetime.now(timezone.utc).isoformat()

        # Users
        catalyst_store.insert(
            "users",
            {
                "id": "usr-sa-pub",
                "role_id": "super_admin",
                "email": "sa-pub@canto.test",
                "first_name": "Super",
                "last_name": "Admin",
                "phone": "+91 90000 10001",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-sa-pub",
                "user_id": "usr-sa-pub",
                "role_id": "super_admin",
                "granted_at": now_iso,
            },
        )

        # Unpublished hospital (default is_published = False) WITH full clinical schedule behind it
        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-unpub",
                "name": "Horizon Care Hospital",
                "legal_name": "Horizon Care Pvt Ltd",
                "license_number": "LIC-UNPUB-01",
                "slug": "horizon-care",
                "tagline": "Old Tagline",
                "description": "Old Desc",
                "contact_email": "hello@horizon.test",
                "contact_phone": "+91 80 4444 5555",
                "city": "Bengaluru",
                "state": "KA",
                "postal_code": "560001",
                "timezone": "Asia/Kolkata",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "branches",
            {
                "id": "br-unpub-1",
                "hospital_id": "hosp-unpub",
                "name": "MG Road",
                "code": "MGROAD",
                "address_line1": "10 MG Road",
                "city": "Bengaluru",
                "state": "KA",
                "postal_code": "560001",
                "timezone": "Asia/Kolkata",
                "phone": "+91 80 4444 5556",
                "email": "mg@horizon.test",
                "is_active": True,
                "created_at": now_iso,
                "slug": "mg-road",
            },
        )
        catalyst_store.insert(
            "departments",
            {
                "id": "dept-unpub-1",
                "name": "Horizon Cardiology",
                "code": "HORIZON-CARDIO",
                "description": "Heart Care",
                "is_active": True,
                "hospital_id": "hosp-unpub",
            },
        )
        catalyst_store.insert(
            "branch_departments",
            {
                "id": "bd-unpub-1",
                "branch_id": "br-unpub-1",
                "department_id": "dept-unpub-1",
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "hospital_specialities",
            {
                "id": "hs-unpub-1",
                "hospital_id": "hosp-unpub",
                "speciality_id": "spec-1",
                "name": "Cardiology",
                "slug": "cardiology",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "users",
            {
                "id": "doc-unpub-1",
                "role_id": "doctor",
                "email": "dr.a@horizon.test",
                "first_name": "Asha",
                "last_name": "Rao",
                "phone": "+91 98000 22222",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctors",
            {
                "id": "doc-unpub-1",
                "user_id": "doc-unpub-1",
                "hospital_id": "hosp-unpub",
                "medical_license_number": "KMC-UNPUB-1",
                "qualification": "MBBS, MD",
                "experience_years": 10,
                "bio": "Consultant",
                "consultation_fee": 800.0,
                "is_verified": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospital_doctor_slugs",
            {
                "id": "hds-unpub-1",
                "hospital_id": "hosp-unpub",
                "doctor_id": "doc-unpub-1",
                "slug": "dr-asha-rao",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": "da-unpub-1",
                "doctor_id": "doc-unpub-1",
                "branch_department_id": "bd-unpub-1",
                "speciality_id": "spec-1",
                "consultation_fee": 800.0,
                "consultation_mode": "in_person",
                "start_date": "2026-01-01",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "schedule_rules",
            {
                "id": "sr-unpub-1",
                "doctor_assignment_id": "da-unpub-1",
                "day_of_week": 1,
                "session_type": "morning",
                "start_time": "09:00",
                "end_time": "13:00",
                "slot_duration_minutes": 20,
                "is_active": True,
            },
        )

        # Empty unpublished hospital for checklist testing ('hosp-chk')
        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-chk",
                "name": "Checklist Clinic",
                "legal_name": "Checklist Health",
                "license_number": "LIC-CHK-01",
                "slug": "checklist-clinic",
                "contact_email": "chk@clinic.test",
                "contact_phone": "+91 80 1111 2222",
                "city": "Bengaluru",
                "state": "KA",
                "postal_code": "560001",
                "timezone": "Asia/Kolkata",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "users",
            {
                "id": "usr-ha-chk",
                "role_id": "hospital_admin",
                "email": "ha-chk@clinic.test",
                "first_name": "Clinic",
                "last_name": "Admin",
                "phone": "+91 90000 10002",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-ha-chk",
                "user_id": "usr-ha-chk",
                "role_id": "hospital_admin",
                "hospital_id": "hosp-chk",
                "granted_at": now_iso,
            },
        )

        cls.sa_token = create_user_session("usr-sa-pub")
        cls.ha_chk_token = create_user_session("usr-ha-chk")

        # Also seed unpublished hospital into Catalyst SDK test datastore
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

    def setUp(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)
        reset_rate_limit_stores()
        reset_booking_rate_limits()

    def test_01_unpublished_hospital_returns_coming_soon_on_every_public_endpoint(self):
        """New hospitals default to is_published = False and return Coming Soon across ALL public endpoints."""
        row = catalyst_store.find_one("hospitals", id="hosp-unpub")
        self.assertIsNotNone(row)
        self.assertFalse(row["is_published"])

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

        cnt = len(catalyst_store.select("appointments", where={"hospital_id": "hosp-unpub"}))
        self.assertEqual(cnt, 0)

        # 8. Catalyst public hospital specialities & doctor endpoints
        r_cat_spec = self.client.get("/api/catalyst/public/hospitals/catalyst-horizon/specialities")
        self.assertEqual(r_cat_spec.status_code, 200)
        self.assertTrue(r_cat_spec.json()["coming_soon"])

        r_cat_doc = self.client.get("/api/catalyst/public/doctors/catalyst-horizon/any-doctor")
        self.assertEqual(r_cat_doc.status_code, 200)
        self.assertTrue(r_cat_doc.json()["coming_soon"])

    def test_02_publish_state_persistence_and_api_rejects_invalid_hero_layout(self):
        """
        Catalyst Data Store enforces explicit publish state transitions and
        code-level API validation rejects invalid hero_layout values across every endpoint.
        """
        now_iso = datetime.now(timezone.utc).isoformat()
        catalyst_store.insert(
            "hospitals",
            {
                "id": "mig-active",
                "name": "Migrated Active",
                "legal_name": "Mig Pvt",
                "license_number": "LIC-MIG-1",
                "slug": "mig-active",
                "contact_email": "a@mig.test",
                "contact_phone": "+91 80 1234 0001",
                "city": "BLR",
                "state": "KA",
                "is_published": True,
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospitals",
            {
                "id": "mig-inactive",
                "name": "Migrated Inactive",
                "legal_name": "Mig Pvt",
                "license_number": "LIC-MIG-2",
                "slug": "mig-inactive",
                "contact_email": "b@mig.test",
                "contact_phone": "+91 80 1234 0002",
                "city": "BLR",
                "state": "KA",
                "is_published": False,
                "is_active": False,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "users",
            {
                "id": "usr-mig-ha",
                "role_id": "hospital_admin",
                "email": "ha@mig.test",
                "first_name": "Mig",
                "last_name": "Admin",
                "phone": "+91 90000 00099",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-mig-ha",
                "user_id": "usr-mig-ha",
                "role_id": "hospital_admin",
                "hospital_id": "mig-active",
                "granted_at": now_iso,
            },
        )

        mig_ha_token = create_user_session("usr-mig-ha")

        # Verify initial publish flags persisted cleanly
        self.assertTrue(catalyst_store.find_one("hospitals", id="mig-active")["is_published"])
        self.assertFalse(catalyst_store.find_one("hospitals", id="mig-inactive")["is_published"])

        # Unpublish via API and confirm state persists as False
        r_unpub = self.client.put(
            "/api/hospitals/mig-active/profile",
            headers={"Authorization": f"Bearer {mig_ha_token}"},
            json={"is_published": False},
        )
        self.assertEqual(r_unpub.status_code, 200, r_unpub.text)
        self.assertFalse(catalyst_store.find_one("hospitals", id="mig-active")["is_published"])

        # API-level validation must reject invalid hero_layout values across all endpoints
        for bad_layout in ("center", "image_top", "left", ""):
            r_ha_bad = self.client.put(
                "/api/hospitals/mig-active/profile",
                headers={"Authorization": f"Bearer {mig_ha_token}"},
                json={"hero_layout": bad_layout},
            )
            self.assertEqual(r_ha_bad.status_code, 422, f"Profile endpoint allowed {bad_layout!r}")

            r_sa_bad = self.client.put(
                "/api/hospitals/mig-active",
                headers={"Authorization": f"Bearer {self.sa_token}"},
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
        self.assertEqual(r_ok.status_code, 200, r_ok.text)
        self.assertEqual(r_ok.json()["hospital"]["hero_layout"], "image_left")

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
        catalyst_store.insert(
            "branches",
            {
                "id": "br-chk-1",
                "hospital_id": "hosp-chk",
                "name": "Indiranagar",
                "code": "CHK-IND",
                "address_line1": "100ft Road",
                "city": "Bengaluru",
                "state": "KA",
                "postal_code": "560038",
                "timezone": "Asia/Kolkata",
                "phone": "+91 80 1111 2223",
                "email": "ind@clinic.test",
                "is_active": True,
                "created_at": now_iso,
                "slug": "indiranagar",
            },
        )
        catalyst_store.insert(
            "departments",
            {
                "id": "dept-chk-1",
                "name": "Chk Dept",
                "code": "CHK-DEPT",
                "is_active": True,
                "hospital_id": "hosp-chk",
            },
        )
        catalyst_store.insert(
            "branch_departments",
            {
                "id": "bd-chk-1",
                "branch_id": "br-chk-1",
                "department_id": "dept-chk-1",
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "users",
            {
                "id": "doc-chk-1",
                "role_id": "doctor",
                "email": "doc@clinic.test",
                "first_name": "Meera",
                "last_name": "Nair",
                "phone": "+91 98000 33333",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctors",
            {
                "id": "doc-chk-1",
                "user_id": "doc-chk-1",
                "hospital_id": "hosp-chk",
                "medical_license_number": "KMC-CHK-001",
                "qualification": "MBBS",
                "experience_years": 5,
                "consultation_fee": 600.0,
                "is_verified": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospital_doctor_slugs",
            {
                "id": "hds-chk-1",
                "hospital_id": "hosp-chk",
                "doctor_id": "doc-chk-1",
                "slug": "dr-meera-nair",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": "da-chk-1",
                "doctor_id": "doc-chk-1",
                "branch_department_id": "bd-chk-1",
                "speciality_id": "spec-1",
                "consultation_fee": 600.0,
                "consultation_mode": "in_person",
                "start_date": "2026-01-01",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "schedule_rules",
            {
                "id": "sr-chk-1",
                "doctor_assignment_id": "da-chk-1",
                "day_of_week": 1,
                "session_type": "morning",
                "start_time": "09:00",
                "end_time": "12:00",
                "slot_duration_minutes": 20,
                "is_active": True,
            },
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
        """Old directory/public routes never return JSON API data (404 or SPA HTML shell only)."""
        for old_path in (
            "/directory",
            "/hospital/checklist-new",
            "/hospitals/checklist-new",
            "/hospital/checklist-new/doctors",
            "/doctors/dr-meera-new",
            "/book/date",
        ):
            r = self.client.get(old_path)
            if r.status_code == 200:
                self.assertIn("text/html", r.headers.get("content-type", ""))
                self.assertIn("<div id=\"root\"", r.text)
            else:
                self.assertEqual(r.status_code, 404, f"Expected 404 or SPA HTML for {old_path}, got {r.status_code}")

        for retired_prefix in ("directory", "hospital", "hospitals", "doctors", "book"):
            r_res = self.client.get(f"/api/catalyst/public/flow/resolve/{retired_prefix}")
            self.assertEqual(r_res.status_code, 200)
            self.assertEqual(r_res.json().get("type"), "reserved")

    def test_06_inactive_hospital_cannot_be_booked_and_404s_publicly(self):
        """A hospital with is_active = False (even if is_published = True) cannot be resolved or booked on any endpoint."""
        now_iso = datetime.now(timezone.utc).isoformat()
        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-inact",
                "name": "Deactivated Hospital",
                "legal_name": "Deactivated Pvt Ltd",
                "license_number": "LIC-INACT-01",
                "slug": "deactivated-hosp",
                "quote": "Care quote",
                "contact_email": "inact@hosp.test",
                "contact_phone": "+91 80 7777 8888",
                "city": "Bengaluru",
                "state": "KA",
                "postal_code": "560001",
                "timezone": "Asia/Kolkata",
                "is_published": True,
                "is_active": False,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "branches",
            {
                "id": "br-inact-1",
                "hospital_id": "hosp-inact",
                "name": "Main Branch",
                "code": "INACT-M",
                "address_line1": "1 Main St",
                "city": "Bengaluru",
                "state": "KA",
                "postal_code": "560001",
                "timezone": "Asia/Kolkata",
                "phone": "+91 80 7777 8889",
                "email": "main@inact.test",
                "is_active": True,
                "created_at": now_iso,
                "slug": "main-branch",
            },
        )
        catalyst_store.insert(
            "departments",
            {
                "id": "dept-inact-1",
                "name": "Inact Cardio",
                "code": "INACT-CARD",
                "is_active": True,
                "hospital_id": "hosp-inact",
            },
        )
        catalyst_store.insert(
            "branch_departments",
            {
                "id": "bd-inact-1",
                "branch_id": "br-inact-1",
                "department_id": "dept-inact-1",
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "users",
            {
                "id": "doc-inact-1",
                "role_id": "doctor",
                "email": "doc@inact.test",
                "first_name": "Kiran",
                "last_name": "Dev",
                "phone": "+91 98000 55555",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctors",
            {
                "id": "doc-inact-1",
                "user_id": "doc-inact-1",
                "hospital_id": "hosp-inact",
                "medical_license_number": "KMC-INACT-1",
                "qualification": "MBBS",
                "experience_years": 8,
                "consultation_fee": 700.0,
                "is_verified": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospital_doctor_slugs",
            {
                "id": "hds-inact-1",
                "hospital_id": "hosp-inact",
                "doctor_id": "doc-inact-1",
                "slug": "dr-kiran-dev",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": "da-inact-1",
                "doctor_id": "doc-inact-1",
                "branch_department_id": "bd-inact-1",
                "speciality_id": "spec-1",
                "consultation_fee": 700.0,
                "consultation_mode": "in_person",
                "start_date": "2026-01-01",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "schedule_rules",
            {
                "id": "sr-inact-1",
                "doctor_assignment_id": "da-inact-1",
                "day_of_week": 1,
                "session_type": "morning",
                "start_time": "09:00",
                "end_time": "12:00",
                "slot_duration_minutes": 20,
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "appointment_slots",
            {
                "id": "slot-inact-1",
                "doctor_assignment_id": "da-inact-1",
                "slot_date": "2026-12-07",
                "start_time": "09:00",
                "end_time": "09:20",
                "start_timestamp_utc": "2026-12-07T03:30:00Z",
                "end_timestamp_utc": "2026-12-07T03:50:00Z",
                "status": "available",
                "created_at": now_iso,
            },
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

        cnt = len(catalyst_store.select("appointments", where={"hospital_id": "hosp-inact"}))
        self.assertEqual(cnt, 0)

        # Catalyst SDK test inactive hospital also returns 404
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


if __name__ == "__main__":
    unittest.main()
