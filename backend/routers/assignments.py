import secrets
from typing import Optional
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from database import get_db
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
    with get_db() as conn:
        query = """
            SELECT
                da.id, da.doctor_id, da.branch_department_id,
                da.speciality_id, da.consultation_fee, da.consultation_mode,
                da.start_date, da.end_date, da.is_active, da.created_at,
                p.first_name as doctor_first_name, p.last_name as doctor_last_name,
                d.qualification, d.consultation_fee as base_fee,
                COALESCE(da.consultation_fee, d.consultation_fee) as effective_fee,
                bd.id as branch_dept_id, dept.name as department_name, dept.code as department_code,
                b.id as branch_id, b.name as branch_name, b.code as branch_code,
                h.id as hospital_id, h.name as hospital_name, h.slug as hospital_slug,
                COALESCE(NULLIF(trim(hs.name), ''), sp.name) as speciality_name,
                COALESCE(NULLIF(trim(hs.slug), ''), sp.slug) as speciality_slug
            FROM doctor_assignments da
            JOIN doctors d ON da.doctor_id = d.id
            JOIN profiles p ON d.id = p.id
            JOIN branch_departments bd ON da.branch_department_id = bd.id
            JOIN departments dept ON bd.department_id = dept.id
            JOIN branches b ON bd.branch_id = b.id
            JOIN hospitals h ON b.hospital_id = h.id
            LEFT JOIN hospital_specialities hs ON hs.hospital_id = h.id AND hs.speciality_id = da.speciality_id
            LEFT JOIN specialities sp ON da.speciality_id = sp.id
            WHERE 1=1
        """
        params = []

        # Role-based scope enforcement (default-deny)
        if user.is_super_admin:
            pass  # No restriction
        elif user.is_hospital_admin:
            h_ids = list(user.hospital_ids)
            if not h_ids:
                raise HTTPException(status_code=403, detail="Forbidden: No hospital scope assigned.")
            if hospital_id and hospital_id not in user.hospital_ids:
                raise HTTPException(status_code=403, detail="Forbidden: Cannot view assignments of another hospital.")
            placeholders = ",".join("?" for _ in h_ids)
            query += f" AND h.id IN ({placeholders})"
            params.extend(h_ids)
        elif user.is_doctor:
            if doctor_id and doctor_id != user.user_id:
                raise HTTPException(status_code=403, detail="Forbidden: Cannot view another doctor's assignments.")
            if hospital_id and hospital_id not in get_doctor_affiliated_hospital_ids(conn, user):
                raise HTTPException(status_code=403, detail="Forbidden: Cannot view assignments of another hospital.")
            query += " AND da.doctor_id = ?"
            params.append(user.user_id)
        else:
            raise HTTPException(status_code=403, detail="Forbidden: Insufficient role permissions to access assignment records.")

        # Optional query filters
        if doctor_id:
            query += " AND da.doctor_id = ?"
            params.append(doctor_id)
        if hospital_id:
            query += " AND h.id = ?"
            params.append(hospital_id)
        if branch_id:
            query += " AND b.id = ?"
            params.append(branch_id)
        if is_active is not None:
            query += " AND da.is_active = ?"
            params.append(is_active)

        query += " ORDER BY h.name ASC, b.name ASC, p.last_name ASC"
        rows = conn.execute(query, params).fetchall()

        return [_format_assignment(r) for r in rows]


@router.get("/{assignment_id}")
def get_assignment(
    assignment_id: str,
    user: UserContext = Depends(get_current_user),
):
    """
    Retrieve a single doctor assignment with full context, including schedule rules and exceptions.
    """
    with get_db() as conn:
        row = conn.execute(
            """
            SELECT
                da.id, da.doctor_id, da.branch_department_id,
                da.speciality_id, da.consultation_fee, da.consultation_mode,
                da.start_date, da.end_date, da.is_active, da.created_at,
                p.first_name as doctor_first_name, p.last_name as doctor_last_name,
                d.qualification, d.consultation_fee as base_fee,
                COALESCE(da.consultation_fee, d.consultation_fee) as effective_fee,
                bd.id as branch_dept_id, dept.name as department_name, dept.code as department_code,
                b.id as branch_id, b.name as branch_name, b.code as branch_code,
                h.id as hospital_id, h.name as hospital_name, h.slug as hospital_slug,
                COALESCE(NULLIF(trim(hs.name), ''), sp.name) as speciality_name,
                COALESCE(NULLIF(trim(hs.slug), ''), sp.slug) as speciality_slug
            FROM doctor_assignments da
            JOIN doctors d ON da.doctor_id = d.id
            JOIN profiles p ON d.id = p.id
            JOIN branch_departments bd ON da.branch_department_id = bd.id
            JOIN departments dept ON bd.department_id = dept.id
            JOIN branches b ON bd.branch_id = b.id
            JOIN hospitals h ON b.hospital_id = h.id
            LEFT JOIN hospital_specialities hs ON hs.hospital_id = h.id AND hs.speciality_id = da.speciality_id
            LEFT JOIN specialities sp ON da.speciality_id = sp.id
            WHERE da.id = ?
            """,
            (assignment_id,),
        ).fetchone()

        if not row:
            raise HTTPException(status_code=404, detail="Assignment not found.")

        # Permission check
        _check_assignment_read_permission(user, row)

        assignment = _format_assignment(row)

        # Include schedule rules
        rules = conn.execute(
            "SELECT * FROM schedule_rules WHERE doctor_assignment_id = ? ORDER BY day_of_week, start_time",
            (assignment_id,),
        ).fetchall()
        assignment["schedule_rules"] = [dict(r) for r in rules]

        # Include upcoming schedule exceptions (next 90 days)
        exceptions = conn.execute(
            """
            SELECT * FROM schedule_exceptions
            WHERE doctor_assignment_id = ?
            ORDER BY exception_date ASC
            """,
            (assignment_id,),
        ).fetchall()
        assignment["schedule_exceptions"] = [dict(e) for e in exceptions]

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
    with get_db(immediate=True) as conn:
        # Resolve branch+hospital from branch_department
        bd = conn.execute(
            """
            SELECT bd.id, bd.branch_id, b.hospital_id, b.name as branch_name, h.name as hospital_name
            FROM branch_departments bd
            JOIN branches b ON bd.branch_id = b.id
            JOIN hospitals h ON b.hospital_id = h.id
            WHERE bd.id = ?
            """,
            (req.branch_department_id,),
        ).fetchone()

        if not bd:
            raise HTTPException(status_code=404, detail="Branch department not found.")

        # Permission check
        if not user.is_super_admin:
            if not user.is_hospital_admin or bd["hospital_id"] not in user.hospital_ids:
                raise HTTPException(
                    status_code=403,
                    detail="You do not have permission to create assignments in this hospital.",
                )

        # Validate doctor exists and enforce single-hospital invariant
        doctor = conn.execute("SELECT * FROM doctors WHERE id = ?", (req.doctor_id,)).fetchone()
        if not doctor:
            raise HTTPException(status_code=404, detail="Doctor not found.")

        doc_hosp_rows = conn.execute(
            """
            SELECT hospital_id FROM doctors WHERE id = ? AND hospital_id IS NOT NULL
            UNION
            SELECT DISTINCT b.hospital_id
            FROM doctor_assignments da
            JOIN branch_departments bd ON da.branch_department_id = bd.id
            JOIN branches b ON bd.branch_id = b.id
            WHERE da.doctor_id = ?
            UNION
            SELECT DISTINCT hospital_id FROM user_roles
            WHERE user_id = ? AND role_id = 'doctor' AND hospital_id IS NOT NULL
            UNION
            SELECT DISTINCT hospital_id FROM hospital_doctor_slugs
            WHERE doctor_id = ? AND hospital_id IS NOT NULL
            """,
            (req.doctor_id, req.doctor_id, req.doctor_id, req.doctor_id),
        ).fetchall()
        existing_hosp_ids = {r["hospital_id"] for r in doc_hosp_rows if r["hospital_id"]}
        if existing_hosp_ids and bd["hospital_id"] not in existing_hosp_ids:
            raise HTTPException(
                status_code=409,
                detail="A doctor can belong to only one hospital and cannot be assigned across multiple hospitals.",
            )

        # Validate speciality belongs to this hospital and is active (Rule 2)
        resolved_spec_id = None
        if req.speciality_id:
            sp = resolve_hospital_speciality(conn, bd["hospital_id"], req.speciality_id, require_active=True)
            resolved_spec_id = sp["speciality_id"]

        # Check for duplicate active assignment
        existing = conn.execute(
            "SELECT id FROM doctor_assignments WHERE doctor_id = ? AND branch_department_id = ? AND is_active = 1",
            (req.doctor_id, req.branch_department_id),
        ).fetchone()

        if existing:
            raise HTTPException(
                status_code=409,
                detail=f"Doctor already has an active assignment to this branch-department (id: {existing['id']}). "
                       f"Deactivate the existing assignment before creating a new one.",
            )

        assignment_id = f"assign-{secrets.token_hex(6)}"
        now_iso = datetime.now(timezone.utc).isoformat()

        conn.execute(
            """
            INSERT INTO doctor_assignments (
                id, doctor_id, branch_department_id, speciality_id, consultation_fee,
                consultation_mode, start_date, end_date, is_active, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
            """,
            (
                assignment_id, req.doctor_id, req.branch_department_id,
                resolved_spec_id, req.consultation_fee, req.consultation_mode,
                req.start_date, req.end_date, now_iso,
            ),
        )
        if not doctor["hospital_id"]:
            conn.execute("UPDATE doctors SET hospital_id = ? WHERE id = ?", (bd["hospital_id"], req.doctor_id))
        conn.execute(
            "INSERT OR IGNORE INTO user_roles (id, user_id, role_id, hospital_id, branch_id, granted_at) VALUES (?, ?, 'doctor', ?, ?, ?)",
            (f"ur-doc-{req.doctor_id}-{bd['hospital_id']}", req.doctor_id, bd["hospital_id"], bd["branch_id"], now_iso),
        )

        return {
            "success": True,
            "message": f"Doctor successfully assigned to {bd['branch_name']} at {bd['hospital_name']}.",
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
    with get_db(immediate=True) as conn:
        da = conn.execute(
            """
            SELECT da.*, b.hospital_id
            FROM doctor_assignments da
            JOIN branch_departments bd ON da.branch_department_id = bd.id
            JOIN branches b ON bd.branch_id = b.id
            WHERE da.id = ?
            """,
            (assignment_id,),
        ).fetchone()

        if not da:
            raise HTTPException(status_code=404, detail="Assignment not found.")

        # Permission
        if not user.is_super_admin:
            if not user.is_hospital_admin or da["hospital_id"] not in user.hospital_ids:
                raise HTTPException(status_code=403, detail="Permission denied.")

        now_iso = datetime.now(timezone.utc).isoformat()

        # Build update clauses for provided fields only
        updates = {}
        if req.speciality_id is not None:
            sp = resolve_hospital_speciality(conn, da["hospital_id"], req.speciality_id, require_active=True)
            updates["speciality_id"] = sp["speciality_id"]
        if req.consultation_fee is not None:
            updates["consultation_fee"] = req.consultation_fee
        if req.consultation_mode is not None:
            updates["consultation_mode"] = req.consultation_mode
        if req.start_date is not None:
            updates["start_date"] = req.start_date
        if req.end_date is not None:
            updates["end_date"] = req.end_date
        if req.is_active is not None:
            updates["is_active"] = int(req.is_active)

        if not updates:
            raise HTTPException(status_code=400, detail="No fields provided to update.")

        set_clause = ", ".join(f"{k} = ?" for k in updates)
        values = list(updates.values()) + [assignment_id]

        conn.execute(
            f"UPDATE doctor_assignments SET {set_clause} WHERE id = ?",
            values,
        )

        return {"success": True, "message": "Assignment updated successfully.", "updated_fields": list(updates.keys())}


@router.delete("/{assignment_id}")
def deactivate_assignment(
    assignment_id: str,
    user: UserContext = Depends(get_current_user),
):
    """
    Soft-deactivates an assignment. Historical appointments and schedule rules are preserved.
    Does not delete any data — sets is_active = 0 and records end_date if not already set.
    """
    with get_db(immediate=True) as conn:
        da = conn.execute(
            """
            SELECT da.*, b.hospital_id
            FROM doctor_assignments da
            JOIN branch_departments bd ON da.branch_department_id = bd.id
            JOIN branches b ON bd.branch_id = b.id
            WHERE da.id = ?
            """,
            (assignment_id,),
        ).fetchone()

        if not da:
            raise HTTPException(status_code=404, detail="Assignment not found.")

        if not user.is_super_admin:
            if not user.is_hospital_admin or da["hospital_id"] not in user.hospital_ids:
                raise HTTPException(status_code=403, detail="Permission denied.")

        if not da["is_active"]:
            raise HTTPException(status_code=400, detail="Assignment is already inactive.")

        today = datetime.now(timezone.utc).date().isoformat()

        conn.execute(
            """
            UPDATE doctor_assignments
            SET is_active = 0, end_date = COALESCE(end_date, ?)
            WHERE id = ?
            """,
            (today, assignment_id),
        )

        # Also deactivate all future schedule rules for this assignment
        conn.execute(
            "UPDATE schedule_rules SET is_active = 0 WHERE doctor_assignment_id = ?",
            (assignment_id,),
        )

        return {
            "success": True,
            "message": "Assignment deactivated. All future schedule rules disabled. Historical records preserved.",
        }


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _format_assignment(row) -> dict:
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
        } if row["speciality_name"] else None,
        "consultation_fee": row["consultation_fee"],
        "effective_fee": row["effective_fee"],
        "consultation_mode": row["consultation_mode"],
        "start_date": row["start_date"],
        "end_date": row["end_date"],
        "is_active": bool(row["is_active"]),
        "created_at": row["created_at"],
    }


def _check_assignment_read_permission(user: UserContext, row) -> None:
    if user.is_super_admin:
        return
    if user.is_hospital_admin and row["hospital_id"] in user.hospital_ids:
        return
    if user.is_doctor and user.user_id == row["doctor_id"]:
        return
    raise HTTPException(status_code=403, detail="Permission denied.")
