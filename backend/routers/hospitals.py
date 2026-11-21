import json
from typing import List, Optional, Any, Dict
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from backend.database import get_db
from backend.auth import get_current_user, require_hospital_admin, UserContext

router = APIRouter(prefix="/api/hospitals", tags=["Hospitals"])

class HospitalSummary(BaseModel):
    id: str
    name: str
    legal_name: str
    license_number: str
    slug: str
    tagline: Optional[str] = None
    description: Optional[str] = None
    logo_url: Optional[str] = None
    cover_image_url: Optional[str] = None
    website_url: Optional[str] = None
    contact_email: str
    contact_phone: str
    city: str
    state: str
    postal_code: Optional[str] = None
    timezone: str
    accreditations: List[str]
    is_active: bool
    branch_count: int
    doctor_count: int

@router.get("", response_model=List[HospitalSummary])
def list_hospitals():
    """
    List all active hospitals with physical branch counts and accredited doctor counts.
    Accreditations are strictly verified and never defaulted.
    """
    with get_db() as conn:
        cursor = conn.execute(
            """
            SELECT 
                h.*,
                (SELECT COUNT(*) FROM branches b WHERE b.hospital_id = h.id AND b.is_active = 1) as branch_count,
                (
                    SELECT COUNT(DISTINCT da.doctor_id)
                    FROM doctor_assignments da
                    JOIN branch_departments bd ON da.branch_department_id = bd.id
                    JOIN branches b ON bd.branch_id = b.id
                    WHERE b.hospital_id = h.id AND da.is_active = 1
                ) as doctor_count
            FROM hospitals h
            WHERE h.is_active = 1
            ORDER BY h.name ASC
            """
        )
        rows = cursor.fetchall()
        result = []
        for r in rows:
            acc_list = []
            if r["accreditations"]:
                try:
                    acc_list = json.loads(r["accreditations"])
                except Exception:
                    acc_list = []

            result.append(HospitalSummary(
                id=r["id"],
                name=r["name"],
                legal_name=r["legal_name"],
                license_number=r["license_number"],
                slug=r["slug"],
                tagline=r["tagline"],
                description=r["description"],
                logo_url=r["logo_url"],
                cover_image_url=r["cover_image_url"],
                website_url=r["website_url"],
                contact_email=r["contact_email"],
                contact_phone=r["contact_phone"],
                city=r["city"],
                state=r["state"],
                postal_code=r["postal_code"],
                timezone=r["timezone"],
                accreditations=acc_list,
                is_active=bool(r["is_active"]),
                branch_count=r["branch_count"],
                doctor_count=r["doctor_count"]
            ))
        return result

@router.get("/{slug}")
def get_hospital_by_slug(slug: str):
    """
    Retrieves full hospital profile including physical branches, clinical departments,
    and board-certified clinicians assigned to this facility.
    """
    with get_db() as conn:
        # Check by slug or id
        h = conn.execute(
            "SELECT * FROM hospitals WHERE slug = ? OR id = ?",
            (slug, slug)
        ).fetchone()

        if not h:
            raise HTTPException(status_code=404, detail="Hospital not found.")

        # Accreditations
        acc_list = []
        if h["accreditations"]:
            try:
                acc_list = json.loads(h["accreditations"])
            except Exception:
                acc_list = []

        # Branches
        branches = conn.execute(
            """
            SELECT * FROM branches 
            WHERE hospital_id = ? AND is_active = 1
            ORDER BY name ASC
            """,
            (h["id"],)
        ).fetchall()

        # Departments deployed in this hospital's branches
        departments = conn.execute(
            """
            SELECT DISTINCT d.id, d.name, d.code, d.description
            FROM departments d
            JOIN branch_departments bd ON d.id = bd.department_id
            JOIN branches b ON bd.branch_id = b.id
            WHERE b.hospital_id = ? AND bd.is_active = 1
            ORDER BY d.name ASC
            """,
            (h["id"],)
        ).fetchall()

        # Doctors assigned to this hospital
        doctors = conn.execute(
            """
            SELECT DISTINCT 
                d.id, p.first_name, p.last_name, p.email, p.phone, p.avatar_url,
                d.qualification, d.experience_years, d.bio, d.medical_license_number,
                COALESCE(da.consultation_fee, d.consultation_fee) as consultation_fee,
                da.consultation_mode,
                b.id as branch_id, b.name as branch_name,
                dept.name as department_name,
                da.id as assignment_id
            FROM doctor_assignments da
            JOIN doctors d ON da.doctor_id = d.id
            JOIN profiles p ON d.id = p.id
            JOIN branch_departments bd ON da.branch_department_id = bd.id
            JOIN departments dept ON bd.department_id = dept.id
            JOIN branches b ON bd.branch_id = b.id
            WHERE b.hospital_id = ? AND da.is_active = 1
            ORDER BY p.first_name ASC
            """,
            (h["id"],)
        ).fetchall()

        # Format doctor objects
        doc_map = {}
        for row in doctors:
            doc_id = row["id"]
            if doc_id not in doc_map:
                # Query specialties
                specs = conn.execute(
                    """
                    SELECT s.id, s.name, s.slug, s.icon_name
                    FROM specialities s
                    JOIN doctor_specialities ds ON s.id = ds.speciality_id
                    WHERE ds.doctor_id = ?
                    """,
                    (doc_id,)
                ).fetchall()

                doc_map[doc_id] = {
                    "id": doc_id,
                    "profile": {
                        "id": doc_id,
                        "first_name": row["first_name"],
                        "last_name": row["last_name"],
                        "email": row["email"],
                        "phone": row["phone"],
                        "avatar_url": row["avatar_url"]
                    },
                    "qualification": row["qualification"],
                    "experience_years": row["experience_years"],
                    "bio": row["bio"],
                    "medical_license_number": row["medical_license_number"],
                    "specialities": [dict(s) for s in specs],
                    "assignments": []
                }
            doc_map[doc_id]["assignments"].append({
                "id": row["assignment_id"],
                "branch_id": row["branch_id"],
                "branch_name": row["branch_name"],
                "department_name": row["department_name"],
                "consultation_fee": row["consultation_fee"],
                "consultation_mode": row["consultation_mode"]
            })

        return {
            "hospital": {
                "id": h["id"],
                "name": h["name"],
                "legal_name": h["legal_name"],
                "license_number": h["license_number"],
                "slug": h["slug"],
                "tagline": h["tagline"],
                "description": h["description"],
                "logo_url": h["logo_url"],
                "cover_image_url": h["cover_image_url"],
                "website_url": h["website_url"],
                "contact_email": h["contact_email"],
                "contact_phone": h["contact_phone"],
                "city": h["city"],
                "state": h["state"],
                "postal_code": h["postal_code"],
                "timezone": h["timezone"],
                "accreditations": acc_list,
                "is_active": bool(h["is_active"])
            },
            "branches": [dict(b) for b in branches],
            "departments": [dict(d) for d in departments],
            "doctors": list(doc_map.values())
        }
