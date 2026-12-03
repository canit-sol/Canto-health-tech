from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from database import get_db
from auth import get_current_user, require_hospital_admin, get_doctor_affiliated_hospital_ids, UserContext

router = APIRouter(prefix="/api/branches", tags=["Branches"])

class BranchItem(BaseModel):
    id: str
    hospital_id: str
    hospital_name: Optional[str] = None
    name: str
    code: str
    address_line1: str
    city: str
    state: str
    postal_code: str
    timezone: str
    phone: str
    email: str
    is_active: bool

@router.get("", response_model=List[BranchItem])
def list_branches(
    hospital_id: Optional[str] = None,
    user: UserContext = Depends(get_current_user)
):
    """
    List physical branches, optionally filtered by parent hospital.
    Enforces default-deny tenant boundaries across roles.
    """
    if not user.is_super_admin and not user.is_hospital_admin and not user.is_doctor:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Administrator or clinician role required to view branches."
        )

    with get_db() as conn:
        allowed_hospitals = set()
        if not user.is_super_admin:
            if user.is_hospital_admin:
                allowed_hospitals = set(user.hospital_ids)
            elif user.is_doctor:
                allowed_hospitals = get_doctor_affiliated_hospital_ids(conn, user)

            if not allowed_hospitals:
                if hospital_id:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot access branches of another hospital."
                    )
                if user.is_hospital_admin:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: No hospital scope assigned."
                    )
                return []

            if hospital_id and hospital_id not in allowed_hospitals:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot access branches of another hospital."
                )

        query = """
            SELECT b.*, h.name as hospital_name
            FROM branches b
            JOIN hospitals h ON b.hospital_id = h.id
            WHERE b.is_active = 1
        """
        params = []
        if hospital_id:
            query += " AND b.hospital_id = ?"
            params.append(hospital_id)
        elif not user.is_super_admin:
            placeholders = ",".join("?" for _ in allowed_hospitals)
            query += f" AND b.hospital_id IN ({placeholders})"
            params.extend(list(allowed_hospitals))

        query += " ORDER BY b.name ASC"
        rows = conn.execute(query, params).fetchall()

        return [
            BranchItem(
                id=r["id"],
                hospital_id=r["hospital_id"],
                hospital_name=r["hospital_name"],
                name=r["name"],
                code=r["code"],
                address_line1=r["address_line1"],
                city=r["city"],
                state=r["state"],
                postal_code=r["postal_code"],
                timezone=r["timezone"],
                phone=r["phone"],
                email=r["email"],
                is_active=bool(r["is_active"])
            )
            for r in rows
        ]

@router.get("/{id}")
def get_branch_details(
    id: str,
    user: UserContext = Depends(get_current_user)
):
    """
    Get branch details with associated departments.
    Enforces tenant boundaries for hospital administrators.
    """
    with get_db() as conn:
        branch = conn.execute(
            """
            SELECT b.*, h.name as hospital_name, h.slug as hospital_slug
            FROM branches b
            JOIN hospitals h ON b.hospital_id = h.id
            WHERE b.id = ?
            """,
            (id,)
        ).fetchone()

        if not branch:
            raise HTTPException(status_code=404, detail="Branch not found.")

        if not user.is_super_admin:
            if user.is_hospital_admin and branch["hospital_id"] in user.hospital_ids:
                pass
            elif user.is_doctor and branch["hospital_id"] in get_doctor_affiliated_hospital_ids(conn, user):
                pass
            else:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot access branches of another hospital."
                )

        # Departments
        departments = conn.execute(
            """
            SELECT d.id, d.name, d.code, d.description, bd.id as branch_department_id, bd.floor_location
            FROM branch_departments bd
            JOIN departments d ON bd.department_id = d.id
            WHERE bd.branch_id = ? AND bd.is_active = 1
            ORDER BY d.name ASC
            """,
            (id,)
        ).fetchall()

        return {
            "branch": dict(branch),
            "departments": [dict(d) for d in departments]
        }

class CreateBranchRequest(BaseModel):
    hospital_id: str
    name: str
    code: Optional[str] = None
    slug: Optional[str] = None
    address_line1: str
    city: str = "Bengaluru"
    state: str = "Karnataka"
    postal_code: str = "560001"
    timezone: str = "Asia/Kolkata"
    phone: str
    email: str

@router.post("", status_code=201)
def create_branch(
    req: CreateBranchRequest,
    user: UserContext = Depends(require_hospital_admin)
):
    """
    Creates a new branch under a hospital with auto-generated slug and unique code.
    Enforces tenant boundaries: hospital admins can only add branches to their assigned hospital.
    """
    if not user.is_super_admin and req.hospital_id not in user.hospital_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot create branches for another hospital."
        )

    import re
    import secrets
    from datetime import datetime, timezone
    now_iso = datetime.now(timezone.utc).isoformat()
    br_id = f"branch-{secrets.token_hex(4)}"
    raw_slug = req.slug or re.sub(r"[^a-z0-9]+", "-", req.name.lower()).strip("-")
    if not raw_slug:
        raw_slug = f"branch-{secrets.token_hex(3)}"
    code = req.code or f"BR-{raw_slug.upper()[:6]}-{secrets.randbelow(900)+100}"

    with get_db(immediate=True) as conn:
        hosp = conn.execute("SELECT id FROM hospitals WHERE id = ?", (req.hospital_id,)).fetchone()
        if not hosp:
            raise HTTPException(status_code=404, detail="Parent hospital not found.")

        conn.execute(
            """
            INSERT INTO branches (
                id, hospital_id, name, code, slug, address_line1,
                city, state, postal_code, timezone, phone, email, is_active, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                br_id, req.hospital_id, req.name, code, raw_slug, req.address_line1,
                req.city, req.state, req.postal_code, req.timezone, req.phone, req.email, 1, now_iso
            )
        )
        return {
            "success": True,
            "branch": {
                "id": br_id,
                "hospital_id": req.hospital_id,
                "name": req.name,
                "code": code,
                "slug": raw_slug
            }
        }

