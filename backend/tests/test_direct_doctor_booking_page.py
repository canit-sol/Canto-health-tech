"""
Automated tests for the direct doctor booking page (/<hospital-slug>/<doctor-slug>):
1. Strictly returns ONLY active branches assigned to the doctor (never unassigned or inactive branches like "test branch").
2. Persists and validates optional doctor fields `languages` and `expertise_areas`.
3. Never returns 0 or a default consultation_fee when unset.
4. Sets `is_verified` strictly from `registration_verified` or a real `medical_license_number`.
5. Returns 404 for unknown doctor slugs.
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


class TestDirectDoctorBookingPage(unittest.TestCase):
    def setUp(self):
        catalyst_store.reset_test_store()
        self.client = TestClient(app)
        now_iso = datetime.now(timezone.utc).isoformat()

        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-rps",
                "name": "RPS Hospitals",
                "slug": "rps",
                "is_active": True,
                "is_published": True,
                "contact_phone": "+91 73388 17817",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "branches",
            {
                "id": "br-main",
                "hospital_id": "hosp-rps",
                "name": "RPS Main Branch",
                "branch_name": "RPS Main Branch",
                "slug": "rps-main-branch",
                "address_line1": "Main Medical Campus",
                "city": "Tamil Nadu",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "branches",
            {
                "id": "br-test",
                "hospital_id": "hosp-rps",
                "name": "test branch",
                "branch_name": "test branch",
                "slug": "test-branch",
                "address_line1": "Unassigned Campus",
                "city": "Tamil Nadu",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "departments",
            {
                "id": "dept-1",
                "hospital_id": "hosp-rps",
                "name": "Cardiology",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "branch_departments",
            {
                "id": "bd-main",
                "branch_id": "br-main",
                "department_id": "dept-1",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "branch_departments",
            {
                "id": "bd-test",
                "branch_id": "br-test",
                "department_id": "dept-1",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "specialities",
            {
                "id": "spec-cardio",
                "name": "Cardiology",
                "slug": "cardiology",
                "icon_name": "HeartPulse",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospital_specialities",
            {
                "id": "hs-cardio",
                "hospital_id": "hosp-rps",
                "speciality_id": "spec-cardio",
                "name": "Cardiology",
                "slug": "cardiology",
                "is_active": True,
                "created_at": now_iso,
            },
        )

        # Hospital admin user for authenticated edits
        catalyst_store.insert(
            "users",
            {
                "id": "adm-rps",
                "email": "admin@rps.test",
                "first_name": "RPS",
                "last_name": "Admin",
                "password_hash": hash_password("StrongPass!123"),
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-adm-rps",
                "user_id": "adm-rps",
                "role_id": "hospital_admin",
                "hospital_id": "hosp-rps",
                "composite_key": "adm-rps_hospital_admin_hosp-rps_all",
                "granted_at": now_iso,
            },
        )
        self.admin_token = create_user_session("adm-rps")

        # Doctor assigned ONLY to br-main (plus a stale inactive row on br-test)
        catalyst_store.insert(
            "users",
            {
                "id": "doc-jb",
                "email": "jaishree@rps.test",
                "first_name": "Jaishree",
                "last_name": "Baskaran",
                "password_hash": hash_password("StrongPass!123"),
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctors",
            {
                "id": "doc-jb",
                "user_id": "doc-jb",
                "hospital_id": "hosp-rps",
                "speciality_id": "spec-cardio",
                "medical_license_number": "REG-002046",
                "qualification": "MBBS, MD (Cardiology)",
                "experience_years": 6,
                "bio": "Consultant cardiologist.",
                "consultation_fee": 900,
                "is_verified": True,
                "registration_verified": True,
                "status": "active",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospital_doctor_slugs",
            {
                "id": "hds-jb",
                "hospital_id": "hosp-rps",
                "doctor_id": "doc-jb",
                "slug": "dr-jaishree-baskaran",
                "composite_key": "hosp-rps_dr-jaishree-baskaran",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctor_specialities",
            {
                "id": "ds-jb",
                "doctor_id": "doc-jb",
                "hospital_id": "hosp-rps",
                "speciality_id": "spec-cardio",
                "is_primary": True,
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": "da-main",
                "doctor_id": "doc-jb",
                "branch_department_id": "bd-main",
                "branch_id": "br-main",
                "speciality_id": "spec-cardio",
                "consultation_fee": 900,
                "status": "active",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        # Stale/inactive assignment to "test branch" with status="inactive" must NOT appear
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": "da-test-stale",
                "doctor_id": "doc-jb",
                "branch_department_id": "bd-test",
                "branch_id": "br-test",
                "speciality_id": "spec-cardio",
                "status": "inactive",
                "is_active": True,
                "created_at": now_iso,
            },
        )

    def test_01_only_assigned_active_branches_returned(self):
        res = self.client.get("/api/catalyst/public/flow/rps/doctors/dr-jaishree-baskaran")
        self.assertEqual(res.status_code, 200, res.text)
        data = res.json()
        branch_names = [b["branch_name"] for b in data["branches"]]
        self.assertEqual(branch_names, ["RPS Main Branch"])
        self.assertNotIn("test branch", branch_names)

    def test_02_languages_and_expertise_areas_persist_and_validate(self):
        headers = {"Authorization": f"Bearer {self.admin_token}"}
        put_res = self.client.put(
            "/api/doctors/doc-jb",
            headers=headers,
            json={
                "languages": ["English", "Tamil", "<b>Hindi</b>", "english"],
                "expertise_areas": ["Heart Failure", "Hypertension", "Preventive Cardiology"],
                "hospital_id": "hosp-rps",
            },
        )
        self.assertEqual(put_res.status_code, 200, put_res.text)

        # Verify via authenticated doctor detail endpoint
        det_res = self.client.get("/api/doctors/doc-jb", headers=headers)
        self.assertEqual(det_res.status_code, 200, det_res.text)
        det = det_res.json()
        self.assertEqual(det["languages"], ["English", "Tamil", "Hindi"])
        self.assertEqual(
            det["expertise_areas"],
            ["Heart Failure", "Hypertension", "Preventive Cardiology"],
        )

        # Verify via public direct doctor booking endpoint
        pub_res = self.client.get("/api/catalyst/public/flow/rps/doctors/dr-jaishree-baskaran")
        self.assertEqual(pub_res.status_code, 200, pub_res.text)
        doc = pub_res.json()["doctor"]
        self.assertEqual(doc["languages"], ["English", "Tamil", "Hindi"])
        self.assertEqual(
            doc["expertise_areas"],
            ["Heart Failure", "Hypertension", "Preventive Cardiology"],
        )

        # Validation rejects >20 items or >60 char entries
        too_long = self.client.put(
            "/api/doctors/doc-jb",
            headers=headers,
            json={"expertise_areas": ["x" * 61], "hospital_id": "hosp-rps"},
        )
        self.assertEqual(too_long.status_code, 422)

        too_many = self.client.put(
            "/api/doctors/doc-jb",
            headers=headers,
            json={"languages": [f"Lang {i}" for i in range(21)], "hospital_id": "hosp-rps"},
        )
        self.assertEqual(too_many.status_code, 422)

    def test_03_zero_or_empty_fee_returns_none_and_unverified_without_license(self):
        doc_row = catalyst_store.find_one("doctors", id="doc-jb")
        da_row = catalyst_store.find_one("doctor_assignments", id="da-main")
        catalyst_store.update_by_rowid(
            "doctors",
            str(doc_row["ROWID"]),
            {"consultation_fee": 0, "registration_verified": False, "medical_license_number": ""},
        )
        catalyst_store.update_by_rowid(
            "doctor_assignments",
            str(da_row["ROWID"]),
            {"consultation_fee": 0},
        )
        res = self.client.get("/api/catalyst/public/flow/rps/doctors/dr-jaishree-baskaran")
        self.assertEqual(res.status_code, 200, res.text)
        data = res.json()
        self.assertIsNone(data["branches"][0]["consultation_fee"])
        self.assertFalse(data["doctor"]["is_verified"])
        self.assertFalse(data["doctor"]["registration_verified"])

    def test_04_unknown_doctor_returns_404(self):
        res = self.client.get("/api/catalyst/public/flow/rps/doctors/dr-does-not-exist")
        self.assertEqual(res.status_code, 404)


if __name__ == "__main__":
    unittest.main()
