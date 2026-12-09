"""
CANTO Health Tech — Per-Hospital Speciality Sync & Invariant Verification Suite
Covers all 7 server-side rules + cross-tenant isolation + Catalyst schema/service parity:
1. Per-hospital existence in `hospital_specialities`, trimmed case-insensitive uniqueness, ID-based relations.
2. Doctor primary & additional speciality hospital ownership + primary-in-selected invariant (all endpoints).
3. Strict cross-tenant isolation (Hospital A can never read/modify Hospital B's specialities).
4. Patient flow & landing page derive branch specialities ONLY from active hospital_specialities with >= 1 active doctor.
5. Rename propagation everywhere (Specialities, Doctors, Patient flow, Landing, Appointments history) without breaking relations.
6. Deactivate/delete guards (block on primary or future bookings; offer removal on additional-only; past appointments keep deactivated name).
7. Two-way assignment sync (Specialities page <-> Doctor Edit) including removal in both directions.
8. Catalyst schema mirror (`hospital_specialities`, `appointments.speciality_id`) & code-level enforcement.
"""

import os
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "spec-sync-test-master-key-min-32-chars!!")

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
for _p in (str(BACKEND_DIR), str(ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from fastapi.testclient import TestClient

from auth import create_user_session, hash_password, reset_rate_limit_stores
from catalyst_schema import TABLES_TOPOLOGICAL_ORDER, CATALYST_TABLE_SCHEMAS
from catalyst_store import catalyst_store
from catalyst_stratus import catalyst_stratus
from main import app
from routers.patient_flow import reset_booking_rate_limits


class TestPerHospitalSpecialitySync(unittest.TestCase):
    def setUp(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)
        catalyst_store.reset_test_store()
        catalyst_stratus.reset_test_stratus()
        reset_rate_limit_stores()
        reset_booking_rate_limits()

        now_iso = datetime.now(timezone.utc).isoformat()
        pw_hash = hash_password("SpecSyncPass@2026", email="admin@sync.test")

        for rid, desc in (
            ("super_admin", "Platform Super Administrator"),
            ("hospital_admin", "Hospital Administrator"),
            ("branch_admin", "Branch Administrator"),
            ("doctor", "Medical Doctor"),
            ("patient", "Patient"),
        ):
            catalyst_store.insert("roles", {"id": rid, "role_name": rid.replace("_", " ").title(), "description": desc})

        # Unconfigured global catalog speciality (never added to Hospital A's hospital_specialities)
        catalyst_store.insert(
            "specialities",
            {
                "id": "spec-6",
                "name": "Mental Health",
                "slug": "mental-health",
                "description": "Global catalog speciality",
                "icon_name": "Brain",
                "is_active": True,
            },
        )

        # Hospital A (two branches) & Hospital B (one branch) — brand new, 0 hospital_specialities!
        for hid, name, slug, lic in (
            ("hosp-sync-a", "Alpha Hospital", "alpha-sync", "LIC-SYNC-A"),
            ("hosp-sync-b", "Beta Hospital", "beta-sync", "LIC-SYNC-B"),
        ):
            catalyst_store.insert(
                "hospitals",
                {
                    "id": hid,
                    "name": name,
                    "legal_name": f"{name} Pvt Ltd",
                    "license_number": lic,
                    "slug": slug,
                    "quote": f"Quality care at {name}",
                    "about": f"About {name}",
                    "contact_email": f"admin@{slug}.test",
                    "contact_phone": "+91 80 4000 1000",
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

        # Branches
        for bid, hid, bname, bcode, bslug in (
            ("br-sync-a1", "hosp-sync-a", "Alpha Central", "ALP-C", "alpha-central"),
            ("br-sync-a2", "hosp-sync-a", "Alpha East", "ALP-E", "alpha-east"),
            ("br-sync-b1", "hosp-sync-b", "Beta Main", "BET-M", "beta-main"),
        ):
            catalyst_store.insert(
                "branches",
                {
                    "id": bid,
                    "hospital_id": hid,
                    "name": bname,
                    "slug": bslug,
                    "code": bcode,
                    "address_line1": "10 Main Rd",
                    "city": "Bengaluru",
                    "state": "KA",
                    "postal_code": "560001",
                    "timezone": "Asia/Kolkata",
                    "phone": "+91 80 4000 1001",
                    "email": "br@sync.test",
                    "is_active": True,
                    "created_at": now_iso,
                },
            )
            dept_id = f"dept-{bid}"
            catalyst_store.insert(
                "departments",
                {
                    "id": dept_id,
                    "hospital_id": hid,
                    "name": f"{bname} OPD",
                    "code": f"OPD-{bcode}",
                    "is_active": True,
                },
            )
            catalyst_store.insert(
                "branch_departments",
                {
                    "id": f"bd-{bid}",
                    "branch_id": bid,
                    "department_id": dept_id,
                    "is_active": True,
                },
            )

        # Users & Roles: Super Admin, Hospital A Admin, Hospital B Admin, Doctor A1, Doctor A2, Doctor B1
        users = [
            ("usr-sa", "sa@sync.test", "Super", "Admin", "super_admin", None, None),
            ("usr-ha-a", "admin.a@sync.test", "Alpha", "Admin", "hospital_admin", "hosp-sync-a", None),
            ("usr-ha-b", "admin.b@sync.test", "Beta", "Admin", "hospital_admin", "hosp-sync-b", None),
            ("doc-sync-a1", "dr.a1@sync.test", "Asha", "Menon", "doctor", "hosp-sync-a", "br-sync-a1"),
            ("doc-sync-a2", "dr.a2@sync.test", "Vikram", "Rao", "doctor", "hosp-sync-a", "br-sync-a1"),
            ("doc-sync-b1", "dr.b1@sync.test", "Neha", "Kulkarni", "doctor", "hosp-sync-b", "br-sync-b1"),
        ]
        for uid, email, fn, ln, role, hid, bid in users:
            catalyst_store.insert(
                "users",
                {
                    "id": uid,
                    "role_id": role,
                    "email": email,
                    "first_name": fn,
                    "last_name": ln,
                    "phone": "+91 98000 00001",
                    "password_hash": pw_hash,
                    "is_active": True,
                    "created_at": now_iso,
                    "updated_at": now_iso,
                },
            )
            catalyst_store.insert(
                "user_roles",
                {
                    "id": f"ur-{uid}",
                    "user_id": uid,
                    "role_id": role,
                    "hospital_id": hid,
                    "branch_id": bid,
                    "granted_at": now_iso,
                },
            )

        # Doctors, slugs, assignments (with NULL speciality_id initially) & schedule rules
        for did, hid, bid, lic, slug in (
            ("doc-sync-a1", "hosp-sync-a", "br-sync-a1", "KMC-SYNC-A1", "dr-asha-menon"),
            ("doc-sync-a2", "hosp-sync-a", "br-sync-a1", "KMC-SYNC-A2", "dr-vikram-rao"),
            ("doc-sync-b1", "hosp-sync-b", "br-sync-b1", "KMC-SYNC-B1", "dr-neha-kulkarni"),
        ):
            catalyst_store.insert(
                "doctors",
                {
                    "id": did,
                    "user_id": did,
                    "medical_license_number": lic,
                    "qualification": "MBBS, MD",
                    "experience_years": 10,
                    "bio": "Clinical specialist",
                    "consultation_fee": 800.0,
                    "is_verified": True,
                    "created_at": now_iso,
                    "hospital_id": hid,
                },
            )
            catalyst_store.insert(
                "hospital_doctor_slugs",
                {
                    "id": f"hds-{did}",
                    "hospital_id": hid,
                    "doctor_id": did,
                    "slug": slug,
                    "created_at": now_iso,
                },
            )
            da_id = f"da-{did}"
            catalyst_store.insert(
                "doctor_assignments",
                {
                    "id": da_id,
                    "doctor_id": did,
                    "branch_department_id": f"bd-{bid}",
                    "speciality_id": None,
                    "consultation_fee": 800.0,
                    "consultation_mode": "in_person",
                    "start_date": "2026-01-01",
                    "is_active": True,
                    "created_at": now_iso,
                },
            )
            for dow in range(7):
                catalyst_store.insert(
                    "schedule_rules",
                    {
                        "id": f"sr-{did}-{dow}",
                        "doctor_assignment_id": da_id,
                        "day_of_week": dow,
                        "session_type": "morning",
                        "start_time": "09:00",
                        "end_time": "17:00",
                        "slot_duration_minutes": 20,
                        "is_active": True,
                    },
                )

        self.sa_headers = {"Authorization": f"Bearer {create_user_session('usr-sa')}"}
        self.ha_a_headers = {"Authorization": f"Bearer {create_user_session('usr-ha-a')}"}
        self.ha_b_headers = {"Authorization": f"Bearer {create_user_session('usr-ha-b')}"}
        self.doc_a1_headers = {"Authorization": f"Bearer {create_user_session('doc-sync-a1')}"}
        self.client = TestClient(app)

    def _add_spec(self, headers, hospital_id: str, name: str, doctor_ids=None):
        payload = {"name": name, "description": f"{name} services", "icon_name": "Heart", "is_active": True}
        if doctor_ids is not None:
            payload["doctor_ids"] = doctor_ids
        return self.client.post(f"/api/hospitals/{hospital_id}/specialities", headers=headers, json=payload)

    def test_01_per_hospital_existence_and_case_insensitive_trimmed_uniqueness(self):
        """Rule 1: Fresh hospital has 0 specialities; ENT and ' ent ' collide per hospital, not across hospitals."""
        # Brand new hospital has 0 specialities across all endpoints (no global catalog leak)
        r_list = self.client.get("/api/hospitals/hosp-sync-a/specialities", headers=self.ha_a_headers)
        self.assertEqual(r_list.status_code, 200)
        self.assertEqual(r_list.json()["specialities"], [])

        r_scoped = self.client.get("/api/specialities", headers=self.ha_a_headers)
        self.assertEqual(r_scoped.status_code, 200)
        self.assertEqual(r_scoped.json(), [])

        # Add ENT in Hospital A
        r_ent = self._add_spec(self.ha_a_headers, "hosp-sync-a", "ENT")
        self.assertEqual(r_ent.status_code, 201)
        ent_a_id = r_ent.json()["speciality"]["id"]

        # Duplicate trimmed/case-insensitive variants in Hospital A -> 409
        for dup_name in ("ent", "  ENT  ", "Ent"):
            r_dup = self._add_spec(self.ha_a_headers, "hosp-sync-a", dup_name)
            self.assertEqual(r_dup.status_code, 409, f"Expected 409 for duplicate '{dup_name}'")

        # Blank/whitespace-only name -> 422
        r_blank = self._add_spec(self.ha_a_headers, "hosp-sync-a", "   ")
        self.assertEqual(r_blank.status_code, 422)

        # Hospital B can independently add its own 'ENT'
        r_ent_b = self._add_spec(self.ha_b_headers, "hosp-sync-b", "ENT")
        self.assertEqual(r_ent_b.status_code, 201)

        # Hospital A still sees only 1 speciality and Hospital B sees only its 1 speciality
        self.assertEqual(len(self.client.get("/api/hospitals/hosp-sync-a/specialities", headers=self.ha_a_headers).json()["specialities"]), 1)
        self.assertEqual(len(self.client.get("/api/hospitals/hosp-sync-b/specialities", headers=self.ha_b_headers).json()["specialities"]), 1)

        # Rename collision inside Hospital A ('Cardiology' -> ' ent ') -> 409
        r_card = self._add_spec(self.ha_a_headers, "hosp-sync-a", "Cardiology")
        self.assertEqual(r_card.status_code, 201)
        card_a_id = r_card.json()["speciality"]["id"]
        r_ren_dup = self.client.put(
            f"/api/hospitals/hosp-sync-a/specialities/{card_a_id}",
            headers=self.ha_a_headers,
            json={"name": "  ent  ", "is_active": True},
        )
        self.assertEqual(r_ren_dup.status_code, 409)
        self.assertNotEqual(ent_a_id, card_a_id)

    def test_02_doctor_speciality_hospital_ownership_and_primary_invariant_all_endpoints(self):
        """Rule 2: Reject foreign-hospital (403), global/unconfigured (422), and primary-not-in-selected (422) everywhere."""
        r_a1 = self._add_spec(self.ha_a_headers, "hosp-sync-a", "Cardiology")
        r_a2 = self._add_spec(self.ha_a_headers, "hosp-sync-a", "Neurology")
        r_b1 = self._add_spec(self.ha_b_headers, "hosp-sync-b", "Beta Oncology")
        spec_a1 = r_a1.json()["speciality"]["id"]
        spec_a2 = r_a2.json()["speciality"]["id"]
        spec_b1 = r_b1.json()["speciality"]["id"]
        hs_b1 = r_b1.json()["speciality"]["hospital_speciality_id"]

        # 1. PUT /api/doctors/{id} — Hospital Admin edit
        # Cross-hospital speciality -> 403
        self.assertEqual(
            self.client.put("/api/doctors/doc-sync-a1", headers=self.ha_a_headers, json={
                "primary_speciality_id": spec_a1,
                "speciality_ids": [spec_a1, spec_b1],
            }).status_code,
            403,
        )
        # Cross-hospital hospital_speciality_id -> 403
        self.assertEqual(
            self.client.put("/api/doctors/doc-sync-a1", headers=self.ha_a_headers, json={
                "primary_speciality_id": hs_b1,
                "speciality_ids": [hs_b1],
            }).status_code,
            403,
        )
        # Unconfigured global catalog speciality (spec-6 Mental Health never added to Hospital A) -> 422
        self.assertEqual(
            self.client.put("/api/doctors/doc-sync-a1", headers=self.ha_a_headers, json={
                "primary_speciality_id": "spec-6",
                "speciality_ids": ["spec-6"],
            }).status_code,
            422,
        )
        # Primary speciality NOT in selected speciality_ids -> 422
        self.assertEqual(
            self.client.put("/api/doctors/doc-sync-a1", headers=self.ha_a_headers, json={
                "primary_speciality_id": spec_a2,
                "speciality_ids": [spec_a1],
            }).status_code,
            422,
        )

        # 2. PUT /api/doctors/{id} — Doctor self-edit
        self.assertEqual(
            self.client.put("/api/doctors/doc-sync-a1", headers=self.doc_a1_headers, json={
                "primary_speciality_id": spec_b1,
                "speciality_ids": [spec_b1],
            }).status_code,
            403,
        )
        self.assertEqual(
            self.client.put("/api/doctors/doc-sync-a1", headers=self.doc_a1_headers, json={
                "primary_speciality_id": "spec-6",
                "speciality_ids": ["spec-6"],
            }).status_code,
            422,
        )
        self.assertEqual(
            self.client.put("/api/doctors/doc-sync-a1", headers=self.doc_a1_headers, json={
                "primary_speciality_id": spec_a2,
                "speciality_ids": [spec_a1],
            }).status_code,
            422,
        )
        # Valid self-edit succeeds
        self.assertEqual(
            self.client.put("/api/doctors/doc-sync-a1", headers=self.doc_a1_headers, json={
                "primary_speciality_id": spec_a1,
                "speciality_ids": [spec_a1, spec_a2],
            }).status_code,
            200,
        )

        # 3. POST /api/doctors (Doctor registration / onboarding)
        base_doc = {
            "first_name": "Kiran",
            "last_name": "Das",
            "email": "kiran.das@sync.test",
            "medical_license_number": "KMC-SYNC-NEW1",
            "qualification": "MBBS, MD",
            "experience_years": 6,
            "consultation_fee": 750,
            "hospital_id": "hosp-sync-a",
            "branch_id": "br-sync-a1",
        }
        self.assertEqual(
            self.client.post("/api/doctors", headers=self.ha_a_headers, json={**base_doc, "speciality_ids": [spec_b1]}).status_code,
            403,
        )
        self.assertEqual(
            self.client.post("/api/doctors", headers=self.ha_a_headers, json={**base_doc, "speciality_ids": ["spec-6"]}).status_code,
            422,
        )
        self.assertEqual(
            self.client.post("/api/doctors", headers=self.ha_a_headers, json={
                **base_doc,
                "primary_speciality_id": spec_a2,
                "speciality_ids": [spec_a1],
            }).status_code,
            422,
        )
        self.assertEqual(
            self.client.post("/api/doctors", headers=self.ha_a_headers, json={
                **base_doc,
                "primary_speciality_id": spec_a1,
                "speciality_ids": [spec_a1, spec_a2],
            }).status_code,
            201,
        )

        # 4. PATCH /api/assignments/{id}
        self.assertEqual(
            self.client.patch("/api/assignments/da-doc-sync-a1", headers=self.ha_a_headers, json={"speciality_id": spec_b1}).status_code,
            403,
        )
        self.assertEqual(
            self.client.patch("/api/assignments/da-doc-sync-a1", headers=self.ha_a_headers, json={"speciality_id": "spec-6"}).status_code,
            422,
        )

        # 5. Specialities page cannot assign a doctor from another hospital -> 403
        self.assertEqual(
            self.client.put(f"/api/hospitals/hosp-sync-a/specialities/{spec_a1}", headers=self.ha_a_headers, json={
                "name": "Cardiology",
                "doctor_ids": ["doc-sync-b1"],
            }).status_code,
            403,
        )

    def test_03_cross_tenant_isolation(self):
        """Rule 3: Hospital A can never read, create, rename, deactivate, or delete Hospital B's specialities."""
        r_b = self._add_spec(self.ha_b_headers, "hosp-sync-b", "Beta Neurology")
        self.assertEqual(r_b.status_code, 201)
        spec_b = r_b.json()["speciality"]["id"]
        hs_b = r_b.json()["speciality"]["hospital_speciality_id"]

        # Hospital A reading Hospital B's specialities -> 403
        self.assertEqual(self.client.get("/api/hospitals/hosp-sync-b/specialities", headers=self.ha_a_headers).status_code, 403)
        self.assertEqual(self.client.get("/api/specialities?hospital_id=hosp-sync-b", headers=self.ha_a_headers).status_code, 403)

        # Hospital A creating/updating/deleting in Hospital B -> 403
        self.assertEqual(self._add_spec(self.ha_a_headers, "hosp-sync-b", "Injected").status_code, 403)
        self.assertEqual(
            self.client.put(f"/api/hospitals/hosp-sync-b/specialities/{spec_b}", headers=self.ha_a_headers, json={"name": "Hacked"}).status_code,
            403,
        )
        self.assertEqual(
            self.client.delete(f"/api/hospitals/hosp-sync-b/specialities/{spec_b}", headers=self.ha_a_headers).status_code,
            403,
        )

        # Hospital A passing Hospital B's speciality ID against Hospital A's own URL -> 403
        self.assertEqual(
            self.client.put(f"/api/hospitals/hosp-sync-a/specialities/{hs_b}", headers=self.ha_a_headers, json={"name": "Stolen"}).status_code,
            403,
        )
        self.assertEqual(
            self.client.delete(f"/api/hospitals/hosp-sync-a/specialities/{spec_b}", headers=self.ha_a_headers).status_code,
            403,
        )

    def test_04_patient_flow_and_landing_page_branch_specialities_strictly_per_branch(self):
        """Rule 4: Only active hospital_specialities with >=1 active doctor at that branch appear; no global catalog."""
        r_card = self._add_spec(self.ha_a_headers, "hosp-sync-a", "Cardiology", doctor_ids=["doc-sync-a1"])
        r_empty = self._add_spec(self.ha_a_headers, "hosp-sync-a", "Empty Speciality", doctor_ids=[])
        self.assertEqual(r_card.status_code, 201)
        self.assertEqual(r_empty.status_code, 201)

        # Branch 1 (where doc-sync-a1 is assigned) shows ONLY Cardiology — never Empty Speciality or global items
        r_b1 = self.client.get("/api/catalyst/public/flow/alpha-sync/branches/alpha-central/specialities")
        self.assertEqual(r_b1.status_code, 200)
        self.assertEqual([s["name"] for s in r_b1.json()["specialities"]], ["Cardiology"])

        # Branch 2 (no doctors assigned) shows []
        r_b2 = self.client.get("/api/catalyst/public/flow/alpha-sync/branches/alpha-east/specialities")
        self.assertEqual(r_b2.status_code, 200)
        self.assertEqual(r_b2.json()["specialities"], [])

        # Landing page payload includes per-branch active specialities derived strictly from hospital_specialities
        r_land = self.client.get("/api/catalyst/public/flow/alpha-sync")
        self.assertEqual(r_land.status_code, 200)
        branches_by_id = {b["id"]: b for b in r_land.json()["branches"]}
        self.assertEqual([s["name"] for s in branches_by_id["br-sync-a1"]["specialities"]], ["Cardiology"])
        self.assertEqual(branches_by_id["br-sync-a1"]["speciality_count"], 1)
        self.assertEqual(branches_by_id["br-sync-a2"]["specialities"], [])
        self.assertEqual(branches_by_id["br-sync-a2"]["speciality_count"], 0)

    def test_05_rename_propagates_everywhere_without_breaking_relations_or_affecting_other_hospitals(self):
        """Rule 5: Renaming updates cards, doctor profiles, patient flow, landing page, and appointments history."""
        r_a = self._add_spec(self.ha_a_headers, "hosp-sync-a", "Cardiology", doctor_ids=["doc-sync-a1"])
        r_b = self._add_spec(self.ha_b_headers, "hosp-sync-b", "Cardiology", doctor_ids=["doc-sync-b1"])
        spec_a = r_a.json()["speciality"]["id"]
        spec_b = r_b.json()["speciality"]["id"]

        # Book an appointment under 'cardiology' at Hospital A
        future_date = (datetime.now(timezone.utc).date() + timedelta(days=3)).isoformat()
        r_book = self.client.post("/api/catalyst/public/flow/book", json={
            "hospital_slug": "alpha-sync",
            "branch_slug": "alpha-central",
            "speciality_slug": "cardiology",
            "doctor_slug": "dr-asha-menon",
            "appointment_date": future_date,
            "start_time": "10:00",
            "end_time": "10:20",
            "patient_first_name": "Rohan",
            "patient_last_name": "Sharma",
            "patient_age": 34,
            "patient_gender": "Male",
            "patient_phone": "9876543210",
            "patient_notes": "Routine heart checkup",
        })
        self.assertEqual(r_book.status_code, 201, r_book.text)
        appt_id = r_book.json()["appointment_id"]

        # Rename Hospital A's Cardiology -> 'Heart & Vascular Care'
        r_ren = self.client.put(
            f"/api/hospitals/hosp-sync-a/specialities/{spec_a}",
            headers=self.ha_a_headers,
            json={"name": "Heart & Vascular Care", "is_active": True, "doctor_ids": ["doc-sync-a1"]},
        )
        self.assertEqual(r_ren.status_code, 200, r_ren.text)
        self.assertEqual(r_ren.json()["speciality"]["name"], "Heart & Vascular Care")
        new_slug = r_ren.json()["speciality"]["slug"]

        # 1. Specialities cards
        specs_a = self.client.get("/api/hospitals/hosp-sync-a/specialities", headers=self.ha_a_headers).json()["specialities"]
        self.assertEqual(specs_a[0]["name"], "Heart & Vascular Care")

        # 2. Hospital dashboard doctor cards
        hosp_a = self.client.get("/api/hospitals/hosp-sync-a", headers=self.ha_a_headers).json()
        doc_a1_card = next(d for d in hosp_a["doctors"] if d["id"] == "doc-sync-a1")
        self.assertEqual(doc_a1_card["speciality_name"], "Heart & Vascular Care")

        # 3. Doctor detail profile
        doc_detail = self.client.get("/api/doctors/doc-sync-a1", headers=self.ha_a_headers).json()
        self.assertEqual(doc_detail["specialities"][0]["name"], "Heart & Vascular Care")

        # 4. Patient flow branch specialities & doctor booking profile
        pf_specs = self.client.get("/api/catalyst/public/flow/alpha-sync/branches/alpha-central/specialities").json()["specialities"]
        self.assertEqual(pf_specs[0]["name"], "Heart & Vascular Care")
        self.assertEqual(pf_specs[0]["slug"], new_slug)

        pf_doc = self.client.get("/api/catalyst/public/flow/alpha-sync/doctors/dr-asha-menon").json()
        self.assertEqual(pf_doc["doctor"]["specialities"][0]["name"], "Heart & Vascular Care")

        # 5. Appointments history (list & single detail)
        appts = self.client.get("/api/appointments?hospital_id=hosp-sync-a", headers=self.ha_a_headers).json()
        appt_item = next(a for a in appts if a["id"] == appt_id)
        self.assertEqual(appt_item["speciality_name"], "Heart & Vascular Care")
        self.assertEqual(appt_item["doctor"]["speciality"], "Heart & Vascular Care")

        appt_single = self.client.get(f"/api/appointments/{appt_id}", headers=self.ha_a_headers).json()
        self.assertEqual(appt_single["speciality_name"], "Heart & Vascular Care")

        # 6. Hospital B's Cardiology is completely unaffected!
        specs_b = self.client.get("/api/hospitals/hosp-sync-b/specialities", headers=self.ha_b_headers).json()["specialities"]
        self.assertEqual(specs_b[0]["id"], spec_b)
        self.assertEqual(specs_b[0]["name"], "Cardiology")

    def test_06_deactivate_and_delete_safeguards_and_past_appointment_preservation(self):
        """Rule 6: Block primary/future bookings; offer removal on additional-only; keep deactivated on past appointments."""
        spec_card = self._add_spec(self.ha_a_headers, "hosp-sync-a", "Cardiology").json()["speciality"]["id"]
        spec_ent = self._add_spec(self.ha_a_headers, "hosp-sync-a", "ENT").json()["speciality"]["id"]
        spec_unused = self._add_spec(self.ha_a_headers, "hosp-sync-a", "Dermatology").json()["speciality"]["id"]

        # Assign Cardiology (primary) + ENT (additional) to doc-sync-a1
        r_set = self.client.put("/api/doctors/doc-sync-a1", headers=self.ha_a_headers, json={
            "primary_speciality_id": spec_card,
            "speciality_ids": [spec_card, spec_ent],
        })
        self.assertEqual(r_set.status_code, 200)

        # 1. Deactivating OR deleting primary speciality (Cardiology) -> 409 USED_AS_PRIMARY_SPECIALITY
        r_deact_prim = self.client.put(
            f"/api/hospitals/hosp-sync-a/specialities/{spec_card}",
            headers=self.ha_a_headers,
            json={"name": "Cardiology", "is_active": False},
        )
        self.assertEqual(r_deact_prim.status_code, 409)
        self.assertEqual(r_deact_prim.json()["detail"]["code"], "USED_AS_PRIMARY_SPECIALITY")

        r_del_prim = self.client.delete(f"/api/hospitals/hosp-sync-a/specialities/{spec_card}", headers=self.ha_a_headers)
        self.assertEqual(r_del_prim.status_code, 409)
        self.assertEqual(r_del_prim.json()["detail"]["code"], "USED_AS_PRIMARY_SPECIALITY")

        # 2. Book a FUTURE appointment on ENT -> deactivating/deleting ENT blocked with HAS_FUTURE_APPOINTMENTS
        future_date = (datetime.now(timezone.utc).date() + timedelta(days=4)).isoformat()
        r_book = self.client.post("/api/catalyst/public/flow/book", json={
            "hospital_slug": "alpha-sync",
            "branch_slug": "alpha-central",
            "speciality_slug": "ent",
            "doctor_slug": "dr-asha-menon",
            "appointment_date": future_date,
            "start_time": "11:00",
            "end_time": "11:20",
            "patient_first_name": "Meera",
            "patient_last_name": "Patel",
            "patient_age": 29,
            "patient_gender": "Female",
            "patient_phone": "9876543211",
            "patient_notes": "Sinus check",
        })
        self.assertEqual(r_book.status_code, 201, r_book.text)
        ent_appt_id = r_book.json()["appointment_id"]

        r_deact_fut = self.client.put(
            f"/api/hospitals/hosp-sync-a/specialities/{spec_ent}",
            headers=self.ha_a_headers,
            json={"name": "ENT", "is_active": False, "remove_from_additional": True},
        )
        self.assertEqual(r_deact_fut.status_code, 409)
        self.assertEqual(r_deact_fut.json()["detail"]["code"], "HAS_FUTURE_APPOINTMENTS")

        # 3. Move that ENT appointment to a completed past date -> now ENT is additional-only with NO future bookings
        past_date = (datetime.now(timezone.utc).date() - timedelta(days=10)).isoformat()
        catalyst_store.update_by_id(
            "appointments",
            ent_appt_id,
            {"appointment_date": past_date, "status": "completed"},
        )

        # Without remove_from_additional -> 409 offering removal from doc-sync-a1
        r_offer = self.client.put(
            f"/api/hospitals/hosp-sync-a/specialities/{spec_ent}",
            headers=self.ha_a_headers,
            json={"name": "ENT", "is_active": False},
        )
        self.assertEqual(r_offer.status_code, 409)
        self.assertEqual(r_offer.json()["detail"]["code"], "USED_AS_ADDITIONAL_SPECIALITY")
        self.assertTrue(r_offer.json()["detail"]["can_remove_from_additional"])
        self.assertEqual([d["id"] for d in r_offer.json()["detail"]["affected_doctors"]], ["doc-sync-a1"])

        # Hard delete blocked when historical appointment exists -> recommends deactivation
        r_del_hist = self.client.delete(
            f"/api/hospitals/hosp-sync-a/specialities/{spec_ent}?remove_from_additional=true",
            headers=self.ha_a_headers,
        )
        self.assertEqual(r_del_hist.status_code, 409)
        self.assertEqual(r_del_hist.json()["detail"]["code"], "HAS_HISTORICAL_APPOINTMENTS")

        # Confirmed deactivate with remove_from_additional=True -> succeeds!
        r_deact_ok = self.client.put(
            f"/api/hospitals/hosp-sync-a/specialities/{spec_ent}",
            headers=self.ha_a_headers,
            json={"name": "ENT", "is_active": False, "remove_from_additional": True},
        )
        self.assertEqual(r_deact_ok.status_code, 200)
        self.assertFalse(r_deact_ok.json()["speciality"]["is_active"])

        # ENT disappears from new bookings (branch specialities + POST /book returns 404)
        pf_specs = self.client.get("/api/catalyst/public/flow/alpha-sync/branches/alpha-central/specialities").json()["specialities"]
        self.assertEqual([s["name"] for s in pf_specs], ["Cardiology"])

        r_book_deact = self.client.post("/api/catalyst/public/flow/book", json={
            "hospital_slug": "alpha-sync",
            "branch_slug": "alpha-central",
            "speciality_slug": "ent",
            "doctor_slug": "dr-asha-menon",
            "appointment_date": future_date,
            "start_time": "12:00",
            "end_time": "12:20",
            "patient_first_name": "Sita",
            "patient_last_name": "Devi",
            "patient_age": 40,
            "patient_gender": "Female",
            "patient_phone": "9876543212",
            "patient_notes": "Follow-up",
        })
        self.assertEqual(r_book_deact.status_code, 404)

        # Past appointment STILL resolves 'ENT' cleanly!
        appts = self.client.get("/api/appointments?hospital_id=hosp-sync-a", headers=self.ha_a_headers).json()
        past_appt = next(a for a in appts if a["id"] == ent_appt_id)
        self.assertEqual(past_appt["speciality_name"], "ENT")

        # 4. Delete unused/additional-only speciality (Dermatology) with no appointments
        self.client.put("/api/doctors/doc-sync-a1", headers=self.ha_a_headers, json={
            "primary_speciality_id": spec_card,
            "speciality_ids": [spec_card, spec_unused],
        })
        # Offer first
        r_del_offer = self.client.delete(f"/api/hospitals/hosp-sync-a/specialities/{spec_unused}", headers=self.ha_a_headers)
        self.assertEqual(r_del_offer.status_code, 409)
        self.assertEqual(r_del_offer.json()["detail"]["code"], "USED_AS_ADDITIONAL_SPECIALITY")
        # Confirm delete -> removes from doctor and deletes speciality
        r_del_ok = self.client.delete(
            f"/api/hospitals/hosp-sync-a/specialities/{spec_unused}?remove_from_additional=true",
            headers=self.ha_a_headers,
        )
        self.assertEqual(r_del_ok.status_code, 200)
        doc_after = self.client.get("/api/doctors/doc-sync-a1", headers=self.ha_a_headers).json()
        self.assertEqual([s["id"] for s in doc_after["specialities"]], [spec_card])

    def test_07_two_way_assignment_sync_and_removal(self):
        """Rule 7: Specialities page <-> Doctor Edit write the exact same rows in both directions + removal."""
        spec_card = self._add_spec(self.ha_a_headers, "hosp-sync-a", "Cardiology").json()["speciality"]["id"]
        spec_neuro = self._add_spec(self.ha_a_headers, "hosp-sync-a", "Neurology").json()["speciality"]["id"]

        # Direction A: Assign doc-sync-a1 from Specialities page -> reflected in Doctor Edit
        r_sp_assign = self.client.put(
            f"/api/hospitals/hosp-sync-a/specialities/{spec_card}",
            headers=self.ha_a_headers,
            json={"name": "Cardiology", "is_active": True, "doctor_ids": ["doc-sync-a1"]},
        )
        self.assertEqual(r_sp_assign.status_code, 200)
        doc_detail = self.client.get("/api/doctors/doc-sync-a1", headers=self.ha_a_headers).json()
        self.assertEqual([s["id"] for s in doc_detail["specialities"]], [spec_card])

        # Direction B: Add Neurology from Doctor Edit -> reflected on Specialities page
        r_doc_edit = self.client.put(
            "/api/doctors/doc-sync-a1",
            headers=self.ha_a_headers,
            json={"primary_speciality_id": spec_card, "speciality_ids": [spec_card, spec_neuro]},
        )
        self.assertEqual(r_doc_edit.status_code, 200)
        specs_list = self.client.get("/api/hospitals/hosp-sync-a/specialities", headers=self.ha_a_headers).json()["specialities"]
        neuro_item = next(s for s in specs_list if s["id"] == spec_neuro)
        self.assertEqual(neuro_item["assigned_doctor_ids"], ["doc-sync-a1"])

        # Removal Direction A: Remove doc-sync-a1 from Neurology on Specialities page -> gone from Doctor Edit
        r_sp_rem = self.client.put(
            f"/api/hospitals/hosp-sync-a/specialities/{spec_neuro}",
            headers=self.ha_a_headers,
            json={"name": "Neurology", "is_active": True, "doctor_ids": []},
        )
        self.assertEqual(r_sp_rem.status_code, 200)
        doc_after_sp_rem = self.client.get("/api/doctors/doc-sync-a1", headers=self.ha_a_headers).json()
        self.assertEqual([s["id"] for s in doc_after_sp_rem["specialities"]], [spec_card])

        # Re-add Neurology, then Removal Direction B: Remove Cardiology from Doctor Edit (making Neurology primary) -> gone from Specialities page
        self.client.put(
            "/api/doctors/doc-sync-a1",
            headers=self.ha_a_headers,
            json={"primary_speciality_id": spec_neuro, "speciality_ids": [spec_neuro]},
        )
        specs_after_doc_rem = self.client.get("/api/hospitals/hosp-sync-a/specialities", headers=self.ha_a_headers).json()["specialities"]
        card_item = next(s for s in specs_after_doc_rem if s["id"] == spec_card)
        neuro_item2 = next(s for s in specs_after_doc_rem if s["id"] == spec_neuro)
        self.assertEqual(card_item["assigned_doctor_ids"], [])
        self.assertEqual(neuro_item2["assigned_doctor_ids"], ["doc-sync-a1"])

    def test_08_catalyst_schema_mirror_and_topological_order(self):
        """Verify catalyst_schema.py mirrors hospital_specialities (max 2 unique cols) and appointments.speciality_id."""
        self.assertIn("hospital_specialities", TABLES_TOPOLOGICAL_ORDER)
        self.assertIn("hospital_specialities", CATALYST_TABLE_SCHEMAS)

        # Must appear after hospitals & specialities, and before doctor_specialities
        idx_hosp = TABLES_TOPOLOGICAL_ORDER.index("hospitals")
        idx_spec = TABLES_TOPOLOGICAL_ORDER.index("specialities")
        idx_hs = TABLES_TOPOLOGICAL_ORDER.index("hospital_specialities")
        idx_ds = TABLES_TOPOLOGICAL_ORDER.index("doctor_specialities")
        self.assertGreater(idx_hs, idx_hosp)
        self.assertGreater(idx_hs, idx_spec)
        self.assertLess(idx_hs, idx_ds)

        hs_cols = {c["name"]: c for c in CATALYST_TABLE_SCHEMAS["hospital_specialities"]["columns"]}
        for required_col in ("id", "hospital_id", "speciality_id", "name", "slug", "is_active", "composite_key", "name_key", "slug_key"):
            self.assertIn(required_col, hs_cols)
        # Catalyst allows at most 2 unique columns per table: composite_key and name_key
        unique_cols = {name for name, col in hs_cols.items() if col.get("is_unique")}
        self.assertEqual(unique_cols, {"composite_key", "name_key"})
        self.assertTrue(hs_cols["composite_key"]["is_unique"])
        self.assertTrue(hs_cols["name_key"]["is_unique"])

        appt_cols = {c["name"] for c in CATALYST_TABLE_SCHEMAS["appointments"]["columns"]}
        self.assertIn("speciality_id", appt_cols)

    def test_09_catalyst_service_enforces_rules_in_code(self):
        """Catalyst has no triggers/FKs — verify CatalystHealthService enforces Rules 1, 2, 3, 5, 6 in Python code."""
        from fastapi import HTTPException
        from catalyst_service import CatalystHealthService
        from catalyst_auth import HospitalAdminContext

        class _FakeTable:
            def __init__(self, store, name):
                self._store = store
                self._name = name

            def get_row(self, rowid):
                for r in self._store.tables.get(self._name, []):
                    if str(r.get("ROWID")) == str(rowid):
                        return dict(r)
                return None

            def insert_row(self, data):
                row = dict(data)
                row.setdefault("ROWID", self._store.next_id())
                self._store.tables.setdefault(self._name, []).append(row)
                return dict(row)

            def update_row(self, data):
                for r in self._store.tables.get(self._name, []):
                    if str(r.get("ROWID")) == str(data.get("ROWID")):
                        r.update(data)
                        return dict(r)
                raise KeyError(f"{self._name} ROWID {data.get('ROWID')} not found")

        class _FakeCatalystClient:
            def __init__(self):
                self._seq = 5000
                self.tables = {
                    "hospitals": [
                        {"ROWID": 100, "name": "Alpha", "slug": "alpha", "is_active": True, "is_published": True},
                        {"ROWID": 200, "name": "Beta", "slug": "beta", "is_active": True, "is_published": True},
                    ],
                    "branches": [
                        {"ROWID": 110, "hospital_id": 100, "branch_name": "Alpha Main", "is_active": True},
                        {"ROWID": 210, "hospital_id": 200, "branch_name": "Beta Main", "is_active": True},
                    ],
                    "departments": [
                        {"ROWID": 300, "hospital_id": 100, "name": "Cardiology", "is_active": True},
                        {"ROWID": 301, "hospital_id": 100, "name": "ENT", "is_active": True},
                        {"ROWID": 400, "hospital_id": 200, "name": "Cardiology", "is_active": True},
                    ],
                    "specialities": [
                        {"ROWID": 1300, "hospital_id": 100, "name": "Cardiology", "slug": "cardiology", "is_active": True},
                        {"ROWID": 1301, "hospital_id": 100, "name": "ENT", "slug": "ent", "is_active": True},
                        {"ROWID": 1400, "hospital_id": 200, "name": "Cardiology", "slug": "cardiology", "is_active": True},
                        {"ROWID": 1999, "hospital_id": None, "name": "Global Unowned", "slug": "global-unowned", "is_active": True},
                    ],
                    "branch_departments": [
                        {"ROWID": 500, "branch_id": 110, "department_id": 300, "is_active": True},
                        {"ROWID": 600, "branch_id": 210, "department_id": 400, "is_active": True},
                    ],
                    "users": [
                        {"ROWID": 700, "name": "Dr Alpha", "email": "a@alpha.test"},
                        {"ROWID": 800, "name": "Dr Beta", "email": "b@beta.test"},
                    ],
                    "doctors": [
                        {"ROWID": 701, "id": "doc-701", "user_id": 700, "name": "Dr Alpha", "speciality_id": 1300, "is_active": True},
                        {"ROWID": 801, "id": "doc-801", "user_id": 800, "name": "Dr Beta", "speciality_id": 1400, "is_active": True},
                    ],
                    "doctor_assignments": [
                        {"ROWID": 900, "doctor_id": 701, "branch_department_id": 500, "is_active": True},
                        {"ROWID": 901, "doctor_id": 801, "branch_department_id": 600, "is_active": True},
                    ],
                    "doctor_specialities": [
                        {"ROWID": 1000, "doctor_id": 701, "speciality_id": 1300, "hospital_id": 100, "is_primary": True, "is_active": True},
                        {"ROWID": 1001, "doctor_id": 701, "speciality_id": 1301, "hospital_id": 100, "is_primary": False, "is_active": True},
                    ],
                    "appointments": [],
                    "audit_logs": [],
                }

            def next_id(self):
                self._seq += 1
                return self._seq

            def table(self, name):
                return _FakeTable(self, name)

            def execute_query(self, zcql):
                import re as _re
                m = _re.search(r"FROM\s+(\w+)(?:\s+WHERE\s+(.*?))?(?:\s+LIMIT\s+\d+)?\s*;?$", zcql.strip(), _re.I | _re.S)
                if not m:
                    return []
                tname = m.group(1)
                where = (m.group(2) or "").strip()
                rows = self.tables.get(tname, [])
                matched = []
                for r in rows:
                    if not where:
                        matched.append({tname: dict(r)})
                        continue
                    ok = True
                    for cond in _re.split(r"\s+AND\s+", where, flags=_re.I):
                        cond = cond.strip()
                        m_in = _re.match(r"(\w+)\s+IN\s*\(([^)]+)\)", cond, _re.I)
                        if m_in:
                            col, vals = m_in.group(1), [v.strip().strip("'\"") for v in m_in.group(2).split(",")]
                            if str(r.get(col)) not in vals:
                                ok = False
                                break
                            continue
                        m_ge = _re.match(r"(\w+)\s*>=\s*'([^']*)'", cond)
                        if m_ge:
                            if str(r.get(m_ge.group(1)) or "") < m_ge.group(2):
                                ok = False
                                break
                            continue
                        m_eq = _re.match(r"(\w+)\s*=\s*(.+)", cond)
                        if m_eq:
                            col, val = m_eq.group(1), m_eq.group(2).strip().strip("'\"")
                            if val.lower() in ("true", "false"):
                                if bool(r.get(col)) != (val.lower() == "true"):
                                    ok = False
                                    break
                            elif str(r.get(col)) != val:
                                ok = False
                                break
                    if ok:
                        matched.append({tname: dict(r)})
                return matched

        fake_client = _FakeCatalystClient()
        svc = CatalystHealthService()
        svc.client = fake_client
        admin_a = HospitalAdminContext(
            user_rowid=1,
            user_id="usr-admin-a",
            email="admin@alpha.test",
            name="Alpha Admin",
            hospital_id=100,
            hospital_ids=[100],
            role="primary_admin",
        )

        # Rule 1: Duplicate trimmed/case-insensitive create -> 409
        with self.assertRaises(HTTPException) as ctx:
            svc.create_hospital_department_custom(100, {"name": "  ent "}, admin_a)
        self.assertEqual(ctx.exception.status_code, 409)

        # Rule 3: Cross-hospital create & foreign doctor assignment -> 403
        with self.assertRaises(HTTPException) as ctx:
            svc.create_hospital_department_custom(200, {"name": "Injected"}, admin_a)
        self.assertEqual(ctx.exception.status_code, 403)
        with self.assertRaises(HTTPException) as ctx:
            svc.create_hospital_department_custom(100, {"name": "Neurology", "doctor_ids": [801]}, admin_a)
        self.assertEqual(ctx.exception.status_code, 403)

        # Rule 1 + Rule 5: Rename collision -> 409; valid rename propagates to Hospital A specialities without touching Hospital B
        with self.assertRaises(HTTPException) as ctx:
            svc.update_hospital_department_custom(300, {"name": " ent "}, admin_a)
        self.assertEqual(ctx.exception.status_code, 409)

        svc.update_hospital_department_custom(300, {"name": "Heart Care"}, admin_a)
        self.assertEqual(fake_client.table("specialities").get_row(1300)["name"], "Heart Care")
        self.assertEqual(fake_client.table("specialities").get_row(1400)["name"], "Cardiology")

        # Rule 6: Deactivate primary -> 409 USED_AS_PRIMARY_SPECIALITY
        with self.assertRaises(HTTPException) as ctx:
            svc.update_hospital_department_custom(300, {"is_active": False}, admin_a)
        self.assertEqual(ctx.exception.status_code, 409)
        self.assertEqual(ctx.exception.detail["code"], "USED_AS_PRIMARY_SPECIALITY")

        # Rule 6: Deactivate additional-only -> 409 offer, then succeeds with remove_from_additional=True
        with self.assertRaises(HTTPException) as ctx:
            svc.update_hospital_department_custom(301, {"is_active": False}, admin_a)
        self.assertEqual(ctx.exception.status_code, 409)
        self.assertEqual(ctx.exception.detail["code"], "USED_AS_ADDITIONAL_SPECIALITY")

        svc.update_hospital_department_custom(301, {"is_active": False, "remove_from_additional": True}, admin_a)
        self.assertFalse(fake_client.table("departments").get_row(301)["is_active"])
        self.assertFalse(fake_client.table("doctor_specialities").get_row(1001)["is_active"])

        # Rule 2: save_complete_doctor_profile rejects foreign hospital speciality (403) and global unowned speciality (422)
        with self.assertRaises(HTTPException) as ctx:
            svc.save_complete_doctor_profile(
                701,
                {"specialities": {"primary_speciality_id": 1400, "additional_specialities": []}},
                admin_a,
            )
        self.assertEqual(ctx.exception.status_code, 403)

        with self.assertRaises(HTTPException) as ctx:
            svc.save_complete_doctor_profile(
                701,
                {"specialities": {"primary_speciality_id": 1999, "additional_specialities": []}},
                admin_a,
            )
        self.assertEqual(ctx.exception.status_code, 422)


if __name__ == "__main__":
    unittest.main()
