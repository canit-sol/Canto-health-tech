"""
Verifies real branch_name propagation across Hospital Admin, Doctor Workspace, and Super Admin
/api/appointments queries (never falling back to a hardcoded 'Main Branch').
"""

import os
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "branch-name-test-master-key-min-32chars!")

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
for _p in (str(BACKEND_DIR), str(ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from fastapi.testclient import TestClient

from auth import create_user_session, reset_rate_limit_stores
from catalyst_store import catalyst_store
from catalyst_stratus import catalyst_stratus
from main import app
from routers.patient_flow import reset_booking_rate_limits


class TestBranchNameResolution(unittest.TestCase):
    def setUp(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)
        catalyst_store.reset_test_store()
        catalyst_stratus.reset_test_stratus()
        reset_rate_limit_stores()
        reset_booking_rate_limits()

        now_iso = datetime.now(timezone.utc).isoformat()
        for rid in ("super_admin", "hospital_admin", "branch_admin", "doctor", "patient"):
            catalyst_store.insert("roles", {"id": rid, "role_name": rid.replace("_", " ").title(), "description": rid})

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
        catalyst_store.insert(
            "users",
            {
                "id": "usr-sa-bn",
                "role_id": "super_admin",
                "email": "sa@bn.test",
                "first_name": "Super",
                "last_name": "Admin",
                "phone": "+91 90000 00010",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-sa-bn",
                "user_id": "usr-sa-bn",
                "role_id": "super_admin",
                "granted_at": now_iso,
            },
        )
        catalyst_store.insert(
            "users",
            {
                "id": "usr-ha-bn",
                "role_id": "hospital_admin",
                "email": "ha@bn.test",
                "first_name": "Hosp",
                "last_name": "Admin",
                "phone": "+91 90000 00011",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-bn",
                "name": "Apollo BN",
                "legal_name": "Apollo BN Ltd",
                "license_number": "LIC-BN-1",
                "slug": "apollo-bn",
                "quote": "Care quote",
                "contact_email": "bn@apollo.test",
                "contact_phone": "+91 80 2630 4000",
                "city": "Bengaluru",
                "state": "KA",
                "postal_code": "560041",
                "timezone": "Asia/Kolkata",
                "is_published": True,
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-ha-bn",
                "user_id": "usr-ha-bn",
                "role_id": "hospital_admin",
                "hospital_id": "hosp-bn",
                "granted_at": now_iso,
            },
        )
        catalyst_store.insert(
            "branches",
            {
                "id": "br-bn-jay",
                "hospital_id": "hosp-bn",
                "name": "Jayanagar Branch",
                "code": "JAY",
                "address_line1": "14th Main",
                "city": "Bengaluru",
                "state": "KA",
                "postal_code": "560041",
                "timezone": "Asia/Kolkata",
                "phone": "+91 80 2630 4001",
                "email": "jay@apollo.test",
                "is_active": True,
                "created_at": now_iso,
                "slug": "jayanagar",
            },
        )
        catalyst_store.insert(
            "departments",
            {
                "id": "dept-bn",
                "name": "Cardio",
                "code": "BN-C",
                "is_active": True,
                "hospital_id": "hosp-bn",
            },
        )
        catalyst_store.insert(
            "branch_departments",
            {
                "id": "bd-bn",
                "branch_id": "br-bn-jay",
                "department_id": "dept-bn",
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "hospital_specialities",
            {
                "id": "hs-bn-1",
                "hospital_id": "hosp-bn",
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
                "id": "doc-bn",
                "role_id": "doctor",
                "email": "doc@bn.test",
                "first_name": "Ramesh",
                "last_name": "Babu",
                "phone": "+91 98000 00012",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctors",
            {
                "id": "doc-bn",
                "user_id": "doc-bn",
                "hospital_id": "hosp-bn",
                "medical_license_number": "KMC-BN-1",
                "qualification": "MBBS, DM",
                "experience_years": 18,
                "consultation_fee": 1000.0,
                "is_verified": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-doc-bn",
                "user_id": "doc-bn",
                "role_id": "doctor",
                "hospital_id": "hosp-bn",
                "branch_id": "br-bn-jay",
                "granted_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospital_doctor_slugs",
            {
                "id": "hds-bn",
                "hospital_id": "hosp-bn",
                "doctor_id": "doc-bn",
                "slug": "dr-ramesh-babu",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": "da-bn",
                "doctor_id": "doc-bn",
                "branch_department_id": "bd-bn",
                "speciality_id": "spec-1",
                "consultation_fee": 1000.0,
                "consultation_mode": "in_person",
                "start_date": "2026-01-01",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "schedule_rules",
            {
                "id": "sr-bn",
                "doctor_assignment_id": "da-bn",
                "day_of_week": 1,
                "session_type": "morning",
                "start_time": "09:00",
                "end_time": "17:00",
                "slot_duration_minutes": 20,
                "is_active": True,
            },
        )

        self.sa_token = create_user_session("usr-sa-bn")
        self.ha_token = create_user_session("usr-ha-bn")
        self.doc_token = create_user_session("doc-bn")
        self.client = TestClient(app)

    def test_appointments_endpoint_returns_real_branch_name_for_all_roles(self):
        r_book = self.client.post("/api/catalyst/public/flow/book", json={
            "hospital_slug": "apollo-bn",
            "branch_slug": "jayanagar",
            "speciality_slug": "cardiology",
            "doctor_slug": "dr-ramesh-babu",
            "appointment_date": "2026-12-07",
            "start_time": "10:20",
            "end_time": "10:40",
            "patient_first_name": "Kiran",
            "patient_last_name": "Rao",
            "patient_age": 40,
            "patient_gender": "Male",
            "patient_phone": "9876500001",
        })
        self.assertEqual(r_book.status_code, 201)
        ref = r_book.json()["booking_reference"]

        for label, tok, params in (
            ("hospital_admin", self.ha_token, {"hospital_id": "hosp-bn"}),
            ("doctor", self.doc_token, {}),
            ("super_admin", self.sa_token, {}),
        ):
            r = self.client.get("/api/appointments", headers={"Authorization": f"Bearer {tok}"}, params=params)
            self.assertEqual(r.status_code, 200, label)
            items = r.json()
            match = next((a for a in items if a["booking_reference"] == ref), None)
            self.assertIsNotNone(match, label)
            self.assertEqual(match["branch_name"], "Jayanagar Branch", label)
            self.assertEqual(match["branch"]["name"], "Jayanagar Branch", label)
            self.assertEqual(match["speciality_name"], "Cardiology", label)


if __name__ == "__main__":
    unittest.main()
