"""
Automated tests for unified hospital/doctor slug generation, strict slug validation,
Super Admin slug editing with redirect compaction, RBAC (hospital_admin -> 403),
and Catalyst Data Store / Catalyst SDK service agreement (100% pure-RAM test store).
"""

import os
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "slug-test-master-key-min-32-characters!")
os.environ.setdefault("CATALYST_CRON_SECRET", "canto-isolated-test-cron-secret-value")

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
for _p in (str(BACKEND_DIR), str(ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from fastapi.testclient import TestClient

from auth import create_user_session, reset_rate_limit_stores
from catalyst_client import catalyst_client
from catalyst_service import catalyst_service
from catalyst_store import catalyst_store
from catalyst_stratus import catalyst_stratus
from main import app
from routers.patient_flow import reset_booking_rate_limits
from slug_utils import RESERVED_SLUGS


class TestSlugManagement(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)

        catalyst_store.reset_test_store()
        catalyst_stratus.reset_test_stratus()
        reset_rate_limit_stores()
        reset_booking_rate_limits()

        cls.client = TestClient(app)

        # Backup Catalyst SDK in-memory tables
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

        now_iso = datetime.now(timezone.utc).isoformat()

        # Super Admin user
        catalyst_store.insert(
            "users",
            {
                "id": "usr-sa-slug",
                "role_id": "super_admin",
                "email": "sa-slug@canto.test",
                "first_name": "Super",
                "last_name": "Admin",
                "phone": "+91 90000 00001",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-sa-slug",
                "user_id": "usr-sa-slug",
                "role_id": "super_admin",
                "granted_at": now_iso,
            },
        )

        # Seed Hospital first so hospital_id references are valid
        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-slug-1",
                "name": "Sunrise Heart Institute",
                "legal_name": "Sunrise Ltd",
                "license_number": "LIC-01",
                "slug": "sunrise-heart-institute",
                "tagline": "",
                "description": "Heart Care",
                "contact_email": "info@sunrise.test",
                "contact_phone": "+91 80 1234 5678",
                "city": "Bengaluru",
                "state": "KA",
                "postal_code": "560001",
                "timezone": "Asia/Kolkata",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )

        # Hospital Admin user (non-super-admin)
        catalyst_store.insert(
            "users",
            {
                "id": "usr-ha-slug",
                "role_id": "hospital_admin",
                "email": "ha-slug@canto.test",
                "first_name": "Hosp",
                "last_name": "Admin",
                "phone": "+91 90000 00002",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-ha-slug",
                "user_id": "usr-ha-slug",
                "role_id": "hospital_admin",
                "hospital_id": "hosp-slug-1",
                "granted_at": now_iso,
            },
        )
        catalyst_store.insert(
            "branches",
            {
                "id": "br-slug-1",
                "hospital_id": "hosp-slug-1",
                "name": "Main Branch",
                "code": "BR-SUN-1",
                "slug": "main-branch",
                "address_line1": "1 MG Road",
                "city": "Bengaluru",
                "state": "KA",
                "postal_code": "560001",
                "timezone": "Asia/Kolkata",
                "phone": "+91 80 1234 5678",
                "email": "main@sunrise.test",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "departments",
            {
                "id": "dept-slug-1",
                "name": "Cardiology",
                "code": "CARD",
                "description": "Heart",
                "is_active": True,
                "hospital_id": "hosp-slug-1",
            },
        )
        catalyst_store.insert(
            "branch_departments",
            {
                "id": "bd-slug-1",
                "branch_id": "br-slug-1",
                "department_id": "dept-slug-1",
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "users",
            {
                "id": "doc-slug-1",
                "role_id": "doctor",
                "email": "ananya@sunrise.test",
                "first_name": "Dr. Ananya",
                "last_name": "Rao",
                "phone": "+91 90000 00003",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctors",
            {
                "id": "doc-slug-1",
                "user_id": "doc-slug-1",
                "hospital_id": "hosp-slug-1",
                "medical_license_number": "LIC-DOC-1",
                "qualification": "MD, DM",
                "experience_years": 10,
                "bio": "Cardiologist",
                "consultation_fee": 1000.0,
                "is_verified": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": "da-slug-1",
                "doctor_id": "doc-slug-1",
                "branch_department_id": "bd-slug-1",
                "start_date": "2026-01-01",
                "consultation_fee": 1000.0,
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospital_doctor_slugs",
            {
                "id": "hds-slug-1",
                "hospital_id": "hosp-slug-1",
                "doctor_id": "doc-slug-1",
                "slug": "dr-ananya-rao",
                "created_at": now_iso,
            },
        )

        cls.sa_token = create_user_session("usr-sa-slug")
        cls.ha_token = create_user_session("usr-ha-slug")

    @classmethod
    def tearDownClass(cls):
        ds = catalyst_client.datastore()
        for name, rows in cls._saved_tables.items():
            ds.table(name)._rows = dict(rows)

    def setUp(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)
        reset_rate_limit_stores()
        reset_booking_rate_limits()

    def test_01_unified_name_based_slug_never_uses_code(self):
        # Clear any matching Catalyst SDK rows inside this test's isolated snapshot
        h_tbl = catalyst_client.datastore().table("hospitals")
        h_tbl._rows = {
            k: v for k, v in h_tbl._rows.items()
            if not str(v.get("slug", "")).startswith("unique-care-clinic")
        }

        cat_1 = catalyst_service.create_hospital(
            name="Unique Care Clinic",
            code="INTERNAL-CODE-999",
            city="Bengaluru",
            contact_email="one@care.test",
            phone="+91 80000 00001",
        )
        self.assertEqual(cat_1["slug"], "unique-care-clinic")
        self.assertNotIn("internal-code", cat_1["slug"])

        # Collision appends -2
        cat_2 = catalyst_service.create_hospital(
            name="Unique Care Clinic",
            code="OTHER-CODE-888",
            city="Bengaluru",
            contact_email="two@care.test",
            phone="+91 80000 00002",
        )
        self.assertEqual(cat_2["slug"], "unique-care-clinic-2")

        # Onboarding path also generates from name (never code)
        cat_3 = catalyst_service.create_hospital_with_primary_admin(
            name="Unique Care Clinic",
            code="ONBOARD-XYZ-777",
            city="Bengaluru",
            contact_email="three@care.test",
            phone="+91 80000 00003",
            admin_name="A B",
            admin_email="onboard-unique@care.test",
        )
        self.assertEqual(cat_3["hospital"]["slug"], "unique-care-clinic-3")

        # POST /api/hospitals generates identical slug from name with collision handling
        res_api_1 = self.client.post(
            "/api/hospitals",
            headers={"Authorization": f"Bearer {self.sa_token}"},
            json={
                "name": "Unique Care Clinic",
                "contact_email": "api1@care.test",
                "contact_phone": "+91 80000 00011",
                "city": "Bengaluru",
            },
        )
        self.assertEqual(res_api_1.status_code, 201, res_api_1.text)
        self.assertEqual(res_api_1.json()["hospital"]["slug"], "unique-care-clinic")

        res_api_2 = self.client.post(
            "/api/hospitals",
            headers={"Authorization": f"Bearer {self.sa_token}"},
            json={
                "name": "Unique Care Clinic",
                "contact_email": "api2@care.test",
                "contact_phone": "+91 80000 00012",
                "city": "Bengaluru",
            },
        )
        self.assertEqual(res_api_2.status_code, 201, res_api_2.text)
        self.assertEqual(res_api_2.json()["hospital"]["slug"], "unique-care-clinic-2")

        # Reserved word name skips reserved slug ('admin' -> 'admin-2')
        res_reserved = self.client.post(
            "/api/hospitals",
            headers={"Authorization": f"Bearer {self.sa_token}"},
            json={
                "name": "Admin",
                "contact_email": "admin-hosp@care.test",
                "contact_phone": "+91 80000 00013",
                "city": "Bengaluru",
            },
        )
        self.assertEqual(res_reserved.status_code, 201, res_reserved.text)
        self.assertEqual(res_reserved.json()["hospital"]["slug"], "admin-2")

    def test_02_hospital_admin_cannot_edit_hospital_slug(self):
        res1 = self.client.put(
            "/api/hospitals/hosp-slug-1",
            headers={"Authorization": f"Bearer {self.ha_token}"},
            json={"slug": "sunrise-new"},
        )
        self.assertEqual(res1.status_code, 403)

        res2 = self.client.post(
            "/api/catalyst/public/flow/admin/update-slug",
            headers={"Authorization": f"Bearer {self.ha_token}"},
            json={"entity_type": "hospital", "entity_id": "hosp-slug-1", "new_slug": "sunrise-new"},
        )
        self.assertEqual(res2.status_code, 403)

    def test_03_super_admin_slug_validation_and_uniqueness(self):
        # Uppercase rejected
        res_upper = self.client.put(
            "/api/hospitals/hosp-slug-1",
            headers={"Authorization": f"Bearer {self.sa_token}"},
            json={"slug": "Sunrise-Heart"},
        )
        self.assertEqual(res_upper.status_code, 400)

        # Invalid chars / double hyphen rejected
        res_bad = self.client.put(
            "/api/hospitals/hosp-slug-1",
            headers={"Authorization": f"Bearer {self.sa_token}"},
            json={"slug": "sunrise--heart!"},
        )
        self.assertEqual(res_bad.status_code, 400)

        # Reserved word rejected
        res_resv = self.client.put(
            "/api/hospitals/hosp-slug-1",
            headers={"Authorization": f"Bearer {self.sa_token}"},
            json={"slug": "login"},
        )
        self.assertEqual(res_resv.status_code, 400)

        # Create second hospital and test collision 409
        other = self.client.post(
            "/api/hospitals",
            headers={"Authorization": f"Bearer {self.sa_token}"},
            json={
                "name": "Existing Twin Hospital",
                "slug": "existing-twin",
                "contact_email": "twin@care.test",
                "contact_phone": "+91 80000 00099",
                "city": "Bengaluru",
            },
        )
        self.assertEqual(other.status_code, 201, other.text)

        res_clash = self.client.put(
            "/api/hospitals/hosp-slug-1",
            headers={"Authorization": f"Bearer {self.sa_token}"},
            json={"slug": "existing-twin"},
        )
        self.assertEqual(res_clash.status_code, 409)

    def test_04_super_admin_slug_edit_creates_compacted_redirect_and_doctor_urls(self):
        # First rename: sunrise-heart-institute -> sunrise-blr
        res1 = self.client.put(
            "/api/hospitals/hosp-slug-1",
            headers={"Authorization": f"Bearer {self.sa_token}"},
            json={"slug": "sunrise-blr"},
        )
        self.assertEqual(res1.status_code, 200, res1.text)
        body1 = res1.json()
        self.assertTrue(body1["redirect_created"])
        self.assertEqual(body1["old_slug"], "sunrise-heart-institute")
        self.assertEqual(body1["hospital"]["slug"], "sunrise-blr")

        # Second rename: sunrise-blr -> sunrise-cardiac (should compact first redirect cleanly)
        res2 = self.client.put(
            "/api/hospitals/hosp-slug-1",
            headers={"Authorization": f"Bearer {self.sa_token}"},
            json={"slug": "sunrise-cardiac"},
        )
        self.assertEqual(res2.status_code, 200, res2.text)

        # Old printed links resolve directly to newest slug without hop chain
        r_v1 = self.client.get("/api/catalyst/public/flow/resolve/sunrise-heart-institute")
        self.assertEqual(r_v1.status_code, 200)
        self.assertEqual(r_v1.json()["type"], "redirect")
        self.assertEqual(r_v1.json()["redirect_to"], "/sunrise-cardiac")

        r_v2 = self.client.get("/api/catalyst/public/flow/resolve/sunrise-blr")
        self.assertEqual(r_v2.status_code, 200)
        self.assertEqual(r_v2.json()["type"], "redirect")
        self.assertEqual(r_v2.json()["redirect_to"], "/sunrise-cardiac")

        # GET /api/hospitals/{id} includes updated doctor booking_url using new hospital slug
        detail = self.client.get(
            "/api/hospitals/hosp-slug-1",
            headers={"Authorization": f"Bearer {self.sa_token}"},
        )
        self.assertEqual(detail.status_code, 200, detail.text)
        docs = detail.json()["doctors"]
        self.assertEqual(len(docs), 1)
        self.assertEqual(docs[0]["doctor_slug"], "dr-ananya-rao")
        self.assertEqual(docs[0]["booking_url"], "/sunrise-cardiac/dr-ananya-rao")


if __name__ == "__main__":
    unittest.main()
