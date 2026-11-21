from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from backend.database import get_db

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
def list_branches(hospital_id: Optional[str] = None):
    """
    List physical branches, optionally filtered by parent hospital.
    """
    with get_db() as conn:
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
def get_branch_details(id: str):
    """
    Get branch details with associated departments.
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
