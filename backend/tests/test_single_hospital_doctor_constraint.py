"""
Enforces the Single-Hospital Doctor Invariant across SQLite schema, SQLite APIs,
and Catalyst Data Store services:
- One doctor belongs to strictly ONE hospital (cannot be assigned, slugged, or role-bound across multiple hospitals).
- Within that ONE hospital, a doctor CAN hold multiple specialities and multiple branches.
"""

import os
import sqlite3
import unittest
from datetime import datetime, timezone
from pathlib import Path
from fastapi import HTTPException
from fastapi.testclient import TestClient

TEST_DB_PATH = Path(__file__).resolve().parent / "test_single_hospital_doctor.db"
os.environ.setdefault("CANTO_MASTER_KEY", "single-hosp-test-master-key-min-32chars!")

from backend.main import app
from backend.database import get_db, init_db
from backend.auth import create_user_session
from catalyst_client import catalyst_client
from catalyst_service import catalyst_service


class TestSingleHospitalDoctorConstraint(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._prev_db = os.environ.get("CANTO_DB_PATH")
        os.environ["CANTO_DB_PATH"] = str(TEST_DB_PATH)
        for p in (TEST_DB_PATH, Path(str(TEST_DB_PATH) + "-wal"), Path(str(TEST_DB_PATH) + "-shm")):
            if p.exists():
                p.unlink()

        init_db()
        cls.client = TestClient(app)

        now_iso = datetime.now(timezone.utc).isoformat()
        with get_db(immediate=True) as conn:
            # Super admin, Hospital A admin, Hospital B admin
            for uid, email, fname, lname in [
                ("usr-sa-sh", "sa@sh.test", "Super", "Admin"),
                ("usr-ha-sh-a", "ha.a@sh.test", "Apollo", "Admin"),
                ("usr-ha-sh-b", "ha.b@sh.test", "Manipal", "Admin"),
                ("doc-sh-a1", "doc.a1@sh.test", "Ramesh", "Babu"),
            ]:
                conn.execute(
                    "INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at) VALUES (?, ?, ?, ?, '+91 90000 00001', ?, ?)",
                    (uid, email, fname, lname, now_iso, now_iso),
                )

            # Hospitals A & B
            conn.execute(
                """
                INSERT INTO hospitals (
                    id, name, legal_name, license_number, slug,
                    contact_email, contact_phone, city, state, postal_code, timezone,
                    is_published, is_active, created_at, updated_at
                ) VALUES (
                    'hosp-sh-a', 'Apollo SH', 'Apollo SH Ltd', 'LIC-SH-A', 'apollo-sh',
                    'a@sh.test', '+91 80 1000 0001', 'Bengaluru', 'KA', '560001', 'Asia/Kolkata',
                    1, 1, ?, ?
                )
                """,
                (now_iso, now_iso),
            )
            conn.execute(
                """
                INSERT INTO hospitals (
                    id, name, legal_name, license_number, slug,
                    contact_email, contact_phone, city, state, postal_code, timezone,
                    is_published, is_active, created_at, updated_at
                ) VALUES (
                    'hosp-sh-b', 'Manipal SH', 'Manipal SH Ltd', 'LIC-SH-B', 'manipal-sh',
                    'b@sh.test', '+91 80 1000 0002', 'Bengaluru', 'KA', '560002', 'Asia/Kolkata',
                    1, 1, ?, ?
                )
                """,
                (now_iso, now_iso),
            )

            # Branches: 2 in Hospital A, 1 in Hospital B
            for bid, hid, bname, bcode, bslug in [
                ("br-sh-a1", "hosp-sh-a", "Jayanagar", "SH-A1", "jayanagar"),
                ("br-sh-a2", "hosp-sh-a", "Indiranagar", "SH-A2", "indiranagar"),
                ("br-sh-b1", "hosp-sh-b", "Old Airport", "SH-B1", "old-airport"),
            ]:
                conn.execute(
                    """
                    INSERT INTO branches (
                        id, hospital_id, name, code, address_line1, city, state, postal_code,
                        timezone, phone, email, is_active, created_at, slug
                    ) VALUES (?, ?, ?, ?, '1 Main Rd', 'Bengaluru', 'KA', '560001', 'Asia/Kolkata', '+91 80 0000 0000', 'br@sh.test', 1, ?, ?)
                    """,
                    (bid, hid, bname, bcode, now_iso, bslug),
                )

            # Departments & branch_departments
            conn.execute("INSERT INTO departments (id, name, code, is_active, hospital_id) VALUES ('dept-sh-a', 'Cardiology A', 'SH-DA', 1, 'hosp-sh-a')")
            conn.execute("INSERT INTO departments (id, name, code, is_active, hospital_id) VALUES ('dept-sh-b', 'Cardiology B', 'SH-DB', 1, 'hosp-sh-b')")
            conn.execute("INSERT INTO branch_departments (id, branch_id, department_id, is_active) VALUES ('bd-sh-a1', 'br-sh-a1', 'dept-sh-a', 1)")
            conn.execute("INSERT INTO branch_departments (id, branch_id, department_id, is_active) VALUES ('bd-sh-a2', 'br-sh-a2', 'dept-sh-a', 1)")
            conn.execute("INSERT INTO branch_departments (id, branch_id, department_id, is_active) VALUES ('bd-sh-b1', 'br-sh-b1', 'dept-sh-b', 1)")
            conn.execute("INSERT INTO hospital_specialities (id, hospital_id, speciality_id, name, slug, is_active, created_at) VALUES ('hs-sh-a1', 'hosp-sh-a', 'spec-1', 'Cardiology', 'cardiology', 1, ?)", (now_iso,))
            conn.execute("INSERT INTO hospital_specialities (id, hospital_id, speciality_id, name, slug, is_active, created_at) VALUES ('hs-sh-a8', 'hosp-sh-a', 'spec-8', 'Internal Medicine', 'internal-med', 1, ?)", (now_iso,))
            conn.execute("INSERT INTO hospital_specialities (id, hospital_id, speciality_id, name, slug, is_active, created_at) VALUES ('hs-sh-b1', 'hosp-sh-b', 'spec-1', 'Cardiology', 'cardiology', 1, ?)", (now_iso,))

            # Roles
            conn.execute("INSERT INTO user_roles (id, user_id, role_id, granted_at) VALUES ('ur-sa-sh', 'usr-sa-sh', 'super_admin', ?)", (now_iso,))
            conn.execute("INSERT INTO user_roles (id, user_id, role_id, hospital_id, granted_at) VALUES ('ur-ha-sh-a', 'usr-ha-sh-a', 'hospital_admin', 'hosp-sh-a', ?)", (now_iso,))
            conn.execute("INSERT INTO user_roles (id, user_id, role_id, hospital_id, granted_at) VALUES ('ur-ha-sh-b', 'usr-ha-sh-b', 'hospital_admin', 'hosp-sh-b', ?)", (now_iso,))

            # Doctor belonging to Hospital A
            conn.execute(
                "INSERT INTO doctors (id, medical_license_number, qualification, experience_years, consultation_fee, is_verified, created_at, hospital_id) VALUES ('doc-sh-a1', 'KMC-SH-1', 'MBBS, DM', 14, 1000.0, 1, ?, 'hosp-sh-a')",
                (now_iso,),
            )
            conn.execute("INSERT INTO user_roles (id, user_id, role_id, hospital_id, branch_id, granted_at) VALUES ('ur-doc-sh-a1', 'doc-sh-a1', 'doctor', 'hosp-sh-a', 'br-sh-a1', ?)", (now_iso,))
            conn.execute("INSERT INTO hospital_doctor_slugs (id, hospital_id, doctor_id, slug, created_at) VALUES ('hds-sh-a1', 'hosp-sh-a', 'doc-sh-a1', 'dr-ramesh-babu', ?)", (now_iso,))
            conn.execute(
                "INSERT INTO doctor_assignments (id, doctor_id, branch_department_id, speciality_id, consultation_fee, consultation_mode, start_date, is_active, created_at) VALUES ('da-sh-a1', 'doc-sh-a1', 'bd-sh-a1', 'spec-1', 1000.0, 'in_person', '2026-01-01', 1, ?)",
                (now_iso,),
            )

        cls.sa_token = create_user_session("usr-sa-sh")
        cls.ha_a_token = create_user_session("usr-ha-sh-a")
        cls.ha_b_token = create_user_session("usr-ha-sh-b")

    @classmethod
    def tearDownClass(cls):
        if cls._prev_db is None:
            os.environ.pop("CANTO_DB_PATH", None)
        else:
            os.environ["CANTO_DB_PATH"] = cls._prev_db
        for p in (TEST_DB_PATH, Path(str(TEST_DB_PATH) + "-wal"), Path(str(TEST_DB_PATH) + "-shm")):
            if p.exists():
                try:
                    p.unlink()
                except OSError:
                    pass

    def test_01_sqlite_schema_and_triggers_block_cross_hospital_doctor(self):
        """Database constraints block assigning, slugging, or granting doctor role in a 2nd hospital."""
        now_iso = datetime.now(timezone.utc).isoformat()
        with get_db() as conn:
            doc_row = conn.execute("SELECT hospital_id FROM doctors WHERE id = 'doc-sh-a1'").fetchone()
            self.assertEqual(doc_row["hospital_id"], "hosp-sh-a")

            with self.assertRaises(sqlite3.IntegrityError):
                conn.execute(
                    "INSERT INTO doctor_assignments (id, doctor_id, branch_department_id, start_date, is_active, created_at) VALUES ('da-bad', 'doc-sh-a1', 'bd-sh-b1', '2026-01-01', 1, ?)",
                    (now_iso,),
                )

            with self.assertRaises(sqlite3.IntegrityError):
                conn.execute(
                    "INSERT INTO hospital_doctor_slugs (id, hospital_id, doctor_id, slug, created_at) VALUES ('hds-bad', 'hosp-sh-b', 'doc-sh-a1', 'dr-ramesh-b', ?)",
                    (now_iso,),
                )

            with self.assertRaises(sqlite3.IntegrityError):
                conn.execute(
                    "INSERT INTO user_roles (id, user_id, role_id, hospital_id, granted_at) VALUES ('ur-bad', 'doc-sh-a1', 'doctor', 'hosp-sh-b', ?)",
                    (now_iso,),
                )

            with self.assertRaises(sqlite3.IntegrityError):
                conn.execute("UPDATE doctors SET hospital_id = 'hosp-sh-b' WHERE id = 'doc-sh-a1'")

    def test_02_api_rejects_cross_hospital_assignment_and_allows_same_hospital_multi_branch(self):
        """POST /api/assignments & PUT /api/doctors/{id} allow same-hospital branches, reject 2nd hospital with 409."""
        sa_headers = {"Authorization": f"Bearer {self.sa_token}"}
        ha_b_headers = {"Authorization": f"Bearer {self.ha_b_token}"}
        ha_a_headers = {"Authorization": f"Bearer {self.ha_a_token}"}

        # 1. Super admin cannot assign Hospital A doctor to Hospital B branch -> 409
        r_sa_assign = self.client.post(
            "/api/assignments",
            headers=sa_headers,
            json={
                "doctor_id": "doc-sh-a1",
                "branch_department_id": "bd-sh-b1",
                "speciality_id": "spec-1",
                "consultation_fee": 1200,
                "start_date": "2026-12-08",
            },
        )
        self.assertEqual(r_sa_assign.status_code, 409)

        # 2. Hospital B admin cannot assign Hospital A doctor to Hospital B branch -> 409
        r_hb_assign = self.client.post(
            "/api/assignments",
            headers=ha_b_headers,
            json={
                "doctor_id": "doc-sh-a1",
                "branch_department_id": "bd-sh-b1",
                "speciality_id": "spec-1",
                "consultation_fee": 1200,
                "start_date": "2026-12-08",
            },
        )
        self.assertEqual(r_hb_assign.status_code, 409)

        # 3. Super admin cannot reassign/move doctor via PUT /api/doctors/{id} -> 409
        r_sa_put_hosp = self.client.put(
            "/api/doctors/doc-sh-a1",
            headers=sa_headers,
            json={"hospital_id": "hosp-sh-b"},
        )
        self.assertEqual(r_sa_put_hosp.status_code, 409)

        r_sa_put_branch = self.client.put(
            "/api/doctors/doc-sh-a1",
            headers=sa_headers,
            json={"branch_ids": ["br-sh-b1"]},
        )
        self.assertEqual(r_sa_put_branch.status_code, 409)

        # 4. Same-hospital multi-branch + multi-speciality assignment succeeds (200)
        r_same_hosp = self.client.put(
            "/api/doctors/doc-sh-a1",
            headers=ha_a_headers,
            json={
                "hospital_id": "hosp-sh-a",
                "primary_speciality_id": "spec-1",
                "speciality_ids": ["spec-1", "spec-8"],
                "branch_ids": ["br-sh-a1", "br-sh-a2"],
            },
        )
        self.assertEqual(r_same_hosp.status_code, 200)

        r_detail = self.client.get("/api/doctors/doc-sh-a1", headers=ha_a_headers)
        self.assertEqual(r_detail.status_code, 200)
        self.assertEqual(r_detail.json()["hospital_id"], "hosp-sh-a")
        self.assertEqual({a["branch_id"] for a in r_detail.json()["assignments"]}, {"br-sh-a1", "br-sh-a2"})

    def test_03_post_doctors_requires_single_hospital_and_valid_branch(self):
        """POST /api/doctors requires hospital_id even for super_admin and rejects mismatched branch_id."""
        sa_headers = {"Authorization": f"Bearer {self.sa_token}"}

        # Super admin omitting hospital_id -> 400
        r_missing_hosp = self.client.post(
            "/api/doctors",
            headers=sa_headers,
            json={
                "first_name": "Kiran",
                "last_name": "Dev",
                "email": "kiran.dev@sh.test",
                "medical_license_number": "KMC-SH-99",
                "qualification": "MBBS",
                "experience_years": 5,
                "consultation_fee": 700,
            },
        )
        self.assertEqual(r_missing_hosp.status_code, 400)

        # Hospital A doctor with Hospital B branch -> 400
        r_mismatch = self.client.post(
            "/api/doctors",
            headers=sa_headers,
            json={
                "first_name": "Kiran",
                "last_name": "Dev",
                "email": "kiran.dev@sh.test",
                "medical_license_number": "KMC-SH-99",
                "qualification": "MBBS",
                "experience_years": 5,
                "consultation_fee": 700,
                "hospital_id": "hosp-sh-a",
                "branch_id": "br-sh-b1",
            },
        )
        self.assertEqual(r_mismatch.status_code, 400)

        # Valid Hospital A doctor creation persists hospital_id on doctors row
        r_ok = self.client.post(
            "/api/doctors",
            headers=sa_headers,
            json={
                "first_name": "Meera",
                "last_name": "Nair",
                "email": "meera.nair@sh.test",
                "medical_license_number": "KMC-SH-100",
                "qualification": "MBBS, MD",
                "experience_years": 9,
                "consultation_fee": 850,
                "hospital_id": "hosp-sh-a",
                "branch_id": "br-sh-a2",
                "speciality_ids": ["spec-8"],
            },
        )
        self.assertEqual(r_ok.status_code, 201)
        new_doc_id = r_ok.json()["doctor"]["id"]
        with get_db() as conn:
            d_row = conn.execute("SELECT hospital_id FROM doctors WHERE id = ?", (new_doc_id,)).fetchone()
            self.assertEqual(d_row["hospital_id"], "hosp-sh-a")

    def test_04_catalyst_service_rejects_second_hospital_affiliation(self):
        """Catalyst service blocks affiliating an existing hospital doctor to another hospital."""
        ds = catalyst_client.datastore()
        saved = {name: dict(tbl._rows) for name, tbl in ds._tables.items()}
        try:
            for tbl_name in ("hospitals", "branches", "departments", "branch_departments", "doctors", "doctor_assignments"):
                ds.table(tbl_name)._rows.clear()
            h1 = ds.table("hospitals").insert_row({"name": "H1", "code": "H1", "slug": "h1"})
            h2 = ds.table("hospitals").insert_row({"name": "H2", "code": "H2", "slug": "h2"})
            b1 = ds.table("branches").insert_row({"hospital_id": h1["ROWID"], "branch_name": "B1", "code": "B1"})
            b2 = ds.table("branches").insert_row({"hospital_id": h2["ROWID"], "branch_name": "B2", "code": "B2"})
            bd1 = ds.table("branch_departments").insert_row({"branch_id": b1["ROWID"], "department_id": 1, "composite_key": f"{b1['ROWID']}_1"})
            ds.table("branch_departments").insert_row({"branch_id": b2["ROWID"], "department_id": 1, "composite_key": f"{b2['ROWID']}_1"})
            doc = ds.table("doctors").insert_row({"id": "d-cat-1", "user_id": 1, "speciality_id": 1, "qualification": "MBBS"})
            ds.table("doctor_assignments").insert_row({"id": "a-cat-1", "doctor_id": doc["ROWID"], "branch_department_id": bd1["ROWID"], "is_active": True})

            with self.assertRaises(HTTPException) as ctx:
                catalyst_service.affiliate_doctor_to_branch(
                    hospital_id=h2["ROWID"],
                    branch_id=b2["ROWID"],
                    doctor_id=doc["ROWID"],
                )
            self.assertEqual(ctx.exception.status_code, 409)
        finally:
            for name, rows in saved.items():
                ds.table(name)._rows = dict(rows)


if __name__ == "__main__":
    unittest.main()
