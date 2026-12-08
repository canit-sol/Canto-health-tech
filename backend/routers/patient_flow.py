"""
CANTO Health Tech — Patient-Facing Slug-Based Booking Flow Router
Features:
- Dynamic Slug Resolution (Hospital & Doctor Slugs with Reserved Words & 301 Redirects)
- Scoped Hierarchical Flow: Hospital -> Branch -> Speciality -> Doctors -> Slot Booking
- Server-Side Slot Generation (from schedule_rules minus appointments minus leaves in branch timezone)
- Accountless Patient Booking (stores name, phone, notes directly on appointment)
- CRM Contact/Lead Upsert on Booking (No OTP, No Login)
- Double-Booking Protection with DB Immediate Transaction & Partial Unique Index
- Silent IP Rate Limiting on POST /book
"""

import os
import re
import json
import html
import uuid
import time
from datetime import datetime, date, timedelta, timezone
from zoneinfo import ZoneInfo
from typing import Optional, Dict, List, Any
from fastapi import APIRouter, HTTPException, Request, Response, status, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from backend.database import get_db
from backend.auth import get_client_ip, require_super_admin, UserContext
from hospital_profile_utils import build_coming_soon_payload, parse_social_links
from speciality_sync import get_branch_active_specialities

router = APIRouter(prefix="/api/catalyst/public/flow", tags=["Patient Flow"])

def check_ip_rate_limit(client_ip: str):
    from auth import check_rate_limit
    if not check_rate_limit(f"booking_{client_ip}", max_requests=10, window_seconds=300):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many booking requests from this network. Please wait a few moments before trying again."
        )

def reset_booking_rate_limits():
    from auth import reset_rate_limit_stores
    reset_rate_limit_stores()


# ==============================================================================
# 1. RESOLVE SLUG ENDPOINT (Dynamic Route Classification for Frontend)
# ==============================================================================

def _is_reserved_slug(conn, slug: str) -> bool:
    return conn.execute("SELECT 1 FROM reserved_slugs WHERE slug = ?", (slug,)).fetchone() is not None


def _resolve_hospital_or_redirect(conn, hospital_slug: str):
    """Returns (hospital_row, redirect_new_slug)."""
    h = conn.execute("SELECT * FROM hospitals WHERE slug = ? AND is_active = 1", (hospital_slug,)).fetchone()
    if h:
        return h, None
    redir = conn.execute(
        "SELECT new_slug FROM slug_redirects WHERE entity_type = 'hospital' AND old_slug = ? ORDER BY created_at DESC LIMIT 1",
        (hospital_slug,),
    ).fetchone()
    return None, (redir["new_slug"] if redir else None)


def _coming_soon_for_row(h_row, extra: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    return build_coming_soon_payload(dict(h_row), extra=extra)


@router.get("/resolve/{path:path}")
def resolve_slug_route(path: str):
    """
    Tells frontend router whether a path is a hospital landing, hospital booking flow,
    doctor profile, doctor booking flow, redirect, coming-soon, reserved word, or 404.
    """
    clean_path = path.strip("/").lower()
    segments = [s for s in clean_path.split("/") if s]

    if not segments:
        return {"type": "home"}

    with get_db() as conn:
        if len(segments) > 3:
            return {"type": "404", "message": "Invalid route path"}

        hosp_slug = segments[0]
        if _is_reserved_slug(conn, hosp_slug):
            return {"type": "reserved", "slug": hosp_slug}

        # Case 1: /<hospital-slug>
        if len(segments) == 1:
            h, redir_slug = _resolve_hospital_or_redirect(conn, hosp_slug)
            if redir_slug:
                return {
                    "type": "redirect",
                    "entity_type": "hospital",
                    "old_slug": hosp_slug,
                    "new_slug": redir_slug,
                    "redirect_to": f"/{redir_slug}",
                }
            if not h:
                return {"type": "404", "message": f"Hospital '{hosp_slug}' not found."}
            if not bool(h["is_published"]):
                return {
                    "type": "coming_soon",
                    "intended_type": "hospital",
                    **_coming_soon_for_row(h),
                    "hospital_id": h["id"],
                    "hospital_slug": h["slug"],
                    "name": h["name"],
                }
            b_count = conn.execute(
                "SELECT COUNT(*) FROM branches WHERE hospital_id = ? AND is_active = 1",
                (h["id"],),
            ).fetchone()[0]
            return {
                "type": "hospital",
                "hospital_id": h["id"],
                "hospital_slug": h["slug"],
                "name": h["name"],
                "branches_count": b_count,
                "coming_soon": False,
                "is_published": True,
            }

        # Case 2: /<hospital-slug>/book  OR  /<hospital-slug>/<doctor-slug>
        if len(segments) == 2:
            second = segments[1]
            is_book_action = second == "book"
            if not is_book_action and _is_reserved_slug(conn, second):
                return {"type": "reserved", "slug": second}

            h, redir_h_slug = _resolve_hospital_or_redirect(conn, hosp_slug)
            if redir_h_slug:
                return {
                    "type": "redirect",
                    "entity_type": "hospital",
                    "old_slug": hosp_slug,
                    "new_slug": redir_h_slug,
                    "redirect_to": f"/{redir_h_slug}/{second}",
                }
            if not h:
                return {"type": "404", "message": f"Hospital '{hosp_slug}' not found."}

            if not bool(h["is_published"]):
                return {
                    "type": "coming_soon",
                    "intended_type": "hospital_book" if is_book_action else "doctor",
                    **_coming_soon_for_row(h),
                    "hospital_id": h["id"],
                    "hospital_slug": h["slug"],
                    "name": h["name"],
                }

            if is_book_action:
                b_count = conn.execute(
                    "SELECT COUNT(*) FROM branches WHERE hospital_id = ? AND is_active = 1",
                    (h["id"],),
                ).fetchone()[0]
                return {
                    "type": "hospital_book",
                    "hospital_id": h["id"],
                    "hospital_slug": h["slug"],
                    "name": h["name"],
                    "branches_count": b_count,
                    "coming_soon": False,
                    "is_published": True,
                }

            hds = conn.execute(
                "SELECT * FROM hospital_doctor_slugs WHERE hospital_id = ? AND slug = ?",
                (h["id"], second),
            ).fetchone()
            if hds:
                return {
                    "type": "doctor",
                    "hospital_id": h["id"],
                    "hospital_slug": h["slug"],
                    "doctor_id": hds["doctor_id"],
                    "doctor_slug": hds["slug"],
                    "coming_soon": False,
                    "is_published": True,
                }

            redir_d = conn.execute(
                """
                SELECT new_slug FROM slug_redirects
                WHERE entity_type = 'doctor' AND hospital_id = ? AND old_slug = ?
                ORDER BY created_at DESC LIMIT 1
                """,
                (h["id"], second),
            ).fetchone()
            if redir_d:
                return {
                    "type": "redirect",
                    "entity_type": "doctor",
                    "old_slug": second,
                    "new_slug": redir_d["new_slug"],
                    "redirect_to": f"/{h['slug']}/{redir_d['new_slug']}",
                }

            return {"type": "404", "message": f"Doctor '{second}' not found at {h['name']}."}

        # Case 3: /<hospital-slug>/<doctor-slug>/book
        doc_slug, action = segments[1], segments[2]
        if action != "book":
            return {"type": "404", "message": "Invalid route path"}
        if _is_reserved_slug(conn, doc_slug):
            return {"type": "reserved", "slug": doc_slug}

        h, redir_h_slug = _resolve_hospital_or_redirect(conn, hosp_slug)
        if redir_h_slug:
            return {
                "type": "redirect",
                "entity_type": "hospital",
                "old_slug": hosp_slug,
                "new_slug": redir_h_slug,
                "redirect_to": f"/{redir_h_slug}/{doc_slug}/book",
            }
        if not h:
            return {"type": "404", "message": f"Hospital '{hosp_slug}' not found."}

        if not bool(h["is_published"]):
            return {
                "type": "coming_soon",
                "intended_type": "doctor_book",
                **_coming_soon_for_row(h),
                "hospital_id": h["id"],
                "hospital_slug": h["slug"],
                "name": h["name"],
            }

        hds = conn.execute(
            "SELECT * FROM hospital_doctor_slugs WHERE hospital_id = ? AND slug = ?",
            (h["id"], doc_slug),
        ).fetchone()
        if hds:
            return {
                "type": "doctor_book",
                "hospital_id": h["id"],
                "hospital_slug": h["slug"],
                "doctor_id": hds["doctor_id"],
                "doctor_slug": hds["slug"],
                "coming_soon": False,
                "is_published": True,
            }

        redir_d = conn.execute(
            """
            SELECT new_slug FROM slug_redirects
            WHERE entity_type = 'doctor' AND hospital_id = ? AND old_slug = ?
            ORDER BY created_at DESC LIMIT 1
            """,
            (h["id"], doc_slug),
        ).fetchone()
        if redir_d:
            return {
                "type": "redirect",
                "entity_type": "doctor",
                "old_slug": doc_slug,
                "new_slug": redir_d["new_slug"],
                "redirect_to": f"/{h['slug']}/{redir_d['new_slug']}/book",
            }

        return {"type": "404", "message": f"Doctor '{doc_slug}' not found at {h['name']}."}


class UpdateSlugRequest(BaseModel):
    entity_type: str = Field(..., description="'hospital' or 'doctor'")
    entity_id: str = Field(..., description="Hospital ID or Doctor ID")
    hospital_id: Optional[str] = Field(None, description="Hospital ID (required if entity_type is doctor)")
    new_slug: str = Field(..., description="Target new slug")


@router.post("/admin/update-slug")
def update_slug_with_redirect(
    req: UpdateSlugRequest,
    user: UserContext = Depends(require_super_admin)
):
    """
    Updates an entity's slug, recording the redirect and flattening any existing historical redirects
    so they all point directly to the newest slug without chains.
    """
    from slug_utils import validate_slug
    now = datetime.now(timezone.utc).isoformat()

    with get_db(immediate=True) as conn:
        db_reserved = [r["slug"] for r in conn.execute("SELECT slug FROM reserved_slugs").fetchall()]
        try:
            clean_slug = validate_slug(req.new_slug, reserved_extra=db_reserved)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))

        if req.entity_type == "hospital":
            h = conn.execute("SELECT id, slug FROM hospitals WHERE id = ?", (req.entity_id,)).fetchone()
            if not h:
                raise HTTPException(status_code=404, detail="Hospital not found")
            old_slug = h["slug"]
            if old_slug == clean_slug:
                return {"success": True, "slug": clean_slug, "message": "Slug unchanged"}

            # Check collision
            clash = conn.execute("SELECT 1 FROM hospitals WHERE slug = ? AND id != ?", (clean_slug, req.entity_id)).fetchone()
            if clash:
                raise HTTPException(status_code=409, detail=f"Hospital slug '{clean_slug}' is already taken.")

            # Update hospital
            conn.execute("UPDATE hospitals SET slug = ?, updated_at = ? WHERE id = ?", (clean_slug, now, req.entity_id))

            conn.execute(
                "DELETE FROM slug_redirects WHERE entity_type = 'hospital' AND old_slug = ?",
                (clean_slug,)
            )
            # Compact older redirects that were pointing to old_slug -> new_slug
            conn.execute(
                "UPDATE slug_redirects SET new_slug = ? WHERE entity_type = 'hospital' AND new_slug = ?",
                (clean_slug, old_slug)
            )

            # Insert redirect
            redir_id = f"redir-{uuid.uuid4().hex[:10]}"
            conn.execute(
                """
                INSERT INTO slug_redirects (id, entity_type, entity_id, hospital_id, old_slug, new_slug, created_at)
                VALUES (?, 'hospital', ?, NULL, ?, ?, ?)
                """,
                (redir_id, req.entity_id, old_slug, clean_slug, now)
            )

            return {
                "success": True,
                "entity_type": "hospital",
                "old_slug": old_slug,
                "new_slug": clean_slug,
                "redirect_created": True
            }

        elif req.entity_type == "doctor":
            if not req.hospital_id:
                raise HTTPException(status_code=400, detail="hospital_id is required for doctor slug updates.")

            hds = conn.execute(
                "SELECT id, slug FROM hospital_doctor_slugs WHERE hospital_id = ? AND doctor_id = ?",
                (req.hospital_id, req.entity_id)
            ).fetchone()

            if not hds:
                raise HTTPException(status_code=404, detail="Doctor assignment slug not found for this hospital.")

            old_slug = hds["slug"]
            if old_slug == clean_slug:
                return {"success": True, "slug": clean_slug, "message": "Slug unchanged"}

            # Check collision within hospital
            clash = conn.execute(
                "SELECT 1 FROM hospital_doctor_slugs WHERE hospital_id = ? AND slug = ? AND doctor_id != ?",
                (req.hospital_id, clean_slug, req.entity_id)
            ).fetchone()
            if clash:
                raise HTTPException(status_code=409, detail=f"Doctor slug '{clean_slug}' is already taken at this hospital.")

            # Update doctor slug
            conn.execute(
                "UPDATE hospital_doctor_slugs SET slug = ? WHERE hospital_id = ? AND doctor_id = ?",
                (clean_slug, req.hospital_id, req.entity_id)
            )

            # Compact older redirects
            conn.execute(
                """
                UPDATE slug_redirects SET new_slug = ? 
                WHERE entity_type = 'doctor' AND hospital_id = ? AND new_slug = ?
                """,
                (clean_slug, req.hospital_id, old_slug)
            )

            # Insert redirect
            redir_id = f"redir-{uuid.uuid4().hex[:10]}"
            conn.execute(
                """
                INSERT INTO slug_redirects (id, entity_type, entity_id, hospital_id, old_slug, new_slug, created_at)
                VALUES (?, 'doctor', ?, ?, ?, ?, ?)
                """,
                (redir_id, req.entity_id, req.hospital_id, old_slug, clean_slug, now)
            )

            return {
                "success": True,
                "entity_type": "doctor",
                "hospital_id": req.hospital_id,
                "old_slug": old_slug,
                "new_slug": clean_slug,
                "redirect_created": True
            }

        else:
            raise HTTPException(status_code=400, detail="entity_type must be 'hospital' or 'doctor'")


# ==============================================================================
# 2. STEP 1: HOSPITAL & BRANCH SELECTION
# ==============================================================================

@router.get("/{hospital_slug}")
def get_hospital_flow_data(hospital_slug: str):
    """
    Returns full hospital landing + booking profile and physical branches.
    If slug was redirected, returns redirect info.
    If hospital is unpublished, returns the Coming Soon payload.
    """
    with get_db() as conn:
        h, redir_slug = _resolve_hospital_or_redirect(conn, hospital_slug)
        if redir_slug:
            return {"redirect": True, "new_slug": redir_slug, "redirect_to": f"/{redir_slug}"}
        if not h:
            raise HTTPException(status_code=404, detail="Hospital not found")
        if not bool(h["is_published"]):
            return _coming_soon_for_row(h, {"branches": []})

        # Fetch branches with count of active doctors; derive branch specialities strictly from active hospital_specialities
        branches = conn.execute(
            """
            SELECT b.*,
                   COUNT(DISTINCT da.doctor_id) as doctor_count
            FROM branches b
            LEFT JOIN branch_departments bd ON b.id = bd.branch_id AND bd.is_active = 1
            LEFT JOIN doctor_assignments da ON bd.id = da.branch_department_id AND da.is_active = 1
            WHERE b.hospital_id = ? AND b.is_active = 1
            GROUP BY b.id
            ORDER BY b.name ASC
            """,
            (h["id"],)
        ).fetchall()

        branch_specs_map = {
            b["id"]: get_branch_active_specialities(conn, h["id"], b["id"])
            for b in branches
        }

        accreditations = []
        if h["accreditations"]:
            try:
                accreditations = json.loads(h["accreditations"])
            except Exception:
                accreditations = []

        h_dict = dict(h)
        return {
            "coming_soon": False,
            "is_published": True,
            "hospital": {
                "id": h["id"],
                "name": h["name"],
                "legal_name": h["legal_name"],
                "slug": h["slug"],
                "tagline": h["tagline"],
                "description": h["description"],
                "quote": h_dict.get("quote"),
                "about": h_dict.get("about"),
                "hero_image_url": h_dict.get("hero_image_url"),
                "hero_layout": h_dict.get("hero_layout") or "image_right",
                "landing_template": h_dict.get("landing_template") or "default",
                "is_published": True,
                "logo_url": h["logo_url"],
                "cover_image_url": h["cover_image_url"],
                "website_url": h["website_url"],
                "contact_email": h["contact_email"],
                "contact_phone": h["contact_phone"],
                "social_links": parse_social_links(h_dict.get("social_links")),
                "city": h["city"],
                "state": h["state"],
                "postal_code": h["postal_code"],
                "timezone": h["timezone"],
                "accreditations": accreditations
            },
            "branches": [
                {
                    "id": b["id"],
                    "name": b["name"],
                    "slug": b["slug"] or b["code"].lower(),
                    "code": b["code"],
                    "address_line1": b["address_line1"],
                    "city": b["city"],
                    "state": b["state"],
                    "postal_code": b["postal_code"],
                    "timezone": b["timezone"],
                    "phone": b["phone"],
                    "email": b["email"],
                    "image_url": dict(b).get("image_url"),
                    "map_url": dict(b).get("map_url"),
                    "operating_hours": dict(b).get("operating_hours"),
                    "emergency_phone": dict(b).get("emergency_phone"),
                    "description": dict(b).get("description"),
                    "doctor_count": b["doctor_count"],
                    "speciality_count": len(branch_specs_map.get(b["id"], [])),
                    "specialities": branch_specs_map.get(b["id"], []),
                }
                for b in branches
            ]
        }


# ==============================================================================
# 3. STEP 2: SPECIALITIES PER BRANCH
# ==============================================================================

@router.get("/{hospital_slug}/branches/{branch_slug}/specialities")
def get_branch_specialities(hospital_slug: str, branch_slug: str):
    """
    Returns ONLY active hospital_specialities for this hospital that have active doctor
    assignments at this branch. Never uses global catalog or dummy items.
    """
    with get_db() as conn:
        h = conn.execute("SELECT * FROM hospitals WHERE slug = ? AND is_active = 1", (hospital_slug,)).fetchone()
        if not h:
            raise HTTPException(status_code=404, detail="Hospital not found")
        if not bool(h["is_published"]):
            return _coming_soon_for_row(h, {"branch": None, "specialities": []})

        b = conn.execute(
            "SELECT id, name, slug FROM branches WHERE hospital_id = ? AND (slug = ? OR code = ?) AND is_active = 1",
            (h["id"], branch_slug, branch_slug.upper())
        ).fetchone()
        if not b:
            raise HTTPException(status_code=404, detail="Branch not found")

        specialities = get_branch_active_specialities(conn, h["id"], b["id"])

        return {
            "branch": {
                "id": b["id"],
                "name": b["name"],
                "slug": b["slug"]
            },
            "specialities": specialities
        }


# ==============================================================================
# 4. STEP 3: DOCTORS PER BRANCH & SPECIALITY
# ==============================================================================

@router.get("/{hospital_slug}/branches/{branch_slug}/specialities/{spec_slug}/doctors")
def get_doctors_for_speciality(hospital_slug: str, branch_slug: str, spec_slug: str):
    """
    Returns active doctors assigned to this branch for this hospital-scoped active speciality.
    Resolves doctor slug exclusively from hospital_doctor_slugs.
    """
    with get_db() as conn:
        h = conn.execute("SELECT * FROM hospitals WHERE slug = ? AND is_active = 1", (hospital_slug,)).fetchone()
        if not h:
            raise HTTPException(status_code=404, detail="Hospital not found")
        if not bool(h["is_published"]):
            return _coming_soon_for_row(h, {"branch": None, "speciality": None, "doctors": []})

        b = conn.execute(
            "SELECT id, name, slug, timezone, address_line1, city FROM branches WHERE hospital_id = ? AND (slug = ? OR code = ?) AND is_active = 1",
            (h["id"], branch_slug, branch_slug.upper())
        ).fetchone()
        if not b:
            raise HTTPException(status_code=404, detail="Branch not found")

        s = conn.execute(
            """
            SELECT
                hs.speciality_id AS id,
                COALESCE(NULLIF(trim(hs.name), ''), sp.name) AS name,
                COALESCE(NULLIF(trim(hs.slug), ''), sp.slug) AS slug
            FROM hospital_specialities hs
            JOIN specialities sp ON sp.id = hs.speciality_id
            WHERE hs.hospital_id = ?
              AND hs.is_active = 1
              AND (lower(trim(COALESCE(NULLIF(trim(hs.slug), ''), sp.slug))) = lower(?) OR lower(sp.slug) = lower(?))
            LIMIT 1
            """,
            (h["id"], spec_slug, spec_slug),
        ).fetchone()
        if not s:
            raise HTTPException(status_code=404, detail="Speciality not found")

        rows = conn.execute(
            """
            SELECT 
                d.id as doctor_id,
                hds.slug as doctor_slug,
                p.first_name,
                p.last_name,
                p.avatar_url,
                d.qualification,
                d.experience_years,
                d.bio,
                COALESCE(da.consultation_fee, d.consultation_fee) as consultation_fee,
                da.id as assignment_id,
                da.consultation_mode
            FROM doctor_assignments da
            JOIN doctors d ON da.doctor_id = d.id
            JOIN profiles p ON d.id = p.id
            JOIN branch_departments bd ON da.branch_department_id = bd.id
            JOIN hospital_doctor_slugs hds ON (hds.hospital_id = ? AND hds.doctor_id = d.id)
            WHERE bd.branch_id = ? AND da.is_active = 1 AND (
                da.speciality_id = ?
                OR EXISTS (
                    SELECT 1 FROM doctor_specialities ds
                    WHERE ds.doctor_id = d.id
                      AND ds.speciality_id = ?
                      AND ds.is_active = 1
                      AND (ds.hospital_id IS NULL OR ds.hospital_id = ?)
                )
            )
            ORDER BY p.first_name ASC
            """,
            (h["id"], b["id"], s["id"], s["id"], h["id"])
        ).fetchall()

        branch_address = ", ".join(
            [str(part).strip() for part in (b["address_line1"], b["city"]) if part and str(part).strip()]
        ) or None
        branch_tz = get_timezone_obj(b["timezone"] or "Asia/Kolkata")
        day_names = {0: "Sun", 1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat"}
        doctors = []
        for r in rows:
            rules = conn.execute(
                "SELECT day_of_week, slot_duration_minutes, session_type FROM schedule_rules WHERE doctor_assignment_id = ? AND is_active = 1 ORDER BY day_of_week ASC",
                (r["assignment_id"],)
            ).fetchall()

            working_days = sorted(list(set(r_item["day_of_week"] for r_item in rules)))
            working_days_text = [day_names.get(d_num, "Mon") for d_num in working_days]
            slot_duration = rules[0]["slot_duration_minutes"] if rules else None
            next_available = _find_next_available_slot(
                conn, r["assignment_id"], b["id"], h["id"], branch_tz
            )

            raw_name = f"{r['first_name']} {r['last_name']}".strip()
            full_name = raw_name if raw_name.lower().startswith("dr") else f"Dr. {raw_name}"

            doctors.append({
                "id": r["doctor_id"],
                "doctor_slug": r["doctor_slug"],
                "assignment_id": r["assignment_id"],
                "name": full_name,
                "first_name": r["first_name"],
                "last_name": r["last_name"],
                "avatar_url": r["avatar_url"],
                "qualification": r["qualification"] or None,
                "experience_years": r["experience_years"],
                "bio": r["bio"] or None,
                "designation": None,
                "speciality_name": s["name"],
                "branch_name": b["name"],
                "branch_address": branch_address,
                "consultation_fee": r["consultation_fee"],
                "consultation_mode": r["consultation_mode"],
                "slot_duration_minutes": slot_duration,
                "working_days": working_days_text,
                "has_rules": len(rules) > 0,
                "next_available": next_available,
            })

        branch_dict = dict(b)
        branch_dict["address"] = branch_address
        return {
            "hospital": dict(h),
            "branch": branch_dict,
            "speciality": dict(s),
            "doctors": doctors
        }


# ==============================================================================
# 5. STEP 4: DIRECT DOCTOR PROFILE & BOOKING (Slug 2)
# ==============================================================================

@router.get("/{hospital_slug}/doctors/{doctor_slug}")
def get_doctor_patient_booking_profile(hospital_slug: str, doctor_slug: str):
    """
    Authoritative doctor profile scoped strictly to this hospital via hospital_doctor_slugs.
    Returns doctor profile, branch assignments within this hospital, and practice details.
    """
    with get_db() as conn:
        h, redir_h_slug = _resolve_hospital_or_redirect(conn, hospital_slug)
        if redir_h_slug:
            return {"redirect": True, "new_slug": redir_h_slug, "redirect_to": f"/{redir_h_slug}/{doctor_slug}"}
        if not h:
            raise HTTPException(status_code=404, detail="Hospital not found")
        if not bool(h["is_published"]):
            return _coming_soon_for_row(h, {"doctor": None, "branches": []})

        # Resolve doctor slug from hospital_doctor_slugs
        hds = conn.execute(
            "SELECT * FROM hospital_doctor_slugs WHERE hospital_id = ? AND slug = ?",
            (h["id"], doctor_slug)
        ).fetchone()

        if not hds:
            # Check redirect
            redir_d = conn.execute(
                "SELECT new_slug FROM slug_redirects WHERE entity_type = 'doctor' AND hospital_id = ? AND old_slug = ? ORDER BY created_at DESC LIMIT 1",
                (h["id"], doctor_slug)
            ).fetchone()
            if redir_d:
                return {"redirect": True, "new_slug": redir_d["new_slug"], "redirect_to": f"/{h['slug']}/{redir_d['new_slug']}"}
            raise HTTPException(status_code=404, detail=f"Doctor '{doctor_slug}' not found at {h['name']}")

        doctor_id = hds["doctor_id"]

        d = conn.execute("SELECT * FROM doctors WHERE id = ?", (doctor_id,)).fetchone()
        p = conn.execute("SELECT * FROM profiles WHERE id = ?", (doctor_id,)).fetchone()
        if not d or not p:
            raise HTTPException(status_code=404, detail="Doctor profile data missing")

        # Query all active assignments for this doctor within this hospital (resolved via hospital_specialities)
        assignments = conn.execute(
            """
            SELECT da.*,
                   b.id as branch_id, b.name as branch_name, b.slug as branch_slug,
                   b.address_line1, b.city, b.timezone, b.image_url as branch_image_url, b.map_url as branch_map_url,
                   s.id as speciality_id,
                   COALESCE(NULLIF(trim(hs.name), ''), s.name) as speciality_name,
                   COALESCE(NULLIF(trim(hs.slug), ''), s.slug) as speciality_slug,
                   COALESCE(hs.icon_name, s.icon_name, 'Stethoscope') as icon_name
            FROM doctor_assignments da
            JOIN branch_departments bd ON da.branch_department_id = bd.id
            JOIN branches b ON bd.branch_id = b.id
            LEFT JOIN hospital_specialities hs ON hs.hospital_id = b.hospital_id AND hs.speciality_id = da.speciality_id AND hs.is_active = 1
            LEFT JOIN specialities s ON da.speciality_id = s.id AND hs.id IS NOT NULL
            WHERE da.doctor_id = ? AND b.hospital_id = ? AND da.is_active = 1 AND b.is_active = 1
            ORDER BY b.name ASC
            """,
            (doctor_id, h["id"])
        ).fetchall()

        day_names = {0: "Sun", 1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat"}
        branches_data = []
        for a in assignments:
            rules = conn.execute(
                "SELECT * FROM schedule_rules WHERE doctor_assignment_id = ? AND is_active = 1 ORDER BY day_of_week ASC, start_time ASC",
                (a["id"],)
            ).fetchall()

            working_days = sorted(list(set(r["day_of_week"] for r in rules)))
            working_days_text = [day_names.get(w, "Mon") for w in working_days]
            slot_duration = rules[0]["slot_duration_minutes"] if rules else None
            branch_tz = get_timezone_obj(a["timezone"] or "Asia/Kolkata")
            next_available = _find_next_available_slot(
                conn, a["id"], a["branch_id"], h["id"], branch_tz
            )
            full_branch_address = ", ".join(
                [str(part).strip() for part in (a["address_line1"], a["city"]) if part and str(part).strip()]
            ) or None

            branches_data.append({
                "assignment_id": a["id"],
                "branch_id": a["branch_id"],
                "branch_name": a["branch_name"],
                "branch_slug": a["branch_slug"],
                "address": a["address_line1"],
                "city": a["city"],
                "full_address": full_branch_address,
                "image_url": dict(a).get("branch_image_url"),
                "map_url": dict(a).get("branch_map_url"),
                "timezone": a["timezone"],
                "consultation_fee": a["consultation_fee"] or d["consultation_fee"],
                "designation": dict(a).get("designation") or None,
                "speciality": {
                    "id": a["speciality_id"],
                    "name": a["speciality_name"],
                    "slug": a["speciality_slug"],
                    "icon_name": a["icon_name"]
                } if a["speciality_id"] else None,
                "slot_duration_minutes": slot_duration,
                "working_days": working_days_text,
                "next_available": next_available,
                "rules": [dict(r) for r in rules]
            })

        d_dict = dict(d)
        p_dict = dict(p)

        import json
        def parse_json(val, default):
            if not val:
                return default
            try:
                return json.loads(val)
            except Exception:
                return default

        first = p_dict.get('first_name') or ''
        last = p_dict.get('last_name') or ''
        raw_name = f"{first} {last}".strip()
        full_name = raw_name if raw_name.lower().startswith("dr") else f"Dr. {raw_name}"

        doc_specs_rows = conn.execute(
            """
            SELECT
                hs.speciality_id AS id,
                COALESCE(NULLIF(trim(hs.name), ''), s.name) AS name,
                COALESCE(NULLIF(trim(hs.slug), ''), s.slug) AS slug,
                ds.is_primary
            FROM hospital_specialities hs
            JOIN specialities s ON s.id = hs.speciality_id
            JOIN doctor_specialities ds ON hs.speciality_id = ds.speciality_id
            WHERE hs.hospital_id = ?
              AND hs.is_active = 1
              AND ds.doctor_id = ?
              AND ds.is_active = 1
              AND (ds.hospital_id IS NULL OR ds.hospital_id = ?)
            ORDER BY ds.is_primary DESC, lower(COALESCE(NULLIF(trim(hs.name), ''), s.name)) ASC
            """,
            (h["id"], doctor_id, h["id"]),
        ).fetchall()
        doc_specialities = [dict(sp) for sp in doc_specs_rows]
        if not doc_specialities:
            seen_s = set()
            for bd in branches_data:
                if bd.get("speciality") and bd["speciality"]["id"] not in seen_s:
                    seen_s.add(bd["speciality"]["id"])
                    doc_specialities.append(bd["speciality"])

        return {
            "doctor": {
                "id": doctor_id,
                "doctor_slug": hds["slug"],
                "name": full_name,
                "first_name": first,
                "last_name": last,
                "avatar_url": p_dict.get("avatar_url"),
                "qualification": d_dict.get("qualification"),
                "experience_years": d_dict.get("experience_years", 0),
                "bio": d_dict.get("bio"),
                "specialities": doc_specialities,
                "medical_license_number": d_dict.get("medical_license_number"),
                "registration_council": d_dict.get("registration_council"),
                "registration_year": d_dict.get("registration_year"),
                "is_verified": bool(d_dict.get("is_verified", 1)),
                "awards": parse_json(d_dict.get("awards"), []),
                "memberships": parse_json(d_dict.get("memberships"), []),
                "qualifications_detail": parse_json(d_dict.get("qualifications_detail"), [])
            },
            "hospital": {
                "id": h["id"],
                "name": h["name"],
                "slug": h["slug"],
                "logo_url": h["logo_url"],
                "contact_phone": h["contact_phone"]
            },
            "branches": branches_data
        }



def get_timezone_obj(tz_name: Optional[str]):
    if not tz_name:
        return timezone(timedelta(hours=5, minutes=30))
    try:
        return ZoneInfo(tz_name)
    except Exception:
        if any(k in tz_name.lower() for k in ["kolkata", "calcutta", "ist", "india"]):
            return timezone(timedelta(hours=5, minutes=30))
        return timezone.utc


def _compute_slots_for_date(
    conn,
    assignment_id: str,
    branch_id: str,
    hospital_id: str,
    req_date: date,
    branch_tz,
) -> Dict[str, Any]:
    """Computes live available consultation slots for a given assignment and date."""
    date_str = req_date.strftime("%Y-%m-%d")
    now_in_branch = datetime.now(branch_tz)
    today_in_branch = now_in_branch.date()

    if req_date < today_in_branch:
        return {
            "date": date_str,
            "slots": [],
            "total_slots": 0,
            "available_count": 0,
            "blocked": True,
            "reason": "Cannot book appointments in the past",
        }

    exceptions = conn.execute(
        """
        SELECT * FROM schedule_exceptions
        WHERE exception_date = ? AND (
            (doctor_assignment_id = ? AND exception_type = 'doctor_leave') OR
            (branch_id = ? AND exception_type = 'branch_closure') OR
            (hospital_id = ? AND exception_type = 'hospital_holiday')
        )
        """,
        (date_str, assignment_id, branch_id, hospital_id),
    ).fetchall()

    if exceptions:
        reasons = [e["reason"] or e["exception_type"].replace("_", " ").title() for e in exceptions]
        return {
            "date": date_str,
            "slots": [],
            "total_slots": 0,
            "available_count": 0,
            "blocked": True,
            "reason": reasons[0],
        }

    dow = (req_date.weekday() + 1) % 7
    rules = conn.execute(
        """
        SELECT * FROM schedule_rules
        WHERE doctor_assignment_id = ? AND day_of_week = ? AND is_active = 1
        ORDER BY start_time ASC
        """,
        (assignment_id, dow),
    ).fetchall()

    if not rules:
        return {
            "date": date_str,
            "slots": [],
            "total_slots": 0,
            "available_count": 0,
            "blocked": False,
            "message": "Doctor does not consult at this branch on this day of the week.",
        }

    booked_appts = conn.execute(
        """
        SELECT start_time, end_time FROM appointments
        WHERE doctor_assignment_id = ? AND appointment_date = ? AND status != 'cancelled'
        """,
        (assignment_id, date_str),
    ).fetchall()
    booked_starts = set(ba["start_time"] for ba in booked_appts)

    generated_slots = []
    is_today = req_date == today_in_branch
    current_time_str = now_in_branch.strftime("%H:%M")

    for rule in rules:
        start_str = rule["start_time"]
        end_str = rule["end_time"]
        duration = int(rule["slot_duration_minutes"] or 20)
        break_start = rule["break_start_time"]
        break_end = rule["break_end_time"]
        session_type = rule["session_type"]

        try:
            cur_t = datetime.strptime(start_str, "%H:%M")
            end_t = datetime.strptime(end_str, "%H:%M")
        except Exception:
            continue

        delta = timedelta(minutes=duration)
        while cur_t + delta <= end_t:
            s_slot = cur_t.strftime("%H:%M")
            e_slot = (cur_t + delta).strftime("%H:%M")

            in_break = bool(break_start and break_end and break_start <= s_slot < break_end)
            is_past = bool(is_today and s_slot <= current_time_str)
            is_booked = s_slot in booked_starts

            if not in_break and not is_past:
                generated_slots.append({
                    "start_time": s_slot,
                    "end_time": e_slot,
                    "session_type": session_type,
                    "duration_minutes": duration,
                    "status": "booked" if is_booked else "available",
                })

            cur_t += delta

    available_slots = [s for s in generated_slots if s["status"] == "available"]
    return {
        "date": date_str,
        "total_slots": len(generated_slots),
        "available_count": len(available_slots),
        "blocked": False,
        "slots": available_slots,
    }


def _find_next_available_slot(
    conn,
    assignment_id: str,
    branch_id: str,
    hospital_id: str,
    branch_tz,
    horizon_days: int = 14,
) -> Optional[Dict[str, str]]:
    """Finds the earliest bookable slot across the upcoming horizon from live schedule."""
    today_in_branch = datetime.now(branch_tz).date()
    for offset in range(horizon_days):
        candidate_date = today_in_branch + timedelta(days=offset)
        res = _compute_slots_for_date(conn, assignment_id, branch_id, hospital_id, candidate_date, branch_tz)
        slots = res.get("slots") or []
        if slots:
            first = slots[0]
            if offset == 0:
                day_prefix = "Today"
            elif offset == 1:
                day_prefix = "Tomorrow"
            else:
                day_prefix = candidate_date.strftime("%a, %b %d")
            return {
                "date": res["date"],
                "start_time": first["start_time"],
                "end_time": first["end_time"],
                "label": f"{day_prefix}, {first['start_time']}",
            }
    return None


# ==============================================================================
# 6. SERVER-SIDE DYNAMIC SLOT GENERATION IN BRANCH TIMEZONE
# ==============================================================================

@router.get("/{hospital_slug}/doctors/{doctor_slug}/slots")
def get_doctor_available_slots(hospital_slug: str, doctor_slug: str, branch_slug: str, date: str):
    """
    Generates real-time available slots server-side:
    schedule_rules minus existing appointments minus leaves in branch timezone.
    No stale caching.
    """
    try:
        req_date = datetime.strptime(date, "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format. Expected YYYY-MM-DD")

    with get_db() as conn:
        h = conn.execute("SELECT * FROM hospitals WHERE slug = ? AND is_active = 1", (hospital_slug,)).fetchone()
        if not h:
            raise HTTPException(status_code=404, detail="Hospital not found")
        if not bool(h["is_published"]):
            return _coming_soon_for_row(
                h,
                {
                    "date": date,
                    "slots": [],
                    "total_slots": 0,
                    "available_count": 0,
                    "blocked": True,
                },
            )

        b = conn.execute(
            "SELECT id, name, slug, timezone FROM branches WHERE hospital_id = ? AND (slug = ? OR code = ?) AND is_active = 1",
            (h["id"], branch_slug, branch_slug.upper())
        ).fetchone()
        if not b:
            raise HTTPException(status_code=404, detail="Branch not found")

        hds = conn.execute(
            "SELECT doctor_id FROM hospital_doctor_slugs WHERE hospital_id = ? AND slug = ?",
            (h["id"], doctor_slug)
        ).fetchone()
        if not hds:
            raise HTTPException(status_code=404, detail="Doctor not found at this hospital")

        doctor_id = hds["doctor_id"]

        da = conn.execute(
            """
            SELECT da.id, da.consultation_fee
            FROM doctor_assignments da
            JOIN branch_departments bd ON da.branch_department_id = bd.id
            WHERE da.doctor_id = ? AND bd.branch_id = ? AND da.is_active = 1
            LIMIT 1
            """,
            (doctor_id, b["id"])
        ).fetchone()
        if not da:
            raise HTTPException(status_code=404, detail="Doctor is not assigned to this branch")

        tz_name = b["timezone"] or "Asia/Kolkata"
        branch_tz = get_timezone_obj(tz_name)
        slot_result = _compute_slots_for_date(conn, da["id"], b["id"], h["id"], req_date, branch_tz)
        slot_result["branch_timezone"] = tz_name
        return slot_result


# ==============================================================================
# 7. ACCOUNTLESS PATIENT BOOKING WITH DOUBLE-BOOKING PROTECTION & CRM UPSERT
# ==============================================================================

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_PIN_RE = re.compile(r"^\d{6}$")
_MOBILE_10_RE = re.compile(r"^[6-9]\d{9}$")
_ALLOWED_GENDERS = {"male": "Male", "female": "Female", "other": "Other"}


def _strip_html_text(raw: Optional[str]) -> str:
    if not raw:
        return ""
    unescaped = html.unescape(raw)
    cleaned = re.sub(r"<[^>]*>", "", unescaped)
    return cleaned.strip()


class PatientBookingRequest(BaseModel):
    hospital_slug: str = Field(..., description="Hospital unique slug")
    branch_slug: str = Field(..., description="Branch unique slug")
    speciality_slug: str = Field(..., description="Speciality unique slug")
    doctor_slug: str = Field(..., description="Doctor slug in this hospital")
    appointment_date: str = Field(..., description="YYYY-MM-DD")
    start_time: str = Field(..., description="HH:MM")
    end_time: str = Field(..., description="HH:MM")
    booking_for_self: bool = True
    patient_first_name: Optional[str] = Field(default=None, max_length=75)
    patient_last_name: Optional[str] = Field(default=None, max_length=75)
    patient_name: Optional[str] = Field(default=None, max_length=150)
    patient_age: Optional[int] = None
    patient_gender: Optional[str] = None
    patient_phone: str = Field(..., min_length=8, max_length=30)
    patient_email: Optional[str] = None
    patient_notes: Optional[str] = None
    patient_city: Optional[str] = Field(default=None, max_length=100)
    patient_pin_code: Optional[str] = Field(default=None, max_length=20)
    whatsapp_consent: bool = False


def _validate_and_normalize_booking(req: PatientBookingRequest, now_iso: str) -> Dict[str, Any]:
    """Validates patient details server-side and returns normalized fields."""
    is_structured = any(
        val is not None
        for val in (
            req.patient_first_name,
            req.patient_last_name,
            req.patient_age,
            req.patient_gender,
            req.patient_city,
            req.patient_pin_code,
        )
    )

    if is_structured:
        first_name = (req.patient_first_name or "").strip()
        last_name = (req.patient_last_name or "").strip()
        if not first_name:
            raise HTTPException(status_code=422, detail="Patient first name is required.")
        if not last_name:
            raise HTTPException(status_code=422, detail="Patient last name is required.")
        full_name = f"{first_name} {last_name}".strip()
        if req.patient_age is None:
            raise HTTPException(status_code=422, detail="Patient age is required.")
        if req.patient_gender is None or not str(req.patient_gender).strip():
            raise HTTPException(status_code=422, detail="Patient gender is required.")
    else:
        full_name = (req.patient_name or "").strip()
        if len(full_name) < 2:
            raise HTTPException(status_code=422, detail="Patient name must be at least 2 characters.")
        parts = full_name.split(None, 1)
        first_name = parts[0]
        last_name = parts[1] if len(parts) > 1 else ""

    age: Optional[int] = None
    if req.patient_age is not None:
        if not isinstance(req.patient_age, int) or req.patient_age < 0 or req.patient_age > 120:
            raise HTTPException(status_code=422, detail="Patient age must be an integer between 0 and 120.")
        age = req.patient_age

    gender: Optional[str] = None
    if req.patient_gender is not None and str(req.patient_gender).strip():
        gender_key = str(req.patient_gender).strip().lower()
        gender = _ALLOWED_GENDERS.get(gender_key)
        if not gender:
            raise HTTPException(status_code=422, detail="Patient gender must be Male, Female, or Other.")

    raw_phone = req.patient_phone.strip()
    digits_only = re.sub(r"\D", "", raw_phone)
    if digits_only.startswith("91") and len(digits_only) > 10:
        local_digits = digits_only[2:]
    else:
        local_digits = digits_only

    if is_structured:
        if not _MOBILE_10_RE.match(local_digits):
            raise HTTPException(
                status_code=422,
                detail="Mobile number must be 10 digits starting with 6, 7, 8, or 9.",
            )
        normalized_phone = f"+91 {local_digits}"
    else:
        if not re.match(r"^[6-9]\d{9,10}$", local_digits):
            raise HTTPException(
                status_code=422,
                detail="Mobile number must start with 6, 7, 8, or 9 and have at least 10 digits.",
            )
        normalized_phone = raw_phone

    email = (req.patient_email or "").strip()
    if email and not _EMAIL_RE.match(email):
        raise HTTPException(status_code=422, detail="Please enter a valid email address.")

    reason = _strip_html_text(req.patient_notes)
    if len(reason) > 300:
        raise HTTPException(status_code=422, detail="Reason for visit must be 300 characters or fewer.")

    city = (req.patient_city or "").strip()
    if len(city) > 100:
        raise HTTPException(status_code=422, detail="City must be 100 characters or fewer.")

    pin_code = (req.patient_pin_code or "").strip()
    if pin_code and not _PIN_RE.match(pin_code):
        raise HTTPException(status_code=422, detail="PIN code must be a valid 6-digit code.")

    consent = bool(req.whatsapp_consent)
    return {
        "booking_for_self": bool(req.booking_for_self),
        "first_name": first_name,
        "last_name": last_name,
        "full_name": full_name,
        "age": age,
        "gender": gender,
        "phone": normalized_phone,
        "email": email,
        "reason": reason,
        "city": city or None,
        "pin_code": pin_code or None,
        "whatsapp_consent": consent,
        "whatsapp_consent_at": now_iso if consent else None,
    }


@router.post("/book", status_code=status.HTTP_201_CREATED)
def book_appointment_flow(req: PatientBookingRequest, request: Request):
    """
    Submits patient booking.
    - Silent IP rate limiting
    - Server-side validation of patient fields & sanitized notes
    - Immediate DB write transaction & double-booking prevention
    - Upserts CRM contacts without overwriting existing phone-keyed name
    - Enqueues WhatsApp confirmation only when whatsapp_consent is checked
    """
    client_ip = get_client_ip(request)
    check_ip_rate_limit(client_ip)

    now_iso = datetime.now(timezone.utc).isoformat()
    with get_db(immediate=True) as conn:
        h = conn.execute("SELECT * FROM hospitals WHERE slug = ? AND is_active = 1", (req.hospital_slug,)).fetchone()
        if not h:
            raise HTTPException(status_code=404, detail="Hospital not found")
        if not bool(h["is_published"]):
            return JSONResponse(
                status_code=status.HTTP_403_FORBIDDEN,
                content=_coming_soon_for_row(
                    h,
                    {
                        "success": False,
                        "detail": "This hospital page is coming soon. Online booking will open shortly.",
                    },
                ),
            )

        validated = _validate_and_normalize_booking(req, now_iso)

        b = conn.execute(
            "SELECT id, name, slug, address_line1, city FROM branches WHERE hospital_id = ? AND (slug = ? OR code = ?) AND is_active = 1",
            (h["id"], req.branch_slug, req.branch_slug.upper())
        ).fetchone()
        if not b:
            raise HTTPException(status_code=404, detail="Branch not found")

        hds = conn.execute(
            "SELECT doctor_id, slug FROM hospital_doctor_slugs WHERE hospital_id = ? AND slug = ?",
            (h["id"], req.doctor_slug)
        ).fetchone()
        if not hds:
            raise HTTPException(status_code=404, detail="Doctor not found at this hospital")

        doctor_id = hds["doctor_id"]

        s = conn.execute(
            """
            SELECT
                hs.speciality_id AS id,
                COALESCE(NULLIF(trim(hs.name), ''), sp.name) AS name,
                COALESCE(NULLIF(trim(hs.slug), ''), sp.slug) AS slug
            FROM hospital_specialities hs
            JOIN specialities sp ON sp.id = hs.speciality_id
            WHERE hs.hospital_id = ?
              AND hs.is_active = 1
              AND (lower(trim(COALESCE(NULLIF(trim(hs.slug), ''), sp.slug))) = lower(?) OR lower(sp.slug) = lower(?))
            LIMIT 1
            """,
            (h["id"], req.speciality_slug, req.speciality_slug),
        ).fetchone()
        if not s:
            raise HTTPException(status_code=404, detail="Speciality not found or inactive for this hospital")

        da = conn.execute(
            """
            SELECT da.id, COALESCE(da.consultation_fee, d.consultation_fee, 900.0) as consultation_fee
            FROM doctor_assignments da
            JOIN branch_departments bd ON da.branch_department_id = bd.id
            JOIN doctors d ON da.doctor_id = d.id
            WHERE da.doctor_id = ? AND bd.branch_id = ? AND da.is_active = 1 AND (
                da.speciality_id = ?
                OR EXISTS (
                    SELECT 1 FROM doctor_specialities ds
                    WHERE ds.doctor_id = da.doctor_id
                      AND ds.speciality_id = ?
                      AND ds.is_active = 1
                      AND (ds.hospital_id IS NULL OR ds.hospital_id = ?)
                )
            )
            LIMIT 1
            """,
            (doctor_id, b["id"], s["id"], s["id"], h["id"])
        ).fetchone()
        if not da:
            raise HTTPException(status_code=404, detail="Doctor assignment not found for this branch")

        assignment_id = da["id"]
        fee = float(da["consultation_fee"])

        existing = conn.execute(
            """
            SELECT id FROM appointments
            WHERE doctor_assignment_id = ? AND appointment_date = ? AND start_time = ? AND status != 'cancelled'
            """,
            (assignment_id, req.appointment_date, req.start_time)
        ).fetchone()

        if existing:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This time slot was just booked by another patient. Please select another available time slot."
            )

        cnt = conn.execute(
            "SELECT COUNT(*) FROM appointments WHERE doctor_id = ? AND appointment_date = ?",
            (doctor_id, req.appointment_date)
        ).fetchone()[0]
        digital_token = f"TK-{(cnt + 1):02d}"

        appt_id = f"appt-{uuid.uuid4().hex[:12]}"
        booking_ref = f"CANTO-{uuid.uuid4().hex[:8].upper()}"

        try:
            conn.execute(
                """
                INSERT INTO appointments (
                    id, booking_reference, digital_token, patient_id, doctor_id,
                    hospital_id, branch_id, doctor_assignment_id, slot_id,
                    appointment_date, start_time, end_time, consultation_type,
                    consultation_fee, currency, status, chief_complaint,
                    patient_name, patient_first_name, patient_last_name,
                    patient_age, patient_gender, patient_phone, patient_notes,
                    patient_email, patient_city, patient_pin_code,
                    whatsapp_consent, whatsapp_consent_at, booking_for_self,
                    speciality_id, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    appt_id, booking_ref, digital_token, "", doctor_id,
                    h["id"], b["id"], assignment_id, f"slot-{uuid.uuid4().hex[:8]}",
                    req.appointment_date, req.start_time, req.end_time, "in_person",
                    fee, "INR", "booked", validated["reason"] or "Clinical consultation",
                    validated["full_name"], validated["first_name"], validated["last_name"],
                    validated["age"], validated["gender"], validated["phone"], validated["reason"],
                    validated["email"], validated["city"], validated["pin_code"],
                    1 if validated["whatsapp_consent"] else 0,
                    validated["whatsapp_consent_at"],
                    1 if validated["booking_for_self"] else 0,
                    s["id"], now_iso, now_iso
                )
            )
        except Exception as e:
            if "UNIQUE" in str(e) or "constraint failed" in str(e).lower():
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="This time slot was just booked by another patient. Please select another slot."
                )
            raise

        # CRM Lead/Contact Upsert: preserve existing non-empty name keyed by (hospital_id, phone)
        crm_id = f"crm-{uuid.uuid4().hex[:10]}"
        conn.execute(
            """
            INSERT INTO crm_contacts (
                id, hospital_id, phone, name, email, branch_id, doctor_id, source,
                last_booking_date, booking_count, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'patient_booking', ?, 1, ?, ?)
            ON CONFLICT(hospital_id, phone) DO UPDATE SET
                name = COALESCE(NULLIF(crm_contacts.name, ''), excluded.name),
                email = COALESCE(NULLIF(excluded.email, ''), crm_contacts.email),
                branch_id = excluded.branch_id,
                doctor_id = excluded.doctor_id,
                last_booking_date = excluded.last_booking_date,
                booking_count = crm_contacts.booking_count + 1,
                updated_at = excluded.updated_at
            """,
            (
                crm_id, h["id"], validated["phone"], validated["full_name"],
                validated["email"], b["id"], doctor_id, req.appointment_date, now_iso, now_iso
            )
        )

        p_row = conn.execute("SELECT first_name, last_name FROM profiles WHERE id = ?", (doctor_id,)).fetchone()
        doc_display_name = f"Dr. {p_row['first_name']} {p_row['last_name']}".strip() if p_row else "Doctor"

        whatsapp_sent = False
        if validated["whatsapp_consent"]:
            notif_id = f"notif-{uuid.uuid4().hex[:12]}"
            template_params = json.dumps({
                "patient_name": validated["full_name"],
                "booking_reference": booking_ref,
                "doctor_name": doc_display_name,
                "hospital_name": h["name"],
                "branch_name": b["name"],
                "date": req.appointment_date,
                "time": req.start_time,
            })
            conn.execute(
                """
                INSERT INTO whatsapp_notifications (
                    id, appointment_id, patient_id, patient_phone, template_id,
                    template_params, simulated_message_id, status, attempt_count,
                    submitted_at, delivered_at, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    notif_id, appt_id, crm_id, validated["phone"],
                    "canto_appointment_confirmed_v1", template_params,
                    f"sim_cpaas_{uuid.uuid4().hex[:10]}", "delivered", 1,
                    now_iso, now_iso, now_iso
                )
            )
            whatsapp_sent = True

        return {
            "success": True,
            "appointment_id": appt_id,
            "booking_reference": booking_ref,
            "digital_token": digital_token,
            "hospital": {"id": h["id"], "name": h["name"], "slug": h["slug"]},
            "branch": {"id": b["id"], "name": b["name"], "slug": b["slug"], "address": b["address_line1"], "city": b["city"]},
            "speciality": {"id": s["id"], "name": s["name"], "slug": s["slug"]},
            "doctor": {"id": doctor_id, "name": doc_display_name, "slug": hds["slug"]},
            "appointment_date": req.appointment_date,
            "start_time": req.start_time,
            "end_time": req.end_time,
            "consultation_fee": fee,
            "patient_name": validated["full_name"],
            "patient_first_name": validated["first_name"],
            "patient_last_name": validated["last_name"],
            "patient_age": validated["age"],
            "patient_gender": validated["gender"],
            "booking_for_self": validated["booking_for_self"],
            "whatsapp_consent": validated["whatsapp_consent"],
            "whatsapp_sent": whatsapp_sent,
            "patient_phone": validated["phone"],
            "status": "booked",
            "message": "Your in-person consultation appointment is booked."
        }
