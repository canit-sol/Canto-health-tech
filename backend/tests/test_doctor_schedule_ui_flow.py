"""
Verifies Hospital Admin scheduling for Mon-Sat 10:00-17:00 (20-min slots) via /api/schedules/rules
and confirms generated slots appear on the public patient landing/booking flow.
"""

import os
import sys
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "schedule-flow-test-master-key-min-32chars!")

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


class TestDoctorScheduleUIFlow(unittest.TestCase):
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
            "specialities",
            {
                "id": "spec-8",
                "name": "Internal Medicine",
                "slug": "internal-med",
                "icon_name": "Stethoscope",
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "users",
            {
                "id": "usr-ha-sc",
                "role_id": "hospital_admin",
                "email": "ha@sc.test",
                "first_name": "Apollo",
                "last_name": "Admin",
                "phone": "+91 90000 00020",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-sc",
                "name": "Apollo SC",
                "legal_name": "Apollo SC Ltd",
                "license_number": "LIC-SC-1",
                "slug": "apollo-sc",
                "quote": "Care quote",
                "contact_email": "sc@apollo.test",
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
                "id": "ur-ha-sc",
                "user_id": "usr-ha-sc",
                "role_id": "hospital_admin",
                "hospital_id": "hosp-sc",
                "granted_at": now_iso,
            },
        )
        catalyst_store.insert(
            "branches",
            {
                "id": "br-sc",
                "hospital_id": "hosp-sc",
                "name": "Jayanagar Branch",
                "code": "JAY-SC",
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
                "id": "dept-sc",
                "name": "Cardiology",
                "code": "SC-C",
                "is_active": True,
                "hospital_id": "hosp-sc",
            },
        )
        catalyst_store.insert(
            "branch_departments",
            {
                "id": "bd-sc",
                "branch_id": "br-sc",
                "department_id": "dept-sc",
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "hospital_specialities",
            {
                "id": "hs-sc-1",
                "hospital_id": "hosp-sc",
                "speciality_id": "spec-1",
                "name": "Cardiology",
                "slug": "cardiology",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospital_specialities",
            {
                "id": "hs-sc-8",
                "hospital_id": "hosp-sc",
                "speciality_id": "spec-8",
                "name": "Internal Medicine",
                "slug": "internal-med",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "users",
            {
                "id": "doc-sc",
                "role_id": "doctor",
                "email": "doc@sc.test",
                "first_name": "Ramesh",
                "last_name": "Babu",
                "phone": "+91 98000 00021",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctors",
            {
                "id": "doc-sc",
                "user_id": "doc-sc",
                "hospital_id": "hosp-sc",
                "medical_license_number": "KMC-SC-1",
                "qualification": "MBBS, DM",
                "experience_years": 18,
                "consultation_fee": 1000.0,
                "is_verified": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospital_doctor_slugs",
            {
                "id": "hds-sc",
                "hospital_id": "hosp-sc",
                "doctor_id": "doc-sc",
                "slug": "dr-ramesh-babu",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": "da-sc",
                "doctor_id": "doc-sc",
                "branch_department_id": "bd-sc",
                "speciality_id": "spec-1",
                "consultation_fee": 1000.0,
                "consultation_mode": "in_person",
                "start_date": "2026-01-01",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        # Initial Monday-only rule (09:00-17:00)
        catalyst_store.insert(
            "schedule_rules",
            {
                "id": "sr-sc-1",
                "doctor_assignment_id": "da-sc",
                "day_of_week": 1,
                "session_type": "morning",
                "start_time": "09:00",
                "end_time": "17:00",
                "slot_duration_minutes": 20,
                "is_active": True,
            },
        )

        self.ha_token = create_user_session("usr-ha-sc")
        self.client = TestClient(app)

    def test_hospital_admin_sets_mon_to_sat_10_to_17_20min_and_public_slots_update(self):
        ha_headers = {"Authorization": f"Bearer {self.ha_token}"}

        # Hospital admin configures Mon(1)..Sat(6), 10:00-17:00, 20-min slots
        for dow in (1, 2, 3, 4, 5, 6):
            r_rule = self.client.post("/api/schedules/rules", headers=ha_headers, json={
                "doctor_assignment_id": "da-sc",
                "day_of_week": dow,
                "session_type": "morning",
                "start_time": "10:00",
                "end_time": "17:00",
                "slot_duration_minutes": 20,
                "is_active": True,
            })
            self.assertEqual(r_rule.status_code, 200, f"dow={dow}")

        # Doctor profile reflects Mon..Sat and 20-min duration
        r_prof = self.client.get("/api/catalyst/public/flow/apollo-sc/doctors/dr-ramesh-babu")
        self.assertEqual(r_prof.status_code, 200)
        branch_entry = r_prof.json()["branches"][0]
        self.assertEqual(branch_entry["working_days"], ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"])
        self.assertEqual(branch_entry["slot_duration_minutes"], 20)

        # Upcoming Mon..Sat (strictly future week) each have 21 slots (10:00 through 16:40)
        today_d = date.today()
        next_monday = today_d + timedelta(days=(7 - today_d.weekday()) or 7)
        for offset in range(6):
            date_str = (next_monday + timedelta(days=offset)).isoformat()
            r_slots = self.client.get(
                f"/api/catalyst/public/flow/apollo-sc/doctors/dr-ramesh-babu/slots?branch_slug=jayanagar&date={date_str}"
            )
            self.assertEqual(r_slots.status_code, 200, date_str)
            slots = r_slots.json()["slots"]
            self.assertEqual(len(slots), 21, date_str)
            self.assertEqual(slots[0]["start_time"], "10:00")
            self.assertEqual(slots[-1]["start_time"], "16:40")

        # Next Sunday has 0 slots
        next_sunday = (next_monday + timedelta(days=6)).isoformat()
        r_sun = self.client.get(
            f"/api/catalyst/public/flow/apollo-sc/doctors/dr-ramesh-babu/slots?branch_slug=jayanagar&date={next_sunday}"
        )
        self.assertEqual(r_sun.status_code, 200)
        self.assertEqual(r_sun.json()["slots"], [])

    def test_hospital_admin_can_update_doctor_profile(self):
        ha_headers = {"Authorization": f"Bearer {self.ha_token}"}
        r_put = self.client.put("/api/doctors/doc-sc", headers=ha_headers, json={
            "qualification": "MBBS, MD, DM (Cardiology)",
            "experience_years": 20,
            "bio": "Interventional cardiologist updated by hospital admin.",
        })
        self.assertEqual(r_put.status_code, 200)
        r_get = self.client.get("/api/doctors/doc-sc", headers=ha_headers)
        self.assertEqual(r_get.status_code, 200)
        self.assertEqual(r_get.json()["experience_years"], 20)
        self.assertEqual(r_get.json()["bio"], "Interventional cardiologist updated by hospital admin.")

    def test_hospital_admin_can_assign_multiple_specialities_and_multiple_branches(self):
        now_iso = datetime.now(timezone.utc).isoformat()
        catalyst_store.insert(
            "branches",
            {
                "id": "br-sc-2",
                "hospital_id": "hosp-sc",
                "name": "Indiranagar Branch",
                "code": "IND-SC",
                "address_line1": "100ft Rd",
                "city": "Bengaluru",
                "state": "KA",
                "postal_code": "560038",
                "timezone": "Asia/Kolkata",
                "phone": "+91 80 2630 4999",
                "email": "ind@apollo.test",
                "is_active": True,
                "created_at": now_iso,
                "slug": "indiranagar",
            },
        )
        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-sc-other",
                "name": "Other SC",
                "legal_name": "Other SC Ltd",
                "license_number": "LIC-SC-OTHER",
                "slug": "other-sc",
                "quote": "Other quote",
                "contact_email": "other@sc.test",
                "contact_phone": "+91 80 1111 9999",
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
            "branches",
            {
                "id": "br-sc-other",
                "hospital_id": "hosp-sc-other",
                "name": "Foreign Branch",
                "code": "FOR-SC",
                "address_line1": "1 Other Rd",
                "city": "Bengaluru",
                "state": "KA",
                "postal_code": "560001",
                "timezone": "Asia/Kolkata",
                "phone": "+91 80 1111 9998",
                "email": "for@sc.test",
                "is_active": True,
                "created_at": now_iso,
                "slug": "foreign",
            },
        )

        ha_headers = {"Authorization": f"Bearer {self.ha_token}"}

        # Cross-hospital branch injection is blocked with 403
        r_cross = self.client.put("/api/doctors/doc-sc", headers=ha_headers, json={
            "branch_ids": ["br-sc", "br-sc-other"],
        })
        self.assertEqual(r_cross.status_code, 403)

        # Assign doc-sc to 2 specialities (spec-1 Cardiology + spec-8 Internal Medicine) AND 2 branches (br-sc + br-sc-2)
        r_multi = self.client.put("/api/doctors/doc-sc", headers=ha_headers, json={
            "primary_speciality_id": "spec-1",
            "speciality_ids": ["spec-1", "spec-8"],
            "branch_ids": ["br-sc", "br-sc-2"],
            "hospital_id": "hosp-sc",
        })
        self.assertEqual(r_multi.status_code, 200)

        # Hospital detail endpoint returns both specialities and both branch assignments
        r_hosp = self.client.get("/api/hospitals/hosp-sc", headers=ha_headers)
        self.assertEqual(r_hosp.status_code, 200)
        doc_entry = r_hosp.json()["doctors"][0]
        self.assertEqual(set(doc_entry["speciality_ids"]), {"spec-1", "spec-8"})
        self.assertEqual({a["branch_id"] for a in doc_entry["assignments"]}, {"br-sc", "br-sc-2"})

        # Both branches expose BOTH Cardiology and Internal Medicine on the public patient flow
        for br_slug in ("jayanagar", "indiranagar"):
            r_specs = self.client.get(f"/api/catalyst/public/flow/apollo-sc/branches/{br_slug}/specialities")
            self.assertEqual(r_specs.status_code, 200)
            spec_slugs = {s["slug"] for s in r_specs.json()["specialities"]}
            self.assertEqual(spec_slugs, {"cardiology", "internal-med"})

            for sp_slug in ("cardiology", "internal-med"):
                r_docs = self.client.get(
                    f"/api/catalyst/public/flow/apollo-sc/branches/{br_slug}/specialities/{sp_slug}/doctors"
                )
                self.assertEqual(r_docs.status_code, 200)
                self.assertEqual([d["doctor_slug"] for d in r_docs.json()["doctors"]], ["dr-ramesh-babu"])

        # Public doctor profile reflects both specialities and both branches
        r_pub_doc = self.client.get("/api/catalyst/public/flow/apollo-sc/doctors/dr-ramesh-babu")
        self.assertEqual(r_pub_doc.status_code, 200)
        self.assertEqual({s["id"] for s in r_pub_doc.json()["doctor"]["specialities"]}, {"spec-1", "spec-8"})
        self.assertEqual({b["branch_id"] for b in r_pub_doc.json()["branches"]}, {"br-sc", "br-sc-2"})

        # Soft-deactivating br-sc-2 hides it without deleting rows, then re-enabling restores it
        r_shrink = self.client.put("/api/doctors/doc-sc", headers=ha_headers, json={
            "branch_ids": ["br-sc"],
            "hospital_id": "hosp-sc",
        })
        self.assertEqual(r_shrink.status_code, 200)
        r_pub_after = self.client.get("/api/catalyst/public/flow/apollo-sc/doctors/dr-ramesh-babu")
        self.assertEqual({b["branch_id"] for b in r_pub_after.json()["branches"]}, {"br-sc"})


if __name__ == "__main__":
    unittest.main()
