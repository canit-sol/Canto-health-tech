"""
Automated tests for hospital-specific editable FAQs (hospital_faqs):
- Full CRUD (create, list, edit, publish/draft toggle, reorder, delete)
- Public landing endpoint returns only published FAQs in sort_order and hides drafts
- Landing cache invalidates immediately on FAQ mutations
- Cross-tenant RBAC (Hospital B admin gets 403 on Hospital A endpoints; unauthenticated gets 401)
- Validation (422 for short/empty question or answer; HTML tags stripped)
"""

import os
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "hospital-faqs-test-master-key-min-32!")
os.environ.setdefault("CANTO_CRON_SECRET", "canto-isolated-test-cron-secret-value")

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
for _p in (str(BACKEND_DIR), str(ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from fastapi.testclient import TestClient

from auth import create_user_session, reset_rate_limit_stores
from catalyst_store import catalyst_store
from main import app
from routers.patient_flow import invalidate_landing_cache


class TestHospitalFaqs(unittest.TestCase):
    def setUp(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)

        catalyst_store.reset_test_store()
        reset_rate_limit_stores()
        invalidate_landing_cache()
        self.client = TestClient(app)

        now_iso = datetime.now(timezone.utc).isoformat()

        for rid in ("super_admin", "hospital_admin"):
            catalyst_store.insert(
                "roles",
                {"id": rid, "role_name": rid.replace("_", " ").title(), "description": rid},
            )

        self.hosp_a = catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-faq-a",
                "name": "Alpha Care Hospital",
                "slug": "alpha-faq-care",
                "city": "Chennai",
                "state": "Tamil Nadu",
                "is_active": True,
                "is_published": True,
                "created_at": now_iso,
            },
        )
        self.hosp_b = catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-faq-b",
                "name": "Beta Care Hospital",
                "slug": "beta-faq-care",
                "city": "Coimbatore",
                "state": "Tamil Nadu",
                "is_active": True,
                "is_published": True,
                "created_at": now_iso,
            },
        )

        # Users
        catalyst_store.insert(
            "users",
            {
                "id": "usr-faq-admin-a",
                "role_id": "hospital_admin",
                "email": "admin-a@faq.test",
                "first_name": "Admin",
                "last_name": "Alpha",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "users",
            {
                "id": "usr-faq-admin-b",
                "role_id": "hospital_admin",
                "email": "admin-b@faq.test",
                "first_name": "Admin",
                "last_name": "Beta",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-faq-a",
                "user_id": "usr-faq-admin-a",
                "role_id": "hospital_admin",
                "hospital_id": "hosp-faq-a",
                "granted_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-faq-b",
                "user_id": "usr-faq-admin-b",
                "role_id": "hospital_admin",
                "hospital_id": "hosp-faq-b",
                "granted_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospital_users",
            {
                "id": "hu-faq-a",
                "hospital_id": "hosp-faq-a",
                "user_id": "usr-faq-admin-a",
                "role": "hospital_admin",
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "hospital_users",
            {
                "id": "hu-faq-b",
                "hospital_id": "hosp-faq-b",
                "user_id": "usr-faq-admin-b",
                "role": "hospital_admin",
                "is_active": True,
            },
        )

        token_a = create_user_session("usr-faq-admin-a")
        token_b = create_user_session("usr-faq-admin-b")
        self.headers_a = {"Authorization": f"Bearer {token_a}"}
        self.headers_b = {"Authorization": f"Bearer {token_b}"}

    def test_01_crud_reorder_and_public_landing_filtering(self):
        # Initially no FAQs -> landing returns empty list
        landing0 = self.client.get("/api/catalyst/public/flow/alpha-faq-care/landing")
        self.assertEqual(landing0.status_code, 200)
        self.assertEqual(landing0.json().get("faqs"), [])

        # Create 2 published FAQs and 1 draft FAQ
        r1 = self.client.post(
            "/api/hospitals/hosp-faq-a/faqs",
            headers=self.headers_a,
            json={
                "question": "Do I need an appointment?",
                "answer": "Appointments are recommended, and walk-ins are subject to availability.",
                "is_published": True,
            },
        )
        self.assertEqual(r1.status_code, 201, r1.text)
        faq1 = r1.json()["faq"]

        r2 = self.client.post(
            "/api/hospitals/hosp-faq-a/faqs",
            headers=self.headers_a,
            json={
                "question": "Is parking available?",
                "answer": "Yes, basement parking is available for patients and visitors.",
                "is_published": True,
            },
        )
        self.assertEqual(r2.status_code, 201, r2.text)
        faq2 = r2.json()["faq"]

        r3 = self.client.post(
            "/api/hospitals/hosp-faq-a/faqs",
            headers=self.headers_a,
            json={
                "question": "Internal draft question?",
                "answer": "This answer should stay hidden from the public site.",
                "is_published": False,
            },
        )
        self.assertEqual(r3.status_code, 201, r3.text)
        faq3 = r3.json()["faq"]

        # Admin sees all 3 FAQs
        lst = self.client.get("/api/hospitals/hosp-faq-a/faqs", headers=self.headers_a)
        self.assertEqual(lst.status_code, 200)
        self.assertEqual(len(lst.json()["faqs"]), 3)

        # Public landing sees only the 2 published FAQs in order
        landing1 = self.client.get("/api/catalyst/public/flow/alpha-faq-care/landing")
        self.assertEqual(landing1.status_code, 200)
        pub_faqs = landing1.json()["faqs"]
        self.assertEqual([f["id"] for f in pub_faqs], [faq1["id"], faq2["id"]])

        # Reorder published FAQs
        reo = self.client.put(
            "/api/hospitals/hosp-faq-a/faqs/reorder",
            headers=self.headers_a,
            json={"faq_ids": [faq2["id"], faq1["id"], faq3["id"]]},
        )
        self.assertEqual(reo.status_code, 200, reo.text)
        landing2 = self.client.get("/api/catalyst/public/flow/alpha-faq-care/landing")
        self.assertEqual([f["id"] for f in landing2.json()["faqs"]], [faq2["id"], faq1["id"]])

        # Edit faq1 and move it to draft
        upd = self.client.put(
            f"/api/hospitals/hosp-faq-a/faqs/{faq1['id']}",
            headers=self.headers_a,
            json={"question": "Updated appointment question?", "is_published": False},
        )
        self.assertEqual(upd.status_code, 200, upd.text)
        self.assertEqual(upd.json()["faq"]["question"], "Updated appointment question?")

        landing3 = self.client.get("/api/catalyst/public/flow/alpha-faq-care/landing")
        self.assertEqual([f["id"] for f in landing3.json()["faqs"]], [faq2["id"]])

        # Delete faq2 -> landing returns empty list again
        dlt = self.client.delete(
            f"/api/hospitals/hosp-faq-a/faqs/{faq2['id']}",
            headers=self.headers_a,
        )
        self.assertEqual(dlt.status_code, 200, dlt.text)
        landing4 = self.client.get("/api/catalyst/public/flow/alpha-faq-care/landing")
        self.assertEqual(landing4.json()["faqs"], [])

    def test_02_cross_tenant_rbac_and_auth(self):
        created = self.client.post(
            "/api/hospitals/hosp-faq-a/faqs",
            headers=self.headers_a,
            json={
                "question": "Tenant A question?",
                "answer": "Tenant A answer for isolation check.",
                "is_published": True,
            },
        )
        self.assertEqual(created.status_code, 201)
        faq_id = created.json()["faq"]["id"]

        # Unauthenticated rejected with 401
        self.assertEqual(self.client.get("/api/hospitals/hosp-faq-a/faqs").status_code, 401)

        # Hospital B admin rejected with 403 on all Hospital A endpoints
        self.assertEqual(
            self.client.get("/api/hospitals/hosp-faq-a/faqs", headers=self.headers_b).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                "/api/hospitals/hosp-faq-a/faqs",
                headers=self.headers_b,
                json={"question": "Hack?", "answer": "Cross-tenant attempt.", "is_published": True},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.put(
                f"/api/hospitals/hosp-faq-a/faqs/{faq_id}",
                headers=self.headers_b,
                json={"question": "Tampered question?"},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.put(
                "/api/hospitals/hosp-faq-a/faqs/reorder",
                headers=self.headers_b,
                json={"faq_ids": [faq_id]},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.delete(
                f"/api/hospitals/hosp-faq-a/faqs/{faq_id}",
                headers=self.headers_b,
            ).status_code,
            403,
        )

    def test_03_validation_and_html_sanitization(self):
        short_q = self.client.post(
            "/api/hospitals/hosp-faq-a/faqs",
            headers=self.headers_a,
            json={"question": "Hi?", "answer": "Valid answer text.", "is_published": True},
        )
        self.assertEqual(short_q.status_code, 422)

        short_a = self.client.post(
            "/api/hospitals/hosp-faq-a/faqs",
            headers=self.headers_a,
            json={"question": "Valid question text?", "answer": "No", "is_published": True},
        )
        self.assertEqual(short_a.status_code, 422)

        xss = self.client.post(
            "/api/hospitals/hosp-faq-a/faqs",
            headers=self.headers_a,
            json={
                "question": "<b>Visiting hours</b><script>alert(1)</script>?",
                "answer": "Open daily <i>9 AM to 8 PM</i>.",
                "is_published": True,
            },
        )
        self.assertEqual(xss.status_code, 201, xss.text)
        faq = xss.json()["faq"]
        self.assertNotIn("<script>", faq["question"])
        self.assertNotIn("alert(1)", faq["question"])
        self.assertNotIn("<b>", faq["question"])
        self.assertNotIn("<i>", faq["answer"])

        # Unknown field rejected with 422 (extra="forbid")
        extra_field = self.client.post(
            "/api/hospitals/hosp-faq-a/faqs",
            headers=self.headers_a,
            json={
                "question": "Valid question?",
                "answer": "Valid answer text.",
                "hospital_id": "hosp-faq-b",
            },
        )
        self.assertEqual(extra_field.status_code, 422)


if __name__ == "__main__":
    unittest.main()
