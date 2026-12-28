"""
CANTO Health Tech — Doctor Social Links & Address Deduplication Tests
Covers:
1. Saving and reading all 6 doctor social/web URL fields (linkedin_url, instagram_url, facebook_url, x_url, youtube_url, website_url).
2. Server-side validation rejecting javascript: and non-https:// schemes with 422.
3. Public propagation across landing page, booking-flow doctor card, and public doctor profile endpoints.
4. Address deduplication on booking doctor card (no repeated city/state) and optional fee = None.
"""

import os
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "doc-social-test-master-key-min-32-chars!!")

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


class TestDoctorSocialLinks(unittest.TestCase):
    def setUp(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)
        catalyst_store.reset_test_store()
        catalyst_stratus.reset_test_stratus()
        reset_rate_limit_stores()
        reset_booking_rate_limits()
        invalidate_landing_cache()

        now_iso = datetime.now(timezone.utc).isoformat()
        pw_hash = hash_password("DocSocial@2026", email="admin@docsocial.test")

        for rid in ("super_admin", "hospital_admin", "doctor", "patient"):
            catalyst_store.insert("roles", {"id": rid, "role_name": rid, "description": rid})

        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-ds-1",
                "name": "Social Care Hospital",
                "slug": "social-care",
                "is_published": True,
                "is_active": True,
                "status": "active",
                "contact_email": "info@docsocial.test",
                "contact_phone": "+91 44 4000 1000",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "branches",
            {
                "id": "br-ds-1",
                "hospital_id": "hosp-ds-1",
                "name": "Chennai Branch",
                "branch_name": "Chennai Branch",
                "slug": "chennai-branch",
                "code": "BR-CHN-1",
                "address": "108 Anna Salai, Chennai, Tamil Nadu",
                "address_line1": "108 Anna Salai, Chennai, Tamil Nadu",
                "city": "Chennai",
                "state": "Tamil Nadu",
                "phone": "+91 44 4000 1001",
                "is_active": True,
                "status": "active",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "specialities",
            {"id": "spec-cardio", "name": "Cardiology", "slug": "cardiology", "is_active": True},
        )
        catalyst_store.insert(
            "hospital_specialities",
            {
                "id": "hs-ds-cardio",
                "hospital_id": "hosp-ds-1",
                "speciality_id": "spec-cardio",
                "name": "Cardiology",
                "slug": "cardiology",
                "composite_key": "hosp-ds-1_spec-cardio",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "branch_specialities",
            {
                "id": "bs-ds-1",
                "hospital_id": "hosp-ds-1",
                "branch_id": "br-ds-1",
                "speciality_id": "spec-cardio",
                "composite_key": "br-ds-1_spec-cardio",
                "is_active": True,
                "created_at": now_iso,
            },
        )

        admin_uid = "user-ds-admin"
        catalyst_store.insert(
            "users",
            {
                "id": admin_uid,
                "name": "Admin User",
                "email": "admin@docsocial.test",
                "password_hash": pw_hash,
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-ds-admin",
                "user_id": admin_uid,
                "role_id": "hospital_admin",
                "hospital_id": "hosp-ds-1",
                "is_active": True,
                "created_at": now_iso,
            },
        )

        doc_uid = "doc-ds-1"
        catalyst_store.insert(
            "users",
            {
                "id": doc_uid,
                "first_name": "Ananya",
                "last_name": "Sharma",
                "name": "Ananya Sharma",
                "email": "ananya@docsocial.test",
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctors",
            {
                "id": doc_uid,
                "user_id": doc_uid,
                "hospital_id": "hosp-ds-1",
                "speciality_id": "spec-cardio",
                "qualification": "MBBS, MD",
                "experience_years": 10,
                "consultation_fee": None,
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "hospital_doctor_slugs",
            {
                "id": "hds-ds-1",
                "hospital_id": "hosp-ds-1",
                "doctor_id": doc_uid,
                "slug": "dr-ananya-sharma",
                "composite_key": "hosp-ds-1_dr-ananya-sharma",
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctor_specialities",
            {
                "id": "ds-ds-1",
                "hospital_id": "hosp-ds-1",
                "doctor_id": doc_uid,
                "speciality_id": "spec-cardio",
                "is_primary": True,
                "is_active": True,
                "created_at": now_iso,
            },
        )
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": "da-ds-1",
                "hospital_id": "hosp-ds-1",
                "doctor_id": doc_uid,
                "branch_id": "br-ds-1",
                "speciality_id": "spec-cardio",
                "consultation_fee": None,
                "is_active": True,
                "created_at": now_iso,
            },
        )

        self.admin_token = create_user_session(admin_uid)
        self.headers = {"Authorization": f"Bearer {self.admin_token}"}
        self.client = TestClient(app)

    def test_01_social_urls_validation_persistence_and_public_endpoints(self):
        # 1. Reject javascript: and http:// schemes
        for bad_url in ("javascript:alert(1)", "http://example.com/dr"):
            r_bad = self.client.put(
                "/api/doctors/doc-ds-1",
                headers=self.headers,
                json={"linkedin_url": bad_url},
            )
            self.assertEqual(r_bad.status_code, 422, r_bad.text)

        # 2. Save all 6 valid https:// social/web links + instagram_bio
        r_long_bio = self.client.put(
            "/api/doctors/doc-ds-1",
            headers=self.headers,
            json={"instagram_bio": "x" * 151},
        )
        self.assertEqual(r_long_bio.status_code, 422, r_long_bio.text)

        payload = {
            "linkedin_url": "https://www.linkedin.com/in/dr-ananya",
            "instagram_url": "https://www.instagram.com/drananya",
            "instagram_username": "@drananya_cardio",
            "instagram_display_name": "Dr. Ananya Sharma",
            "instagram_followers_count": 1188,
            "instagram_following_count": 47,
            "instagram_bio": "Preventive cardiology & heart wellness tips.",
            "facebook_url": "https://www.facebook.com/drananya",
            "x_url": "https://x.com/drananya",
            "youtube_url": "https://www.youtube.com/@drananya",
            "website_url": "https://drananya.in",
        }
        r_ok = self.client.put("/api/doctors/doc-ds-1", headers=self.headers, json=payload)
        self.assertEqual(r_ok.status_code, 200, r_ok.text)

        # 3. Verify GET /api/doctors/{id} returns all 6 + instagram_handle + instagram_bio + profile stats
        r_get = self.client.get("/api/doctors/doc-ds-1", headers=self.headers)
        self.assertEqual(r_get.status_code, 200, r_get.text)
        doc_detail = r_get.json()
        for k, v in payload.items():
            expected = "drananya_cardio" if k == "instagram_username" else v
            self.assertEqual(doc_detail.get(k), expected)
        self.assertEqual(doc_detail.get("instagram_handle"), "drananya_cardio")

        # 4. Verify booking-flow doctor card endpoint returns social links, deduped address, and None fee
        r_cards = self.client.get(
            "/api/catalyst/public/flow/social-care/branches/chennai-branch/specialities/cardiology/doctors"
        )
        self.assertEqual(r_cards.status_code, 200, r_cards.text)
        cards = r_cards.json()["doctors"]
        self.assertEqual(len(cards), 1)
        card = cards[0]
        for k, v in payload.items():
            if k not in {"instagram_bio", "instagram_username", "instagram_display_name", "instagram_followers_count", "instagram_following_count"}:
                self.assertEqual(card.get(k), v)
        self.assertEqual(card["branch_address"], "108 Anna Salai, Chennai, Tamil Nadu")
        self.assertIsNone(card["consultation_fee"])

        # 5. Verify landing page doctor cards include social links
        invalidate_landing_cache()
        r_land = self.client.get("/api/catalyst/public/flow/social-care/landing")
        self.assertEqual(r_land.status_code, 200, r_land.text)
        land_doc = r_land.json()["doctors"][0]
        for k, v in payload.items():
            if k not in {"instagram_bio", "instagram_username", "instagram_display_name", "instagram_followers_count", "instagram_following_count"}:
                self.assertEqual(land_doc.get(k), v)

        # 6. Verify public doctor profile endpoint includes social links + instagram_handle
        r_prof = self.client.get("/api/catalyst/public/flow/social-care/doctors/dr-ananya-sharma")
        self.assertEqual(r_prof.status_code, 200, r_prof.text)
        prof_doc = r_prof.json()["doctor"]
        for k, v in payload.items():
            expected = "drananya_cardio" if k == "instagram_username" else v
            self.assertEqual(prof_doc.get(k), expected)
        self.assertEqual(prof_doc.get("instagram_handle"), "drananya_cardio")
