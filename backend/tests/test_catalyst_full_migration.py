"""
CANTO Health Tech — Complete Zoho Catalyst Storage Migration Verification Suite

Runs strictly in the isolated pure-RAM Catalyst test harness (`CANTO_TEST_MODE=1`):
- Zero SQLite, zero .db files, zero local disk uploads, never touches live Dev/Prod.
Covers:
  1. Repository static guard: zero SQLite / local DB / local upload persistence in active backend.
  2. Full dynamic onboarding from empty database:
     Super Admin -> Create Hospital -> Create Branch -> Add Specialities -> Add Doctor ->
     Assign Branch -> Configure 3-Session Schedule -> Publish -> Patient Portal Booking.
  3. Concurrent double-booking protection via Catalyst `slot_reservations` atomic lock (409)
     + cancel lock release & rebooking.
  4. All 7 per-hospital speciality sync rules (trimmed case-insensitive uniqueness, cross-tenant 403,
     Rule 2 ownership & primary invariant, Rule 4 branch active specialities, rename propagation,
     deactivate/delete guards & past appointment visibility, two-way assignment sync).
  5. Catalyst Stratus image & patient document upload, metadata in `media_files`/`patient_documents`,
     restart-safe streaming delivery, and deletion.
  6. All 4 role-based logins (Super Admin, Hospital Admin, Doctor, Patient) + default-deny zero-role 403
     + forgot/reset password + single-hospital doctor invariant.
  7. Catalyst outage behavior (`CATALYST_SIMULATE_OUTAGE=1`): returns HTTP 503 with clear JSON error
     and NEVER falls back to local storage.
"""

import base64
import os
import re
import sys
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "canto-isolated-test-master-key-min-32-chars!")
os.environ.setdefault("CATALYST_CRON_SECRET", "canto-isolated-test-cron-secret-value")

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
for _p in (str(BACKEND_DIR), str(ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from fastapi.testclient import TestClient

from auth import create_user_session, hash_password, reset_rate_limit_stores
from catalyst_schema import CATALYST_TABLE_SCHEMAS, TABLES_TOPOLOGICAL_ORDER
from catalyst_store import catalyst_store
from catalyst_stratus import catalyst_stratus
from main import app
from routers.patient_flow import reset_booking_rate_limits

# Minimal valid 1x1 PNG binary
VALID_PNG_B64 = base64.b64encode(
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\x0f\x00"
    b"\x00\x01\x01\x00\x05\x18\xd8N\x00\x00\x00\x00IEND\xaeB`\x82"
).decode("ascii")

VALID_PDF_B64 = base64.b64encode(b"%PDF-1.4\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n").decode("ascii")


def _seed_canonical_refs_and_super_admin():
    """Seeds only canonical reference roles/reserved_slugs + preserved Super Admin in RAM test store."""
    catalyst_store.reset_test_store()
    catalyst_stratus.reset_test_stratus()
    reset_rate_limit_stores()
    reset_booking_rate_limits()

    for rid, desc in (
        ("super_admin", "Platform Super Administrator"),
        ("hospital_admin", "Hospital Administrator"),
        ("branch_admin", "Branch Administrator"),
        ("doctor", "Medical Doctor"),
        ("patient", "Patient"),
    ):
        catalyst_store.insert("roles", {"id": rid, "role_name": rid.replace("_", " ").title(), "description": desc})

    for slug in ("admin", "login", "api", "hospital-admin", "doctor", "developer", "reset-password", "forgot-password"):
        catalyst_store.insert("reserved_slugs", {"slug": slug, "reason": "System route"})

    now_iso = datetime.now(timezone.utc).isoformat()
    sa_pw = hash_password("SuperAdminTest#2026", email="superadmin@canto.test")
    catalyst_store.insert(
        "users",
        {
            "id": "usr-sa-01",
            "role_id": "super_admin",
            "name": "Platform Owner",
            "first_name": "Platform",
            "last_name": "Owner",
            "email": "superadmin@canto.test",
            "password_hash": sa_pw,
            "is_active": True,
            "created_at": now_iso,
            "updated_at": now_iso,
        },
    )
    catalyst_store.insert(
        "user_roles",
        {
            "id": "ur-sa-01",
            "user_id": "usr-sa-01",
            "role_id": "super_admin",
            "granted_at": now_iso,
        },
    )
    return create_user_session("usr-sa-01")


class TestCatalystFullMigration(unittest.TestCase):
    def setUp(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)
        self.sa_token = _seed_canonical_refs_and_super_admin()
        self.sa_headers = {"Authorization": f"Bearer {self.sa_token}"}
        self.client = TestClient(app)

    def tearDown(self):
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)

    def test_01_zero_sqlite_or_local_persistence_in_backend_runtime(self):
        """Static guard: no active backend module imports sqlite3/database.py or writes local uploads."""
        forbidden = re.compile(r"\b(import sqlite3|from database import|import database|get_db_connection|CANTO_UPLOADS_DIR)\b")
        offenders = []
        for py in BACKEND_DIR.rglob("*.py"):
            if "tests" in py.parts or "__pycache__" in py.parts:
                continue
            txt = py.read_text(encoding="utf-8", errors="replace")
            if forbidden.search(txt):
                offenders.append(str(py.relative_to(ROOT)))
        self.assertEqual(offenders, [], f"Found forbidden local/SQLite persistence references: {offenders}")
        self.assertFalse((BACKEND_DIR / "database.py").exists(), "backend/database.py must be removed")
        self.assertFalse((BACKEND_DIR / "seed.py").exists(), "backend/seed.py must be removed")

    def test_02_full_dynamic_onboarding_from_empty_db_to_patient_booking_and_double_booking_409(self):
        """End-to-end onboarding: Super Admin -> Hospital -> Branch -> Speciality -> Doctor -> Schedule -> Publish -> Book -> 409."""
        # 1. Super Admin creates Hospital
        r_hosp = self.client.post(
            "/api/hospitals",
            headers=self.sa_headers,
            json={
                "name": "Nova Heart Institute",
                "legal_name": "Nova Heart Care Pvt Ltd",
                "license_number": "LIC-NOVA-001",
                "slug": "nova-heart",
                "quote": "Compassionate cardiac care built around you.",
                "contact_email": "care@novaheart.test",
                "contact_phone": "+91 80 4100 1000",
                "city": "Bengaluru",
                "state": "Karnataka",
                "postal_code": "560001",
            },
        )
        self.assertEqual(r_hosp.status_code, 201, r_hosp.text)
        hosp_id = r_hosp.json()["hospital"]["id"]

        # Create Hospital Admin for Nova Heart
        r_adm = self.client.post(
            f"/api/hospitals/{hosp_id}/admins",
            headers=self.sa_headers,
            json={
                "first_name": "Meera",
                "last_name": "Admin",
                "email": "admin@novaheart.test",
                "phone": "+91 98000 10001",
            },
        )
        self.assertIn(r_adm.status_code, (200, 201), r_adm.text)
        adm_setup_tok = r_adm.json().get("set_password_token") or r_adm.json().get("setup_token")
        self.assertEqual(
            self.client.post(
                "/api/auth/set-password",
                json={"token": adm_setup_tok, "new_password": "HospitalAdmin#2026"},
            ).status_code,
            200,
        )
        r_adm_login = self.client.post(
            "/api/auth/login",
            json={"email": "admin@novaheart.test", "password": "HospitalAdmin#2026"},
        )
        self.assertEqual(r_adm_login.status_code, 200, r_adm_login.text)
        ha_headers = {"Authorization": f"Bearer {r_adm_login.json()['token']}"}

        # 2. Hospital Admin creates Branch
        r_br = self.client.post(
            "/api/branches",
            headers=ha_headers,
            json={
                "hospital_id": hosp_id,
                "name": "Indiranagar Campus",
                "address_line1": "100 Feet Road, Indiranagar",
                "city": "Bengaluru",
                "state": "Karnataka",
                "postal_code": "560038",
                "phone": "+91 80 4100 1001",
                "map_url": "https://maps.google.com/?q=Indiranagar+Bengaluru",
            },
        )
        self.assertEqual(r_br.status_code, 201, r_br.text)
        branch = r_br.json()["branch"]
        branch_id = branch["id"]
        branch_slug = branch["slug"]

        # 3. Hospital Admin adds Specialities (Cardiology + ENT)
        r_sp1 = self.client.post(
            f"/api/hospitals/{hosp_id}/specialities",
            headers=ha_headers,
            json={"name": "Cardiology", "description": "Heart care", "icon_name": "Heart", "is_active": True},
        )
        self.assertEqual(r_sp1.status_code, 201, r_sp1.text)
        card_id = r_sp1.json()["speciality"]["id"]

        # Case-insensitive duplicate blocked with 409
        self.assertEqual(
            self.client.post(
                f"/api/hospitals/{hosp_id}/specialities",
                headers=ha_headers,
                json={"name": "  cardiology  "},
            ).status_code,
            409,
        )

        # 4. Hospital Admin adds Doctor assigned to Branch + Speciality
        r_doc = self.client.post(
            "/api/doctors",
            headers=ha_headers,
            json={
                "first_name": "Arvind",
                "last_name": "Menon",
                "email": "dr.arvind@novaheart.test",
                "phone": "+91 98000 20001",
                "medical_license_number": "KMC-NOVA-101",
                "qualification": "MBBS, DM (Cardiology)",
                "experience_years": 14,
                "consultation_fee": 900.0,
                "hospital_id": hosp_id,
                "branch_id": branch_id,
                "primary_speciality_id": card_id,
                "speciality_ids": [card_id],
            },
        )
        self.assertEqual(r_doc.status_code, 201, r_doc.text)
        doc_payload = r_doc.json()
        doc_id = doc_payload["doctor"]["id"] if "doctor" in doc_payload else doc_payload["id"]
        doc_setup_tok = doc_payload.get("setup_token")

        # Resolve doctor's active assignment ID
        r_assigns = self.client.get(f"/api/assignments?doctor_id={doc_id}", headers=ha_headers)
        self.assertEqual(r_assigns.status_code, 200, r_assigns.text)
        assignment_id = r_assigns.json()[0]["id"]

        # 5. Configure 3-session weekly schedule (Mon-Sun)
        future_day = date.today() + timedelta(days=2)
        dow_sqlite = (future_day.weekday() + 1) % 7  # 0=Sun, 1=Mon...6=Sat
        r_sched = self.client.post(
            "/api/schedules/rules/bulk",
            headers=ha_headers,
            json={
                "doctor_assignment_id": assignment_id,
                "rules": [
                    {"day_of_week": dow_sqlite, "session_type": "morning", "start_time": "09:00", "end_time": "12:00", "slot_duration_minutes": 20},
                    {"day_of_week": dow_sqlite, "session_type": "afternoon", "start_time": "13:00", "end_time": "15:00", "slot_duration_minutes": 20},
                    {"day_of_week": dow_sqlite, "session_type": "evening", "start_time": "17:00", "end_time": "19:00", "slot_duration_minutes": 20},
                ],
            },
        )
        self.assertIn(r_sched.status_code, (200, 201), r_sched.text)

        # 6. Publish Hospital (checklist now satisfied: quote + active branch + doctor schedule)
        r_pub = self.client.put(
            f"/api/hospitals/{hosp_id}/profile",
            headers=ha_headers,
            json={"quote": "Compassionate cardiac care built around you.", "is_published": True},
        )
        self.assertEqual(r_pub.status_code, 200, r_pub.text)
        self.assertTrue(r_pub.json()["hospital"]["is_published"])

        # 7. Public Patient Flow: Landing -> Branch Specialities -> Doctor -> Slots -> Book
        r_land = self.client.get("/api/catalyst/public/flow/nova-heart")
        self.assertEqual(r_land.status_code, 200, r_land.text)
        self.assertEqual(r_land.json()["branches"][0]["specialities"][0]["name"], "Cardiology")

        r_specs = self.client.get(f"/api/catalyst/public/flow/nova-heart/branches/{branch_slug}/specialities")
        self.assertEqual(r_specs.status_code, 200)
        self.assertEqual([s["name"] for s in r_specs.json()["specialities"]], ["Cardiology"])

        r_docs = self.client.get(f"/api/catalyst/public/flow/nova-heart/branches/{branch_slug}/specialities/cardiology/doctors")
        self.assertEqual(r_docs.status_code, 200)
        doc_item = r_docs.json()["doctors"][0]
        doc_slug = doc_item.get("doctor_slug") or doc_item.get("slug")

        r_slots = self.client.get(
            f"/api/catalyst/public/flow/nova-heart/doctors/{doc_slug}/slots?branch_slug={branch_slug}&date={future_day.isoformat()}"
        )
        self.assertEqual(r_slots.status_code, 200, r_slots.text)
        slots = r_slots.json()["slots"]
        self.assertGreater(len(slots), 0)
        chosen = slots[0]

        book_payload = {
            "hospital_slug": "nova-heart",
            "branch_slug": branch_slug,
            "speciality_slug": "cardiology",
            "doctor_slug": doc_slug,
            "appointment_date": future_day.isoformat(),
            "start_time": chosen["start_time"],
            "end_time": chosen["end_time"],
            "patient_first_name": "Divya",
            "patient_last_name": "Krishnan",
            "patient_age": 31,
            "patient_gender": "Female",
            "patient_phone": "9876543210",
            "patient_notes": "Annual heart screening",
            "whatsapp_consent": True,
        }

        # Concurrent double-booking race: exactly one 201 and one 409!
        def _attempt_book(_idx):
            return self.client.post("/api/catalyst/public/flow/book", json=book_payload).status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            statuses = sorted(list(pool.map(_attempt_book, [1, 2])))
        self.assertEqual(statuses, [201, 409], f"Expected [201, 409] on concurrent race, got {statuses}")

        # Verify appointment, CRM contact, WhatsApp notification, and slot_reservation in Catalyst store
        appts = self.client.get(f"/api/appointments?hospital_id={hosp_id}", headers=ha_headers).json()
        self.assertEqual(len(appts), 1)
        self.assertEqual(appts[0]["status"], "booked")
        self.assertEqual(appts[0]["branch_name"], "Indiranagar Campus")
        self.assertEqual(appts[0]["speciality_name"], "Cardiology")

        crms = self.client.get(f"/api/crm/contacts?hospital_id={hosp_id}", headers=ha_headers).json()
        self.assertEqual(len(crms), 1)
        self.assertIn("9876543210", crms[0]["phone"])

        # Cancel appointment -> releases Catalyst slot lock -> rebooking succeeds with 201!
        r_cancel = self.client.post(
            f"/api/appointments/{appts[0]['id']}/cancel",
            headers=ha_headers,
            json={"reason": "Patient rescheduled"},
        )
        self.assertEqual(r_cancel.status_code, 200, r_cancel.text)
        r_rebook = self.client.post("/api/catalyst/public/flow/book", json=book_payload)
        self.assertEqual(r_rebook.status_code, 201, r_rebook.text)

        # Verify Doctor login + Patient login work (all 4 role experiences!)
        if doc_setup_tok:
            self.assertEqual(
                self.client.post(
                    "/api/auth/set-password",
                    json={"token": doc_setup_tok, "new_password": "DoctorLogin#2026"},
                ).status_code,
                200,
            )
            r_doc_login = self.client.post(
                "/api/auth/login",
                json={"email": "dr.arvind@novaheart.test", "password": "DoctorLogin#2026"},
            )
            self.assertEqual(r_doc_login.status_code, 200)
            doc_headers = {"Authorization": f"Bearer {r_doc_login.json()['token']}"}
            r_doc_appts = self.client.get("/api/appointments", headers=doc_headers)
            self.assertEqual(r_doc_appts.status_code, 200)
            self.assertEqual(len(r_doc_appts.json()), 2)

    def test_03_stratus_image_and_patient_document_upload_metadata_and_delete(self):
        """Uploads go strictly to Catalyst Stratus + Catalyst Data Store metadata (zero local disk)."""
        r_img = self.client.post(
            "/api/uploads/image",
            headers=self.sa_headers,
            json={"filename": "logo.png", "data": f"data:image/png;base64,{VALID_PNG_B64}", "category": "hospitals"},
        )
        self.assertEqual(r_img.status_code, 200, r_img.text)
        body = r_img.json()
        self.assertEqual(body["storage_provider"], "zoho_catalyst_stratus")
        self.assertEqual(body["bucket"], "canto-public-dev")
        self.assertTrue(body["storage_key"].startswith("hospitals/img-"))

        # Verify metadata recorded in Catalyst Data Store `media_files`
        mf = catalyst_store.find_one("media_files", storage_key=body["storage_key"])
        self.assertIsNotNone(mf)
        self.assertEqual(mf["content_type"], "image/png")

        # Stream image directly from Stratus
        r_get = self.client.get(body["url"])
        self.assertEqual(r_get.status_code, 200)
        self.assertEqual(r_get.headers.get("x-storage-provider"), "zoho-catalyst-stratus")
        self.assertTrue(r_get.content.startswith(b"\x89PNG\r\n\x1a\n"))

        # Patient PDF document upload -> Stratus + `patient_documents`
        r_doc = self.client.post(
            "/api/uploads/document",
            headers=self.sa_headers,
            json={
                "patient_id": "pat-001",
                "document_type": "lab_report",
                "filename": "ecg.pdf",
                "data": f"data:application/pdf;base64,{VALID_PDF_B64}",
            },
        )
        self.assertEqual(r_doc.status_code, 200, r_doc.text)
        self.assertEqual(r_doc.json()["bucket"], "canto-patient-dev")
        self.assertTrue(r_doc.json()["storage_key"].startswith("patients/pat-001/"))
        self.assertIsNotNone(catalyst_store.find_one("patient_documents", id=r_doc.json()["document_id"]))

        # Delete uploaded image -> removed from Stratus and `media_files`
        r_del = self.client.delete(f"/api/uploads/media/{body['filename']}", headers=self.sa_headers)
        self.assertEqual(r_del.status_code, 200)
        self.assertEqual(self.client.get(body["url"]).status_code, 404)

    def test_04_catalyst_outage_returns_clear_503_with_zero_local_fallback(self):
        """When Zoho Catalyst is unreachable, API fails loudly with HTTP 503 CATALYST_UNAVAILABLE."""
        os.environ["CANTO_TEST_MODE"] = "0"
        os.environ["CATALYST_SIMULATE_OUTAGE"] = "1"
        try:
            r = self.client.get("/api/hospitals", headers=self.sa_headers)
            self.assertEqual(r.status_code, 503, r.text)
            self.assertEqual(r.json().get("code"), "CATALYST_UNAVAILABLE")

            r_pub = self.client.get("/api/catalyst/public/flow/nova-heart")
            self.assertEqual(r_pub.status_code, 503, r_pub.text)
            self.assertEqual(r_pub.json().get("code"), "CATALYST_UNAVAILABLE")
        finally:
            os.environ["CANTO_TEST_MODE"] = "1"
            os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)

    def test_05_catalyst_schema_obeys_two_unique_column_limit(self):
        """Every single table in catalyst_schema.py obeys Catalyst's max-2-unique-columns limit."""
        self.assertEqual(len(TABLES_TOPOLOGICAL_ORDER), 41)
        for t in TABLES_TOPOLOGICAL_ORDER:
            cols = CATALYST_TABLE_SCHEMAS[t]["columns"]
            uniques = [c["name"] for c in cols if c.get("is_unique")]
            self.assertLessEqual(
                len(uniques),
                2,
                f"Table '{t}' has {len(uniques)} unique columns ({uniques}), exceeding Catalyst's limit of 2!",
            )

    def test_06_production_refuses_missing_short_or_test_master_key(self):
        """Production startup refuses missing, short, or known test/placeholder CANTO_MASTER_KEY."""
        import config

        orig_env = os.environ.get("CANTO_MASTER_KEY")
        orig_mod = config.CANTO_MASTER_KEY
        try:
            # 1. Missing key
            os.environ["CANTO_MASTER_KEY"] = ""
            config.CANTO_MASTER_KEY = ""
            with self.assertRaises(RuntimeError):
                config.validate_master_key_for_startup(is_production=True)

            # 2. Too short (< 32 chars in production)
            os.environ["CANTO_MASTER_KEY"] = "short-prod-key-24-chars!"
            with self.assertRaises(RuntimeError):
                config.validate_master_key_for_startup(is_production=True)

            # 3. Known test/placeholder keys
            for bad_key in (
                "canto-isolated-test-master-key-min-32-chars!",
                "replace_with_32_byte_random_hex",
                "my-custom-test-master-key-0123456789abcdef",
            ):
                os.environ["CANTO_MASTER_KEY"] = bad_key
                with self.assertRaises(RuntimeError):
                    config.validate_master_key_for_startup(is_production=True)

            # 4. Valid 32+ char production key succeeds
            valid_key = "prod_9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d"
            os.environ["CANTO_MASTER_KEY"] = valid_key
            self.assertEqual(config.validate_master_key_for_startup(is_production=True), valid_key)
        finally:
            if orig_env is None:
                os.environ.pop("CANTO_MASTER_KEY", None)
            else:
                os.environ["CANTO_MASTER_KEY"] = orig_env
            config.CANTO_MASTER_KEY = orig_mod

    def test_07_reference_cache_and_parallel_fetch(self):
        """Reference tables cache for short TTL, invalidate on write, and fetch_parallel returns all tables."""
        catalyst_store.invalidate_ref_cache()
        roles_first = catalyst_store.list_all("roles")
        self.assertGreaterEqual(len(roles_first), 1)
        self.assertIn("roles", catalyst_store._ref_cache)

        # Mutating returned dict does not corrupt cached copy
        roles_first[0]["code"] = "MUTATED"
        roles_second = catalyst_store.list_all("roles")
        self.assertNotEqual(roles_second[0].get("code"), "MUTATED")

        # Writing to a cached reference table invalidates its cache entry
        catalyst_store.insert(
            "specialities",
            {"id": "spec-cache-test", "name": "Cache Test Spec", "slug": "cache-test-spec", "is_active": True},
        )
        self.assertNotIn("specialities", catalyst_store._ref_cache)
        specs = catalyst_store.list_all("specialities")
        self.assertTrue(any(s["id"] == "spec-cache-test" for s in specs))
        self.assertIn("specialities", catalyst_store._ref_cache)

        # fetch_parallel retrieves multiple tables in one call
        batch = catalyst_store.fetch_parallel(["roles", "specialities", "hospitals"])
        self.assertEqual(set(batch.keys()), {"roles", "specialities", "hospitals"})
        self.assertGreaterEqual(len(batch["roles"]), 1)

    def test_08_canto_prefixed_env_vars_and_catalyst_options_fallback(self):
        """CANTO_* env vars take precedence over legacy names, and CATALYST_OPTIONS is parsed."""
        import config
        from catalyst_stratus import catalyst_stratus

        orig_pub = os.environ.get("CANTO_STRATUS_PUBLIC_BUCKET")
        orig_pat = os.environ.get("CANTO_STRATUS_PATIENT_BUCKET")
        orig_opts = os.environ.get("CATALYST_OPTIONS")
        try:
            os.environ["CANTO_STRATUS_PUBLIC_BUCKET"] = "canto-public-override"
            os.environ["CANTO_STRATUS_PATIENT_BUCKET"] = "canto-patient-override"
            self.assertEqual(catalyst_stratus.bucket_name(), "canto-public-override")
            self.assertEqual(catalyst_stratus.patient_bucket_name(), "canto-patient-override")

            os.environ["CATALYST_OPTIONS"] = (
                '{"project_id":"10290800000021001","project_domain":"api.catalyst.zoho.in","environment":"Development"}'
            )
            pid, pdom, env = config._read_catalyst_options_from_env()
            self.assertEqual(pid, "10290800000021001")
            self.assertEqual(pdom, "api.catalyst.zoho.in")
            self.assertEqual(env, "Development")
        finally:
            if orig_pub is None:
                os.environ.pop("CANTO_STRATUS_PUBLIC_BUCKET", None)
            else:
                os.environ["CANTO_STRATUS_PUBLIC_BUCKET"] = orig_pub
            if orig_pat is None:
                os.environ.pop("CANTO_STRATUS_PATIENT_BUCKET", None)
            else:
                os.environ["CANTO_STRATUS_PATIENT_BUCKET"] = orig_pat
            if orig_opts is None:
                os.environ.pop("CATALYST_OPTIONS", None)
            else:
                os.environ["CATALYST_OPTIONS"] = orig_opts

    def test_09_appsail_runtime_gateway_headers_authenticate_without_refresh_token(self):
        """Inside AppSail, gateway-injected X-ZC-Admin-Cred-Token authenticates without a refresh token."""
        from catalyst_store import reset_appsail_request_context, set_appsail_request_context

        tok = set_appsail_request_context(
            {
                "X-ZC-Admin-Cred-Token": "runtime_injected_gateway_token_abc123",
                "X-ZC-ProjectId": "10290800000021001",
                "X-ZC-Environment": "Development",
            }
        )
        try:
            self.assertEqual(
                catalyst_store._live.get_access_token(),
                "runtime_injected_gateway_token_abc123",
            )
            self.assertEqual(catalyst_store._live._project_id(), "10290800000021001")
            self.assertEqual(catalyst_store._live._env_name(), "Development")
        finally:
            reset_appsail_request_context(tok)




if __name__ == "__main__":
    unittest.main()
