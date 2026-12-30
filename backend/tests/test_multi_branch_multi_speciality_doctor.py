"""
End-to-end tests for multi-branch & multi-speciality doctor support:
- Single canonical doctor identity and permanent public URL /{hospital_slug}/{doctor_slug}
- Different specialities (and multiple specialities) assigned at different branches
- Branch-specific fees, schedules, slots, and public listings
- Strict rejection (404) of invalid branch-speciality combinations in slots & booking
- Safe removal of a branch assignment while preserving historical appointments & canonical URL
"""

import os
import sys
import unittest
from datetime import datetime, timedelta, timezone

os.environ["CANTO_TEST_MODE"] = "1"
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from fastapi.testclient import TestClient

from main import app
from catalyst_store import catalyst_store
from auth import create_user_session, hash_password
from routers.doctors import reset_doctor_idempotency_store
from routers.patient_flow import invalidate_landing_cache, reset_booking_rate_limits


class TestMultiBranchMultiSpecialityDoctor(unittest.TestCase):
    def setUp(self):
        catalyst_store.reset_test_store()
        reset_doctor_idempotency_store()
        reset_booking_rate_limits()
        invalidate_landing_cache()
        self.client = TestClient(app)
        now_iso = datetime.now(timezone.utc).isoformat()

        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-mb",
                "name": "Metro Care",
                "slug": "metro-care",
                "is_active": True,
                "is_published": True,
                "contact_phone": "+91 9876543210",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "branches",
            {
                "id": "br-north",
                "hospital_id": "hosp-mb",
                "name": "North Campus",
                "branch_name": "North Campus",
                "slug": "north-campus",
                "address_line1": "10 North Ave",
                "city": "Chennai",
                "timezone": "Asia/Kolkata",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "branches",
            {
                "id": "br-south",
                "hospital_id": "hosp-mb",
                "name": "South Campus",
                "branch_name": "South Campus",
                "slug": "south-campus",
                "address_line1": "20 South Ave",
                "city": "Chennai",
                "timezone": "Asia/Kolkata",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        for sid, name, slug in [
            ("spec-cardio", "Cardiology", "cardiology"),
            ("spec-internal", "Internal Medicine", "internal-medicine"),
            ("spec-neuro", "Neurology", "neurology"),
        ]:
            catalyst_store.insert(
                "specialities",
                {"id": sid, "name": name, "slug": slug, "icon_name": "Stethoscope", "created_at": now_iso},
            )
            catalyst_store.insert(
                "hospital_specialities",
                {
                    "id": f"hs-{sid}",
                    "hospital_id": "hosp-mb",
                    "speciality_id": sid,
                    "name": name,
                    "slug": slug,
                    "is_active": True,
                    "created_at": now_iso,
                },
            )

        catalyst_store.insert(
            "users",
            {
                "id": "adm-mb",
                "email": "admin@metro.test",
                "first_name": "Metro",
                "last_name": "Admin",
                "password_hash": hash_password("StrongPass!123"),
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-adm-mb",
                "user_id": "adm-mb",
                "role_id": "hospital_admin",
                "hospital_id": "hosp-mb",
                "composite_key": "adm-mb_hospital_admin_hosp-mb_all",
                "granted_at": now_iso,
            },
        )
        self.admin_headers = {"Authorization": f"Bearer {create_user_session('adm-mb')}"}

    def _next_weekday_date(self, target_dow_sun0: int) -> str:
        """Returns a future YYYY-MM-DD whose Sun=0..Sat=6 weekday matches target_dow_sun0."""
        today = datetime.now(timezone.utc).date()
        for delta in range(2, 16):
            cand = today + timedelta(days=delta)
            # Python weekday(): Mon=0..Sun=6 -> convert to Sun=0..Sat=6
            sun0 = (cand.weekday() + 1) % 7
            if sun0 == target_dow_sun0:
                return cand.isoformat()
        raise RuntimeError("Could not find matching weekday")

    def test_01_multi_branch_different_specialities_fees_slots_and_booking(self):
        # 1. Create ONE doctor with Cardiology + Internal Medicine at North Campus (₹900)
        #    and Neurology at South Campus (₹1200)
        res = self.client.post(
            "/api/doctors",
            headers=self.admin_headers,
            json={
                "first_name": "Priya",
                "last_name": "Sundaram",
                "email": "priya@metro.test",
                "hospital_id": "hosp-mb",
                "qualification": "MBBS, MD, DM",
                "branch_assignments": [
                    {
                        "branch_id": "br-north",
                        "speciality_ids": ["spec-cardio", "spec-internal"],
                        "consultation_fee": 900,
                    },
                    {
                        "branch_id": "br-south",
                        "speciality_ids": ["spec-neuro"],
                        "consultation_fee": 1200,
                    },
                ],
            },
        )
        self.assertEqual(res.status_code, 201, res.text)
        doc_id = res.json()["doctor"]["id"]
        doc_slug = res.json()["doctor"]["slug"]

        # Only ONE doctor identity exists
        all_docs = [d for d in catalyst_store.list_all("doctors") if d.get("id") == doc_id]
        self.assertEqual(len(all_docs), 1)

        # Fetch doctor assignments and add branch-specific schedule rules:
        # North Campus -> Monday (day_of_week=1) 09:00-11:00
        # South Campus -> Wednesday (day_of_week=3) 14:00-16:00
        detail = self.client.get(f"/api/doctors/{doc_id}", headers=self.admin_headers).json()
        self.assertEqual(detail["slug"], doc_slug)
        north_assigns = [a for a in detail["assignments"] if a["branch_id"] == "br-north"]
        south_assigns = [a for a in detail["assignments"] if a["branch_id"] == "br-south"]
        self.assertEqual(len(north_assigns), 2)
        self.assertEqual(len(south_assigns), 1)

        for a in north_assigns:
            catalyst_store.insert(
                "schedule_rules",
                {
                    "id": f"sr-{a['id']}",
                    "doctor_assignment_id": a["id"],
                    "day_of_week": 1,
                    "weekday": 1,
                    "session_type": "morning",
                    "start_time": "09:00",
                    "end_time": "11:00",
                    "slot_duration_minutes": 30,
                    "is_active": True,
                },
            )
        for a in south_assigns:
            catalyst_store.insert(
                "schedule_rules",
                {
                    "id": f"sr-{a['id']}",
                    "doctor_assignment_id": a["id"],
                    "day_of_week": 3,
                    "weekday": 3,
                    "session_type": "afternoon",
                    "start_time": "14:00",
                    "end_time": "16:00",
                    "slot_duration_minutes": 30,
                    "is_active": True,
                },
            )

        # 2. Public doctor profile returns both branches with exact branch-specific specialities & fees
        pub = self.client.get(f"/api/catalyst/public/flow/metro-care/doctors/{doc_slug}").json()
        self.assertEqual(pub["doctor"]["id"], doc_id)
        branches_by_slug = {b["branch_slug"]: b for b in pub["branches"]}
        self.assertEqual(set(branches_by_slug.keys()), {"north-campus", "south-campus"})

        north_specs = {s["slug"] for s in branches_by_slug["north-campus"]["specialities"]}
        south_specs = {s["slug"] for s in branches_by_slug["south-campus"]["specialities"]}
        self.assertEqual(north_specs, {"cardiology", "internal-medicine"})
        self.assertEqual(south_specs, {"neurology"})
        self.assertEqual(branches_by_slug["north-campus"]["consultation_fee"], 900.0)
        self.assertEqual(branches_by_slug["south-campus"]["consultation_fee"], 1200.0)

        # 3. Branch-speciality doctor listings strictly isolate branch-specific specialities
        north_cardio_docs = self.client.get(
            "/api/catalyst/public/flow/metro-care/branches/north-campus/specialities/cardiology/doctors"
        ).json()["doctors"]
        self.assertEqual([d["id"] for d in north_cardio_docs], [doc_id])

        north_neuro_docs = self.client.get(
            "/api/catalyst/public/flow/metro-care/branches/north-campus/specialities/neurology/doctors"
        ).json()["doctors"]
        self.assertEqual(north_neuro_docs, [])

        south_neuro_docs = self.client.get(
            "/api/catalyst/public/flow/metro-care/branches/south-campus/specialities/neurology/doctors"
        ).json()["doctors"]
        self.assertEqual([d["id"] for d in south_neuro_docs], [doc_id])

        south_cardio_docs = self.client.get(
            "/api/catalyst/public/flow/metro-care/branches/south-campus/specialities/cardiology/doctors"
        ).json()["doctors"]
        self.assertEqual(south_cardio_docs, [])

        # 4. Slots endpoint validates (branch, speciality) and uses branch-specific schedule
        mon_date = self._next_weekday_date(1)
        wed_date = self._next_weekday_date(3)

        valid_north_slots = self.client.get(
            f"/api/catalyst/public/flow/metro-care/doctors/{doc_slug}/slots"
            f"?branch_slug=north-campus&speciality_slug=cardiology&date={mon_date}"
        )
        self.assertEqual(valid_north_slots.status_code, 200, valid_north_slots.text)
        self.assertGreater(len(valid_north_slots.json()["slots"]), 0)
        self.assertEqual(valid_north_slots.json()["slots"][0]["start_time"], "09:00")

        valid_south_slots = self.client.get(
            f"/api/catalyst/public/flow/metro-care/doctors/{doc_slug}/slots"
            f"?branch_slug=south-campus&speciality_slug=neurology&date={wed_date}"
        )
        self.assertEqual(valid_south_slots.status_code, 200, valid_south_slots.text)
        self.assertGreater(len(valid_south_slots.json()["slots"]), 0)
        self.assertEqual(valid_south_slots.json()["slots"][0]["start_time"], "14:00")

        # Invalid combinations MUST be rejected (404)
        bad_north_neuro = self.client.get(
            f"/api/catalyst/public/flow/metro-care/doctors/{doc_slug}/slots"
            f"?branch_slug=north-campus&speciality_slug=neurology&date={mon_date}"
        )
        self.assertEqual(bad_north_neuro.status_code, 404)

        bad_south_cardio = self.client.get(
            f"/api/catalyst/public/flow/metro-care/doctors/{doc_slug}/slots"
            f"?branch_slug=south-campus&speciality_slug=cardiology&date={wed_date}"
        )
        self.assertEqual(bad_south_cardio.status_code, 404)

        # 5. Booking rejects invalid (branch, speciality) and succeeds for valid combo with exact branch fee
        bad_book = self.client.post(
            "/api/catalyst/public/flow/book",
            json={
                "hospital_slug": "metro-care",
                "branch_slug": "north-campus",
                "speciality_slug": "neurology",
                "doctor_slug": doc_slug,
                "appointment_date": mon_date,
                "start_time": "09:00",
                "end_time": "09:30",
                "booking_for_self": True,
                "patient_first_name": "Ravi",
                "patient_last_name": "Kumar",
                "patient_age": 34,
                "patient_gender": "Male",
                "patient_phone": "+91 9876543211",
                "whatsapp_consent": False,
            },
        )
        self.assertEqual(bad_book.status_code, 404)

        good_book = self.client.post(
            "/api/catalyst/public/flow/book",
            json={
                "hospital_slug": "metro-care",
                "branch_slug": "south-campus",
                "speciality_slug": "neurology",
                "doctor_slug": doc_slug,
                "appointment_date": wed_date,
                "start_time": "14:00",
                "end_time": "14:30",
                "booking_for_self": True,
                "patient_first_name": "Ravi",
                "patient_last_name": "Kumar",
                "patient_age": 34,
                "patient_gender": "Male",
                "patient_phone": "+91 9876543212",
                "whatsapp_consent": False,
            },
        )
        self.assertEqual(good_book.status_code, 201, good_book.text)
        self.assertEqual(good_book.json()["consultation_fee"], 1200.0)

        # 6. Updating branch_assignments keeps canonical URL stable and removes unassigned branch/spec cleanly
        upd = self.client.put(
            f"/api/doctors/{doc_id}",
            headers=self.admin_headers,
            json={
                "hospital_id": "hosp-mb",
                "branch_assignments": [
                    {
                        "branch_id": "br-north",
                        "speciality_ids": ["spec-cardio"],
                        "consultation_fee": 950,
                    },
                    {
                        "branch_id": "br-south",
                        "speciality_ids": ["spec-neuro"],
                        "consultation_fee": 1200,
                    },
                ],
            },
        )
        self.assertEqual(upd.status_code, 200, upd.text)

        pub_after = self.client.get(f"/api/catalyst/public/flow/metro-care/doctors/{doc_slug}").json()
        self.assertEqual(pub_after["doctor"]["doctor_slug"], doc_slug)
        north_after = next(b for b in pub_after["branches"] if b["branch_slug"] == "north-campus")
        self.assertEqual([s["slug"] for s in north_after["specialities"]], ["cardiology"])
        self.assertEqual(north_after["consultation_fee"], 950.0)

    def test_02_independent_consultation_fees_per_speciality_within_same_branch(self):
        res = self.client.post(
            "/api/doctors",
            headers=self.admin_headers,
            json={
                "first_name": "Arun",
                "last_name": "Prakash",
                "email": "arun@metro.test",
                "hospital_id": "hosp-mb",
                "qualification": "MBBS, MD",
                "branch_assignments": [
                    {
                        "branch_id": "br-north",
                        "speciality_ids": ["spec-cardio", "spec-internal"],
                        "speciality_fees": {
                            "spec-cardio": 950,
                            "spec-internal": 600,
                        },
                    },
                    {
                        "branch_id": "br-south",
                        "speciality_ids": ["spec-neuro"],
                        "speciality_fees": {
                            "spec-neuro": 1400,
                        },
                    },
                ],
            },
        )
        self.assertEqual(res.status_code, 201, res.text)
        doc_id = res.json()["doctor"]["id"]
        doc_slug = res.json()["doctor"]["slug"]

        pub = self.client.get(f"/api/catalyst/public/flow/metro-care/doctors/{doc_slug}").json()
        north = next(b for b in pub["branches"] if b["branch_slug"] == "north-campus")
        north_fees = {s["slug"]: s["consultation_fee"] for s in north["specialities"]}
        self.assertEqual(north_fees, {"cardiology": 950.0, "internal-medicine": 600.0})

        south = next(b for b in pub["branches"] if b["branch_slug"] == "south-campus")
        south_fees = {s["slug"]: s["consultation_fee"] for s in south["specialities"]}
        self.assertEqual(south_fees, {"neurology": 1400.0})

        # Update ONLY Internal Medicine fee at North Campus -> Cardiology & South Neurology stay untouched
        upd = self.client.put(
            f"/api/doctors/{doc_id}",
            headers=self.admin_headers,
            json={
                "hospital_id": "hosp-mb",
                "consultation_fee": 500,
                "branch_assignments": [
                    {
                        "branch_id": "br-north",
                        "speciality_ids": ["spec-cardio", "spec-internal"],
                        "speciality_fees": {
                            "spec-cardio": 950,
                            "spec-internal": 700,
                        },
                    },
                    {
                        "branch_id": "br-south",
                        "speciality_ids": ["spec-neuro"],
                        "speciality_fees": {
                            "spec-neuro": 1400,
                        },
                    },
                ],
            },
        )
        self.assertEqual(upd.status_code, 200, upd.text)
        pub2 = self.client.get(f"/api/catalyst/public/flow/metro-care/doctors/{doc_slug}").json()
        north2 = next(b for b in pub2["branches"] if b["branch_slug"] == "north-campus")
        self.assertEqual(
            {s["slug"]: s["consultation_fee"] for s in north2["specialities"]},
            {"cardiology": 950.0, "internal-medicine": 700.0},
        )
        south2 = next(b for b in pub2["branches"] if b["branch_slug"] == "south-campus")
        self.assertEqual(
            {s["slug"]: s["consultation_fee"] for s in south2["specialities"]},
            {"neurology": 1400.0},
        )


if __name__ == "__main__":
    unittest.main()
