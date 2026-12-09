"""
CANTO Health Tech — Hospital-Scoped Specialities Router
100% backed by Zoho Catalyst Data Store (`hospital_specialities`, `specialities`).
"""

from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel

from catalyst_store import catalyst_store
from auth import require_any_role, get_doctor_affiliated_hospital_ids, UserContext

router = APIRouter(prefix="/api/specialities", tags=["Specialities"])


class SpecialityItem(BaseModel):
    id: str
    hospital_id: Optional[str] = None
    hospital_speciality_id: Optional[str] = None
    name: str
    slug: str
    description: Optional[str] = None
    icon_name: str
    is_active: bool


@router.get("", response_model=List[SpecialityItem])
def list_specialities(
    hospital_id: Optional[str] = Query(None),
    user: UserContext = Depends(require_any_role),
):
    """
    Lists per-hospital clinical specialities strictly from Catalyst `hospital_specialities`.
    - hospital_admin: only specialities belonging to their hospital(s) (403 on cross-hospital query).
    - doctor: only specialities belonging to their affiliated hospital(s) (403 on cross-hospital query).
    - super_admin: optional ?hospital_id filter, or all configured hospital_specialities.
    Never exposes unconfigured global catalog rows to hospital-facing users.
    """
    allowed_hospitals: Optional[List[str]] = None

    if user.is_super_admin:
        if hospital_id:
            allowed_hospitals = [hospital_id]
    elif user.is_hospital_admin:
        if not user.hospital_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: No hospital scope assigned.",
            )
        if hospital_id and hospital_id not in user.hospital_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Cannot read specialities of another hospital.",
            )
        allowed_hospitals = [hospital_id] if hospital_id else sorted(user.hospital_ids)
    elif user.is_doctor:
        aff_hosps = get_doctor_affiliated_hospital_ids(None, user)
        if hospital_id and hospital_id not in aff_hosps:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Cannot read specialities of another hospital.",
            )
        allowed_hospitals = [hospital_id] if hospital_id else sorted(aff_hosps)
    else:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Administrator or clinician role required.",
        )

    if allowed_hospitals is not None and not allowed_hospitals:
        return []

    hs_rows = catalyst_store.select("hospital_specialities", where={"is_active": True})
    if allowed_hospitals is not None:
        allowed_set = set(allowed_hospitals)
        hs_rows = [r for r in hs_rows if r.get("hospital_id") in allowed_set]

    spec_by_id = {s["id"]: s for s in catalyst_store.list_all("specialities")}
    items: List[SpecialityItem] = []
    for hs in hs_rows:
        sp = spec_by_id.get(hs.get("speciality_id"), {})
        name = (hs.get("name") or "").strip() or sp.get("name") or ""
        slug = (hs.get("slug") or "").strip() or sp.get("slug") or ""
        if not name:
            continue
        items.append(
            SpecialityItem(
                id=hs["speciality_id"],
                hospital_id=hs.get("hospital_id"),
                hospital_speciality_id=hs.get("id"),
                name=name,
                slug=slug,
                description=hs.get("description") if hs.get("description") is not None else sp.get("description"),
                icon_name=hs.get("icon_name") or sp.get("icon_name") or "Stethoscope",
                is_active=bool(hs.get("is_active", True)),
            )
        )
    items.sort(key=lambda x: x.name.lower())
    return items
