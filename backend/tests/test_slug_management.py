"""
Automated tests for unified hospital/doctor slug generation, strict slug validation,
Super Admin slug editing with redirect compaction, RBAC (hospital_admin -> 403),
and Catalyst + SQLite agreement.
"""

import os
import unittest
from datetime import datetime, timezone
from pathlib import Path
from fastapi.testclient import TestClient

TEST_DB_PATH = Path(__file__).resolve().parent / "test_slug_mgmt.db"
os.environ.setdefault("CANTO_MASTER_KEY", "slug-test-master-key-min-32-characters!")

from backend.main import app
from backend.database import get_db, init_db
from backend.auth import create_user_session
from backend.catalyst_service import catalyst_service
from catalyst_client import catalyst_client


class TestSlugManagement(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._prev_db_path = os.environ.get("CANTO_DB_PATH")
        os.environ["CANTO_DB_PATH"] = str(TEST_DB_PATH)
        for p in [TEST_DB_PATH, Path(str(TEST_DB_PATH) + "-wal"), Path(str(TEST_DB_PATH) + "-shm")]:
            if p.exists():
                p.unlink()

        init_db()
        cls.client = TestClient(app)

        # Backup Catalyst in-memory tables
        cls._saved_tables = {
            name: dict(tbl._rows) for name, tbl in catalyst_client.datastore()._tables.items()
        }

        now_iso = datetime.now(timezone.utc).isoformat()
        with get_db(immediate=True) as conn:
            # Super Admin user
            conn.execute(
                """
                INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at)
                VALUES ('usr-sa-slug', 'sa-slug@canto.test', 'Super', 'Admin', '+91 90000 00001', ?, ?)
                """,
                (now_iso, now_iso),
            )
            conn.execute(
                """
                INSERT INTO user_roles (id, user_id, role_id, granted_at)
                VALUES ('ur-sa-slug', 'usr-sa-slug', 'super_admin', ?)
                """,
                (now_iso,),
            )

            # Seed Hospital first so user_roles.hospital_id FK is satisfied
            conn.execute(
                """
                INSERT INTO hospitals (
                    id, name, legal_name, license_number, slug, tagline, description,
                    contact_email, contact_phone, city, state, postal_code, timezone,
                    is_active, created_at, updated_at
                ) VALUES (
                    'hosp-slug-1', 'Sunrise Heart Institute', 'Sunrise Ltd', 'LIC-01',
                    'sunrise-heart-institute', '', 'Heart Care',
                    'info@sunrise.test', '+91 80 1234 5678', 'Bengaluru', 'KA', '560001',
                    'Asia/Kolkata', 1, ?, ?
                )
                """,
                (now_iso, now_iso),
            )

            # Hospital Admin user (non-super-admin)
            conn.execute(
                """
                INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at)
                VALUES ('usr-ha-slug', 'ha-slug@canto.test', 'Hosp', 'Admin', '+91 90000 00002', ?, ?)
                """,
                (now_iso, now_iso),
            )
            conn.execute(
                """
                INSERT INTO user_roles (id, user_id, role_id, hospital_id, granted_at)
                VALUES ('ur-ha-slug', 'usr-ha-slug', 'hospital_admin', 'hosp-slug-1', ?)
                """,
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO branches (
                    id, hospital_id, name, code, slug, address_line1, city, state, postal_code,
                    timezone, phone, email, is_active, created_at
                ) VALUES (
                    'br-slug-1', 'hosp-slug-1', 'Main Branch', 'BR-SUN-1', 'main-branch',
                    '1 MG Road', 'Bengaluru', 'KA', '560001', 'Asia/Kolkata',
                    '+91 80 1234 5678', 'main@sunrise.test', 1, ?
                )
                """,
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO departments (id, name, code, description, is_active, hospital_id) VALUES ('dept-slug-1', 'Cardiology', 'CARD', 'Heart', 1, 'hosp-slug-1')"
            )
            conn.execute(
                "INSERT INTO branch_departments (id, branch_id, department_id, is_active) VALUES ('bd-slug-1', 'br-slug-1', 'dept-slug-1', 1)"
            )
            conn.execute(
                """
                INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at)
                VALUES ('doc-slug-1', 'ananya@sunrise.test', 'Dr. Ananya', 'Rao', '+91 90000 00003', ?, ?)
                """,
                (now_iso, now_iso),
            )
            conn.execute(
                """
                INSERT INTO doctors (id, medical_license_number, qualification, experience_years, bio, consultation_fee, is_verified, created_at)
                VALUES ('doc-slug-1', 'LIC-DOC-1', 'MD, DM', 10, 'Cardiologist', 1000.0, 1, ?)
                """,
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO doctor_assignments (id, doctor_id, branch_department_id, start_date, consultation_fee, is_active, created_at)
                VALUES ('da-slug-1', 'doc-slug-1', 'bd-slug-1', '2026-01-01', 1000.0, 1, ?)
                """,
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO hospital_doctor_slugs (id, hospital_id, doctor_id, slug, created_at)
                VALUES ('hds-slug-1', 'hosp-slug-1', 'doc-slug-1', 'dr-ananya-rao', ?)
                """,
                (now_iso,),
            )

        cls.sa_token = create_user_session("usr-sa-slug")
        cls.ha_token = create_user_session("usr-ha-slug")

    @classmethod
    def tearDownClass(cls):
        ds = catalyst_client.datastore()
        for name, rows in cls._saved_tables.items():
            ds.table(name)._rows = dict(rows)
        if cls._prev_db_path is None:
            os.environ.pop("CANTO_DB_PATH", None)
        else:
            os.environ["CANTO_DB_PATH"] = cls._prev_db_path
        for p in [TEST_DB_PATH, Path(str(TEST_DB_PATH) + "-wal"), Path(str(TEST_DB_PATH) + "-shm")]:
            if p.exists():
                try:
                    p.unlink()
                except Exception:
                    pass

    def test_01_unified_name_based_slug_never_uses_code(self):
        # Clear any matching Catalyst rows inside this test's isolated snapshot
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

        # SQLite POST /api/hospitals generates identical slug from name with collision handling
        res_sql_1 = self.client.post(
            "/api/hospitals",
            headers={"Authorization": f"Bearer {self.sa_token}"},
            json={
                "name": "Unique Care Clinic",
                "contact_email": "sql1@care.test",
                "contact_phone": "+91 80000 00011",
                "city": "Bengaluru",
            },
        )
        self.assertEqual(res_sql_1.status_code, 201, res_sql_1.text)
        self.assertEqual(res_sql_1.json()["hospital"]["slug"], "unique-care-clinic")

        res_sql_2 = self.client.post(
            "/api/hospitals",
            headers={"Authorization": f"Bearer {self.sa_token}"},
            json={
                "name": "Unique Care Clinic",
                "contact_email": "sql2@care.test",
                "contact_phone": "+91 80000 00012",
                "city": "Bengaluru",
            },
        )
        self.assertEqual(res_sql_2.status_code, 201, res_sql_2.text)
        self.assertEqual(res_sql_2.json()["hospital"]["slug"], "unique-care-clinic-2")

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
