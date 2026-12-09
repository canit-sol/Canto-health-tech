"""
Enforces the Single-Hospital Doctor Invariant across Catalyst Data Store unique constraints,
FastAPI routers, and Catalyst SDK services:
- One doctor belongs to strictly ONE hospital (cannot be assigned, slugged, or role-bound across multiple hospitals).
- Within that ONE hospital, a doctor CAN hold multiple specialities and multiple branches.
"""

import os
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "single-hosp-test-master-key-min-32chars!")
os.environ.setdefault("CATALYST_CRON_SECRET", "canto-isolated-test-cron-secret-value")

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
for _p in (str(BACKEND_DIR), str(ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from fastapi import HTTPException
from fastapi.testclient import TestClient

from auth import create_user_session, reset_rate_limit_stores
from catalyst_client import catalyst_client
from catalyst_service import catalyst_service
from catalyst_store import CatalystDuplicateError, catalyst_store
from catalyst_stratus import catalyst_stratus
from main import app
from routers.assignments import _get_doctor_existing_hospital_ids
from routers.patient_flow import reset_booking_rate_limits
from slug_utils import RESERVED_SLUGS


class TestSingleHospitalDoctorConstraint(unittest.TestCase):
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

        for sid, sname, sslug in (
            ("spec-1", "Cardiology", "cardiology"),
            ("spec-8", "Internal Medicine", "internal-med"),
        ):
            catalyst_store.insert(
                "specialities",
                {
                    "id": sid,
                    "name": sname,
                    "slug": sslug,
                    "icon_name": "Stethoscope",
                    "is_active": True,
                },
            )

        now_iso = datetime.now(timezone.utc).isoformat()

        # Super admin, Hospital A admin, Hospital B admin, Doctor A1
        for uid, role_id, email, fname, lname in [
            ("usr-sa-sh", "super_admin", "sa@sh.test", "Super", "Admin"),
            ("usr-ha-sh-a", "hospital_admin", "ha.a@sh.test", "Apollo", "Admin"),
            ("usr-ha-sh-b", "hospital_admin", "ha.b@sh.test", "Manipal", "Admin"),
            ("doc-sh-a1", "doctor", "doc.a1@sh.test", "Ramesh", "Babu"),
        ]:
            catalyst_store.insert(
                "users",
                {
                    "id": uid,
                    "role_id": role_id,
                    "email": email,
                    "first_name": fname,
                    "last_name": lname,
                    "phone": "+91 90000 00001",
                    "is_active": True,
                    "created_at": now_iso,
                    "updated_at": now_iso,
                },
            )

        # Hospitals A & B
        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-sh-a",
                "name": "Apollo SH",
                "legal_name": "Apollo SH Ltd",
                "license_number": "LIC-SH-A",
                "slug": "apollo-sh",
                "contact_email": "a@sh.test",
                "contact_phone": "+91 80 1000 0001",
                "city": "Bengaluru",
                "state": "KA",
                "postal_code": "560001",
                "timezone": "Asia/Kolkata",
                "is_published": True,
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-sh-b",
                "name": "Manipal SH",
                "legal_name": "Manipal SH Ltd",
                "license_number": "LIC-SH-B",
                "slug": "manipal-sh",
                "contact_email": "b@sh.test",
                "contact_phone": "+91 80 1000 0002",
                "city": "Bengaluru",
                "state": "KA",
                "postal_code": "560002",
                "timezone": "Asia/Kolkata",
                "is_published": True,
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )

        # Branches: 2 in Hospital A, 1 in Hospital B
        for bid, hid, bname, bcode, bslug in [
            ("br-sh-a1", "hosp-sh-a", "Jayanagar", "SH-A1", "jayanagar"),
            ("br-sh-a2", "hosp-sh-a", "Indiranagar", "SH-A2", "indiranagar"),
            ("br-sh-b1", "hosp-sh-b", "Old Airport", "SH-B1", "old-airport"),
        ]:
            catalyst_store.insert(
                "branches",
                {
                    "id": bid,
                    "hospital_id": hid,
                    "name": bname,
                    "code": bcode,
                    "address_line1": "1 Main Rd",
                    "city": "Bengaluru",
                    "state": "KA",
                    "postal_code": "560001",
                    "timezone": "Asia/Kolkata",
                    "phone": "+91 80 0000 0000",
                    "email": "br@sh.test",
                    "is_active": True,
                    "created_at": now_iso,
                    "slug": bslug,
                },
            )

        # Departments, branch_departments, hospital_specialities
        catalyst_store.insert("departments", {"id": "dept-sh-a", "name": "Cardiology A", "code": "SH-DA", "is_active": True, "hospital_id": "hosp-sh-a"})
        catalyst_store.insert("departments", {"id": "dept-sh-b", "name": "Cardiology B", "code": "SH-DB", "is_active": True, "hospital_id": "hosp-sh-b"})
        catalyst_store.insert("branch_departments", {"id": "bd-sh-a1", "branch_id": "br-sh-a1", "department_id": "dept-sh-a", "is_active": True})
        catalyst_store.insert("branch_departments", {"id": "bd-sh-a2", "branch_id": "br-sh-a2", "department_id": "dept-sh-a", "is_active": True})
        catalyst_store.insert("branch_departments", {"id": "bd-sh-b1", "branch_id": "br-sh-b1", "department_id": "dept-sh-b", "is_active": True})
        catalyst_store.insert("hospital_specialities", {"id": "hs-sh-a1", "hospital_id": "hosp-sh-a", "speciality_id": "spec-1", "name": "Cardiology", "slug": "cardiology", "is_active": True, "created_at": now_iso})
        catalyst_store.insert("hospital_specialities", {"id": "hs-sh-a8", "hospital_id": "hosp-sh-a", "speciality_id": "spec-8", "name": "Internal Medicine", "slug": "internal-med", "is_active": True, "created_at": now_iso})
        catalyst_store.insert("hospital_specialities", {"id": "hs-sh-b1", "hospital_id": "hosp-sh-b", "speciality_id": "spec-1", "name": "Cardiology", "slug": "cardiology", "is_active": True, "created_at": now_iso})

        # Roles
        catalyst_store.insert("user_roles", {"id": "ur-sa-sh", "user_id": "usr-sa-sh", "role_id": "super_admin", "granted_at": now_iso})
        catalyst_store.insert("user_roles", {"id": "ur-ha-sh-a", "user_id": "usr-ha-sh-a", "role_id": "hospital_admin", "hospital_id": "hosp-sh-a", "granted_at": now_iso})
        catalyst_store.insert("user_roles", {"id": "ur-ha-sh-b", "user_id": "usr-ha-sh-b", "role_id": "hospital_admin", "hospital_id": "hosp-sh-b", "granted_at": now_iso})

        # Doctor belonging to Hospital A
        catalyst_store.insert(
            "doctors",
            {
                "id": "doc-sh-a1",
                "user_id": "doc-sh-a1",
                "hospital_id": "hosp-sh-a",
                "medical_license_number": "KMC-SH-1",
                "qualification": "MBBS, DM",
                "experience_years": 14,
                "consultation_fee": 1000.0,
                "is_verified": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-doc-sh-a1",
                "user_id": "doc-sh-a1",
                "role_id": "doctor",
                "hospital_id": "hosp-sh-a",
                "branch_id": "br-sh-a1",
                "granted_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospital_doctor_slugs",
            {
                "id": "hds-sh-a1",
                "hospital_id": "hosp-sh-a",
                "doctor_id": "doc-sh-a1",
                "slug": "dr-ramesh-babu",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": "da-sh-a1",
                "doctor_id": "doc-sh-a1",
                "branch_department_id": "bd-sh-a1",
                "speciality_id": "spec-1",
                "consultation_fee": 1000.0,
                "consultation_mode": "in_person",
                "start_date": "2026-01-01",
                "is_active": True,
                "created_at": now_iso,
            },
        )

        cls.sa_token = create_user_session("usr-sa-sh")
        cls.ha_a_token = create_user_session("usr-ha-sh-a")
        cls.ha_b_token = create_user_session("usr-ha-sh-b")

    def setUp(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)
        reset_rate_limit_stores()
        reset_booking_rate_limits()

    def test_01_catalyst_unique_constraints_and_code_enforcement_block_cross_hospital_doctor(self):
        """Catalyst unique keys + code-level invariant block slugging or linking a doctor in a 2nd hospital."""
        now_iso = datetime.now(timezone.utc).isoformat()
        doc_row = catalyst_store.find_one("doctors", id="doc-sh-a1")
        self.assertIsNotNone(doc_row)
        self.assertEqual(doc_row["hospital_id"], "hosp-sh-a")

        # Catalyst unique column hospital_doctor_slugs.doctor_id blocks adding a 2nd hospital slug
        with self.assertRaises(CatalystDuplicateError):
            catalyst_store.insert(
                "hospital_doctor_slugs",
                {
                    "id": "hds-bad",
                    "hospital_id": "hosp-sh-b",
                    "doctor_id": "doc-sh-a1",
                    "slug": "dr-ramesh-b",
                    "created_at": now_iso,
                },
            )

        # Catalyst unique column doctors.medical_license_number blocks duplicating the doctor into Hospital B
        with self.assertRaises(CatalystDuplicateError):
            catalyst_store.insert(
                "doctors",
                {
                    "id": "doc-sh-dup",
                    "user_id": "doc-sh-a1",
                    "hospital_id": "hosp-sh-b",
                    "medical_license_number": "KMC-SH-1",
                    "qualification": "MBBS, DM",
                    "experience_years": 14,
                    "consultation_fee": 1000.0,
                    "created_at": now_iso,
                },
            )

        # Code-level invariant resolver confirms doctor is bound strictly to hosp-sh-a
        self.assertEqual(_get_doctor_existing_hospital_ids("doc-sh-a1"), {"hosp-sh-a"})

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

        # Valid Hospital A doctor creation persists hospital_id on doctors row in Catalyst Data Store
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
        d_row = catalyst_store.find_one("doctors", id=new_doc_id)
        self.assertIsNotNone(d_row)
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
