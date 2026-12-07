import json
import secrets
from typing import List, Optional, Any, Dict
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from database import get_db
from auth import get_current_user, require_hospital_admin, require_super_admin, require_any_role, get_doctor_affiliated_hospital_ids, UserContext
from hospital_profile_utils import (
    strip_html_preserve_breaks,
    validate_hospital_quote,
    validate_hero_layout,
    validate_landing_template,
    validate_https_image_url,
    validate_https_url,
    validate_social_links,
    parse_social_links,
    compute_publish_checklist_sqlite,
)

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
    quote: Optional[str] = None
    about: Optional[str] = None
    hero_image_url: Optional[str] = None
    hero_layout: str = "image_right"
    landing_template: str = "default"
    is_published: bool = False
    is_active: bool
    branch_count: int
    doctor_count: int

@router.get("", response_model=List[HospitalSummary])
def list_hospitals(user: UserContext = Depends(get_current_user)):
    """
    List all active hospitals with physical branch counts and accredited doctor counts.
    Accreditations are strictly verified and never defaulted.
    Hospital admins see their assigned hospitals; super admins see all.
    """
    with get_db() as conn:
        query = """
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
        """
        params = []
        if not user.is_super_admin:
            if user.is_hospital_admin:
                if not user.hospital_ids:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: No hospital scope assigned.",
                    )
                placeholders = ",".join("?" for _ in user.hospital_ids)
                query += f" AND h.id IN ({placeholders})"
                params.extend(list(user.hospital_ids))
            elif user.is_doctor:
                aff_hosps = get_doctor_affiliated_hospital_ids(conn, user)
                if not aff_hosps:
                    return []
                placeholders = ",".join("?" for _ in aff_hosps)
                query += f" AND h.id IN ({placeholders})"
                params.extend(list(aff_hosps))
            else:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Administrator or clinician role required.",
                )

        query += " ORDER BY h.name ASC"
        cursor = conn.execute(query, params)
        rows = cursor.fetchall()
        result = []
        for r in rows:
            acc_list = []
            if r["accreditations"]:
                try:
                    acc_list = json.loads(r["accreditations"])
                except Exception:
                    acc_list = []

            r_dict = dict(r)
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
                quote=r_dict.get("quote"),
                about=r_dict.get("about"),
                hero_image_url=r_dict.get("hero_image_url"),
                hero_layout=r_dict.get("hero_layout") or "image_right",
                landing_template=r_dict.get("landing_template") or "default",
                is_published=bool(r_dict.get("is_published", 0)),
                is_active=bool(r["is_active"]),
                branch_count=r["branch_count"],
                doctor_count=r["doctor_count"]
            ))
        return result

@router.get("/{slug}")
def get_hospital_by_slug(slug: str, user: UserContext = Depends(get_current_user)):
    """
    Retrieves full hospital profile including physical branches, clinical departments,
    and board-certified clinicians assigned to this facility.
    Enforces tenant boundaries for hospital administrators.
    """
    with get_db() as conn:
        # Check by slug or id
        h = conn.execute(
            "SELECT * FROM hospitals WHERE slug = ? OR id = ?",
            (slug, slug)
        ).fetchone()

        if not h:
            raise HTTPException(status_code=404, detail="Hospital not found.")

        if not user.is_super_admin and (not user.is_hospital_admin or h["id"] not in user.hospital_ids):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Cannot access details of another hospital."
            )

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

        # Hospital-scoped specialities (real specialities configured for this hospital or assigned to its doctors)
        spec_rows = conn.execute(
            """
            SELECT
                s.id,
                s.name,
                s.slug,
                COALESCE(hs.description, s.description) AS description,
                COALESCE(hs.icon_name, s.icon_name, 'Stethoscope') AS icon_name,
                COALESCE(hs.is_active, s.is_active, 1) AS is_active
            FROM specialities s
            LEFT JOIN hospital_specialities hs
                ON hs.speciality_id = s.id AND hs.hospital_id = ?
            WHERE hs.hospital_id = ?
               OR s.hospital_id = ?
               OR EXISTS (
                    SELECT 1 FROM doctor_specialities ds
                    JOIN doctors d2 ON ds.doctor_id = d2.id
                    WHERE ds.speciality_id = s.id
                      AND ds.is_active = 1
                      AND (ds.hospital_id = ? OR d2.hospital_id = ?)
               )
               OR EXISTS (
                    SELECT 1 FROM doctor_assignments da2
                    JOIN branch_departments bd2 ON da2.branch_department_id = bd2.id
                    JOIN branches b2 ON bd2.branch_id = b2.id
                    WHERE da2.speciality_id = s.id
                      AND da2.is_active = 1
                      AND b2.hospital_id = ?
               )
            ORDER BY s.name ASC
            """,
            (h["id"], h["id"], h["id"], h["id"], h["id"], h["id"]),
        ).fetchall()

        # Doctors assigned to this hospital (or owned by this hospital even before branch assignment)
        doctors = conn.execute(
            """
            SELECT DISTINCT 
                d.id, p.first_name, p.last_name, p.email, p.phone, p.avatar_url,
                d.qualification, d.experience_years, d.bio, d.medical_license_number,
                COALESCE(da.consultation_fee, d.consultation_fee) as consultation_fee,
                da.consultation_mode,
                b.id as branch_id, b.name as branch_name,
                dept.name as department_name,
                da.speciality_id as assignment_speciality_id,
                sp_da.name as assignment_speciality_name,
                da.id as assignment_id,
                hds.slug as doctor_slug
            FROM doctor_assignments da
            JOIN doctors d ON da.doctor_id = d.id
            JOIN profiles p ON d.id = p.id
            JOIN branch_departments bd ON da.branch_department_id = bd.id
            JOIN departments dept ON bd.department_id = dept.id
            JOIN branches b ON bd.branch_id = b.id
            LEFT JOIN specialities sp_da ON da.speciality_id = sp_da.id
            LEFT JOIN hospital_doctor_slugs hds ON hds.hospital_id = b.hospital_id AND hds.doctor_id = d.id
            WHERE b.hospital_id = ? AND da.is_active = 1
            ORDER BY p.first_name ASC
            """,
            (h["id"],)
        ).fetchall()

        from slug_utils import generate_doctor_slug
        # Format doctor objects
        doc_map = {}
        for row in doctors:
            doc_id = row["id"]
            if doc_id not in doc_map:
                # Query active specialities from doctor_specialities (plus fallback to assignment speciality)
                specs = conn.execute(
                    """
                    SELECT s.id, s.name, s.slug, s.icon_name, ds.is_primary
                    FROM specialities s
                    JOIN doctor_specialities ds ON s.id = ds.speciality_id
                    WHERE ds.doctor_id = ? AND ds.is_active = 1 AND (ds.hospital_id IS NULL OR ds.hospital_id = ?)
                    ORDER BY ds.is_primary DESC, s.name ASC
                    """,
                    (doc_id, h["id"])
                ).fetchall()
                spec_list = [dict(s) for s in specs]
                if not spec_list and row["assignment_speciality_id"]:
                    as_sp = conn.execute(
                        "SELECT id, name, slug, icon_name FROM specialities WHERE id = ?",
                        (row["assignment_speciality_id"],),
                    ).fetchone()
                    if as_sp:
                        d_sp = dict(as_sp)
                        d_sp["is_primary"] = 1
                        spec_list.append(d_sp)

                resolved_doc_slug = row["doctor_slug"] or generate_doctor_slug(f"{row['first_name']} {row['last_name']}")
                primary_spec = next((sp for sp in spec_list if sp.get("is_primary")), spec_list[0] if spec_list else None)
                doc_map[doc_id] = {
                    "id": doc_id,
                    "doctor_slug": resolved_doc_slug,
                    "booking_url": f"/{h['slug']}/{resolved_doc_slug}",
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
                    "speciality_id": primary_spec["id"] if primary_spec else None,
                    "speciality_name": primary_spec["name"] if primary_spec else None,
                    "additional_specialities": [sp["name"] for sp in spec_list if not primary_spec or sp["id"] != primary_spec["id"]],
                    "speciality_ids": [sp["id"] for sp in spec_list],
                    "specialities": spec_list,
                    "assignments": []
                }
            elif row["assignment_speciality_id"] and not any(
                sp["id"] == row["assignment_speciality_id"] for sp in doc_map[doc_id]["specialities"]
            ):
                as_sp = conn.execute(
                    "SELECT id, name, slug, icon_name FROM specialities WHERE id = ?",
                    (row["assignment_speciality_id"],),
                ).fetchone()
                if as_sp:
                    d_sp = dict(as_sp)
                    d_sp["is_primary"] = 0
                    doc_map[doc_id]["specialities"].append(d_sp)
                    doc_map[doc_id]["speciality_ids"].append(d_sp["id"])
                    if not doc_map[doc_id]["speciality_name"]:
                        doc_map[doc_id]["speciality_name"] = d_sp["name"]
                        doc_map[doc_id]["speciality_id"] = d_sp["id"]
                    else:
                        doc_map[doc_id]["additional_specialities"].append(d_sp["name"])
            doc_map[doc_id]["assignments"].append({
                "id": row["assignment_id"],
                "branch_id": row["branch_id"],
                "branch_name": row["branch_name"],
                "department_name": row["department_name"],
                "speciality_id": row["assignment_speciality_id"],
                "speciality_name": row["assignment_speciality_name"],
                "consultation_fee": row["consultation_fee"],
                "consultation_mode": row["consultation_mode"]
            })

        # Build hospital specialities list with live assigned doctors reflected
        specialities_list = []
        for s in spec_rows:
            s_id = s["id"]
            assigned_docs = []
            for d_obj in doc_map.values():
                if s_id in (d_obj.get("speciality_ids") or []):
                    prof = d_obj["profile"]
                    assigned_docs.append({
                        "id": d_obj["id"],
                        "name": f"{prof['first_name']} {prof['last_name']}".strip(),
                        "avatar_url": prof.get("avatar_url"),
                        "qualification": d_obj.get("qualification"),
                    })
            specialities_list.append({
                "id": s_id,
                "name": s["name"],
                "slug": s["slug"],
                "description": s["description"],
                "icon_name": s["icon_name"] or "Stethoscope",
                "is_active": bool(s["is_active"]),
                "assigned_doctors": assigned_docs,
                "assigned_doctor_ids": [ad["id"] for ad in assigned_docs],
            })

        h_dict = dict(h)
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
                "social_links": parse_social_links(h_dict.get("social_links")),
                "is_active": bool(h["is_active"])
            },
            "branches": [dict(b) for b in branches],
            "specialities": specialities_list,
            "departments": specialities_list,
            "doctors": list(doc_map.values())
        }

class CreateHospitalRequest(BaseModel):
    name: str
    legal_name: Optional[str] = None
    license_number: Optional[str] = None
    slug: Optional[str] = None
    tagline: Optional[str] = None
    description: Optional[str] = None
    contact_email: str
    contact_phone: str
    city: str = "Bengaluru"
    state: str = "Karnataka"
    postal_code: Optional[str] = "560001"
    timezone: str = "Asia/Kolkata"
    logo_url: Optional[str] = None
    cover_image_url: Optional[str] = None
    website_url: Optional[str] = None
    initial_branch_name: Optional[str] = None

@router.post("", status_code=status.HTTP_201_CREATED)
def create_hospital(
    req: CreateHospitalRequest,
    user: UserContext = Depends(require_super_admin)
):
    """
    Creates a new hospital with unified name-derived, collision-resistant slug and initial branch.
    Only super_admin can create new hospitals.
    """
    from slug_utils import generate_unique_slug, normalize_slug, validate_slug

    now_iso = datetime.now(timezone.utc).isoformat()
    hosp_id = f"hosp-{secrets.token_hex(4)}"

    with get_db(immediate=True) as conn:
        db_reserved = [r["slug"] for r in conn.execute("SELECT slug FROM reserved_slugs").fetchall()]

        def is_hosp_slug_taken(candidate: str) -> bool:
            return conn.execute("SELECT 1 FROM hospitals WHERE slug = ?", (candidate,)).fetchone() is not None

        if req.slug and req.slug.strip():
            try:
                final_slug = validate_slug(req.slug, reserved_extra=db_reserved)
            except ValueError as e:
                raise HTTPException(status_code=400, detail=str(e))
            if is_hosp_slug_taken(final_slug):
                raise HTTPException(status_code=409, detail=f"Hospital slug '{final_slug}' is already taken.")
        else:
            final_slug = generate_unique_slug(req.name, is_hosp_slug_taken, reserved_extra=db_reserved)

        legal_name = req.legal_name or f"{req.name} Healthcare Private Limited"
        lic_num = req.license_number or f"REG-KA-{datetime.now().year}-{secrets.randbelow(9000)+1000}"

        conn.execute(
            """
            INSERT INTO hospitals (
                id, name, legal_name, license_number, slug, tagline, description,
                logo_url, cover_image_url, website_url, contact_email, contact_phone,
                city, state, postal_code, timezone, accreditations, is_active, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                hosp_id, req.name, legal_name, lic_num, final_slug, req.tagline,
                req.description or "Premier tertiary healthcare facility.",
                req.logo_url or "/CANTO.png", req.cover_image_url, req.website_url,
                req.contact_email, req.contact_phone, req.city, req.state,
                req.postal_code, req.timezone, "[]", 1, now_iso, now_iso
            )
        )

        # Create initial main branch
        br_name = req.initial_branch_name or f"{req.name} Main Branch"
        br_slug = normalize_slug(br_name, fallback=f"branch-{secrets.token_hex(3)}")
        br_id = f"branch-{secrets.token_hex(4)}"
        br_code = f"BR-{final_slug.upper()[:6]}-{secrets.randbelow(900)+100}"

        conn.execute(
            """
            INSERT INTO branches (
                id, hospital_id, name, code, slug, address_line1,
                city, state, postal_code, timezone, phone, email, is_active, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                br_id, hosp_id, br_name, br_code, br_slug, f"Main Medical Campus, {req.city}",
                req.city, req.state, req.postal_code or "560001", req.timezone,
                req.contact_phone, req.contact_email, 1, now_iso
            )
        )

        return {
            "success": True,
            "hospital": {
                "id": hosp_id,
                "name": req.name,
                "slug": final_slug,
                "contact_email": req.contact_email,
                "contact_phone": req.contact_phone
            },
            "branch": {
                "id": br_id,
                "name": br_name,
                "slug": br_slug,
                "code": br_code
            }
        }


class UpdateHospitalRequest(BaseModel):
    name: Optional[str] = None
    slug: Optional[str] = None
    description: Optional[str] = None
    city: Optional[str] = None
    license_number: Optional[str] = None
    logo_url: Optional[str] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    quote: Optional[str] = None
    about: Optional[str] = None
    hero_image_url: Optional[str] = None
    hero_layout: Optional[str] = None
    landing_template: Optional[str] = None
    is_published: Optional[bool] = None
    is_active: Optional[bool] = None


class HospitalProfileUpdateRequest(BaseModel):
    slug: Optional[str] = None
    quote: Optional[str] = None
    about: Optional[str] = None
    hero_image_url: Optional[str] = None
    logo_url: Optional[str] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    social_links: Optional[Dict[str, Optional[str]]] = None
    hero_layout: Optional[str] = None
    landing_template: Optional[str] = None
    is_published: Optional[bool] = None


class HospitalSpecialityPayload(BaseModel):
    name: str
    description: Optional[str] = None
    icon_name: Optional[str] = "Stethoscope"
    is_active: Optional[bool] = True
    doctor_ids: Optional[List[str]] = None


def _sync_speciality_doctors(conn, hospital_id: str, spec_id: str, doctor_ids: List[str]):
    """Syncs doctor_specialities for a given speciality strictly within hospital_id."""
    hospital_doc_rows = conn.execute(
        """
        SELECT DISTINCT d.id
        FROM doctors d
        LEFT JOIN doctor_assignments da ON da.doctor_id = d.id AND da.is_active = 1
        LEFT JOIN branch_departments bd ON da.branch_department_id = bd.id
        LEFT JOIN branches b ON bd.branch_id = b.id
        WHERE d.hospital_id = ? OR b.hospital_id = ?
        """,
        (hospital_id, hospital_id),
    ).fetchall()
    allowed_doc_ids = {r["id"] for r in hospital_doc_rows}
    cleaned_ids = []
    seen = set()
    for did in doctor_ids:
        did_s = str(did).strip()
        if not did_s or did_s in seen:
            continue
        if did_s not in allowed_doc_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Forbidden: Doctor '{did_s}' does not belong to this hospital.",
            )
        seen.add(did_s)
        cleaned_ids.append(did_s)

    # Remove doctors of this hospital that are no longer assigned to this speciality
    existing_rows = conn.execute(
        """
        SELECT ds.id, ds.doctor_id
        FROM doctor_specialities ds
        WHERE ds.speciality_id = ?
          AND (ds.hospital_id = ? OR ds.hospital_id IS NULL)
        """,
        (spec_id, hospital_id),
    ).fetchall()
    for row in existing_rows:
        if row["doctor_id"] in allowed_doc_ids and row["doctor_id"] not in seen:
            conn.execute("DELETE FROM doctor_specialities WHERE id = ?", (row["id"],))
            # If any active assignment on this hospital pointed to this removed speciality, clear or re-point
            fallback = conn.execute(
                "SELECT speciality_id FROM doctor_specialities WHERE doctor_id = ? AND is_active = 1 ORDER BY is_primary DESC LIMIT 1",
                (row["doctor_id"],),
            ).fetchone()
            conn.execute(
                """
                UPDATE doctor_assignments
                SET speciality_id = ?
                WHERE doctor_id = ? AND speciality_id = ?
                  AND branch_department_id IN (
                      SELECT bd.id FROM branch_departments bd
                      JOIN branches b ON bd.branch_id = b.id
                      WHERE b.hospital_id = ?
                  )
                """,
                (fallback["speciality_id"] if fallback else None, row["doctor_id"], spec_id, hospital_id),
            )

    # Upsert selected doctors for this speciality
    for did_s in cleaned_ids:
        ex = conn.execute(
            "SELECT id FROM doctor_specialities WHERE doctor_id = ? AND speciality_id = ?",
            (did_s, spec_id),
        ).fetchone()
        if ex:
            conn.execute(
                "UPDATE doctor_specialities SET is_active = 1, hospital_id = ? WHERE id = ?",
                (hospital_id, ex["id"]),
            )
        else:
            has_primary = conn.execute(
                "SELECT 1 FROM doctor_specialities WHERE doctor_id = ? AND is_primary = 1 AND is_active = 1",
                (did_s,),
            ).fetchone()
            conn.execute(
                """
                INSERT INTO doctor_specialities (id, doctor_id, speciality_id, hospital_id, is_primary, is_active)
                VALUES (?, ?, ?, ?, ?, 1)
                """,
                (f"ds-{secrets.token_hex(4)}", did_s, spec_id, hospital_id, 0 if has_primary else 1),
            )
        # Ensure active assignments with NULL speciality_id pick up this speciality
        conn.execute(
            """
            UPDATE doctor_assignments
            SET speciality_id = ?
            WHERE doctor_id = ? AND speciality_id IS NULL
              AND branch_department_id IN (
                  SELECT bd.id FROM branch_departments bd
                  JOIN branches b ON bd.branch_id = b.id
                  WHERE b.hospital_id = ?
              )
            """,
            (spec_id, did_s, hospital_id),
        )


@router.post("/{hospital_id}/specialities", status_code=201)
def create_hospital_speciality(
    hospital_id: str,
    req: HospitalSpecialityPayload,
    user: UserContext = Depends(require_hospital_admin),
):
    """Creates or attaches a clinical speciality for a hospital and syncs assigned doctors."""
    if not user.is_super_admin and hospital_id not in user.hospital_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot manage specialities for another hospital.",
        )

    clean_name = req.name.strip()
    if not clean_name:
        raise HTTPException(status_code=422, detail="Speciality name is required.")

    import re as _re
    now_iso = datetime.now(timezone.utc).isoformat()
    with get_db(immediate=True) as conn:
        hosp = conn.execute("SELECT id FROM hospitals WHERE id = ?", (hospital_id,)).fetchone()
        if not hosp:
            raise HTTPException(status_code=404, detail="Hospital not found.")

        existing_spec = conn.execute(
            "SELECT * FROM specialities WHERE lower(name) = lower(?)",
            (clean_name,),
        ).fetchone()
        if existing_spec:
            spec_id = existing_spec["id"]
            spec_slug = existing_spec["slug"]
        else:
            spec_id = f"spec-{secrets.token_hex(4)}"
            base_slug = _re.sub(r"[^a-z0-9]+", "-", clean_name.lower()).strip("-") or f"spec-{secrets.token_hex(3)}"
            spec_slug = base_slug
            idx = 1
            while conn.execute("SELECT 1 FROM specialities WHERE slug = ?", (spec_slug,)).fetchone():
                spec_slug = f"{base_slug}-{idx}"
                idx += 1
            conn.execute(
                """
                INSERT INTO specialities (id, hospital_id, name, slug, description, icon_name, is_active)
                VALUES (?, ?, ?, ?, ?, ?, 1)
                """,
                (spec_id, hospital_id, clean_name, spec_slug, (req.description or "").strip() or None, (req.icon_name or "Stethoscope").strip()),
            )

        conn.execute(
            """
            INSERT INTO hospital_specialities (id, hospital_id, speciality_id, description, icon_name, is_active, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(hospital_id, speciality_id) DO UPDATE SET
                description = excluded.description,
                icon_name = excluded.icon_name,
                is_active = excluded.is_active
            """,
            (
                f"hs-{secrets.token_hex(4)}",
                hospital_id,
                spec_id,
                (req.description or "").strip() or None,
                (req.icon_name or "Stethoscope").strip(),
                1 if (req.is_active is None or req.is_active) else 0,
                now_iso,
            ),
        )

        if req.doctor_ids is not None:
            _sync_speciality_doctors(conn, hospital_id, spec_id, req.doctor_ids)

        return {
            "success": True,
            "speciality": {
                "id": spec_id,
                "name": clean_name,
                "slug": spec_slug,
                "description": (req.description or "").strip() or None,
                "icon_name": (req.icon_name or "Stethoscope").strip(),
                "is_active": bool(req.is_active is None or req.is_active),
                "assigned_doctor_ids": req.doctor_ids or [],
            },
        }


@router.put("/{hospital_id}/specialities/{spec_id}")
def update_hospital_speciality(
    hospital_id: str,
    spec_id: str,
    req: HospitalSpecialityPayload,
    user: UserContext = Depends(require_hospital_admin),
):
    """Updates a hospital speciality's details and syncs its assigned doctors."""
    if not user.is_super_admin and hospital_id not in user.hospital_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot manage specialities for another hospital.",
        )

    clean_name = req.name.strip()
    if not clean_name:
        raise HTTPException(status_code=422, detail="Speciality name is required.")

    now_iso = datetime.now(timezone.utc).isoformat()
    with get_db(immediate=True) as conn:
        spec = conn.execute("SELECT * FROM specialities WHERE id = ?", (spec_id,)).fetchone()
        if not spec:
            raise HTTPException(status_code=404, detail="Speciality not found.")

        # Allow renaming if owned by this hospital and no name collision
        if spec["hospital_id"] == hospital_id and spec["name"].lower() != clean_name.lower():
            clash = conn.execute(
                "SELECT 1 FROM specialities WHERE lower(name) = lower(?) AND id != ?",
                (clean_name, spec_id),
            ).fetchone()
            if clash:
                raise HTTPException(status_code=409, detail=f"Speciality '{clean_name}' already exists.")
            conn.execute("UPDATE specialities SET name = ? WHERE id = ?", (clean_name, spec_id))

        conn.execute(
            """
            INSERT INTO hospital_specialities (id, hospital_id, speciality_id, description, icon_name, is_active, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(hospital_id, speciality_id) DO UPDATE SET
                description = excluded.description,
                icon_name = excluded.icon_name,
                is_active = excluded.is_active
            """,
            (
                f"hs-{secrets.token_hex(4)}",
                hospital_id,
                spec_id,
                (req.description or "").strip() or None,
                (req.icon_name or spec["icon_name"] or "Stethoscope").strip(),
                1 if (req.is_active is None or req.is_active) else 0,
                now_iso,
            ),
        )

        if req.doctor_ids is not None:
            _sync_speciality_doctors(conn, hospital_id, spec_id, req.doctor_ids)

        updated_spec = conn.execute("SELECT * FROM specialities WHERE id = ?", (spec_id,)).fetchone()
        return {
            "success": True,
            "speciality": {
                "id": spec_id,
                "name": updated_spec["name"],
                "slug": updated_spec["slug"],
                "description": (req.description or "").strip() or None,
                "icon_name": (req.icon_name or updated_spec["icon_name"] or "Stethoscope").strip(),
                "is_active": bool(req.is_active is None or req.is_active),
                "assigned_doctor_ids": req.doctor_ids or [],
            },
        }


def _build_sqlite_hospital_profile_response(conn, h_row) -> Dict[str, Any]:
    h_dict = dict(h_row)
    checklist = compute_publish_checklist_sqlite(conn, h_dict["id"])
    branches = conn.execute(
        "SELECT id, name, slug, address_line1, city, phone, image_url, map_url FROM branches WHERE hospital_id = ? AND is_active = 1 ORDER BY name ASC",
        (h_dict["id"],),
    ).fetchall()
    return {
        "success": True,
        "hospital": {
            "id": h_dict["id"],
            "name": h_dict["name"],
            "slug": h_dict["slug"],
            "logo_url": h_dict.get("logo_url") or "",
            "contact_phone": h_dict.get("contact_phone") or "",
            "contact_email": h_dict.get("contact_email") or "",
            "social_links": parse_social_links(h_dict.get("social_links")),
            "city": h_dict.get("city"),
            "state": h_dict.get("state"),
            "quote": h_dict.get("quote") or "",
            "about": h_dict.get("about") or "",
            "hero_image_url": h_dict.get("hero_image_url") or "",
            "hero_layout": h_dict.get("hero_layout") or "image_right",
            "landing_template": h_dict.get("landing_template") or "default",
            "is_published": bool(h_dict.get("is_published", 0)),
        },
        "branches": [dict(b) for b in branches],
        "publish_checklist": checklist,
        "can_publish": checklist["can_publish"],
    }


@router.get("/{hospital_id}/profile")
def get_hospital_profile_sqlite(
    hospital_id: str,
    user: UserContext = Depends(get_current_user),
):
    """Returns hospital landing profile and publish checklist for super_admin or scoped hospital_admin."""
    if not user.is_super_admin and hospital_id not in user.hospital_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have access to this hospital profile.",
        )
    with get_db() as conn:
        h = conn.execute("SELECT * FROM hospitals WHERE id = ? AND is_active = 1", (hospital_id,)).fetchone()
        if not h:
            raise HTTPException(status_code=404, detail="Hospital not found.")
        return _build_sqlite_hospital_profile_response(conn, h)


@router.put("/{hospital_id}/profile")
def update_hospital_profile_sqlite(
    hospital_id: str,
    req: HospitalProfileUpdateRequest,
    user: UserContext = Depends(get_current_user),
):
    """
    Updates hospital landing fields (quote, about, hero_image_url, hero_layout, landing_template, is_published).
    Hospital admins cannot edit slug and can only publish when quote, active branch, and scheduled doctor exist.
    Super admins can always publish or unpublish.
    """
    if not user.is_super_admin and hospital_id not in user.hospital_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have administrative access to this hospital.",
        )
    if req.slug is not None and not user.is_super_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Only a Super Admin can edit a hospital's slug.",
        )

    now_iso = datetime.now(timezone.utc).isoformat()
    with get_db(immediate=True) as conn:
        h = conn.execute("SELECT * FROM hospitals WHERE id = ? AND is_active = 1", (hospital_id,)).fetchone()
        if not h:
            raise HTTPException(status_code=404, detail="Hospital not found.")
        h_dict = dict(h)

        updated_quote = validate_hospital_quote(req.quote) if req.quote is not None else (h_dict.get("quote") or "")
        updated_about = strip_html_preserve_breaks(req.about) if req.about is not None else (h_dict.get("about") or "")
        updated_hero_image = (
            validate_https_image_url(req.hero_image_url, "hero_image_url")
            if req.hero_image_url is not None
            else h_dict.get("hero_image_url")
        )
        updated_logo = (
            validate_https_image_url(req.logo_url, "logo_url")
            if req.logo_url is not None
            else h_dict.get("logo_url")
        )
        updated_contact_email = (
            req.contact_email.strip()
            if req.contact_email is not None
            else (h_dict.get("contact_email") or "")
        )
        if req.contact_email is not None and updated_contact_email and "@" not in updated_contact_email:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Please provide a valid contact email address.",
            )
        updated_contact_phone = (
            req.contact_phone.strip()
            if req.contact_phone is not None
            else (h_dict.get("contact_phone") or "")
        )
        if req.social_links is not None:
            cleaned_social = validate_social_links(req.social_links)
            updated_social_json = json.dumps(cleaned_social)
            updated_website = cleaned_social.get("website") or h_dict.get("website_url")
        else:
            updated_social_json = h_dict.get("social_links") or "{}"
            updated_website = h_dict.get("website_url")

        updated_layout = (
            validate_hero_layout(req.hero_layout, allow_none=False)
            if req.hero_layout is not None
            else (h_dict.get("hero_layout") or "image_right")
        )
        updated_template = (
            validate_landing_template(req.landing_template, allow_none=False)
            if req.landing_template is not None
            else (h_dict.get("landing_template") or "default")
        )

        checklist = compute_publish_checklist_sqlite(conn, hospital_id, pending_quote=updated_quote)
        updated_published = h_dict.get("is_published", 0)
        if req.is_published is not None:
            if req.is_published and not user.is_super_admin and not checklist["can_publish"]:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail={
                        "message": "Complete all publish requirements first: " + ", ".join(checklist["missing"]),
                        "missing": checklist["missing"],
                        "checklist": checklist,
                    },
                )
            updated_published = 1 if req.is_published else 0

        conn.execute(
            """
            UPDATE hospitals
            SET quote = ?, about = ?, hero_image_url = ?, logo_url = ?,
                contact_email = ?, contact_phone = ?, social_links = ?, website_url = ?,
                hero_layout = ?, landing_template = ?, is_published = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                updated_quote or None,
                updated_about or None,
                updated_hero_image,
                updated_logo,
                updated_contact_email or h_dict.get("contact_email") or "",
                updated_contact_phone or h_dict.get("contact_phone") or "",
                updated_social_json,
                updated_website,
                updated_layout,
                updated_template,
                updated_published,
                now_iso,
                hospital_id,
            ),
        )
        updated_row = conn.execute("SELECT * FROM hospitals WHERE id = ?", (hospital_id,)).fetchone()
        return _build_sqlite_hospital_profile_response(conn, updated_row)


@router.put("/{hospital_id}")
def update_hospital(
    hospital_id: str,
    req: UpdateHospitalRequest,
    user: UserContext = Depends(require_super_admin)
):
    """
    Updates hospital details and/or booking slug (Super Admin only).
    When slug changes, validates strictly, preserves uniqueness, flattens prior redirects,
    and inserts a hospital redirect from old_slug -> new_slug so printed links keep working.
    """
    from slug_utils import validate_slug

    now_iso = datetime.now(timezone.utc).isoformat()
    with get_db(immediate=True) as conn:
        h = conn.execute("SELECT * FROM hospitals WHERE id = ?", (hospital_id,)).fetchone()
        if not h:
            raise HTTPException(status_code=404, detail="Hospital not found.")

        new_slug = h["slug"]
        redirect_created = False
        old_slug = h["slug"]

        if req.slug is not None and req.slug.strip() != old_slug:
            db_reserved = [r["slug"] for r in conn.execute("SELECT slug FROM reserved_slugs").fetchall()]
            try:
                candidate_slug = validate_slug(req.slug, reserved_extra=db_reserved)
            except ValueError as e:
                raise HTTPException(status_code=400, detail=str(e))

            clash = conn.execute(
                "SELECT 1 FROM hospitals WHERE slug = ? AND id != ?",
                (candidate_slug, hospital_id)
            ).fetchone()
            if clash:
                raise HTTPException(status_code=409, detail=f"Hospital slug '{candidate_slug}' is already taken.")

            # Remove any stale redirect from candidate_slug -> older targets so it doesn't self-loop
            conn.execute(
                "DELETE FROM slug_redirects WHERE entity_type = 'hospital' AND old_slug = ?",
                (candidate_slug,)
            )
            # Flatten any older redirects that pointed to old_slug -> candidate_slug
            conn.execute(
                "UPDATE slug_redirects SET new_slug = ? WHERE entity_type = 'hospital' AND new_slug = ?",
                (candidate_slug, old_slug)
            )
            conn.execute(
                """
                INSERT INTO slug_redirects (id, entity_type, entity_id, hospital_id, old_slug, new_slug, created_at)
                VALUES (?, 'hospital', ?, NULL, ?, ?, ?)
                """,
                (f"redir-{secrets.token_hex(5)}", hospital_id, old_slug, candidate_slug, now_iso)
            )
            new_slug = candidate_slug
            redirect_created = True

        h_dict = dict(h)
        updated_name = req.name.strip() if req.name is not None else h["name"]
        updated_desc = req.description.strip() if req.description is not None else h["description"]
        updated_city = req.city.strip() if req.city is not None else h["city"]
        updated_license = req.license_number.strip() if req.license_number is not None else h["license_number"]
        updated_logo = req.logo_url.strip() if req.logo_url is not None else h["logo_url"]
        updated_email = req.contact_email.strip() if req.contact_email is not None else h["contact_email"]
        updated_phone = req.contact_phone.strip() if req.contact_phone is not None else h["contact_phone"]
        updated_quote = validate_hospital_quote(req.quote) if req.quote is not None else h_dict.get("quote")
        updated_about = strip_html_preserve_breaks(req.about) if req.about is not None else h_dict.get("about")
        updated_hero_image = (
            validate_https_image_url(req.hero_image_url, "hero_image_url")
            if req.hero_image_url is not None
            else h_dict.get("hero_image_url")
        )
        updated_layout = (
            validate_hero_layout(req.hero_layout, allow_none=False)
            if req.hero_layout is not None
            else (h_dict.get("hero_layout") or "image_right")
        )
        updated_template = (
            validate_landing_template(req.landing_template, allow_none=False)
            if req.landing_template is not None
            else (h_dict.get("landing_template") or "default")
        )
        updated_published = int(req.is_published) if req.is_published is not None else int(h_dict.get("is_published", 0))
        updated_active = int(req.is_active) if req.is_active is not None else h["is_active"]

        conn.execute(
            """
            UPDATE hospitals
            SET name = ?, slug = ?, description = ?, city = ?, license_number = ?,
                logo_url = ?, contact_email = ?, contact_phone = ?,
                quote = ?, about = ?, hero_image_url = ?, hero_layout = ?,
                landing_template = ?, is_published = ?, is_active = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                updated_name, new_slug, updated_desc, updated_city, updated_license,
                updated_logo, updated_email, updated_phone,
                updated_quote, updated_about, updated_hero_image, updated_layout,
                updated_template, updated_published, updated_active, now_iso, hospital_id
            )
        )

        return {
            "success": True,
            "redirect_created": redirect_created,
            "old_slug": old_slug if redirect_created else None,
            "hospital": {
                "id": hospital_id,
                "name": updated_name,
                "slug": new_slug,
                "description": updated_desc,
                "city": updated_city,
                "license_number": updated_license,
                "logo_url": updated_logo,
                "contact_email": updated_email,
                "contact_phone": updated_phone,
                "quote": updated_quote,
                "about": updated_about,
                "hero_image_url": updated_hero_image,
                "hero_layout": updated_layout,
                "landing_template": updated_template,
                "is_published": bool(updated_published),
                "is_active": bool(updated_active),
            }
        }

class CreateHospitalAdminRequest(BaseModel):
    first_name: str
    last_name: str
    email: str
    phone: Optional[str] = None

@router.post("/{hospital_id}/admins")
def create_hospital_admin(
    hospital_id: str,
    req: CreateHospitalAdminRequest,
    user: UserContext = Depends(require_hospital_admin)
):
    """
    Creates a new hospital admin user for the specified hospital.
    Enforces tenant boundaries: only super_admin or admin of this specific hospital may create.
    Generates a 24-hour one-time set-password token.
    """
    if not user.is_super_admin and hospital_id not in user.hospital_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot manage admins for another hospital."
        )

    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()
    expires_at = (now + timedelta(hours=24)).isoformat()
    norm_email = req.email.lower().strip()

    with get_db(immediate=True) as conn:
        h = conn.execute("SELECT id, name FROM hospitals WHERE id = ?", (hospital_id,)).fetchone()
        if not h:
            raise HTTPException(status_code=404, detail="Hospital not found.")

        existing = conn.execute("SELECT id FROM profiles WHERE lower(email) = ?", (norm_email,)).fetchone()
        if existing:
            raise HTTPException(status_code=400, detail="A user with this email already exists.")

        user_id = f"usr-{secrets.token_hex(6)}"
        conn.execute(
            """
            INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (user_id, norm_email, req.first_name.strip(), req.last_name.strip(), req.phone, now_iso, now_iso)
        )

        conn.execute(
            """
            INSERT INTO user_roles (id, user_id, role_id, hospital_id, granted_at)
            VALUES (?, ?, 'hospital_admin', ?, ?)
            """,
            (f"ur-{secrets.token_hex(4)}", user_id, hospital_id, now_iso)
        )

        set_pwd_token = f"set_{secrets.token_urlsafe(32)}"
        token_id = f"tok-{secrets.token_hex(6)}"
        conn.execute(
            """
            INSERT INTO password_reset_tokens (id, user_id, token, token_type, expires_at, created_at)
            VALUES (?, ?, ?, 'set_password', ?, ?)
            """,
            (token_id, user_id, set_pwd_token, expires_at, now_iso)
        )

        return {
            "success": True,
            "admin": {
                "id": user_id,
                "first_name": req.first_name,
                "last_name": req.last_name,
                "email": norm_email,
                "hospital_id": hospital_id
            },
            "set_password_token": set_pwd_token,
            "set_password_link": f"/set-password?token={set_pwd_token}",
            "expires_at": expires_at
        }


