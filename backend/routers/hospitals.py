import json
import re
import secrets
from typing import List, Optional, Any, Dict
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict, Field

from catalyst_store import catalyst_store, CatalystDuplicateError
from auth import (
    get_current_user,
    require_hospital_admin,
    require_super_admin,
    require_any_role,
    get_doctor_affiliated_hospital_ids,
    UserContext,
)
from speciality_sync import (
    normalize_speciality_name,
    generate_hospital_speciality_slug,
    resolve_hospital_speciality,
    sync_speciality_doctors_two_way,
    check_speciality_deactivate_or_delete_guards,
    list_hospital_specialities_with_doctors,
    compute_branch_category_badge,
    get_branch_assigned_specialities_map,
)
from hospital_profile_utils import (
    strip_html_preserve_breaks,
    validate_hospital_quote,
    validate_hospital_subtitle,
    validate_hospital_highlights,
    validate_focus_text,
    validate_hero_layout,
    validate_landing_template,
    validate_https_image_url,
    validate_https_url,
    extract_doctor_social_urls,
    extract_doctor_instagram_pip_fields,
    validate_social_links,
    parse_social_links,
    _format_checklist_result,
)

router = APIRouter(prefix="/api/hospitals", tags=["Hospitals"])


def _parse_accreditations(raw: Any) -> List[str]:
    if not raw:
        return []
    if isinstance(raw, list):
        return raw
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, list) else []
    except Exception:
        return []


def _compute_publish_checklist(
    hospital_id: str,
    pending_quote: Optional[str] = None,
    hospital_row: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Evaluates hospital-admin publish prerequisites against Zoho Catalyst Data Store."""
    if pending_quote is not None:
        effective_quote = strip_html_preserve_breaks(pending_quote)
    else:
        row = hospital_row or catalyst_store.find_one("hospitals", id=hospital_id)
        effective_quote = strip_html_preserve_breaks(row.get("quote") if row else "")
    has_quote = len(effective_quote) > 0

    active_branches = catalyst_store.select(
        "branches", where={"hospital_id": hospital_id, "is_active": True}
    )
    active_branch_ids = {b["id"] for b in active_branches if b.get("id")}
    has_branch = len(active_branch_ids) > 0

    has_schedule = False
    if active_branch_ids:
        active_bds = {
            bd["id"]
            for bd in catalyst_store.list_all("branch_departments")
            if bd.get("branch_id") in active_branch_ids
        }
        active_da_ids = {
            da["id"]
            for da in catalyst_store.select("doctor_assignments", where={"is_active": True})
            if da.get("branch_department_id") in active_bds
            or da.get("branch_id") in active_branch_ids
        }
        if active_da_ids:
            active_rules = catalyst_store.select("schedule_rules", where={"is_active": True})
            has_schedule = any(sr.get("doctor_assignment_id") in active_da_ids for sr in active_rules)

    return _format_checklist_result(has_quote, has_branch, has_schedule)


class HospitalSummary(BaseModel):
    id: str
    name: str
    legal_name: str
    license_number: str
    slug: str
    tagline: Optional[str] = None
    description: Optional[str] = None
    logo_url: Optional[str] = None
    cover_image_url: Optional[str] = None
    website_url: Optional[str] = None
    contact_email: str
    contact_phone: str
    city: str
    state: str
    postal_code: Optional[str] = None
    timezone: str
    accreditations: List[str]
    quote: Optional[str] = None
    about: Optional[str] = None
    hero_image_url: Optional[str] = None
    hero_layout: str = "image_right"
    landing_template: str = "default"
    is_published: bool = False
    is_active: bool
    branch_count: int
    doctor_count: int


@router.get("", response_model=List[HospitalSummary])
def list_hospitals(user: UserContext = Depends(get_current_user)):
    """
    List all active hospitals with physical branch counts and accredited doctor counts.
    Accreditations are strictly verified and never defaulted.
    Hospital admins see their assigned hospitals; super admins see all.
    """
    allowed_hosp_ids = None
    if not user.is_super_admin:
        if user.is_hospital_admin:
            if not user.hospital_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: No hospital scope assigned.",
                )
            allowed_hosp_ids = set(user.hospital_ids)
        elif user.is_doctor:
            aff_hosps = get_doctor_affiliated_hospital_ids(None, user)
            if not aff_hosps:
                return []
            allowed_hosp_ids = set(aff_hosps)
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Administrator or clinician role required.",
            )

    rows = catalyst_store.select("hospitals", where={"is_active": True})
    if allowed_hosp_ids is not None:
        rows = [r for r in rows if r.get("id") in allowed_hosp_ids]
    rows.sort(key=lambda r: (r.get("name") or ""))

    all_branches = catalyst_store.list_all("branches")
    branch_by_id = {b["id"]: b for b in all_branches if b.get("id")}
    branch_counts: Dict[str, int] = {}
    for b in all_branches:
        hid = b.get("hospital_id")
        if hid and bool(b.get("is_active", True)):
            branch_counts[hid] = branch_counts.get(hid, 0) + 1

    bd_to_branch = {
        bd["id"]: bd.get("branch_id")
        for bd in catalyst_store.list_all("branch_departments")
        if bd.get("id")
    }
    hosp_doctors: Dict[str, set] = {}
    for da in catalyst_store.select("doctor_assignments", where={"is_active": True}):
        br_id = bd_to_branch.get(da.get("branch_department_id") or "") or da.get("branch_id")
        br = branch_by_id.get(br_id or "")
        if br and br.get("hospital_id") and da.get("doctor_id"):
            hosp_doctors.setdefault(br["hospital_id"], set()).add(da["doctor_id"])

    result = []
    for r in rows:
        hid = r["id"]
        result.append(
            HospitalSummary(
                id=hid,
                name=r.get("name") or "",
                legal_name=r.get("legal_name") or "",
                license_number=r.get("license_number") or "",
                slug=r.get("slug") or "",
                tagline=r.get("tagline"),
                description=r.get("description"),
                logo_url=r.get("logo_url"),
                cover_image_url=r.get("cover_image_url"),
                website_url=r.get("website_url"),
                contact_email=r.get("contact_email") or "",
                contact_phone=r.get("contact_phone") or r.get("phone") or "",
                city=r.get("city") or "",
                state=r.get("state") or "",
                postal_code=r.get("postal_code"),
                timezone=r.get("timezone") or "Asia/Kolkata",
                accreditations=_parse_accreditations(r.get("accreditations")),
                quote=r.get("quote"),
                about=r.get("about"),
                hero_image_url=r.get("hero_image_url"),
                hero_layout=r.get("hero_layout") or "image_right",
                landing_template=r.get("landing_template") or "default",
                is_published=bool(r.get("is_published", False)),
                is_active=bool(r.get("is_active", True)),
                branch_count=branch_counts.get(hid, 0),
                doctor_count=len(hosp_doctors.get(hid, set())),
            )
        )
    return result


@router.get("/{slug}")
def get_hospital_by_slug(slug: str, user: UserContext = Depends(get_current_user)):
    """
    Retrieves full hospital profile including physical branches, clinical departments,
    and board-certified clinicians assigned to this facility.
    Enforces tenant boundaries for hospital administrators.
    """
    all_hosps = catalyst_store.list_all("hospitals")
    h = next((x for x in all_hosps if x.get("slug") == slug or x.get("id") == slug), None)

    if not h:
        raise HTTPException(status_code=404, detail="Hospital not found.")

    if not user.is_super_admin and (not user.is_hospital_admin or h["id"] not in user.hospital_ids):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot access details of another hospital.",
        )

    hosp_id = h["id"]
    acc_list = _parse_accreditations(h.get("accreditations"))

    # Active branches sorted by name
    all_hosp_branches = catalyst_store.select("branches", where={"hospital_id": hosp_id})
    branch_by_id = {b["id"]: b for b in all_hosp_branches if b.get("id")}
    branch_specs_map = get_branch_assigned_specialities_map(hosp_id)
    active_branches = []
    for b in all_hosp_branches:
        if not bool(b.get("is_active", True)):
            continue
        b_copy = dict(b)
        b_specs = branch_specs_map.get(b["id"], [])
        b_copy["specialities"] = b_specs
        b_copy["speciality_ids"] = [s["id"] for s in b_specs]
        b_copy["category"] = compute_branch_category_badge([s["name"] for s in b_specs])
        active_branches.append(b_copy)
    active_branches.sort(key=lambda b: (b.get("name") or ""))

    # Hospital-scoped specialities strictly from hospital_specialities (never global catalog)
    specialities_list = list_hospital_specialities_with_doctors(None, hosp_id, include_inactive=True)

    # Hydrate doctors assigned to this hospital
    bds_by_id = {
        bd["id"]: bd
        for bd in catalyst_store.list_all("branch_departments")
        if bd.get("branch_id") in branch_by_id
    }
    depts_by_id = {d["id"]: d for d in catalyst_store.list_all("departments") if d.get("id")}
    docs_by_id = {
        d["id"]: d
        for d in catalyst_store.list_all("doctors")
        if d.get("id") and str(d.get("status") or "active").strip().lower() not in ("deleted", "archived")
    }
    users_by_id = {u["id"]: u for u in catalyst_store.list_all("users") if u.get("id")}
    hs_by_sid = {
        hs["speciality_id"]: hs
        for hs in catalyst_store.select("hospital_specialities", where={"hospital_id": hosp_id})
        if hs.get("speciality_id")
    }
    specs_by_id = {s["id"]: s for s in catalyst_store.list_all("specialities") if s.get("id")}
    hds_by_doc = {
        r["doctor_id"]: r.get("slug")
        for r in catalyst_store.select("hospital_doctor_slugs", where={"hospital_id": hosp_id})
        if r.get("doctor_id")
    }
    active_ds_rows = catalyst_store.select("doctor_specialities", where={"is_active": True})
    ds_by_doc: Dict[str, List[Dict[str, Any]]] = {}
    for ds in active_ds_rows:
        if ds.get("hospital_id") in (None, "", hosp_id) and ds.get("doctor_id"):
            ds_by_doc.setdefault(ds["doctor_id"], []).append(ds)

    def _parse_json_list_or_csv(raw: Any) -> List[str]:
        if raw is None:
            return []
        if isinstance(raw, list):
            return [str(x).strip() for x in raw if str(x).strip()]
        if isinstance(raw, str):
            s = raw.strip()
            if not s:
                return []
            try:
                parsed = json.loads(s)
                if isinstance(parsed, list):
                    return [str(x).strip() for x in parsed if str(x).strip()]
            except Exception:
                pass
            return [x.strip() for x in s.split(",") if x.strip()]
        return []

    def _resolve_spec_dict(sid: str) -> Optional[Dict[str, Any]]:
        sp = specs_by_id.get(sid)
        hs = hs_by_sid.get(sid)
        if not sp and not hs:
            return None
        name = ((hs.get("name") or "").strip() if hs else "") or (sp.get("name") if sp else "") or ""
        sp_slug = ((hs.get("slug") or "").strip() if hs else "") or (sp.get("slug") if sp else "") or ""
        icon = (hs.get("icon_name") if hs else None) or (sp.get("icon_name") if sp else None) or "Stethoscope"
        return {"id": sid, "name": name, "slug": sp_slug, "icon_name": icon}

    assignment_rows = []
    for da in catalyst_store.select("doctor_assignments", where={"is_active": True}):
        bd = bds_by_id.get(da.get("branch_department_id") or "")
        if not bd:
            continue
        br = branch_by_id.get(bd.get("branch_id") or "")
        dept = depts_by_id.get(bd.get("department_id") or "")
        doc = docs_by_id.get(da.get("doctor_id") or "")
        prof = users_by_id.get(doc["id"]) if doc else None
        if not (br and dept and doc and prof):
            continue
        as_sid = da.get("speciality_id")
        as_spec = _resolve_spec_dict(as_sid) if as_sid else None
        fee = da.get("consultation_fee") if da.get("consultation_fee") is not None else doc.get("consultation_fee")
        assignment_rows.append(
            {
                "id": doc["id"],
                "first_name": prof.get("first_name") or "",
                "last_name": prof.get("last_name") or "",
                "email": prof.get("email"),
                "phone": prof.get("phone"),
                "avatar_url": prof.get("avatar_url") or doc.get("avatar_url"),
                "qualification": doc.get("qualification"),
                "experience_years": doc.get("experience_years"),
                "bio": doc.get("bio"),
                "medical_license_number": doc.get("medical_license_number"),
                "languages": _parse_json_list_or_csv(doc.get("languages")),
                "expertise_areas": _parse_json_list_or_csv(doc.get("areas_of_expertise")),
                "areas_of_expertise": _parse_json_list_or_csv(doc.get("areas_of_expertise")),
                "social_urls": {**extract_doctor_social_urls(doc), **extract_doctor_instagram_pip_fields(doc)},
                "invite_status": (
                    "Deactivated"
                    if prof.get("is_active") is False
                    else (
                        "Active"
                        if (prof.get("password_hash") and str(prof["password_hash"]).strip())
                        else "Pending"
                    )
                ),
                "has_password": bool(prof.get("password_hash") and str(prof["password_hash"]).strip()),
                "login_active": prof.get("is_active") is not False,
                "username": prof.get("username") or prof.get("email") or "",
                "last_login_at": prof.get("last_login_at"),
                "consultation_fee": fee,
                "consultation_mode": da.get("consultation_mode"),
                "branch_id": br["id"],
                "branch_name": br.get("name"),
                "department_name": dept.get("name"),
                "assignment_speciality_id": as_sid,
                "assignment_speciality_name": as_spec["name"] if as_spec else None,
                "assignment_id": da["id"],
                "doctor_slug": hds_by_doc.get(doc["id"]),
            }
        )
    assignment_rows.sort(key=lambda r: (r.get("first_name") or ""))

    from slug_utils import generate_doctor_slug

    doc_map: Dict[str, Dict[str, Any]] = {}
    for row in assignment_rows:
        doc_id = row["id"]
        if doc_id not in doc_map:
            spec_list: List[Dict[str, Any]] = []
            for ds in ds_by_doc.get(doc_id, []):
                sid = ds.get("speciality_id")
                if not sid or sid not in specs_by_id:
                    continue
                resolved = _resolve_spec_dict(sid)
                if resolved:
                    resolved["is_primary"] = bool(ds.get("is_primary"))
                    spec_list.append(resolved)
            spec_list.sort(key=lambda s: (0 if s.get("is_primary") else 1, (s.get("name") or "").lower()))

            if not spec_list and row["assignment_speciality_id"]:
                as_sp = _resolve_spec_dict(row["assignment_speciality_id"])
                if as_sp:
                    as_sp["is_primary"] = True
                    spec_list.append(as_sp)

            resolved_doc_slug = row["doctor_slug"] or generate_doctor_slug(
                f"{row['first_name']} {row['last_name']}"
            )
            primary_spec = next(
                (sp for sp in spec_list if sp.get("is_primary")),
                spec_list[0] if spec_list else None,
            )
            doc_map[doc_id] = {
                "id": doc_id,
                "doctor_slug": resolved_doc_slug,
                "booking_url": f"/{h['slug']}/{resolved_doc_slug}",
                "profile": {
                    "id": doc_id,
                    "first_name": row["first_name"],
                    "last_name": row["last_name"],
                    "email": row["email"],
                    "phone": row["phone"],
                    "avatar_url": row["avatar_url"],
                },
                "qualification": row["qualification"],
                "experience_years": row["experience_years"],
                "bio": row["bio"],
                "medical_license_number": row["medical_license_number"],
                "languages": row.get("languages") or [],
                "expertise_areas": row.get("expertise_areas") or [],
                "areas_of_expertise": row.get("areas_of_expertise") or [],
                "speciality_id": primary_spec["id"] if primary_spec else None,
                "speciality_name": primary_spec["name"] if primary_spec else None,
                "additional_specialities": [
                    sp["name"]
                    for sp in spec_list
                    if not primary_spec or sp["id"] != primary_spec["id"]
                ],
                "speciality_ids": [sp["id"] for sp in spec_list],
                "specialities": spec_list,
                "invite_status": row.get("invite_status") or "Pending",
                "has_password": bool(row.get("has_password")),
                "login_active": row.get("login_active", True),
                "username": row.get("username") or row.get("email") or "",
                "last_login_at": row.get("last_login_at"),
                **(row.get("social_urls") or {}),
                "assignments": [],
            }
        elif row["assignment_speciality_id"] and not any(
            sp["id"] == row["assignment_speciality_id"] for sp in doc_map[doc_id]["specialities"]
        ):
            as_sp = _resolve_spec_dict(row["assignment_speciality_id"])
            if as_sp:
                as_sp["is_primary"] = False
                doc_map[doc_id]["specialities"].append(as_sp)
                doc_map[doc_id]["speciality_ids"].append(as_sp["id"])
                if not doc_map[doc_id]["speciality_name"]:
                    doc_map[doc_id]["speciality_name"] = as_sp["name"]
                    doc_map[doc_id]["speciality_id"] = as_sp["id"]
                else:
                    doc_map[doc_id]["additional_specialities"].append(as_sp["name"])

        doc_map[doc_id]["assignments"].append(
            {
                "id": row["assignment_id"],
                "branch_id": row["branch_id"],
                "branch_name": row["branch_name"],
                "department_name": row["department_name"],
                "speciality_id": row["assignment_speciality_id"],
                "speciality_name": row["assignment_speciality_name"],
                "consultation_fee": row["consultation_fee"],
                "consultation_mode": row["consultation_mode"],
            }
        )

    # Include doctors belonging to this hospital who do not have a branch assignment yet
    for doc_id, doc in docs_by_id.items():
        if doc.get("hospital_id") != hosp_id or doc_id in doc_map:
            continue
        prof = users_by_id.get(doc_id)
        if not prof:
            continue
        ds_rows = ds_by_doc.get(doc_id, [])
        spec_list = []
        primary_spec_name = ""
        primary_spec_id = None
        addl_specs = []
        for ds in ds_rows:
            sp = _resolve_spec_dict(ds["speciality_id"])
            if sp:
                sp["is_primary"] = bool(ds.get("is_primary"))
                spec_list.append(sp)
                if sp["is_primary"] and not primary_spec_name:
                    primary_spec_name = sp["name"]
                    primary_spec_id = sp["id"]
                else:
                    addl_specs.append(sp["name"])
        if not primary_spec_name and doc.get("speciality_id") and doc.get("speciality_id") != "unassigned":
            sp = _resolve_spec_dict(doc["speciality_id"])
            if sp:
                sp["is_primary"] = True
                spec_list.insert(0, sp)
                primary_spec_name = sp["name"]
                primary_spec_id = sp["id"]
        doc_map[doc_id] = {
            "id": doc_id,
            "first_name": prof.get("first_name") or "",
            "last_name": prof.get("last_name") or "",
            "email": prof.get("email"),
            "phone": prof.get("phone"),
            "avatar_url": prof.get("avatar_url") or doc.get("avatar_url"),
            "qualification": doc.get("qualification"),
            "experience_years": doc.get("experience_years"),
            "bio": doc.get("bio"),
            "medical_license_number": doc.get("medical_license_number"),
            "consultation_fee": doc.get("consultation_fee"),
            "slug": hds_by_doc.get(doc_id),
            "speciality_id": primary_spec_id,
            "speciality_name": primary_spec_name,
            "additional_specialities": addl_specs,
            "speciality_ids": [sp["id"] for sp in spec_list],
            "specialities": spec_list,
            "invite_status": (
                "Deactivated"
                if prof.get("is_active") is False
                else (
                    "Active"
                    if (prof.get("password_hash") and str(prof["password_hash"]).strip())
                    else "Pending"
                )
            ),
            "has_password": bool(prof.get("password_hash") and str(prof["password_hash"]).strip()),
            "login_active": prof.get("is_active") is not False,
            "username": prof.get("username") or prof.get("email") or "",
            "last_login_at": prof.get("last_login_at"),
            **extract_doctor_social_urls(doc),
            **extract_doctor_instagram_pip_fields(doc),
            "assignments": [],
            "needs_branch_assignment": True,
        }

    return {
        "hospital": {
            "id": hosp_id,
            "name": h.get("name"),
            "legal_name": h.get("legal_name"),
            "license_number": h.get("license_number"),
            "slug": h.get("slug"),
            "tagline": h.get("tagline"),
            "description": h.get("description"),
            "logo_url": h.get("logo_url"),
            "cover_image_url": h.get("cover_image_url"),
            "website_url": h.get("website_url"),
            "contact_email": h.get("contact_email"),
            "contact_phone": h.get("contact_phone") or h.get("phone"),
            "city": h.get("city"),
            "state": h.get("state"),
            "postal_code": h.get("postal_code"),
            "timezone": h.get("timezone"),
            "accreditations": acc_list,
            "social_links": parse_social_links(h.get("social_links")),
            "is_active": bool(h.get("is_active", True)),
        },
        "branches": active_branches,
        "specialities": specialities_list,
        "departments": specialities_list,
        "doctors": list(doc_map.values()),
        "license": __import__("licensing").get_hospital_license_summary(hosp_id),
    }


class CreateHospitalRequest(BaseModel):
    name: str
    legal_name: Optional[str] = None
    license_number: Optional[str] = None
    slug: Optional[str] = None
    tagline: Optional[str] = None
    description: Optional[str] = None
    contact_email: str
    contact_phone: str
    city: str = ""
    state: str = ""
    postal_code: Optional[str] = ""
    timezone: str = "Asia/Kolkata"
    logo_url: Optional[str] = None
    cover_image_url: Optional[str] = None
    website_url: Optional[str] = None
    initial_branch_name: Optional[str] = None


@router.post("", status_code=status.HTTP_201_CREATED)
def create_hospital(
    req: CreateHospitalRequest,
    user: UserContext = Depends(require_super_admin),
):
    """
    Creates a new hospital with unified name-derived, collision-resistant slug and initial branch.
    Only super_admin can create new hospitals.
    """
    from slug_utils import generate_unique_slug, normalize_slug, validate_slug

    now_iso = datetime.now(timezone.utc).isoformat()
    hosp_id = f"hosp-{secrets.token_hex(4)}"

    db_reserved = [r["slug"] for r in catalyst_store.list_all("reserved_slugs") if r.get("slug")]
    existing_slugs = {
        (h.get("slug") or "").strip().lower() for h in catalyst_store.list_all("hospitals")
    }

    def is_hosp_slug_taken(candidate: str) -> bool:
        return candidate.strip().lower() in existing_slugs

    if req.slug and req.slug.strip():
        try:
            final_slug = validate_slug(req.slug, reserved_extra=db_reserved)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
        if is_hosp_slug_taken(final_slug):
            raise HTTPException(
                status_code=409, detail=f"Hospital slug '{final_slug}' is already taken."
            )
    else:
        final_slug = generate_unique_slug(req.name, is_hosp_slug_taken, reserved_extra=db_reserved)

    legal_name = req.legal_name or f"{req.name} Healthcare Private Limited"
    lic_num = req.license_number or f"REG-KA-{datetime.now().year}-{secrets.randbelow(9000)+1000}"

    try:
        catalyst_store.insert(
            "hospitals",
            {
                "id": hosp_id,
                "name": req.name,
                "legal_name": legal_name,
                "license_number": lic_num,
                "slug": final_slug,
                "tagline": req.tagline,
                "description": req.description or "Premier tertiary healthcare facility.",
                "logo_url": req.logo_url or "/CANTO.png",
                "cover_image_url": req.cover_image_url,
                "website_url": req.website_url,
                "contact_email": req.contact_email,
                "contact_phone": req.contact_phone,
                "phone": req.contact_phone,
                "city": req.city,
                "state": req.state,
                "postal_code": req.postal_code,
                "timezone": req.timezone,
                "accreditations": "[]",
                "social_links": "{}",
                "hero_layout": "image_right",
                "landing_template": "default",
                "is_published": False,
                "is_active": True,
                "status": "active",
                "is_demo": False,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
    except CatalystDuplicateError:
        raise HTTPException(
            status_code=409, detail=f"Hospital slug '{final_slug}' is already taken."
        )

    # Create initial main branch
    br_name = req.initial_branch_name or f"{req.name} Main Branch"
    br_slug = normalize_slug(br_name, fallback=f"branch-{secrets.token_hex(3)}")
    br_id = f"branch-{secrets.token_hex(4)}"
    br_code = f"BR-{final_slug.upper()[:6]}-{secrets.randbelow(900)+100}"
    br_address = f"Main Medical Campus, {req.city}"

    catalyst_store.insert(
        "branches",
        {
            "id": br_id,
            "hospital_id": hosp_id,
            "name": br_name,
            "branch_name": br_name,
            "code": br_code,
            "slug": br_slug,
            "address_line1": br_address,
            "address": br_address,
            "city": req.city,
            "state": req.state,
            "postal_code": req.postal_code or "560001",
            "timezone": req.timezone,
            "phone": req.contact_phone,
            "email": req.contact_email,
            "is_active": True,
            "status": "active",
            "created_at": now_iso,
        },
    )

    return {
        "success": True,
        "hospital": {
            "id": hosp_id,
            "name": req.name,
            "slug": final_slug,
            "contact_email": req.contact_email,
            "contact_phone": req.contact_phone,
        },
        "branch": {
            "id": br_id,
            "name": br_name,
            "slug": br_slug,
            "code": br_code,
        },
    }


class UpdateHospitalRequest(BaseModel):
    name: Optional[str] = None
    slug: Optional[str] = None
    description: Optional[str] = None
    city: Optional[str] = None
    license_number: Optional[str] = None
    logo_url: Optional[str] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    quote: Optional[str] = None
    about: Optional[str] = None
    hero_image_url: Optional[str] = None
    hero_layout: Optional[str] = None
    landing_template: Optional[str] = None
    is_published: Optional[bool] = None
    is_active: Optional[bool] = None


class HospitalProfileUpdateRequest(BaseModel):
    slug: Optional[str] = None
    quote: Optional[str] = None
    subtitle: Optional[str] = None
    about: Optional[str] = None
    hero_image_url: Optional[str] = None
    logo_url: Optional[str] = None
    highlights: Optional[List[Dict[str, str]]] = None
    focus_text: Optional[str] = None
    focus_image_url: Optional[str] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    social_links: Optional[Dict[str, Optional[str]]] = None
    hero_layout: Optional[str] = None
    landing_template: Optional[str] = None
    is_published: Optional[bool] = None


class HospitalSpecialityPayload(BaseModel):
    name: str
    description: Optional[str] = None
    icon_name: Optional[str] = "Stethoscope"
    is_active: Optional[bool] = True
    doctor_ids: Optional[List[str]] = None
    remove_from_additional: Optional[bool] = False


@router.get("/{hospital_id}/specialities")
def list_hospital_specialities_endpoint(
    hospital_id: str,
    include_inactive: bool = Query(True),
    user: UserContext = Depends(get_current_user),
):
    """
    Lists per-hospital specialities strictly from `hospital_specialities` for `hospital_id`.
    Enforces strict cross-tenant isolation (403 if hospital_admin/doctor queries another hospital).
    """
    if not user.is_super_admin:
        if user.is_hospital_admin:
            if hospital_id not in user.hospital_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot read specialities of another hospital.",
                )
        elif user.is_doctor:
            if hospital_id not in get_doctor_affiliated_hospital_ids(None, user):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot read specialities of another hospital.",
                )
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Insufficient permissions.",
            )

    hosp = catalyst_store.find_one("hospitals", id=hospital_id)
    if not hosp:
        raise HTTPException(status_code=404, detail="Hospital not found.")

    items = list_hospital_specialities_with_doctors(
        None, hospital_id, include_inactive=include_inactive
    )
    return {"success": True, "hospital_id": hospital_id, "specialities": items}


@router.post("/{hospital_id}/specialities", status_code=201)
def create_hospital_speciality(
    hospital_id: str,
    req: HospitalSpecialityPayload,
    user: UserContext = Depends(require_hospital_admin),
):
    """
    Creates a clinical speciality strictly owned by `hospital_id` in `hospital_specialities`
    and syncs assigned doctors via `doctor_specialities`.
    Rejects case-insensitive trimmed duplicates within the same hospital (409).
    """
    if not user.is_super_admin and hospital_id not in user.hospital_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot manage specialities for another hospital.",
        )

    clean_name = normalize_speciality_name(req.name)
    now_iso = datetime.now(timezone.utc).isoformat()

    hosp = catalyst_store.find_one("hospitals", id=hospital_id)
    if not hosp:
        raise HTTPException(status_code=404, detail="Hospital not found.")

    hosp_hs = catalyst_store.select("hospital_specialities", where={"hospital_id": hospital_id})
    all_specs = catalyst_store.list_all("specialities")
    spec_by_id = {s["id"]: s for s in all_specs if s.get("id")}

    # Rule 1: Names unique per hospital, case-insensitive and trimmed (ENT == ent)
    for hs in hosp_hs:
        sp = spec_by_id.get(hs.get("speciality_id") or "") or {}
        eff_name = ((hs.get("name") or "").strip() or (sp.get("name") or "")).strip()
        if eff_name.lower() == clean_name.lower():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Speciality '{clean_name}' already exists in this hospital.",
            )

    # Ensure a backing specialities row exists without colliding on global names/slugs
    existing_spec = next(
        (s for s in all_specs if (s.get("name") or "").strip().lower() == clean_name.lower()),
        None,
    )
    can_reuse_backing = False
    if existing_spec:
        already_linked = any(hs.get("speciality_id") == existing_spec["id"] for hs in hosp_hs)
        can_reuse_backing = not already_linked

    if existing_spec and can_reuse_backing:
        spec_id = existing_spec["id"]
    else:
        spec_id = f"spec-{secrets.token_hex(4)}"
        backing_name = f"{clean_name} [{spec_id}]" if existing_spec else clean_name
        base_slug = re.sub(r"[^a-z0-9]+", "-", clean_name.lower()).strip("-") or f"spec-{secrets.token_hex(3)}"
        taken_slugs = {(s.get("slug") or "").strip().lower() for s in all_specs}
        backing_slug = base_slug
        idx = 1
        while backing_slug.lower() in taken_slugs:
            backing_slug = f"{base_slug}-{idx}"
            idx += 1
        catalyst_store.insert(
            "specialities",
            {
                "id": spec_id,
                "hospital_id": hospital_id,
                "name": backing_name,
                "slug": backing_slug,
                "description": (req.description or "").strip() or None,
                "icon_name": (req.icon_name or "Stethoscope").strip(),
                "is_active": True,
            },
        )

    hs_id = f"hs-{secrets.token_hex(4)}"
    hs_slug = generate_hospital_speciality_slug(None, hospital_id, clean_name)
    clean_desc = (req.description or "").strip() or None
    clean_icon = (req.icon_name or "Stethoscope").strip() or "Stethoscope"
    is_active_bool = True if (req.is_active is None or req.is_active) else False

    try:
        catalyst_store.insert(
            "hospital_specialities",
            {
                "id": hs_id,
                "hospital_id": hospital_id,
                "speciality_id": spec_id,
                "name": clean_name,
                "slug": hs_slug,
                "description": clean_desc,
                "icon_name": clean_icon,
                "is_active": is_active_bool,
                "name_key": f"{hospital_id}_{clean_name.lower()}",
                "slug_key": f"{hospital_id}_{hs_slug.lower()}",
                "composite_key": f"{hospital_id}_{spec_id}",
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
    except CatalystDuplicateError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Speciality '{clean_name}' already exists in this hospital.",
        )

    if req.doctor_ids is not None:
        sync_speciality_doctors_two_way(None, hospital_id, spec_id, req.doctor_ids)

    items = list_hospital_specialities_with_doctors(None, hospital_id, include_inactive=True)
    created_item = next((i for i in items if i["id"] == spec_id), None)
    return {
        "success": True,
        "speciality": created_item
        or {
            "id": spec_id,
            "hospital_speciality_id": hs_id,
            "hospital_id": hospital_id,
            "name": clean_name,
            "slug": hs_slug,
            "description": clean_desc,
            "icon_name": clean_icon,
            "is_active": is_active_bool,
            "assigned_doctor_ids": req.doctor_ids or [],
        },
    }


@router.put("/{hospital_id}/specialities/{spec_id}")
def update_hospital_speciality(
    hospital_id: str,
    spec_id: str,
    req: HospitalSpecialityPayload,
    user: UserContext = Depends(require_hospital_admin),
):
    """
    Updates a hospital speciality's name/details, enforces deactivation safeguards (Rule 6),
    and syncs assigned doctors two-way (Rule 7).
    Renames propagate everywhere via IDs without affecting any other hospital.
    """
    if not user.is_super_admin and hospital_id not in user.hospital_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot manage specialities for another hospital.",
        )

    clean_name = normalize_speciality_name(req.name)
    now_iso = datetime.now(timezone.utc).isoformat()

    current = resolve_hospital_speciality(
        None,
        hospital_id,
        spec_id,
        require_active=False,
        not_found_status=status.HTTP_404_NOT_FOUND,
    )
    canonical_spec_id = current["speciality_id"]

    # Rule 1: Case-insensitive trimmed uniqueness per hospital on rename
    hosp_hs = catalyst_store.select("hospital_specialities", where={"hospital_id": hospital_id})
    spec_by_id = {s["id"]: s for s in catalyst_store.list_all("specialities") if s.get("id")}
    for hs in hosp_hs:
        if hs.get("speciality_id") == canonical_spec_id:
            continue
        sp = spec_by_id.get(hs.get("speciality_id") or "") or {}
        eff_name = ((hs.get("name") or "").strip() or (sp.get("name") or "")).strip()
        if eff_name.lower() == clean_name.lower():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Speciality '{clean_name}' already exists in this hospital.",
            )

    new_is_active = current["is_active"] if req.is_active is None else bool(req.is_active)
    removed_additional_info: Dict[str, Any] = {"removed_from_additional_doctors": []}

    # Rule 6: Deactivation safeguards when moving from active -> inactive
    if current["is_active"] and not new_is_active:
        removed_additional_info = check_speciality_deactivate_or_delete_guards(
            None,
            hospital_id,
            canonical_spec_id,
            current["name"],
            action="deactivate",
            remove_from_additional=bool(req.remove_from_additional),
        )

    new_slug = current["slug"]
    if clean_name.lower() != (current["name"] or "").strip().lower():
        new_slug = generate_hospital_speciality_slug(
            None, hospital_id, clean_name, exclude_spec_id=canonical_spec_id
        )

    clean_desc = (
        (req.description or "").strip() or None
        if req.description is not None
        else current["description"]
    )
    clean_icon = (req.icon_name or current["icon_name"] or "Stethoscope").strip()

    try:
        catalyst_store.update_by_rowid(
            "hospital_specialities",
            str(current["ROWID"]),
            {
                "name": clean_name,
                "slug": new_slug,
                "description": clean_desc,
                "icon_name": clean_icon,
                "is_active": new_is_active,
                "name_key": f"{hospital_id}_{clean_name.lower()}",
                "slug_key": f"{hospital_id}_{new_slug.lower()}",
                "composite_key": f"{hospital_id}_{canonical_spec_id}",
                "updated_at": now_iso,
            },
        )
    except CatalystDuplicateError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Speciality '{clean_name}' already exists in this hospital.",
        )

    # Only sync doctor assignments if the speciality stays active (so deactivation removal isn't undone)
    if req.doctor_ids is not None and new_is_active:
        sync_speciality_doctors_two_way(None, hospital_id, canonical_spec_id, req.doctor_ids)

    items = list_hospital_specialities_with_doctors(None, hospital_id, include_inactive=True)
    updated_item = next((i for i in items if i["id"] == canonical_spec_id), None)
    return {
        "success": True,
        "speciality": updated_item,
        **removed_additional_info,
    }


@router.delete("/{hospital_id}/specialities/{spec_id}")
def delete_hospital_speciality(
    hospital_id: str,
    spec_id: str,
    remove_from_additional: bool = Query(False),
    user: UserContext = Depends(require_hospital_admin),
):
    """
    Deletes a hospital speciality with Rule 6 safeguards:
    - Blocks (409) if any doctor has it as primary speciality or future booked appointments use it.
    - Blocks (409) if historical appointments reference it (recommends deactivation to preserve history).
    - If only used as an additional speciality (no future bookings), returns 409 offering removal
      unless `remove_from_additional=true` is passed.
    """
    if not user.is_super_admin and hospital_id not in user.hospital_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot manage specialities for another hospital.",
        )

    current = resolve_hospital_speciality(
        None,
        hospital_id,
        spec_id,
        require_active=False,
        not_found_status=status.HTTP_404_NOT_FOUND,
    )
    canonical_spec_id = current["speciality_id"]

    guard_result = check_speciality_deactivate_or_delete_guards(
        None,
        hospital_id,
        canonical_spec_id,
        current["name"],
        action="delete",
        remove_from_additional=remove_from_additional,
    )

    # Remove any remaining inactive doctor_specialities rows in this hospital scope
    hosp_doc_ids = {
        d["id"]
        for d in catalyst_store.select("doctors", where={"hospital_id": hospital_id})
        if d.get("id")
    }
    for ds in catalyst_store.select("doctor_specialities", where={"speciality_id": canonical_spec_id}):
        if ds.get("hospital_id") in (hospital_id, None, "") and ds.get("doctor_id") in hosp_doc_ids:
            catalyst_store.delete_by_rowid("doctor_specialities", str(ds["ROWID"]))

    catalyst_store.delete_by_rowid("hospital_specialities", str(current["ROWID"]))

    return {
        "success": True,
        "deleted_speciality_id": canonical_spec_id,
        "message": f"Speciality '{current['name']}' deleted.",
        **guard_result,
    }


def _build_hospital_profile_response(h_dict: Dict[str, Any]) -> Dict[str, Any]:
    checklist = _compute_publish_checklist(h_dict["id"], hospital_row=h_dict)
    raw_branches = catalyst_store.select(
        "branches", where={"hospital_id": h_dict["id"], "is_active": True}
    )
    raw_branches.sort(key=lambda b: (b.get("name") or ""))
    branches = [
        {
            "id": b.get("id"),
            "name": b.get("name"),
            "slug": b.get("slug"),
            "address_line1": b.get("address_line1") or b.get("address"),
            "city": b.get("city"),
            "phone": b.get("phone"),
            "image_url": b.get("image_url"),
            "map_url": b.get("map_url"),
        }
        for b in raw_branches
    ]
    return {
        "success": True,
        "hospital": {
            "id": h_dict["id"],
            "name": h_dict["name"],
            "slug": h_dict["slug"],
            "logo_url": h_dict.get("logo_url") or "",
            "contact_phone": h_dict.get("contact_phone") or h_dict.get("phone") or "",
            "contact_email": h_dict.get("contact_email") or "",
            "social_links": parse_social_links(h_dict.get("social_links")),
            "city": h_dict.get("city"),
            "state": h_dict.get("state"),
            "quote": h_dict.get("quote") or "",
            "subtitle": h_dict.get("subtitle") or "",
            "about": h_dict.get("about") or "",
            "hero_image_url": h_dict.get("hero_image_url") or "",
            "highlights": json.loads(h_dict.get("highlights") or "[]") if isinstance(h_dict.get("highlights"), str) else (h_dict.get("highlights") or []),
            "focus_text": h_dict.get("focus_text") or "",
            "focus_image_url": h_dict.get("focus_image_url") or "",
            "hero_layout": h_dict.get("hero_layout") or "image_right",
            "landing_template": h_dict.get("landing_template") or "default",
            "is_published": bool(h_dict.get("is_published", False)),
        },
        "branches": branches,
        "publish_checklist": checklist,
        "can_publish": checklist["can_publish"],
    }


@router.get("/{hospital_id}/profile")
def get_hospital_profile_sqlite(
    hospital_id: str,
    user: UserContext = Depends(get_current_user),
):
    """Returns hospital landing profile and publish checklist for super_admin or scoped hospital_admin."""
    if not user.is_super_admin and hospital_id not in user.hospital_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have access to this hospital profile.",
        )
    h = catalyst_store.find_one("hospitals", id=hospital_id, is_active=True)
    if not h:
        raise HTTPException(status_code=404, detail="Hospital not found.")
    return _build_hospital_profile_response(h)


@router.put("/{hospital_id}/profile")
def update_hospital_profile_sqlite(
    hospital_id: str,
    req: HospitalProfileUpdateRequest,
    user: UserContext = Depends(get_current_user),
):
    """
    Updates hospital landing fields (quote, about, hero_image_url, hero_layout, landing_template, is_published).
    Hospital admins cannot edit slug and can only publish when quote, active branch, and scheduled doctor exist.
    Super admins can always publish or unpublish.
    """
    if not user.is_super_admin and hospital_id not in user.hospital_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have administrative access to this hospital.",
        )
    if req.slug is not None and not user.is_super_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Only a Super Admin can edit a hospital's slug.",
        )

    now_iso = datetime.now(timezone.utc).isoformat()
    h_dict = catalyst_store.find_one("hospitals", id=hospital_id, is_active=True)
    if not h_dict:
        raise HTTPException(status_code=404, detail="Hospital not found.")

    updated_quote = (
        validate_hospital_quote(req.quote) if req.quote is not None else (h_dict.get("quote") or "")
    )
    updated_subtitle = (
        validate_hospital_subtitle(req.subtitle) if req.subtitle is not None else (h_dict.get("subtitle") or "")
    )
    updated_about = (
        strip_html_preserve_breaks(req.about)
        if req.about is not None
        else (h_dict.get("about") or "")
    )
    updated_hero_image = (
        validate_https_image_url(req.hero_image_url, "hero_image_url")
        if req.hero_image_url is not None
        else h_dict.get("hero_image_url")
    )
    updated_highlights_json = (
        validate_hospital_highlights(req.highlights)
        if req.highlights is not None
        else (h_dict.get("highlights") or "[]")
    )
    updated_focus_text = (
        validate_focus_text(req.focus_text)
        if req.focus_text is not None
        else (h_dict.get("focus_text") or "")
    )
    updated_focus_image = (
        validate_https_image_url(req.focus_image_url, "focus_image_url")
        if req.focus_image_url is not None
        else h_dict.get("focus_image_url")
    )
    updated_logo = (
        validate_https_image_url(req.logo_url, "logo_url")
        if req.logo_url is not None
        else h_dict.get("logo_url")
    )
    updated_contact_email = (
        req.contact_email.strip()
        if req.contact_email is not None
        else (h_dict.get("contact_email") or "")
    )
    if req.contact_email is not None and updated_contact_email and "@" not in updated_contact_email:
        raise HTTPException(
            status_code=422,
            detail="Please provide a valid contact email address.",
        )
    updated_contact_phone = (
        req.contact_phone.strip()
        if req.contact_phone is not None
        else (h_dict.get("contact_phone") or h_dict.get("phone") or "")
    )
    if req.social_links is not None:
        cleaned_social = validate_social_links(req.social_links)
        updated_social_json = json.dumps(cleaned_social)
        updated_website = cleaned_social.get("website") or h_dict.get("website_url")
    else:
        updated_social_json = h_dict.get("social_links") or "{}"
        updated_website = h_dict.get("website_url")

    updated_layout = (
        validate_hero_layout(req.hero_layout, allow_none=False)
        if req.hero_layout is not None
        else (h_dict.get("hero_layout") or "image_right")
    )
    updated_template = (
        validate_landing_template(req.landing_template, allow_none=False)
        if req.landing_template is not None
        else (h_dict.get("landing_template") or "default")
    )

    checklist = _compute_publish_checklist(
        hospital_id, pending_quote=updated_quote, hospital_row=h_dict
    )
    updated_published = bool(h_dict.get("is_published", False))
    if req.is_published is not None:
        if req.is_published and not user.is_super_admin and not checklist["can_publish"]:
            raise HTTPException(
                status_code=422,
                detail={
                    "message": "Complete all publish requirements first: "
                    + ", ".join(checklist["missing"]),
                    "missing": checklist["missing"],
                    "checklist": checklist,
                },
            )
        updated_published = bool(req.is_published)

    final_email = updated_contact_email or h_dict.get("contact_email") or ""
    final_phone = updated_contact_phone or h_dict.get("contact_phone") or h_dict.get("phone") or ""

    update_fields: Dict[str, Any] = {
        "quote": updated_quote or None,
        "about": updated_about or None,
        "hero_image_url": updated_hero_image,
        "logo_url": updated_logo,
        "contact_email": final_email,
        "contact_phone": final_phone,
        "phone": final_phone,
        "social_links": updated_social_json,
        "website_url": updated_website,
        "hero_layout": updated_layout,
        "landing_template": updated_template,
        "is_published": updated_published,
        "updated_at": now_iso,
    }
    optional_new_cols = {
        "subtitle": updated_subtitle or None,
        "highlights": updated_highlights_json,
        "focus_text": updated_focus_text or None,
        "focus_image_url": updated_focus_image,
    }
    has_new_cols = catalyst_store.is_test_mode or all(k in h_dict for k in optional_new_cols)
    if has_new_cols:
        update_fields.update(optional_new_cols)
    else:
        missing_cols = [k for k in optional_new_cols if k not in h_dict]
        sending_new_data = any(
            v not in (None, "", "[]") for v in optional_new_cols.values()
        )
        if sending_new_data:
            raise HTTPException(
                status_code=422,
                detail=f"Catalyst table 'hospitals' is missing columns: {', '.join(missing_cols)}. Please add them in Catalyst Data Store first.",
            )

    updated_row = catalyst_store.update_by_rowid(
        "hospitals",
        str(h_dict["ROWID"]),
        update_fields,
    )
    try:
        from routers.patient_flow import invalidate_landing_cache
        invalidate_landing_cache(hospital_id=hospital_id, slug=h_dict.get("slug"))
    except Exception:
        pass
    return _build_hospital_profile_response(updated_row or catalyst_store.find_one("hospitals", id=hospital_id))


@router.put("/{hospital_id}")
def update_hospital(
    hospital_id: str,
    req: UpdateHospitalRequest,
    user: UserContext = Depends(require_super_admin),
):
    """
    Updates hospital details and/or booking slug (Super Admin only).
    When slug changes, validates strictly, preserves uniqueness, flattens prior redirects,
    and inserts a hospital redirect from old_slug -> new_slug so printed links keep working.
    """
    from slug_utils import validate_slug

    now_iso = datetime.now(timezone.utc).isoformat()
    h = catalyst_store.find_one("hospitals", id=hospital_id)
    if not h:
        raise HTTPException(status_code=404, detail="Hospital not found.")

    new_slug = h["slug"]
    redirect_created = False
    old_slug = h["slug"]

    if req.slug is not None and req.slug.strip() != old_slug:
        db_reserved = [
            r["slug"] for r in catalyst_store.list_all("reserved_slugs") if r.get("slug")
        ]
        try:
            candidate_slug = validate_slug(req.slug, reserved_extra=db_reserved)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))

        all_hosps = catalyst_store.list_all("hospitals")
        clash = any(
            (x.get("slug") or "").strip().lower() == candidate_slug.lower()
            and x.get("id") != hospital_id
            for x in all_hosps
        )
        if clash:
            raise HTTPException(
                status_code=409, detail=f"Hospital slug '{candidate_slug}' is already taken."
            )

        # Remove any stale redirect from candidate_slug -> older targets so it doesn't self-loop
        catalyst_store.delete_where(
            "slug_redirects", {"entity_type": "hospital", "old_slug": candidate_slug}
        )
        # Flatten any older redirects that pointed to old_slug -> candidate_slug
        catalyst_store.update_where(
            "slug_redirects",
            {"entity_type": "hospital", "new_slug": old_slug},
            {"new_slug": candidate_slug},
        )
        # Remove any existing redirect for old_slug before inserting fresh mapping
        catalyst_store.delete_where(
            "slug_redirects", {"entity_type": "hospital", "old_slug": old_slug}
        )
        catalyst_store.insert(
            "slug_redirects",
            {
                "id": f"redir-{secrets.token_hex(5)}",
                "entity_type": "hospital",
                "entity_id": hospital_id,
                "hospital_id": None,
                "old_slug": old_slug,
                "new_slug": candidate_slug,
                "composite_key": f"hospital_global_{old_slug.strip().lower()}",
                "created_at": now_iso,
            },
        )
        new_slug = candidate_slug
        redirect_created = True

    updated_name = req.name.strip() if req.name is not None else h.get("name")
    updated_desc = req.description.strip() if req.description is not None else h.get("description")
    updated_city = req.city.strip() if req.city is not None else h.get("city")
    updated_license = (
        req.license_number.strip() if req.license_number is not None else h.get("license_number")
    )
    updated_logo = req.logo_url.strip() if req.logo_url is not None else h.get("logo_url")
    updated_email = (
        req.contact_email.strip() if req.contact_email is not None else h.get("contact_email")
    )
    updated_phone = (
        req.contact_phone.strip()
        if req.contact_phone is not None
        else (h.get("contact_phone") or h.get("phone"))
    )
    updated_quote = (
        validate_hospital_quote(req.quote) if req.quote is not None else h.get("quote")
    )
    updated_about = (
        strip_html_preserve_breaks(req.about) if req.about is not None else h.get("about")
    )
    updated_hero_image = (
        validate_https_image_url(req.hero_image_url, "hero_image_url")
        if req.hero_image_url is not None
        else h.get("hero_image_url")
    )
    updated_layout = (
        validate_hero_layout(req.hero_layout, allow_none=False)
        if req.hero_layout is not None
        else (h.get("hero_layout") or "image_right")
    )
    updated_template = (
        validate_landing_template(req.landing_template, allow_none=False)
        if req.landing_template is not None
        else (h.get("landing_template") or "default")
    )
    updated_published = (
        bool(req.is_published)
        if req.is_published is not None
        else bool(h.get("is_published", False))
    )
    updated_active = (
        bool(req.is_active) if req.is_active is not None else bool(h.get("is_active", True))
    )
    updated_status = "active" if updated_active else "inactive"

    try:
        catalyst_store.update_by_rowid(
            "hospitals",
            str(h["ROWID"]),
            {
                "name": updated_name,
                "slug": new_slug,
                "description": updated_desc,
                "city": updated_city,
                "license_number": updated_license,
                "logo_url": updated_logo,
                "contact_email": updated_email,
                "contact_phone": updated_phone,
                "phone": updated_phone,
                "quote": updated_quote,
                "about": updated_about,
                "hero_image_url": updated_hero_image,
                "hero_layout": updated_layout,
                "landing_template": updated_template,
                "is_published": updated_published,
                "is_active": updated_active,
                "status": updated_status,
                "updated_at": now_iso,
            },
        )
    except CatalystDuplicateError:
        raise HTTPException(
            status_code=409, detail=f"Hospital slug '{new_slug}' is already taken."
        )

    return {
        "success": True,
        "redirect_created": redirect_created,
        "old_slug": old_slug if redirect_created else None,
        "hospital": {
            "id": hospital_id,
            "name": updated_name,
            "slug": new_slug,
            "description": updated_desc,
            "city": updated_city,
            "license_number": updated_license,
            "logo_url": updated_logo,
            "contact_email": updated_email,
            "contact_phone": updated_phone,
            "quote": updated_quote,
            "about": updated_about,
            "hero_image_url": updated_hero_image,
            "hero_layout": updated_layout,
            "landing_template": updated_template,
            "is_published": updated_published,
            "is_active": updated_active,
        },
    }


class CreateHospitalAdminRequest(BaseModel):
    name: Optional[str] = None
    first_name: Optional[str] = ""
    last_name: Optional[str] = ""
    email: str
    phone: Optional[str] = None


@router.post("/{hospital_id}/admins")
def create_hospital_admin(
    hospital_id: str,
    req: CreateHospitalAdminRequest,
    user: UserContext = Depends(require_super_admin),
):
    """
    Creates a new hospital admin user for the specified hospital, stores a hashed 48h single-use
    token, and sends the `account_invite` email (no passwords ever emailed).
    Restricted strictly to Super Admin.
    """
    from auth import write_security_audit
    from config import IS_TEST_MODE
    from email_service import send_email
    from routers.auth import create_one_time_token, frontend_base_url

    if not user.is_super_admin and hospital_id not in user.hospital_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot manage admins for another hospital.",
        )

    norm_email = (req.email or "").lower().strip()
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", norm_email):
        raise HTTPException(status_code=422, detail="Please provide a valid email address.")

    h = catalyst_store.find_one("hospitals", id=hospital_id)
    if not h:
        raise HTTPException(status_code=404, detail="Hospital not found.")

    all_users = catalyst_store.list_all("users")
    existing = next(
        (u for u in all_users if (u.get("email") or "").strip().lower() == norm_email),
        None,
    )
    if existing:
        raise HTTPException(status_code=409, detail="This email is already in use by another account.")

    now_iso = datetime.now(timezone.utc).isoformat()
    user_id = f"usr-{secrets.token_hex(6)}"
    full_name = (req.name or "").strip()
    if full_name:
        parts = full_name.split(None, 1)
        first_clean = parts[0]
        last_clean = parts[1] if len(parts) > 1 else ""
    else:
        first_clean = (req.first_name or "").strip()
        last_clean = (req.last_name or "").strip()
        full_name = f"{first_clean} {last_clean}".strip() or norm_email

    try:
        catalyst_store.insert(
            "users",
            {
                "id": user_id,
                "role_id": "hospital_admin",
                "name": full_name,
                "email": norm_email,
                "username": norm_email,
                "first_name": first_clean or full_name,
                "last_name": last_clean,
                "phone": req.phone.strip() if req.phone else None,
                "password_hash": None,
                "is_active": True,
                "failed_login_attempts": 0,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
    except CatalystDuplicateError:
        raise HTTPException(status_code=409, detail="This email is already in use by another account.")

    catalyst_store.insert(
        "user_roles",
        {
            "id": f"ur-{secrets.token_hex(4)}",
            "user_id": user_id,
            "role_id": "hospital_admin",
            "hospital_id": hospital_id,
            "composite_key": f"{user_id}_hospital_admin_{hospital_id}_all",
            "granted_at": now_iso,
        },
    )

    raw_token, expires_at = create_one_time_token(user_id, token_type="account_invite", ttl_hours=48)
    base = frontend_base_url()
    hosp_slug = h.get("slug") or hospital_id
    email_res = send_email(
        norm_email,
        "account_invite",
        {
            "name": full_name,
            "hospital_name": h.get("name") or hospital_id,
            "hospital_slug": hosp_slug,
            "public_url": f"{base}/{hosp_slug}",
            "role": "Hospital Admin",
            "username": norm_email,
            "dashboard_url": f"{base}/admin/hospital/{hosp_slug}",
            "login_url": f"{base}/login",
            "action_url": f"{base}/set-password?token={raw_token}",
        },
    )

    resp: Dict[str, Any] = {
        "success": True,
        "invite_sent": email_res.get("status") == "sent",
        "email_status": email_res.get("status"),
        "email_error": email_res.get("error"),
        "admin": {
            "id": user_id,
            "name": full_name,
            "first_name": first_clean or full_name,
            "last_name": last_clean,
            "email": norm_email,
            "hospital_id": hospital_id,
            "invite_status": "Pending",
        },
        "expires_at": expires_at,
    }
    write_security_audit(
        user.user_id,
        "ADMIN_CREATED",
        "hospital_admin",
        user_id,
        None,
        {"hospital_id": hospital_id, "email": norm_email, "name": full_name, "email_status": email_res.get("status")},
    )
    if IS_TEST_MODE:
        resp["set_password_token"] = raw_token
        resp["set_password_link"] = f"/set-password?token={raw_token}"
    return resp


# ==============================================================================
# HOSPITAL-SPECIFIC FAQS (CREATE, LIST, EDIT, DELETE, REORDER)
# ==============================================================================


MAX_FAQS_PER_HOSPITAL = 50


class HospitalFaqCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question: str = Field(..., min_length=1, max_length=255)
    answer: str = Field(..., min_length=1, max_length=2000)
    is_published: bool = True
    sort_order: Optional[int] = Field(None, ge=0, le=1000)


class HospitalFaqUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question: Optional[str] = Field(None, min_length=1, max_length=255)
    answer: Optional[str] = Field(None, min_length=1, max_length=2000)
    is_published: Optional[bool] = None
    sort_order: Optional[int] = Field(None, ge=0, le=1000)


class HospitalFaqReorderRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    faq_ids: List[str] = Field(..., min_length=1, max_length=100)


def _authorize_hospital_faq_admin(hospital_id: str, user: UserContext) -> Dict[str, Any]:
    h = catalyst_store.find_one("hospitals", id=hospital_id)
    if not h:
        raise HTTPException(status_code=404, detail="Hospital not found.")
    if not user.is_super_admin and (not user.is_hospital_admin or hospital_id not in user.hospital_ids):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have access to manage FAQs for this hospital.",
        )
    return h


def _clean_faq_text(val: str, min_len: int, max_len: int, label: str) -> str:
    from validators import strip_control_and_html
    cleaned = strip_control_and_html(val).strip()
    if len(cleaned) < min_len:
        raise HTTPException(status_code=422, detail=f"{label} must be at least {min_len} characters.")
    if len(cleaned) > max_len:
        raise HTTPException(status_code=422, detail=f"{label} must be at most {max_len} characters.")
    return cleaned


def _invalidate_faq_landing_cache(hosp: Dict[str, Any]) -> None:
    try:
        from routers.patient_flow import invalidate_landing_cache
        slug = hosp.get("slug")
        hosp_id = hosp.get("id")
        if slug or hosp_id:
            invalidate_landing_cache(
                hospital_id=str(hosp_id) if hosp_id else None,
                slug=str(slug) if slug else None,
            )
    except Exception:
        pass


@router.get("/{hospital_id}/faqs")
def list_hospital_faqs(
    hospital_id: str,
    user: UserContext = Depends(require_hospital_admin),
):
    """Returns all FAQs (published & draft) for a hospital, ordered by sort_order."""
    _authorize_hospital_faq_admin(hospital_id, user)
    rows = catalyst_store.select("hospital_faqs", where={"hospital_id": hospital_id})
    rows.sort(key=lambda r: (int(r.get("sort_order") or 0), str(r.get("created_at") or "")))
    return {"hospital_id": hospital_id, "faqs": rows}


@router.post("/{hospital_id}/faqs", status_code=201)
def create_hospital_faq(
    hospital_id: str,
    req: HospitalFaqCreateRequest,
    user: UserContext = Depends(require_hospital_admin),
):
    """Creates a new hospital-specific FAQ in Catalyst Data Store."""
    hosp = _authorize_hospital_faq_admin(hospital_id, user)
    question = _clean_faq_text(req.question, 5, 255, "Question")
    answer = _clean_faq_text(req.answer, 5, 2000, "Answer")

    existing = catalyst_store.select("hospital_faqs", where={"hospital_id": hospital_id})
    if len(existing) >= MAX_FAQS_PER_HOSPITAL:
        raise HTTPException(
            status_code=422,
            detail=f"Maximum of {MAX_FAQS_PER_HOSPITAL} FAQs allowed per hospital.",
        )
    next_order = (
        req.sort_order
        if req.sort_order is not None
        else (max((int(r.get("sort_order") or 0) for r in existing), default=-1) + 1)
    )
    now_iso = datetime.now(timezone.utc).isoformat()
    created = catalyst_store.insert(
        "hospital_faqs",
        {
            "id": f"faq-{secrets.token_hex(6)}",
            "hospital_id": hospital_id,
            "question": question,
            "answer": answer,
            "sort_order": next_order,
            "is_published": bool(req.is_published),
            "created_at": now_iso,
            "updated_at": now_iso,
        },
    )
    _invalidate_faq_landing_cache(hosp)
    return {"success": True, "faq": created}


@router.put("/{hospital_id}/faqs/reorder")
def reorder_hospital_faqs(
    hospital_id: str,
    req: HospitalFaqReorderRequest,
    user: UserContext = Depends(require_hospital_admin),
):
    """Updates sort_order for a hospital's FAQs based on the provided ordered ID list."""
    hosp = _authorize_hospital_faq_admin(hospital_id, user)
    rows = catalyst_store.select("hospital_faqs", where={"hospital_id": hospital_id})
    rows.sort(key=lambda r: (int(r.get("sort_order") or 0), str(r.get("created_at") or "")))
    by_id = {str(r.get("id")): r for r in rows if r.get("id")}
    seen: set[str] = set()
    ordered_ids: List[str] = []
    for fid in req.faq_ids:
        fid_s = str(fid).strip()
        if fid_s in by_id and fid_s not in seen:
            seen.add(fid_s)
            ordered_ids.append(fid_s)
    # Append any existing FAQs omitted from the payload so sort_order stays unique
    for r in rows:
        fid_s = str(r.get("id") or "")
        if fid_s and fid_s not in seen:
            seen.add(fid_s)
            ordered_ids.append(fid_s)
    now_iso = datetime.now(timezone.utc).isoformat()
    for idx, fid in enumerate(ordered_ids):
        catalyst_store.update_by_rowid(
            "hospital_faqs",
            str(by_id[fid]["ROWID"]),
            {"sort_order": idx, "updated_at": now_iso},
        )
    _invalidate_faq_landing_cache(hosp)
    refreshed = catalyst_store.select("hospital_faqs", where={"hospital_id": hospital_id})
    refreshed.sort(key=lambda r: (int(r.get("sort_order") or 0), str(r.get("created_at") or "")))
    return {"success": True, "faqs": refreshed}


@router.put("/{hospital_id}/faqs/{faq_id}")
def update_hospital_faq(
    hospital_id: str,
    faq_id: str,
    req: HospitalFaqUpdateRequest,
    user: UserContext = Depends(require_hospital_admin),
):
    """Updates a hospital FAQ (tenant-isolated)."""
    hosp = _authorize_hospital_faq_admin(hospital_id, user)
    row = catalyst_store.find_one("hospital_faqs", id=faq_id, hospital_id=hospital_id)
    if not row:
        raise HTTPException(status_code=404, detail="FAQ not found.")

    updates: Dict[str, Any] = {"updated_at": datetime.now(timezone.utc).isoformat()}
    if req.question is not None:
        updates["question"] = _clean_faq_text(req.question, 5, 255, "Question")
    if req.answer is not None:
        updates["answer"] = _clean_faq_text(req.answer, 5, 2000, "Answer")
    if req.is_published is not None:
        updates["is_published"] = bool(req.is_published)
    if req.sort_order is not None:
        updates["sort_order"] = int(req.sort_order)

    updated = catalyst_store.update_by_rowid("hospital_faqs", str(row["ROWID"]), updates)
    _invalidate_faq_landing_cache(hosp)
    return {"success": True, "faq": updated}


@router.delete("/{hospital_id}/faqs/{faq_id}")
def delete_hospital_faq(
    hospital_id: str,
    faq_id: str,
    user: UserContext = Depends(require_hospital_admin),
):
    """Deletes a hospital FAQ (tenant-isolated)."""
    hosp = _authorize_hospital_faq_admin(hospital_id, user)
    row = catalyst_store.find_one("hospital_faqs", id=faq_id, hospital_id=hospital_id)
    if not row:
        raise HTTPException(status_code=404, detail="FAQ not found.")
    catalyst_store.delete_by_rowid("hospital_faqs", str(row["ROWID"]))
    _invalidate_faq_landing_cache(hosp)
    return {"success": True, "deleted_id": faq_id}
