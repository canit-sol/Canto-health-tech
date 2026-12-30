"""
CANTO Health Tech — Per-Hospital Speciality Sync & Invariant Engine (100% Zoho Catalyst Data Store)

Enforces all 7 server-side speciality rules purely in application code against Catalyst Data Store:
1. Per-hospital existence in `hospital_specialities`; names unique per hospital (trimmed, case-insensitive).
   Relations use IDs everywhere, never name strings, so renames propagate automatically.
2. Doctor primary & additional specialities must all belong to the doctor's own hospital (403/422);
   primary speciality must be one of the doctor's selected specialities (422).
3. Strict cross-tenant isolation: Hospital A can never read or modify Hospital B's specialities (403).
4. Patient flow & landing page branch specialities derive strictly from active `hospital_specialities`
   that have at least one active doctor assigned at that branch.
5. Rename propagates everywhere (Specialities cards, Doctor cards/profiles, Patient flow, Landing page,
   Appointments history) without breaking relations or affecting other hospitals.
6. Deactivate/delete blocks (409) when used as any doctor's primary speciality or by future booked
   appointments; offers removing from additional-only doctors when no future bookings exist;
   deactivated specialities disappear from new bookings while staying visible on past appointments.
7. Two-way assignment sync: Specialities page and Doctor Edit read/write the exact same
   `doctor_specialities` (+ `doctor_assignments.speciality_id`) rows.
"""

import re
import secrets
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set, Tuple
from fastapi import HTTPException, status

from catalyst_store import catalyst_store

ACTIVE_FUTURE_BOOKING_STATUSES = {"requested", "booked", "in_consultation"}


def normalize_speciality_name(raw: Optional[str]) -> str:
    clean = (raw or "").strip()
    if not clean:
        raise HTTPException(
            status_code=422,
            detail="Speciality name is required.",
        )
    if len(clean) > 100:
        raise HTTPException(
            status_code=422,
            detail="Speciality name must be 100 characters or fewer.",
        )
    return clean


def generate_hospital_speciality_slug(
    _conn: Any,
    hospital_id: str,
    name: str,
    exclude_spec_id: Optional[str] = None,
) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or f"spec-{secrets.token_hex(3)}"
    existing = catalyst_store.select("hospital_specialities", where={"hospital_id": hospital_id})
    taken_slugs = {
        (r.get("slug") or "").strip().lower()
        for r in existing
        if not exclude_spec_id or r.get("speciality_id") != exclude_spec_id
    }
    cand = base
    idx = 1
    while cand.lower() in taken_slugs:
        cand = f"{base}-{idx}"
        idx += 1
    return cand


def _get_hospital_doctor_ids(_conn: Any, hospital_id: str) -> Set[str]:
    doc_ids: Set[str] = set()
    for d in catalyst_store.select("doctors", where={"hospital_id": hospital_id}):
        if d.get("id"):
            doc_ids.add(d["id"])
    for ur in catalyst_store.select("user_roles", where={"role_id": "doctor", "hospital_id": hospital_id}):
        if ur.get("user_id"):
            doc_ids.add(ur["user_id"])
    hosp_branches = {b["id"] for b in catalyst_store.select("branches", where={"hospital_id": hospital_id})}
    if hosp_branches:
        hosp_bds = {
            bd["id"]
            for bd in catalyst_store.list_all("branch_departments")
            if bd.get("branch_id") in hosp_branches
        }
        for da in catalyst_store.select("doctor_assignments", where={"is_active": True}):
            if da.get("branch_id") in hosp_branches or da.get("branch_department_id") in hosp_bds:
                if da.get("doctor_id"):
                    doc_ids.add(da["doctor_id"])
    return doc_ids


def _get_hospital_branch_department_ids(hospital_id: str) -> Tuple[Set[str], Set[str]]:
    hosp_branches = {b["id"] for b in catalyst_store.select("branches", where={"hospital_id": hospital_id})}
    hosp_bds = (
        {bd["id"] for bd in catalyst_store.list_all("branch_departments") if bd.get("branch_id") in hosp_branches}
        if hosp_branches
        else set()
    )
    return hosp_branches, hosp_bds


def resolve_hospital_speciality(
    _conn: Any,
    hospital_id: str,
    identifier: str,
    *,
    require_active: bool = False,
    not_found_status: int = 422,
) -> Dict[str, Any]:
    """
    Resolves a speciality strictly inside `hospital_specialities` for `hospital_id`.
    Accepts either `hospital_specialities.speciality_id` or `hospital_specialities.id`.
    """
    ident = str(identifier or "").strip()
    if not ident:
        raise HTTPException(status_code=not_found_status, detail="Speciality ID is required.")

    all_hs = catalyst_store.list_all("hospital_specialities")
    match = next(
        (
            r
            for r in all_hs
            if r.get("hospital_id") == hospital_id
            and (r.get("speciality_id") == ident or r.get("id") == ident)
        ),
        None,
    )

    if not match:
        # Distinguish cross-hospital ownership (403) from missing/unadded global catalog item (422/404)
        other_hs = next(
            (
                r
                for r in all_hs
                if r.get("hospital_id") != hospital_id
                and (r.get("id") == ident or r.get("speciality_id") == ident)
            ),
            None,
        )
        if other_hs:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Speciality belongs to another hospital and cannot be used here.",
            )
        other_spec = catalyst_store.find_one("specialities", id=ident)
        if other_spec and other_spec.get("hospital_id") and other_spec.get("hospital_id") != hospital_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Speciality belongs to another hospital and cannot be used here.",
            )
        raise HTTPException(
            status_code=not_found_status,
            detail=f"Speciality '{ident}' does not exist in this hospital. Add it under Specialities first.",
        )

    sp = catalyst_store.find_one("specialities", id=match["speciality_id"]) or {}
    name = (match.get("name") or "").strip() or sp.get("name") or ""
    slug = (match.get("slug") or "").strip() or sp.get("slug") or ""

    if require_active and not bool(match.get("is_active", True)):
        raise HTTPException(
            status_code=422,
            detail=f"Speciality '{name}' is inactive in this hospital.",
        )

    return {
        "id": match["speciality_id"],
        "speciality_id": match["speciality_id"],
        "hospital_speciality_id": match["id"],
        "ROWID": match.get("ROWID"),
        "hospital_id": match["hospital_id"],
        "name": name,
        "slug": slug,
        "description": match.get("description") if match.get("description") is not None else sp.get("description"),
        "icon_name": match.get("icon_name") or sp.get("icon_name") or "Stethoscope",
        "is_active": bool(match.get("is_active", True)),
    }


def validate_doctor_specialities_for_hospital(
    _conn: Any,
    hospital_id: str,
    speciality_ids: Optional[List[str]],
    primary_speciality_id: Optional[str] = None,
    *,
    allow_empty: bool = False,
) -> Tuple[List[str], Optional[str]]:
    """Rule 2 enforcement across all doctor create/edit/self-edit endpoints."""
    raw_ids = [str(s).strip() for s in (speciality_ids or []) if str(s).strip()]
    raw_primary = (
        str(primary_speciality_id).strip()
        if primary_speciality_id is not None and str(primary_speciality_id).strip()
        else None
    )

    if speciality_ids is not None and len(raw_ids) == 0:
        if allow_empty and not raw_primary:
            return [], None
        raise HTTPException(
            status_code=422,
            detail="At least one speciality must be selected.",
        )

    resolved_ids: List[str] = []
    seen: Set[str] = set()
    for sid in raw_ids:
        sp = resolve_hospital_speciality(None, hospital_id, sid, require_active=True)
        if sp["speciality_id"] not in seen:
            seen.add(sp["speciality_id"])
            resolved_ids.append(sp["speciality_id"])

    resolved_primary: Optional[str] = None
    if raw_primary:
        prim_sp = resolve_hospital_speciality(None, hospital_id, raw_primary, require_active=True)
        resolved_primary = prim_sp["speciality_id"]
        if speciality_ids is not None:
            if resolved_primary not in seen:
                raise HTTPException(
                    status_code=422,
                    detail="Primary speciality must be one of the doctor's selected specialities.",
                )
        else:
            if resolved_primary not in seen:
                resolved_ids.insert(0, resolved_primary)
                seen.add(resolved_primary)
    elif resolved_ids:
        resolved_primary = resolved_ids[0]

    if not resolved_ids:
        if allow_empty:
            return [], None
        raise HTTPException(
            status_code=422,
            detail="At least one speciality must be selected.",
        )

    return resolved_ids, resolved_primary


def sync_doctor_specialities_from_doctor(
    _conn: Any,
    doctor_id: str,
    hospital_id: str,
    spec_ids: List[str],
    primary_spec_id: str,
    *,
    preserve_branch_specialities: bool = False,
) -> None:
    """Writes `doctor_specialities` rows and keeps `doctor_assignments.speciality_id` consistent in `hospital_id`."""
    spec_set = set(spec_ids)
    existing_ds = catalyst_store.select("doctor_specialities", where={"doctor_id": doctor_id})

    # Delete omitted rows in this hospital scope
    for ds in existing_ds:
        if (ds.get("hospital_id") in (hospital_id, None, "")) and ds.get("speciality_id") not in spec_set:
            catalyst_store.delete_by_rowid("doctor_specialities", str(ds["ROWID"]))

    existing_by_sid = {ds.get("speciality_id"): ds for ds in existing_ds if ds.get("speciality_id") in spec_set}
    for sid in spec_ids:
        is_prim = sid == primary_spec_id
        ex = existing_by_sid.get(sid)
        if ex:
            catalyst_store.update_by_rowid(
                "doctor_specialities",
                str(ex["ROWID"]),
                {"hospital_id": hospital_id, "is_primary": is_prim, "is_active": True},
            )
        else:
            catalyst_store.insert(
                "doctor_specialities",
                {
                    "id": f"ds-{secrets.token_hex(5)}",
                    "doctor_id": doctor_id,
                    "speciality_id": sid,
                    "hospital_id": hospital_id,
                    "is_primary": is_prim,
                    "is_active": True,
                    "composite_key": f"{doctor_id}_{sid}",
                },
            )

    # Also keep doctors.speciality_id aligned with primary_spec_id
    doc_row = catalyst_store.find_one("doctors", id=doctor_id)
    if doc_row:
        catalyst_store.update_by_rowid("doctors", str(doc_row["ROWID"]), {"speciality_id": primary_spec_id})

    # Update doctor_assignments.speciality_id ONLY when not preserving branch-specific specialities
    # and only if the assignment has no valid speciality in spec_set.
    if not preserve_branch_specialities:
        hosp_branches, hosp_bds = _get_hospital_branch_department_ids(hospital_id)
        for da in catalyst_store.select("doctor_assignments", where={"doctor_id": doctor_id}):
            if da.get("branch_id") in hosp_branches or da.get("branch_department_id") in hosp_bds:
                curr_sid = da.get("speciality_id")
                if not curr_sid or curr_sid not in spec_set:
                    catalyst_store.update_by_rowid("doctor_assignments", str(da["ROWID"]), {"speciality_id": primary_spec_id})


def sync_speciality_doctors_two_way(
    _conn: Any,
    hospital_id: str,
    spec_id: str,
    doctor_ids: List[str],
) -> None:
    """Rule 7 two-way sync from the Specialities page."""
    allowed_doc_ids = _get_hospital_doctor_ids(None, hospital_id)
    cleaned_ids: List[str] = []
    seen: Set[str] = set()
    for did in doctor_ids:
        did_s = str(did).strip()
        if not did_s or did_s in seen:
            continue
        if did_s not in allowed_doc_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Forbidden: Doctor '{did_s}' does not belong to this hospital.",
            )
        seen.add(did_s)
        cleaned_ids.append(did_s)

    hosp_branches, hosp_bds = _get_hospital_branch_department_ids(hospital_id)
    all_ds = catalyst_store.list_all("doctor_specialities")
    all_da = catalyst_store.list_all("doctor_assignments")

    # Unassign doctors of this hospital removed from this speciality
    for row in all_ds:
        if row.get("speciality_id") != spec_id:
            continue
        if row.get("hospital_id") not in (hospital_id, None, ""):
            continue
        doc_id = row.get("doctor_id")
        if doc_id in allowed_doc_ids and doc_id not in seen:
            catalyst_store.delete_by_rowid("doctor_specialities", str(row["ROWID"]))
            remaining = [
                r
                for r in all_ds
                if r.get("doctor_id") == doc_id
                and r.get("ROWID") != row.get("ROWID")
                and bool(r.get("is_active", True))
                and r.get("hospital_id") in (hospital_id, None, "")
            ]
            remaining.sort(key=lambda r: (0 if r.get("is_primary") else 1, str(r.get("id") or "")))
            fallback = remaining[0] if remaining else None
            if row.get("is_primary") and fallback:
                catalyst_store.update_by_rowid("doctor_specialities", str(fallback["ROWID"]), {"is_primary": True})
            new_sid = fallback["speciality_id"] if fallback else None
            for da in all_da:
                if (
                    da.get("doctor_id") == doc_id
                    and da.get("speciality_id") == spec_id
                    and (da.get("branch_id") in hosp_branches or da.get("branch_department_id") in hosp_bds)
                ):
                    catalyst_store.update_by_rowid("doctor_assignments", str(da["ROWID"]), {"speciality_id": new_sid})

    # Re-read current doctor_specialities after removals
    current_ds = catalyst_store.list_all("doctor_specialities")
    for did_s in cleaned_ids:
        doc_rows = [
            r
            for r in current_ds
            if r.get("doctor_id") == did_s and r.get("hospital_id") in (hospital_id, None, "")
        ]
        ex = next((r for r in doc_rows if r.get("speciality_id") == spec_id), None)
        has_primary = any(bool(r.get("is_primary")) and bool(r.get("is_active", True)) for r in doc_rows)
        if ex:
            new_primary = bool(ex.get("is_primary")) or (not has_primary)
            catalyst_store.update_by_rowid(
                "doctor_specialities",
                str(ex["ROWID"]),
                {"is_active": True, "hospital_id": hospital_id, "is_primary": new_primary},
            )
        else:
            catalyst_store.insert(
                "doctor_specialities",
                {
                    "id": f"ds-{secrets.token_hex(5)}",
                    "doctor_id": did_s,
                    "speciality_id": spec_id,
                    "hospital_id": hospital_id,
                    "is_primary": not has_primary,
                    "is_active": True,
                    "composite_key": f"{did_s}_{spec_id}",
                },
            )

        for da in all_da:
            if (
                da.get("doctor_id") == did_s
                and not da.get("speciality_id")
                and (da.get("branch_id") in hosp_branches or da.get("branch_department_id") in hosp_bds)
            ):
                catalyst_store.update_by_rowid("doctor_assignments", str(da["ROWID"]), {"speciality_id": spec_id})


def check_speciality_deactivate_or_delete_guards(
    _conn: Any,
    hospital_id: str,
    spec_id: str,
    spec_name: str,
    *,
    action: str = "deactivate",
    remove_from_additional: bool = False,
) -> Dict[str, Any]:
    """Rule 6 safeguards for deactivating or deleting a hospital speciality."""
    verb = "delete" if action == "delete" else "deactivate"

    docs_by_id = {d["id"]: d for d in catalyst_store.list_all("doctors")}
    users_by_id = {u["id"]: u for u in catalyst_store.list_all("users")}
    ds_rows = catalyst_store.select("doctor_specialities", where={"speciality_id": spec_id, "is_active": True})

    primary_docs = []
    additional_docs = []
    seen_prim: Set[str] = set()
    seen_add: Set[str] = set()
    for ds in ds_rows:
        did = ds.get("doctor_id")
        doc = docs_by_id.get(did)
        if not doc:
            continue
        if ds.get("hospital_id") != hospital_id and doc.get("hospital_id") != hospital_id:
            continue
        u = users_by_id.get(did) or {}
        d_name = f"Dr. {u.get('first_name') or ''} {u.get('last_name') or ''}".strip()
        if bool(ds.get("is_primary")):
            if did not in seen_prim:
                seen_prim.add(did)
                primary_docs.append({"id": did, "name": d_name})
        else:
            if did not in seen_add:
                seen_add.add(did)
                additional_docs.append({"id": did, "name": d_name, "ds_rowid": str(ds["ROWID"])})

    # 1. Primary speciality guard
    if primary_docs:
        doc_names = [d["name"] for d in primary_docs]
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "USED_AS_PRIMARY_SPECIALITY",
                "message": (
                    f"Cannot {verb} '{spec_name}': it is the primary speciality for "
                    f"{len(primary_docs)} doctor(s) ({', '.join(doc_names[:3])}). "
                    f"Reassign their primary speciality first."
                ),
                "affected_doctors": primary_docs,
            },
        )

    # 2. Future booked appointments guard
    today_iso = datetime.now(timezone.utc).date().isoformat()
    appts = catalyst_store.select("appointments", where={"hospital_id": hospital_id})
    da_by_id = {da["id"]: da for da in catalyst_store.list_all("doctor_assignments")}

    def _appt_uses_spec(a: dict) -> bool:
        if a.get("speciality_id") == spec_id:
            return True
        if not a.get("speciality_id"):
            da = da_by_id.get(a.get("doctor_assignment_id") or "")
            if da and da.get("speciality_id") == spec_id:
                return True
        return False

    future_cnt = sum(
        1
        for a in appts
        if str(a.get("appointment_date") or "") >= today_iso
        and (a.get("status") or "").lower() in ACTIVE_FUTURE_BOOKING_STATUSES
        and _appt_uses_spec(a)
    )
    if future_cnt > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "HAS_FUTURE_APPOINTMENTS",
                "message": (
                    f"Cannot {verb} '{spec_name}': {future_cnt} future booked appointment(s) "
                    f"currently use this speciality."
                ),
                "future_appointments_count": future_cnt,
            },
        )

    # 3. Historical appointments guard on hard delete
    if action == "delete":
        past_cnt = sum(1 for a in appts if _appt_uses_spec(a))
        if past_cnt > 0:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "HAS_HISTORICAL_APPOINTMENTS",
                    "message": (
                        f"Cannot delete '{spec_name}': {past_cnt} past appointment(s) reference it. "
                        f"Deactivate it instead so it is hidden from new bookings while staying on past appointments."
                    ),
                    "historical_appointments_count": past_cnt,
                },
            )

    # 4. Additional-only speciality offer / removal
    removed_doctors: List[Dict[str, str]] = []
    if additional_docs:
        affected = [{"id": d["id"], "name": d["name"]} for d in additional_docs]
        if not remove_from_additional:
            names = [a["name"] for a in affected]
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "USED_AS_ADDITIONAL_SPECIALITY",
                    "can_remove_from_additional": True,
                    "message": (
                        f"'{spec_name}' is used as an additional speciality by {len(affected)} doctor(s) "
                        f"({', '.join(names[:3])}). Confirm to remove it from those doctors and {verb} it."
                    ),
                    "affected_doctors": affected,
                },
            )
        for d in additional_docs:
            catalyst_store.delete_by_rowid("doctor_specialities", d["ds_rowid"])
            removed_doctors.append({"id": d["id"], "name": d["name"]})

    return {"removed_from_additional_doctors": removed_doctors}


def list_hospital_specialities_with_doctors(
    _conn: Any,
    hospital_id: str,
    *,
    include_inactive: bool = True,
) -> List[Dict[str, Any]]:
    """Returns ONLY specialities configured in `hospital_specialities` for `hospital_id`."""
    where: Dict[str, Any] = {"hospital_id": hospital_id}
    if not include_inactive:
        where["is_active"] = True
    hs_rows = catalyst_store.select("hospital_specialities", where=where)
    spec_by_id = {s["id"]: s for s in catalyst_store.list_all("specialities")}
    docs_by_id = {d["id"]: d for d in catalyst_store.list_all("doctors")}
    users_by_id = {u["id"]: u for u in catalyst_store.list_all("users")}
    ds_rows = catalyst_store.select("doctor_specialities", where={"is_active": True})

    by_spec: Dict[str, List[Dict[str, Any]]] = {}
    primary_by_spec: Dict[str, List[str]] = {}
    additional_by_spec: Dict[str, List[str]] = {}
    seen_pair: Set[Tuple[str, str]] = set()

    for ds in ds_rows:
        did = ds.get("doctor_id")
        sid = ds.get("speciality_id")
        doc = docs_by_id.get(did)
        if not doc or not sid:
            continue
        if ds.get("hospital_id") != hospital_id and doc.get("hospital_id") != hospital_id:
            continue
        if (sid, did) in seen_pair:
            continue
        seen_pair.add((sid, did))
        u = users_by_id.get(did) or {}
        by_spec.setdefault(sid, []).append(
            {
                "id": did,
                "name": f"{u.get('first_name') or ''} {u.get('last_name') or ''}".strip(),
                "avatar_url": u.get("avatar_url") or doc.get("avatar_url"),
                "qualification": doc.get("qualification") or "",
                "is_primary": bool(ds.get("is_primary")),
            }
        )
        if bool(ds.get("is_primary")):
            primary_by_spec.setdefault(sid, []).append(did)
        else:
            additional_by_spec.setdefault(sid, []).append(did)

    for lst in by_spec.values():
        lst.sort(key=lambda x: x["name"].lower())

    result: List[Dict[str, Any]] = []
    for hs in hs_rows:
        sid = hs["speciality_id"]
        sp = spec_by_id.get(sid) or {}
        name = (hs.get("name") or "").strip() or sp.get("name") or ""
        slug = (hs.get("slug") or "").strip() or sp.get("slug") or ""
        assigned = by_spec.get(sid, [])
        result.append(
            {
                "id": sid,
                "hospital_speciality_id": hs["id"],
                "hospital_id": hospital_id,
                "name": name,
                "slug": slug,
                "description": hs.get("description") if hs.get("description") is not None else sp.get("description"),
                "icon_name": hs.get("icon_name") or sp.get("icon_name") or "Stethoscope",
                "is_active": bool(hs.get("is_active", True)),
                "assigned_doctors": assigned,
                "assigned_doctor_ids": [d["id"] for d in assigned],
                "primary_doctor_ids": primary_by_spec.get(sid, []),
                "additional_doctor_ids": additional_by_spec.get(sid, []),
                "specialists_count": len(assigned),
            }
        )
    result.sort(key=lambda x: x["name"].lower())
    return result


def compute_branch_category_badge(speciality_names: List[str]) -> Optional[str]:
    """
    Computes the branch category badge from its assigned specialities:
    2+ -> 'Multi-Speciality', 1 -> that speciality's name, 0 -> None.
    """
    cleaned = [n.strip() for n in speciality_names if n and n.strip()]
    if len(cleaned) >= 2:
        return "Multi-Speciality"
    if len(cleaned) == 1:
        return cleaned[0]
    return None


def get_branch_assigned_specialities_map(hospital_id: str) -> Dict[str, List[Dict[str, Any]]]:
    """
    Returns {branch_id: [{id, name, slug}, ...]} for all active branch_specialities
    in the given hospital.
    """
    hs_rows = catalyst_store.select("hospital_specialities", where={"hospital_id": hospital_id, "is_active": True})
    hs_by_sid = {
        hs["speciality_id"]: hs
        for hs in hs_rows
        if hs.get("speciality_id")
    }
    bs_rows = catalyst_store.select("branch_specialities", where={"hospital_id": hospital_id, "is_active": True})
    by_branch: Dict[str, List[Dict[str, Any]]] = {}
    seen: Dict[str, Set[str]] = {}
    for bs in bs_rows:
        bid = bs.get("branch_id")
        sid = bs.get("speciality_id")
        if not bid or not sid or sid not in hs_by_sid:
            continue
        if sid in seen.setdefault(bid, set()):
            continue
        seen[bid].add(sid)
        hs = hs_by_sid[sid]
        by_branch.setdefault(bid, []).append({
            "id": sid,
            "name": (hs.get("name") or "").strip(),
            "slug": (hs.get("slug") or "").strip(),
        })
    for bid in by_branch:
        by_branch[bid].sort(key=lambda x: x["name"].lower())
    return by_branch


def sync_branch_specialities(
    hospital_id: str,
    branch_id: str,
    speciality_ids: List[str],
) -> List[str]:
    """
    Replaces branch-speciality assignments for (hospital_id, branch_id).
    Validates hospital ownership and blocks removing a speciality if active doctors
    at this branch still have that speciality.
    Returns the sorted list of assigned speciality names.
    """
    hs_rows = catalyst_store.select("hospital_specialities", where={"hospital_id": hospital_id})
    hs_by_sid = {hs["speciality_id"]: hs for hs in hs_rows if hs.get("speciality_id")}

    cleaned_ids: List[str] = []
    seen_ids: Set[str] = set()
    for raw_sid in speciality_ids:
        sid = str(raw_sid or "").strip()
        if not sid or sid in seen_ids:
            continue
        if sid not in hs_by_sid:
            raise HTTPException(
                status_code=422,
                detail=f"Speciality '{sid}' does not belong to this hospital.",
            )
        seen_ids.add(sid)
        cleaned_ids.append(sid)

    existing_rows = catalyst_store.select("branch_specialities", where={"branch_id": branch_id})
    existing_by_sid = {r["speciality_id"]: r for r in existing_rows if r.get("speciality_id")}
    target_set = set(cleaned_ids)

    # Check if any active speciality being removed still has active doctors at this branch
    removed_sids = [
        sid for sid, row in existing_by_sid.items()
        if bool(row.get("is_active", True)) and sid not in target_set
    ]
    if removed_sids:
        active_bds = {
            bd["id"]
            for bd in catalyst_store.select("branch_departments", where={"branch_id": branch_id, "is_active": True})
        }
        branch_assignments = [
            da for da in catalyst_store.select("doctor_assignments", where={"is_active": True})
            if da.get("branch_id") == branch_id or da.get("branch_department_id") in active_bds
        ]
        if branch_assignments:
            active_ds = catalyst_store.select("doctor_specialities", where={"is_active": True})
            doc_specs: Dict[str, Set[str]] = {}
            for ds in active_ds:
                if ds.get("hospital_id") in (hospital_id, None, "") and ds.get("doctor_id") and ds.get("speciality_id"):
                    doc_specs.setdefault(ds["doctor_id"], set()).add(ds["speciality_id"])
            for sid in removed_sids:
                matched_docs: Set[str] = set()
                for da in branch_assignments:
                    did = da.get("doctor_id")
                    if not did:
                        continue
                    if da.get("speciality_id") == sid or sid in doc_specs.get(did, set()):
                        matched_docs.add(did)
                if matched_docs:
                    spec_name = (hs_by_sid.get(sid) or {}).get("name") or sid
                    count = len(matched_docs)
                    raise HTTPException(
                        status_code=422,
                        detail=f"Cannot remove {spec_name}: {count} active doctor{'s' if count != 1 else ''} with this speciality {'are' if count != 1 else 'is'} assigned to this branch. Reassign them first.",
                    )

    now_iso = datetime.now(timezone.utc).isoformat()
    for sid in cleaned_ids:
        row = existing_by_sid.get(sid)
        if row:
            if not bool(row.get("is_active", True)):
                catalyst_store.update_by_rowid("branch_specialities", str(row["ROWID"]), {"is_active": True})
        else:
            catalyst_store.insert("branch_specialities", {
                "id": f"bs-{secrets.token_hex(5)}",
                "hospital_id": hospital_id,
                "branch_id": branch_id,
                "speciality_id": sid,
                "composite_key": f"{branch_id}_{sid}",
                "is_active": True,
                "created_at": now_iso,
            })

    for sid, row in existing_by_sid.items():
        if sid not in target_set and bool(row.get("is_active", True)):
            catalyst_store.update_by_rowid("branch_specialities", str(row["ROWID"]), {"is_active": False})

    names = sorted([((hs_by_sid[sid].get("name") or "").strip()) for sid in cleaned_ids if (hs_by_sid[sid].get("name") or "").strip()])
    return names


def get_branch_active_specialities(
    _conn: Any,
    hospital_id: str,
    branch_id: str,
) -> List[Dict[str, Any]]:
    """
    Rule 4: Returns ONLY active `hospital_specialities` for `hospital_id`
    that are assigned to `branch_id` (when branch_specialities is configured)
    and have at least one active doctor assigned to `branch_id`.
    """
    hs_rows = catalyst_store.select("hospital_specialities", where={"hospital_id": hospital_id, "is_active": True})
    if not hs_rows:
        return []

    all_bs_for_branch = catalyst_store.select("branch_specialities", where={"branch_id": branch_id})
    if all_bs_for_branch:
        allowed_bs_sids = {r["speciality_id"] for r in all_bs_for_branch if r.get("is_active") and r.get("speciality_id")}
        hs_rows = [hs for hs in hs_rows if hs.get("speciality_id") in allowed_bs_sids]
        if not hs_rows:
            return []

    spec_by_id = {s["id"]: s for s in catalyst_store.list_all("specialities")}
    active_doc_ids = {
        d["id"]
        for d in catalyst_store.list_all("doctors")
        if d.get("id") and str(d.get("status") or "active").strip().lower() not in ("deleted", "archived")
    }
    active_bds = {
        bd["id"]
        for bd in catalyst_store.select("branch_departments", where={"branch_id": branch_id, "is_active": True})
    }
    all_active_das = [
        da
        for da in catalyst_store.select("doctor_assignments", where={"is_active": True})
        if da.get("doctor_id") in active_doc_ids
        and str(da.get("status") or "active").strip().lower() not in ("inactive", "deleted", "archived", "disabled")
    ]
    branch_assignments = [
        da
        for da in all_active_das
        if da.get("branch_id") == branch_id or da.get("branch_department_id") in active_bds
    ]
    if not branch_assignments:
        return []

    # Track specialities explicitly assigned to each doctor at OTHER branches
    other_branch_specs_by_doc: Dict[str, Set[str]] = {}
    for da in all_active_das:
        did = da.get("doctor_id")
        sid = da.get("speciality_id")
        if not did or not sid:
            continue
        if da.get("branch_id") != branch_id and da.get("branch_department_id") not in active_bds:
            other_branch_specs_by_doc.setdefault(did, set()).add(sid)

    active_ds = catalyst_store.select("doctor_specialities", where={"is_active": True})
    doc_specs: Dict[str, Set[str]] = {}
    for ds in active_ds:
        if ds.get("hospital_id") in (hospital_id, None, "") and ds.get("doctor_id") and ds.get("speciality_id"):
            doc_specs.setdefault(ds["doctor_id"], set()).add(ds["speciality_id"])

    out: List[Dict[str, Any]] = []
    for hs in hs_rows:
        sid = hs["speciality_id"]
        matched_doctors: Set[str] = set()
        for da in branch_assignments:
            did = da.get("doctor_id")
            if not did:
                continue
            if da.get("speciality_id") == sid:
                matched_doctors.add(did)
            elif sid in doc_specs.get(did, set()) and sid not in other_branch_specs_by_doc.get(did, set()):
                matched_doctors.add(did)
        if not matched_doctors:
            continue
        sp = spec_by_id.get(sid) or {}
        out.append(
            {
                "id": sid,
                "hospital_speciality_id": hs["id"],
                "name": (hs.get("name") or "").strip() or sp.get("name") or "",
                "slug": (hs.get("slug") or "").strip() or sp.get("slug") or "",
                "description": hs.get("description") if hs.get("description") is not None else sp.get("description"),
                "icon_name": hs.get("icon_name") or sp.get("icon_name") or "Stethoscope",
                "doctor_count": len(matched_doctors),
            }
        )
    out.sort(key=lambda x: x["name"].lower())
    return out
