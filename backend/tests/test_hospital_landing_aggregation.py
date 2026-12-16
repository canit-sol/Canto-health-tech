"""
Tests for aggregated public landing endpoint, 60s cache + invalidation,
new hospital profile fields (subtitle, highlights, focus_text, focus_image_url),
and unpublished hospital coming-soon behaviour.
"""

from fastapi.testclient import TestClient

from main import app
from auth import get_current_user, require_super_admin, UserContext, UserRole
from catalyst_store import catalyst_store
from routers.patient_flow import invalidate_landing_cache


client = TestClient(app)


def make_super_admin_headers():
    ctx = UserContext(
        user_id="usr-super-1",
        email="super@canto.test",
        name="Super Admin",
        first_name="Super",
        last_name="Admin",
        role="super_admin",
        roles=[UserRole(role_id="super_admin")],
        is_super_admin=True,
    )
    app.dependency_overrides[get_current_user] = lambda: ctx
    app.dependency_overrides[require_super_admin] = lambda: ctx
    return {"Authorization": "Bearer test-super-token"}


def _clear_overrides():
    app.dependency_overrides.pop(get_current_user, None)
    app.dependency_overrides.pop(require_super_admin, None)


def test_01_aggregated_landing_endpoint_cache_invalidation_and_new_fields():
    invalidate_landing_cache()
    headers = make_super_admin_headers()
    try:
        create_res = client.post(
            "/api/hospitals",
            headers=headers,
            json={
                "name": "Landing Agg Hospital",
                "slug": "landing-agg-hosp",
                "city": "Tamil Nadu",
                "state": "Tamil Nadu",
                "contact_phone": "+91 90000 11111",
                "contact_email": "landing@agg.test",
                "branch_name": "Main Campus",
                "branch_address": "Main Medical Campus",
            },
        )
        assert create_res.status_code == 201, create_res.text
        hosp_id = create_res.json()["hospital"]["id"]

        prof_res = client.put(
            f"/api/hospitals/{hosp_id}/profile",
            headers=headers,
            json={
                "quote": "Multispeciality Care With Compassion",
                "subtitle": "<b>24/7 Care</b> Across Tamil Nadu",
                "about": "Comprehensive clinical excellence.",
                "highlights": [
                    {"icon": "stethoscope", "title": "<i>Expert</i> Doctors"},
                    {"icon": "shield", "title": "NABH Accredited"},
                ],
                "focus_text": "<script>alert(1)</script>Advanced medical care.",
                "is_published": True,
            },
        )
        assert prof_res.status_code == 200, prof_res.text

        # Cold load
        r1 = client.get("/api/catalyst/public/flow/landing-agg-hosp/landing")
        assert r1.status_code == 200
        d1 = r1.json()
        assert d1["cache_hit"] is False
        assert d1["coming_soon"] is False
        assert d1["hospital"]["subtitle"] == "24/7 Care Across Tamil Nadu"
        assert d1["hospital"]["focus_text"] == "Advanced medical care."
        assert len(d1["hospital"]["highlights"]) == 2
        assert d1["hospital"]["highlights"][0]["title"] == "Expert Doctors"
        assert d1["counts"]["branches_count"] >= 1

        # Cached load
        r2 = client.get("/api/catalyst/public/flow/landing-agg-hosp/landing")
        assert r2.status_code == 200
        assert r2.json()["cache_hit"] is True

        # Profile update invalidates cache
        prof_res2 = client.put(
            f"/api/hospitals/{hosp_id}/profile",
            headers=headers,
            json={"subtitle": "Updated Subtitle"},
        )
        assert prof_res2.status_code == 200

        r3 = client.get("/api/catalyst/public/flow/landing-agg-hosp/landing")
        assert r3.status_code == 200
        assert r3.json()["cache_hit"] is False
        assert r3.json()["hospital"]["subtitle"] == "Updated Subtitle"
    finally:
        _clear_overrides()


def test_02_unpublished_hospital_returns_coming_soon_and_hides_branches():
    invalidate_landing_cache()
    headers = make_super_admin_headers()
    try:
        create_res = client.post(
            "/api/hospitals",
            headers=headers,
            json={
                "name": "Unpublished Landing Hosp",
                "slug": "unpublished-landing-hosp",
                "city": "Chennai",
                "state": "Tamil Nadu",
                "contact_phone": "+91 90000 22222",
                "contact_email": "unpub@agg.test",
                "branch_name": "Hidden Branch",
            },
        )
        assert create_res.status_code == 201, create_res.text
        hosp_id = create_res.json()["hospital"]["id"]

        # Ensure unpublished
        h_row = catalyst_store.find_one("hospitals", id=hosp_id)
        catalyst_store.update_by_rowid("hospitals", str(h_row["ROWID"]), {"is_published": False})

        res = client.get("/api/catalyst/public/flow/unpublished-landing-hosp/landing")
        assert res.status_code == 200
        body = res.json()
        assert body["coming_soon"] is True
        assert body["is_published"] is False
        assert body["branches"] == []
    finally:
        _clear_overrides()
