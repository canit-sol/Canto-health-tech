"""
CANTO Health Tech — Branch Speciality Assignment Tests
Covers:
1. New branches start with empty operating_hours, emergency_phone, and category (no badge).
2. Computed branch category badge: 0 -> None, 1 -> speciality name, 2+ -> "Multi-Speciality".
3. Removing a speciality from a branch is blocked (422) while active doctors with that speciality are assigned to the branch.
4. Booking flow & landing page filter specialities per branch using `branch_specialities`.
"""

import os
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "branch-spec-test-master-key-min-32-chars!")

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
from routers.patient_flow import invalidate_landing_cache, reset_booking_rate_limits


class TestBranchSpecialities(unittest.TestCase):
    def setUp(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)
        catalyst_store.reset_test_store()
        catalyst_stratus.reset_test_stratus()
        reset_rate_limit_stores()
        reset_booking_rate_limits()
        invalidate_landing_cache()

        now_iso = datetime.now(timezone.utc).isoformat()
        pw_hash = hash_password("BranchSpecPass@2026", email="admin@branchspec.test")

        for rid in ("super_admin", "hospital_admin", "doctor", "patient"):
            catalyst_store.insert("roles", {"id": rid, "role_name": rid, "description": rid})

        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-bs-1",
                "name": "Branch Spec Hospital",
                "slug": "branch-spec-hosp",
                "is_published": True,
                "is_active": True,
                "status": "active",
                "contact_email": "info@branchspec.test",
                "contact_phone": "+91 80 4000 1000",
                "created_at": now_iso,
            },
        )

        admin_uid = "user-bs-admin"
        catalyst_store.insert(
            "users",
            {
                "id": admin_uid,
                "name": "Branch Spec Admin",
                "email": "admin@branchspec.test",
                "password_hash": pw_hash,
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-bs-admin",
                "user_id": admin_uid,
                "role_id": "hospital_admin",
                "hospital_id": "hosp-bs-1",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        self.admin_token = create_user_session(admin_uid)
        self.headers = {"Authorization": f"Bearer {self.admin_token}"}

        for sid, name, slug in (
            ("spec-cardio", "Cardiology", "cardiology"),
            ("spec-neuro", "Neurology", "neurology"),
        ):
            catalyst_store.insert(
                "specialities",
                {"id": sid, "name": name, "slug": slug, "is_active": True},
            )
            catalyst_store.insert(
                "hospital_specialities",
                {
                    "id": f"hs-{sid}",
                    "hospital_id": "hosp-bs-1",
                    "speciality_id": sid,
                    "name": name,
                    "slug": slug,
                    "composite_key": f"hosp-bs-1_{sid}",
                    "is_active": True,
                    "created_at": now_iso,
                },
            )

        self.client = TestClient(app)

    def test_01_branch_defaults_badge_doctor_guard_and_public_filtering(self):
        # 1. Create branch with no specialities, no operating_hours, no emergency_phone
        r_create = self.client.post(
            "/api/branches",
            headers=self.headers,
            json={
                "hospital_id": "hosp-bs-1",
                "name": "North Branch",
                "address_line1": "12 MG Road",
                "phone": "+91 80 4000 1111",
            },
        )
        self.assertEqual(r_create.status_code, 201, r_create.text)
        br = r_create.json()["branch"]
        branch_id = br["id"]
        self.assertIsNone(br.get("category"))
        self.assertIsNone(br.get("operating_hours"))
        self.assertIsNone(br.get("emergency_phone"))
        self.assertEqual(br.get("speciality_ids"), [])

        # 2. Assign 1 speciality -> badge = Cardiology
        r_one = self.client.put(
            f"/api/branches/{branch_id}",
            headers=self.headers,
            json={"speciality_ids": ["spec-cardio"]},
        )
        self.assertEqual(r_one.status_code, 200, r_one.text)
        br_one = r_one.json()["branch"]
        self.assertEqual(br_one["category"], "Cardiology")
        self.assertEqual(br_one["speciality_ids"], ["spec-cardio"])

        # 3. Assign 2 specialities -> badge = Multi-Speciality
        r_two = self.client.put(
            f"/api/branches/{branch_id}",
            headers=self.headers,
            json={"speciality_ids": ["spec-cardio", "spec-neuro"]},
        )
        self.assertEqual(r_two.status_code, 200, r_two.text)
        self.assertEqual(r_two.json()["branch"]["category"], "Multi-Speciality")

        # 4. Assign an active doctor with Cardiology + Neurology to this branch
        now_iso = datetime.now(timezone.utc).isoformat()
        catalyst_store.insert(
            "users",
            {
                "id": "user-bs-doc",
                "name": "Dr. Tester",
                "email": "doc@branchspec.test",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctors",
            {
                "id": "doc-bs-1",
                "user_id": "user-bs-doc",
                "speciality_id": "spec-cardio",
                "slug": "dr-tester",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospital_doctor_slugs",
            {
                "id": "hds-bs-1",
                "hospital_id": "hosp-bs-1",
                "doctor_id": "doc-bs-1",
                "slug": "dr-tester",
                "composite_key": "hosp-bs-1_dr-tester",
                "created_at": now_iso,
            },
        )
        for sid in ("spec-cardio", "spec-neuro"):
            catalyst_store.insert(
                "doctor_specialities",
                {
                    "id": f"ds-{sid}",
                    "hospital_id": "hosp-bs-1",
                    "doctor_id": "doc-bs-1",
                    "speciality_id": sid,
                    "is_primary": sid == "spec-cardio",
                    "is_active": True,
                    "created_at": now_iso,
                },
            )
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": "da-bs-1",
                "doctor_id": "doc-bs-1",
                "branch_id": branch_id,
                "is_active": True,
                "created_at": now_iso,
            },
        )

        # Removing Cardiology while doctor is active at this branch must be blocked (422)
        r_block = self.client.put(
            f"/api/branches/{branch_id}",
            headers=self.headers,
            json={"speciality_ids": ["spec-neuro"]},
        )
        self.assertEqual(r_block.status_code, 422, r_block.text)
        self.assertIn("Cardiology", r_block.json()["detail"])

        # Deactivate Neurology from doctor_specialities, then remove Neurology from branch
        ds_neuro = catalyst_store.find_one("doctor_specialities", id="ds-spec-neuro")
        catalyst_store.update_by_rowid("doctor_specialities", str(ds_neuro["ROWID"]), {"is_active": False})
        r_remove_neuro = self.client.put(
            f"/api/branches/{branch_id}",
            headers=self.headers,
            json={"speciality_ids": ["spec-cardio"]},
        )
        self.assertEqual(r_remove_neuro.status_code, 200, r_remove_neuro.text)
        self.assertEqual(r_remove_neuro.json()["branch"]["category"], "Cardiology")

        # Even if Neurology is re-enabled on doctor_specialities, branch_specialities only allows Cardiology
        catalyst_store.update_by_rowid("doctor_specialities", str(ds_neuro["ROWID"]), {"is_active": True})
        r_pub_specs = self.client.get(
            f"/api/catalyst/public/flow/branch-spec-hosp/branches/{br['slug']}/specialities"
        )
        self.assertEqual(r_pub_specs.status_code, 200, r_pub_specs.text)
        spec_names = [s["name"] for s in r_pub_specs.json()["specialities"]]
        self.assertEqual(spec_names, ["Cardiology"])

        r_landing = self.client.get("/api/catalyst/public/flow/branch-spec-hosp/landing")
        self.assertEqual(r_landing.status_code, 200, r_landing.text)
        landing_spec_names = [s["name"] for s in r_landing.json()["specialities"]]
        self.assertEqual(landing_spec_names, ["Cardiology"])
