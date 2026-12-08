"""
CANTO Health Tech — Per-Hospital Speciality Sync & Invariant Engine (SQLite + Application Layer)

Enforces all 7 server-side speciality rules purely in application code (portable to Zoho Catalyst,
which has no foreign key enforcement or database triggers):
1. Per-hospital existence in `hospital_specialities`; names unique per hospital (trimmed, case-insensitive).
   Relations use IDs everywhere, never name strings, so renames propagate automatically.
2. Doctor primary & additional specialities must all belong to the doctor's own hospital (403/422);
   primary speciality must be one of the doctor's selected specialities (422).
3. Strict cross-tenant isolation: Hospital A can never read or modify Hospital B's specialities (403).
4. Patient flow & landing page branch specialities derive strictly from active `hospital_specialities`
   that have at least one active doctor assigned at that branch.
5. Rename propagates everywhere (Specialities cards, Doctor cards/profiles, Patient flow, Landing page,
   Appointments history) without breaking relations or affecting other hospitals.
6. Deactivate/delete blocks (409) when used as any doctor's primary speciality or by future booked
   appointments; offers removing from additional-only doctors when no future bookings exist;
   deactivated specialities disappear from new bookings while staying visible on past appointments.
7. Two-way assignment sync: Specialities page and Doctor Edit read/write the exact same
   `doctor_specialities` (+ `doctor_assignments.speciality_id`) rows.
"""

import re
import secrets
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set, Tuple
from fastapi import HTTPException, status


ACTIVE_FUTURE_BOOKING_STATUSES = ("requested", "booked", "in_consultation")


def normalize_speciality_name(raw: Optional[str]) -> str:
    clean = (raw or "").strip()
    if not clean:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Speciality name is required.",
        )
    if len(clean) > 100:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Speciality name must be 100 characters or fewer.",
        )
    return clean


def generate_hospital_speciality_slug(
    conn,
    hospital_id: str,
    name: str,
    exclude_spec_id: Optional[str] = None,
) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or f"spec-{secrets.token_hex(3)}"
    cand = base
    idx = 1
    while True:
        if exclude_spec_id:
            clash = conn.execute(
                """
                SELECT 1 FROM hospital_specialities
                WHERE hospital_id = ? AND lower(trim(slug)) = lower(?) AND speciality_id != ?
                """,
                (hospital_id, cand, exclude_spec_id),
            ).fetchone()
        else:
            clash = conn.execute(
                """
                SELECT 1 FROM hospital_specialities
                WHERE hospital_id = ? AND lower(trim(slug)) = lower(?)
                """,
                (hospital_id, cand),
            ).fetchone()
        if not clash:
            return cand
        cand = f"{base}-{idx}"
        idx += 1


def _get_hospital_doctor_ids(conn, hospital_id: str) -> Set[str]:
    rows = conn.execute(
        """
        SELECT DISTINCT d.id
        FROM doctors d
        LEFT JOIN doctor_assignments da ON da.doctor_id = d.id AND da.is_active = 1
        LEFT JOIN branch_departments bd ON da.branch_department_id = bd.id
        LEFT JOIN branches b ON bd.branch_id = b.id
        LEFT JOIN user_roles ur ON ur.user_id = d.id AND ur.role_id = 'doctor'
        WHERE d.hospital_id = ? OR b.hospital_id = ? OR ur.hospital_id = ?
        """,
        (hospital_id, hospital_id, hospital_id),
    ).fetchall()
    return {r["id"] for r in rows if r["id"]}


def resolve_hospital_speciality(
    conn,
    hospital_id: str,
    identifier: str,
    *,
    require_active: bool = False,
    not_found_status: int = status.HTTP_422_UNPROCESSABLE_ENTITY,
) -> Dict[str, Any]:
    """
    Resolves a speciality strictly inside `hospital_specialities` for `hospital_id`.
    Accepts either `hospital_specialities.speciality_id` or `hospital_specialities.id`.
    - Raises 403 if the identifier belongs to ANOTHER hospital.
    - Raises `not_found_status` (422 or 404) if it does not exist in this hospital.
    - Raises 422 if `require_active=True` and the speciality is inactive in this hospital.
    """
    ident = str(identifier or "").strip()
    if not ident:
        raise HTTPException(status_code=not_found_status, detail="Speciality ID is required.")

    row = conn.execute(
        """
        SELECT
            hs.id AS hospital_speciality_id,
            hs.hospital_id,
            hs.speciality_id,
            COALESCE(NULLIF(trim(hs.name), ''), s.name) AS name,
            COALESCE(NULLIF(trim(hs.slug), ''), s.slug) AS slug,
            COALESCE(hs.description, s.description) AS description,
            COALESCE(hs.icon_name, s.icon_name, 'Stethoscope') AS icon_name,
            hs.is_active
        FROM hospital_specialities hs
        JOIN specialities s ON s.id = hs.speciality_id
        WHERE hs.hospital_id = ? AND (hs.speciality_id = ? OR hs.id = ?)
        LIMIT 1
        """,
        (hospital_id, ident, ident),
    ).fetchone()

    if not row:
        # Distinguish cross-hospital ownership (403) from missing/unadded global catalog item (422/404)
        other_hs = conn.execute(
            """
            SELECT hospital_id FROM hospital_specialities
            WHERE (id = ? OR speciality_id = ?) AND hospital_id != ?
            LIMIT 1
            """,
            (ident, ident, hospital_id),
        ).fetchone()
        if other_hs:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Speciality belongs to another hospital and cannot be used here.",
            )
        other_spec = conn.execute(
            "SELECT hospital_id FROM specialities WHERE id = ? AND hospital_id IS NOT NULL AND hospital_id != ?",
            (ident, hospital_id),
        ).fetchone()
        if other_spec:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Speciality belongs to another hospital and cannot be used here.",
            )
        raise HTTPException(
            status_code=not_found_status,
            detail=f"Speciality '{ident}' does not exist in this hospital. Add it under Specialities first.",
        )

    if require_active and not bool(row["is_active"]):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Speciality '{row['name']}' is inactive in this hospital.",
        )

    return {
        "id": row["speciality_id"],
        "speciality_id": row["speciality_id"],
        "hospital_speciality_id": row["hospital_speciality_id"],
        "hospital_id": row["hospital_id"],
        "name": row["name"],
        "slug": row["slug"],
        "description": row["description"],
        "icon_name": row["icon_name"],
        "is_active": bool(row["is_active"]),
    }


def validate_doctor_specialities_for_hospital(
    conn,
    hospital_id: str,
    speciality_ids: Optional[List[str]],
    primary_speciality_id: Optional[str] = None,
    *,
    allow_empty: bool = False,
) -> Tuple[List[str], Optional[str]]:
    """
    Rule 2 enforcement across all doctor create/edit/self-edit endpoints:
    - Every selected & primary speciality must belong to `hospital_id` in `hospital_specialities` (active).
    - Cross-hospital IDs -> 403; non-hospital/global/inactive/invalid IDs -> 422.
    - If both `speciality_ids` and `primary_speciality_id` are supplied, `primary_speciality_id`
      MUST be one of the selected `speciality_ids` (422 otherwise).
    Returns (canonical_speciality_ids, canonical_primary_speciality_id).
    """
    raw_ids = [str(s).strip() for s in (speciality_ids or []) if str(s).strip()]
    raw_primary = str(primary_speciality_id).strip() if primary_speciality_id is not None and str(primary_speciality_id).strip() else None

    if speciality_ids is not None and len(raw_ids) == 0:
        if allow_empty and not raw_primary:
            return [], None
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="At least one speciality must be selected.",
        )

    resolved_ids: List[str] = []
    seen: Set[str] = set()
    for sid in raw_ids:
        sp = resolve_hospital_speciality(conn, hospital_id, sid, require_active=True)
        if sp["speciality_id"] not in seen:
            seen.add(sp["speciality_id"])
            resolved_ids.append(sp["speciality_id"])

    resolved_primary: Optional[str] = None
    if raw_primary:
        prim_sp = resolve_hospital_speciality(conn, hospital_id, raw_primary, require_active=True)
        resolved_primary = prim_sp["speciality_id"]
        if speciality_ids is not None:
            if resolved_primary not in seen:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Primary speciality must be one of the doctor's selected specialities.",
                )
        else:
            if resolved_primary not in seen:
                resolved_ids.insert(0, resolved_primary)
                seen.add(resolved_primary)
    elif resolved_ids:
        resolved_primary = resolved_ids[0]

    if not resolved_ids:
        if allow_empty:
            return [], None
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="At least one speciality must be selected.",
        )

    return resolved_ids, resolved_primary


def sync_doctor_specialities_from_doctor(
    conn,
    doctor_id: str,
    hospital_id: str,
    spec_ids: List[str],
    primary_spec_id: str,
) -> None:
    """Writes `doctor_specialities` rows and updates `doctor_assignments.speciality_id` in `hospital_id`."""
    # Remove/deactivate any omitted rows in this hospital scope
    conn.execute(
        """
        DELETE FROM doctor_specialities
        WHERE doctor_id = ?
          AND (hospital_id = ? OR hospital_id IS NULL)
          AND speciality_id NOT IN ({})
        """.format(",".join("?" for _ in spec_ids)),
        [doctor_id, hospital_id, *spec_ids],
    )

    for sid in spec_ids:
        is_prim = 1 if sid == primary_spec_id else 0
        ex = conn.execute(
            "SELECT id FROM doctor_specialities WHERE doctor_id = ? AND speciality_id = ?",
            (doctor_id, sid),
        ).fetchone()
        if ex:
            conn.execute(
                """
                UPDATE doctor_specialities
                SET hospital_id = ?, is_primary = ?, is_active = 1
                WHERE id = ?
                """,
                (hospital_id, is_prim, ex["id"]),
            )
        else:
            conn.execute(
                """
                INSERT INTO doctor_specialities (id, doctor_id, speciality_id, hospital_id, is_primary, is_active)
                VALUES (?, ?, ?, ?, ?, 1)
                """,
                (f"ds-{secrets.token_hex(5)}", doctor_id, sid, hospital_id, is_prim),
            )

    conn.execute(
        """
        UPDATE doctor_assignments
        SET speciality_id = ?
        WHERE doctor_id = ? AND branch_department_id IN (
            SELECT bd.id FROM branch_departments bd
            JOIN branches b ON bd.branch_id = b.id
            WHERE b.hospital_id = ?
        )
        """,
        (primary_spec_id, doctor_id, hospital_id),
    )


def sync_speciality_doctors_two_way(
    conn,
    hospital_id: str,
    spec_id: str,
    doctor_ids: List[str],
) -> None:
    """
    Rule 7 two-way sync from the Specialities page:
    Writes the exact same `doctor_specialities` + `doctor_assignments.speciality_id` rows
    as Doctor Edit, enforcing hospital doctor ownership (403 on foreign doctor).
    """
    allowed_doc_ids = _get_hospital_doctor_ids(conn, hospital_id)
    cleaned_ids: List[str] = []
    seen: Set[str] = set()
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

    # Unassign doctors of this hospital removed from this speciality
    existing_rows = conn.execute(
        """
        SELECT ds.id, ds.doctor_id, ds.is_primary
        FROM doctor_specialities ds
        WHERE ds.speciality_id = ?
          AND (ds.hospital_id = ? OR ds.hospital_id IS NULL)
        """,
        (spec_id, hospital_id),
    ).fetchall()

    for row in existing_rows:
        doc_id = row["doctor_id"]
        if doc_id in allowed_doc_ids and doc_id not in seen:
            conn.execute("DELETE FROM doctor_specialities WHERE id = ?", (row["id"],))
            # If this was primary, promote another active speciality of this doctor (if any) to primary
            fallback = conn.execute(
                """
                SELECT id, speciality_id
                FROM doctor_specialities
                WHERE doctor_id = ? AND is_active = 1
                  AND (hospital_id = ? OR hospital_id IS NULL)
                ORDER BY is_primary DESC, id ASC
                LIMIT 1
                """,
                (doc_id, hospital_id),
            ).fetchone()
            if row["is_primary"] and fallback:
                conn.execute("UPDATE doctor_specialities SET is_primary = 1 WHERE id = ?", (fallback["id"],))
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
                (fallback["speciality_id"] if fallback else None, doc_id, spec_id, hospital_id),
            )

    # Assign newly selected doctors
    for did_s in cleaned_ids:
        ex = conn.execute(
            "SELECT id, is_primary FROM doctor_specialities WHERE doctor_id = ? AND speciality_id = ?",
            (did_s, spec_id),
        ).fetchone()
        has_primary = conn.execute(
            """
            SELECT 1 FROM doctor_specialities
            WHERE doctor_id = ? AND is_primary = 1 AND is_active = 1
              AND (hospital_id = ? OR hospital_id IS NULL)
            """,
            (did_s, hospital_id),
        ).fetchone()
        if ex:
            new_primary = 1 if (ex["is_primary"] or not has_primary) else 0
            conn.execute(
                "UPDATE doctor_specialities SET is_active = 1, hospital_id = ?, is_primary = ? WHERE id = ?",
                (hospital_id, new_primary, ex["id"]),
            )
        else:
            conn.execute(
                """
                INSERT INTO doctor_specialities (id, doctor_id, speciality_id, hospital_id, is_primary, is_active)
                VALUES (?, ?, ?, ?, ?, 1)
                """,
                (f"ds-{secrets.token_hex(5)}", did_s, spec_id, hospital_id, 0 if has_primary else 1),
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


def check_speciality_deactivate_or_delete_guards(
    conn,
    hospital_id: str,
    spec_id: str,
    spec_name: str,
    *,
    action: str = "deactivate",
    remove_from_additional: bool = False,
) -> Dict[str, Any]:
    """
    Rule 6 safeguards for deactivating or deleting a hospital speciality:
    1. Block (409) if ANY doctor in this hospital has it as their primary speciality.
    2. Block (409) if ANY future booked appointment in this hospital uses it.
    3. For hard delete only: block (409) if historical/past appointments reference it
       (recommend deactivating instead so past appointments keep the speciality name).
    4. If only used as an additional speciality (with no future bookings):
       - Without `remove_from_additional=True`: raise 409 offering removal with affected doctors list.
       - With `remove_from_additional=True`: remove those additional doctor_specialities rows and allow!
    """
    verb = "delete" if action == "delete" else "deactivate"

    # 1. Doctors having this speciality as PRIMARY
    primary_docs = conn.execute(
        """
        SELECT DISTINCT d.id, p.first_name, p.last_name
        FROM doctor_specialities ds
        JOIN doctors d ON ds.doctor_id = d.id
        JOIN profiles p ON d.id = p.id
        WHERE ds.speciality_id = ?
          AND ds.is_active = 1
          AND ds.is_primary = 1
          AND (ds.hospital_id = ? OR d.hospital_id = ?)
        """,
        (spec_id, hospital_id, hospital_id),
    ).fetchall()
    if primary_docs:
        doc_names = [f"Dr. {r['first_name']} {r['last_name']}".strip() for r in primary_docs]
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "USED_AS_PRIMARY_SPECIALITY",
                "message": (
                    f"Cannot {verb} '{spec_name}': it is the primary speciality for "
                    f"{len(primary_docs)} doctor(s) ({', '.join(doc_names[:3])}). "
                    f"Reassign their primary speciality first."
                ),
                "affected_doctors": [
                    {"id": r["id"], "name": f"Dr. {r['first_name']} {r['last_name']}".strip()}
                    for r in primary_docs
                ],
            },
        )

    # 2. Future booked appointments using this speciality
    today_iso = datetime.now(timezone.utc).date().isoformat()
    placeholders = ",".join("?" for _ in ACTIVE_FUTURE_BOOKING_STATUSES)
    future_appts = conn.execute(
        f"""
        SELECT COUNT(*) AS cnt
        FROM appointments a
        LEFT JOIN doctor_assignments da ON a.doctor_assignment_id = da.id
        WHERE a.hospital_id = ?
          AND a.appointment_date >= ?
          AND a.status IN ({placeholders})
          AND (
              a.speciality_id = ?
              OR (a.speciality_id IS NULL AND da.speciality_id = ?)
          )
        """,
        (hospital_id, today_iso, *ACTIVE_FUTURE_BOOKING_STATUSES, spec_id, spec_id),
    ).fetchone()
    future_cnt = int(future_appts["cnt"]) if future_appts else 0
    if future_cnt > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "HAS_FUTURE_APPOINTMENTS",
                "message": (
                    f"Cannot {verb} '{spec_name}': {future_cnt} future booked appointment(s) "
                    f"currently use this speciality."
                ),
                "future_appointments_count": future_cnt,
            },
        )

    # 3. For hard delete: protect historical appointments so past records never lose their speciality
    if action == "delete":
        past_appts = conn.execute(
            """
            SELECT COUNT(*) AS cnt
            FROM appointments a
            LEFT JOIN doctor_assignments da ON a.doctor_assignment_id = da.id
            WHERE a.hospital_id = ?
              AND (
                  a.speciality_id = ?
                  OR (a.speciality_id IS NULL AND da.speciality_id = ?)
              )
            """,
            (hospital_id, spec_id, spec_id),
        ).fetchone()
        past_cnt = int(past_appts["cnt"]) if past_appts else 0
        if past_cnt > 0:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "HAS_HISTORICAL_APPOINTMENTS",
                    "message": (
                        f"Cannot delete '{spec_name}': {past_cnt} past appointment(s) reference it. "
                        f"Deactivate it instead so it is hidden from new bookings while staying on past appointments."
                    ),
                    "historical_appointments_count": past_cnt,
                },
            )

    # 4. Doctors having this speciality ONLY as an additional speciality
    additional_docs = conn.execute(
        """
        SELECT DISTINCT d.id, p.first_name, p.last_name
        FROM doctor_specialities ds
        JOIN doctors d ON ds.doctor_id = d.id
        JOIN profiles p ON d.id = p.id
        WHERE ds.speciality_id = ?
          AND ds.is_active = 1
          AND ds.is_primary = 0
          AND (ds.hospital_id = ? OR d.hospital_id = ?)
        """,
        (spec_id, hospital_id, hospital_id),
    ).fetchall()

    removed_doctors: List[Dict[str, str]] = []
    if additional_docs:
        affected = [
            {"id": r["id"], "name": f"Dr. {r['first_name']} {r['last_name']}".strip()}
            for r in additional_docs
        ]
        if not remove_from_additional:
            names = [a["name"] for a in affected]
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "USED_AS_ADDITIONAL_SPECIALITY",
                    "can_remove_from_additional": True,
                    "message": (
                        f"'{spec_name}' is used as an additional speciality by {len(affected)} doctor(s) "
                        f"({', '.join(names[:3])}). Confirm to remove it from those doctors and {verb} it."
                    ),
                    "affected_doctors": affected,
                },
            )
        # Confirmed: remove from those doctors' additional specialities
        for a in affected:
            conn.execute(
                """
                DELETE FROM doctor_specialities
                WHERE doctor_id = ? AND speciality_id = ? AND is_primary = 0
                  AND (hospital_id = ? OR hospital_id IS NULL)
                """,
                (a["id"], spec_id, hospital_id),
            )
            removed_doctors.append(a)

    return {"removed_from_additional_doctors": removed_doctors}


def list_hospital_specialities_with_doctors(
    conn,
    hospital_id: str,
    *,
    include_inactive: bool = True,
) -> List[Dict[str, Any]]:
    """
    Returns ONLY specialities configured in `hospital_specialities` for `hospital_id`,
    with live assigned doctors derived from `doctor_specialities`.
    """
    active_filter = "" if include_inactive else "AND hs.is_active = 1"
    spec_rows = conn.execute(
        f"""
        SELECT
            hs.id AS hospital_speciality_id,
            hs.speciality_id AS id,
            COALESCE(NULLIF(trim(hs.name), ''), s.name) AS name,
            COALESCE(NULLIF(trim(hs.slug), ''), s.slug) AS slug,
            COALESCE(hs.description, s.description) AS description,
            COALESCE(hs.icon_name, s.icon_name, 'Stethoscope') AS icon_name,
            hs.is_active
        FROM hospital_specialities hs
        JOIN specialities s ON s.id = hs.speciality_id
        WHERE hs.hospital_id = ? {active_filter}
        ORDER BY lower(COALESCE(NULLIF(trim(hs.name), ''), s.name)) ASC
        """,
        (hospital_id,),
    ).fetchall()

    # Fetch all active doctor_specialities for doctors belonging to this hospital
    doc_links = conn.execute(
        """
        SELECT
            ds.speciality_id,
            ds.is_primary,
            d.id AS doctor_id,
            d.qualification,
            p.first_name,
            p.last_name,
            p.avatar_url
        FROM doctor_specialities ds
        JOIN doctors d ON ds.doctor_id = d.id
        JOIN profiles p ON d.id = p.id
        WHERE ds.is_active = 1
          AND (ds.hospital_id = ? OR d.hospital_id = ?)
        ORDER BY p.first_name ASC, p.last_name ASC
        """,
        (hospital_id, hospital_id),
    ).fetchall()

    by_spec: Dict[str, List[Dict[str, Any]]] = {}
    primary_by_spec: Dict[str, List[str]] = {}
    additional_by_spec: Dict[str, List[str]] = {}
    seen_pair: Set[Tuple[str, str]] = set()
    for r in doc_links:
        sid = r["speciality_id"]
        did = r["doctor_id"]
        if (sid, did) in seen_pair:
            continue
        seen_pair.add((sid, did))
        by_spec.setdefault(sid, []).append({
            "id": did,
            "name": f"{r['first_name']} {r['last_name']}".strip(),
            "avatar_url": r["avatar_url"],
            "qualification": r["qualification"],
            "is_primary": bool(r["is_primary"]),
        })
        if r["is_primary"]:
            primary_by_spec.setdefault(sid, []).append(did)
        else:
            additional_by_spec.setdefault(sid, []).append(did)

    result: List[Dict[str, Any]] = []
    for s in spec_rows:
        sid = s["id"]
        assigned = by_spec.get(sid, [])
        result.append({
            "id": sid,
            "hospital_speciality_id": s["hospital_speciality_id"],
            "hospital_id": hospital_id,
            "name": s["name"],
            "slug": s["slug"],
            "description": s["description"],
            "icon_name": s["icon_name"] or "Stethoscope",
            "is_active": bool(s["is_active"]),
            "assigned_doctors": assigned,
            "assigned_doctor_ids": [d["id"] for d in assigned],
            "primary_doctor_ids": primary_by_spec.get(sid, []),
            "additional_doctor_ids": additional_by_spec.get(sid, []),
            "specialists_count": len(assigned),
        })
    return result


def get_branch_active_specialities(
    conn,
    hospital_id: str,
    branch_id: str,
) -> List[Dict[str, Any]]:
    """
    Rule 4: Returns ONLY active `hospital_specialities` for `hospital_id`
    that have at least one active doctor assigned to `branch_id`.
    Never pulls from the global catalog and never includes deactivated specialities.
    """
    rows = conn.execute(
        """
        SELECT
            hs.speciality_id AS id,
            hs.id AS hospital_speciality_id,
            COALESCE(NULLIF(trim(hs.name), ''), s.name) AS name,
            COALESCE(NULLIF(trim(hs.slug), ''), s.slug) AS slug,
            COALESCE(hs.description, s.description) AS description,
            COALESCE(hs.icon_name, s.icon_name, 'Stethoscope') AS icon_name,
            COUNT(DISTINCT da.doctor_id) AS doctor_count
        FROM hospital_specialities hs
        JOIN specialities s ON s.id = hs.speciality_id
        JOIN doctor_assignments da ON da.is_active = 1 AND (
            da.speciality_id = hs.speciality_id
            OR EXISTS (
                SELECT 1 FROM doctor_specialities ds
                WHERE ds.doctor_id = da.doctor_id
                  AND ds.speciality_id = hs.speciality_id
                  AND ds.is_active = 1
                  AND (ds.hospital_id = ? OR ds.hospital_id IS NULL)
            )
        )
        JOIN branch_departments bd ON da.branch_department_id = bd.id
        WHERE hs.hospital_id = ?
          AND hs.is_active = 1
          AND bd.branch_id = ?
          AND bd.is_active = 1
        GROUP BY hs.speciality_id
        HAVING doctor_count > 0
        ORDER BY lower(COALESCE(NULLIF(trim(hs.name), ''), s.name)) ASC
        """,
        (hospital_id, hospital_id, branch_id),
    ).fetchall()
    return [dict(r) for r in rows]
