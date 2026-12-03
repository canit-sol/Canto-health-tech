from typing import List, Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from database import get_db
from auth import get_current_user, require_hospital_admin, UserContext

router = APIRouter(prefix="/api/crm", tags=["CRM & Patient Contacts"])

class CRMContactItem(BaseModel):
    id: str
    hospital_id: str
    phone: str
    name: str
    email: Optional[str] = None
    branch_id: Optional[str] = None
    doctor_id: Optional[str] = None
    source: str
    last_booking_date: Optional[str] = None
    booking_count: int
    created_at: str
    updated_at: str

@router.get("/contacts", response_model=List[CRMContactItem])
def get_crm_contacts(
    hospital_id: Optional[str] = None,
    user: UserContext = Depends(require_hospital_admin)
):
    """
    Returns patient CRM contacts scoped strictly by hospital tenancy.
    - Super admins can view all contacts or filter by hospital_id.
    - Hospital admins can ONLY view contacts belonging to their assigned hospital(s).
    - Attempting to query another hospital's contacts returns HTTP 403 Forbidden.
    """
    with get_db() as conn:
        if hospital_id:
            # Enforce tenancy check
            if not user.is_super_admin and hospital_id not in user.hospital_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot view CRM contacts of another hospital."
                )
            rows = conn.execute(
                """
                SELECT * FROM crm_contacts
                WHERE hospital_id = ?
                ORDER BY updated_at DESC
                """,
                (hospital_id,)
            ).fetchall()
        else:
            if user.is_super_admin:
                rows = conn.execute("SELECT * FROM crm_contacts ORDER BY updated_at DESC").fetchall()
            else:
                if not user.hospital_ids:
                    return []
                placeholders = ",".join("?" for _ in user.hospital_ids)
                rows = conn.execute(
                    f"""
                    SELECT * FROM crm_contacts
                    WHERE hospital_id IN ({placeholders})
                    ORDER BY updated_at DESC
                    """,
                    list(user.hospital_ids)
                ).fetchall()

        return [
            CRMContactItem(
                id=r["id"],
                hospital_id=r["hospital_id"],
                phone=r["phone"],
                name=r["name"],
                email=r["email"],
                branch_id=r["branch_id"],
                doctor_id=r["doctor_id"],
                source=r["source"],
                last_booking_date=r["last_booking_date"],
                booking_count=r["booking_count"],
                created_at=r["created_at"],
                updated_at=r["updated_at"]
            )
            for r in rows
        ]

@router.get("/contacts/{contact_id}", response_model=CRMContactItem)
def get_crm_contact_by_id(
    contact_id: str,
    user: UserContext = Depends(require_hospital_admin)
):
    """
    Retrieves a single CRM contact.
    Enforces tenant boundaries: Hospital Admin can only access contacts belonging to their hospital.
    """
    with get_db() as conn:
        r = conn.execute("SELECT * FROM crm_contacts WHERE id = ?", (contact_id,)).fetchone()
        if not r:
            raise HTTPException(status_code=404, detail="CRM contact not found.")

        if not user.is_super_admin and r["hospital_id"] not in user.hospital_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Cannot access contact belonging to another hospital."
            )

        return CRMContactItem(
            id=r["id"],
            hospital_id=r["hospital_id"],
            phone=r["phone"],
            name=r["name"],
            email=r["email"],
            branch_id=r["branch_id"],
            doctor_id=r["doctor_id"],
            source=r["source"],
            last_booking_date=r["last_booking_date"],
            booking_count=r["booking_count"],
            created_at=r["created_at"],
            updated_at=r["updated_at"]
        )
