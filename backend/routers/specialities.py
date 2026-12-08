from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from database import get_db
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
    Lists per-hospital clinical specialities strictly from `hospital_specialities`.
    - hospital_admin: only specialities belonging to their hospital(s) (403 on cross-hospital query).
    - doctor: only specialities belonging to their affiliated hospital(s) (403 on cross-hospital query).
    - super_admin: optional ?hospital_id filter, or all configured hospital_specialities.
    Never exposes unconfigured global catalog rows to hospital-facing users.
    """
    with get_db() as conn:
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
            aff_hosps = get_doctor_affiliated_hospital_ids(conn, user)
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

        if allowed_hospitals is not None:
            if not allowed_hospitals:
                return []
            placeholders = ",".join("?" for _ in allowed_hospitals)
            rows = conn.execute(
                f"""
                SELECT
                    hs.id AS hospital_speciality_id,
                    hs.hospital_id,
                    hs.speciality_id AS id,
                    COALESCE(NULLIF(trim(hs.name), ''), s.name) AS name,
                    COALESCE(NULLIF(trim(hs.slug), ''), s.slug) AS slug,
                    COALESCE(hs.description, s.description) AS description,
                    COALESCE(hs.icon_name, s.icon_name, 'Stethoscope') AS icon_name,
                    hs.is_active
                FROM hospital_specialities hs
                JOIN specialities s ON s.id = hs.speciality_id
                WHERE hs.hospital_id IN ({placeholders}) AND hs.is_active = 1
                ORDER BY lower(COALESCE(NULLIF(trim(hs.name), ''), s.name)) ASC
                """,
                allowed_hospitals,
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT
                    hs.id AS hospital_speciality_id,
                    hs.hospital_id,
                    hs.speciality_id AS id,
                    COALESCE(NULLIF(trim(hs.name), ''), s.name) AS name,
                    COALESCE(NULLIF(trim(hs.slug), ''), s.slug) AS slug,
                    COALESCE(hs.description, s.description) AS description,
                    COALESCE(hs.icon_name, s.icon_name, 'Stethoscope') AS icon_name,
                    hs.is_active
                FROM hospital_specialities hs
                JOIN specialities s ON s.id = hs.speciality_id
                WHERE hs.is_active = 1
                ORDER BY lower(COALESCE(NULLIF(trim(hs.name), ''), s.name)) ASC
                """
            ).fetchall()

        return [
            SpecialityItem(
                id=r["id"],
                hospital_id=r["hospital_id"],
                hospital_speciality_id=r["hospital_speciality_id"],
                name=r["name"],
                slug=r["slug"],
                description=r["description"],
                icon_name=r["icon_name"],
                is_active=bool(r["is_active"]),
            )
            for r in rows
        ]
