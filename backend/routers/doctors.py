import secrets
from datetime import datetime, timezone
from typing import List, Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from database import get_db
from auth import get_current_user, require_hospital_admin, require_any_role, get_doctor_affiliated_hospital_ids, UserContext
from speciality_sync import (
    validate_doctor_specialities_for_hospital,
    sync_doctor_specialities_from_doctor,
)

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
    hospital_id: Optional[str] = None
    profile: ProfileData
    medical_license_number: str
    qualification: str
    experience_years: int
    bio: Optional[str] = None
    consultation_fee: float
    is_verified: bool
    specialities: List[SpecialityData]
    assignments: List[AssignmentSummary]


def _get_doctor_hospital_ids(conn, doctor_id: str) -> set[str]:
    """Resolve all hospital IDs currently associated with a doctor record."""
    rows = conn.execute(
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
        (doctor_id, doctor_id, doctor_id, doctor_id),
    ).fetchall()
    return {r["hospital_id"] for r in rows if r["hospital_id"]}

@router.get("", response_model=List[DoctorDetail])
def list_doctors(
    hospital_id: Optional[str] = Query(None),
    branch_id: Optional[str] = Query(None),
    speciality_slug: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    user: UserContext = Depends(get_current_user)
):
    """
    List doctors with optional filtering by hospital, branch, specialty, or search term.
    Enforces default-deny RBAC:
    - super_admin: unrestricted
    - hospital_admin: only doctors assigned to their hospital(s)
    - doctor: only their own doctor record
    """
    if not user.is_super_admin and not user.is_hospital_admin and not user.is_doctor:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Clinician or administrator role required."
        )

    with get_db() as conn:
        if not user.is_super_admin:
            if user.is_hospital_admin:
                if not user.hospital_ids:
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: No hospital scope assigned.")
                if hospital_id and hospital_id not in user.hospital_ids:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot access doctors of another hospital."
                    )
            elif user.is_doctor:
                if hospital_id and hospital_id not in get_doctor_affiliated_hospital_ids(conn, user):
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot access doctors of another hospital."
                    )

        # Base query for distinct doctors
        query = """
            SELECT DISTINCT d.id, d.hospital_id, d.medical_license_number, d.qualification, d.experience_years,
                            d.bio, d.consultation_fee, d.is_verified,
                            p.first_name, p.last_name, p.email, p.phone, p.avatar_url
            FROM doctors d
            JOIN profiles p ON d.id = p.id
            LEFT JOIN doctor_assignments da ON d.id = da.doctor_id AND da.is_active = 1
            LEFT JOIN branch_departments bd ON da.branch_department_id = bd.id
            LEFT JOIN branches b ON bd.branch_id = b.id
            LEFT JOIN doctor_specialities ds ON d.id = ds.doctor_id AND ds.is_active = 1
            LEFT JOIN specialities s ON ds.speciality_id = s.id
            LEFT JOIN hospital_specialities hs ON hs.speciality_id = s.id AND hs.hospital_id = COALESCE(ds.hospital_id, d.hospital_id, b.hospital_id)
            WHERE d.is_verified = 1
        """
        params = []

        if hospital_id:
            query += " AND (b.hospital_id = ? OR d.hospital_id = ?)"
            params.extend([hospital_id, hospital_id])
        elif not user.is_super_admin:
            if user.is_hospital_admin:
                placeholders = ",".join("?" for _ in user.hospital_ids)
                query += f" AND (b.hospital_id IN ({placeholders}) OR d.hospital_id IN ({placeholders}))"
                params.extend(list(user.hospital_ids) * 2)
            elif user.is_doctor:
                query += " AND d.id = ?"
                params.append(user.user_id)

        if branch_id:
            query += " AND b.id = ?"
            params.append(branch_id)

        if speciality_slug and speciality_slug != "all":
            query += " AND (lower(COALESCE(NULLIF(trim(hs.slug), ''), s.slug)) = lower(?) OR lower(s.slug) = lower(?))"
            params.extend([speciality_slug, speciality_slug])

        if search:
            search_pattern = f"%{search}%"
            query += " AND (p.first_name LIKE ? OR p.last_name LIKE ? OR d.qualification LIKE ? OR d.bio LIKE ?)"
            params.extend([search_pattern, search_pattern, search_pattern, search_pattern])

        query += " ORDER BY p.first_name ASC"
        rows = conn.execute(query, params).fetchall()

        doctors = []
        for r in rows:
            doc_id = r["id"]
            doc_hosp_for_specs = r["hospital_id"]

            # Query specialties resolved via hospital_specialities so renames propagate
            specs = conn.execute(
                """
                SELECT
                    s.id,
                    COALESCE(NULLIF(trim(hs.name), ''), s.name) AS name,
                    COALESCE(NULLIF(trim(hs.slug), ''), s.slug) AS slug,
                    COALESCE(hs.icon_name, s.icon_name, 'Stethoscope') AS icon_name
                FROM doctor_specialities ds
                JOIN specialities s ON s.id = ds.speciality_id
                LEFT JOIN hospital_specialities hs
                    ON hs.speciality_id = s.id AND hs.hospital_id = COALESCE(ds.hospital_id, ?)
                WHERE ds.doctor_id = ? AND ds.is_active = 1
                ORDER BY ds.is_primary DESC, lower(COALESCE(NULLIF(trim(hs.name), ''), s.name)) ASC
                """,
                (doc_hosp_for_specs, doc_id)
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
                hospital_id=r["hospital_id"] or (assigns[0]["hospital_id"] if assigns else None),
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
def get_doctor_by_id(
    id: str,
    user: UserContext = Depends(get_current_user)
):
    """
    Get full profile and cross-facility assignments for a single doctor.
    Enforces tenant boundaries for hospital administrators.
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

        doc_hosp_ids = _get_doctor_hospital_ids(conn, id)
        resolved_hosp_for_specs = r["hospital_id"] if "hospital_id" in r.keys() and r["hospital_id"] else (
            next(iter(sorted(doc_hosp_ids))) if doc_hosp_ids else None
        )

        specs = conn.execute(
            """
            SELECT
                s.id,
                COALESCE(NULLIF(trim(hs.name), ''), s.name) AS name,
                COALESCE(NULLIF(trim(hs.slug), ''), s.slug) AS slug,
                COALESCE(hs.icon_name, s.icon_name, 'Stethoscope') AS icon_name
            FROM doctor_specialities ds
            JOIN specialities s ON s.id = ds.speciality_id
            LEFT JOIN hospital_specialities hs
                ON hs.speciality_id = s.id AND hs.hospital_id = COALESCE(ds.hospital_id, ?)
            WHERE ds.doctor_id = ? AND ds.is_active = 1
            ORDER BY ds.is_primary DESC, lower(COALESCE(NULLIF(trim(hs.name), ''), s.name)) ASC
            """,
            (resolved_hosp_for_specs, id)
        ).fetchall()
        if not specs:
            specs = conn.execute(
                """
                SELECT DISTINCT
                    s.id,
                    COALESCE(NULLIF(trim(hs.name), ''), s.name) AS name,
                    COALESCE(NULLIF(trim(hs.slug), ''), s.slug) AS slug,
                    COALESCE(hs.icon_name, s.icon_name, 'Stethoscope') AS icon_name
                FROM doctor_assignments da
                JOIN specialities s ON da.speciality_id = s.id
                LEFT JOIN hospital_specialities hs
                    ON hs.speciality_id = s.id AND hs.hospital_id = ?
                WHERE da.doctor_id = ? AND da.is_active = 1
                ORDER BY lower(COALESCE(NULLIF(trim(hs.name), ''), s.name)) ASC
                """,
                (resolved_hosp_for_specs, id),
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

        doc_hosp_ids = _get_doctor_hospital_ids(conn, id)
        if not user.is_super_admin:
            if user.is_doctor and user.user_id == id:
                pass
            elif user.is_hospital_admin:
                if not (doc_hosp_ids & user.hospital_ids):
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot access doctor assigned to another hospital."
                    )
            else:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Insufficient permissions to access doctor details."
                )

        resolved_hospital_id = r["hospital_id"] if "hospital_id" in r.keys() and r["hospital_id"] else (
            next(iter(sorted(doc_hosp_ids))) if doc_hosp_ids else None
        )

        return DoctorDetail(
            id=r["id"],
            hospital_id=resolved_hospital_id,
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
def update_doctor_social(
    id: str,
    data: DoctorSocialUpdate,
    user: UserContext = Depends(get_current_user)
):
    """
    Update doctor social links and preview embeds with server-side URL validation.
    Enforces default-deny RBAC for doctor self-edit or scoped hospital admin.
    """
    if not user.is_super_admin:
        if user.is_doctor and user.user_id == id:
            pass
        elif user.is_hospital_admin:
            with get_db() as conn:
                doc_hosps = _get_doctor_hospital_ids(conn, id)
                if not (doc_hosps & user.hospital_ids):
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot update social links for another hospital's doctor."
                    )
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Only the doctor or an authorized hospital administrator may edit social links."
            )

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

    from config import USE_LIVE_CATALYST_DATASTORE
    if USE_LIVE_CATALYST_DATASTORE:
        from catalyst_client import catalyst_client
        docs = catalyst_client.execute_query(f"SELECT ROWID, id FROM doctors WHERE id = '{id}' LIMIT 1")
        if not docs:
            raise HTTPException(status_code=404, detail="Doctor not found.")
        rowid = docs[0]["doctors"]["ROWID"]
        catalyst_client.table("doctors").update_row({
            "ROWID": rowid,
            "social_links": social_json,
            "show_social_public": data.show_social_public
        })
    else:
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

class CreateDoctorRequest(BaseModel):
    first_name: str
    last_name: str
    email: str
    phone: Optional[str] = None
    avatar_url: Optional[str] = None
    medical_license_number: str
    qualification: str
    experience_years: int = 5
    bio: Optional[str] = None
    consultation_fee: float = 1000.0
    hospital_id: Optional[str] = None
    branch_id: Optional[str] = None
    primary_speciality_id: Optional[str] = None
    speciality_ids: Optional[List[str]] = None
    custom_slug: Optional[str] = None

@router.post("", status_code=201)
def create_doctor(
    req: CreateDoctorRequest,
    user: UserContext = Depends(require_hospital_admin)
):
    """
    Creates a new doctor profile, credentials, specialities, hospital slug, and optional assignment.
    Enforces tenant boundaries for hospital administrators.
    """
    if not user.is_super_admin:
        if req.hospital_id and req.hospital_id not in user.hospital_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Cannot add doctors to another hospital."
            )
        if not req.hospital_id:
            if len(user.hospital_ids) == 1:
                req.hospital_id = next(iter(user.hospital_ids))
            else:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="hospital_id is required when creating a doctor."
                )
    elif not req.hospital_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="hospital_id is required when creating a doctor (one doctor belongs to one hospital)."
        )
    import re
    import secrets
    from datetime import datetime, timedelta, timezone
    now_iso = datetime.now(timezone.utc).isoformat()
    doc_id = f"doc-{secrets.token_hex(4)}"

    # Generate slug for hospital
    full_name = f"{req.first_name} {req.last_name}".strip()
    raw_slug = req.custom_slug or re.sub(r"[^a-z0-9]+", "-", full_name.lower()).strip("-")
    if not raw_slug.startswith("dr-"):
        raw_slug = f"dr-{raw_slug}"

    with get_db(immediate=True) as conn:
        # Validate single hospital & optional branch upfront
        hosp = conn.execute("SELECT id, name FROM hospitals WHERE id = ?", (req.hospital_id,)).fetchone()
        if not hosp:
            raise HTTPException(status_code=404, detail="Hospital not found.")

        if req.branch_id:
            br = conn.execute("SELECT id, hospital_id FROM branches WHERE id = ? AND is_active = 1", (req.branch_id,)).fetchone()
            if not br:
                raise HTTPException(status_code=404, detail="Branch not found.")
            if br["hospital_id"] != req.hospital_id:
                raise HTTPException(
                    status_code=400,
                    detail="Selected branch does not belong to the specified hospital.",
                )

        # Validate specialities strictly belong to this hospital BEFORE creating any rows (Rule 2)
        validated_spec_ids: List[str] = []
        primary_spec_id: Optional[str] = None
        if req.speciality_ids is not None or req.primary_speciality_id is not None:
            validated_spec_ids, primary_spec_id = validate_doctor_specialities_for_hospital(
                conn,
                req.hospital_id,
                req.speciality_ids,
                req.primary_speciality_id,
                allow_empty=False,
            )

        # Check email uniqueness in profiles
        existing = conn.execute("SELECT id FROM profiles WHERE email = ?", (req.email,)).fetchone()
        if existing:
            raise HTTPException(status_code=400, detail=f"User with email '{req.email}' already exists.")

        # Check license uniqueness
        existing_lic = conn.execute("SELECT id FROM doctors WHERE medical_license_number = ?", (req.medical_license_number,)).fetchone()
        if existing_lic:
            raise HTTPException(status_code=400, detail=f"Medical license '{req.medical_license_number}' is already registered.")

        # 1. Profile
        conn.execute(
            """
            INSERT INTO profiles (id, email, first_name, last_name, phone, avatar_url, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (doc_id, req.email, req.first_name, req.last_name, req.phone, req.avatar_url, now_iso, now_iso)
        )

        # 2. Doctor credentials (strictly owned by a single hospital)
        conn.execute(
            """
            INSERT INTO doctors (
                id, medical_license_number, qualification, experience_years, bio,
                consultation_fee, is_verified, created_at, hospital_id
            ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
            """,
            (doc_id, req.medical_license_number, req.qualification, req.experience_years, req.bio, req.consultation_fee, now_iso, req.hospital_id)
        )

        # 3. Role
        conn.execute(
            """
            INSERT INTO user_roles (id, user_id, role_id, hospital_id, branch_id, granted_at)
            VALUES (?, ?, 'doctor', ?, ?, ?)
            """,
            (f"ur-{secrets.token_hex(4)}", doc_id, req.hospital_id, req.branch_id, now_iso)
        )

        # 4. Specialities (strictly validated hospital_specialities IDs)
        if validated_spec_ids:
            for spec_id in validated_spec_ids:
                conn.execute(
                    """
                    INSERT OR IGNORE INTO doctor_specialities (id, doctor_id, speciality_id, hospital_id, is_primary, is_active)
                    VALUES (?, ?, ?, ?, ?, 1)
                    """,
                    (
                        f"ds-{secrets.token_hex(4)}",
                        doc_id,
                        spec_id,
                        req.hospital_id,
                        1 if spec_id == primary_spec_id else 0,
                    ),
                )

        # 5. Hospital Doctor Slug
        counter = 1
        cand_slug = raw_slug
        while True:
            coll = conn.execute(
                "SELECT 1 FROM hospital_doctor_slugs WHERE hospital_id = ? AND slug = ?",
                (req.hospital_id, cand_slug)
            ).fetchone()
            if not coll:
                break
            cand_slug = f"{raw_slug}-{counter}"
            counter += 1
        final_doc_slug = cand_slug

        conn.execute(
            """
            INSERT INTO hospital_doctor_slugs (id, hospital_id, doctor_id, slug, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (f"hds-{secrets.token_hex(4)}", req.hospital_id, doc_id, final_doc_slug, now_iso)
        )

        # 6. Branch Assignment if branch_id provided
        if req.branch_id:
            bd_row = conn.execute(
                "SELECT id FROM branch_departments WHERE branch_id = ? AND is_active = 1 LIMIT 1",
                (req.branch_id,),
            ).fetchone()
            if bd_row:
                bd_id = bd_row["id"]
            else:
                dept_row = conn.execute(
                    "SELECT id FROM departments WHERE hospital_id = ? AND is_active = 1 LIMIT 1",
                    (req.hospital_id,),
                ).fetchone()
                if not dept_row:
                    dept_id = f"dept-{secrets.token_hex(4)}"
                    conn.execute(
                        "INSERT INTO departments (id, name, code, description, is_active, hospital_id) VALUES (?, ?, ?, ?, 1, ?)",
                        (dept_id, f"{hosp['name']} General OPD", f"GEN-{secrets.token_hex(3).upper()}", "General clinical department", req.hospital_id),
                    )
                else:
                    dept_id = dept_row["id"]

                bd_id = f"bd-{req.branch_id}-{secrets.token_hex(3)}"
                conn.execute(
                    "INSERT INTO branch_departments (id, branch_id, department_id, floor_location, is_active) VALUES (?, ?, ?, 'Floor 1', 1)",
                    (bd_id, req.branch_id, dept_id),
                )

            assign_id = f"assign-{secrets.token_hex(4)}"
            today_str = datetime.now().strftime("%Y-%m-%d")
            conn.execute(
                """
                INSERT INTO doctor_assignments (
                    id, doctor_id, branch_department_id, speciality_id,
                    consultation_fee, consultation_mode, start_date, is_active, created_at
                ) VALUES (?, ?, ?, ?, ?, 'both', ?, 1, ?)
                """,
                (assign_id, doc_id, bd_id, primary_spec_id, req.consultation_fee, today_str, now_iso)
            )

        # Generate 24h one-time set-password token
        set_pwd_token = f"set_{secrets.token_urlsafe(32)}"
        token_id = f"tok-{secrets.token_hex(6)}"
        expires_at = (datetime.now(timezone.utc) + timedelta(hours=24)).isoformat()
        conn.execute(
            """
            INSERT INTO password_reset_tokens (id, user_id, token, token_type, expires_at, created_at)
            VALUES (?, ?, ?, 'set_password', ?, ?)
            """,
            (token_id, doc_id, set_pwd_token, expires_at, now_iso)
        )

        return {
            "success": True,
            "doctor": {
                "id": doc_id,
                "name": full_name,
                "email": req.email,
                "slug": final_doc_slug,
                "medical_license_number": req.medical_license_number,
                "qualification": req.qualification,
                "experience_years": req.experience_years,
                "consultation_fee": req.consultation_fee
            },
            "set_password_token": set_pwd_token,
            "set_password_link": f"/set-password?token={set_pwd_token}",
            "expires_at": expires_at
        }


class UpdateDoctorRequest(BaseModel):
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    phone: Optional[str] = None
    avatar_url: Optional[str] = None
    qualification: Optional[str] = None
    experience_years: Optional[int] = Field(None, ge=0, le=80)
    bio: Optional[str] = None
    consultation_fee: Optional[float] = Field(None, ge=0)
    medical_license_number: Optional[str] = None
    primary_speciality_id: Optional[str] = None
    speciality_ids: Optional[List[str]] = None
    branch_ids: Optional[List[str]] = None
    hospital_id: Optional[str] = None


@router.put("/{id}")
def update_doctor_profile(
    id: str,
    req: UpdateDoctorRequest,
    user: UserContext = Depends(require_any_role),
):
    """
    Updates a doctor's SQLite profile/clinical attributes, specialities, and branch assignments.
    Default-deny RBAC: super_admin, affiliated hospital_admin, or the doctor themselves.
    """
    with get_db(immediate=True) as conn:
        doc = conn.execute("SELECT * FROM doctors WHERE id = ?", (id,)).fetchone()
        if not doc:
            raise HTTPException(status_code=404, detail="Doctor not found.")

        doc_hosp_ids = _get_doctor_hospital_ids(conn, id)

        target_hospital_id: Optional[str] = req.hospital_id
        if not user.is_super_admin:
            if user.is_hospital_admin:
                if not user.hospital_ids:
                    raise HTTPException(status_code=403, detail="Forbidden: No hospital scope assigned.")
                allowed = doc_hosp_ids & user.hospital_ids
                if not allowed:
                    raise HTTPException(status_code=403, detail="Forbidden: Doctor does not belong to your hospital.")
                if target_hospital_id and target_hospital_id not in user.hospital_ids:
                    raise HTTPException(status_code=403, detail="Forbidden: Cannot manage doctor for another hospital.")
                target_hospital_id = target_hospital_id or next(iter(allowed))
            elif user.is_doctor:
                if user.user_id != id:
                    raise HTTPException(status_code=403, detail="Forbidden: Cannot edit another doctor's profile.")
                if req.branch_ids is not None:
                    raise HTTPException(status_code=403, detail="Forbidden: Only administrators can modify branch assignments.")
                if not target_hospital_id and len(doc_hosp_ids) == 1:
                    target_hospital_id = next(iter(doc_hosp_ids))
            else:
                raise HTTPException(status_code=403, detail="Forbidden: Insufficient role permissions.")
        else:
            if not target_hospital_id and doc_hosp_ids:
                target_hospital_id = next(iter(sorted(doc_hosp_ids)))

        if target_hospital_id and doc_hosp_ids and target_hospital_id not in doc_hosp_ids:
            raise HTTPException(
                status_code=409,
                detail="A doctor can belong to only one hospital and cannot be reassigned or added to another hospital.",
            )

        now_iso = datetime.now(timezone.utc).isoformat()
        profile_updates: Dict[str, Any] = {}
        if req.first_name is not None:
            profile_updates["first_name"] = req.first_name.strip()
        if req.last_name is not None:
            profile_updates["last_name"] = req.last_name.strip()
        if req.phone is not None:
            profile_updates["phone"] = req.phone.strip()
        if req.avatar_url is not None:
            profile_updates["avatar_url"] = req.avatar_url.strip() or None
        if profile_updates:
            profile_updates["updated_at"] = now_iso
            set_p = ", ".join(f"{k} = ?" for k in profile_updates)
            conn.execute(f"UPDATE profiles SET {set_p} WHERE id = ?", list(profile_updates.values()) + [id])

        doc_updates: Dict[str, Any] = {}
        if req.qualification is not None:
            doc_updates["qualification"] = req.qualification.strip()
        if req.experience_years is not None:
            doc_updates["experience_years"] = req.experience_years
        if req.bio is not None:
            doc_updates["bio"] = req.bio.strip()
        if req.consultation_fee is not None:
            doc_updates["consultation_fee"] = req.consultation_fee
        if req.medical_license_number is not None:
            doc_updates["medical_license_number"] = req.medical_license_number.strip()
        if doc_updates:
            set_d = ", ".join(f"{k} = ?" for k in doc_updates)
            conn.execute(f"UPDATE doctors SET {set_d} WHERE id = ?", list(doc_updates.values()) + [id])

        # Multi-speciality update (Rule 2: all specialities must belong to doctor's own hospital; primary must be selected)
        resolved_primary_spec_id: Optional[str] = None
        if req.speciality_ids is not None or req.primary_speciality_id is not None:
            if not target_hospital_id:
                raise HTTPException(
                    status_code=422,
                    detail="Cannot assign specialities: doctor is not affiliated with a hospital.",
                )

            if req.speciality_ids is None and req.primary_speciality_id is not None:
                # Updating primary only: preserve existing active hospital specialities + validate new primary
                existing_active = [
                    r["speciality_id"]
                    for r in conn.execute(
                        """
                        SELECT speciality_id FROM doctor_specialities
                        WHERE doctor_id = ? AND is_active = 1 AND (hospital_id = ? OR hospital_id IS NULL)
                        """,
                        (id, target_hospital_id),
                    ).fetchall()
                ]
                spec_ids_input = list(dict.fromkeys([req.primary_speciality_id, *existing_active]))
                resolved_spec_ids, resolved_primary_spec_id = validate_doctor_specialities_for_hospital(
                    conn,
                    target_hospital_id,
                    spec_ids_input,
                    req.primary_speciality_id,
                    allow_empty=False,
                )
            else:
                resolved_spec_ids, resolved_primary_spec_id = validate_doctor_specialities_for_hospital(
                    conn,
                    target_hospital_id,
                    req.speciality_ids,
                    req.primary_speciality_id,
                    allow_empty=False,
                )

            sync_doctor_specialities_from_doctor(
                conn, id, target_hospital_id, resolved_spec_ids, resolved_primary_spec_id
            )

        # Multi-branch assignment sync within target_hospital_id
        if req.branch_ids is not None:
            branch_ids = list(dict.fromkeys([str(b).strip() for b in req.branch_ids if str(b).strip()]))
            if not branch_ids:
                raise HTTPException(status_code=422, detail="Doctor must be assigned to at least one hospital branch.")

            placeholders_b = ",".join("?" for _ in branch_ids)
            b_rows = conn.execute(
                f"SELECT id, hospital_id, name FROM branches WHERE id IN ({placeholders_b}) AND is_active = 1",
                branch_ids,
            ).fetchall()
            if len(b_rows) != len(branch_ids):
                raise HTTPException(status_code=422, detail="One or more selected branches do not exist or are inactive.")

            branch_hosp_ids = {b["hospital_id"] for b in b_rows}
            if not user.is_super_admin and not branch_hosp_ids.issubset(user.hospital_ids):
                raise HTTPException(status_code=403, detail="Forbidden: Cannot assign doctor to another hospital's branch.")

            if doc_hosp_ids and not branch_hosp_ids.issubset(doc_hosp_ids):
                raise HTTPException(
                    status_code=409,
                    detail="A doctor can belong to only one hospital and cannot be assigned to branches of another hospital.",
                )

            scoped_hosp_id = target_hospital_id or next(iter(branch_hosp_ids))
            if len(branch_hosp_ids) > 1 or scoped_hosp_id not in branch_hosp_ids:
                raise HTTPException(status_code=400, detail="All selected branches must belong to the same hospital.")

            if "hospital_id" in doc.keys() and not doc["hospital_id"]:
                conn.execute("UPDATE doctors SET hospital_id = ? WHERE id = ?", (scoped_hosp_id, id))

            # Determine fallback speciality if none passed in this call
            if not resolved_primary_spec_id:
                existing_spec = conn.execute(
                    """
                    SELECT COALESCE(
                        (SELECT speciality_id FROM doctor_specialities WHERE doctor_id = ? AND is_active = 1 ORDER BY is_primary DESC LIMIT 1),
                        (SELECT da.speciality_id FROM doctor_assignments da
                         JOIN branch_departments bd ON da.branch_department_id = bd.id
                         JOIN branches b ON bd.branch_id = b.id
                         WHERE da.doctor_id = ? AND b.hospital_id = ? AND da.speciality_id IS NOT NULL LIMIT 1)
                    ) AS sid
                    """,
                    (id, id, scoped_hosp_id),
                ).fetchone()
                resolved_primary_spec_id = existing_spec["sid"] if existing_spec else None

            # Existing assignments for this doctor within scoped_hosp_id
            existing_assigns = conn.execute(
                """
                SELECT da.id, bd.branch_id, da.is_active
                FROM doctor_assignments da
                JOIN branch_departments bd ON da.branch_department_id = bd.id
                JOIN branches b ON bd.branch_id = b.id
                WHERE da.doctor_id = ? AND b.hospital_id = ?
                """,
                (id, scoped_hosp_id),
            ).fetchall()

            assign_by_branch: Dict[str, str] = {}
            for ea in existing_assigns:
                bid = ea["branch_id"]
                if bid not in assign_by_branch:
                    assign_by_branch[bid] = ea["id"]
                if bid in branch_ids:
                    conn.execute("UPDATE doctor_assignments SET is_active = 1 WHERE id = ?", (ea["id"],))
                else:
                    conn.execute("UPDATE doctor_assignments SET is_active = 0 WHERE id = ?", (ea["id"],))

            today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
            base_fee = req.consultation_fee if req.consultation_fee is not None else float(doc["consultation_fee"] or 900.0)
            hosp_row = conn.execute("SELECT name, slug FROM hospitals WHERE id = ?", (scoped_hosp_id,)).fetchone()
            hosp_dept_base = (hosp_row["name"] if hosp_row else "Hospital").strip()

            for bid in branch_ids:
                if bid in assign_by_branch:
                    if resolved_primary_spec_id:
                        conn.execute(
                            "UPDATE doctor_assignments SET speciality_id = ? WHERE id = ?",
                            (resolved_primary_spec_id, assign_by_branch[bid]),
                        )
                    continue

                # Ensure branch_department exists for bid
                bd_row = conn.execute(
                    "SELECT id FROM branch_departments WHERE branch_id = ? AND is_active = 1 LIMIT 1",
                    (bid,),
                ).fetchone()
                if bd_row:
                    bd_id = bd_row["id"]
                else:
                    dept_row = conn.execute(
                        "SELECT id FROM departments WHERE hospital_id = ? AND is_active = 1 LIMIT 1",
                        (scoped_hosp_id,),
                    ).fetchone()
                    if dept_row:
                        dept_id = dept_row["id"]
                    else:
                        dept_id = f"dept-{secrets.token_hex(4)}"
                        dept_name = f"{hosp_dept_base} General OPD"
                        dept_code = f"DEPT-{secrets.token_hex(3).upper()}"
                        conn.execute(
                            "INSERT INTO departments (id, name, code, description, is_active, hospital_id) VALUES (?, ?, ?, ?, 1, ?)",
                            (dept_id, dept_name, dept_code, "Outpatient Clinical Services", scoped_hosp_id),
                        )
                    bd_id = f"bd-{bid}-{secrets.token_hex(3)}"
                    conn.execute(
                        "INSERT INTO branch_departments (id, branch_id, department_id, is_active) VALUES (?, ?, ?, 1)",
                        (bd_id, bid, dept_id),
                    )

                new_da_id = f"da-{secrets.token_hex(5)}"
                conn.execute(
                    """
                    INSERT INTO doctor_assignments (
                        id, doctor_id, branch_department_id, speciality_id, consultation_fee,
                        consultation_mode, start_date, is_active, created_at
                    ) VALUES (?, ?, ?, ?, ?, 'in_person', ?, 1, ?)
                    """,
                    (new_da_id, id, bd_id, resolved_primary_spec_id, base_fee, today_str, now_iso),
                )

            # Ensure doctor user_role row exists for this hospital
            has_role = conn.execute(
                "SELECT 1 FROM user_roles WHERE user_id = ? AND role_id = 'doctor' AND hospital_id = ?",
                (id, scoped_hosp_id),
            ).fetchone()
            if not has_role:
                conn.execute(
                    "INSERT OR IGNORE INTO user_roles (id, user_id, role_id, hospital_id, branch_id, granted_at) VALUES (?, ?, 'doctor', ?, ?, ?)",
                    (f"ur-doc-{id}-{scoped_hosp_id}", id, scoped_hosp_id, branch_ids[0], now_iso),
                )

        return {"success": True, "message": "Doctor profile updated successfully.", "doctor_id": id}


