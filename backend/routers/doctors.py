from typing import List, Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from backend.database import get_db

router = APIRouter(prefix="/api/doctors", tags=["Doctors & Assignments"])

class ProfileData(BaseModel):
    id: str
    first_name: str
    last_name: str
    email: str
    phone: Optional[str] = None
    avatar_url: Optional[str] = None

class SpecialityData(BaseModel):
    id: str
    name: str
    slug: str
    icon_name: str

class AssignmentSummary(BaseModel):
    id: str
    hospital_id: str
    hospital_name: str
    hospital_slug: str
    branch_id: str
    branch_name: str
    department_name: str
    consultation_fee: float
    consultation_mode: str
    is_active: bool

class DoctorDetail(BaseModel):
    id: str
    profile: ProfileData
    medical_license_number: str
    qualification: str
    experience_years: int
    bio: Optional[str] = None
    consultation_fee: float
    is_verified: bool
    specialities: List[SpecialityData]
    assignments: List[AssignmentSummary]

@router.get("", response_model=List[DoctorDetail])
def list_doctors(
    hospital_id: Optional[str] = Query(None),
    branch_id: Optional[str] = Query(None),
    speciality_slug: Optional[str] = Query(None),
    search: Optional[str] = Query(None)
):
    """
    List doctors with optional filtering by hospital, branch, specialty, or search term.
    Each doctor returns their assigned hospitals, branches, and facility-specific consultation fees.
    """
    with get_db() as conn:
        # Base query for distinct doctors
        query = """
            SELECT DISTINCT d.id, d.medical_license_number, d.qualification, d.experience_years,
                            d.bio, d.consultation_fee, d.is_verified,
                            p.first_name, p.last_name, p.email, p.phone, p.avatar_url
            FROM doctors d
            JOIN profiles p ON d.id = p.id
            LEFT JOIN doctor_assignments da ON d.id = da.doctor_id AND da.is_active = 1
            LEFT JOIN branch_departments bd ON da.branch_department_id = bd.id
            LEFT JOIN branches b ON bd.branch_id = b.id
            LEFT JOIN doctor_specialities ds ON d.id = ds.doctor_id
            LEFT JOIN specialities s ON ds.speciality_id = s.id
            WHERE d.is_verified = 1
        """
        params = []

        if hospital_id:
            query += " AND b.hospital_id = ?"
            params.append(hospital_id)

        if branch_id:
            query += " AND b.id = ?"
            params.append(branch_id)

        if speciality_slug and speciality_slug != "all":
            query += " AND s.slug = ?"
            params.append(speciality_slug)

        if search:
            search_pattern = f"%{search}%"
            query += " AND (p.first_name LIKE ? OR p.last_name LIKE ? OR d.qualification LIKE ? OR d.bio LIKE ?)"
            params.extend([search_pattern, search_pattern, search_pattern, search_pattern])

        query += " ORDER BY p.first_name ASC"
        rows = conn.execute(query, params).fetchall()

        doctors = []
        for r in rows:
            doc_id = r["id"]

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

            # Query all active assignments across hospitals and branches
            assigns = conn.execute(
                """
                SELECT 
                    da.id, da.consultation_mode,
                    COALESCE(da.consultation_fee, d.consultation_fee) as consultation_fee,
                    da.is_active,
                    b.id as branch_id, b.name as branch_name,
                    h.id as hospital_id, h.name as hospital_name, h.slug as hospital_slug,
                    dept.name as department_name
                FROM doctor_assignments da
                JOIN doctors d ON da.doctor_id = d.id
                JOIN branch_departments bd ON da.branch_department_id = bd.id
                JOIN departments dept ON bd.department_id = dept.id
                JOIN branches b ON bd.branch_id = b.id
                JOIN hospitals h ON b.hospital_id = h.id
                WHERE da.doctor_id = ? AND da.is_active = 1
                ORDER BY h.name, b.name
                """,
                (doc_id,)
            ).fetchall()

            doctors.append(DoctorDetail(
                id=doc_id,
                profile=ProfileData(
                    id=doc_id,
                    first_name=r["first_name"],
                    last_name=r["last_name"],
                    email=r["email"],
                    phone=r["phone"],
                    avatar_url=r["avatar_url"]
                ),
                medical_license_number=r["medical_license_number"],
                qualification=r["qualification"],
                experience_years=r["experience_years"],
                bio=r["bio"],
                consultation_fee=r["consultation_fee"],
                is_verified=bool(r["is_verified"]),
                specialities=[
                    SpecialityData(id=s["id"], name=s["name"], slug=s["slug"], icon_name=s["icon_name"])
                    for s in specs
                ],
                assignments=[
                    AssignmentSummary(
                        id=a["id"],
                        hospital_id=a["hospital_id"],
                        hospital_name=a["hospital_name"],
                        hospital_slug=a["hospital_slug"],
                        branch_id=a["branch_id"],
                        branch_name=a["branch_name"],
                        department_name=a["department_name"],
                        consultation_fee=a["consultation_fee"],
                        consultation_mode=a["consultation_mode"],
                        is_active=bool(a["is_active"])
                    )
                    for a in assigns
                ]
            ))

        return doctors

@router.get("/{id}", response_model=DoctorDetail)
def get_doctor_by_id(id: str):
    """
    Get full profile and cross-facility assignments for a single doctor.
    """
    with get_db() as conn:
        r = conn.execute(
            """
            SELECT d.*, p.first_name, p.last_name, p.email, p.phone, p.avatar_url
            FROM doctors d
            JOIN profiles p ON d.id = p.id
            WHERE d.id = ?
            """,
            (id,)
        ).fetchone()

        if not r:
            raise HTTPException(status_code=404, detail="Doctor not found.")

        specs = conn.execute(
            """
            SELECT s.id, s.name, s.slug, s.icon_name
            FROM specialities s
            JOIN doctor_specialities ds ON s.id = ds.speciality_id
            WHERE ds.doctor_id = ?
            """,
            (id,)
        ).fetchall()

        assigns = conn.execute(
            """
            SELECT 
                da.id, da.consultation_mode,
                COALESCE(da.consultation_fee, d.consultation_fee) as consultation_fee,
                da.is_active,
                b.id as branch_id, b.name as branch_name,
                h.id as hospital_id, h.name as hospital_name, h.slug as hospital_slug,
                dept.name as department_name
            FROM doctor_assignments da
            JOIN doctors d ON da.doctor_id = d.id
            JOIN branch_departments bd ON da.branch_department_id = bd.id
            JOIN departments dept ON bd.department_id = dept.id
            JOIN branches b ON bd.branch_id = b.id
            JOIN hospitals h ON b.hospital_id = h.id
            WHERE da.doctor_id = ? AND da.is_active = 1
            ORDER BY h.name, b.name
            """,
            (id,)
        ).fetchall()

        return DoctorDetail(
            id=r["id"],
            profile=ProfileData(
                id=r["id"],
                first_name=r["first_name"],
                last_name=r["last_name"],
                email=r["email"],
                phone=r["phone"],
                avatar_url=r["avatar_url"]
            ),
            medical_license_number=r["medical_license_number"],
            qualification=r["qualification"],
            experience_years=r["experience_years"],
            bio=r["bio"],
            consultation_fee=r["consultation_fee"],
            is_verified=bool(r["is_verified"]),
            specialities=[
                SpecialityData(id=s["id"], name=s["name"], slug=s["slug"], icon_name=s["icon_name"])
                for s in specs
            ],
            assignments=[
                AssignmentSummary(
                    id=a["id"],
                    hospital_id=a["hospital_id"],
                    hospital_name=a["hospital_name"],
                    hospital_slug=a["hospital_slug"],
                    branch_id=a["branch_id"],
                    branch_name=a["branch_name"],
                    department_name=a["department_name"],
                    consultation_fee=a["consultation_fee"],
                    consultation_mode=a["consultation_mode"],
                    is_active=bool(a["is_active"])
                )
                for a in assigns
            ]
        )

class DoctorSocialUpdate(BaseModel):
    show_social_public: bool
    instagram: Optional[str] = None
    linkedin: Optional[str] = None
    facebook: Optional[str] = None
    x: Optional[str] = None
    youtube: Optional[str] = None
    website: Optional[str] = None
    instagram_post: Optional[str] = None
    youtube_video: Optional[str] = None
    linkedin_embed: Optional[str] = None

def validate_url_protocol(url: Optional[str], field_name: str) -> Optional[str]:
    if not url:
        return None
    trimmed = url.strip()
    if not trimmed:
        return None
    if not trimmed.startswith("https://"):
        raise HTTPException(
            status_code=422,
            detail=f"{field_name} must begin with secure 'https://' protocol."
        )
    return trimmed

@router.put("/{id}/social")
def update_doctor_social(id: str, data: DoctorSocialUpdate):
    """
    Update doctor social links and preview embeds with server-side URL validation.
    Stores data in doctors.social_links (JSON) and doctors.show_social_public.
    """
    errors: Dict[str, str] = {}

    # 1. Instagram Post/Reel Validation
    cleaned_ig_post = validate_url_protocol(data.instagram_post, "Instagram post/reel")
    if cleaned_ig_post:
        if "instagram.com" not in cleaned_ig_post:
            errors["instagram_post"] = "Instagram post URL must belong to instagram.com"
        elif not ("/p/" in cleaned_ig_post or "/reel/" in cleaned_ig_post):
            errors["instagram_post"] = "Featured Instagram link must be a single post (/p/[code]) or reel (/reel/[code])."

    # 2. YouTube Video Validation
    cleaned_yt_video = validate_url_protocol(data.youtube_video, "YouTube video")
    if cleaned_yt_video:
        if not ("youtube.com" in cleaned_yt_video or "youtu.be" in cleaned_yt_video):
            errors["youtube_video"] = "YouTube video URL must belong to youtube.com or youtu.be"
        elif not ("v=" in cleaned_yt_video or "youtu.be/" in cleaned_yt_video or "/shorts/" in cleaned_yt_video or "/embed/" in cleaned_yt_video):
            errors["youtube_video"] = "Featured YouTube link must be a specific video URL (e.g. watch?v=... or youtu.be/...)."

    # 3. LinkedIn Embed Validation
    cleaned_li_embed = None
    if data.linkedin_embed:
        raw_embed = data.linkedin_embed.strip()
        # Extract src if pasted as <iframe ... src="...">
        if "<iframe" in raw_embed.lower():
            import re
            m = re.search(r'src=["\'](https://www\.linkedin\.com/embed/feed/update/[^"\']+)["\']', raw_embed)
            if m:
                cleaned_li_embed = m.group(1)
            else:
                errors["linkedin_embed"] = "LinkedIn iframe code does not contain a valid embed feed update source."
        elif raw_embed.startswith("https://www.linkedin.com/embed/feed/update/"):
            cleaned_li_embed = raw_embed
        else:
            errors["linkedin_embed"] = "LinkedIn embed must begin with 'https://www.linkedin.com/embed/feed/update/' from 'Embed this post'."

    # 4. Standard Profile Links Validation
    cleaned_ig = validate_url_protocol(data.instagram, "Instagram profile")
    if cleaned_ig and "instagram.com" not in cleaned_ig:
        errors["instagram"] = "Instagram profile link must belong to instagram.com"

    cleaned_li = validate_url_protocol(data.linkedin, "LinkedIn profile")
    if cleaned_li and "linkedin.com" not in cleaned_li:
        errors["linkedin"] = "LinkedIn profile link must belong to linkedin.com"

    cleaned_fb = validate_url_protocol(data.facebook, "Facebook page")
    if cleaned_fb and "facebook.com" not in cleaned_fb:
        errors["facebook"] = "Facebook page link must belong to facebook.com"

    cleaned_x = validate_url_protocol(data.x, "X profile")
    if cleaned_x and not ("x.com" in cleaned_x or "twitter.com" in cleaned_x):
        errors["x"] = "X profile link must belong to x.com or twitter.com"

    cleaned_yt = validate_url_protocol(data.youtube, "YouTube channel")
    if cleaned_yt and not ("youtube.com" in cleaned_yt or "youtu.be" in cleaned_yt):
        errors["youtube"] = "YouTube channel link must belong to youtube.com"

    cleaned_web = validate_url_protocol(data.website, "Website")

    if errors:
        raise HTTPException(status_code=422, detail={"errors": errors})

    social_dict = {}
    if cleaned_ig: social_dict["instagram"] = cleaned_ig
    if cleaned_li: social_dict["linkedin"] = cleaned_li
    if cleaned_fb: social_dict["facebook"] = cleaned_fb
    if cleaned_x: social_dict["x"] = cleaned_x
    if cleaned_yt: social_dict["youtube"] = cleaned_yt
    if cleaned_web: social_dict["website"] = cleaned_web
    if cleaned_ig_post: social_dict["instagram_post"] = cleaned_ig_post
    if cleaned_yt_video: social_dict["youtube_video"] = cleaned_yt_video
    if cleaned_li_embed: social_dict["linkedin_embed"] = cleaned_li_embed

    import json
    social_json = json.dumps(social_dict)

    with get_db() as conn:
        doc = conn.execute("SELECT id FROM doctors WHERE id = ?", (id,)).fetchone()
        if not doc:
            raise HTTPException(status_code=404, detail="Doctor not found.")

        conn.execute(
            """
            UPDATE doctors
            SET social_links = ?, show_social_public = ?
            WHERE id = ?
            """,
            (social_json, 1 if data.show_social_public else 0, id)
        )
        conn.commit()

    return {
        "success": True,
        "show_social_public": data.show_social_public,
        "social_links": social_dict
    }

