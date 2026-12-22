"""
CANTO Health Tech — Hospital Branches Router
100% backed by Zoho Catalyst Data Store (`branches`, `hospitals`, `branch_departments`, `departments`).
"""

import re
import secrets
from datetime import datetime, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from catalyst_store import catalyst_store
from auth import get_current_user, require_hospital_admin, get_doctor_affiliated_hospital_ids, UserContext
from hospital_profile_utils import validate_https_image_url, validate_https_url
from speciality_sync import (
    compute_branch_category_badge,
    get_branch_assigned_specialities_map,
    sync_branch_specialities,
)

router = APIRouter(prefix="/api/branches", tags=["Branches"])


class BranchItem(BaseModel):
    id: str
    hospital_id: str
    hospital_name: Optional[str] = None
    name: str
    slug: Optional[str] = None
    code: str
    address_line1: str
    city: str
    state: str
    postal_code: str
    timezone: str
    phone: str
    email: str
    image_url: Optional[str] = None
    map_url: Optional[str] = None
    category: Optional[str] = None
    operating_hours: Optional[str] = None
    emergency_phone: Optional[str] = None
    description: Optional[str] = None
    speciality_ids: List[str] = []
    specialities: List[dict] = []
    is_active: bool


@router.get("", response_model=List[BranchItem])
def list_branches(
    hospital_id: Optional[str] = None,
    user: UserContext = Depends(get_current_user),
):
    """List physical branches from Catalyst Data Store with default-deny tenant boundaries."""
    if not user.is_super_admin and not user.is_hospital_admin and not user.is_doctor:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Administrator or clinician role required to view branches.",
        )

    allowed_hospitals = set()
    if not user.is_super_admin:
        if user.is_hospital_admin:
            allowed_hospitals = set(user.hospital_ids)
        elif user.is_doctor:
            allowed_hospitals = get_doctor_affiliated_hospital_ids(None, user)

        if not allowed_hospitals:
            if hospital_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot access branches of another hospital.",
                )
            if user.is_hospital_admin:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: No hospital scope assigned.",
                )
            return []

        if hospital_id and hospital_id not in allowed_hospitals:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Cannot access branches of another hospital.",
            )

    hosps_by_id = {h["id"]: h for h in catalyst_store.list_all("hospitals")}
    rows = catalyst_store.select("branches", where={"is_active": True})
    if hospital_id:
        rows = [r for r in rows if r.get("hospital_id") == hospital_id]
    elif not user.is_super_admin:
        rows = [r for r in rows if r.get("hospital_id") in allowed_hospitals]

    rows.sort(key=lambda r: (r.get("name") or r.get("branch_name") or "").lower())
    specs_by_hosp: dict[str, dict[str, list[dict]]] = {}
    for r in rows:
        hid = r["hospital_id"]
        if hid not in specs_by_hosp:
            specs_by_hosp[hid] = get_branch_assigned_specialities_map(hid)

    items: List[BranchItem] = []
    for r in rows:
        bid = r["id"]
        hid = r["hospital_id"]
        specs = (specs_by_hosp.get(hid) or {}).get(bid, [])
        computed_cat = compute_branch_category_badge([s["name"] for s in specs])
        items.append(
            BranchItem(
                id=bid,
                hospital_id=hid,
                hospital_name=(hosps_by_id.get(hid) or {}).get("name"),
                name=r.get("name") or r.get("branch_name") or "",
                slug=r.get("slug"),
                code=r.get("code") or "",
                address_line1=r.get("address_line1") or r.get("address") or "",
                city=r.get("city") or "",
                state=r.get("state") or "",
                postal_code=r.get("postal_code") or "",
                timezone=r.get("timezone") or "Asia/Kolkata",
                phone=r.get("phone") or "",
                email=r.get("email") or "",
                image_url=r.get("image_url"),
                map_url=r.get("map_url"),
                category=computed_cat,
                operating_hours=r.get("operating_hours"),
                emergency_phone=r.get("emergency_phone"),
                description=r.get("description"),
                speciality_ids=[s["id"] for s in specs],
                specialities=specs,
                is_active=bool(r.get("is_active", True)),
            )
        )
    return items


@router.get("/{id}")
def get_branch_details(
    id: str,
    user: UserContext = Depends(get_current_user),
):
    """Get branch details with associated departments from Catalyst Data Store."""
    branch = catalyst_store.find_one("branches", id=id)
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found.")

    if not user.is_super_admin:
        if user.is_hospital_admin and branch["hospital_id"] in user.hospital_ids:
            pass
        elif user.is_doctor and branch["hospital_id"] in get_doctor_affiliated_hospital_ids(None, user):
            pass
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Cannot access branches of another hospital.",
            )

    hosp = catalyst_store.find_one("hospitals", id=branch["hospital_id"]) or {}
    branch_out = dict(branch)
    branch_out["hospital_name"] = hosp.get("name")
    branch_out["hospital_slug"] = hosp.get("slug")
    specs = get_branch_assigned_specialities_map(branch["hospital_id"]).get(id, [])
    branch_out["speciality_ids"] = [s["id"] for s in specs]
    branch_out["specialities"] = specs
    branch_out["category"] = compute_branch_category_badge([s["name"] for s in specs])

    depts_by_id = {d["id"]: d for d in catalyst_store.list_all("departments")}
    bds = catalyst_store.select("branch_departments", where={"branch_id": id, "is_active": True})
    departments = []
    for bd in bds:
        d = depts_by_id.get(bd.get("department_id"))
        if d:
            departments.append(
                {
                    "id": d["id"],
                    "name": d.get("name"),
                    "code": d.get("code"),
                    "description": d.get("description"),
                    "branch_department_id": bd["id"],
                    "floor_location": bd.get("floor_location"),
                }
            )
    departments.sort(key=lambda x: (x.get("name") or "").lower())

    return {
        "branch": branch_out,
        "departments": departments,
    }


class CreateBranchRequest(BaseModel):
    hospital_id: str
    name: str
    code: Optional[str] = None
    slug: Optional[str] = None
    address_line1: str
    city: str = ""
    state: str = ""
    postal_code: str = ""
    timezone: str = "Asia/Kolkata"
    phone: str
    email: str = ""
    image_url: Optional[str] = None
    map_url: Optional[str] = None
    category: Optional[str] = None
    operating_hours: Optional[str] = None
    emergency_phone: Optional[str] = None
    description: Optional[str] = None
    speciality_ids: Optional[List[str]] = None


class UpdateBranchRequest(BaseModel):
    name: Optional[str] = None
    address_line1: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    postal_code: Optional[str] = None
    timezone: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    image_url: Optional[str] = None
    map_url: Optional[str] = None
    category: Optional[str] = None
    operating_hours: Optional[str] = None
    emergency_phone: Optional[str] = None
    description: Optional[str] = None
    speciality_ids: Optional[List[str]] = None
    is_active: Optional[bool] = None


@router.post("", status_code=201)
def create_branch(
    req: CreateBranchRequest,
    user: UserContext = Depends(require_hospital_admin),
):
    """Creates a new branch in Catalyst Data Store with auto-generated slug and unique code."""
    if not user.is_super_admin and req.hospital_id not in user.hospital_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot create branches for another hospital.",
        )

    cleaned_image_url = validate_https_image_url(req.image_url, "image_url") if req.image_url is not None else None
    cleaned_map_url = validate_https_url(req.map_url, "map_url") if req.map_url is not None else None

    hosp = catalyst_store.find_one("hospitals", id=req.hospital_id)
    if not hosp:
        raise HTTPException(status_code=404, detail="Parent hospital not found.")

    now_iso = datetime.now(timezone.utc).isoformat()
    br_id = f"branch-{secrets.token_hex(4)}"
    raw_slug = req.slug or re.sub(r"[^a-z0-9]+", "-", req.name.lower()).strip("-") or f"branch-{secrets.token_hex(3)}"
    # Ensure unique slug within this hospital
    existing_slugs = {
        (b.get("slug") or "").lower()
        for b in catalyst_store.select("branches", where={"hospital_id": req.hospital_id})
    }
    final_slug = raw_slug
    idx = 1
    while final_slug.lower() in existing_slugs:
        final_slug = f"{raw_slug}-{idx}"
        idx += 1

    code = req.code or f"BR-{final_slug.upper()[:6]}-{secrets.randbelow(900)+100}"
    branch_email = (req.email or "").strip() or (hosp.get("contact_email") or "")

    # Pre-validate speciality_ids before inserting the branch
    requested_spec_ids = list(req.speciality_ids) if req.speciality_ids is not None else []
    if requested_spec_ids:
        hs_rows = catalyst_store.select("hospital_specialities", where={"hospital_id": req.hospital_id})
        valid_sids = {hs["speciality_id"] for hs in hs_rows if hs.get("speciality_id")}
        for sid in requested_spec_ids:
            if str(sid or "").strip() and str(sid).strip() not in valid_sids:
                raise HTTPException(status_code=422, detail=f"Speciality '{sid}' does not belong to this hospital.")

    created = catalyst_store.insert(
        "branches",
        {
            "id": br_id,
            "hospital_id": req.hospital_id,
            "name": req.name.strip(),
            "branch_name": req.name.strip(),
            "code": code,
            "slug": final_slug,
            "address": req.address_line1.strip(),
            "address_line1": req.address_line1.strip(),
            "city": req.city.strip(),
            "state": req.state.strip(),
            "postal_code": req.postal_code.strip(),
            "timezone": req.timezone,
            "phone": req.phone.strip(),
            "email": branch_email,
            "image_url": cleaned_image_url,
            "map_url": cleaned_map_url,
            "category": None,
            "operating_hours": req.operating_hours.strip() if req.operating_hours and req.operating_hours.strip() else None,
            "emergency_phone": req.emergency_phone.strip() if req.emergency_phone and req.emergency_phone.strip() else None,
            "description": req.description.strip() if req.description and req.description.strip() else None,
            "is_active": True,
            "status": "active",
            "created_at": now_iso,
        },
    )
    if requested_spec_ids:
        spec_names = sync_branch_specialities(req.hospital_id, br_id, requested_spec_ids)
        computed_cat = compute_branch_category_badge(spec_names)
        if computed_cat and created.get("ROWID"):
            created = catalyst_store.update_by_rowid("branches", str(created["ROWID"]), {"category": computed_cat})
    specs = get_branch_assigned_specialities_map(req.hospital_id).get(br_id, [])
    created_out = dict(created)
    created_out["speciality_ids"] = [s["id"] for s in specs]
    created_out["specialities"] = specs
    created_out["category"] = compute_branch_category_badge([s["name"] for s in specs])

    from routers.patient_flow import invalidate_landing_cache
    invalidate_landing_cache(hospital_id=req.hospital_id, slug=hosp.get("slug"))
    return {"success": True, "branch": created_out}


@router.put("/{id}")
def update_branch(
    id: str,
    req: UpdateBranchRequest,
    user: UserContext = Depends(require_hospital_admin),
):
    """Updates branch metadata, Stratus profile image, and location map link in Catalyst Data Store."""
    existing = catalyst_store.find_one("branches", id=id)
    if not existing:
        raise HTTPException(status_code=404, detail="Branch not found.")

    if not user.is_super_admin and existing["hospital_id"] not in user.hospital_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot update branches of another hospital.",
        )

    updates = {}
    if req.name is not None:
        if not req.name.strip():
            raise HTTPException(status_code=422, detail="Branch name cannot be empty.")
        updates["name"] = req.name.strip()
        updates["branch_name"] = req.name.strip()
    if req.address_line1 is not None:
        updates["address_line1"] = req.address_line1.strip()
        updates["address"] = req.address_line1.strip()
    if req.city is not None:
        updates["city"] = req.city.strip()
    if req.state is not None:
        updates["state"] = req.state.strip()
    if req.postal_code is not None:
        updates["postal_code"] = req.postal_code.strip()
    if req.timezone is not None:
        updates["timezone"] = req.timezone.strip()
    if req.phone is not None:
        updates["phone"] = req.phone.strip()
    if req.email is not None:
        updates["email"] = req.email.strip()
    if req.image_url is not None:
        updates["image_url"] = validate_https_image_url(req.image_url, "image_url")
    if req.map_url is not None:
        updates["map_url"] = validate_https_url(req.map_url, "map_url")
    if req.operating_hours is not None:
        updates["operating_hours"] = req.operating_hours.strip() or None
    if req.emergency_phone is not None:
        updates["emergency_phone"] = req.emergency_phone.strip() or None
    if req.description is not None:
        updates["description"] = req.description.strip() or None
    if req.is_active is not None:
        updates["is_active"] = bool(req.is_active)
        updates["status"] = "active" if req.is_active else "inactive"

    if req.speciality_ids is not None:
        spec_names = sync_branch_specialities(existing["hospital_id"], id, req.speciality_ids)
        updates["category"] = compute_branch_category_badge(spec_names)

    updated = (
        catalyst_store.update_by_rowid("branches", str(existing["ROWID"]), updates)
        if updates
        else existing
    )
    specs = get_branch_assigned_specialities_map(existing["hospital_id"]).get(id, [])
    updated_out = dict(updated)
    updated_out["speciality_ids"] = [s["id"] for s in specs]
    updated_out["specialities"] = specs
    updated_out["category"] = compute_branch_category_badge([s["name"] for s in specs])

    from routers.patient_flow import invalidate_landing_cache
    invalidate_landing_cache(hospital_id=existing["hospital_id"])
    return {"success": True, "branch": updated_out}
