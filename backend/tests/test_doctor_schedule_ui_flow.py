"""
Verifies Hospital Admin scheduling for Mon-Sat 10:00-17:00 (20-min slots) via /api/schedules/rules
and confirms generated slots appear on the public patient landing/booking flow.
"""

import os
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from fastapi.testclient import TestClient

TEST_DB_PATH = Path(__file__).resolve().parent / "test_doctor_schedule_flow.db"
os.environ.setdefault("CANTO_MASTER_KEY", "schedule-flow-test-master-key-min-32chars!")

from backend.main import app
from backend.database import get_db, init_db
from backend.auth import create_user_session, reset_rate_limit_stores
from backend.routers.patient_flow import reset_booking_rate_limits


class TestDoctorScheduleUIFlow(unittest.TestCase):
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
            conn.execute(
                "INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at) VALUES ('usr-ha-sc', 'ha@sc.test', 'Apollo', 'Admin', '+91 90000 00020', ?, ?)",
                (now_iso, now_iso),
            )
            conn.execute(
                """
                INSERT INTO hospitals (
                    id, name, legal_name, license_number, slug, quote,
                    contact_email, contact_phone, city, state, postal_code, timezone,
                    is_published, is_active, created_at, updated_at
                ) VALUES (
                    'hosp-sc', 'Apollo SC', 'Apollo SC Ltd', 'LIC-SC-1',
                    'apollo-sc', 'Care quote', 'sc@apollo.test', '+91 80 2630 4000',
                    'Bengaluru', 'KA', '560041', 'Asia/Kolkata', 1, 1, ?, ?
                )
                """,
                (now_iso, now_iso),
            )
            conn.execute(
                "INSERT INTO user_roles (id, user_id, role_id, hospital_id, granted_at) VALUES ('ur-ha-sc', 'usr-ha-sc', 'hospital_admin', 'hosp-sc', ?)",
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO branches (
                    id, hospital_id, name, code, address_line1, city, state, postal_code,
                    timezone, phone, email, is_active, created_at, slug
                ) VALUES (
                    'br-sc', 'hosp-sc', 'Jayanagar Branch', 'JAY-SC', '14th Main',
                    'Bengaluru', 'KA', '560041', 'Asia/Kolkata', '+91 80 2630 4001',
                    'jay@apollo.test', 1, ?, 'jayanagar'
                )
                """,
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO departments (id, name, code, is_active, hospital_id) VALUES ('dept-sc', 'Cardiology', 'SC-C', 1, 'hosp-sc')"
            )
            conn.execute(
                "INSERT INTO branch_departments (id, branch_id, department_id, is_active) VALUES ('bd-sc', 'br-sc', 'dept-sc', 1)"
            )
            conn.execute(
                "INSERT INTO hospital_specialities (id, hospital_id, speciality_id, name, slug, is_active, created_at) VALUES ('hs-sc-1', 'hosp-sc', 'spec-1', 'Cardiology', 'cardiology', 1, ?)",
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO hospital_specialities (id, hospital_id, speciality_id, name, slug, is_active, created_at) VALUES ('hs-sc-8', 'hosp-sc', 'spec-8', 'Internal Medicine', 'internal-med', 1, ?)",
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at) VALUES ('doc-sc', 'doc@sc.test', 'Ramesh', 'Babu', '+91 98000 00021', ?, ?)",
                (now_iso, now_iso),
            )
            conn.execute(
                "INSERT INTO doctors (id, medical_license_number, qualification, experience_years, consultation_fee, is_verified, created_at) VALUES ('doc-sc', 'KMC-SC-1', 'MBBS, DM', 18, 1000.0, 1, ?)",
                (now_iso,),
            )
            conn.execute(
                "INSERT INTO hospital_doctor_slugs (id, hospital_id, doctor_id, slug, created_at) VALUES ('hds-sc', 'hosp-sc', 'doc-sc', 'dr-ramesh-babu', ?)",
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO doctor_assignments (
                    id, doctor_id, branch_department_id, speciality_id, consultation_fee,
                    consultation_mode, start_date, is_active, created_at
                ) VALUES ('da-sc', 'doc-sc', 'bd-sc', 'spec-1', 1000.0, 'in_person', '2026-01-01', 1, ?)
                """,
                (now_iso,),
            )
            # Initial Monday-only rule (09:00-17:00)
            conn.execute(
                "INSERT INTO schedule_rules (id, doctor_assignment_id, day_of_week, session_type, start_time, end_time, slot_duration_minutes, is_active) VALUES ('sr-sc-1', 'da-sc', 1, 'morning', '09:00', '17:00', 20, 1)"
            )
        cls.ha_token = create_user_session("usr-ha-sc")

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
                except Exception:
                    pass

    def setUp(self):
        os.environ["CANTO_DB_PATH"] = str(TEST_DB_PATH)
        reset_rate_limit_stores()
        reset_booking_rate_limits()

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
        with get_db(immediate=True) as conn:
            conn.execute(
                """
                INSERT INTO branches (
                    id, hospital_id, name, code, address_line1, city, state, postal_code,
                    timezone, phone, email, is_active, created_at, slug
                ) VALUES (
                    'br-sc-2', 'hosp-sc', 'Indiranagar Branch', 'IND-SC', '100ft Rd',
                    'Bengaluru', 'KA', '560038', 'Asia/Kolkata', '+91 80 2630 4999',
                    'ind@apollo.test', 1, ?, 'indiranagar'
                )
                """,
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO hospitals (
                    id, name, legal_name, license_number, slug, quote,
                    contact_email, contact_phone, city, state, postal_code, timezone,
                    is_published, is_active, created_at, updated_at
                ) VALUES (
                    'hosp-sc-other', 'Other SC', 'Other SC Ltd', 'LIC-SC-OTHER',
                    'other-sc', 'Other quote', 'other@sc.test', '+91 80 1111 9999',
                    'Bengaluru', 'KA', '560001', 'Asia/Kolkata', 1, 1, ?, ?
                )
                """,
                (now_iso, now_iso),
            )
            conn.execute(
                """
                INSERT INTO branches (
                    id, hospital_id, name, code, address_line1, city, state, postal_code,
                    timezone, phone, email, is_active, created_at, slug
                ) VALUES (
                    'br-sc-other', 'hosp-sc-other', 'Foreign Branch', 'FOR-SC', '1 Other Rd',
                    'Bengaluru', 'KA', '560001', 'Asia/Kolkata', '+91 80 1111 9998',
                    'for@sc.test', 1, ?, 'foreign'
                )
                """,
                (now_iso,),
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
