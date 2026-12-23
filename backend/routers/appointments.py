import json
import secrets
from typing import List, Optional, Dict, Any
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from catalyst_store import catalyst_store, CatalystDuplicateError, _normalize_row_from_catalyst
from auth import get_current_user, require_any_role, get_doctor_affiliated_hospital_ids, UserContext

router = APIRouter(prefix="/api", tags=["Appointments, Slots & EHR"])


def _slot_lock_key(doctor_assignment_id: str, appointment_date: str, start_time: str) -> str:
    date_part = str(appointment_date or "")[:10]
    return f"{doctor_assignment_id}_{date_part}_{start_time}"


def _branch_display_name(branch: Optional[Dict[str, Any]]) -> Optional[str]:
    if not branch:
        return None
    return branch.get("name") or branch.get("branch_name")


class BookAppointmentRequest(BaseModel):
    slot_id: str
    chief_complaint: str = Field(..., min_length=3)
    symptoms: Optional[str] = None
    consultation_type: str = Field("in_person", pattern="^(in_person|video)$")
    patient_id: Optional[str] = None  # Optional; if authenticated, uses user.user_id


class CancelAppointmentRequest(BaseModel):
    reason: str = Field(..., min_length=2)


class UpdateStatusRequest(BaseModel):
    status: str = Field(..., pattern="^(in_consultation|completed|no_show|booked)$")


class SOAPNoteRequest(BaseModel):
    appointment_id: str
    subjective: str
    objective: str
    assessment: str
    plan: str


@router.get("/slots")
def list_available_slots(
    doctor_id: Optional[str] = Query(None),
    branch_id: Optional[str] = Query(None),
    hospital_id: Optional[str] = Query(None),
    slot_date: Optional[str] = Query(None),
    user: UserContext = Depends(require_any_role),
):
    """
    Query discrete bookable slots filtered by doctor, branch, hospital, or date.
    Returns facility details and assignment-specific consultation fee.
    """
    if not user.is_super_admin:
        if user.is_hospital_admin:
            if not user.hospital_ids:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: No hospital scope assigned.")
            if hospital_id and hospital_id not in user.hospital_ids:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Cannot access slots of another hospital.")
        elif user.is_doctor:
            if doctor_id and doctor_id != user.user_id:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Cannot view another doctor's slots.")
            if hospital_id and hospital_id not in get_doctor_affiliated_hospital_ids(None, user):
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Cannot access slots of another hospital.")
        elif not user.is_patient:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Insufficient role permissions.")

    slot_where: Dict[str, Any] = {"status": "available"}
    if slot_date:
        slot_where["slot_date"] = slot_date
    slots = catalyst_store.select("appointment_slots", where=slot_where)
    if not slots:
        return []

    da_by_id = {
        da["id"]: da
        for da in catalyst_store.select("doctor_assignments", where={"is_active": True})
        if da.get("id")
    }
    doctors_by_id = {d["id"]: d for d in catalyst_store.list_all("doctors") if d.get("id")}
    users_by_id = {u["id"]: u for u in catalyst_store.list_all("users") if u.get("id")}
    bd_by_id = {bd["id"]: bd for bd in catalyst_store.list_all("branch_departments") if bd.get("id")}
    branches_by_id = {b["id"]: b for b in catalyst_store.list_all("branches") if b.get("id")}
    hospitals_by_id = {h["id"]: h for h in catalyst_store.list_all("hospitals") if h.get("id")}

    results: List[Dict[str, Any]] = []
    for s in slots:
        da = da_by_id.get(s.get("doctor_assignment_id") or "")
        if not da:
            continue
        d = doctors_by_id.get(da.get("doctor_id") or "")
        if not d:
            continue
        p = users_by_id.get(d["id"])
        if not p:
            continue
        bd = bd_by_id.get(da.get("branch_department_id") or "")
        resolved_branch_id = (bd.get("branch_id") if bd else None) or da.get("branch_id")
        b = branches_by_id.get(resolved_branch_id or "")
        if not b:
            continue
        h = hospitals_by_id.get(b.get("hospital_id") or "")
        if not h:
            continue

        # Role scoping
        if not user.is_super_admin:
            if user.is_hospital_admin:
                if h["id"] not in user.hospital_ids:
                    continue
            elif user.is_doctor:
                if d["id"] != user.user_id:
                    continue

        # Query filters
        if doctor_id and d["id"] != doctor_id:
            continue
        if branch_id and b["id"] != branch_id:
            continue
        if hospital_id and h["id"] != hospital_id:
            continue
        if slot_date and str(s.get("slot_date") or "")[:10] != slot_date:
            continue

        fee = da.get("consultation_fee") if da.get("consultation_fee") is not None else d.get("consultation_fee")
        results.append(
            {
                "slot_id": s["id"],
                "slot_date": str(s.get("slot_date") or "")[:10],
                "start_time": s.get("start_time"),
                "end_time": s.get("end_time"),
                "status": s.get("status"),
                "doctor_assignment_id": da["id"],
                "consultation_mode": da.get("consultation_mode"),
                "consultation_fee": fee,
                "doctor_id": d["id"],
                "doctor_first_name": p.get("first_name"),
                "doctor_last_name": p.get("last_name"),
                "branch_id": b["id"],
                "branch_name": _branch_display_name(b),
                "hospital_id": h["id"],
                "hospital_name": h.get("name"),
                "hospital_slug": h.get("slug"),
            }
        )

    results.sort(key=lambda r: (r["slot_date"] or "", r["start_time"] or ""))
    return results


@router.post("/appointments/book")
def book_appointment_slot(
    req: BookAppointmentRequest,
    user: UserContext = Depends(require_any_role),
):
    """
    Atomic Slot Booking Transaction (Zoho Catalyst Data Store):
    1. Verifies slot, branch, hospital, doctor assignment, and RBAC.
    2. Acquires an atomic Catalyst slot lock via slot_reservations.slot_rowid unique constraint.
    3. Freezes hospital_id, branch_id, doctor_assignment_id, speciality_id, and consultation_fee.
    4. Updates linked slot status to 'booked' and inserts appointment record.
    5. Enqueues simulated WhatsApp confirmation notice.
    """
    slot = catalyst_store.find_one("appointment_slots", id=req.slot_id)
    if not slot:
        raise HTTPException(status_code=404, detail="Appointment slot or hospital does not exist or is inactive.")

    da = catalyst_store.find_one("doctor_assignments", id=slot.get("doctor_assignment_id"))
    d = catalyst_store.find_one("doctors", id=da.get("doctor_id")) if da else None
    doc_user = catalyst_store.find_one("users", id=d["id"]) if d else None
    bd = (
        catalyst_store.find_one("branch_departments", id=da.get("branch_department_id"))
        if da and da.get("branch_department_id")
        else None
    )
    resolved_branch_id = (bd.get("branch_id") if bd else None) or (da.get("branch_id") if da else None)
    b = catalyst_store.find_one("branches", id=resolved_branch_id) if resolved_branch_id else None
    h = catalyst_store.find_one("hospitals", id=b.get("hospital_id")) if b else None

    if not da or not d or not doc_user or not b or not h or not bool(h.get("is_active", True)):
        raise HTTPException(status_code=404, detail="Appointment slot or hospital does not exist or is inactive.")
    if not bool(b.get("is_active", True)) or not bool(da.get("is_active", True)):
        raise HTTPException(status_code=400, detail="This branch or doctor assignment is inactive.")

    if not user.is_super_admin:
        if user.is_hospital_admin:
            if h["id"] not in user.hospital_ids:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Cannot book slot for another hospital.")
        elif user.is_doctor:
            if d["id"] != user.user_id:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Cannot book slot for another doctor.")
        elif not user.is_patient:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Insufficient role permissions.")

    if slot.get("status") != "available":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This slot is no longer available. It may have just been booked by another patient.",
        )

    # Determine patient_id
    patient_id = req.patient_id or (user.user_id if user else "usr-patient-arjun")
    patient = catalyst_store.find_one("users", id=patient_id)
    if not patient:
        patient_id = "usr-patient-arjun"
        patient = catalyst_store.find_one("users", id=patient_id)

    # Resolve speciality_id from assignment or doctor's primary speciality (and verify active if present)
    resolved_spec_id = da.get("speciality_id")
    if not resolved_spec_id:
        doc_specs = [
            ds
            for ds in catalyst_store.select("doctor_specialities", where={"doctor_id": d["id"], "is_active": True})
            if ds.get("hospital_id") in (h["id"], None, "")
        ]
        doc_specs.sort(key=lambda r: (0 if bool(r.get("is_primary")) else 1, str(r.get("id") or "")))
        resolved_spec_id = doc_specs[0]["speciality_id"] if doc_specs else None

    if resolved_spec_id:
        hs_row = catalyst_store.find_one("hospital_specialities", hospital_id=h["id"], speciality_id=resolved_spec_id)
        if hs_row is not None and not bool(hs_row.get("is_active", True)):
            raise HTTPException(
                status_code=422,
                detail="Cannot book: this speciality has been deactivated by the hospital.",
            )

    slot_date_str = str(slot.get("slot_date") or "")[:10]
    start_time_str = str(slot.get("start_time") or "")
    end_time_str = str(slot.get("end_time") or "")

    # Pre-check existing non-cancelled appointments for this slot
    existing_appts = catalyst_store.select(
        "appointments",
        where={
            "doctor_assignment_id": da["id"],
            "appointment_date": slot_date_str,
            "start_time": start_time_str,
        },
    )
    if any((a.get("status") or "").lower() != "cancelled" for a in existing_appts):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This time slot has already been booked.",
        )

    now_iso = datetime.now(timezone.utc).isoformat()
    appt_id = f"appt-{secrets.token_hex(8)}"
    booking_ref = f"CANTO-{slot_date_str[:4]}-{secrets.token_hex(3).upper()}"
    digital_token = f"TK-{slot_date_str.replace('-', '')[-4:]}-{secrets.token_hex(1).upper()}"
    raw_fee = da.get("consultation_fee") if da.get("consultation_fee") is not None else d.get("consultation_fee")
    fee = float(raw_fee) if raw_fee is not None else None
    branch_name = _branch_display_name(b)

    # Atomic Catalyst slot lock BEFORE inserting the appointment
    lock_key = _slot_lock_key(da["id"], slot_date_str, start_time_str)
    lock_token = f"lock-{secrets.token_hex(8)}"
    try:
        catalyst_store.acquire_slot_lock(lock_key, lock_token, appointment_id=appt_id)
    except CatalystDuplicateError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This time slot has already been booked.",
        )

    slot_marked_booked = False
    try:
        # Mark slot booked
        catalyst_store.update_by_rowid("appointment_slots", str(slot["ROWID"]), {"status": "booked"})
        slot_marked_booked = True

        # Create immutable appointment record
        catalyst_store.insert(
            "appointments",
            {
                "id": appt_id,
                "booking_reference": booking_ref,
                "digital_token": digital_token,
                "patient_id": patient_id,
                "doctor_id": d["id"],
                "hospital_id": h["id"],
                "branch_id": b["id"],
                "doctor_assignment_id": da["id"],
                "calendar_id": slot.get("calendar_id") or f"cal-{da['id']}",
                "slot_id": req.slot_id,
                "appointment_date": slot_date_str,
                "start_time": start_time_str,
                "end_time": end_time_str,
                "time_slot": f"{start_time_str}-{end_time_str}",
                "consultation_type": req.consultation_type,
                "consultation_fee": fee,
                "currency": "INR",
                "status": "booked",
                "chief_complaint": req.chief_complaint,
                "reason": req.chief_complaint or "Consultation",
                "symptoms": req.symptoms,
                "payment_status": "pending",
                "speciality_id": resolved_spec_id,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
    except CatalystDuplicateError:
        catalyst_store.release_slot_lock(lock_key)
        if slot_marked_booked:
            catalyst_store.update_by_rowid("appointment_slots", str(slot["ROWID"]), {"status": "available"})
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This time slot has already been booked.",
        )
    except Exception:
        catalyst_store.release_slot_lock(lock_key)
        if slot_marked_booked:
            catalyst_store.update_by_rowid("appointment_slots", str(slot["ROWID"]), {"status": "available"})
        raise

    # Enqueue WhatsApp confirmation notification
    notif_id = f"notif-{secrets.token_hex(8)}"
    doc_first = doc_user.get("first_name") or ""
    doc_last = doc_user.get("last_name") or ""
    doc_full_name = f"{doc_first} {doc_last}".strip()
    template_params = json.dumps(
        {
            "patient_name": patient.get("first_name") if patient and patient.get("first_name") else "Patient",
            "booking_reference": booking_ref,
            "doctor_name": doc_full_name,
            "hospital_name": h.get("name"),
            "branch_name": branch_name,
            "date": slot_date_str,
            "time": start_time_str,
        }
    )

    catalyst_store.insert(
        "whatsapp_notifications",
        {
            "id": notif_id,
            "appointment_id": appt_id,
            "patient_id": patient_id,
            "patient_phone": (patient.get("phone") if patient and patient.get("phone") else ""),
            "template_id": "canto_appointment_confirmed_v1",
            "template_params": template_params,
            "simulated_message_id": f"sim_cpaas_{secrets.token_hex(6)}",
            "status": "delivered",
            "notification_status": "delivered",
            "attempt_count": 1,
            "submitted_at": now_iso,
            "delivered_at": now_iso,
            "created_at": now_iso,
        },
    )

    return {
        "success": True,
        "appointment_id": appt_id,
        "booking_reference": booking_ref,
        "digital_token": digital_token,
        "appointment": {
            "id": appt_id,
            "booking_reference": booking_ref,
            "digital_token": digital_token,
            "appointment_date": slot_date_str,
            "start_time": start_time_str,
            "end_time": end_time_str,
            "consultation_type": req.consultation_type,
            "consultation_fee": fee,
            "currency": "INR",
            "status": "booked",
            "chief_complaint": req.chief_complaint,
            "hospital_name": h.get("name"),
            "branch_name": branch_name,
            "doctor_name": doc_full_name,
        },
    }


@router.post("/appointments/{id}/cancel")
def cancel_appointment(
    id: str,
    req: CancelAppointmentRequest,
    user: UserContext = Depends(get_current_user),
):
    """
    Atomic Cancellation & Slot Recycling Transaction:
    1. Sets appointment status to 'cancelled', recording reason and timestamp.
    2. Releases the atomic Catalyst slot lock so the slot immediately becomes available again.
    3. Frees any linked appointment_slots row back to 'available'.
    4. Enqueues cancellation WhatsApp notice.
    """
    appt = catalyst_store.find_one("appointments", id=id)
    if not appt:
        raise HTTPException(status_code=404, detail="Appointment not found.")

    if not user.is_super_admin:
        if user.is_hospital_admin:
            if appt.get("hospital_id") not in user.hospital_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot cancel appointment of another hospital.",
                )
        elif user.is_doctor:
            if appt.get("doctor_id") != user.user_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot cancel another doctor's appointment.",
                )
        elif user.is_patient:
            if appt.get("patient_id") != user.user_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot cancel another patient's appointment.",
                )
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Insufficient role permissions.",
            )

    if appt.get("status") in ("completed", "cancelled", "no_show"):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot cancel an appointment with status: {appt.get('status')}",
        )

    pat_id = appt.get("patient_id")
    pat_user = (
        catalyst_store.find_one("users", id=pat_id)
        if pat_id and pat_id not in ("", "guest")
        else None
    )
    first_name = (pat_user.get("first_name") if pat_user and pat_user.get("first_name") else None) or appt.get("patient_name")
    phone = appt.get("patient_phone") or (pat_user.get("phone") if pat_user else None) or ""

    now_iso = datetime.now(timezone.utc).isoformat()

    # Update appointment status to cancelled
    catalyst_store.update_by_rowid(
        "appointments",
        str(appt["ROWID"]),
        {
            "status": "cancelled",
            "cancellation_reason": req.reason,
            "cancelled_at": now_iso,
            "cancelled_by": user.user_id if user else None,
            "updated_at": now_iso,
        },
    )

    # Free linked slot if present in appointment_slots
    if appt.get("slot_id"):
        slot_row = catalyst_store.find_one("appointment_slots", id=appt["slot_id"])
        if slot_row:
            catalyst_store.update_by_rowid("appointment_slots", str(slot_row["ROWID"]), {"status": "available"})

    # Release atomic Catalyst slot lock so the slot immediately becomes available again
    if appt.get("doctor_assignment_id") and appt.get("appointment_date") and appt.get("start_time"):
        lock_key = _slot_lock_key(appt["doctor_assignment_id"], appt["appointment_date"], appt["start_time"])
        catalyst_store.release_slot_lock(lock_key)

    # Enqueue WhatsApp cancellation notice
    notif_id = f"notif-cancel-{secrets.token_hex(6)}"
    catalyst_store.insert(
        "whatsapp_notifications",
        {
            "id": notif_id,
            "appointment_id": id,
            "patient_id": pat_id or "",
            "patient_phone": phone,
            "template_id": "canto_appointment_cancelled_v1",
            "template_params": json.dumps(
                {
                    "patient_name": first_name,
                    "booking_reference": appt.get("booking_reference"),
                    "date": str(appt.get("appointment_date") or "")[:10],
                    "reason": req.reason,
                }
            ),
            "simulated_message_id": f"sim_cpaas_cancel_{secrets.token_hex(6)}",
            "status": "delivered",
            "notification_status": "delivered",
            "attempt_count": 1,
            "submitted_at": now_iso,
            "delivered_at": now_iso,
            "created_at": now_iso,
        },
    )

    return {
        "success": True,
        "message": "Appointment cancelled and slot immediately released for booking.",
        "slot_freed": True,
    }


@router.get("/appointments")
def list_appointments(
    hospital_id: Optional[str] = Query(None),
    branch_id: Optional[str] = Query(None),
    doctor_id: Optional[str] = Query(None),
    patient_id: Optional[str] = Query(None),
    appt_status: Optional[str] = Query(None, alias="status"),
    start_date: Optional[str] = Query(None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    end_date: Optional[str] = Query(None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    search: Optional[str] = Query(None),
    sort_by: str = Query("date_time", pattern="^(date_time|patient|doctor|branch|status)$"),
    sort_dir: str = Query("desc", pattern="^(asc|desc)$"),
    page: Optional[int] = Query(None, ge=1),
    page_size: int = Query(25, ge=1, le=200),
    paginated: bool = Query(False),
    user: UserContext = Depends(require_any_role),
):
    """
    List appointments with strict tenant and role scoping, inclusive date-range filter
    (Asia/Kolkata YYYY-MM-DD), stable server-side sorting, and optional pagination.
    """
    if start_date and end_date and end_date < start_date:
        raise HTTPException(
            status_code=422,
            detail="end_date must be on or after start_date.",
        )
    if not user.is_super_admin:
        if user.is_hospital_admin:
            if not user.hospital_ids:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: No hospital scope assigned.")
            if hospital_id and hospital_id not in user.hospital_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot view appointments for another hospital.",
                )
        elif user.is_doctor:
            if doctor_id and doctor_id != user.user_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot view appointments for another doctor.",
                )
            if hospital_id and hospital_id not in get_doctor_affiliated_hospital_ids(None, user):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot view appointments for another hospital.",
                )
        elif user.is_patient:
            if patient_id and patient_id != user.user_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot view another patient's appointments.",
                )
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Insufficient role permissions.",
            )

    if not catalyst_store.is_test_mode and hospital_id:
        escape_zcql = lambda v: str(v or "").replace("\\", "\\\\").replace("'", "''")
        clauses = [f"hospital_id = '{escape_zcql(hospital_id)}'"]
        if start_date:
            clauses.append(f"appointment_date >= '{escape_zcql(start_date)}'")
        if end_date:
            clauses.append(f"appointment_date <= '{escape_zcql(end_date)}'")
        if appt_status and appt_status != "all":
            clauses.append(f"status = '{escape_zcql(appt_status)}'")
        where_sql = " AND ".join(clauses)
        try:
            raw_zcql = catalyst_store.transport.zcql_query(
                f"SELECT * FROM appointments WHERE {where_sql} LIMIT 300"
            )
            appts = [
                _normalize_row_from_catalyst(
                    "appointments",
                    (r.get("appointments") if isinstance(r, dict) and "appointments" in r else r),
                )
                for r in raw_zcql
            ]
        except Exception:
            appts = catalyst_store.list_all("appointments")
    else:
        appts = catalyst_store.list_all("appointments")

    if not appts:
        if paginated or page is not None:
            return {"items": [], "total": 0, "page": page or 1, "page_size": page_size, "total_pages": 1, "total_fee": 0.0}
        return []

    batch = catalyst_store.fetch_parallel(
        [
            "users",
            "doctors",
            "hospitals",
            "branches",
            "doctor_assignments",
            "hospital_specialities",
            "specialities",
        ]
    )
    users_by_id = {u["id"]: u for u in batch["users"] if u.get("id")}
    doctors_by_id = {d["id"]: d for d in batch["doctors"] if d.get("id")}
    hospitals_by_id = {h["id"]: h for h in batch["hospitals"] if h.get("id")}
    branches_by_id = {b["id"]: b for b in batch["branches"] if b.get("id")}
    da_by_id = {da["id"]: da for da in batch["doctor_assignments"] if da.get("id")}
    # Join hospital_specialities WITHOUT filtering is_active so renames propagate & deactivated stay visible
    hs_by_key = {
        (hs.get("hospital_id"), hs.get("speciality_id")): hs
        for hs in batch["hospital_specialities"]
        if hs.get("hospital_id") and hs.get("speciality_id")
    }
    spec_by_id = {sp["id"]: sp for sp in batch["specialities"] if sp.get("id")}

    filtered: List[Dict[str, Any]] = []
    for a in appts:
        # Role-enforced scoping
        if not user.is_super_admin:
            if user.is_hospital_admin:
                if a.get("hospital_id") not in user.hospital_ids:
                    continue
            elif user.is_doctor:
                if a.get("doctor_id") != user.user_id:
                    continue
            elif user.is_patient:
                if a.get("patient_id") != user.user_id:
                    continue

        # Additional query filters
        if hospital_id and a.get("hospital_id") != hospital_id:
            continue
        if branch_id and a.get("branch_id") != branch_id:
            continue
        if doctor_id and a.get("doctor_id") != doctor_id:
            continue
        if patient_id and a.get("patient_id") != patient_id:
            continue
        if appt_status and a.get("status") != appt_status:
            continue
        appt_date_str = str(a.get("appointment_date") or "")[:10]
        if start_date and (not appt_date_str or appt_date_str < start_date):
            continue
        if end_date and (not appt_date_str or appt_date_str > end_date):
            continue

        # Required joins: doctors, doc profile, hospitals, branches
        d = doctors_by_id.get(a.get("doctor_id") or "")
        doc_p = users_by_id.get(d["id"]) if d else None
        h = hospitals_by_id.get(a.get("hospital_id") or "")
        b = branches_by_id.get(a.get("branch_id") or "")
        if not d or not doc_p or not h or not b:
            continue

        filtered.append(a)

    filtered.sort(
        key=lambda a: (str(a.get("appointment_date") or "")[:10], str(a.get("start_time") or "")),
        reverse=True,
    )

    result: List[Dict[str, Any]] = []
    for a in filtered:
        pat_id = a.get("patient_id")
        pat_p = users_by_id.get(pat_id) if pat_id and pat_id not in ("", "guest") else None
        pat_p_full = (
            f"{pat_p.get('first_name') or ''} {pat_p.get('last_name') or ''}".strip()
            if pat_p and (pat_p.get("first_name") is not None or pat_p.get("last_name") is not None)
            else None
        )
        resolved_patient_full_name = a.get("patient_name") or pat_p_full or "Patient"
        resolved_patient_first_name = (
            (a.get("patient_first_name") or None)
            or (pat_p.get("first_name") if pat_p else None)
            or a.get("patient_name")
        )
        resolved_patient_last_name = (
            (a.get("patient_last_name") or None)
            or (pat_p.get("last_name") if pat_p else None)
            or ""
        )
        resolved_patient_email = (
            (a.get("patient_email") or None)
            or (pat_p.get("email") if pat_p else None)
            or ""
        )
        resolved_patient_phone = (
            (a.get("patient_phone") or None)
            or (pat_p.get("phone") if pat_p else None)
            or ""
        )

        d = doctors_by_id[a["doctor_id"]]
        doc_p = users_by_id[d["id"]]
        h = hospitals_by_id[a["hospital_id"]]
        b = branches_by_id[a["branch_id"]]
        branch_name = _branch_display_name(b)

        da = da_by_id.get(a.get("doctor_assignment_id") or "")
        resolved_spec_id = a.get("speciality_id") or (da.get("speciality_id") if da else None)
        hs = hs_by_key.get((a.get("hospital_id"), resolved_spec_id)) if resolved_spec_id else None
        sp = spec_by_id.get(resolved_spec_id) if resolved_spec_id else None
        hs_name = (hs.get("name") or "").strip() if hs else ""
        speciality_name = hs_name or (sp.get("name") if sp else None)

        result.append(
            {
                "id": a["id"],
                "booking_reference": a.get("booking_reference"),
                "patient_id": a.get("patient_id"),
                "patient_name": resolved_patient_full_name,
                "patient_phone": resolved_patient_phone,
                "patient": {
                    "id": a.get("patient_id"),
                    "first_name": resolved_patient_first_name,
                    "last_name": resolved_patient_last_name,
                    "email": resolved_patient_email,
                    "phone": resolved_patient_phone,
                },
                "doctor_id": a.get("doctor_id"),
                "doctor": {
                    "id": a.get("doctor_id"),
                    "first_name": doc_p.get("first_name"),
                    "last_name": doc_p.get("last_name"),
                    "qualification": d.get("qualification"),
                    "speciality": speciality_name,
                },
                "speciality_id": resolved_spec_id,
                "speciality_name": speciality_name,
                "hospital_id": a.get("hospital_id"),
                "hospital": {
                    "id": a.get("hospital_id"),
                    "name": h.get("name"),
                    "slug": h.get("slug"),
                },
                "branch_id": a.get("branch_id"),
                "branch_name": branch_name,
                "branch": {
                    "id": a.get("branch_id"),
                    "name": branch_name,
                    "code": b.get("code"),
                },
                "doctor_assignment_id": a.get("doctor_assignment_id"),
                "slot_id": a.get("slot_id"),
                "appointment_date": str(a.get("appointment_date") or "")[:10],
                "start_time": a.get("start_time"),
                "end_time": a.get("end_time"),
                "consultation_type": a.get("consultation_type"),
                "consultation_fee": a.get("consultation_fee"),
                "currency": a.get("currency"),
                "status": a.get("status"),
                "chief_complaint": a.get("chief_complaint"),
                "symptoms": a.get("symptoms"),
                "cancellation_reason": a.get("cancellation_reason"),
                "cancelled_at": a.get("cancelled_at"),
                "payment_status": a.get("payment_status"),
                "created_at": a.get("created_at"),
            }
        )
    search_q = (search or "").strip().lower()
    if search_q:
        result = [
            item for item in result
            if search_q in (item.get("patient_name") or "").lower()
            or search_q in (item.get("patient_phone") or "").lower()
            or search_q in (item.get("booking_reference") or "").lower()
            or search_q in f"{item['doctor'].get('first_name') or ''} {item['doctor'].get('last_name') or ''}".lower()
            or search_q in (item.get("branch_name") or "").lower()
        ]

    def _sort_key(item: Dict[str, Any]):
        dt_tie = (str(item.get("appointment_date") or "")[:10], str(item.get("start_time") or ""), str(item.get("id") or ""))
        if sort_by == "patient":
            return ((item.get("patient_name") or "").strip().lower(), *dt_tie)
        if sort_by == "doctor":
            doc_name = f"{item['doctor'].get('first_name') or ''} {item['doctor'].get('last_name') or ''}".strip().lower()
            return (doc_name, *dt_tie)
        if sort_by == "branch":
            return ((item.get("branch_name") or "").strip().lower(), *dt_tie)
        if sort_by == "status":
            return ((item.get("status") or "").strip().lower(), *dt_tie)
        return dt_tie

    result.sort(key=_sort_key, reverse=(sort_dir == "desc"))

    if paginated or page is not None:
        total_count = len(result)
        cur_page = page or 1
        total_pages = max(1, (total_count + page_size - 1) // page_size)
        offset = (cur_page - 1) * page_size
        page_items = result[offset : offset + page_size]
        total_fee = sum(float(x["consultation_fee"]) for x in result if x.get("consultation_fee") is not None)
        return {
            "items": page_items,
            "total": total_count,
            "page": cur_page,
            "page_size": page_size,
            "total_pages": total_pages,
            "total_fee": total_fee,
        }
    return result


@router.get("/appointments/{id}")
def get_appointment_details(
    id: str,
    user: UserContext = Depends(get_current_user),
):
    """
    Retrieve single appointment details.
    Enforces tenant boundaries: hospital admins can only view their hospital's appointments.
    Joins hospital_specialities WITHOUT filtering is_active so renames propagate
    and deactivated specialities stay visible on past appointments.
    """
    appt = catalyst_store.find_one("appointments", id=id)
    if not appt:
        raise HTTPException(status_code=404, detail="Appointment not found.")

    if not user.is_super_admin:
        if user.is_hospital_admin:
            if appt.get("hospital_id") not in user.hospital_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot access appointment of another hospital.",
                )
        elif user.is_doctor:
            if user.user_id != appt.get("doctor_id"):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot access appointment of another doctor.",
                )
        elif user.is_patient:
            if user.user_id != appt.get("patient_id"):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot access another patient's appointment.",
                )
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Insufficient role permissions.",
            )

    da = (
        catalyst_store.find_one("doctor_assignments", id=appt["doctor_assignment_id"])
        if appt.get("doctor_assignment_id")
        else None
    )
    resolved_spec_id = appt.get("speciality_id") or (da.get("speciality_id") if da else None)
    speciality_name = None
    if resolved_spec_id:
        hs = catalyst_store.find_one(
            "hospital_specialities",
            hospital_id=appt.get("hospital_id"),
            speciality_id=resolved_spec_id,
        )
        hs_name = (hs.get("name") or "").strip() if hs else ""
        if hs_name:
            speciality_name = hs_name
        else:
            sp = catalyst_store.find_one("specialities", id=resolved_spec_id)
            speciality_name = sp.get("name") if sp else None

    out = dict(appt)
    out["speciality_name"] = speciality_name
    if out.get("branch_id"):
        b = catalyst_store.find_one("branches", id=out["branch_id"])
        if b:
            out["branch_name"] = _branch_display_name(b)
    return out


@router.post("/appointments/{id}/status")
def update_appointment_status(
    id: str,
    req: UpdateStatusRequest,
    user: UserContext = Depends(require_any_role),
):
    """
    Updates appointment state (e.g. in_consultation, completed, no_show, booked).
    Enforces tenant boundaries for hospital administrators and doctors.
    """
    appt = catalyst_store.find_one("appointments", id=id)
    if not appt:
        raise HTTPException(status_code=404, detail="Appointment not found.")

    if not user.is_super_admin:
        if user.is_hospital_admin:
            if appt.get("hospital_id") not in user.hospital_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot modify appointment of another hospital.",
                )
        elif user.is_doctor:
            if user.user_id != appt.get("doctor_id"):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot modify another doctor's appointment.",
                )
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Only hospital administrators or the assigned doctor may update appointment status.",
            )

    now_iso = datetime.now(timezone.utc).isoformat()
    catalyst_store.update_by_rowid(
        "appointments",
        str(appt["ROWID"]),
        {"status": req.status, "updated_at": now_iso},
    )
    return {"success": True, "status": req.status}


@router.post("/consultations/soap")
def save_soap_notes(
    req: SOAPNoteRequest,
    user: UserContext = Depends(get_current_user),
):
    """
    Saves SOAP clinical documentation in EHR and marks consultation completed.
    """
    appt = catalyst_store.find_one("appointments", id=req.appointment_id)
    if not appt:
        raise HTTPException(status_code=404, detail="Appointment not found.")

    if not user.is_super_admin:
        if user.is_hospital_admin:
            if appt.get("hospital_id") not in user.hospital_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot record SOAP notes for another hospital.",
                )
        elif user.is_doctor:
            if user.user_id != appt.get("doctor_id"):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot record SOAP notes for another doctor's consultation.",
                )
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Only clinicians or hospital administrators may record SOAP notes.",
            )

    now_iso = datetime.now(timezone.utc).isoformat()
    existing_cons = catalyst_store.find_one("consultations", appointment_id=req.appointment_id)
    if existing_cons:
        cons_id = existing_cons["id"]
        catalyst_store.update_by_rowid(
            "consultations",
            str(existing_cons["ROWID"]),
            {
                "status": "completed",
                "clinical_summary": req.assessment,
                "updated_at": now_iso,
            },
        )
    else:
        cons_id = f"cons-{secrets.token_hex(6)}"
        catalyst_store.insert(
            "consultations",
            {
                "id": cons_id,
                "appointment_id": req.appointment_id,
                "patient_id": appt.get("patient_id") or "guest",
                "doctor_id": appt["doctor_id"],
                "status": "completed",
                "clinical_summary": req.assessment,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )

    # Save SOAP notes
    for stype, content in [
        ("subjective", req.subjective),
        ("objective", req.objective),
        ("assessment", req.assessment),
        ("plan", req.plan),
    ]:
        note_id = f"note-{secrets.token_hex(6)}"
        catalyst_store.insert(
            "consultation_notes",
            {
                "id": note_id,
                "consultation_id": cons_id,
                "soap_type": stype,
                "note_content": content,
                "is_private_to_clinicians": False,
                "created_at": now_iso,
            },
        )

    # Mark appointment completed
    catalyst_store.update_by_rowid(
        "appointments",
        str(appt["ROWID"]),
        {"status": "completed", "updated_at": now_iso},
    )

    return {"success": True, "consultation_id": cons_id}
