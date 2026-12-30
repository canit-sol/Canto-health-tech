"""
CANTO Health Tech — Patient-Facing Slug-Based Booking Flow Router (100% Zoho Catalyst Data Store)
Features:
- Dynamic Slug Resolution (Hospital & Doctor Slugs with Reserved Words & 301 Redirects)
- Scoped Hierarchical Flow: Hospital -> Branch -> Speciality -> Doctors -> Slot Booking
- Server-Side Slot Generation (from schedule_rules minus appointments minus leaves in branch timezone)
- Accountless Patient Booking (stores name, phone, notes directly on appointment)
- CRM Contact/Lead Upsert on Booking (No OTP, No Login)
- Atomic Double-Booking Protection via Catalyst slot_reservations.slot_rowid unique lock
- Silent IP Rate Limiting on POST /book
"""

import os
import re
import json
import html
import uuid
import time
import secrets
from datetime import datetime, date, timedelta, timezone
from zoneinfo import ZoneInfo
from typing import Optional, Dict, List, Any, Tuple
from fastapi import APIRouter, HTTPException, Request, Response, status, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from auth_utils import create_signed_token, verify_signed_token
from config import get_master_key
from validators import strip_control_and_html

from catalyst_store import catalyst_store, CatalystDuplicateError
from hospital_profile_utils import (
    extract_doctor_social_urls,
    extract_doctor_instagram_pip_fields,
    dedupe_address_parts,
)

_LANDING_CACHE: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_LANDING_CACHE_TTL_SECONDS = 60.0


def invalidate_landing_cache(hospital_id: Optional[str] = None, slug: Optional[str] = None) -> None:
    """Invalidate 60s public landing cache when hospital profile/branches/doctors change."""
    if not hospital_id and not slug:
        _LANDING_CACHE.clear()
        return
    slug_low = (slug or "").strip().lower()
    to_remove = [
        k for k, (_, payload) in _LANDING_CACHE.items()
        if (slug_low and k == slug_low)
        or (hospital_id and str((payload.get("hospital") or {}).get("id") or "") == str(hospital_id))
    ]
    for k in to_remove:
        _LANDING_CACHE.pop(k, None)
from auth import (
    get_client_ip,
    require_super_admin,
    UserContext,
    check_rate_limit,
    reset_rate_limit_stores,
)
from hospital_profile_utils import build_coming_soon_payload, parse_social_links
from speciality_sync import get_branch_active_specialities

router = APIRouter(prefix="/api/catalyst/public/flow", tags=["Patient Flow"])


def check_ip_rate_limit(client_ip: str):
    if not check_rate_limit(f"booking_{client_ip}", max_requests=10, window_seconds=300):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many booking requests from this network. Please wait a few moments before trying again.",
        )


def reset_booking_rate_limits():
    reset_rate_limit_stores()


def _branch_name(b: Dict[str, Any]) -> str:
    return b.get("name") or b.get("branch_name") or ""


def _branch_address_line1(b: Dict[str, Any]) -> Optional[str]:
    return b.get("address_line1") or b.get("address")


def _parse_json_field(val: Any, default: Any) -> Any:
    if val is None or val == "":
        return default
    if isinstance(val, (list, dict)):
        return val
    try:
        return json.loads(val)
    except Exception:
        return default


# ==============================================================================
# 1. RESOLVE SLUG ENDPOINT (Dynamic Route Classification for Frontend)
# ==============================================================================

def _is_reserved_slug(slug: str) -> bool:
    return catalyst_store.find_one("reserved_slugs", slug=slug) is not None


def _resolve_hospital_or_redirect(hospital_slug: str) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    """Returns (hospital_row, redirect_new_slug)."""
    h = catalyst_store.find_one("hospitals", slug=hospital_slug, is_active=True)
    if h:
        return h, None
    redirs = catalyst_store.select(
        "slug_redirects",
        where={"entity_type": "hospital", "old_slug": hospital_slug},
        order_by="created_at",
        desc=True,
        limit=1,
    )
    return None, (redirs[0]["new_slug"] if redirs else None)


def _find_doctor_redirect(hospital_id: str, old_slug: str) -> Optional[str]:
    redirs = catalyst_store.select(
        "slug_redirects",
        where={"entity_type": "doctor", "hospital_id": hospital_id, "old_slug": old_slug},
        order_by="created_at",
        desc=True,
        limit=1,
    )
    return redirs[0]["new_slug"] if redirs else None


def _find_active_branch(hospital_id: str, branch_slug: str) -> Optional[Dict[str, Any]]:
    branches = catalyst_store.select("branches", where={"hospital_id": hospital_id, "is_active": True})
    upper_slug = branch_slug.upper()
    for b in branches:
        if b.get("slug") == branch_slug or (b.get("code") or "").upper() == upper_slug:
            return b
    return None


def _find_active_hospital_speciality_by_slug(hospital_id: str, spec_slug: str) -> Optional[Dict[str, Any]]:
    hs_rows = catalyst_store.select(
        "hospital_specialities",
        where={"hospital_id": hospital_id, "is_active": True},
    )
    if not hs_rows:
        return None
    spec_by_id = {sp["id"]: sp for sp in catalyst_store.list_all("specialities") if sp.get("id")}
    target = spec_slug.strip().lower()
    for hs in hs_rows:
        sp = spec_by_id.get(hs.get("speciality_id") or "")
        if not sp:
            continue
        eff_name = (hs.get("name") or "").strip() or (sp.get("name") or "")
        eff_slug = (hs.get("slug") or "").strip() or (sp.get("slug") or "")
        sp_slug_l = (sp.get("slug") or "").strip().lower()
        if eff_slug.strip().lower() == target or sp_slug_l == target:
            return {
                "id": hs["speciality_id"],
                "name": eff_name,
                "slug": eff_slug,
            }
    return None


def _coming_soon_for_row(h_row: Dict[str, Any], extra: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    return build_coming_soon_payload(dict(h_row), extra=extra)


def _is_doctor_deleted(doc: Optional[Dict[str, Any]]) -> bool:
    if not doc:
        return True
    return str(doc.get("status") or "active").strip().lower() in ("deleted", "archived")


def _resolve_active_doctor_by_slug(hospital_id: str, slug: str) -> Optional[Dict[str, Any]]:
    hds = catalyst_store.find_one("hospital_doctor_slugs", hospital_id=hospital_id, slug=slug)
    if not hds:
        return None
    d = catalyst_store.find_one("doctors", id=hds["doctor_id"])
    if _is_doctor_deleted(d):
        return None
    return hds


@router.get("/resolve/{path:path}")
def resolve_slug_route(path: str):
    """
    Tells frontend router whether a path is a hospital landing, hospital booking flow,
    doctor profile, doctor booking flow, redirect, coming-soon, reserved word, or 404.
    """
    clean_path = path.strip("/").lower()
    segments = [s for s in clean_path.split("/") if s]

    if not segments:
        return {"type": "home"}

    if len(segments) > 3:
        return {"type": "404", "message": "Invalid route path"}

    hosp_slug = segments[0]
    if _is_reserved_slug(hosp_slug):
        return {"type": "reserved", "slug": hosp_slug}

    # Case 1: /<hospital-slug>
    if len(segments) == 1:
        h, redir_slug = _resolve_hospital_or_redirect(hosp_slug)
        if redir_slug:
            return {
                "type": "redirect",
                "entity_type": "hospital",
                "old_slug": hosp_slug,
                "new_slug": redir_slug,
                "redirect_to": f"/{redir_slug}",
            }
        if not h:
            return {"type": "404", "message": f"Hospital '{hosp_slug}' not found."}
        if not bool(h.get("is_published")):
            return {
                "type": "coming_soon",
                "intended_type": "hospital",
                **_coming_soon_for_row(h),
                "hospital_id": h["id"],
                "hospital_slug": h["slug"],
                "name": h["name"],
            }
        b_count = len(catalyst_store.select("branches", where={"hospital_id": h["id"], "is_active": True}))
        return {
            "type": "hospital",
            "hospital_id": h["id"],
            "hospital_slug": h["slug"],
            "name": h["name"],
            "branches_count": b_count,
            "coming_soon": False,
            "is_published": True,
        }

    # Case 2: /<hospital-slug>/book  OR  /<hospital-slug>/<doctor-slug>
    if len(segments) == 2:
        second = segments[1]
        is_book_action = second == "book"
        if not is_book_action and _is_reserved_slug(second):
            return {"type": "reserved", "slug": second}

        h, redir_h_slug = _resolve_hospital_or_redirect(hosp_slug)
        if redir_h_slug:
            return {
                "type": "redirect",
                "entity_type": "hospital",
                "old_slug": hosp_slug,
                "new_slug": redir_h_slug,
                "redirect_to": f"/{redir_h_slug}/{second}",
            }
        if not h:
            return {"type": "404", "message": f"Hospital '{hosp_slug}' not found."}

        if not bool(h.get("is_published")):
            return {
                "type": "coming_soon",
                "intended_type": "hospital_book" if is_book_action else "doctor",
                **_coming_soon_for_row(h),
                "hospital_id": h["id"],
                "hospital_slug": h["slug"],
                "name": h["name"],
            }

        if is_book_action:
            b_count = len(catalyst_store.select("branches", where={"hospital_id": h["id"], "is_active": True}))
            return {
                "type": "hospital_book",
                "hospital_id": h["id"],
                "hospital_slug": h["slug"],
                "name": h["name"],
                "branches_count": b_count,
                "coming_soon": False,
                "is_published": True,
            }

        hds = _resolve_active_doctor_by_slug(h["id"], second)
        if hds:
            return {
                "type": "doctor",
                "hospital_id": h["id"],
                "hospital_slug": h["slug"],
                "doctor_id": hds["doctor_id"],
                "doctor_slug": hds["slug"],
                "coming_soon": False,
                "is_published": True,
            }

        redir_d = _find_doctor_redirect(h["id"], second)
        if redir_d:
            return {
                "type": "redirect",
                "entity_type": "doctor",
                "old_slug": second,
                "new_slug": redir_d,
                "redirect_to": f"/{h['slug']}/{redir_d}",
            }

        return {"type": "404", "message": f"Doctor '{second}' not found at {h['name']}."}

    # Case 3: /<hospital-slug>/<doctor-slug>/book
    doc_slug, action = segments[1], segments[2]
    if action != "book":
        return {"type": "404", "message": "Invalid route path"}
    if _is_reserved_slug(doc_slug):
        return {"type": "reserved", "slug": doc_slug}

    h, redir_h_slug = _resolve_hospital_or_redirect(hosp_slug)
    if redir_h_slug:
        return {
            "type": "redirect",
            "entity_type": "hospital",
            "old_slug": hosp_slug,
            "new_slug": redir_h_slug,
            "redirect_to": f"/{redir_h_slug}/{doc_slug}/book",
        }
    if not h:
        return {"type": "404", "message": f"Hospital '{hosp_slug}' not found."}

    if not bool(h.get("is_published")):
        return {
            "type": "coming_soon",
            "intended_type": "doctor_book",
            **_coming_soon_for_row(h),
            "hospital_id": h["id"],
            "hospital_slug": h["slug"],
            "name": h["name"],
        }

    hds = _resolve_active_doctor_by_slug(h["id"], doc_slug)
    if hds:
        return {
            "type": "doctor_book",
            "hospital_id": h["id"],
            "hospital_slug": h["slug"],
            "doctor_id": hds["doctor_id"],
            "doctor_slug": hds["slug"],
            "coming_soon": False,
            "is_published": True,
        }

    redir_d = _find_doctor_redirect(h["id"], doc_slug)
    if redir_d:
        return {
            "type": "redirect",
            "entity_type": "doctor",
            "old_slug": doc_slug,
            "new_slug": redir_d,
            "redirect_to": f"/{h['slug']}/{redir_d}/book",
        }

    return {"type": "404", "message": f"Doctor '{doc_slug}' not found at {h['name']}."}


class UpdateSlugRequest(BaseModel):
    entity_type: str = Field(..., description="'hospital' or 'doctor'")
    entity_id: str = Field(..., description="Hospital ID or Doctor ID")
    hospital_id: Optional[str] = Field(None, description="Hospital ID (required if entity_type is doctor)")
    new_slug: str = Field(..., description="Target new slug")


@router.post("/admin/update-slug")
def update_slug_with_redirect(
    req: UpdateSlugRequest,
    user: UserContext = Depends(require_super_admin),
):
    """
    Updates an entity's slug, recording the redirect and flattening any existing historical redirects
    so they all point directly to the newest slug without chains.
    """
    from slug_utils import validate_slug

    now = datetime.now(timezone.utc).isoformat()
    db_reserved = [r["slug"] for r in catalyst_store.list_all("reserved_slugs") if r.get("slug")]
    try:
        clean_slug = validate_slug(req.new_slug, reserved_extra=db_reserved)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    if req.entity_type == "hospital":
        h = catalyst_store.find_one("hospitals", id=req.entity_id)
        if not h:
            raise HTTPException(status_code=404, detail="Hospital not found")
        old_slug = h["slug"]
        if old_slug == clean_slug:
            return {"success": True, "slug": clean_slug, "message": "Slug unchanged"}

        # Check collision
        clashes = [x for x in catalyst_store.select("hospitals", where={"slug": clean_slug}) if x["id"] != req.entity_id]
        if clashes:
            raise HTTPException(status_code=409, detail=f"Hospital slug '{clean_slug}' is already taken.")

        # Update hospital
        catalyst_store.update_by_rowid(
            "hospitals",
            str(h["ROWID"]),
            {"slug": clean_slug, "updated_at": now},
        )

        # Remove any stale redirect whose old_slug equals the newly claimed slug (or old_slug to avoid composite_key clash)
        catalyst_store.delete_where("slug_redirects", {"entity_type": "hospital", "old_slug": clean_slug})
        catalyst_store.delete_where("slug_redirects", {"entity_type": "hospital", "old_slug": old_slug})

        # Compact older redirects that were pointing to old_slug -> clean_slug
        catalyst_store.update_where(
            "slug_redirects",
            {"entity_type": "hospital", "new_slug": old_slug},
            {"new_slug": clean_slug},
        )

        # Insert redirect
        redir_id = f"redir-{uuid.uuid4().hex[:10]}"
        catalyst_store.insert(
            "slug_redirects",
            {
                "id": redir_id,
                "entity_type": "hospital",
                "entity_id": req.entity_id,
                "hospital_id": None,
                "old_slug": old_slug,
                "new_slug": clean_slug,
                "composite_key": f"hospital_global_{old_slug.strip().lower()}",
                "created_at": now,
            },
        )

        return {
            "success": True,
            "entity_type": "hospital",
            "old_slug": old_slug,
            "new_slug": clean_slug,
            "redirect_created": True,
        }

    elif req.entity_type == "doctor":
        if not req.hospital_id:
            raise HTTPException(status_code=400, detail="hospital_id is required for doctor slug updates.")

        hds = catalyst_store.find_one(
            "hospital_doctor_slugs",
            hospital_id=req.hospital_id,
            doctor_id=req.entity_id,
        )
        if not hds:
            raise HTTPException(status_code=404, detail="Doctor assignment slug not found for this hospital.")

        old_slug = hds["slug"]
        if old_slug == clean_slug:
            return {"success": True, "slug": clean_slug, "message": "Slug unchanged"}

        # Check collision within hospital
        clashes = [
            x
            for x in catalyst_store.select(
                "hospital_doctor_slugs",
                where={"hospital_id": req.hospital_id, "slug": clean_slug},
            )
            if x["doctor_id"] != req.entity_id
        ]
        if clashes:
            raise HTTPException(status_code=409, detail=f"Doctor slug '{clean_slug}' is already taken at this hospital.")

        # Update doctor slug (and unique composite_key)
        catalyst_store.update_by_rowid(
            "hospital_doctor_slugs",
            str(hds["ROWID"]),
            {
                "slug": clean_slug,
                "composite_key": f"{req.hospital_id}_{clean_slug.strip().lower()}",
            },
        )

        # Clear any stale redirect entries for clean_slug or old_slug in this hospital
        catalyst_store.delete_where(
            "slug_redirects",
            {"entity_type": "doctor", "hospital_id": req.hospital_id, "old_slug": clean_slug},
        )
        catalyst_store.delete_where(
            "slug_redirects",
            {"entity_type": "doctor", "hospital_id": req.hospital_id, "old_slug": old_slug},
        )

        # Compact older redirects pointing to old_slug -> clean_slug
        catalyst_store.update_where(
            "slug_redirects",
            {"entity_type": "doctor", "hospital_id": req.hospital_id, "new_slug": old_slug},
            {"new_slug": clean_slug},
        )

        # Insert redirect
        redir_id = f"redir-{uuid.uuid4().hex[:10]}"
        catalyst_store.insert(
            "slug_redirects",
            {
                "id": redir_id,
                "entity_type": "doctor",
                "entity_id": req.entity_id,
                "hospital_id": req.hospital_id,
                "old_slug": old_slug,
                "new_slug": clean_slug,
                "composite_key": f"doctor_{req.hospital_id}_{old_slug.strip().lower()}",
                "created_at": now,
            },
        )

        return {
            "success": True,
            "entity_type": "doctor",
            "hospital_id": req.hospital_id,
            "old_slug": old_slug,
            "new_slug": clean_slug,
            "redirect_created": True,
        }

    else:
        raise HTTPException(status_code=400, detail="entity_type must be 'hospital' or 'doctor'")


# ==============================================================================
# 2. STEP 1: HOSPITAL & BRANCH SELECTION
# ==============================================================================

@router.get("/{hospital_slug}")
def get_hospital_flow_data(hospital_slug: str):
    """
    Returns full hospital landing + booking profile and physical branches.
    If slug was redirected, returns redirect info.
    If hospital is unpublished, returns the Coming Soon payload.
    """
    h, redir_slug = _resolve_hospital_or_redirect(hospital_slug)
    if redir_slug:
        return {"redirect": True, "new_slug": redir_slug, "redirect_to": f"/{redir_slug}"}
    if not h:
        raise HTTPException(status_code=404, detail="Hospital not found")
    if not bool(h.get("is_published")):
        return _coming_soon_for_row(h, {"branches": []})

    branches = catalyst_store.select("branches", where={"hospital_id": h["id"], "is_active": True})
    branches.sort(key=lambda b: _branch_name(b).lower())

    active_bds = catalyst_store.select("branch_departments", where={"is_active": True})
    non_deleted_doc_ids = {
        d["id"] for d in catalyst_store.list_all("doctors") if d.get("id") and not _is_doctor_deleted(d)
    }
    active_das = [
        da
        for da in catalyst_store.select("doctor_assignments", where={"is_active": True})
        if da.get("doctor_id") in non_deleted_doc_ids
        and str(da.get("status") or "active").strip().lower() not in ("inactive", "deleted", "archived", "disabled")
    ]

    bds_by_branch: Dict[str, set] = {}
    for bd in active_bds:
        bid = bd.get("branch_id")
        if bid and bd.get("id"):
            bds_by_branch.setdefault(bid, set()).add(bd["id"])

    branch_doc_counts: Dict[str, int] = {}
    for b in branches:
        bid = b["id"]
        bd_ids = bds_by_branch.get(bid, set())
        doc_ids = {
            da["doctor_id"]
            for da in active_das
            if da.get("doctor_id")
            and (da.get("branch_department_id") in bd_ids or da.get("branch_id") == bid)
        }
        branch_doc_counts[bid] = len(doc_ids)

    branch_specs_map = {
        b["id"]: get_branch_active_specialities(None, h["id"], b["id"])
        for b in branches
    }

    accreditations = _parse_json_field(h.get("accreditations"), [])
    if not isinstance(accreditations, list):
        accreditations = []

    return {
        "coming_soon": False,
        "is_published": True,
        "hospital": {
            "id": h["id"],
            "name": h.get("name"),
            "legal_name": h.get("legal_name"),
            "slug": h.get("slug"),
            "tagline": h.get("tagline"),
            "description": h.get("description"),
            "quote": h.get("quote"),
            "subtitle": h.get("subtitle") or "",
            "about": h.get("about"),
            "hero_image_url": h.get("hero_image_url"),
            "highlights": _parse_json_field(h.get("highlights"), []),
            "focus_text": h.get("focus_text") or "",
            "focus_image_url": h.get("focus_image_url") or "",
            "hero_layout": h.get("hero_layout") or "image_right",
            "landing_template": h.get("landing_template") or "default",
            "is_published": True,
            "logo_url": h.get("logo_url"),
            "cover_image_url": h.get("cover_image_url"),
            "website_url": h.get("website_url"),
            "contact_email": h.get("contact_email"),
            "contact_phone": h.get("contact_phone") or h.get("phone"),
            "social_links": parse_social_links(h.get("social_links")),
            "city": h.get("city"),
            "state": h.get("state"),
            "postal_code": h.get("postal_code"),
            "timezone": h.get("timezone"),
            "accreditations": accreditations,
        },
        "branches": [
            {
                "id": b["id"],
                "name": _branch_name(b),
                "slug": b.get("slug") or (b.get("code") or "").lower(),
                "code": b.get("code"),
                "address_line1": _branch_address_line1(b),
                "city": b.get("city"),
                "state": b.get("state"),
                "postal_code": b.get("postal_code"),
                "timezone": b.get("timezone"),
                "phone": b.get("phone"),
                "email": b.get("email"),
                "image_url": b.get("image_url"),
                "map_url": b.get("map_url"),
                "operating_hours": b.get("operating_hours"),
                "emergency_phone": b.get("emergency_phone"),
                "description": b.get("description"),
                "doctor_count": branch_doc_counts.get(b["id"], 0),
                "speciality_count": len(branch_specs_map.get(b["id"], [])),
                "specialities": branch_specs_map.get(b["id"], []),
            }
            for b in branches
        ],
    }


@router.get("/{hospital_slug}/landing")
def get_hospital_public_landing(hospital_slug: str):
    """
    Aggregated public landing endpoint with 60-second server-side cache.
    Returns hospital profile fields, active branches, specialities with active doctors,
    and computed counts. Cache invalidates on hospital profile save.
    """
    cache_key = hospital_slug.strip().lower()
    now = time.monotonic()
    cached = _LANDING_CACHE.get(cache_key)
    if cached and (now - cached[0]) < _LANDING_CACHE_TTL_SECONDS:
        return {**cached[1], "cache_hit": True}

    base_payload = get_hospital_flow_data(hospital_slug)
    if base_payload.get("redirect") or base_payload.get("coming_soon"):
        return {**base_payload, "cache_hit": False}

    branches = base_payload.get("branches") or []
    spec_map: Dict[str, Dict[str, Any]] = {}
    for b in branches:
        for sp in b.get("specialities") or []:
            sid = str(sp.get("id") or "")
            if sid and sid not in spec_map:
                spec_map[sid] = {
                    "id": sp.get("id"),
                    "name": sp.get("name"),
                    "slug": sp.get("slug"),
                }

    specialities = sorted(spec_map.values(), key=lambda x: (x.get("name") or "").lower())
    active_doctors_count = sum(int(b.get("doctor_count") or 0) for b in branches)

    hosp_id = (base_payload.get("hospital") or {}).get("id")
    doctors_list: List[Dict[str, Any]] = []
    if hosp_id:
        active_branch_ids = {str(b.get("id") or "") for b in branches}
        active_bd_ids = {
            str(bd.get("id") or "")
            for bd in catalyst_store.select("branch_departments", where={"is_active": True})
            if str(bd.get("branch_id") or "") in active_branch_ids
        }
        assigns = catalyst_store.select("doctor_assignments", where={"is_active": True})
        active_doc_ids = {
            str(a.get("doctor_id") or "")
            for a in assigns
            if str(a.get("branch_id") or "") in active_branch_ids
            or str(a.get("branch_department_id") or "") in active_bd_ids
        }
        if active_doc_ids:
            all_docs = {str(d.get("id") or ""): d for d in catalyst_store.list_all("doctors") if d.get("id")}
            all_users = {str(u.get("id") or ""): u for u in catalyst_store.list_all("users") if u.get("id")}
            slug_rows = catalyst_store.select("hospital_doctor_slugs", where={"hospital_id": hosp_id})
            slug_by_doc = {str(s.get("doctor_id") or ""): s.get("slug") for s in slug_rows if s.get("doctor_id")}
            hs_rows = catalyst_store.select("hospital_specialities", where={"hospital_id": hosp_id})
            spec_name_by_id = {str(hs.get("speciality_id") or ""): hs.get("name") for hs in hs_rows if hs.get("speciality_id")}
            branch_name_by_id = {str(b.get("id") or ""): b.get("name") or "" for b in branches if b.get("id")}
            branch_slug_by_id = {
                str(b.get("id") or ""): (b.get("slug") or (b.get("code") or "").lower())
                for b in branches
                if b.get("id")
            }
            bd_to_branch = {
                str(bd.get("id") or ""): str(bd.get("branch_id") or "")
                for bd in catalyst_store.select("branch_departments", where={"is_active": True})
                if str(bd.get("branch_id") or "") in active_branch_ids
            }
            doc_branch_names: Dict[str, List[str]] = {}
            doc_branch_slugs: Dict[str, List[str]] = {}
            for a in assigns:
                did_a = str(a.get("doctor_id") or "")
                if not did_a:
                    continue
                bid = str(a.get("branch_id") or "") or bd_to_branch.get(str(a.get("branch_department_id") or ""), "")
                bname = branch_name_by_id.get(bid, "")
                bslug = branch_slug_by_id.get(bid, "")
                if bname:
                    existing = doc_branch_names.setdefault(did_a, [])
                    if bname not in existing:
                        existing.append(bname)
                if bslug:
                    existing_s = doc_branch_slugs.setdefault(did_a, [])
                    if bslug not in existing_s:
                        existing_s.append(bslug)
            spec_slug_by_id = {str(hs.get("speciality_id") or ""): (hs.get("slug") or "") for hs in hs_rows if hs.get("speciality_id")}
            active_ds_rows = [
                ds
                for ds in catalyst_store.select("doctor_specialities", where={"is_active": True})
                if ds.get("hospital_id") in (hosp_id, None, "") and ds.get("doctor_id") and ds.get("speciality_id")
            ]
            primary_spec_by_doc: Dict[str, str] = {}
            for ds in sorted(active_ds_rows, key=lambda r: (0 if r.get("is_primary") else 1, str(r.get("id") or ""))):
                ds_did = str(ds["doctor_id"])
                ds_sid = str(ds["speciality_id"])
                if ds_did not in primary_spec_by_doc and ds_sid in spec_name_by_id:
                    primary_spec_by_doc[ds_did] = ds_sid
            for did in active_doc_ids:
                d = all_docs.get(did)
                if not d or _is_doctor_deleted(d) or not bool(d.get("is_active", True)):
                    continue
                u = all_users.get(str(d.get("user_id") or "")) or {}
                full_name = (u.get("name") or f"{u.get('first_name') or ''} {u.get('last_name') or ''}").strip() or "Doctor"
                doc_slug = slug_by_doc.get(did) or d.get("slug") or did
                raw_doc_sid = str(d.get("speciality_id") or "").strip()
                resolved_sid = primary_spec_by_doc.get(did) or (
                    raw_doc_sid if raw_doc_sid and raw_doc_sid.lower() != "unassigned" and raw_doc_sid in spec_name_by_id else ""
                )
                doctors_list.append({
                    "id": did,
                    "name": full_name,
                    "slug": doc_slug,
                    "avatar_url": u.get("avatar_url") or d.get("avatar_url") or "",
                    "speciality_name": spec_name_by_id.get(resolved_sid) or "",
                    "speciality_slug": spec_slug_by_id.get(resolved_sid) or "",
                    "experience_years": d.get("experience_years"),
                    "qualification": d.get("qualification") or "",
                    "branch_names": doc_branch_names.get(did, []),
                    "branch_slugs": doc_branch_slugs.get(did, []),
                    "social_links": _parse_json_field(d.get("social_links"), {}),
                    **extract_doctor_social_urls(d),
                })
            doctors_list.sort(key=lambda x: (x.get("name") or "").lower())

    spec_doc_counts: Dict[str, int] = {}
    for doc_item in doctors_list:
        sname = (doc_item.get("speciality_name") or "").strip().lower()
        if sname:
            spec_doc_counts[sname] = spec_doc_counts.get(sname, 0) + 1
    for sp in specialities:
        sp_key = (sp.get("name") or "").strip().lower()
        sp["doctor_count"] = spec_doc_counts.get(sp_key, 0)

    # Published hospital-specific FAQs sorted by sort_order
    published_faqs: List[Dict[str, Any]] = []
    try:
        hosp_id_val = (base_payload.get("hospital") or {}).get("id")
        if hosp_id_val:
            raw_faqs = [
                f
                for f in catalyst_store.select("hospital_faqs", where={"hospital_id": hosp_id_val})
                if bool(f.get("is_published", True))
            ]
            raw_faqs.sort(key=lambda r: (int(r.get("sort_order") or 0), str(r.get("created_at") or "")))
            published_faqs = [
                {
                    "id": f.get("id"),
                    "question": f.get("question") or "",
                    "answer": f.get("answer") or "",
                    "sort_order": int(f.get("sort_order") or 0),
                }
                for f in raw_faqs
                if (f.get("question") or "").strip() and (f.get("answer") or "").strip()
            ]
    except Exception:
        published_faqs = []

    payload = {
        **base_payload,
        "specialities": specialities,
        "doctors": doctors_list,
        "faqs": published_faqs,
        "counts": {
            "active_doctors_count": max(active_doctors_count, len(doctors_list)),
            "specialities_count": len(specialities),
            "branches_count": len(branches),
        },
        "cache_hit": False,
    }
    _LANDING_CACHE[cache_key] = (now, payload)
    return payload


# ==============================================================================
# 3. STEP 2: SPECIALITIES PER BRANCH
# ==============================================================================

@router.get("/{hospital_slug}/branches/{branch_slug}/specialities")
def get_branch_specialities(hospital_slug: str, branch_slug: str):
    """
    Returns ONLY active hospital_specialities for this hospital that have active doctor
    assignments at this branch. Never uses global catalog or dummy items.
    """
    h = catalyst_store.find_one("hospitals", slug=hospital_slug, is_active=True)
    if not h:
        raise HTTPException(status_code=404, detail="Hospital not found")
    if not bool(h.get("is_published")):
        return _coming_soon_for_row(h, {"branch": None, "specialities": []})

    b = _find_active_branch(h["id"], branch_slug)
    if not b:
        raise HTTPException(status_code=404, detail="Branch not found")

    specialities = get_branch_active_specialities(None, h["id"], b["id"])

    return {
        "branch": {
            "id": b["id"],
            "name": _branch_name(b),
            "slug": b.get("slug"),
        },
        "specialities": specialities,
    }


# ==============================================================================
# 4. STEP 3: DOCTORS PER BRANCH & SPECIALITY
# ==============================================================================

@router.get("/{hospital_slug}/branches/{branch_slug}/specialities/{spec_slug}/doctors")
def get_doctors_for_speciality(hospital_slug: str, branch_slug: str, spec_slug: str):
    """
    Returns active doctors assigned to this branch for this hospital-scoped active speciality.
    Resolves doctor slug exclusively from hospital_doctor_slugs.
    """
    h = catalyst_store.find_one("hospitals", slug=hospital_slug, is_active=True)
    if not h:
        raise HTTPException(status_code=404, detail="Hospital not found")
    if not bool(h.get("is_published")):
        return _coming_soon_for_row(h, {"branch": None, "speciality": None, "doctors": []})

    b = _find_active_branch(h["id"], branch_slug)
    if not b:
        raise HTTPException(status_code=404, detail="Branch not found")

    s = _find_active_hospital_speciality_by_slug(h["id"], spec_slug)
    if not s:
        raise HTTPException(status_code=404, detail="Speciality not found")

    batch = catalyst_store.fetch_parallel(
        [
            "branch_departments",
            "branch_specialities",
            "doctors",
            "users",
            "hospital_doctor_slugs",
            "doctor_specialities",
            "doctor_assignments",
            "schedule_rules",
            "schedule_exceptions",
            "appointments",
        ]
    )
    bs_for_branch = [
        bs for bs in batch["branch_specialities"] if bs.get("branch_id") == b["id"]
    ]
    if bs_for_branch:
        allowed_bs_sids = {
            bs["speciality_id"]
            for bs in bs_for_branch
            if bs.get("is_active") and bs.get("speciality_id")
        }
        if s["id"] not in allowed_bs_sids:
            return {
                "branch": {"id": b["id"], "name": _branch_name(b), "slug": b.get("slug")},
                "speciality": {"id": s["id"], "name": s.get("name"), "slug": s.get("slug")},
                "doctors": [],
            }
    branch_bd_ids = {
        bd["id"]
        for bd in batch["branch_departments"]
        if bd.get("id") and bd.get("branch_id") == b["id"]
    }
    doctors_by_id = {d["id"]: d for d in batch["doctors"] if d.get("id")}
    users_by_id = {u["id"]: u for u in batch["users"] if u.get("id")}
    hds_by_doc = {
        row["doctor_id"]: row
        for row in batch["hospital_doctor_slugs"]
        if row.get("doctor_id") and row.get("hospital_id") == h["id"]
    }
    docs_with_spec = {
        ds["doctor_id"]
        for ds in batch["doctor_specialities"]
        if ds.get("doctor_id")
        and ds.get("speciality_id") == s["id"]
        and ds.get("is_active")
        and ds.get("hospital_id") in (h["id"], None, "")
    }

    # Track specialities explicitly assigned to a doctor at OTHER branches
    other_branch_specs_by_doc: Dict[str, set] = {}
    for x in batch["doctor_assignments"]:
        if not x.get("is_active"):
            continue
        if str(x.get("status") or "active").strip().lower() in ("inactive", "deleted", "archived", "disabled"):
            continue
        xdid = x.get("doctor_id")
        xsid = x.get("speciality_id")
        if xdid and xsid and x.get("branch_department_id") not in branch_bd_ids and x.get("branch_id") != b["id"]:
            other_branch_specs_by_doc.setdefault(xdid, set()).add(xsid)

    matched_rows: List[Dict[str, Any]] = []
    seen_matched_docs: set = set()
    for da in [
        x
        for x in batch["doctor_assignments"]
        if x.get("is_active")
        and str(x.get("status") or "active").strip().lower() not in ("inactive", "deleted", "archived", "disabled")
    ]:
        if da.get("branch_department_id") not in branch_bd_ids and da.get("branch_id") != b["id"]:
            continue
        doc_id = da.get("doctor_id")
        if not doc_id or doc_id in seen_matched_docs:
            continue
        da_sid = da.get("speciality_id")
        if da_sid == s["id"]:
            pass
        elif (
            doc_id in docs_with_spec
            and s["id"] not in other_branch_specs_by_doc.get(doc_id, set())
        ):
            pass
        else:
            continue
        d = doctors_by_id.get(doc_id)
        p = users_by_id.get(doc_id)
        hds = hds_by_doc.get(doc_id)
        if not d or _is_doctor_deleted(d) or not p or not hds:
            continue
        seen_matched_docs.add(doc_id)
        fee = da.get("consultation_fee") if da.get("consultation_fee") is not None else d.get("consultation_fee")
        matched_rows.append(
            {
                "doctor_id": d["id"],
                "doctor_slug": hds["slug"],
                "first_name": p.get("first_name") or "",
                "last_name": p.get("last_name") or "",
                "avatar_url": p.get("avatar_url") or d.get("avatar_url"),
                "qualification": d.get("qualification"),
                "experience_years": d.get("experience_years"),
                "bio": d.get("bio"),
                "consultation_fee": fee,
                "assignment_id": da["id"],
                "consultation_mode": da.get("consultation_mode"),
                "social_links": _parse_json_field(d.get("social_links"), {}),
                "show_social_public": bool(d.get("show_social_public", True)),
                **extract_doctor_social_urls(d),
            }
        )

    matched_rows.sort(key=lambda r: (r["first_name"] or "").lower())

    # Preload schedule data once from parallel batch so slot lookup stays fast & live
    all_active_rules = [r for r in batch["schedule_rules"] if r.get("is_active")]
    all_exceptions = batch["schedule_exceptions"]
    all_appts = batch["appointments"]

    addr_line1 = _branch_address_line1(b)
    branch_address = dedupe_address_parts([addr_line1, b.get("city")])
    branch_tz = get_timezone_obj(b.get("timezone") or "Asia/Kolkata")
    day_names = {0: "Sun", 1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat"}

    doctors = []
    for r in matched_rows:
        rules = [
            rl
            for rl in all_active_rules
            if rl.get("doctor_assignment_id") == r["assignment_id"]
        ]
        rules.sort(key=lambda rl: (int(rl["day_of_week"]) if rl.get("day_of_week") is not None else 99))

        working_days = sorted(list({int(rl["day_of_week"]) for rl in rules if rl.get("day_of_week") is not None}))
        working_days_text = [day_names.get(d_num, "Mon") for d_num in working_days]
        slot_duration = rules[0].get("slot_duration_minutes") if rules else None
        next_available = _find_next_available_slot(
            r["assignment_id"],
            b["id"],
            h["id"],
            branch_tz,
            all_rules=all_active_rules,
            all_exceptions=all_exceptions,
            all_appts=all_appts,
        )

        raw_name = f"{r['first_name']} {r['last_name']}".strip()
        full_name = raw_name if raw_name.lower().startswith("dr") else f"Dr. {raw_name}"

        doctors.append(
            {
                "id": r["doctor_id"],
                "doctor_slug": r["doctor_slug"],
                "assignment_id": r["assignment_id"],
                "name": full_name,
                "first_name": r["first_name"],
                "last_name": r["last_name"],
                "avatar_url": r["avatar_url"],
                "qualification": r["qualification"] or None,
                "experience_years": r["experience_years"],
                "bio": r["bio"] or None,
                "designation": None,
                "speciality_name": s["name"],
                "branch_name": _branch_name(b),
                "branch_address": branch_address,
                "consultation_fee": r["consultation_fee"],
                "consultation_mode": r["consultation_mode"],
                "slot_duration_minutes": slot_duration,
                "working_days": working_days_text,
                "has_rules": len(rules) > 0,
                "next_available": next_available,
                "social_links": r.get("social_links") or {},
                "show_social_public": r.get("show_social_public", True),
                "linkedin_url": r.get("linkedin_url"),
                "instagram_url": r.get("instagram_url"),
                "facebook_url": r.get("facebook_url"),
                "x_url": r.get("x_url"),
                "youtube_url": r.get("youtube_url"),
                "website_url": r.get("website_url"),
            }
        )

    branch_dict = {
        "id": b["id"],
        "name": _branch_name(b),
        "slug": b.get("slug"),
        "timezone": b.get("timezone"),
        "address_line1": addr_line1,
        "city": b.get("city"),
        "address": branch_address,
    }
    return {
        "hospital": dict(h),
        "branch": branch_dict,
        "speciality": dict(s),
        "doctors": doctors,
    }


# ==============================================================================
# 5. STEP 4: DIRECT DOCTOR PROFILE & BOOKING (Slug 2)
# ==============================================================================

@router.get("/{hospital_slug}/doctors/{doctor_slug}")
def get_doctor_patient_booking_profile(hospital_slug: str, doctor_slug: str):
    """
    Authoritative doctor profile scoped strictly to this hospital via hospital_doctor_slugs.
    Returns doctor profile, branch assignments within this hospital, and practice details.
    """
    h, redir_h_slug = _resolve_hospital_or_redirect(hospital_slug)
    if redir_h_slug:
        return {"redirect": True, "new_slug": redir_h_slug, "redirect_to": f"/{redir_h_slug}/{doctor_slug}"}
    if not h:
        raise HTTPException(status_code=404, detail="Hospital not found")
    if not bool(h.get("is_published")):
        return _coming_soon_for_row(h, {"doctor": None, "branches": []})

    hds = catalyst_store.find_one("hospital_doctor_slugs", hospital_id=h["id"], slug=doctor_slug)
    if not hds:
        redir_d = _find_doctor_redirect(h["id"], doctor_slug)
        if redir_d:
            return {"redirect": True, "new_slug": redir_d, "redirect_to": f"/{h['slug']}/{redir_d}"}
        raise HTTPException(status_code=404, detail=f"Doctor '{doctor_slug}' not found at {h['name']}")

    doctor_id = hds["doctor_id"]

    d = catalyst_store.find_one("doctors", id=doctor_id)
    p = catalyst_store.find_one("users", id=doctor_id)
    if not d or _is_doctor_deleted(d) or not p:
        raise HTTPException(status_code=404, detail="Doctor profile data missing")

    active_branches_by_id = {
        b["id"]: b
        for b in catalyst_store.select("branches", where={"hospital_id": h["id"], "is_active": True})
        if b.get("id")
    }
    bd_by_id = {bd["id"]: bd for bd in catalyst_store.list_all("branch_departments") if bd.get("id")}
    active_hs_by_spec = {
        hs["speciality_id"]: hs
        for hs in catalyst_store.select("hospital_specialities", where={"hospital_id": h["id"], "is_active": True})
        if hs.get("speciality_id")
    }
    spec_by_id = {sp["id"]: sp for sp in catalyst_store.list_all("specialities") if sp.get("id")}

    raw_assignments = [
        da
        for da in catalyst_store.select(
            "doctor_assignments",
            where={"doctor_id": doctor_id, "is_active": True},
        )
        if str(da.get("status") or "active").strip().lower() not in ("inactive", "deleted", "archived", "disabled")
    ]
    all_active_rules = catalyst_store.select("schedule_rules", where={"is_active": True})
    rule_counts_by_da: Dict[str, int] = {}
    for rl in all_active_rules:
        da_id = rl.get("doctor_assignment_id")
        if da_id:
            rule_counts_by_da[da_id] = rule_counts_by_da.get(da_id, 0) + 1

    # Group ALL active assignments by branch_id so a doctor can practise
    # different specialities (or multiple specialities) at different branches.
    assignments_grouped_by_branch: Dict[str, Tuple[Dict[str, Any], List[Dict[str, Any]]]] = {}
    for da in raw_assignments:
        bd = bd_by_id.get(da.get("branch_department_id") or "")
        bid = da.get("branch_id") or (bd.get("branch_id") if bd else None)
        if not bid:
            continue
        b = active_branches_by_id.get(bid)
        if not b:
            continue
        if bid not in assignments_grouped_by_branch:
            assignments_grouped_by_branch[bid] = (b, [])
        assignments_grouped_by_branch[bid][1].append(da)

    grouped_branches = list(assignments_grouped_by_branch.values())
    grouped_branches.sort(key=lambda pair: _branch_name(pair[0]).lower())

    all_exceptions = catalyst_store.list_all("schedule_exceptions")
    all_appts = catalyst_store.list_all("appointments")

    day_names = {0: "Sun", 1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat"}
    branches_data = []
    valid_combinations = []

    for b, branch_das in grouped_branches:
        # Sort assignments at this branch: those with schedule rules first, then by speciality name
        branch_das.sort(
            key=lambda a: (
                -rule_counts_by_da.get(a["id"], 0),
                str(a.get("speciality_id") or ""),
            )
        )
        addr_line1 = _branch_address_line1(b)
        full_branch_address = dedupe_address_parts([addr_line1, b.get("city")])
        branch_tz = get_timezone_obj(b.get("timezone") or "Asia/Kolkata")

        branch_specs_list = []
        seen_spec_ids_in_branch: set = set()
        primary_da = branch_das[0]

        def _build_da_schedule_info(da_row: Dict[str, Any]) -> Dict[str, Any]:
            rules_local = [
                rl
                for rl in all_active_rules
                if rl.get("doctor_assignment_id") == da_row["id"]
            ]
            # If this branch-speciality assignment has no dedicated schedule rules yet,
            # fall back to the branch's primary assignment schedule rules on the SAME branch.
            effective_da_id = da_row["id"]
            if not rules_local and primary_da["id"] != da_row["id"]:
                rules_local = [
                    rl
                    for rl in all_active_rules
                    if rl.get("doctor_assignment_id") == primary_da["id"]
                ]
                if rules_local:
                    effective_da_id = primary_da["id"]
            rules_local.sort(
                key=lambda rl: (
                    int(rl["day_of_week"]) if rl.get("day_of_week") is not None else 99,
                    str(rl.get("start_time") or ""),
                )
            )
            wdays = sorted(list({int(r["day_of_week"]) for r in rules_local if r.get("day_of_week") is not None}))
            wdays_text = [day_names.get(w, "Mon") for w in wdays]
            s_dur = rules_local[0].get("slot_duration_minutes") if rules_local else None
            nxt = _find_next_available_slot(
                effective_da_id,
                b["id"],
                h["id"],
                branch_tz,
                all_rules=all_active_rules,
                all_exceptions=all_exceptions,
                all_appts=all_appts,
            )
            raw_f = da_row.get("consultation_fee") if da_row.get("consultation_fee") is not None else d.get("consultation_fee")
            try:
                clean_f = float(raw_f) if raw_f is not None and float(raw_f) > 0 else None
            except (TypeError, ValueError):
                clean_f = None
            return {
                "assignment_id": da_row["id"],
                "consultation_fee": clean_f,
                "designation": da_row.get("designation") or d.get("designation") or None,
                "slot_duration_minutes": s_dur,
                "working_days": wdays_text,
                "next_available": nxt,
                "rules": [dict(r) for r in rules_local],
            }

        for da_row in branch_das:
            da_spec_id = da_row.get("speciality_id")
            hs = active_hs_by_spec.get(da_spec_id or "") if da_spec_id else None
            sp = spec_by_id.get(da_spec_id or "") if hs else None
            if hs and sp and sp["id"] not in seen_spec_ids_in_branch:
                seen_spec_ids_in_branch.add(sp["id"])
                sched_info = _build_da_schedule_info(da_row)
                spec_entry = {
                    "id": sp["id"],
                    "name": (hs.get("name") or "").strip() or sp.get("name"),
                    "slug": (hs.get("slug") or "").strip() or sp.get("slug"),
                    "icon_name": hs.get("icon_name") or sp.get("icon_name") or "Stethoscope",
                    **sched_info,
                }
                branch_specs_list.append(spec_entry)
                valid_combinations.append(
                    {
                        "branch_id": b["id"],
                        "branch_name": _branch_name(b),
                        "branch_slug": b.get("slug"),
                        "speciality_id": spec_entry["id"],
                        "speciality_name": spec_entry["name"],
                        "speciality_slug": spec_entry["slug"],
                        "assignment_id": sched_info["assignment_id"],
                        "consultation_fee": sched_info["consultation_fee"],
                    }
                )

        primary_sched = _build_da_schedule_info(primary_da)
        first_spec = branch_specs_list[0] if branch_specs_list else None
        spec_obj = (
            {
                "id": first_spec["id"],
                "name": first_spec["name"],
                "slug": first_spec["slug"],
                "icon_name": first_spec["icon_name"],
            }
            if first_spec
            else None
        )

        branches_data.append(
            {
                "assignment_id": primary_sched["assignment_id"],
                "branch_id": b["id"],
                "branch_name": _branch_name(b),
                "branch_slug": b.get("slug"),
                "address": addr_line1,
                "city": b.get("city"),
                "full_address": full_branch_address,
                "image_url": b.get("image_url"),
                "map_url": b.get("map_url"),
                "timezone": b.get("timezone"),
                "consultation_fee": primary_sched["consultation_fee"],
                "designation": primary_sched["designation"],
                "speciality": spec_obj,
                "specialities": branch_specs_list,
                "slot_duration_minutes": primary_sched["slot_duration_minutes"],
                "working_days": primary_sched["working_days"],
                "next_available": primary_sched["next_available"],
                "rules": primary_sched["rules"],
            }
        )

    first = p.get("first_name") or ""
    last = p.get("last_name") or ""
    raw_name = f"{first} {last}".strip()
    full_name = raw_name if raw_name.lower().startswith("dr") else f"Dr. {raw_name}"

    ds_rows = [
        ds
        for ds in catalyst_store.select("doctor_specialities", where={"doctor_id": doctor_id, "is_active": True})
        if ds.get("hospital_id") in (h["id"], None, "")
    ]
    doc_specialities: List[Dict[str, Any]] = []
    seen_doc_spec_ids = set()
    for ds in ds_rows:
        sid = ds.get("speciality_id")
        if not sid or sid in seen_doc_spec_ids:
            continue
        hs = active_hs_by_spec.get(sid)
        sp = spec_by_id.get(sid)
        if not hs or not sp:
            continue
        seen_doc_spec_ids.add(sid)
        doc_specialities.append(
            {
                "id": sid,
                "name": (hs.get("name") or "").strip() or sp.get("name") or "",
                "slug": (hs.get("slug") or "").strip() or sp.get("slug") or "",
                "is_primary": bool(ds.get("is_primary")),
            }
        )
    doc_specialities.sort(key=lambda item: (0 if item.get("is_primary") else 1, (item.get("name") or "").lower()))

    if not doc_specialities:
        seen_s = set()
        for bd in branches_data:
            if bd.get("speciality") and bd["speciality"]["id"] not in seen_s:
                seen_s.add(bd["speciality"]["id"])
                doc_specialities.append(bd["speciality"])

    raw_languages = _parse_json_field(d.get("languages"), [])
    languages_list = [str(x).strip() for x in raw_languages if str(x).strip()] if isinstance(raw_languages, list) else []
    raw_expertise = _parse_json_field(d.get("areas_of_expertise"), [])
    expertise_list = [str(x).strip() for x in raw_expertise if str(x).strip()] if isinstance(raw_expertise, list) else []
    reg_verified = bool(d.get("registration_verified"))
    has_reg_num = bool((d.get("medical_license_number") or "").strip())

    return {
        "doctor": {
            "id": doctor_id,
            "doctor_slug": hds["slug"],
            "name": full_name,
            "first_name": first,
            "last_name": last,
            "avatar_url": p.get("avatar_url") or d.get("avatar_url"),
            "qualification": d.get("qualification"),
            "experience_years": d.get("experience_years") if d.get("experience_years") is not None else 0,
            "bio": d.get("bio"),
            "designation": d.get("designation"),
            "specialities": doc_specialities,
            "medical_license_number": d.get("medical_license_number"),
            "registration_council": d.get("registration_council"),
            "registration_year": d.get("registration_year"),
            "registration_verified": reg_verified,
            "is_verified": reg_verified or has_reg_num,
            "languages": languages_list,
            "expertise_areas": expertise_list,
            "areas_of_expertise": expertise_list,
            "awards": _parse_json_field(d.get("awards"), []),
            "memberships": _parse_json_field(d.get("memberships"), []),
            "qualifications_detail": _parse_json_field(d.get("qualifications_detail"), []),
            "social_links": _parse_json_field(d.get("social_links"), {}),
            "show_social_public": bool(d.get("show_social_public", True)),
            **extract_doctor_social_urls(d),
            **extract_doctor_instagram_pip_fields(d),
        },
        "hospital": {
            "id": h["id"],
            "name": h.get("name"),
            "slug": h.get("slug"),
            "logo_url": h.get("logo_url"),
            "contact_phone": h.get("contact_phone") or h.get("phone"),
        },
        "branches": branches_data,
        "valid_combinations": valid_combinations,
    }


def get_timezone_obj(tz_name: Optional[str]):
    if not tz_name:
        return timezone(timedelta(hours=5, minutes=30))
    try:
        return ZoneInfo(tz_name)
    except Exception:
        if any(k in tz_name.lower() for k in ["kolkata", "calcutta", "ist", "india"]):
            return timezone(timedelta(hours=5, minutes=30))
        return timezone.utc


def _compute_slots_for_date(
    assignment_id: str,
    branch_id: str,
    hospital_id: str,
    req_date: date,
    branch_tz,
    *,
    all_rules: Optional[List[Dict[str, Any]]] = None,
    all_exceptions: Optional[List[Dict[str, Any]]] = None,
    all_appts: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """Computes live available consultation slots for a given assignment and date."""
    date_str = req_date.strftime("%Y-%m-%d")
    now_in_branch = datetime.now(branch_tz)
    today_in_branch = now_in_branch.date()

    if req_date < today_in_branch:
        return {
            "date": date_str,
            "slots": [],
            "total_slots": 0,
            "available_count": 0,
            "blocked": True,
            "reason": "Cannot book appointments in the past",
        }

    exc_source = all_exceptions if all_exceptions is not None else catalyst_store.list_all("schedule_exceptions")
    exceptions = [
        e
        for e in exc_source
        if str(e.get("exception_date") or "")[:10] == date_str
        and (
            (e.get("doctor_assignment_id") == assignment_id and e.get("exception_type") == "doctor_leave")
            or (e.get("branch_id") == branch_id and e.get("exception_type") == "branch_closure")
            or (e.get("hospital_id") == hospital_id and e.get("exception_type") == "hospital_holiday")
            or (
                bool(e.get("is_facility_closure"))
                and (
                    e.get("branch_id") == branch_id
                    or (e.get("hospital_id") == hospital_id and not e.get("branch_id"))
                )
            )
        )
    ]

    if exceptions:
        reasons = [
            e.get("reason") or str(e.get("exception_type") or "Closed").replace("_", " ").title()
            for e in exceptions
        ]
        return {
            "date": date_str,
            "slots": [],
            "total_slots": 0,
            "available_count": 0,
            "blocked": True,
            "reason": reasons[0],
        }

    dow = (req_date.weekday() + 1) % 7
    rules_source = (
        all_rules
        if all_rules is not None
        else catalyst_store.select("schedule_rules", where={"doctor_assignment_id": assignment_id, "is_active": True})
    )
    rules = [
        r
        for r in rules_source
        if r.get("doctor_assignment_id") == assignment_id
        and bool(r.get("is_active", True))
        and r.get("day_of_week") is not None
        and int(r["day_of_week"]) == dow
    ]
    rules.sort(key=lambda r: str(r.get("start_time") or ""))

    if not rules:
        return {
            "date": date_str,
            "slots": [],
            "total_slots": 0,
            "available_count": 0,
            "blocked": False,
            "message": "Doctor does not consult at this branch on this day of the week.",
        }

    appts_source = (
        all_appts
        if all_appts is not None
        else catalyst_store.select(
            "appointments",
            where={"doctor_assignment_id": assignment_id, "appointment_date": date_str},
        )
    )
    booked_starts = {
        a.get("start_time")
        for a in appts_source
        if a.get("doctor_assignment_id") == assignment_id
        and str(a.get("appointment_date") or "")[:10] == date_str
        and (a.get("status") or "").lower() != "cancelled"
        and a.get("start_time")
    }

    generated_slots = []
    is_today = req_date == today_in_branch
    current_time_str = now_in_branch.strftime("%H:%M")

    for rule in rules:
        start_str = rule.get("start_time") or ""
        end_str = rule.get("end_time") or ""
        duration = int(rule.get("slot_duration_minutes") or rule.get("slot_duration") or 20)
        break_start = rule.get("break_start_time")
        break_end = rule.get("break_end_time")
        session_type = rule.get("session_type") or rule.get("session")

        try:
            cur_t = datetime.strptime(start_str, "%H:%M")
            end_t = datetime.strptime(end_str, "%H:%M")
        except Exception:
            continue

        delta = timedelta(minutes=duration)
        while cur_t + delta <= end_t:
            s_slot = cur_t.strftime("%H:%M")
            e_slot = (cur_t + delta).strftime("%H:%M")

            in_break = bool(break_start and break_end and break_start <= s_slot < break_end)
            is_past = bool(is_today and s_slot <= current_time_str)
            is_booked = s_slot in booked_starts

            if not in_break and not is_past:
                generated_slots.append(
                    {
                        "start_time": s_slot,
                        "end_time": e_slot,
                        "session_type": session_type,
                        "duration_minutes": duration,
                        "status": "booked" if is_booked else "available",
                    }
                )

            cur_t += delta

    available_slots = [s for s in generated_slots if s["status"] == "available"]
    return {
        "date": date_str,
        "total_slots": len(generated_slots),
        "available_count": len(available_slots),
        "blocked": False,
        "slots": available_slots,
    }


def _find_next_available_slot(
    assignment_id: str,
    branch_id: str,
    hospital_id: str,
    branch_tz,
    horizon_days: int = 14,
    *,
    all_rules: Optional[List[Dict[str, Any]]] = None,
    all_exceptions: Optional[List[Dict[str, Any]]] = None,
    all_appts: Optional[List[Dict[str, Any]]] = None,
) -> Optional[Dict[str, str]]:
    """Finds the earliest bookable slot across the upcoming horizon from live schedule."""
    rules_src = (
        all_rules
        if all_rules is not None
        else catalyst_store.select("schedule_rules", where={"doctor_assignment_id": assignment_id, "is_active": True})
    )
    exc_src = all_exceptions if all_exceptions is not None else catalyst_store.list_all("schedule_exceptions")
    appts_src = (
        all_appts
        if all_appts is not None
        else catalyst_store.select("appointments", where={"doctor_assignment_id": assignment_id})
    )

    today_in_branch = datetime.now(branch_tz).date()
    for offset in range(horizon_days):
        candidate_date = today_in_branch + timedelta(days=offset)
        res = _compute_slots_for_date(
            assignment_id,
            branch_id,
            hospital_id,
            candidate_date,
            branch_tz,
            all_rules=rules_src,
            all_exceptions=exc_src,
            all_appts=appts_src,
        )
        slots = res.get("slots") or []
        if slots:
            first = slots[0]
            if offset == 0:
                day_prefix = "Today"
            elif offset == 1:
                day_prefix = "Tomorrow"
            else:
                day_prefix = candidate_date.strftime("%a, %b %d")
            return {
                "date": res["date"],
                "start_time": first["start_time"],
                "end_time": first["end_time"],
                "label": f"{day_prefix}, {first['start_time']}",
            }
    return None


# ==============================================================================
# 6. SERVER-SIDE DYNAMIC SLOT GENERATION IN BRANCH TIMEZONE
# ==============================================================================

@router.get("/{hospital_slug}/doctors/{doctor_slug}/slots")
def get_doctor_available_slots(
    hospital_slug: str,
    doctor_slug: str,
    branch_slug: str,
    date: str,
    speciality_slug: Optional[str] = None,
):
    """
    Generates real-time available slots server-side:
    schedule_rules minus existing appointments minus leaves in branch timezone.
    No stale caching.
    """
    try:
        req_date = datetime.strptime(date, "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format. Expected YYYY-MM-DD")

    h = catalyst_store.find_one("hospitals", slug=hospital_slug, is_active=True)
    if not h:
        raise HTTPException(status_code=404, detail="Hospital not found")
    if not bool(h.get("is_published")):
        return _coming_soon_for_row(
            h,
            {
                "date": date,
                "slots": [],
                "total_slots": 0,
                "available_count": 0,
                "blocked": True,
            },
        )

    b = _find_active_branch(h["id"], branch_slug)
    if not b:
        raise HTTPException(status_code=404, detail="Branch not found")

    hds = catalyst_store.find_one("hospital_doctor_slugs", hospital_id=h["id"], slug=doctor_slug)
    if not hds:
        raise HTTPException(status_code=404, detail="Doctor not found at this hospital")

    doctor_id = hds["doctor_id"]
    d = catalyst_store.find_one("doctors", id=doctor_id)
    if not d or _is_doctor_deleted(d):
        raise HTTPException(status_code=404, detail="Doctor not found at this hospital")

    branch_bd_ids = {
        bd["id"]
        for bd in catalyst_store.select("branch_departments", where={"branch_id": b["id"]})
        if bd.get("id")
    }
    all_doc_das = [
        a
        for a in catalyst_store.select("doctor_assignments", where={"doctor_id": doctor_id, "is_active": True})
        if str(a.get("status") or "active").strip().lower() not in ("inactive", "deleted", "archived", "disabled")
    ]
    branch_das = [
        a
        for a in all_doc_das
        if a.get("branch_department_id") in branch_bd_ids or a.get("branch_id") == b["id"]
    ]
    if not branch_das:
        raise HTTPException(status_code=404, detail="Doctor is not assigned to this branch")

    da = None
    if speciality_slug and speciality_slug.strip():
        spec_row = _find_active_hospital_speciality_by_slug(h["id"], speciality_slug.strip())
        if not spec_row:
            raise HTTPException(status_code=404, detail="Speciality not found or inactive for this hospital")
        da = next((a for a in branch_das if a.get("speciality_id") == spec_row["id"]), None)
        if not da:
            other_branch_has_spec = any(
                a.get("speciality_id") == spec_row["id"]
                for a in all_doc_das
                if a.get("branch_department_id") not in branch_bd_ids and a.get("branch_id") != b["id"]
            )
            has_doc_spec = any(
                ds.get("hospital_id") in (h["id"], None, "")
                for ds in catalyst_store.select(
                    "doctor_specialities",
                    where={"doctor_id": doctor_id, "speciality_id": spec_row["id"], "is_active": True},
                )
            )
            if has_doc_spec and not other_branch_has_spec:
                da = branch_das[0]
        if not da:
            raise HTTPException(
                status_code=404,
                detail="Doctor is not assigned to this speciality at this branch",
            )
    else:
        da = branch_das[0]

    # If the specific (branch, speciality) assignment has no dedicated rules yet, fall back to branch's primary assignment rules
    effective_da_id = da["id"]
    if not catalyst_store.select("schedule_rules", where={"doctor_assignment_id": effective_da_id, "is_active": True}):
        for alt in branch_das:
            if alt["id"] != effective_da_id and catalyst_store.select(
                "schedule_rules", where={"doctor_assignment_id": alt["id"], "is_active": True}
            ):
                effective_da_id = alt["id"]
                break

    tz_name = b.get("timezone") or "Asia/Kolkata"
    branch_tz = get_timezone_obj(tz_name)
    slot_result = _compute_slots_for_date(effective_da_id, b["id"], h["id"], req_date, branch_tz)
    slot_result["branch_timezone"] = tz_name
    slot_result["assignment_id"] = da["id"]
    return slot_result


# ==============================================================================
# 7. ACCOUNTLESS PATIENT BOOKING WITH DOUBLE-BOOKING PROTECTION & CRM UPSERT
# ==============================================================================

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_PIN_RE = re.compile(r"^\d{6}$")
_MOBILE_10_RE = re.compile(r"^[6-9]\d{9}$")
_ALLOWED_GENDERS = {"male": "Male", "female": "Female", "other": "Other"}


def _strip_html_text(raw: Optional[str]) -> str:
    if not raw:
        return ""
    unescaped = html.unescape(raw)
    cleaned = re.sub(r"<[^>]*>", "", unescaped)
    return cleaned.strip()


class PatientBookingRequest(BaseModel):
    hospital_slug: str = Field(..., description="Hospital unique slug")
    branch_slug: str = Field(..., description="Branch unique slug")
    speciality_slug: str = Field(..., description="Speciality unique slug")
    doctor_slug: str = Field(..., description="Doctor slug in this hospital")
    appointment_date: str = Field(..., description="YYYY-MM-DD")
    start_time: str = Field(..., description="HH:MM")
    end_time: str = Field(..., description="HH:MM")
    booking_for_self: bool = True
    patient_first_name: Optional[str] = Field(default=None, max_length=75)
    patient_last_name: Optional[str] = Field(default=None, max_length=75)
    patient_name: Optional[str] = Field(default=None, max_length=150)
    patient_age: Optional[int] = None
    patient_gender: Optional[str] = None
    patient_phone: str = Field(..., min_length=8, max_length=30)
    patient_email: Optional[str] = None
    patient_notes: Optional[str] = None
    patient_city: Optional[str] = Field(default=None, max_length=100)
    patient_pin_code: Optional[str] = Field(default=None, max_length=20)
    whatsapp_consent: bool = False


def _validate_and_normalize_booking(req: PatientBookingRequest, now_iso: str) -> Dict[str, Any]:
    """Validates patient details server-side and returns normalized fields."""
    is_structured = any(
        val is not None
        for val in (
            req.patient_first_name,
            req.patient_last_name,
            req.patient_age,
            req.patient_gender,
            req.patient_city,
            req.patient_pin_code,
        )
    )

    if is_structured:
        first_name = (req.patient_first_name or "").strip()
        last_name = (req.patient_last_name or "").strip()
        if not first_name:
            raise HTTPException(status_code=422, detail="Patient first name is required.")
        if not last_name:
            raise HTTPException(status_code=422, detail="Patient last name is required.")
        full_name = f"{first_name} {last_name}".strip()
        if req.patient_age is None:
            raise HTTPException(status_code=422, detail="Patient age is required.")
        if req.patient_gender is None or not str(req.patient_gender).strip():
            raise HTTPException(status_code=422, detail="Patient gender is required.")
    else:
        full_name = (req.patient_name or "").strip()
        if len(full_name) < 2:
            raise HTTPException(status_code=422, detail="Patient name must be at least 2 characters.")
        parts = full_name.split(None, 1)
        first_name = parts[0]
        last_name = parts[1] if len(parts) > 1 else ""

    age: Optional[int] = None
    if req.patient_age is not None:
        if not isinstance(req.patient_age, int) or req.patient_age < 0 or req.patient_age > 120:
            raise HTTPException(status_code=422, detail="Patient age must be an integer between 0 and 120.")
        age = req.patient_age

    gender: Optional[str] = None
    if req.patient_gender is not None and str(req.patient_gender).strip():
        gender_key = str(req.patient_gender).strip().lower()
        gender = _ALLOWED_GENDERS.get(gender_key)
        if not gender:
            raise HTTPException(status_code=422, detail="Patient gender must be Male, Female, or Other.")

    raw_phone = req.patient_phone.strip()
    digits_only = re.sub(r"\D", "", raw_phone)
    if digits_only.startswith("91") and len(digits_only) > 10:
        local_digits = digits_only[2:]
    else:
        local_digits = digits_only

    if is_structured:
        if not _MOBILE_10_RE.match(local_digits):
            raise HTTPException(
                status_code=422,
                detail="Mobile number must be 10 digits starting with 6, 7, 8, or 9.",
            )
        normalized_phone = f"+91 {local_digits}"
    else:
        if not re.match(r"^[6-9]\d{9,10}$", local_digits):
            raise HTTPException(
                status_code=422,
                detail="Mobile number must start with 6, 7, 8, or 9 and have at least 10 digits.",
            )
        normalized_phone = raw_phone

    email = (req.patient_email or "").strip()
    if email and not _EMAIL_RE.match(email):
        raise HTTPException(status_code=422, detail="Please enter a valid email address.")

    reason = _strip_html_text(req.patient_notes)
    if len(reason) > 300:
        raise HTTPException(status_code=422, detail="Reason for visit must be 300 characters or fewer.")

    city = (req.patient_city or "").strip()
    if len(city) > 100:
        raise HTTPException(status_code=422, detail="City must be 100 characters or fewer.")

    pin_code = (req.patient_pin_code or "").strip()
    if pin_code and not _PIN_RE.match(pin_code):
        raise HTTPException(status_code=422, detail="PIN code must be a valid 6-digit code.")

    consent = bool(req.whatsapp_consent)
    return {
        "booking_for_self": bool(req.booking_for_self),
        "first_name": first_name,
        "last_name": last_name,
        "full_name": full_name,
        "age": age,
        "gender": gender,
        "phone": normalized_phone,
        "email": email,
        "reason": reason,
        "city": city or None,
        "pin_code": pin_code or None,
        "whatsapp_consent": consent,
        "whatsapp_consent_at": now_iso if consent else None,
    }


def _next_digital_token(
    doctor_id: str,
    appointment_date: str,
    exclude_appt_id: Optional[str] = None,
) -> str:
    """Computes the next collision-free TK-XX queue token for (doctor_id, appointment_date)."""
    rows = catalyst_store.select(
        "appointments",
        where={"doctor_id": doctor_id, "appointment_date": appointment_date},
    )
    max_num = 0
    active_count = 0
    for r in rows:
        if exclude_appt_id and r.get("id") == exclude_appt_id:
            continue
        if (r.get("status") or "").lower() == "cancelled":
            continue
        active_count += 1
        tok = str(r.get("digital_token") or "").strip()
        m = re.match(r"^TK-(\d+)$", tok, re.IGNORECASE)
        if m:
            max_num = max(max_num, int(m.group(1)))
    next_num = max(max_num, active_count) + 1
    return f"TK-{next_num:02d}"


@router.post("/book", status_code=status.HTTP_201_CREATED)
def book_appointment_flow(req: PatientBookingRequest, request: Request):
    """
    Submits accountless patient booking (Zoho Catalyst Data Store):
    - Silent IP rate limiting
    - Server-side validation of patient fields & sanitized notes
    - Atomic Catalyst slot lock (slot_reservations.slot_rowid unique constraint) for double-booking protection
    - Upserts hospital-scoped CRM contacts without overwriting existing phone-keyed name
    - Enqueues WhatsApp confirmation only when whatsapp_consent is checked
    """
    client_ip = get_client_ip(request)
    check_ip_rate_limit(client_ip)
    from auth import check_rate_limit, verify_turnstile_token
    verify_turnstile_token(getattr(req, "cf_turnstile_token", None), remote_ip=client_ip)

    now_iso = datetime.now(timezone.utc).isoformat()

    h = catalyst_store.find_one("hospitals", slug=req.hospital_slug, is_active=True)
    if not h:
        raise HTTPException(status_code=404, detail="Hospital not found")
    if not bool(h.get("is_published")):
        return JSONResponse(
            status_code=status.HTTP_403_FORBIDDEN,
            content=_coming_soon_for_row(
                h,
                {
                    "success": False,
                    "detail": "This hospital page is coming soon. Online booking will open shortly.",
                },
            ),
        )

    validated = _validate_and_normalize_booking(req, now_iso)
    phone_key = re.sub(r"\D+", "", validated.get("phone") or req.patient_phone or "")[-10:]
    if phone_key and not check_rate_limit(f"book_phone:{phone_key}", max_requests=5, window_seconds=300):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many booking attempts for this phone number. Please wait a few minutes.",
        )

    b = _find_active_branch(h["id"], req.branch_slug)
    if not b:
        raise HTTPException(status_code=404, detail="Branch not found")

    hds = catalyst_store.find_one("hospital_doctor_slugs", hospital_id=h["id"], slug=req.doctor_slug)
    if not hds:
        raise HTTPException(status_code=404, detail="Doctor not found at this hospital")

    doctor_id = hds["doctor_id"]

    s = _find_active_hospital_speciality_by_slug(h["id"], req.speciality_slug)
    if not s:
        raise HTTPException(status_code=404, detail="Speciality not found or inactive for this hospital")

    d = catalyst_store.find_one("doctors", id=doctor_id)
    if not d or _is_doctor_deleted(d):
        raise HTTPException(status_code=404, detail="Doctor assignment not found for this branch")

    branch_bd_ids = {
        bd["id"]
        for bd in catalyst_store.select("branch_departments", where={"branch_id": b["id"]})
        if bd.get("id")
    }
    has_doc_spec = any(
        ds.get("hospital_id") in (h["id"], None, "")
        for ds in catalyst_store.select(
            "doctor_specialities",
            where={"doctor_id": doctor_id, "speciality_id": s["id"], "is_active": True},
        )
    )
    all_doc_das = [
        a
        for a in catalyst_store.select("doctor_assignments", where={"doctor_id": doctor_id, "is_active": True})
        if str(a.get("status") or "active").strip().lower() not in ("inactive", "deleted", "archived", "disabled")
    ]
    branch_das = [
        a
        for a in all_doc_das
        if a.get("branch_department_id") in branch_bd_ids or a.get("branch_id") == b["id"]
    ]
    da = next((a for a in branch_das if a.get("speciality_id") == s["id"]), None)
    if not da and has_doc_spec and branch_das:
        other_branch_has_spec = any(
            a.get("speciality_id") == s["id"]
            for a in all_doc_das
            if a.get("branch_department_id") not in branch_bd_ids and a.get("branch_id") != b["id"]
        )
        if not other_branch_has_spec:
            da = branch_das[0]
    if not da:
        raise HTTPException(
            status_code=404,
            detail="Doctor is not assigned to this speciality at this branch",
        )

    assignment_id = da["id"]
    raw_fee = da.get("consultation_fee")
    if raw_fee is None:
        raw_fee = d.get("consultation_fee")
    fee = float(raw_fee if raw_fee is not None else 900.0)

    # Check existing non-cancelled appointments for this slot
    existing_appts = catalyst_store.select(
        "appointments",
        where={
            "doctor_assignment_id": assignment_id,
            "appointment_date": req.appointment_date,
            "start_time": req.start_time,
        },
    )
    if any((a.get("status") or "").lower() != "cancelled" for a in existing_appts):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This time slot has already been booked.",
        )

    appt_id = f"appt-{uuid.uuid4().hex[:12]}"
    booking_ref = f"CANTO-{uuid.uuid4().hex[:8].upper()}"

    # Atomic Catalyst slot lock BEFORE inserting the appointment
    lock_key = f"{assignment_id}_{req.appointment_date}_{req.start_time}"
    lock_token = f"lock-{uuid.uuid4().hex[:12]}"
    try:
        catalyst_store.acquire_slot_lock(lock_key, lock_token, appointment_id=appt_id)
    except CatalystDuplicateError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This time slot has already been booked.",
        )

    digital_token = _next_digital_token(doctor_id, req.appointment_date)

    try:
        catalyst_store.insert(
            "appointments",
            {
                "id": appt_id,
                "booking_reference": booking_ref,
                "digital_token": digital_token,
                "patient_id": "guest",
                "doctor_id": doctor_id,
                "hospital_id": h["id"],
                "branch_id": b["id"],
                "doctor_assignment_id": assignment_id,
                "calendar_id": f"cal-{assignment_id}",
                "slot_id": f"slot-{uuid.uuid4().hex[:8]}",
                "appointment_date": req.appointment_date,
                "start_time": req.start_time,
                "end_time": req.end_time,
                "time_slot": f"{req.start_time}-{req.end_time}",
                "consultation_type": "in_person",
                "consultation_fee": fee,
                "currency": "INR",
                "status": "booked",
                "chief_complaint": validated["reason"] or "Clinical consultation",
                "reason": validated["reason"] or "Clinical consultation",
                "patient_name": validated["full_name"],
                "patient_first_name": validated["first_name"],
                "patient_last_name": validated["last_name"],
                "patient_age": validated["age"],
                "patient_gender": validated["gender"],
                "patient_phone": validated["phone"],
                "patient_notes": validated["reason"],
                "patient_email": validated["email"],
                "patient_city": validated["city"],
                "patient_pin_code": validated["pin_code"],
                "whatsapp_consent": bool(validated["whatsapp_consent"]),
                "whatsapp_consent_at": validated["whatsapp_consent_at"],
                "booking_for_self": bool(validated["booking_for_self"]),
                "speciality_id": s["id"],
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
    except CatalystDuplicateError:
        catalyst_store.release_slot_lock(lock_key)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This time slot has already been booked.",
        )
    except Exception:
        catalyst_store.release_slot_lock(lock_key)
        raise

    # CRM Lead/Contact Upsert: hospital-scoped by (hospital_id, phone), preserving existing non-empty name
    crm_id = f"crm-{uuid.uuid4().hex[:10]}"
    existing_crm = catalyst_store.find_one("crm_contacts", hospital_id=h["id"], phone=validated["phone"])
    if existing_crm:
        crm_id = existing_crm["id"]
        preserved_name = (existing_crm.get("name") or "").strip() or validated["full_name"]
        updated_email = (validated["email"] or "").strip() or (existing_crm.get("email") or "")
        catalyst_store.update_by_rowid(
            "crm_contacts",
            str(existing_crm["ROWID"]),
            {
                "name": preserved_name,
                "email": updated_email,
                "branch_id": b["id"],
                "doctor_id": doctor_id,
                "last_booking_date": req.appointment_date,
                "booking_count": int(existing_crm.get("booking_count") or 0) + 1,
                "updated_at": now_iso,
            },
        )
    else:
        try:
            catalyst_store.insert(
                "crm_contacts",
                {
                    "id": crm_id,
                    "hospital_id": h["id"],
                    "phone": validated["phone"],
                    "name": validated["full_name"],
                    "email": validated["email"],
                    "branch_id": b["id"],
                    "doctor_id": doctor_id,
                    "source": "patient_booking",
                    "last_booking_date": req.appointment_date,
                    "booking_count": 1,
                    "composite_key": f"{h['id']}_{validated['phone'].strip()}",
                    "created_at": now_iso,
                    "updated_at": now_iso,
                },
            )
        except CatalystDuplicateError:
            raced_crm = catalyst_store.find_one("crm_contacts", hospital_id=h["id"], phone=validated["phone"])
            if raced_crm:
                crm_id = raced_crm["id"]
                preserved_name = (raced_crm.get("name") or "").strip() or validated["full_name"]
                updated_email = (validated["email"] or "").strip() or (raced_crm.get("email") or "")
                catalyst_store.update_by_rowid(
                    "crm_contacts",
                    str(raced_crm["ROWID"]),
                    {
                        "name": preserved_name,
                        "email": updated_email,
                        "branch_id": b["id"],
                        "doctor_id": doctor_id,
                        "last_booking_date": req.appointment_date,
                        "booking_count": int(raced_crm.get("booking_count") or 0) + 1,
                        "updated_at": now_iso,
                    },
                )

    p_row = catalyst_store.find_one("users", id=doctor_id)
    doc_display_name = (
        f"Dr. {p_row.get('first_name') or ''} {p_row.get('last_name') or ''}".strip()
        if p_row
        else "Doctor"
    )
    b_name = _branch_name(b)
    b_addr = _branch_address_line1(b)

    whatsapp_sent = False
    if validated["whatsapp_consent"]:
        notif_id = f"notif-{uuid.uuid4().hex[:12]}"
        template_params = json.dumps(
            {
                "patient_name": validated["full_name"],
                "booking_reference": booking_ref,
                "doctor_name": doc_display_name,
                "hospital_name": h.get("name"),
                "branch_name": b_name,
                "date": req.appointment_date,
                "time": req.start_time,
            }
        )
        catalyst_store.insert(
            "whatsapp_notifications",
            {
                "id": notif_id,
                "appointment_id": appt_id,
                "patient_id": crm_id,
                "patient_phone": validated["phone"],
                "template_id": "canto_appointment_confirmed_v1",
                "template_params": template_params,
                "simulated_message_id": f"sim_cpaas_{uuid.uuid4().hex[:10]}",
                "status": "delivered",
                "notification_status": "delivered",
                "attempt_count": 1,
                "submitted_at": now_iso,
                "delivered_at": now_iso,
                "created_at": now_iso,
            },
        )
        whatsapp_sent = True

    manage_token = create_signed_token(
        {
            "purpose": "patient_manage",
            "appt_id": appt_id,
            "booking_ref": booking_ref,
        },
        get_master_key(),
        expires_in_seconds=86400 * 90,
    )

    return {
        "success": True,
        "appointment_id": appt_id,
        "booking_reference": booking_ref,
        "digital_token": digital_token,
        "manage_token": manage_token,
        "hospital": {"id": h["id"], "name": h.get("name"), "slug": h.get("slug")},
        "branch": {
            "id": b["id"],
            "name": b_name,
            "slug": b.get("slug"),
            "address": b_addr,
            "city": b.get("city"),
        },
        "speciality": {"id": s["id"], "name": s["name"], "slug": s["slug"]},
        "doctor": {"id": doctor_id, "name": doc_display_name, "slug": hds["slug"]},
        "appointment_date": req.appointment_date,
        "start_time": req.start_time,
        "end_time": req.end_time,
        "consultation_fee": fee,
        "patient_name": validated["full_name"],
        "patient_first_name": validated["first_name"],
        "patient_last_name": validated["last_name"],
        "patient_age": validated["age"],
        "patient_gender": validated["gender"],
        "booking_for_self": validated["booking_for_self"],
        "whatsapp_consent": validated["whatsapp_consent"],
        "whatsapp_sent": whatsapp_sent,
        "patient_phone": validated["phone"],
        "status": "booked",
        "message": "Your in-person consultation appointment is booked.",
    }


# ==============================================================================
# 8. VERIFIED PUBLIC PATIENT APPOINTMENT EDIT (RESCHEDULE) & CANCEL
# ==============================================================================


class PublicCancelBookingRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    patient_phone: str = Field(..., min_length=8, max_length=30)
    reason: Optional[str] = Field(default=None, max_length=300)
    manage_token: Optional[str] = Field(default=None, max_length=1024)


class PublicRescheduleBookingRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    patient_phone: str = Field(..., min_length=8, max_length=30)
    appointment_date: str = Field(..., min_length=10, max_length=10)
    start_time: str = Field(..., min_length=4, max_length=8)
    end_time: Optional[str] = Field(default=None, max_length=8)
    manage_token: Optional[str] = Field(default=None, max_length=1024)


def _extract_india_mobile_10(raw_phone: Optional[str], *, raise_on_invalid: bool = False) -> str:
    digits = re.sub(r"\D", "", str(raw_phone or "").strip())
    if digits.startswith("91") and len(digits) > 10:
        digits = digits[2:]
    elif digits.startswith("0") and len(digits) == 11:
        digits = digits[1:]
    if not _MOBILE_10_RE.match(digits):
        if raise_on_invalid:
            raise HTTPException(
                status_code=422,
                detail="Enter a valid 10-digit mobile number starting with 6, 7, 8, or 9.",
            )
        return ""
    return digits


def _verify_public_appointment_owner(
    booking_reference: str,
    patient_phone: str,
    manage_token: Optional[str],
    client_ip: str,
) -> Dict[str, Any]:
    """
    Verifies patient ownership of a public booking before allowing edit or cancellation:
    - Validates 10-digit mobile input first (422 before consuming rate-limit quota)
    - Enforces IP and per-reference rate limits
    - Constant-time comparison against stored appointment mobile number
    - Verifies HMAC manage_token signature/claims if supplied
    """
    ref_clean = str(booking_reference or "").strip().upper()
    if not ref_clean or len(ref_clean) > 32:
        raise HTTPException(status_code=404, detail="Appointment not found.")

    submitted_10 = _extract_india_mobile_10(patient_phone, raise_on_invalid=True)

    check_ip_rate_limit(client_ip)
    if not check_rate_limit(f"manage_ref:{ref_clean}", max_requests=6, window_seconds=300):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many verification attempts for this booking. Please wait a few minutes.",
        )

    appt = catalyst_store.find_one("appointments", booking_reference=ref_clean)
    if not appt:
        raise HTTPException(status_code=404, detail="Appointment not found.")

    stored_10 = _extract_india_mobile_10(appt.get("patient_phone"), raise_on_invalid=False)
    if not stored_10 or not secrets.compare_digest(submitted_10, stored_10):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="The mobile number entered does not match this booking.",
        )

    if manage_token and str(manage_token).strip():
        claims = verify_signed_token(str(manage_token).strip(), get_master_key())
        if (
            not claims
            or claims.get("purpose") != "patient_manage"
            or claims.get("appt_id") != appt.get("id")
            or str(claims.get("booking_ref") or "").upper() != ref_clean
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Invalid or expired booking verification session.",
            )

    return appt


@router.post("/appointments/{booking_reference}/cancel")
def cancel_public_appointment(
    booking_reference: str,
    req: PublicCancelBookingRequest,
    request: Request,
):
    """
    Verified patient cancellation on the public confirmation screen:
    - Verifies patient mobile ownership (& HMAC token if provided)
    - Marks appointment 'cancelled' in Catalyst Data Store
    - Releases atomic Catalyst slot lock and any linked appointment_slots row immediately
    - Records status transition in appointment_status_history
    """
    client_ip = get_client_ip(request)
    appt = _verify_public_appointment_owner(
        booking_reference=booking_reference,
        patient_phone=req.patient_phone,
        manage_token=req.manage_token,
        client_ip=client_ip,
    )

    cur_status = (appt.get("status") or "").strip().lower()
    if cur_status == "cancelled":
        raise HTTPException(status_code=400, detail="This appointment has already been cancelled.")
    if cur_status in ("completed", "in_consultation", "no_show"):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot cancel an appointment with status '{cur_status}'.",
        )

    clean_reason = strip_control_and_html(req.reason or "").strip()
    if len(clean_reason) > 300:
        raise HTTPException(status_code=422, detail="Cancellation reason must be 300 characters or fewer.")
    if not clean_reason:
        clean_reason = "Cancelled by patient"

    now_iso = datetime.now(timezone.utc).isoformat()
    catalyst_store.update_by_rowid(
        "appointments",
        str(appt["ROWID"]),
        {
            "status": "cancelled",
            "cancellation_reason": clean_reason,
            "cancelled_at": now_iso,
            "updated_at": now_iso,
        },
    )

    # Free discrete slot row if present
    if appt.get("slot_id"):
        slot_row = catalyst_store.find_one("appointment_slots", id=appt["slot_id"])
        if slot_row:
            catalyst_store.update_by_rowid("appointment_slots", str(slot_row["ROWID"]), {"status": "available"})

    # Release atomic Catalyst slot lock so the slot is immediately bookable again
    old_date = str(appt.get("appointment_date") or "")[:10]
    old_start = str(appt.get("start_time") or "").strip()
    if appt.get("doctor_assignment_id") and old_date and old_start:
        old_lock_key = f"{appt['doctor_assignment_id']}_{old_date}_{old_start}"
        catalyst_store.release_slot_lock(old_lock_key)

    # Record audit trail in appointment_status_history
    try:
        catalyst_store.insert(
            "appointment_status_history",
            {
                "id": f"ash-{uuid.uuid4().hex[:12]}",
                "appointment_id": appt["id"],
                "old_status": cur_status or "booked",
                "new_status": "cancelled",
                "changed_at": now_iso,
            },
        )
    except Exception:
        pass

    if bool(appt.get("whatsapp_consent")) and appt.get("patient_phone"):
        try:
            catalyst_store.insert(
                "whatsapp_notifications",
                {
                    "id": f"notif-cancel-{uuid.uuid4().hex[:10]}",
                    "appointment_id": appt["id"],
                    "patient_id": appt.get("patient_id") or "guest",
                    "patient_phone": appt["patient_phone"],
                    "template_id": "canto_appointment_cancelled_v1",
                    "template_params": json.dumps(
                        {
                            "patient_name": appt.get("patient_name") or "Patient",
                            "booking_reference": appt.get("booking_reference"),
                            "date": old_date,
                            "time": old_start,
                        }
                    ),
                    "simulated_message_id": f"sim_cpaas_{uuid.uuid4().hex[:10]}",
                    "status": "delivered",
                    "notification_status": "delivered",
                    "attempt_count": 1,
                    "submitted_at": now_iso,
                    "delivered_at": now_iso,
                    "created_at": now_iso,
                },
            )
        except Exception:
            pass

    return {
        "success": True,
        "appointment_id": appt["id"],
        "booking_reference": appt.get("booking_reference"),
        "status": "cancelled",
        "cancelled_at": now_iso,
        "cancellation_reason": clean_reason,
        "message": "Your appointment has been cancelled and the time slot has been released.",
    }


@router.post("/appointments/{booking_reference}/reschedule")
def reschedule_public_appointment(
    booking_reference: str,
    req: PublicRescheduleBookingRequest,
    request: Request,
):
    """
    Verified patient reschedule on the public confirmation screen:
    - Verifies patient mobile ownership (& HMAC token if provided)
    - Validates target date (today..+90 days in branch timezone) and real schedule slot availability
    - Acquires new atomic Catalyst slot lock BEFORE updating appointment, preventing double-booking
    - Updates queue token when moving to a new date and releases old slot lock cleanly
    """
    client_ip = get_client_ip(request)
    appt = _verify_public_appointment_owner(
        booking_reference=booking_reference,
        patient_phone=req.patient_phone,
        manage_token=req.manage_token,
        client_ip=client_ip,
    )

    cur_status = (appt.get("status") or "").strip().lower()
    if cur_status == "cancelled":
        raise HTTPException(
            status_code=400,
            detail="Cancelled appointments cannot be edited. Please book a new appointment.",
        )
    if cur_status in ("completed", "in_consultation", "no_show"):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot reschedule an appointment with status '{cur_status}'.",
        )

    try:
        req_date = datetime.strptime(req.appointment_date.strip(), "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(status_code=422, detail="Invalid date format. Expected YYYY-MM-DD.")

    new_date_str = req_date.strftime("%Y-%m-%d")
    new_start = req.start_time.strip()
    if not re.match(r"^\d{2}:\d{2}$", new_start):
        raise HTTPException(status_code=422, detail="Invalid start time format. Expected HH:MM.")

    old_date = str(appt.get("appointment_date") or "")[:10]
    old_start = str(appt.get("start_time") or "").strip()
    if new_date_str == old_date and new_start == old_start:
        raise HTTPException(status_code=400, detail="Please select a different date or time slot.")

    h = catalyst_store.find_one("hospitals", id=appt.get("hospital_id"), is_active=True)
    if not h or not bool(h.get("is_published")):
        raise HTTPException(status_code=404, detail="Hospital is currently unavailable for online rescheduling.")

    b = catalyst_store.find_one("branches", id=appt.get("branch_id"), is_active=True)
    if not b:
        raise HTTPException(status_code=404, detail="Branch is no longer active.")

    assignment_id = appt.get("doctor_assignment_id")
    da = catalyst_store.find_one("doctor_assignments", id=assignment_id, is_active=True) if assignment_id else None
    if not da:
        raise HTTPException(status_code=404, detail="Doctor schedule is no longer active at this branch.")

    branch_tz = get_timezone_obj(b.get("timezone") or "Asia/Kolkata")
    today_in_branch = datetime.now(branch_tz).date()
    if req_date < today_in_branch:
        raise HTTPException(status_code=422, detail="Appointment date cannot be in the past.")
    if (req_date - today_in_branch).days > 90:
        raise HTTPException(status_code=422, detail="Appointments can only be scheduled up to 90 days ahead.")

    # Check if another non-cancelled appointment already holds this slot
    conflicting = [
        a
        for a in catalyst_store.select(
            "appointments",
            where={
                "doctor_assignment_id": assignment_id,
                "appointment_date": new_date_str,
                "start_time": new_start,
            },
        )
        if a.get("id") != appt.get("id") and (a.get("status") or "").lower() != "cancelled"
    ]
    if conflicting:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This time slot has already been booked. Please select another slot.",
        )

    # Verify the requested slot is genuinely part of the doctor's available schedule
    slot_result = _compute_slots_for_date(assignment_id, b["id"], h["id"], req_date, branch_tz)
    if slot_result.get("blocked"):
        raise HTTPException(
            status_code=400,
            detail=slot_result.get("message") or "Doctor is not available on the selected date.",
        )
    matched_slot = next(
        (s for s in (slot_result.get("slots") or []) if s.get("start_time") == new_start),
        None,
    )
    if not matched_slot:
        raise HTTPException(
            status_code=400,
            detail=slot_result.get("message") or "Selected time slot is not available for this doctor.",
        )
    canonical_end = matched_slot["end_time"]

    # Acquire atomic lock on NEW slot before mutating appointment or releasing old lock
    new_lock_key = f"{assignment_id}_{new_date_str}_{new_start}"
    old_lock_key = f"{assignment_id}_{old_date}_{old_start}"
    try:
        catalyst_store.acquire_slot_lock(
            new_lock_key,
            f"lock-{uuid.uuid4().hex[:12]}",
            appointment_id=appt["id"],
        )
    except CatalystDuplicateError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This time slot has already been booked. Please select another slot.",
        )

    new_digital_token = (
        _next_digital_token(appt["doctor_id"], new_date_str, exclude_appt_id=appt["id"])
        if new_date_str != old_date or not appt.get("digital_token")
        else str(appt.get("digital_token"))
    )
    now_iso = datetime.now(timezone.utc).isoformat()

    try:
        catalyst_store.update_by_rowid(
            "appointments",
            str(appt["ROWID"]),
            {
                "appointment_date": new_date_str,
                "start_time": new_start,
                "end_time": canonical_end,
                "time_slot": f"{new_start}-{canonical_end}",
                "digital_token": new_digital_token,
                "updated_at": now_iso,
            },
        )
    except CatalystDuplicateError:
        catalyst_store.release_slot_lock(new_lock_key)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This time slot has already been booked. Please select another slot.",
        )
    except Exception:
        catalyst_store.release_slot_lock(new_lock_key)
        raise

    # Release old slot lock so previous slot becomes bookable immediately
    if old_date and old_start and old_lock_key != new_lock_key:
        catalyst_store.release_slot_lock(old_lock_key)

    if bool(appt.get("whatsapp_consent")) and appt.get("patient_phone"):
        try:
            catalyst_store.insert(
                "whatsapp_notifications",
                {
                    "id": f"notif-resched-{uuid.uuid4().hex[:10]}",
                    "appointment_id": appt["id"],
                    "patient_id": appt.get("patient_id") or "guest",
                    "patient_phone": appt["patient_phone"],
                    "template_id": "canto_appointment_rescheduled_v1",
                    "template_params": json.dumps(
                        {
                            "patient_name": appt.get("patient_name") or "Patient",
                            "booking_reference": appt.get("booking_reference"),
                            "date": new_date_str,
                            "time": new_start,
                        }
                    ),
                    "simulated_message_id": f"sim_cpaas_{uuid.uuid4().hex[:10]}",
                    "status": "delivered",
                    "notification_status": "delivered",
                    "attempt_count": 1,
                    "submitted_at": now_iso,
                    "delivered_at": now_iso,
                    "created_at": now_iso,
                },
            )
        except Exception:
            pass

    return {
        "success": True,
        "appointment_id": appt["id"],
        "booking_reference": appt.get("booking_reference"),
        "digital_token": new_digital_token,
        "appointment_date": new_date_str,
        "start_time": new_start,
        "end_time": canonical_end,
        "status": "booked",
        "message": "Your appointment has been rescheduled.",
    }
