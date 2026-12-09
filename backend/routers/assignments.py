import secrets
from typing import Any, Dict, List, Optional, Set
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from catalyst_store import catalyst_store, CatalystDuplicateError
from speciality_sync import resolve_hospital_speciality
from auth import (
    get_current_user,
    require_hospital_admin,
    require_super_admin,
    get_doctor_affiliated_hospital_ids,
    UserContext,
)

router = APIRouter(prefix="/api/assignments", tags=["Doctor Assignments"])


# ---------------------------------------------------------------------------
# Pydantic Models
# ---------------------------------------------------------------------------

class CreateAssignmentRequest(BaseModel):
    doctor_id: str
    branch_department_id: str
    speciality_id: Optional[str] = None
    consultation_fee: Optional[float] = None
    consultation_mode: str = Field("both", pattern="^(in_person|video|both)$")
    start_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    end_date: Optional[str] = None


class UpdateAssignmentRequest(BaseModel):
    speciality_id: Optional[str] = None
    consultation_fee: Optional[float] = None
    consultation_mode: Optional[str] = Field(None, pattern="^(in_person|video|both)$")
    start_date: Optional[str] = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    end_date: Optional[str] = None
    is_active: Optional[bool] = None


# ---------------------------------------------------------------------------
# Internal Helpers
# ---------------------------------------------------------------------------

def _get_doctor_existing_hospital_ids(
    doctor_id: str,
    doctor_row: Optional[Dict[str, Any]] = None,
) -> Set[str]:
    """
    Computes every hospital_id linked to `doctor_id` across doctors, doctor_assignments,
    user_roles, and hospital_doctor_slugs to enforce the single-hospital doctor invariant.
    """
    hosp_ids: Set[str] = set()
    doc = doctor_row or catalyst_store.find_one("doctors", id=doctor_id)
    if doc and doc.get("hospital_id"):
        hosp_ids.add(doc["hospital_id"])

    das = catalyst_store.select("doctor_assignments", where={"doctor_id": doctor_id})
    if das:
        bds_by_id = {
            bd["id"]: bd
            for bd in catalyst_store.list_all("branch_departments")
            if bd.get("id")
        }
        branches_by_id = {
            b["id"]: b
            for b in catalyst_store.list_all("branches")
            if b.get("id")
        }
        for da in das:
            bd = bds_by_id.get(da.get("branch_department_id") or "")
            br_id = (bd.get("branch_id") if bd else None) or da.get("branch_id")
            br = branches_by_id.get(br_id or "")
            if br and br.get("hospital_id"):
                hosp_ids.add(br["hospital_id"])

    for ur in catalyst_store.select("user_roles", where={"user_id": doctor_id, "role_id": "doctor"}):
        if ur.get("hospital_id"):
            hosp_ids.add(ur["hospital_id"])

    for hds in catalyst_store.select("hospital_doctor_slugs", where={"doctor_id": doctor_id}):
        if hds.get("hospital_id"):
            hosp_ids.add(hds["hospital_id"])

    return hosp_ids


def _enrich_assignments(da_rows: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Joins doctor_assignments with doctors, users, branch_departments, departments, branches, hospitals, and specialities."""
    if not da_rows:
        return []

    doctors_by_id = {d["id"]: d for d in catalyst_store.list_all("doctors") if d.get("id")}
    users_by_id = {u["id"]: u for u in catalyst_store.list_all("users") if u.get("id")}
    bds_by_id = {bd["id"]: bd for bd in catalyst_store.list_all("branch_departments") if bd.get("id")}
    depts_by_id = {dept["id"]: dept for dept in catalyst_store.list_all("departments") if dept.get("id")}
    branches_by_id = {b["id"]: b for b in catalyst_store.list_all("branches") if b.get("id")}
    hospitals_by_id = {h["id"]: h for h in catalyst_store.list_all("hospitals") if h.get("id")}
    specs_by_id = {s["id"]: s for s in catalyst_store.list_all("specialities") if s.get("id")}
    hs_by_key = {
        (hs.get("hospital_id"), hs.get("speciality_id")): hs
        for hs in catalyst_store.list_all("hospital_specialities")
        if hs.get("hospital_id") and hs.get("speciality_id")
    }

    enriched: List[Dict[str, Any]] = []
    for da in da_rows:
        doc = doctors_by_id.get(da.get("doctor_id") or "")
        prof = users_by_id.get(doc["id"]) if doc else None
        bd = bds_by_id.get(da.get("branch_department_id") or "")
        dept = depts_by_id.get(bd.get("department_id") or "") if bd else None
        br = branches_by_id.get(bd.get("branch_id") or "") if bd else None
        hosp = hospitals_by_id.get(br.get("hospital_id") or "") if br else None
        if not (doc and prof and bd and dept and br and hosp):
            continue

        sid = da.get("speciality_id")
        hs = hs_by_key.get((hosp["id"], sid)) if sid else None
        sp = specs_by_id.get(sid) if sid else None
        spec_name = ((hs.get("name") or "").strip() if hs else "") or (sp.get("name") if sp else None) or None
        spec_slug = ((hs.get("slug") or "").strip() if hs else "") or (sp.get("slug") if sp else None) or None
        effective_fee = (
            da.get("consultation_fee")
            if da.get("consultation_fee") is not None
            else doc.get("consultation_fee")
        )

        enriched.append(
            {
                "id": da["id"],
                "doctor_id": da["doctor_id"],
                "branch_department_id": da["branch_department_id"],
                "speciality_id": sid,
                "consultation_fee": da.get("consultation_fee"),
                "consultation_mode": da.get("consultation_mode"),
                "start_date": da.get("start_date"),
                "end_date": da.get("end_date"),
                "is_active": bool(da.get("is_active", True)),
                "created_at": da.get("created_at"),
                "doctor_first_name": prof.get("first_name"),
                "doctor_last_name": prof.get("last_name"),
                "qualification": doc.get("qualification"),
                "base_fee": doc.get("consultation_fee"),
                "effective_fee": effective_fee,
                "branch_dept_id": bd["id"],
                "department_name": dept.get("name"),
                "department_code": dept.get("code"),
                "branch_id": br["id"],
                "branch_name": br.get("name"),
                "branch_code": br.get("code"),
                "hospital_id": hosp["id"],
                "hospital_name": hosp.get("name"),
                "hospital_slug": hosp.get("slug"),
                "speciality_name": spec_name,
                "speciality_slug": spec_slug,
            }
        )
    return enriched


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@router.get("")
def list_assignments(
    doctor_id: Optional[str] = Query(None),
    hospital_id: Optional[str] = Query(None),
    branch_id: Optional[str] = Query(None),
    is_active: Optional[int] = Query(None, description="1=active, 0=inactive"),
    user: UserContext = Depends(get_current_user),
):
    """
    List doctor assignments with hospital/branch/department context.
    - Super admin: sees all.
    - Hospital admin: sees assignments within their hospitals only.
    - Doctor: sees their own assignments only.
    - Patient: not permitted.
    """
    # Role-based scope enforcement (default-deny)
    if user.is_super_admin:
        pass
    elif user.is_hospital_admin:
        if not user.hospital_ids:
            raise HTTPException(status_code=403, detail="Forbidden: No hospital scope assigned.")
        if hospital_id and hospital_id not in user.hospital_ids:
            raise HTTPException(
                status_code=403, detail="Forbidden: Cannot view assignments of another hospital."
            )
    elif user.is_doctor:
        if doctor_id and doctor_id != user.user_id:
            raise HTTPException(
                status_code=403, detail="Forbidden: Cannot view another doctor's assignments."
            )
        if hospital_id and hospital_id not in get_doctor_affiliated_hospital_ids(None, user):
            raise HTTPException(
                status_code=403, detail="Forbidden: Cannot view assignments of another hospital."
            )
    else:
        raise HTTPException(
            status_code=403,
            detail="Forbidden: Insufficient role permissions to access assignment records.",
        )

    da_rows = catalyst_store.list_all("doctor_assignments")
    rows = _enrich_assignments(da_rows)

    # Apply role scoping
    if user.is_super_admin:
        pass
    elif user.is_hospital_admin:
        rows = [r for r in rows if r["hospital_id"] in user.hospital_ids]
    elif user.is_doctor:
        rows = [r for r in rows if r["doctor_id"] == user.user_id]

    # Optional query filters
    if doctor_id:
        rows = [r for r in rows if r["doctor_id"] == doctor_id]
    if hospital_id:
        rows = [r for r in rows if r["hospital_id"] == hospital_id]
    if branch_id:
        rows = [r for r in rows if r["branch_id"] == branch_id]
    if is_active is not None:
        want_active = bool(is_active)
        rows = [r for r in rows if bool(r["is_active"]) == want_active]

    rows.sort(
        key=lambda r: (
            r.get("hospital_name") or "",
            r.get("branch_name") or "",
            r.get("doctor_last_name") or "",
        )
    )
    return [_format_assignment(r) for r in rows]


@router.get("/{assignment_id}")
def get_assignment(
    assignment_id: str,
    user: UserContext = Depends(get_current_user),
):
    """
    Retrieve a single doctor assignment with full context, including schedule rules and exceptions.
    """
    da = catalyst_store.find_one("doctor_assignments", id=assignment_id)
    enriched = _enrich_assignments([da]) if da else []
    if not enriched:
        raise HTTPException(status_code=404, detail="Assignment not found.")

    row = enriched[0]
    _check_assignment_read_permission(user, row)

    assignment = _format_assignment(row)

    # Include schedule rules
    rules = catalyst_store.select("schedule_rules", where={"doctor_assignment_id": assignment_id})
    rules.sort(
        key=lambda r: (
            r.get("day_of_week") if r.get("day_of_week") is not None else 999,
            r.get("start_time") or "",
        )
    )
    assignment["schedule_rules"] = rules

    # Include schedule exceptions
    exceptions = catalyst_store.select(
        "schedule_exceptions", where={"doctor_assignment_id": assignment_id}
    )
    exceptions.sort(key=lambda e: (e.get("exception_date") or ""))
    assignment["schedule_exceptions"] = exceptions

    return assignment


@router.post("", status_code=status.HTTP_201_CREATED)
def create_assignment(
    req: CreateAssignmentRequest,
    user: UserContext = Depends(get_current_user),
):
    """
    Create a new doctor assignment to a branch-department.
    - Super admin: unrestricted.
    - Hospital admin: restricted to their hospitals.
    """
    bd = catalyst_store.find_one("branch_departments", id=req.branch_department_id)
    branch = catalyst_store.find_one("branches", id=bd["branch_id"]) if bd else None
    hospital = catalyst_store.find_one("hospitals", id=branch["hospital_id"]) if branch else None

    if not (bd and branch and hospital):
        raise HTTPException(status_code=404, detail="Branch department not found.")

    target_hospital_id = branch["hospital_id"]

    # Permission check
    if not user.is_super_admin:
        if not user.is_hospital_admin or target_hospital_id not in user.hospital_ids:
            raise HTTPException(
                status_code=403,
                detail="You do not have permission to create assignments in this hospital.",
            )

    # Validate doctor exists and enforce single-hospital invariant
    doctor = catalyst_store.find_one("doctors", id=req.doctor_id)
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor not found.")

    existing_hosp_ids = _get_doctor_existing_hospital_ids(req.doctor_id, doctor_row=doctor)
    if existing_hosp_ids and target_hospital_id not in existing_hosp_ids:
        raise HTTPException(
            status_code=409,
            detail="A doctor can belong to only one hospital and cannot be assigned across multiple hospitals.",
        )

    # Validate speciality belongs to this hospital and is active (Rule 2)
    resolved_spec_id = None
    if req.speciality_id:
        sp = resolve_hospital_speciality(
            None, target_hospital_id, req.speciality_id, require_active=True
        )
        resolved_spec_id = sp["speciality_id"]

    # Check for duplicate active assignment
    existing = catalyst_store.find_one(
        "doctor_assignments",
        doctor_id=req.doctor_id,
        branch_department_id=req.branch_department_id,
        is_active=True,
    )
    if existing:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Doctor already has an active assignment to this branch-department (id: {existing['id']}). "
                f"Deactivate the existing assignment before creating a new one."
            ),
        )

    assignment_id = f"assign-{secrets.token_hex(6)}"
    now_iso = datetime.now(timezone.utc).isoformat()

    try:
        catalyst_store.insert(
            "doctor_assignments",
            {
                "id": assignment_id,
                "doctor_id": req.doctor_id,
                "branch_department_id": req.branch_department_id,
                "branch_id": bd["branch_id"],
                "speciality_id": resolved_spec_id,
                "consultation_fee": req.consultation_fee,
                "consultation_mode": req.consultation_mode,
                "start_date": req.start_date,
                "end_date": req.end_date,
                "status": "active",
                "is_active": True,
                "created_at": now_iso,
            },
        )
    except CatalystDuplicateError:
        raise HTTPException(
            status_code=409,
            detail="Doctor already has a conflicting assignment for this branch-department.",
        )

    if not doctor.get("hospital_id"):
        catalyst_store.update_by_rowid(
            "doctors", str(doctor["ROWID"]), {"hospital_id": target_hospital_id}
        )

    # Ensure doctor role row exists for this hospital (idempotent like INSERT OR IGNORE)
    ur_id = f"ur-doc-{req.doctor_id}-{target_hospital_id}"
    existing_ur = catalyst_store.find_one(
        "user_roles",
        user_id=req.doctor_id,
        role_id="doctor",
        hospital_id=target_hospital_id,
        branch_id=bd["branch_id"],
    ) or catalyst_store.find_one("user_roles", id=ur_id)
    if not existing_ur:
        try:
            catalyst_store.insert(
                "user_roles",
                {
                    "id": ur_id,
                    "user_id": req.doctor_id,
                    "role_id": "doctor",
                    "hospital_id": target_hospital_id,
                    "branch_id": bd["branch_id"],
                    "granted_at": now_iso,
                },
            )
        except CatalystDuplicateError:
            pass

    return {
        "success": True,
        "message": f"Doctor successfully assigned to {branch['name']} at {hospital['name']}.",
        "assignment_id": assignment_id,
    }


@router.patch("/{assignment_id}")
def update_assignment(
    assignment_id: str,
    req: UpdateAssignmentRequest,
    user: UserContext = Depends(get_current_user),
):
    """
    Update an existing assignment (fee, mode, dates, speciality, active status).
    Cannot reassign to a different branch-department — create a new assignment instead.
    """
    da = catalyst_store.find_one("doctor_assignments", id=assignment_id)
    bd = (
        catalyst_store.find_one("branch_departments", id=da["branch_department_id"])
        if da
        else None
    )
    branch = catalyst_store.find_one("branches", id=bd["branch_id"]) if bd else None

    if not (da and bd and branch):
        raise HTTPException(status_code=404, detail="Assignment not found.")

    target_hospital_id = branch["hospital_id"]

    # Permission
    if not user.is_super_admin:
        if not user.is_hospital_admin or target_hospital_id not in user.hospital_ids:
            raise HTTPException(status_code=403, detail="Permission denied.")

    # Enforce single-hospital doctor invariant
    existing_hosp_ids = _get_doctor_existing_hospital_ids(da["doctor_id"])
    other_hosp_ids = existing_hosp_ids - {target_hospital_id}
    if other_hosp_ids:
        raise HTTPException(
            status_code=409,
            detail="A doctor can belong to only one hospital and cannot be assigned across multiple hospitals.",
        )

    # Build update fields for provided parameters only
    updates: Dict[str, Any] = {}
    if req.speciality_id is not None:
        sp = resolve_hospital_speciality(
            None, target_hospital_id, req.speciality_id, require_active=True
        )
        updates["speciality_id"] = sp["speciality_id"]
    if "consultation_fee" in req.model_fields_set:
        updates["consultation_fee"] = req.consultation_fee
    if req.consultation_mode is not None:
        updates["consultation_mode"] = req.consultation_mode
    if req.start_date is not None:
        updates["start_date"] = req.start_date
    if req.end_date is not None:
        updates["end_date"] = req.end_date
    if req.is_active is not None:
        updates["is_active"] = bool(req.is_active)

    if not updates:
        raise HTTPException(status_code=400, detail="No fields provided to update.")

    db_updates = dict(updates)
    if "is_active" in db_updates:
        db_updates["status"] = "active" if db_updates["is_active"] else "inactive"

    catalyst_store.update_by_rowid("doctor_assignments", str(da["ROWID"]), db_updates)

    return {
        "success": True,
        "message": "Assignment updated successfully.",
        "updated_fields": list(updates.keys()),
    }


@router.delete("/{assignment_id}")
def deactivate_assignment(
    assignment_id: str,
    user: UserContext = Depends(get_current_user),
):
    """
    Soft-deactivates an assignment. Historical appointments and schedule rules are preserved.
    Does not delete any data — sets is_active = False and records end_date if not already set.
    """
    da = catalyst_store.find_one("doctor_assignments", id=assignment_id)
    bd = (
        catalyst_store.find_one("branch_departments", id=da["branch_department_id"])
        if da
        else None
    )
    branch = catalyst_store.find_one("branches", id=bd["branch_id"]) if bd else None

    if not (da and bd and branch):
        raise HTTPException(status_code=404, detail="Assignment not found.")

    if not user.is_super_admin:
        if not user.is_hospital_admin or branch["hospital_id"] not in user.hospital_ids:
            raise HTTPException(status_code=403, detail="Permission denied.")

    if not bool(da.get("is_active", False)):
        raise HTTPException(status_code=400, detail="Assignment is already inactive.")

    today = datetime.now(timezone.utc).date().isoformat()

    catalyst_store.update_by_rowid(
        "doctor_assignments",
        str(da["ROWID"]),
        {
            "is_active": False,
            "status": "inactive",
            "end_date": da.get("end_date") or today,
        },
    )

    # Also deactivate all future schedule rules for this assignment
    catalyst_store.update_where(
        "schedule_rules",
        {"doctor_assignment_id": assignment_id},
        {"is_active": False},
    )

    return {
        "success": True,
        "message": "Assignment deactivated. All future schedule rules disabled. Historical records preserved.",
    }


# ---------------------------------------------------------------------------
# Formatting & Permission Helpers
# ---------------------------------------------------------------------------

def _format_assignment(row: Dict[str, Any]) -> dict:
    return {
        "id": row["id"],
        "doctor_id": row["doctor_id"],
        "doctor": {
            "id": row["doctor_id"],
            "first_name": row["doctor_first_name"],
            "last_name": row["doctor_last_name"],
            "qualification": row["qualification"],
        },
        "branch_department_id": row["branch_department_id"],
        "department": {
            "name": row["department_name"],
            "code": row["department_code"],
        },
        "branch_id": row["branch_id"],
        "branch": {
            "id": row["branch_id"],
            "name": row["branch_name"],
            "code": row["branch_code"],
        },
        "hospital_id": row["hospital_id"],
        "hospital": {
            "id": row["hospital_id"],
            "name": row["hospital_name"],
            "slug": row["hospital_slug"],
        },
        "speciality_id": row["speciality_id"],
        "speciality": {
            "name": row["speciality_name"],
            "slug": row["speciality_slug"],
        }
        if row["speciality_name"]
        else None,
        "consultation_fee": row["consultation_fee"],
        "effective_fee": row["effective_fee"],
        "consultation_mode": row["consultation_mode"],
        "start_date": row["start_date"],
        "end_date": row["end_date"],
        "is_active": bool(row["is_active"]),
        "created_at": row["created_at"],
    }


def _check_assignment_read_permission(user: UserContext, row: Dict[str, Any]) -> None:
    if user.is_super_admin:
        return
    if user.is_hospital_admin and row["hospital_id"] in user.hospital_ids:
        return
    if user.is_doctor and user.user_id == row["doctor_id"]:
        return
    raise HTTPException(status_code=403, detail="Permission denied.")
