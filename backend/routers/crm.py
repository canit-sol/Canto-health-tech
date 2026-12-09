"""
CANTO Health Tech — Hospital-Scoped CRM Contacts Router
100% backed by Zoho Catalyst Data Store (`crm_contacts`).
"""

from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from catalyst_store import catalyst_store
from auth import require_hospital_admin, UserContext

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


def _to_item(r: dict) -> CRMContactItem:
    return CRMContactItem(
        id=r["id"],
        hospital_id=r["hospital_id"],
        phone=r.get("phone") or "",
        name=r.get("name") or "",
        email=r.get("email"),
        branch_id=r.get("branch_id"),
        doctor_id=r.get("doctor_id"),
        source=r.get("source") or "patient_booking",
        last_booking_date=r.get("last_booking_date"),
        booking_count=int(r.get("booking_count") or 1),
        created_at=r.get("created_at") or "",
        updated_at=r.get("updated_at") or "",
    )


@router.get("/contacts", response_model=List[CRMContactItem])
def get_crm_contacts(
    hospital_id: Optional[str] = None,
    user: UserContext = Depends(require_hospital_admin),
):
    """Returns patient CRM contacts scoped strictly by hospital tenancy from Catalyst Data Store."""
    if hospital_id:
        if not user.is_super_admin and hospital_id not in user.hospital_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Cannot view CRM contacts of another hospital.",
            )
        rows = catalyst_store.select("crm_contacts", where={"hospital_id": hospital_id}, order_by="updated_at", desc=True)
    else:
        if user.is_super_admin:
            rows = catalyst_store.select("crm_contacts", order_by="updated_at", desc=True)
        else:
            if not user.hospital_ids:
                return []
            rows = catalyst_store.select(
                "crm_contacts",
                where={"hospital_id": list(user.hospital_ids)},
                order_by="updated_at",
                desc=True,
            )

    return [_to_item(r) for r in rows]


@router.get("/contacts/{contact_id}", response_model=CRMContactItem)
def get_crm_contact_by_id(
    contact_id: str,
    user: UserContext = Depends(require_hospital_admin),
):
    """Retrieves a single CRM contact from Catalyst Data Store with strict tenant check."""
    r = catalyst_store.find_one("crm_contacts", id=contact_id)
    if not r:
        raise HTTPException(status_code=404, detail="CRM contact not found.")

    if not user.is_super_admin and r.get("hospital_id") not in user.hospital_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot access contact belonging to another hospital.",
        )

    return _to_item(r)
