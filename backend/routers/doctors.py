"""
CANTO Health Tech — Doctors & Multi-Branch Assignments Router
100% backed by Zoho Catalyst Data Store (`users`, `doctors`, `user_roles`,
`hospital_doctor_slugs`, `doctor_specialities`, `hospital_specialities`,
`specialities`, `doctor_assignments`, `branch_departments`, `departments`,
`branches`, `hospitals`, `schedule_rules`, `appointments`, `password_reset_tokens`,
`audit_logs`). Zero SQLite or local persistence.
"""

import json
import re
import secrets
import threading
import time
from datetime import datetime, timedelta, timezone
from typing import List, Optional, Dict, Any, Set, Tuple
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field

from catalyst_store import catalyst_store, CatalystDuplicateError
from auth import (
    get_current_user,
    require_hospital_admin,
    require_any_role,
    get_doctor_affiliated_hospital_ids,
    check_rate_limit,
    get_client_ip,
    write_security_audit,
    UserContext,
)
from speciality_sync import (
    validate_doctor_specialities_for_hospital,
    sync_doctor_specialities_from_doctor,
    ACTIVE_FUTURE_BOOKING_STATUSES,
)
from hospital_profile_utils import (
    DOCTOR_SOCIAL_FIELDS,
    extract_doctor_social_urls,
    extract_doctor_instagram_pip_fields,
    extract_instagram_handle,
    validate_https_url,
    validate_instagram_bio,
    validate_instagram_username,
    validate_instagram_display_name,
    validate_optional_social_count,
)
from config import IS_TEST_MODE
from email_service import send_email
from licensing import check_and_send_license_warnings, enforce_doctor_seat_limit
from routers.auth import create_one_time_token, frontend_base_url, invalidate_user_tokens

router = APIRouter(prefix="/api/doctors", tags=["Doctors & Assignments"])
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_CREATE_DOCTOR_IDEMPOTENCY_LOCK = threading.Lock()
_CREATE_DOCTOR_IDEMPOTENCY: Dict[Tuple[str, str, str], Tuple[float, Dict[str, Any]]] = {}
_CREATE_DOCTOR_IDEMPOTENCY_TTL_SECONDS = 600.0


def reset_doctor_idempotency_store() -> None:
    with _CREATE_DOCTOR_IDEMPOTENCY_LOCK:
        _CREATE_DOCTOR_IDEMPOTENCY.clear()


def _is_doctor_deleted(doc: Optional[Dict[str, Any]]) -> bool:
    if not doc:
        return True
    return str(doc.get("status") or "active").strip().lower() in ("deleted", "archived")


def _invalidate_hospital_landing_cache(hospital_id: Optional[str]) -> None:
    if not hospital_id:
        return
    try:
        from routers.patient_flow import invalidate_landing_cache

        hosp = catalyst_store.find_one("hospitals", id=hospital_id)
        invalidate_landing_cache(
            hospital_id=hospital_id,
            slug=hosp.get("slug") if hosp else None,
        )
    except Exception:
        pass


class ProfileData(BaseModel):
    id: str
    first_name: str
    last_name: str
    email: str
    phone: Optional[str] = None
    avatar_url: Optional[str] = None


class SpecialityData(BaseModel):
    id: str
    name: str
    slug: str
    icon_name: str


class BranchSpecialityAssignmentInput(BaseModel):
    branch_id: str
    speciality_ids: List[str] = []
    consultation_fee: Optional[float] = Field(None, ge=0)
    speciality_fees: Optional[Dict[str, Optional[float]]] = None
    designation: Optional[str] = None


class AssignmentSummary(BaseModel):
    id: str
    hospital_id: str
    hospital_name: str
    hospital_slug: str
    branch_id: str
    branch_name: str
    department_name: str
    speciality_id: Optional[str] = None
    speciality_name: Optional[str] = None
    speciality_slug: Optional[str] = None
    consultation_fee: Optional[float] = None
    consultation_mode: str
    is_active: bool


class DoctorDetail(BaseModel):
    id: str
    slug: Optional[str] = None
    hospital_id: Optional[str] = None
    profile: ProfileData
    medical_license_number: str
    qualification: str
    experience_years: int
    bio: Optional[str] = None
    consultation_fee: Optional[float] = None
    follow_up_days: Optional[int] = None
    follow_up_fee: Optional[float] = None
    linkedin_url: Optional[str] = None
    instagram_url: Optional[str] = None
    instagram_username: Optional[str] = None
    instagram_display_name: Optional[str] = None
    instagram_followers_count: Optional[int] = None
    instagram_following_count: Optional[int] = None
    instagram_bio: Optional[str] = None
    instagram_handle: Optional[str] = None
    facebook_url: Optional[str] = None
    x_url: Optional[str] = None
    youtube_url: Optional[str] = None
    website_url: Optional[str] = None
    invite_status: Optional[str] = None
    has_password: Optional[bool] = None
    login_active: Optional[bool] = None
    username: Optional[str] = None
    last_login_at: Optional[str] = None
    is_verified: bool
    registration_verified: bool = False
    languages: List[str] = []
    expertise_areas: List[str] = []
    areas_of_expertise: List[str] = []
    primary_speciality_id: Optional[str] = None
    speciality_ids: List[str] = []
    specialities: List[SpecialityData]
    assignments: List[AssignmentSummary]
    schedule_rules: List[Dict[str, Any]] = []
    options: Optional[Dict[str, Any]] = None


_HTML_TAG_RE = re.compile(r"<[^>]*>")
_CTRL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def _parse_string_list(raw: Any) -> List[str]:
    if raw is None:
        return []
    if isinstance(raw, list):
        items = raw
    elif isinstance(raw, str):
        s = raw.strip()
        if not s:
            return []
        try:
            parsed = json.loads(s)
            if isinstance(parsed, list):
                items = parsed
            else:
                items = [x.strip() for x in s.split(",") if x.strip()]
        except Exception:
            items = [x.strip() for x in s.split(",") if x.strip()]
    else:
        return []
    out: List[str] = []
    seen: Set[str] = set()
    for item in items:
        cleaned = _CTRL_CHARS_RE.sub("", _HTML_TAG_RE.sub("", str(item or ""))).strip()
        cleaned = re.sub(r"\s+", " ", cleaned)
        if not cleaned:
            continue
        key = cleaned.lower()
        if key not in seen:
            seen.add(key)
            out.append(cleaned)
    return out


def _validate_string_list(
    values: Optional[List[str]],
    field_name: str,
    *,
    max_items: int = 20,
    max_len: int = 60,
) -> List[str]:
    if values is None:
        return []
    if not isinstance(values, list):
        raise HTTPException(status_code=422, detail=f"{field_name} must be a list of strings.")
    cleaned_list: List[str] = []
    seen: Set[str] = set()
    for raw_item in values:
        item = _CTRL_CHARS_RE.sub("", _HTML_TAG_RE.sub("", str(raw_item or ""))).strip()
        item = re.sub(r"\s+", " ", item)
        if not item:
            continue
        if len(item) > max_len:
            raise HTTPException(
                status_code=422,
                detail=f"Each entry in {field_name} must be at most {max_len} characters.",
            )
        key = item.lower()
        if key not in seen:
            seen.add(key)
            cleaned_list.append(item)
    if len(cleaned_list) > max_items:
        raise HTTPException(
            status_code=422,
            detail=f"{field_name} can contain at most {max_items} items.",
        )
    return cleaned_list


def _write_audit_log(
    user_id: Optional[str],
    action: str,
    entity_type: str,
    entity_id: str,
    old_values: Optional[Dict[str, Any]] = None,
    new_values: Optional[Dict[str, Any]] = None,
) -> None:
    write_security_audit(
        actor_user_id=user_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        old_values=old_values,
        new_values=new_values,
    )


def _get_doctor_hospital_ids(doctor_id: str) -> Set[str]:
    """Resolve all hospital IDs currently associated with a doctor record."""
    hosp_ids: Set[str] = set()
    doc = catalyst_store.find_one("doctors", id=doctor_id)
    if doc and doc.get("hospital_id"):
        hosp_ids.add(doc["hospital_id"])

    assigns = catalyst_store.select("doctor_assignments", where={"doctor_id": doctor_id})
    if assigns:
        bd_ids = {a.get("branch_department_id") for a in assigns if a.get("branch_department_id")}
        branch_ids = {a.get("branch_id") for a in assigns if a.get("branch_id")}
        if bd_ids:
            for bd in catalyst_store.select("branch_departments", where={"id": list(bd_ids)}):
                if bd.get("branch_id"):
                    branch_ids.add(bd["branch_id"])
        if branch_ids:
            for b in catalyst_store.select("branches", where={"id": list(branch_ids)}):
                if b.get("hospital_id"):
                    hosp_ids.add(b["hospital_id"])

    for ur in catalyst_store.select("user_roles", where={"user_id": doctor_id, "role_id": "doctor"}):
        if ur.get("hospital_id"):
            hosp_ids.add(ur["hospital_id"])

    for hds in catalyst_store.select("hospital_doctor_slugs", where={"doctor_id": doctor_id}):
        if hds.get("hospital_id"):
            hosp_ids.add(hds["hospital_id"])

    return hosp_ids


def _resolve_doctor_specialities(
    doc_id: str,
    doc_hosp_id: Optional[str],
    all_ds: List[Dict[str, Any]],
    active_assignments: List[Dict[str, Any]],
    hs_by_hosp_spec: Dict[tuple, Dict[str, Any]],
    spec_by_id: Dict[str, Dict[str, Any]],
) -> tuple[List[SpecialityData], Optional[str], Set[str]]:
    """
    Resolves a doctor's active specialities strictly preferring `hospital_specialities`
    names/slugs/icons so per-hospital renames propagate everywhere.
    Returns (specialities_list, primary_speciality_id, all_matching_slugs_lower).
    """
    doc_ds = [
        ds
        for ds in all_ds
        if ds.get("doctor_id") == doc_id and bool(ds.get("is_active", True))
    ]

    entries: List[tuple[bool, str, SpecialityData, Set[str]]] = []
    seen_ids: Set[str] = set()
    primary_spec_id: Optional[str] = None

    if doc_ds:
        for ds in doc_ds:
            sid = ds.get("speciality_id")
            if not sid or sid in seen_ids:
                continue
            eff_hosp_id = ds.get("hospital_id") or doc_hosp_id
            hs = hs_by_hosp_spec.get((eff_hosp_id, sid)) if eff_hosp_id else None
            sp = spec_by_id.get(sid) or {}
            name = ((hs.get("name") or "").strip() if hs else "") or (sp.get("name") or "")
            slug = ((hs.get("slug") or "").strip() if hs else "") or (sp.get("slug") or "")
            icon_name = (hs.get("icon_name") if hs else None) or sp.get("icon_name") or "Stethoscope"
            if not name:
                continue
            seen_ids.add(sid)
            is_prim = bool(ds.get("is_primary"))
            if is_prim and primary_spec_id is None:
                primary_spec_id = sid
            slug_variants: Set[str] = set()
            if slug:
                slug_variants.add(slug.lower())
            if sp.get("slug"):
                slug_variants.add(str(sp["slug"]).lower())
            entries.append(
                (
                    is_prim,
                    name.lower(),
                    SpecialityData(id=sid, name=name, slug=slug, icon_name=icon_name),
                    slug_variants,
                )
            )
    else:
        # Legacy fallback via active doctor_assignments.speciality_id
        for da in active_assignments:
            sid = da.get("speciality_id")
            if not sid or sid in seen_ids:
                continue
            hs = hs_by_hosp_spec.get((doc_hosp_id, sid)) if doc_hosp_id else None
            sp = spec_by_id.get(sid) or {}
            name = ((hs.get("name") or "").strip() if hs else "") or (sp.get("name") or "")
            slug = ((hs.get("slug") or "").strip() if hs else "") or (sp.get("slug") or "")
            icon_name = (hs.get("icon_name") if hs else None) or sp.get("icon_name") or "Stethoscope"
            if not name:
                continue
            seen_ids.add(sid)
            slug_variants = set()
            if slug:
                slug_variants.add(slug.lower())
            if sp.get("slug"):
                slug_variants.add(str(sp["slug"]).lower())
            entries.append(
                (
                    False,
                    name.lower(),
                    SpecialityData(id=sid, name=name, slug=slug, icon_name=icon_name),
                    slug_variants,
                )
            )

    entries.sort(key=lambda item: (0 if item[0] else 1, item[1]))
    specs = [item[2] for item in entries]
    if primary_spec_id is None and specs:
        primary_spec_id = specs[0].id
    all_slugs: Set[str] = set()
    for item in entries:
        all_slugs.update(item[3])
    return specs, primary_spec_id, all_slugs


def _build_hospital_options(
    hospital_id: Optional[str],
    all_hs: List[Dict[str, Any]],
    spec_by_id: Dict[str, Dict[str, Any]],
    branch_by_id: Dict[str, Dict[str, Any]],
) -> Optional[Dict[str, Any]]:
    """Builds strictly hospital-scoped options.specialities and options.branches."""
    if not hospital_id:
        return None
    opt_specs = []
    for hs in all_hs:
        if hs.get("hospital_id") != hospital_id or not bool(hs.get("is_active", True)):
            continue
        sid = hs.get("speciality_id")
        if not sid:
            continue
        sp = spec_by_id.get(sid) or {}
        name = (hs.get("name") or "").strip() or sp.get("name") or ""
        slug = (hs.get("slug") or "").strip() or sp.get("slug") or ""
        if not name:
            continue
        opt_specs.append(
            {
                "id": sid,
                "hospital_speciality_id": hs.get("id"),
                "name": name,
                "slug": slug,
                "icon_name": hs.get("icon_name") or sp.get("icon_name") or "Stethoscope",
                "is_active": True,
            }
        )
    opt_specs.sort(key=lambda x: x["name"].lower())

    opt_branches = []
    for b in branch_by_id.values():
        if b.get("hospital_id") != hospital_id or not bool(b.get("is_active", True)):
            continue
        opt_branches.append(
            {
                "id": b["id"],
                "name": b.get("name") or b.get("branch_name") or "",
                "slug": b.get("slug"),
                "city": b.get("city") or "",
                "is_active": True,
            }
        )
    opt_branches.sort(key=lambda x: x["name"].lower())
    return {"specialities": opt_specs, "branches": opt_branches}


def _ensure_branch_department_id(hospital_id: str, branch_id: str, hospital_name: str) -> str:
    """Finds or creates an active branch_departments record for a branch."""
    existing_bds = catalyst_store.select("branch_departments", where={"branch_id": branch_id})
    active_bd = next((bd for bd in existing_bds if bool(bd.get("is_active", True))), None)
    if active_bd:
        return active_bd["id"]

    if existing_bds:
        first_bd = existing_bds[0]
        catalyst_store.update_by_rowid(
            "branch_departments",
            str(first_bd["ROWID"]),
            {"is_active": True, "status": "active"},
        )
        return first_bd["id"]

    depts = catalyst_store.select("departments", where={"hospital_id": hospital_id, "is_active": True})
    if depts:
        dept_id = depts[0]["id"]
    else:
        dept_id = f"dept-{secrets.token_hex(4)}"
        catalyst_store.insert(
            "departments",
            {
                "id": dept_id,
                "name": f"{hospital_name.strip() or 'Hospital'} General OPD",
                "code": f"GEN-{secrets.token_hex(3).upper()}",
                "description": "General clinical department",
                "is_active": True,
                "hospital_id": hospital_id,
            },
        )

    bd_id = f"bd-{branch_id}-{secrets.token_hex(3)}"
    catalyst_store.insert(
        "branch_departments",
        {
            "id": bd_id,
            "branch_id": branch_id,
            "department_id": dept_id,
            "floor_location": "Floor 1",
            "composite_key": f"{branch_id}_{dept_id}",
            "status": "active",
            "is_active": True,
        },
    )
    return bd_id


@router.get("", response_model=List[DoctorDetail])
def list_doctors(
    hospital_id: Optional[str] = Query(None),
    branch_id: Optional[str] = Query(None),
    speciality_slug: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    user: UserContext = Depends(get_current_user),
):
    """
    List doctors with optional filtering by hospital, branch, specialty, or search term.
    Enforces default-deny RBAC:
    - super_admin: unrestricted
    - hospital_admin: only doctors assigned to their hospital(s)
    - doctor: only their own doctor record
    """
    if not user.is_super_admin and not user.is_hospital_admin and not user.is_doctor:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Clinician or administrator role required.",
        )

    if not user.is_super_admin:
        if user.is_hospital_admin:
            if not user.hospital_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: No hospital scope assigned.",
                )
            if hospital_id and hospital_id not in user.hospital_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot access doctors of another hospital.",
                )
        elif user.is_doctor:
            if hospital_id and hospital_id not in get_doctor_affiliated_hospital_ids(None, user):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot access doctors of another hospital.",
                )

    batch = catalyst_store.fetch_parallel(
        [
            "users",
            "doctors",
            "doctor_assignments",
            "branch_departments",
            "departments",
            "branches",
            "hospitals",
            "doctor_specialities",
            "hospital_specialities",
            "specialities",
            "schedule_rules",
            "hospital_doctor_slugs",
        ]
    )
    users_by_id = {u["id"]: u for u in batch["users"]}
    all_doctors = [d for d in batch["doctors"] if not _is_doctor_deleted(d)]
    all_assignments = [
        da
        for da in batch["doctor_assignments"]
        if da.get("is_active")
        and str(da.get("status") or "active").strip().lower() not in ("inactive", "deleted", "archived", "disabled")
    ]
    slug_by_doc_id = {
        str(r.get("doctor_id") or ""): r.get("slug")
        for r in batch["hospital_doctor_slugs"]
        if r.get("doctor_id") and r.get("slug")
    }
    bd_by_id = {bd["id"]: bd for bd in batch["branch_departments"]}
    dept_by_id = {d["id"]: d for d in batch["departments"]}
    branch_by_id = {b["id"]: b for b in batch["branches"]}
    hosp_by_id = {h["id"]: h for h in batch["hospitals"]}
    all_ds = [ds for ds in batch["doctor_specialities"] if ds.get("is_active")]
    all_hs = batch["hospital_specialities"]
    spec_by_id = {s["id"]: s for s in batch["specialities"]}
    all_rules = [r for r in batch["schedule_rules"] if r.get("is_active")]

    hs_by_hosp_spec: Dict[tuple, Dict[str, Any]] = {}
    for hs in all_hs:
        if hs.get("hospital_id") and hs.get("speciality_id"):
            hs_by_hosp_spec[(hs["hospital_id"], hs["speciality_id"])] = hs

    assigns_by_doc: Dict[str, List[Dict[str, Any]]] = {}
    for da in all_assignments:
        did = da.get("doctor_id")
        if did:
            assigns_by_doc.setdefault(did, []).append(da)

    rules_by_assign: Dict[str, List[Dict[str, Any]]] = {}
    for r in all_rules:
        aid = r.get("doctor_assignment_id")
        if aid:
            rules_by_assign.setdefault(aid, []).append(r)

    options_cache: Dict[str, Optional[Dict[str, Any]]] = {}
    spec_slug_filter = (speciality_slug or "").strip().lower()
    search_filter = (search or "").strip().lower()

    results: List[tuple[str, DoctorDetail]] = []
    for doc in all_doctors:
        if not bool(doc.get("is_verified", True)):
            continue
        doc_id = doc.get("id")
        if not doc_id:
            continue
        u = users_by_id.get(doc_id)
        if not u:
            continue

        # Doctor self-scope enforcement
        if not user.is_super_admin and not user.is_hospital_admin and user.is_doctor:
            if doc_id != user.user_id:
                continue

        raw_assigns = assigns_by_doc.get(doc_id, [])
        assign_summaries: List[AssignmentSummary] = []
        assign_hosp_ids: Set[str] = set()
        assign_branch_ids: Set[str] = set()
        doc_schedule_rules: List[Dict[str, Any]] = []

        for da in raw_assigns:
            bd = bd_by_id.get(da.get("branch_department_id") or "")
            bid = (bd.get("branch_id") if bd else None) or da.get("branch_id")
            b = branch_by_id.get(bid or "")
            if not b:
                continue
            h = hosp_by_id.get(b.get("hospital_id") or "")
            if not h:
                continue
            dept = dept_by_id.get(bd.get("department_id") or "") if bd else None
            fee_val = (
                float(da["consultation_fee"])
                if da.get("consultation_fee") is not None
                else (float(doc["consultation_fee"]) if doc.get("consultation_fee") is not None else None)
            )
            assign_hosp_ids.add(h["id"])
            assign_branch_ids.add(b["id"])
            assign_summaries.append(
                AssignmentSummary(
                    id=da["id"],
                    hospital_id=h["id"],
                    hospital_name=h.get("name") or "",
                    hospital_slug=h.get("slug") or "",
                    branch_id=b["id"],
                    branch_name=b.get("name") or b.get("branch_name") or "",
                    department_name=(dept.get("name") if dept else None) or "General OPD",
                    consultation_fee=fee_val,
                    consultation_mode=da.get("consultation_mode") or "in_person",
                    is_active=bool(da.get("is_active", True)),
                )
            )
            doc_schedule_rules.extend(rules_by_assign.get(da["id"], []))

        assign_summaries.sort(key=lambda a: (a.hospital_name.lower(), a.branch_name.lower()))
        doc_schedule_rules.sort(
            key=lambda r: (
                int(r.get("day_of_week") if r.get("day_of_week") is not None else (r.get("weekday") or 0)),
                str(r.get("start_time") or ""),
            )
        )

        doc_hosp_ids = set(assign_hosp_ids)
        if doc.get("hospital_id"):
            doc_hosp_ids.add(doc["hospital_id"])

        # Hospital scope filtering
        if hospital_id:
            if hospital_id not in doc_hosp_ids:
                continue
        elif not user.is_super_admin and user.is_hospital_admin:
            if not (doc_hosp_ids & user.hospital_ids):
                continue

        if branch_id and branch_id not in assign_branch_ids:
            continue

        resolved_hosp_id = doc.get("hospital_id") or (
            assign_summaries[0].hospital_id if assign_summaries else None
        )
        specs, primary_spec_id, spec_slugs_lower = _resolve_doctor_specialities(
            doc_id,
            resolved_hosp_id,
            all_ds,
            raw_assigns,
            hs_by_hosp_spec,
            spec_by_id,
        )

        if spec_slug_filter and spec_slug_filter != "all":
            if spec_slug_filter not in spec_slugs_lower:
                continue

        first_name = u.get("first_name") or ""
        last_name = u.get("last_name") or ""
        qualification = doc.get("qualification") or ""
        bio = doc.get("bio")

        if search_filter:
            haystack = f"{first_name} {last_name} {qualification} {bio or ''}".lower()
            if search_filter not in haystack:
                continue

        if resolved_hosp_id and resolved_hosp_id not in options_cache:
            options_cache[resolved_hosp_id] = _build_hospital_options(
                resolved_hosp_id, all_hs, spec_by_id, branch_by_id
            )

        exp_years = (
            int(doc["experience_years"])
            if doc.get("experience_years") is not None
            else int(doc.get("experience") or 0)
        )

        results.append(
            (
                first_name.lower(),
                DoctorDetail(
                    id=doc_id,
                    hospital_id=resolved_hosp_id,
                    profile=ProfileData(
                        id=doc_id,
                        first_name=first_name,
                        last_name=last_name,
                        email=u.get("email") or "",
                        phone=u.get("phone"),
                        avatar_url=u.get("avatar_url") if u.get("avatar_url") is not None else doc.get("avatar_url"),
                    ),
                    medical_license_number=doc.get("medical_license_number") or "",
                    qualification=qualification,
                    experience_years=exp_years,
                    bio=bio,
                    consultation_fee=float(doc["consultation_fee"]) if doc.get("consultation_fee") is not None else None,
                    follow_up_days=doc.get("follow_up_days"),
                    follow_up_fee=float(doc["follow_up_fee"]) if doc.get("follow_up_fee") is not None else None,
                    is_verified=bool(doc.get("is_verified", True)),
                    registration_verified=bool(doc.get("registration_verified")),
                    languages=_parse_string_list(doc.get("languages")),
                    expertise_areas=_parse_string_list(doc.get("areas_of_expertise")),
                    areas_of_expertise=_parse_string_list(doc.get("areas_of_expertise")),
                    primary_speciality_id=primary_spec_id,
                    speciality_ids=[s.id for s in specs],
                    specialities=specs,
                    assignments=assign_summaries,
                    schedule_rules=doc_schedule_rules,
                    options=options_cache.get(resolved_hosp_id) if resolved_hosp_id else None,
                ),
            )
        )

    results.sort(key=lambda item: item[0])
    return [item[1] for item in results]


@router.get("/{id}", response_model=DoctorDetail)
def get_doctor_by_id(
    id: str,
    user: UserContext = Depends(get_current_user),
):
    """
    Get full profile, specialities (resolved from hospital_specialities),
    branch assignments, schedule rules, and hospital-scoped options for a single doctor.
    Enforces tenant boundaries for hospital administrators.
    """
    doc = catalyst_store.find_one("doctors", id=id)
    if not doc or _is_doctor_deleted(doc):
        raise HTTPException(status_code=404, detail="Doctor not found.")
    u = catalyst_store.find_one("users", id=id)
    if not u:
        raise HTTPException(status_code=404, detail="Doctor not found.")

    doc_hosp_ids = _get_doctor_hospital_ids(id)

    if not user.is_super_admin:
        if user.is_doctor and user.user_id == id:
            pass
        elif user.is_hospital_admin:
            if not (doc_hosp_ids & user.hospital_ids):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot access doctor assigned to another hospital.",
                )
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Insufficient permissions to access doctor details.",
            )

    resolved_hospital_id = doc.get("hospital_id") or (
        next(iter(sorted(doc_hosp_ids))) if doc_hosp_ids else None
    )

    raw_assigns = [
        da
        for da in catalyst_store.select("doctor_assignments", where={"doctor_id": id, "is_active": True})
        if str(da.get("status") or "active").strip().lower() not in ("inactive", "deleted", "archived", "disabled")
    ]
    bd_by_id = {bd["id"]: bd for bd in catalyst_store.list_all("branch_departments")}
    dept_by_id = {d["id"]: d for d in catalyst_store.list_all("departments")}
    branch_by_id = {b["id"]: b for b in catalyst_store.list_all("branches")}
    hosp_by_id = {h["id"]: h for h in catalyst_store.list_all("hospitals")}
    all_ds = catalyst_store.select("doctor_specialities", where={"doctor_id": id, "is_active": True})
    all_hs = catalyst_store.list_all("hospital_specialities")
    spec_by_id = {s["id"]: s for s in catalyst_store.list_all("specialities")}

    hs_by_hosp_spec: Dict[tuple, Dict[str, Any]] = {}
    for hs in all_hs:
        if hs.get("hospital_id") and hs.get("speciality_id"):
            hs_by_hosp_spec[(hs["hospital_id"], hs["speciality_id"])] = hs

    assign_summaries: List[AssignmentSummary] = []
    active_assign_ids: Set[str] = set()
    for da in raw_assigns:
        bd = bd_by_id.get(da.get("branch_department_id") or "")
        bid = (bd.get("branch_id") if bd else None) or da.get("branch_id")
        b = branch_by_id.get(bid or "")
        if not b:
            continue
        h = hosp_by_id.get(b.get("hospital_id") or "")
        if not h:
            continue
        dept = dept_by_id.get(bd.get("department_id") or "") if bd else None
        fee_val = (
            float(da["consultation_fee"])
            if da.get("consultation_fee") is not None
            else (float(doc["consultation_fee"]) if doc.get("consultation_fee") is not None else None)
        )
        da_sid = da.get("speciality_id")
        da_hs = hs_by_hosp_spec.get((h["id"], da_sid)) if da_sid else None
        da_sp = spec_by_id.get(da_sid) if da_sid else None
        da_spec_name = ((da_hs.get("name") or "").strip() if da_hs else "") or (da_sp.get("name") if da_sp else None)
        da_spec_slug = ((da_hs.get("slug") or "").strip() if da_hs else "") or (da_sp.get("slug") if da_sp else None)
        active_assign_ids.add(da["id"])
        assign_summaries.append(
            AssignmentSummary(
                id=da["id"],
                hospital_id=h["id"],
                hospital_name=h.get("name") or "",
                hospital_slug=h.get("slug") or "",
                branch_id=b["id"],
                branch_name=b.get("name") or b.get("branch_name") or "",
                department_name=(dept.get("name") if dept else None) or "General OPD",
                speciality_id=da_sid,
                speciality_name=da_spec_name,
                speciality_slug=da_spec_slug,
                consultation_fee=fee_val,
                consultation_mode=da.get("consultation_mode") or "in_person",
                is_active=bool(da.get("is_active", True)),
            )
        )
    assign_summaries.sort(key=lambda a: (a.hospital_name.lower(), a.branch_name.lower()))

    specs, primary_spec_id, _ = _resolve_doctor_specialities(
        id,
        resolved_hospital_id,
        all_ds,
        raw_assigns,
        hs_by_hosp_spec,
        spec_by_id,
    )

    doc_rules: List[Dict[str, Any]] = []
    if active_assign_ids:
        doc_rules = [
            r
            for r in catalyst_store.select("schedule_rules", where={"is_active": True})
            if r.get("doctor_assignment_id") in active_assign_ids
        ]
        doc_rules.sort(
            key=lambda r: (
                int(r.get("day_of_week") if r.get("day_of_week") is not None else (r.get("weekday") or 0)),
                str(r.get("start_time") or ""),
            )
        )

    options = _build_hospital_options(resolved_hospital_id, all_hs, spec_by_id, branch_by_id)
    exp_years = (
        int(doc["experience_years"])
        if doc.get("experience_years") is not None
        else int(doc.get("experience") or 0)
    )

    social_urls = extract_doctor_social_urls(doc)
    ig_pip = extract_doctor_instagram_pip_fields(doc)
    has_pwd = bool(u.get("password_hash") and str(u["password_hash"]).strip())
    login_active = u.get("is_active") is not False
    inv_status = "Deactivated" if not login_active else ("Active" if has_pwd else "Pending")

    hds_row = (
        catalyst_store.find_one("hospital_doctor_slugs", doctor_id=doc["id"], hospital_id=resolved_hospital_id)
        if resolved_hospital_id
        else catalyst_store.find_one("hospital_doctor_slugs", doctor_id=doc["id"])
    )

    return DoctorDetail(
        id=doc["id"],
        slug=hds_row.get("slug") if hds_row else None,
        hospital_id=resolved_hospital_id,
        profile=ProfileData(
            id=doc["id"],
            first_name=u.get("first_name") or "",
            last_name=u.get("last_name") or "",
            email=u.get("email") or "",
            phone=u.get("phone"),
            avatar_url=u.get("avatar_url") if u.get("avatar_url") is not None else doc.get("avatar_url"),
        ),
        medical_license_number=doc.get("medical_license_number") or "",
        qualification=doc.get("qualification") or "",
        experience_years=exp_years,
        bio=doc.get("bio"),
        consultation_fee=float(doc["consultation_fee"]) if doc.get("consultation_fee") is not None else None,
        follow_up_days=doc.get("follow_up_days"),
        follow_up_fee=float(doc["follow_up_fee"]) if doc.get("follow_up_fee") is not None else None,
        **social_urls,
        **ig_pip,
        invite_status=inv_status,
        has_password=has_pwd,
        login_active=login_active,
        username=u.get("username") or u.get("email") or "",
        last_login_at=u.get("last_login_at"),
        is_verified=bool(doc.get("is_verified", True)),
        registration_verified=bool(doc.get("registration_verified")),
        languages=_parse_string_list(doc.get("languages")),
        expertise_areas=_parse_string_list(doc.get("areas_of_expertise")),
        areas_of_expertise=_parse_string_list(doc.get("areas_of_expertise")),
        primary_speciality_id=primary_spec_id,
        speciality_ids=[s.id for s in specs],
        specialities=specs,
        assignments=assign_summaries,
        schedule_rules=doc_rules,
        options=options,
    )


class DoctorSocialUpdate(BaseModel):
    show_social_public: bool
    instagram: Optional[str] = None
    linkedin: Optional[str] = None
    facebook: Optional[str] = None
    x: Optional[str] = None
    youtube: Optional[str] = None
    website: Optional[str] = None
    instagram_post: Optional[str] = None
    youtube_video: Optional[str] = None
    linkedin_embed: Optional[str] = None


def validate_url_protocol(url: Optional[str], field_name: str) -> Optional[str]:
    if not url:
        return None
    trimmed = url.strip()
    if not trimmed:
        return None
    if not trimmed.startswith("https://"):
        raise HTTPException(
            status_code=422,
            detail=f"{field_name} must begin with secure 'https://' protocol.",
        )
    return trimmed


@router.put("/{id}/social")
def update_doctor_social(
    id: str,
    data: DoctorSocialUpdate,
    user: UserContext = Depends(get_current_user),
):
    """
    Update doctor social links and preview embeds with server-side URL validation.
    Enforces default-deny RBAC for doctor self-edit or scoped hospital admin.
    """
    if not user.is_super_admin:
        if user.is_doctor and user.user_id == id:
            pass
        elif user.is_hospital_admin:
            doc_hosps = _get_doctor_hospital_ids(id)
            if not (doc_hosps & user.hospital_ids):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot update social links for another hospital's doctor.",
                )
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Only the doctor or an authorized hospital administrator may edit social links.",
            )

    errors: Dict[str, str] = {}

    # 1. Instagram Post/Reel Validation
    cleaned_ig_post = validate_url_protocol(data.instagram_post, "Instagram post/reel")
    if cleaned_ig_post:
        if "instagram.com" not in cleaned_ig_post:
            errors["instagram_post"] = "Instagram post URL must belong to instagram.com"
        elif not ("/p/" in cleaned_ig_post or "/reel/" in cleaned_ig_post):
            errors["instagram_post"] = "Featured Instagram link must be a single post (/p/[code]) or reel (/reel/[code])."

    # 2. YouTube Video Validation
    cleaned_yt_video = validate_url_protocol(data.youtube_video, "YouTube video")
    if cleaned_yt_video:
        if not ("youtube.com" in cleaned_yt_video or "youtu.be" in cleaned_yt_video):
            errors["youtube_video"] = "YouTube video URL must belong to youtube.com or youtu.be"
        elif not (
            "v=" in cleaned_yt_video
            or "youtu.be/" in cleaned_yt_video
            or "/shorts/" in cleaned_yt_video
            or "/embed/" in cleaned_yt_video
        ):
            errors["youtube_video"] = "Featured YouTube link must be a specific video URL (e.g. watch?v=... or youtu.be/...)."

    # 3. LinkedIn Embed Validation
    cleaned_li_embed = None
    if data.linkedin_embed:
        raw_embed = data.linkedin_embed.strip()
        if "<iframe" in raw_embed.lower():
            m = re.search(
                r'src=["\'](https://www\.linkedin\.com/embed/feed/update/[^"\']+)["\']',
                raw_embed,
            )
            if m:
                cleaned_li_embed = m.group(1)
            else:
                errors["linkedin_embed"] = "LinkedIn iframe code does not contain a valid embed feed update source."
        elif raw_embed.startswith("https://www.linkedin.com/embed/feed/update/"):
            cleaned_li_embed = raw_embed
        else:
            errors["linkedin_embed"] = "LinkedIn embed must begin with 'https://www.linkedin.com/embed/feed/update/' from 'Embed this post'."

    # 4. Standard Profile Links Validation
    cleaned_ig = validate_url_protocol(data.instagram, "Instagram profile")
    if cleaned_ig and "instagram.com" not in cleaned_ig:
        errors["instagram"] = "Instagram profile link must belong to instagram.com"

    cleaned_li = validate_url_protocol(data.linkedin, "LinkedIn profile")
    if cleaned_li and "linkedin.com" not in cleaned_li:
        errors["linkedin"] = "LinkedIn profile link must belong to linkedin.com"

    cleaned_fb = validate_url_protocol(data.facebook, "Facebook page")
    if cleaned_fb and "facebook.com" not in cleaned_fb:
        errors["facebook"] = "Facebook page link must belong to facebook.com"

    cleaned_x = validate_url_protocol(data.x, "X profile")
    if cleaned_x and not ("x.com" in cleaned_x or "twitter.com" in cleaned_x):
        errors["x"] = "X profile link must belong to x.com or twitter.com"

    cleaned_yt = validate_url_protocol(data.youtube, "YouTube channel")
    if cleaned_yt and not ("youtube.com" in cleaned_yt or "youtu.be" in cleaned_yt):
        errors["youtube"] = "YouTube channel link must belong to youtube.com"

    cleaned_web = validate_url_protocol(data.website, "Website")

    if errors:
        raise HTTPException(status_code=422, detail={"errors": errors})

    social_dict: Dict[str, str] = {}
    if cleaned_ig:
        social_dict["instagram"] = cleaned_ig
    if cleaned_li:
        social_dict["linkedin"] = cleaned_li
    if cleaned_fb:
        social_dict["facebook"] = cleaned_fb
    if cleaned_x:
        social_dict["x"] = cleaned_x
    if cleaned_yt:
        social_dict["youtube"] = cleaned_yt
    if cleaned_web:
        social_dict["website"] = cleaned_web
    if cleaned_ig_post:
        social_dict["instagram_post"] = cleaned_ig_post
    if cleaned_yt_video:
        social_dict["youtube_video"] = cleaned_yt_video
    if cleaned_li_embed:
        social_dict["linkedin_embed"] = cleaned_li_embed

    social_json = json.dumps(social_dict)

    doc = catalyst_store.find_one("doctors", id=id)
    if not doc:
        raise HTTPException(status_code=404, detail="Doctor not found.")

    catalyst_store.update_by_rowid(
        "doctors",
        str(doc["ROWID"]),
        {
            "social_links": social_json,
            "show_social_public": bool(data.show_social_public),
        },
    )

    _write_audit_log(
        user.user_id,
        "update_social",
        "doctor",
        id,
        old_values={"show_social_public": doc.get("show_social_public"), "social_links": doc.get("social_links")},
        new_values={"show_social_public": bool(data.show_social_public), "social_links": social_dict},
    )

    return {
        "success": True,
        "show_social_public": data.show_social_public,
        "social_links": social_dict,
    }


class CreateDoctorRequest(BaseModel):
    first_name: str
    last_name: str = ""
    email: str
    phone: Optional[str] = None
    avatar_url: Optional[str] = None
    medical_license_number: Optional[str] = None
    qualification: Optional[str] = ""
    experience_years: int = 5
    bio: Optional[str] = None
    consultation_fee: Optional[float] = Field(None, ge=0)
    follow_up_days: Optional[int] = Field(None, ge=0, le=365)
    follow_up_fee: Optional[float] = Field(None, ge=0)
    hospital_id: Optional[str] = None
    branch_id: Optional[str] = None
    branch_ids: Optional[List[str]] = None
    branch_assignments: Optional[List[BranchSpecialityAssignmentInput]] = None
    primary_speciality_id: Optional[str] = None
    speciality_ids: Optional[List[str]] = None
    custom_slug: Optional[str] = None
    linkedin_url: Optional[str] = None
    instagram_url: Optional[str] = None
    instagram_username: Optional[str] = None
    instagram_display_name: Optional[str] = None
    instagram_followers_count: Optional[int] = None
    instagram_following_count: Optional[int] = None
    instagram_bio: Optional[str] = None
    instagram_handle: Optional[str] = None
    facebook_url: Optional[str] = None
    x_url: Optional[str] = None
    youtube_url: Optional[str] = None
    website_url: Optional[str] = None
    languages: Optional[List[str]] = None
    expertise_areas: Optional[List[str]] = None
    areas_of_expertise: Optional[List[str]] = None


@router.post("", status_code=201)
def create_doctor(
    req: CreateDoctorRequest,
    request: Request,
    user: UserContext = Depends(require_hospital_admin),
):
    """
    Creates a new doctor user, credentials, role, specialities, hospital slug,
    optional branch assignment(s), and one-time password setup token in Catalyst Data Store.
    Enforces single-hospital invariant, idempotency on retries, and tenant boundaries.
    """
    if not user.is_super_admin:
        if req.hospital_id and req.hospital_id not in user.hospital_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Cannot add doctors to another hospital.",
            )
        if not req.hospital_id:
            if len(user.hospital_ids) == 1:
                req.hospital_id = next(iter(user.hospital_ids))
            else:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="hospital_id is required when creating a doctor.",
                )
    elif not req.hospital_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="hospital_id is required when creating a doctor (one doctor belongs to one hospital).",
        )

    idemp_key = (request.headers.get("Idempotency-Key") or "").strip()[:128]
    if idemp_key:
        cache_k = (user.user_id, str(req.hospital_id), idemp_key)
        now_mono = time.monotonic()
        with _CREATE_DOCTOR_IDEMPOTENCY_LOCK:
            cached = _CREATE_DOCTOR_IDEMPOTENCY.get(cache_k)
            if cached and (now_mono - cached[0]) < _CREATE_DOCTOR_IDEMPOTENCY_TTL_SECONDS:
                return dict(cached[1])

    now_iso = datetime.now(timezone.utc).isoformat()
    doc_id = f"doc-{secrets.token_hex(4)}"
    normalized_email = (req.email or "").strip().lower()
    if not normalized_email:
        raise HTTPException(status_code=422, detail="Email address is required.")
    if not _EMAIL_RE.match(normalized_email):
        raise HTTPException(status_code=422, detail="Please provide a valid email address.")

    full_name = f"{req.first_name.strip()} {req.last_name.strip()}".strip()
    raw_slug = (req.custom_slug or "").strip().lower() or re.sub(r"[^a-z0-9]+", "-", full_name.lower()).strip("-")
    if not raw_slug.startswith("dr-"):
        raw_slug = f"dr-{raw_slug}"

    # Validate single hospital & optional branch(es) upfront
    hosp = catalyst_store.find_one("hospitals", id=req.hospital_id)
    if not hosp:
        raise HTTPException(status_code=404, detail="Hospital not found.")

    target_branch_ids: List[str] = []
    validated_spec_ids: List[str] = []
    primary_spec_id: Optional[str] = None
    if req.branch_ids is not None:
        target_branch_ids = list(dict.fromkeys([str(b).strip() for b in req.branch_ids if str(b).strip()]))
    if req.branch_id and req.branch_id.strip() not in target_branch_ids:
        target_branch_ids.insert(0, req.branch_id.strip())

    for bid in target_branch_ids:
        br = catalyst_store.find_one("branches", id=bid) or catalyst_store.find_one("branches", ROWID=bid)
        if not br or br.get("is_active") is False:
            raise HTTPException(status_code=404, detail="Branch not found.")
        if br.get("hospital_id") != req.hospital_id:
            raise HTTPException(
                status_code=400,
                detail="Selected branch does not belong to the specified hospital.",
            )

    # Validate branch_assignments (per-branch specialities & optional branch fee) if provided
    validated_branch_assignments: Optional[List[Dict[str, Any]]] = None
    if req.branch_assignments is not None:
        validated_branch_assignments = []
        all_ba_spec_ids: List[str] = []
        for ba in req.branch_assignments:
            bid = str(ba.branch_id or "").strip()
            if not bid:
                raise HTTPException(status_code=422, detail="Each branch assignment must specify a branch_id.")
            br = catalyst_store.find_one("branches", id=bid) or catalyst_store.find_one("branches", ROWID=bid)
            if not br or br.get("is_active") is False:
                raise HTTPException(status_code=404, detail="Branch not found.")
            if br.get("hospital_id") != req.hospital_id:
                raise HTTPException(
                    status_code=400,
                    detail="Selected branch does not belong to the specified hospital.",
                )
            ba_specs: List[str] = []
            if ba.speciality_ids:
                ba_specs, _ = validate_doctor_specialities_for_hospital(
                    None, req.hospital_id, ba.speciality_ids, None, allow_empty=True
                )
            all_ba_spec_ids.extend(ba_specs)
            clean_spec_fees: Dict[str, Optional[float]] = {}
            if ba.speciality_fees:
                for sf_k, sf_v in ba.speciality_fees.items():
                    if sf_v is None:
                        clean_spec_fees[str(sf_k)] = None
                    else:
                        fv = float(sf_v)
                        if fv < 0 or fv > 100000:
                            raise HTTPException(status_code=422, detail="Consultation fee must be between 0 and 100,000.")
                        clean_spec_fees[str(sf_k)] = fv
            validated_branch_assignments.append(
                {
                    "branch_id": br["id"],
                    "speciality_ids": ba_specs,
                    "consultation_fee": ba.consultation_fee if ba.consultation_fee is not None else req.consultation_fee,
                    "speciality_fees": clean_spec_fees,
                    "designation": (ba.designation or "").strip() or None,
                }
            )
            if br["id"] not in target_branch_ids:
                target_branch_ids.append(br["id"])
        if all_ba_spec_ids and req.speciality_ids is None and req.primary_speciality_id is None:
            validated_spec_ids, primary_spec_id = validate_doctor_specialities_for_hospital(
                None, req.hospital_id, list(dict.fromkeys(all_ba_spec_ids)), all_ba_spec_ids[0], allow_empty=True
            )

    # Validate specialities strictly belong to this hospital BEFORE creating any rows (Rule 2)
    if req.speciality_ids is not None or req.primary_speciality_id is not None:
        validated_spec_ids, primary_spec_id = validate_doctor_specialities_for_hospital(
            None,
            req.hospital_id,
            req.speciality_ids,
            req.primary_speciality_id,
            allow_empty=False,
        )

    # Enforce hospital license seat limit before creating any rows
    enforce_doctor_seat_limit(req.hospital_id, activating_new_doctor=True)

    # Reject duplicate email across entire platform with clear conflict message
    all_users = catalyst_store.list_all("users")
    if any((u.get("email") or "").strip().lower() == normalized_email for u in all_users):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This email is already in use by another account.",
        )

    # Check license uniqueness (auto-generate cleanly if omitted during quick onboarding)
    clean_license = (req.medical_license_number or "").strip() or f"CANTO-{secrets.token_hex(3).upper()}"
    all_doctors = catalyst_store.list_all("doctors")
    if any((d.get("medical_license_number") or "").strip().lower() == clean_license.lower() for d in all_doctors):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Medical license '{clean_license}' is already registered.",
        )

    # 1. User profile (`users` table in Catalyst Data Store)
    clean_avatar = req.avatar_url.strip() if req.avatar_url and req.avatar_url.strip() else None
    try:
        catalyst_store.insert(
            "users",
            {
                "id": doc_id,
                "role_id": "doctor",
                "name": full_name or normalized_email,
                "first_name": req.first_name.strip(),
                "last_name": req.last_name.strip(),
                "email": normalized_email,
                "username": normalized_email,
                "phone": req.phone.strip() if req.phone else None,
                "avatar_url": clean_avatar,
                "password_hash": None,
                "failed_login_attempts": 0,
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
    except CatalystDuplicateError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This email cannot be used.",
        )

    # 2. Doctor credentials (strictly owned by a single hospital)
    cleaned_social_cols: Dict[str, Optional[str]] = {}
    cleaned_social_json: Dict[str, str] = {}
    for col_name, sl_key in DOCTOR_SOCIAL_FIELDS:
        val = getattr(req, col_name, None)
        cleaned = validate_https_url(val, col_name) if val is not None else None
        cleaned_social_cols[col_name] = cleaned
        if cleaned:
            cleaned_social_json[sl_key] = cleaned

    ig_username = validate_instagram_username(
        req.instagram_username if req.instagram_username is not None else req.instagram_handle
    )
    if not ig_username and cleaned_social_cols.get("instagram_url"):
        ig_username = extract_instagram_handle(cleaned_social_cols["instagram_url"])
    if ig_username and not cleaned_social_cols.get("instagram_url"):
        ig_url = f"https://www.instagram.com/{ig_username}"
        cleaned_social_cols["instagram_url"] = ig_url
        cleaned_social_json["instagram"] = ig_url

    try:
        catalyst_store.insert(
            "doctors",
            {
                "id": doc_id,
                "user_id": doc_id,
                "hospital_id": req.hospital_id,
                "speciality_id": primary_spec_id or "unassigned",
                "medical_license_number": clean_license,
                "qualification": (req.qualification or "").strip(),
                "experience": req.experience_years,
                "experience_years": req.experience_years,
                "bio": req.bio.strip() if req.bio else None,
                "consultation_fee": req.consultation_fee,
                "follow_up_days": req.follow_up_days,
                "follow_up_fee": req.follow_up_fee,
                "avatar_url": clean_avatar,
                "status": "active",
                "is_verified": True,
                "registration_verified": False,
                "social_links": json.dumps(cleaned_social_json) if cleaned_social_json else "{}",
                "show_social_public": bool(cleaned_social_json or ig_username),
                "instagram_username": ig_username,
                "instagram_display_name": validate_instagram_display_name(req.instagram_display_name),
                "instagram_followers_count": validate_optional_social_count(
                    req.instagram_followers_count, "instagram_followers_count"
                ),
                "instagram_following_count": validate_optional_social_count(
                    req.instagram_following_count, "instagram_following_count"
                ),
                "instagram_bio": validate_instagram_bio(req.instagram_bio),
                "languages": json.dumps(_validate_string_list(req.languages, "languages")) if req.languages is not None else "[]",
                "areas_of_expertise": json.dumps(
                    _validate_string_list(
                        req.expertise_areas if req.expertise_areas is not None else req.areas_of_expertise,
                        "expertise_areas",
                    )
                )
                if (req.expertise_areas is not None or req.areas_of_expertise is not None)
                else "[]",
                **cleaned_social_cols,
                "created_at": now_iso,
            },
        )
    except CatalystDuplicateError:
        catalyst_store.delete_by_id("users", doc_id)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Medical license '{clean_license}' is already registered.",
        )

    # 3. Role (`role_id='doctor'`, scoped to `hospital_id`)
    first_branch_id = target_branch_ids[0] if target_branch_ids else None
    catalyst_store.insert(
        "user_roles",
        {
            "id": f"ur-{secrets.token_hex(4)}",
            "user_id": doc_id,
            "role_id": "doctor",
            "hospital_id": req.hospital_id,
            "branch_id": first_branch_id,
            "composite_key": f"{doc_id}_doctor_{req.hospital_id}_{first_branch_id or 'all'}",
            "granted_at": now_iso,
        },
    )

    # 4. Hospital Doctor Slug
    existing_slugs = {
        (s.get("slug") or "").strip().lower()
        for s in catalyst_store.select("hospital_doctor_slugs", where={"hospital_id": req.hospital_id})
    }
    counter = 1
    cand_slug = raw_slug
    while cand_slug.lower() in existing_slugs:
        cand_slug = f"{raw_slug}-{counter}"
        counter += 1
    final_doc_slug = cand_slug

    catalyst_store.insert(
        "hospital_doctor_slugs",
        {
            "id": f"hds-{secrets.token_hex(4)}",
            "hospital_id": req.hospital_id,
            "doctor_id": doc_id,
            "slug": final_doc_slug,
            "composite_key": f"{req.hospital_id}_{final_doc_slug.lower()}",
            "created_at": now_iso,
        },
    )

    # 5. Branch Assignment(s) if provided (branch-specific specialities supported)
    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    if validated_branch_assignments:
        seen_pairs: Set[Tuple[str, Optional[str]]] = set()
        for ba in validated_branch_assignments:
            bid = ba["branch_id"]
            bd_id = _ensure_branch_department_id(req.hospital_id, bid, hosp.get("name") or "Hospital")
            specs_for_branch: List[Optional[str]] = list(ba["speciality_ids"]) if ba["speciality_ids"] else [primary_spec_id]
            for sid in specs_for_branch:
                pair_key = (bid, sid)
                if pair_key in seen_pairs:
                    continue
                seen_pairs.add(pair_key)
                pair_fee = (
                    ba["speciality_fees"][sid]
                    if (sid and sid in (ba.get("speciality_fees") or {}))
                    else ba["consultation_fee"]
                )
                catalyst_store.insert(
                    "doctor_assignments",
                    {
                        "id": f"assign-{secrets.token_hex(4)}",
                        "doctor_id": doc_id,
                        "branch_department_id": bd_id,
                        "branch_id": bid,
                        "speciality_id": sid,
                        "consultation_fee": pair_fee,
                        "designation": ba["designation"],
                        "follow_up_days": req.follow_up_days,
                        "follow_up_fee": req.follow_up_fee,
                        "consultation_mode": "both",
                        "start_date": today_str,
                        "status": "active",
                        "is_active": True,
                        "created_at": now_iso,
                    },
                )
    else:
        for bid in target_branch_ids:
            bd_id = _ensure_branch_department_id(req.hospital_id, bid, hosp.get("name") or "Hospital")
            assign_id = f"assign-{secrets.token_hex(4)}"
            catalyst_store.insert(
                "doctor_assignments",
                {
                    "id": assign_id,
                    "doctor_id": doc_id,
                    "branch_department_id": bd_id,
                    "branch_id": bid,
                    "speciality_id": primary_spec_id,
                    "consultation_fee": req.consultation_fee,
                    "follow_up_days": req.follow_up_days,
                    "follow_up_fee": req.follow_up_fee,
                    "consultation_mode": "both",
                    "start_date": today_str,
                    "status": "active",
                    "is_active": True,
                    "created_at": now_iso,
                },
            )

    # 6. Specialities (via two-way sync helper; preserve branch-specific specialities when configured)
    if validated_spec_ids and primary_spec_id:
        sync_doctor_specialities_from_doctor(
            None,
            doc_id,
            req.hospital_id,
            validated_spec_ids,
            primary_spec_id,
            preserve_branch_specialities=bool(validated_branch_assignments),
        )

    # 7. Generate 48h single-use set-password token (stored hashed) & send account_invite email
    raw_token, expires_at = create_one_time_token(doc_id, token_type="account_invite", ttl_hours=48)
    base = frontend_base_url()
    hosp_slug = hosp.get("slug") or req.hospital_id
    email_res = send_email(
        normalized_email,
        "account_invite",
        {
            "name": full_name or normalized_email,
            "hospital_name": hosp.get("name") or req.hospital_id,
            "hospital_slug": hosp_slug,
            "public_url": f"{base}/{hosp_slug}",
            "role": "Doctor",
            "username": normalized_email,
            "dashboard_url": f"{base}/admin/hospital/{hosp_slug}/doctor/{final_doc_slug}",
            "login_url": f"{base}/login",
            "action_url": f"{base}/set-password?token={raw_token}",
        },
    )

    check_and_send_license_warnings(req.hospital_id)
    _invalidate_hospital_landing_cache(req.hospital_id)

    _write_audit_log(
        user.user_id,
        "create",
        "doctor",
        doc_id,
        old_values=None,
        new_values={
            "hospital_id": req.hospital_id,
            "email": normalized_email,
            "slug": final_doc_slug,
            "branch_ids": target_branch_ids,
            "speciality_ids": validated_spec_ids,
            "email_status": email_res.get("status"),
            "email_log_id": email_res.get("email_log_id"),
        },
    )

    resp: Dict[str, Any] = {
        "success": True,
        "invite_sent": email_res.get("status") == "sent",
        "email_status": email_res.get("status"),
        "email_error": email_res.get("error"),
        "email_log_id": email_res.get("email_log_id"),
        "doctor": {
            "id": doc_id,
            "name": full_name,
            "email": normalized_email,
            "username": normalized_email,
            "slug": final_doc_slug,
            "invite_status": "Pending",
            "medical_license_number": clean_license,
            "qualification": (req.qualification or "").strip(),
            "experience_years": req.experience_years,
            "consultation_fee": req.consultation_fee,
        },
        "expires_at": expires_at,
    }
    if IS_TEST_MODE:
        resp["set_password_token"] = raw_token
        resp["set_password_link"] = f"/set-password?token={raw_token}"
    if idemp_key:
        with _CREATE_DOCTOR_IDEMPOTENCY_LOCK:
            _CREATE_DOCTOR_IDEMPOTENCY[(user.user_id, str(req.hospital_id), idemp_key)] = (
                time.monotonic(),
                dict(resp),
            )
    return resp


def _authorize_doctor_admin(doc_id: str, user: UserContext) -> tuple[Dict[str, Any], Dict[str, Any], str]:
    doc = catalyst_store.find_one("doctors", id=doc_id)
    u = catalyst_store.find_one("users", id=doc_id)
    if not doc or _is_doctor_deleted(doc) or not u:
        raise HTTPException(status_code=404, detail="Doctor not found.")
    doc_hosps = _get_doctor_hospital_ids(doc_id)
    if not user.is_super_admin:
        if not user.is_hospital_admin or not (doc_hosps & user.hospital_ids):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permissions to access this page.",
            )
    hosp_id = doc.get("hospital_id") or (next(iter(sorted(doc_hosps))) if doc_hosps else "")
    return doc, u, hosp_id


@router.post("/{id}/enable-login")
def enable_doctor_login(
    id: str,
    user: UserContext = Depends(require_hospital_admin),
):
    """Enables login for an existing doctor (username = email) and emails a 48h invite link."""
    doc, u, hosp_id = _authorize_doctor_admin(id, user)
    if u.get("is_active") is False and hosp_id:
        enforce_doctor_seat_limit(hosp_id, activating_new_doctor=True)

    clean_email = (u.get("email") or "").strip().lower()
    if not clean_email:
        raise HTTPException(status_code=422, detail="Doctor has no email address configured.")

    now_iso = datetime.now(timezone.utc).isoformat()
    catalyst_store.update_by_rowid(
        "users",
        str(u["ROWID"]),
        {
            "is_active": True,
            "username": u.get("username") or clean_email,
            "updated_at": now_iso,
        },
    )
    hosp = catalyst_store.find_one("hospitals", id=hosp_id) or {}
    raw_token, expires_at = create_one_time_token(id, token_type="account_invite", ttl_hours=48)
    base = frontend_base_url()
    hosp_slug = hosp.get("slug") or hosp_id
    doc_slug = _doc.get("slug") or id
    full_name = (u.get("name") or f"{u.get('first_name') or ''} {u.get('last_name') or ''}").strip() or clean_email
    email_res = send_email(
        clean_email,
        "account_invite",
        {
            "name": full_name,
            "hospital_name": hosp.get("name") or hosp_id,
            "hospital_slug": hosp_slug,
            "public_url": f"{base}/{hosp_slug}",
            "role": "Doctor",
            "username": u.get("username") or clean_email,
            "dashboard_url": f"{base}/admin/hospital/{hosp_slug}/doctor/{doc_slug}",
            "login_url": f"{base}/login",
            "action_url": f"{base}/set-password?token={raw_token}",
        },
    )
    _write_audit_log(user.user_id, "DOCTOR_ENABLE_LOGIN", "doctor", id, None, {"email": clean_email, "email_status": email_res.get("status")})
    return {
        "success": email_res.get("status") != "failed",
        "invite_sent": email_res.get("status") == "sent",
        "email_status": email_res.get("status"),
        "email_error": email_res.get("error"),
        "invite_status": "Pending",
        "expires_at": expires_at,
    }


@router.post("/{id}/resend-invite")
def resend_doctor_invite(
    id: str,
    request: Request,
    user: UserContext = Depends(require_hospital_admin),
):
    """Resends a 48h single-use account_invite email to the doctor."""
    client_ip = get_client_ip(request)
    if not check_rate_limit(f"doc_resend_ip:{client_ip}", max_requests=20, window_seconds=300):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many invite resend requests. Please wait a few minutes.",
        )
    _doc, u, hosp_id = _authorize_doctor_admin(id, user)
    clean_email = (u.get("email") or "").strip().lower()
    if not clean_email:
        raise HTTPException(status_code=422, detail="Doctor has no email address configured.")
    if not check_rate_limit(f"resend_email:{clean_email}", max_requests=5, window_seconds=300):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many invite resend requests for this email. Please wait a few minutes.",
        )
    hosp = catalyst_store.find_one("hospitals", id=hosp_id) or {}
    raw_token, expires_at = create_one_time_token(id, token_type="account_invite", ttl_hours=48)
    base = frontend_base_url()
    hosp_slug = hosp.get("slug") or hosp_id
    doc_slug = _doc.get("slug") or id
    full_name = (u.get("name") or f"{u.get('first_name') or ''} {u.get('last_name') or ''}").strip() or clean_email
    email_res = send_email(
        clean_email,
        "account_invite",
        {
            "name": full_name,
            "hospital_name": hosp.get("name") or hosp_id,
            "hospital_slug": hosp_slug,
            "public_url": f"{base}/{hosp_slug}",
            "role": "Doctor",
            "username": u.get("username") or clean_email,
            "dashboard_url": f"{base}/admin/hospital/{hosp_slug}/doctor/{doc_slug}",
            "login_url": f"{base}/login",
            "action_url": f"{base}/set-password?token={raw_token}",
        },
    )
    _write_audit_log(user.user_id, "DOCTOR_RESEND_INVITE", "doctor", id, None, {"email": clean_email, "email_status": email_res.get("status")})
    return {
        "success": email_res.get("status") != "failed",
        "invite_sent": email_res.get("status") == "sent",
        "email_status": email_res.get("status"),
        "email_error": email_res.get("error"),
        "message": (
            f"Invite delivery failed: {email_res.get('error')}"
            if email_res.get("status") == "failed"
            else "Invitation email sent."
        ),
        "expires_at": expires_at,
    }


@router.post("/{id}/deactivate-login")
def deactivate_doctor_login(
    id: str,
    user: UserContext = Depends(require_hospital_admin),
):
    """Deactivates a doctor's login, revokes active sessions, and invalidates unused invite/reset tokens."""
    _doc, u, _hosp_id = _authorize_doctor_admin(id, user)
    now_iso = datetime.now(timezone.utc).isoformat()
    catalyst_store.update_by_rowid(
        "users",
        str(u["ROWID"]),
        {"is_active": False, "updated_at": now_iso},
    )
    catalyst_store.delete_where("user_sessions", {"user_id": id})
    invalidate_user_tokens(id)
    _write_audit_log(user.user_id, "DOCTOR_DEACTIVATE", "doctor", id, {"is_active": True}, {"is_active": False})
    return {"success": True, "invite_status": "Deactivated", "login_active": False}


@router.post("/{id}/force-reset")
def force_doctor_password_reset(
    id: str,
    user: UserContext = Depends(require_hospital_admin),
):
    """Revokes doctor sessions and emails a 1-hour single-use password reset link."""
    _doc, u, _hosp_id = _authorize_doctor_admin(id, user)
    clean_email = (u.get("email") or "").strip().lower()
    if not clean_email:
        raise HTTPException(status_code=422, detail="Doctor has no email address configured.")
    catalyst_store.delete_where("user_sessions", {"user_id": id})
    raw_token, expires_at = create_one_time_token(id, token_type="password_reset", ttl_hours=1)
    base = frontend_base_url()
    full_name = (u.get("name") or f"{u.get('first_name') or ''} {u.get('last_name') or ''}").strip() or clean_email
    send_email(
        clean_email,
        "password_reset",
        {
            "name": full_name,
            "action_url": f"{base}/reset-password?token={raw_token}",
        },
    )
    _write_audit_log(user.user_id, "DOCTOR_FORCE_RESET", "doctor", id, None, {"email": clean_email})
    return {"success": True, "message": "Password reset email sent.", "expires_at": expires_at}


class UpdateDoctorRequest(BaseModel):
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    phone: Optional[str] = None
    avatar_url: Optional[str] = None
    qualification: Optional[str] = None
    experience_years: Optional[int] = Field(None, ge=0, le=80)
    bio: Optional[str] = None
    consultation_fee: Optional[float] = Field(None, ge=0)
    follow_up_days: Optional[int] = Field(None, ge=0, le=365)
    follow_up_fee: Optional[float] = Field(None, ge=0)
    follow_up_policy: Optional[Dict[str, Any]] = None
    medical_license_number: Optional[str] = None
    primary_speciality_id: Optional[str] = None
    speciality_ids: Optional[List[str]] = None
    branch_ids: Optional[List[str]] = None
    branch_assignments: Optional[List[BranchSpecialityAssignmentInput]] = None
    hospital_id: Optional[str] = None
    linkedin_url: Optional[str] = None
    instagram_url: Optional[str] = None
    instagram_username: Optional[str] = None
    instagram_display_name: Optional[str] = None
    instagram_followers_count: Optional[int] = None
    instagram_following_count: Optional[int] = None
    instagram_bio: Optional[str] = None
    instagram_handle: Optional[str] = None
    facebook_url: Optional[str] = None
    x_url: Optional[str] = None
    youtube_url: Optional[str] = None
    website_url: Optional[str] = None
    languages: Optional[List[str]] = None
    expertise_areas: Optional[List[str]] = None
    areas_of_expertise: Optional[List[str]] = None


@router.get("/{id}/hospital-options")
def get_doctor_hospital_options(
    id: str,
    user: UserContext = Depends(require_any_role),
):
    """
    Returns read-only active specialities and branches for the doctor's OWN hospital.
    Hospital ID is derived strictly from the doctor's own record (never from query/body).
    """
    doc = catalyst_store.find_one("doctors", id=id)
    if not doc:
        raise HTTPException(status_code=404, detail="Doctor not found.")
    doc_hosp_ids = _get_doctor_hospital_ids(id)

    if not user.is_super_admin:
        if user.is_hospital_admin:
            if not (doc_hosp_ids & user.hospital_ids):
                raise HTTPException(status_code=403, detail="Forbidden: Doctor does not belong to your hospital.")
        elif user.is_doctor:
            if user.user_id != id:
                raise HTTPException(status_code=403, detail="Forbidden: Cannot access another doctor's hospital options.")
        else:
            raise HTTPException(status_code=403, detail="Forbidden: Insufficient role permissions.")

    hosp_id = doc.get("hospital_id") or (next(iter(sorted(doc_hosp_ids))) if doc_hosp_ids else None)
    if not hosp_id:
        return {"hospital_id": None, "specialities": [], "branches": []}

    hosp = catalyst_store.find_one("hospitals", id=hosp_id)
    hs_rows = catalyst_store.select("hospital_specialities", where={"hospital_id": hosp_id, "is_active": True})
    specs_by_id = {s["id"]: s for s in catalyst_store.list_all("specialities") if s.get("id")}
    specialities = []
    for hs in hs_rows:
        sid = hs.get("speciality_id")
        if not sid:
            continue
        sp = specs_by_id.get(sid) or {}
        specialities.append({
            "id": sid,
            "name": (hs.get("name") or sp.get("name") or "").strip(),
            "slug": (hs.get("slug") or sp.get("slug") or "").strip(),
            "icon_name": hs.get("icon_name") or sp.get("icon_name") or "Stethoscope",
        })
    specialities.sort(key=lambda s: s["name"].lower())

    branches = [
        {
            "id": b["id"],
            "name": b.get("name") or b.get("branch_name") or "",
            "city": b.get("city") or "",
            "state": b.get("state") or "",
        }
        for b in catalyst_store.select("branches", where={"hospital_id": hosp_id, "is_active": True})
        if b.get("id")
    ]
    branches.sort(key=lambda b: b["name"].lower())

    return {
        "hospital_id": hosp_id,
        "hospital_name": (hosp or {}).get("name") or "",
        "specialities": specialities,
        "branches": branches,
    }


@router.put("/{id}")
def update_doctor_profile(
    id: str,
    req: UpdateDoctorRequest,
    user: UserContext = Depends(require_any_role),
):
    """
    Updates a doctor's profile/clinical attributes, avatar, fees, follow-up rules,
    specialities (Rule 2 + Rule 7 two-way sync), and multi-branch assignments
    (blocking removal of a branch with future booked appointments with 409).
    Default-deny RBAC: super_admin, affiliated hospital_admin, or the doctor themselves.
    """
    doc = catalyst_store.find_one("doctors", id=id)
    if not doc or _is_doctor_deleted(doc):
        raise HTTPException(status_code=404, detail="Doctor not found.")
    user_row = catalyst_store.find_one("users", id=id)

    doc_hosp_ids = _get_doctor_hospital_ids(id)

    target_hospital_id: Optional[str] = req.hospital_id
    if not user.is_super_admin:
        if user.is_hospital_admin:
            if not user.hospital_ids:
                raise HTTPException(status_code=403, detail="Forbidden: No hospital scope assigned.")
            allowed = doc_hosp_ids & user.hospital_ids
            if not allowed:
                raise HTTPException(status_code=403, detail="Forbidden: Doctor does not belong to your hospital.")
            if target_hospital_id and target_hospital_id not in user.hospital_ids:
                raise HTTPException(status_code=403, detail="Forbidden: Cannot manage doctor for another hospital.")
            target_hospital_id = target_hospital_id or next(iter(sorted(allowed)))
        elif user.is_doctor:
            if user.user_id != id:
                raise HTTPException(status_code=403, detail="Forbidden: Cannot edit another doctor's profile.")
            if not target_hospital_id and len(doc_hosp_ids) == 1:
                target_hospital_id = next(iter(doc_hosp_ids))
        else:
            raise HTTPException(status_code=403, detail="Forbidden: Insufficient role permissions.")
    else:
        if not target_hospital_id and doc_hosp_ids:
            target_hospital_id = next(iter(sorted(doc_hosp_ids)))

    if target_hospital_id and doc_hosp_ids and target_hospital_id not in doc_hosp_ids:
        raise HTTPException(
            status_code=409,
            detail="A doctor can belong to only one hospital and cannot be reassigned or added to another hospital.",
        )

    old_snapshot = {
        "first_name": user_row.get("first_name") if user_row else None,
        "last_name": user_row.get("last_name") if user_row else None,
        "phone": user_row.get("phone") if user_row else None,
        "avatar_url": user_row.get("avatar_url") if user_row else doc.get("avatar_url"),
        "qualification": doc.get("qualification"),
        "experience_years": doc.get("experience_years"),
        "consultation_fee": doc.get("consultation_fee"),
        "follow_up_days": doc.get("follow_up_days"),
        "follow_up_fee": doc.get("follow_up_fee"),
    }

    now_iso = datetime.now(timezone.utc).isoformat()
    profile_updates: Dict[str, Any] = {}
    if req.first_name is not None:
        profile_updates["first_name"] = req.first_name.strip()
    if req.last_name is not None:
        profile_updates["last_name"] = req.last_name.strip()
    if req.phone is not None:
        profile_updates["phone"] = req.phone.strip()
    clean_avatar_provided = req.avatar_url is not None
    clean_avatar_val = (req.avatar_url.strip() or None) if clean_avatar_provided else None
    if clean_avatar_provided:
        profile_updates["avatar_url"] = clean_avatar_val

    if profile_updates and user_row:
        new_first = profile_updates.get("first_name", user_row.get("first_name") or "")
        new_last = profile_updates.get("last_name", user_row.get("last_name") or "")
        combined_name = f"{new_first} {new_last}".strip()
        if combined_name:
            profile_updates["name"] = combined_name
        profile_updates["updated_at"] = now_iso
        catalyst_store.update_by_rowid("users", str(user_row["ROWID"]), profile_updates)

    doc_updates: Dict[str, Any] = {}
    if req.qualification is not None:
        doc_updates["qualification"] = req.qualification.strip()
    if req.experience_years is not None:
        doc_updates["experience_years"] = req.experience_years
        doc_updates["experience"] = req.experience_years
    if req.bio is not None:
        doc_updates["bio"] = req.bio.strip()
    if "consultation_fee" in req.model_fields_set:
        doc_updates["consultation_fee"] = req.consultation_fee
    if req.follow_up_days is not None:
        doc_updates["follow_up_days"] = req.follow_up_days
    if req.follow_up_fee is not None:
        doc_updates["follow_up_fee"] = req.follow_up_fee
    if req.follow_up_policy is not None:
        doc_updates["follow_up_policy"] = json.dumps(req.follow_up_policy)
    if req.medical_license_number is not None:
        doc_updates["medical_license_number"] = req.medical_license_number.strip()
    if clean_avatar_provided:
        doc_updates["avatar_url"] = clean_avatar_val

    social_changed = False
    existing_sl: Dict[str, Any] = {}
    raw_sl = doc.get("social_links")
    if isinstance(raw_sl, dict):
        existing_sl = dict(raw_sl)
    elif isinstance(raw_sl, str) and raw_sl.strip():
        try:
            parsed_sl = json.loads(raw_sl)
            if isinstance(parsed_sl, dict):
                existing_sl = parsed_sl
        except Exception:
            existing_sl = {}

    for col_name, sl_key in DOCTOR_SOCIAL_FIELDS:
        if col_name in req.model_fields_set:
            social_changed = True
            cleaned_url = validate_https_url(getattr(req, col_name), col_name)
            doc_updates[col_name] = cleaned_url
            if cleaned_url:
                existing_sl[sl_key] = cleaned_url
            else:
                existing_sl.pop(sl_key, None)
                if sl_key == "x":
                    existing_sl.pop("twitter", None)

    if social_changed:
        doc_updates["social_links"] = json.dumps(existing_sl)
        if any(existing_sl.get(k) for _, k in DOCTOR_SOCIAL_FIELDS):
            doc_updates["show_social_public"] = True
    if "instagram_bio" in req.model_fields_set:
        doc_updates["instagram_bio"] = validate_instagram_bio(req.instagram_bio)
    if "instagram_username" in req.model_fields_set or "instagram_handle" in req.model_fields_set:
        raw_u = req.instagram_username if "instagram_username" in req.model_fields_set else req.instagram_handle
        cleaned_u = validate_instagram_username(raw_u)
        doc_updates["instagram_username"] = cleaned_u
        if cleaned_u and not (doc_updates.get("instagram_url") or doc.get("instagram_url")):
            ig_url = f"https://www.instagram.com/{cleaned_u}"
            doc_updates["instagram_url"] = ig_url
            existing_sl["instagram"] = ig_url
            doc_updates["social_links"] = json.dumps(existing_sl)
            doc_updates["show_social_public"] = True
    elif "instagram_url" in req.model_fields_set:
        doc_updates["instagram_username"] = extract_instagram_handle(doc_updates.get("instagram_url"))
    if "instagram_display_name" in req.model_fields_set:
        doc_updates["instagram_display_name"] = validate_instagram_display_name(req.instagram_display_name)
    if "instagram_followers_count" in req.model_fields_set:
        doc_updates["instagram_followers_count"] = validate_optional_social_count(
            req.instagram_followers_count, "instagram_followers_count"
        )
    if "instagram_following_count" in req.model_fields_set:
        doc_updates["instagram_following_count"] = validate_optional_social_count(
            req.instagram_following_count, "instagram_following_count"
        )
    if "languages" in req.model_fields_set:
        doc_updates["languages"] = json.dumps(_validate_string_list(req.languages, "languages"))
    if "expertise_areas" in req.model_fields_set or "areas_of_expertise" in req.model_fields_set:
        raw_exp = (
            req.expertise_areas
            if "expertise_areas" in req.model_fields_set
            else req.areas_of_expertise
        )
        doc_updates["areas_of_expertise"] = json.dumps(_validate_string_list(raw_exp, "expertise_areas"))

    if doc_updates:
        try:
            catalyst_store.update_by_rowid("doctors", str(doc["ROWID"]), doc_updates)
        except CatalystDuplicateError:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Medical license '{req.medical_license_number}' is already registered.",
            )

    # Sync fee / follow-up rule changes onto active assignments in doctor's hospital
    # (Skip global consultation_fee broadcast when branch_assignments specifies independent per-assignment fees)
    fee_follow_updates: Dict[str, Any] = {}
    if "consultation_fee" in req.model_fields_set and req.branch_assignments is None:
        fee_follow_updates["consultation_fee"] = req.consultation_fee
    if req.follow_up_days is not None:
        fee_follow_updates["follow_up_days"] = req.follow_up_days
    if req.follow_up_fee is not None:
        fee_follow_updates["follow_up_fee"] = req.follow_up_fee
    if fee_follow_updates:
        for da in catalyst_store.select("doctor_assignments", where={"doctor_id": id, "is_active": True}):
            catalyst_store.update_by_rowid("doctor_assignments", str(da["ROWID"]), fee_follow_updates)

    # Multi-speciality update (Rule 2 + Rule 7)
    # When branch_assignments is provided, branch_assignments is the single source of truth
    # so primary_speciality_id never overrides per-branch specialities.
    resolved_primary_spec_id: Optional[str] = req.primary_speciality_id
    if req.branch_assignments is None and (req.speciality_ids is not None or req.primary_speciality_id is not None):
        if not target_hospital_id:
            raise HTTPException(
                status_code=422,
                detail="Cannot assign specialities: doctor is not affiliated with a hospital.",
            )

        if req.speciality_ids is None and req.primary_speciality_id is not None:
            existing_active = [
                ds["speciality_id"]
                for ds in catalyst_store.select("doctor_specialities", where={"doctor_id": id, "is_active": True})
                if ds.get("hospital_id") in (target_hospital_id, None, "") and ds.get("speciality_id")
            ]
            spec_ids_input = list(dict.fromkeys([req.primary_speciality_id, *existing_active]))
            resolved_spec_ids, resolved_primary_spec_id = validate_doctor_specialities_for_hospital(
                None,
                target_hospital_id,
                spec_ids_input,
                req.primary_speciality_id,
                allow_empty=False,
            )
        else:
            resolved_spec_ids, resolved_primary_spec_id = validate_doctor_specialities_for_hospital(
                None,
                target_hospital_id,
                req.speciality_ids,
                req.primary_speciality_id,
                allow_empty=False,
            )

        if resolved_primary_spec_id:
            sync_doctor_specialities_from_doctor(
                None, id, target_hospital_id, resolved_spec_ids, resolved_primary_spec_id
            )

    # Branch-specific speciality assignments sync (multi-branch + multi-speciality per branch)
    if req.branch_assignments is not None:
        if not req.branch_assignments:
            raise HTTPException(
                status_code=422,
                detail="Doctor must have at least one active branch assignment.",
            )
        all_branches = catalyst_store.list_all("branches")
        branch_map = {b["id"]: b for b in all_branches}
        desired_specs_by_branch: Dict[str, List[Optional[str]]] = {}
        fee_by_branch: Dict[str, Optional[float]] = {}
        fee_by_pair: Dict[Tuple[str, Optional[str]], Optional[float]] = {}
        desig_by_branch: Dict[str, Optional[str]] = {}
        branch_hosp_ids: Set[str] = set()
        union_spec_ids: List[str] = []

        for ba in req.branch_assignments:
            bid = str(ba.branch_id or "").strip()
            b_row = branch_map.get(bid)
            if not b_row or not bool(b_row.get("is_active", True)):
                raise HTTPException(
                    status_code=422,
                    detail="One or more selected branches do not exist or are inactive.",
                )
            branch_hosp_ids.add(b_row["hospital_id"])

        if not user.is_super_admin and not branch_hosp_ids.issubset(user.hospital_ids):
            raise HTTPException(
                status_code=403,
                detail="Forbidden: Cannot assign doctor to another hospital's branch.",
            )
        if doc_hosp_ids and not branch_hosp_ids.issubset(doc_hosp_ids):
            raise HTTPException(
                status_code=409,
                detail="A doctor can belong to only one hospital and cannot be assigned to branches of another hospital.",
            )
        scoped_hosp_id = target_hospital_id or next(iter(branch_hosp_ids))
        if len(branch_hosp_ids) > 1 or scoped_hosp_id not in branch_hosp_ids:
            raise HTTPException(
                status_code=400,
                detail="All selected branches must belong to the same hospital.",
            )

        for ba in req.branch_assignments:
            bid = str(ba.branch_id).strip()
            ba_specs: List[str] = []
            if ba.speciality_ids:
                ba_specs, _ = validate_doctor_specialities_for_hospital(
                    None, scoped_hosp_id, ba.speciality_ids, None, allow_empty=True
                )
            desired_specs_by_branch[bid] = list(ba_specs) if ba_specs else [None]
            fee_by_branch[bid] = ba.consultation_fee
            if ba.speciality_fees:
                for sf_k, sf_v in ba.speciality_fees.items():
                    if sf_v is None:
                        fee_by_pair[(bid, str(sf_k))] = None
                    else:
                        fv = float(sf_v)
                        if fv < 0 or fv > 100000:
                            raise HTTPException(status_code=422, detail="Consultation fee must be between 0 and 100,000.")
                        fee_by_pair[(bid, str(sf_k))] = fv
            desig_by_branch[bid] = (ba.designation or "").strip() or None
            for s_id in ba_specs:
                if s_id not in union_spec_ids:
                    union_spec_ids.append(s_id)

        if not doc.get("hospital_id"):
            catalyst_store.update_by_rowid("doctors", str(doc["ROWID"]), {"hospital_id": scoped_hosp_id})

        desired_pairs: Set[Tuple[str, Optional[str]]] = set()
        for bid, sids in desired_specs_by_branch.items():
            for sid in sids:
                desired_pairs.add((bid, sid))

        bd_by_id = {bd["id"]: bd for bd in catalyst_store.list_all("branch_departments")}
        hosp_branch_ids = {b["id"] for b in all_branches if b.get("hospital_id") == scoped_hosp_id}
        existing_assigns_ba: List[Tuple[Dict[str, Any], str, Optional[str]]] = []
        for da in catalyst_store.select("doctor_assignments", where={"doctor_id": id}):
            bd = bd_by_id.get(da.get("branch_department_id") or "")
            bid = da.get("branch_id") or (bd.get("branch_id") if bd else None)
            if bid in hosp_branch_ids:
                existing_assigns_ba.append((da, bid, da.get("speciality_id") or None))

        today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        removed_assign_ids: Set[str] = set()
        for ea, bid, sid in existing_assigns_ba:
            if bool(ea.get("is_active", True)) and (bid, sid) not in desired_pairs:
                removed_assign_ids.add(ea["id"])

        if removed_assign_ids:
            doc_appts = catalyst_store.select("appointments", where={"doctor_id": id, "hospital_id": scoped_hosp_id})
            blocking_appts = [
                a
                for a in doc_appts
                if str(a.get("appointment_date") or "") >= today_str
                and (a.get("status") or "").lower() in ACTIVE_FUTURE_BOOKING_STATUSES
                and a.get("doctor_assignment_id") in removed_assign_ids
            ]
            if blocking_appts:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail={
                        "code": "BRANCH_HAS_FUTURE_APPOINTMENTS",
                        "message": f"Cannot remove branch/speciality assignment: {len(blocking_appts)} future booked appointment(s) exist.",
                        "future_appointments_count": len(blocking_appts),
                    },
                )

        matched_pairs: Set[Tuple[str, Optional[str]]] = set()
        base_fee = req.consultation_fee if "consultation_fee" in req.model_fields_set else doc.get("consultation_fee")
        eff_follow_days = req.follow_up_days if req.follow_up_days is not None else doc.get("follow_up_days")
        eff_follow_fee = req.follow_up_fee if req.follow_up_fee is not None else doc.get("follow_up_fee")

        for ea, bid, sid in existing_assigns_ba:
            pair = (bid, sid)
            if pair in desired_pairs and pair not in matched_pairs:
                matched_pairs.add(pair)
                upd: Dict[str, Any] = {"is_active": True, "status": "active", "branch_id": bid, "speciality_id": sid}
                if pair in fee_by_pair:
                    upd["consultation_fee"] = fee_by_pair[pair]
                elif fee_by_branch.get(bid) is not None:
                    upd["consultation_fee"] = fee_by_branch[bid]
                if desig_by_branch.get(bid) is not None:
                    upd["designation"] = desig_by_branch[bid]
                catalyst_store.update_by_rowid("doctor_assignments", str(ea["ROWID"]), upd)
            else:
                catalyst_store.update_by_rowid(
                    "doctor_assignments",
                    str(ea["ROWID"]),
                    {"is_active": False, "status": "inactive"},
                )

        hosp_row = catalyst_store.find_one("hospitals", id=scoped_hosp_id)
        hosp_dept_base = ((hosp_row.get("name") if hosp_row else None) or "Hospital").strip()
        for bid, sids in desired_specs_by_branch.items():
            for sid in sids:
                if (bid, sid) in matched_pairs:
                    continue
                bd_id = _ensure_branch_department_id(scoped_hosp_id, bid, hosp_dept_base)
                pair_fee_val = (
                    fee_by_pair[(bid, sid)]
                    if (bid, sid) in fee_by_pair
                    else (fee_by_branch.get(bid) if fee_by_branch.get(bid) is not None else base_fee)
                )
                catalyst_store.insert(
                    "doctor_assignments",
                    {
                        "id": f"da-{secrets.token_hex(5)}",
                        "doctor_id": id,
                        "branch_department_id": bd_id,
                        "branch_id": bid,
                        "speciality_id": sid,
                        "consultation_fee": pair_fee_val,
                        "designation": desig_by_branch.get(bid),
                        "follow_up_days": eff_follow_days,
                        "follow_up_fee": eff_follow_fee,
                        "consultation_mode": "in_person",
                        "start_date": today_str,
                        "status": "active",
                        "is_active": True,
                        "created_at": now_iso,
                    },
                )

        if union_spec_ids:
            eff_primary = (
                resolved_primary_spec_id
                if resolved_primary_spec_id in union_spec_ids
                else union_spec_ids[0]
            )
            sync_doctor_specialities_from_doctor(
                None,
                id,
                scoped_hosp_id,
                union_spec_ids,
                eff_primary,
                preserve_branch_specialities=True,
            )

    # Multi-branch assignment sync within target_hospital_id (backward-compatible)
    elif req.branch_ids is not None:
        branch_ids = list(dict.fromkeys([str(b).strip() for b in req.branch_ids if str(b).strip()]))
        if not branch_ids:
            raise HTTPException(
                status_code=422,
                detail="Doctor must be assigned to at least one hospital branch.",
            )

        all_branches = catalyst_store.list_all("branches")
        branch_map = {b["id"]: b for b in all_branches}
        b_rows = [
            branch_map[bid]
            for bid in branch_ids
            if bid in branch_map and bool(branch_map[bid].get("is_active", True))
        ]
        if len(b_rows) != len(branch_ids):
            raise HTTPException(
                status_code=422,
                detail="One or more selected branches do not exist or are inactive.",
            )

        branch_hosp_ids = {b["hospital_id"] for b in b_rows}
        if not user.is_super_admin and not branch_hosp_ids.issubset(user.hospital_ids):
            raise HTTPException(
                status_code=403,
                detail="Forbidden: Cannot assign doctor to another hospital's branch.",
            )

        if doc_hosp_ids and not branch_hosp_ids.issubset(doc_hosp_ids):
            raise HTTPException(
                status_code=409,
                detail="A doctor can belong to only one hospital and cannot be assigned to branches of another hospital.",
            )

        scoped_hosp_id = target_hospital_id or next(iter(branch_hosp_ids))
        if len(branch_hosp_ids) > 1 or scoped_hosp_id not in branch_hosp_ids:
            raise HTTPException(
                status_code=400,
                detail="All selected branches must belong to the same hospital.",
            )

        if not doc.get("hospital_id"):
            catalyst_store.update_by_rowid("doctors", str(doc["ROWID"]), {"hospital_id": scoped_hosp_id})

        # Determine fallback speciality if none passed in this call
        if not resolved_primary_spec_id:
            active_ds = [
                ds
                for ds in catalyst_store.select("doctor_specialities", where={"doctor_id": id, "is_active": True})
                if ds.get("hospital_id") in (scoped_hosp_id, None, "") and ds.get("speciality_id")
            ]
            active_ds.sort(key=lambda r: (0 if r.get("is_primary") else 1, str(r.get("id") or "")))
            if active_ds:
                resolved_primary_spec_id = active_ds[0]["speciality_id"]

        # Map existing assignments for this doctor within scoped_hosp_id
        bd_by_id = {bd["id"]: bd for bd in catalyst_store.list_all("branch_departments")}
        hosp_branch_ids = {b["id"] for b in all_branches if b.get("hospital_id") == scoped_hosp_id}
        existing_assigns = []
        for da in catalyst_store.select("doctor_assignments", where={"doctor_id": id}):
            bd = bd_by_id.get(da.get("branch_department_id") or "")
            bid = (bd.get("branch_id") if bd else None) or da.get("branch_id")
            if bid in hosp_branch_ids:
                existing_assigns.append((da, bid))
                if not resolved_primary_spec_id and da.get("speciality_id"):
                    resolved_primary_spec_id = da["speciality_id"]

        # Guard: block removing any branch that has future booked appointments (HTTP 409)
        today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        removed_assign_ids: Set[str] = set()
        removed_branch_ids: Set[str] = set()
        for ea, bid in existing_assigns:
            if bool(ea.get("is_active", True)) and bid not in branch_ids:
                removed_assign_ids.add(ea["id"])
                removed_branch_ids.add(bid)

        if removed_branch_ids:
            doc_appts = catalyst_store.select("appointments", where={"doctor_id": id, "hospital_id": scoped_hosp_id})
            blocking_appts = [
                a
                for a in doc_appts
                if str(a.get("appointment_date") or "") >= today_str
                and (a.get("status") or "").lower() in ACTIVE_FUTURE_BOOKING_STATUSES
                and (
                    a.get("branch_id") in removed_branch_ids
                    or a.get("doctor_assignment_id") in removed_assign_ids
                )
            ]
            if blocking_appts:
                blocked_names = sorted(
                    {
                        (branch_map.get(a.get("branch_id") or "") or {}).get("name")
                        or (branch_map.get(a.get("branch_id") or "") or {}).get("branch_name")
                        or a.get("branch_id")
                        or "branch"
                        for a in blocking_appts
                    }
                )
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail={
                        "code": "BRANCH_HAS_FUTURE_APPOINTMENTS",
                        "message": (
                            f"Cannot remove branch assignment ({', '.join(blocked_names)}): "
                            f"{len(blocking_appts)} future booked appointment(s) exist for this doctor at that branch."
                        ),
                        "future_appointments_count": len(blocking_appts),
                        "blocked_branches": blocked_names,
                    },
                )

        assign_by_branch: Dict[str, Dict[str, Any]] = {}
        for ea, bid in existing_assigns:
            if bid not in assign_by_branch:
                assign_by_branch[bid] = ea
            if bid in branch_ids:
                upd: Dict[str, Any] = {"is_active": True, "status": "active", "branch_id": bid}
                if resolved_primary_spec_id:
                    upd["speciality_id"] = resolved_primary_spec_id
                catalyst_store.update_by_rowid("doctor_assignments", str(ea["ROWID"]), upd)
            else:
                catalyst_store.update_by_rowid(
                    "doctor_assignments",
                    str(ea["ROWID"]),
                    {"is_active": False, "status": "inactive"},
                )

        base_fee = req.consultation_fee if "consultation_fee" in req.model_fields_set else doc.get("consultation_fee")
        eff_follow_days = req.follow_up_days if req.follow_up_days is not None else doc.get("follow_up_days")
        eff_follow_fee = req.follow_up_fee if req.follow_up_fee is not None else doc.get("follow_up_fee")
        hosp_row = catalyst_store.find_one("hospitals", id=scoped_hosp_id)
        hosp_dept_base = ((hosp_row.get("name") if hosp_row else None) or "Hospital").strip()

        for bid in branch_ids:
            if bid in assign_by_branch:
                continue
            bd_id = _ensure_branch_department_id(scoped_hosp_id, bid, hosp_dept_base)
            new_da_id = f"da-{secrets.token_hex(5)}"
            catalyst_store.insert(
                "doctor_assignments",
                {
                    "id": new_da_id,
                    "doctor_id": id,
                    "branch_department_id": bd_id,
                    "branch_id": bid,
                    "speciality_id": resolved_primary_spec_id,
                    "consultation_fee": base_fee,
                    "follow_up_days": eff_follow_days,
                    "follow_up_fee": eff_follow_fee,
                    "consultation_mode": "in_person",
                    "start_date": today_str,
                    "status": "active",
                    "is_active": True,
                    "created_at": now_iso,
                },
            )

        # Ensure doctor user_role row exists for this hospital
        existing_role = catalyst_store.find_one(
            "user_roles", user_id=id, role_id="doctor", hospital_id=scoped_hosp_id
        )
        if not existing_role:
            try:
                catalyst_store.insert(
                    "user_roles",
                    {
                        "id": f"ur-doc-{id}-{scoped_hosp_id}",
                        "user_id": id,
                        "role_id": "doctor",
                        "hospital_id": scoped_hosp_id,
                        "branch_id": branch_ids[0],
                        "composite_key": f"{id}_doctor_{scoped_hosp_id}_{branch_ids[0]}",
                        "granted_at": now_iso,
                    },
                )
            except CatalystDuplicateError:
                pass

    _invalidate_hospital_landing_cache(target_hospital_id)

    _write_audit_log(
        user.user_id,
        "update",
        "doctor",
        id,
        old_values=old_snapshot,
        new_values={
            **profile_updates,
            **doc_updates,
            "speciality_ids": req.speciality_ids,
            "primary_speciality_id": resolved_primary_spec_id,
            "branch_ids": req.branch_ids,
        },
    )

    return {"success": True, "message": "Doctor profile updated successfully.", "doctor_id": id}


@router.delete("/{id}")
def delete_doctor_profile(
    id: str,
    user: UserContext = Depends(require_hospital_admin),
):
    """
    Soft-deletes (archives) a doctor profile so historical appointments, consultations,
    prescriptions, and audit logs remain intact while immediately removing the doctor
    from public listings, new bookings, and active branch/speciality assignments.
    Authorized strictly for Super Admin or Hospital Admin of the doctor's hospital.
    """
    doc = catalyst_store.find_one("doctors", id=id)
    if not doc or _is_doctor_deleted(doc):
        raise HTTPException(status_code=404, detail="Doctor not found.")

    doc_hosp_ids = _get_doctor_hospital_ids(id)
    if not user.is_super_admin:
        if not user.hospital_ids or not (doc_hosp_ids & user.hospital_ids):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Cannot delete a doctor belonging to another hospital.",
            )

    target_hospital_id = doc.get("hospital_id") or (next(iter(sorted(doc_hosp_ids))) if doc_hosp_ids else None)
    now_iso = datetime.now(timezone.utc).isoformat()

    # 1. Archive doctor record (preserves historical appointments, consultations & prescriptions)
    catalyst_store.update_by_rowid("doctors", str(doc["ROWID"]), {"status": "deleted"})

    # 2. Deactivate user login, wipe credentials & revoke all active sessions / one-time tokens
    user_row = catalyst_store.find_one("users", id=id)
    if user_row and user_row.get("ROWID"):
        catalyst_store.update_by_rowid(
            "users",
            str(user_row["ROWID"]),
            {"is_active": False, "password_hash": None, "updated_at": now_iso},
        )
    catalyst_store.delete_where("user_sessions", {"user_id": id})
    invalidate_user_tokens(id)

    # 3. Deactivate all branch assignments & their schedule rules
    deactivated_assign_ids: Set[str] = set()
    for da in catalyst_store.select("doctor_assignments", where={"doctor_id": id}):
        if da.get("id"):
            deactivated_assign_ids.add(da["id"])
        if da.get("ROWID") and (
            bool(da.get("is_active", True))
            or str(da.get("status") or "active").strip().lower() != "inactive"
        ):
            catalyst_store.update_by_rowid(
                "doctor_assignments",
                str(da["ROWID"]),
                {"is_active": False, "status": "inactive"},
            )

    deactivated_rules = 0
    if deactivated_assign_ids:
        for rl in catalyst_store.select("schedule_rules", where={"is_active": True}):
            if rl.get("doctor_assignment_id") in deactivated_assign_ids and rl.get("ROWID"):
                catalyst_store.update_by_rowid(
                    "schedule_rules",
                    str(rl["ROWID"]),
                    {"is_active": False},
                )
                deactivated_rules += 1

    # 4. Deactivate all doctor_specialities rows
    deactivated_specs = 0
    for ds in catalyst_store.select("doctor_specialities", where={"doctor_id": id, "is_active": True}):
        if ds.get("ROWID"):
            catalyst_store.update_by_rowid(
                "doctor_specialities",
                str(ds["ROWID"]),
                {"is_active": False},
            )
            deactivated_specs += 1

    _invalidate_hospital_landing_cache(target_hospital_id)

    _write_audit_log(
        user.user_id,
        "delete",
        "doctor",
        id,
        old_values={"status": doc.get("status"), "hospital_id": target_hospital_id},
        new_values={
            "status": "deleted",
            "deactivated_assignments": len(deactivated_assign_ids),
            "deactivated_schedule_rules": deactivated_rules,
            "deactivated_specialities": deactivated_specs,
        },
    )

    return {
        "success": True,
        "doctor_id": id,
        "status": "deleted",
        "message": "Doctor profile archived and removed from public listings.",
    }
