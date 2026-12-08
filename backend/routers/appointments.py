import json
import secrets
from typing import List, Optional, Dict, Any
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from database import get_db
from auth import get_current_user, require_any_role, get_doctor_affiliated_hospital_ids, UserContext

router = APIRouter(prefix="/api", tags=["Appointments, Slots & EHR"])

class BookAppointmentRequest(BaseModel):
    slot_id: str
    chief_complaint: str = Field(..., min_length=3)
    symptoms: Optional[str] = None
    consultation_type: str = Field("in_person", pattern="^(in_person|video)$")
    patient_id: Optional[str] = None # Optional; if authenticated, uses user.user_id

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
    user: UserContext = Depends(require_any_role)
):
    """
    Query discrete bookable slots filtered by doctor, branch, hospital, or date.
    Returns facility details and assignment-specific consultation fee.
    """
    with get_db() as conn:
        if not user.is_super_admin:
            if user.is_hospital_admin:
                if not user.hospital_ids:
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: No hospital scope assigned.")
                if hospital_id and hospital_id not in user.hospital_ids:
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Cannot access slots of another hospital.")
            elif user.is_doctor:
                if doctor_id and doctor_id != user.user_id:
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Cannot view another doctor's slots.")
                if hospital_id and hospital_id not in get_doctor_affiliated_hospital_ids(conn, user):
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Cannot access slots of another hospital.")
            elif not user.is_patient:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Insufficient role permissions.")

        query = """
            SELECT 
                s.id as slot_id, s.slot_date, s.start_time, s.end_time, s.status,
                da.id as doctor_assignment_id, da.consultation_mode,
                COALESCE(da.consultation_fee, d.consultation_fee) as consultation_fee,
                d.id as doctor_id, p.first_name as doctor_first_name, p.last_name as doctor_last_name,
                b.id as branch_id, b.name as branch_name,
                h.id as hospital_id, h.name as hospital_name, h.slug as hospital_slug
            FROM appointment_slots s
            JOIN doctor_assignments da ON s.doctor_assignment_id = da.id
            JOIN doctors d ON da.doctor_id = d.id
            JOIN profiles p ON d.id = p.id
            JOIN branch_departments bd ON da.branch_department_id = bd.id
            JOIN branches b ON bd.branch_id = b.id
            JOIN hospitals h ON b.hospital_id = h.id
            WHERE s.status = 'available' AND da.is_active = 1
        """
        params = []

        if not user.is_super_admin:
            if user.is_hospital_admin:
                placeholders = ",".join("?" for _ in user.hospital_ids)
                query += f" AND h.id IN ({placeholders})"
                params.extend(list(user.hospital_ids))
            elif user.is_doctor:
                query += " AND d.id = ?"
                params.append(user.user_id)

        if doctor_id:
            query += " AND d.id = ?"
            params.append(doctor_id)
        if branch_id:
            query += " AND b.id = ?"
            params.append(branch_id)
        if hospital_id:
            query += " AND h.id = ?"
            params.append(hospital_id)
        if slot_date:
            query += " AND s.slot_date = ?"
            params.append(slot_date)

        query += " ORDER BY s.slot_date ASC, s.start_time ASC"
        rows = conn.execute(query, params).fetchall()

        return [dict(r) for r in rows]

@router.post("/appointments/book")
def book_appointment_slot(
    req: BookAppointmentRequest,
    user: UserContext = Depends(require_any_role)
):
    """
    Atomic Slot Booking Transaction:
    1. Verifies slot availability under an exclusive write lock.
    2. Freezes hospital_id, branch_id, doctor_assignment_id, and consultation_fee at booking time.
    3. Atomically sets slot status to 'booked'.
    4. Enqueues local simulated WhatsApp confirmation notice.
    5. Protected against double-booking by SQLite partial unique index.
    """
    with get_db(immediate=True) as conn:
        # 1. Fetch slot with write lock
        slot = conn.execute(
            """
            SELECT s.*, da.doctor_id, da.branch_department_id, da.speciality_id as assignment_speciality_id,
                   da.is_active as assignment_is_active,
                   COALESCE(da.consultation_fee, d.consultation_fee) as fee,
                   bd.branch_id, b.hospital_id, b.is_active as branch_is_active,
                   p.first_name as doc_first_name, p.last_name as doc_last_name,
                   b.name as branch_name, h.name as hospital_name, h.is_active as hospital_is_active
            FROM appointment_slots s
            JOIN doctor_assignments da ON s.doctor_assignment_id = da.id
            JOIN doctors d ON da.doctor_id = d.id
            JOIN profiles p ON d.id = p.id
            JOIN branch_departments bd ON da.branch_department_id = bd.id
            JOIN branches b ON bd.branch_id = b.id
            JOIN hospitals h ON b.hospital_id = h.id
            WHERE s.id = ?
            """,
            (req.slot_id,)
        ).fetchone()

        if not slot or not slot["hospital_is_active"]:
            raise HTTPException(status_code=404, detail="Appointment slot or hospital does not exist or is inactive.")
        if not slot["branch_is_active"] or not slot["assignment_is_active"]:
            raise HTTPException(status_code=400, detail="This branch or doctor assignment is inactive.")

        if not user.is_super_admin:
            if user.is_hospital_admin:
                if slot["hospital_id"] not in user.hospital_ids:
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Cannot book slot for another hospital.")
            elif user.is_doctor:
                if slot["doctor_id"] != user.user_id:
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Cannot book slot for another doctor.")
            elif not user.is_patient:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Insufficient role permissions.")

        if slot["status"] != "available":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This slot is no longer available. It may have just been booked by another patient."
            )

        # Determine patient_id
        patient_id = req.patient_id or (user.user_id if user else "usr-patient-arjun")
        patient = conn.execute("SELECT * FROM profiles WHERE id = ?", (patient_id,)).fetchone()
        if not patient:
            # Fallback to default demo patient
            patient_id = "usr-patient-arjun"
            patient = conn.execute("SELECT * FROM profiles WHERE id = ?", (patient_id,)).fetchone()

        # Resolve speciality_id from assignment or doctor's primary speciality (and verify active if present)
        resolved_spec_id = slot["assignment_speciality_id"]
        if not resolved_spec_id:
            prim_row = conn.execute(
                """
                SELECT speciality_id FROM doctor_specialities
                WHERE doctor_id = ? AND is_active = 1 AND (hospital_id = ? OR hospital_id IS NULL)
                ORDER BY is_primary DESC LIMIT 1
                """,
                (slot["doctor_id"], slot["hospital_id"]),
            ).fetchone()
            resolved_spec_id = prim_row["speciality_id"] if prim_row else None

        if resolved_spec_id:
            hs_active = conn.execute(
                "SELECT is_active FROM hospital_specialities WHERE hospital_id = ? AND speciality_id = ?",
                (slot["hospital_id"], resolved_spec_id),
            ).fetchone()
            if hs_active is not None and not bool(hs_active["is_active"]):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Cannot book: this speciality has been deactivated by the hospital.",
                )

        # 2. Mark slot booked
        conn.execute(
            "UPDATE appointment_slots SET status = 'booked' WHERE id = ?",
            (req.slot_id,)
        )

        # 3. Create Immutable Appointment Record
        now_iso = datetime.now(timezone.utc).isoformat()
        appt_id = f"appt-{secrets.token_hex(8)}"
        booking_ref = f"CANTO-{slot['slot_date'][:4]}-{secrets.token_hex(3).upper()}"
        digital_token = f"TK-{slot['slot_date'].replace('-', '')[-4:]}-{secrets.token_hex(2).upper()}"

        conn.execute(
            """
            INSERT INTO appointments (
                id, booking_reference, digital_token, patient_id, doctor_id, hospital_id, branch_id,
                doctor_assignment_id, slot_id, appointment_date, start_time, end_time,
                consultation_type, consultation_fee, currency, status, chief_complaint,
                symptoms, payment_status, speciality_id, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                appt_id, booking_ref, digital_token, patient_id, slot["doctor_id"], slot["hospital_id"],
                slot["branch_id"], slot["doctor_assignment_id"], req.slot_id, slot["slot_date"],
                slot["start_time"], slot["end_time"], req.consultation_type, slot["fee"],
                "INR", "booked", req.chief_complaint, req.symptoms, "pending", resolved_spec_id, now_iso, now_iso
            )
        )

        # 4. Enqueue Local WhatsApp Confirmation Notification
        notif_id = f"notif-{secrets.token_hex(8)}"
        template_params = json.dumps({
            "patient_name": patient["first_name"] if patient else "Patient",
            "booking_reference": booking_ref,
            "doctor_name": f"{slot['doc_first_name']} {slot['doc_last_name']}",
            "hospital_name": slot["hospital_name"],
            "branch_name": slot["branch_name"],
            "date": slot["slot_date"],
            "time": slot["start_time"]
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
                notif_id, appt_id, patient_id,
                patient["phone"] if patient and patient["phone"] else "+91 99001 23456",
                "canto_appointment_confirmed_v1", template_params,
                f"sim_cpaas_{secrets.token_hex(6)}", "delivered", 1, now_iso, now_iso, now_iso
            )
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
                "appointment_date": slot["slot_date"],
                "start_time": slot["start_time"],
                "end_time": slot["end_time"],
                "consultation_type": req.consultation_type,
                "consultation_fee": slot["fee"],
                "currency": "INR",
                "status": "booked",
                "chief_complaint": req.chief_complaint,
                "hospital_name": slot["hospital_name"],
                "branch_name": slot["branch_name"],
                "doctor_name": f"{slot['doc_first_name']} {slot['doc_last_name']}"
            }
        }

@router.post("/appointments/{id}/cancel")
def cancel_appointment(
    id: str,
    req: CancelAppointmentRequest,
    user: UserContext = Depends(get_current_user)
):
    """
    Atomic Cancellation & Slot Recycling Transaction:
    1. Sets appointment status to 'cancelled', recording reason and timestamp.
    2. Atomically frees the linked slot back to 'available'.
    3. Because partial unique index excludes 'cancelled', new patients can rebook this slot.
    4. Enqueues cancellation WhatsApp notice.
    """
    with get_db(immediate=True) as conn:
        appt = conn.execute(
            """
            SELECT a.*, 
                   COALESCE(p.first_name, a.patient_name) as first_name, 
                   COALESCE(p.last_name, '') as last_name, 
                   COALESCE(a.patient_phone, p.phone) as phone
            FROM appointments a
            LEFT JOIN profiles p ON a.patient_id = p.id AND a.patient_id != ''
            WHERE a.id = ?
            """,
            (id,)
        ).fetchone()

        if not appt:
            raise HTTPException(status_code=404, detail="Appointment not found.")

        if not user.is_super_admin:
            if user.is_hospital_admin:
                if appt["hospital_id"] not in user.hospital_ids:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot cancel appointment of another hospital."
                    )
            elif user.is_doctor:
                if appt["doctor_id"] != user.user_id:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot cancel another doctor's appointment."
                    )
            elif user.is_patient:
                if appt["patient_id"] != user.user_id:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot cancel another patient's appointment."
                    )
            else:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Insufficient role permissions."
                )

        if appt["status"] in ("completed", "cancelled", "no_show"):
            raise HTTPException(
                status_code=400,
                detail=f"Cannot cancel an appointment with status: {appt['status']}"
            )

        now_iso = datetime.now(timezone.utc).isoformat()

        # Update appointment
        conn.execute(
            """
            UPDATE appointments
            SET status = 'cancelled', cancellation_reason = ?, cancelled_at = ?,
                cancelled_by = ?, updated_at = ?
            WHERE id = ?
            """,
            (req.reason, now_iso, user.user_id if user else None, now_iso, id)
        )

        # Free linked slot
        conn.execute(
            "UPDATE appointment_slots SET status = 'available' WHERE id = ?",
            (appt["slot_id"],)
        )

        # Enqueue WhatsApp cancellation notice
        notif_id = f"notif-cancel-{secrets.token_hex(6)}"
        conn.execute(
            """
            INSERT INTO whatsapp_notifications (
                id, appointment_id, patient_id, patient_phone, template_id,
                template_params, simulated_message_id, status, attempt_count,
                submitted_at, delivered_at, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                notif_id, id, appt["patient_id"],
                appt["phone"] or "+91 99001 23456",
                "canto_appointment_cancelled_v1",
                json.dumps({
                    "patient_name": appt["first_name"],
                    "booking_reference": appt["booking_reference"],
                    "date": appt["appointment_date"],
                    "reason": req.reason
                }),
                f"sim_cpaas_cancel_{secrets.token_hex(6)}",
                "delivered", 1, now_iso, now_iso, now_iso
            )
        )

        return {
            "success": True,
            "message": "Appointment cancelled and slot immediately released for booking.",
            "slot_freed": True
        }

@router.get("/appointments")
def list_appointments(
    hospital_id: Optional[str] = Query(None),
    branch_id: Optional[str] = Query(None),
    doctor_id: Optional[str] = Query(None),
    patient_id: Optional[str] = Query(None),
    appt_status: Optional[str] = Query(None, alias="status"),
    user: UserContext = Depends(require_any_role)
):
    """
    List appointments with strict database-backed tenant and role scoping.
    - Patient sees their own bookings.
    - Doctor sees their assigned queue only.
    - Hospital Admin sees all appointments for their hospital.
    """
    with get_db() as conn:
        if not user.is_super_admin:
            if user.is_hospital_admin:
                if not user.hospital_ids:
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: No hospital scope assigned.")
                if hospital_id and hospital_id not in user.hospital_ids:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot view appointments for another hospital."
                    )
            elif user.is_doctor:
                if doctor_id and doctor_id != user.user_id:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot view appointments for another doctor."
                    )
                if hospital_id and hospital_id not in get_doctor_affiliated_hospital_ids(conn, user):
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot view appointments for another hospital."
                    )
            elif user.is_patient:
                if patient_id and patient_id != user.user_id:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot view another patient's appointments."
                    )
            else:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Insufficient role permissions."
                )

        query = """
            SELECT 
                a.*,
                COALESCE(a.patient_name, pat_p.first_name || ' ' || pat_p.last_name, 'Patient') as resolved_patient_full_name,
                COALESCE(NULLIF(a.patient_first_name, ''), pat_p.first_name, a.patient_name) as resolved_patient_first_name,
                COALESCE(NULLIF(a.patient_last_name, ''), pat_p.last_name, '') as resolved_patient_last_name,
                COALESCE(NULLIF(a.patient_email, ''), pat_p.email, '') as resolved_patient_email,
                COALESCE(NULLIF(a.patient_phone, ''), pat_p.phone, '') as resolved_patient_phone,
                doc_p.first_name as doctor_first_name, doc_p.last_name as doctor_last_name,
                d.qualification as doctor_qualification,
                h.name as hospital_name, h.slug as hospital_slug,
                b.name as branch_name, b.code as branch_code,
                COALESCE(a.speciality_id, da.speciality_id) as resolved_speciality_id,
                COALESCE(NULLIF(trim(hs.name), ''), sp.name) as speciality_name
            FROM appointments a
            LEFT JOIN profiles pat_p ON a.patient_id = pat_p.id AND a.patient_id != ''
            JOIN doctors d ON a.doctor_id = d.id
            JOIN profiles doc_p ON d.id = doc_p.id
            JOIN hospitals h ON a.hospital_id = h.id
            JOIN branches b ON a.branch_id = b.id
            LEFT JOIN doctor_assignments da ON a.doctor_assignment_id = da.id
            LEFT JOIN hospital_specialities hs
                ON hs.hospital_id = a.hospital_id AND hs.speciality_id = COALESCE(a.speciality_id, da.speciality_id)
            LEFT JOIN specialities sp ON COALESCE(a.speciality_id, da.speciality_id) = sp.id
            WHERE 1=1
        """
        params = []

        # Database-enforced role filtering
        if not user.is_super_admin:
            if user.is_hospital_admin:
                h_ids = list(user.hospital_ids)
                placeholders = ",".join("?" for _ in h_ids)
                query += f" AND a.hospital_id IN ({placeholders})"
                params.extend(h_ids)
            elif user.is_doctor:
                query += " AND a.doctor_id = ?"
                params.append(user.user_id)
            elif user.is_patient:
                query += " AND a.patient_id = ?"
                params.append(user.user_id)

        # Additional query filters
        if hospital_id:
            query += " AND a.hospital_id = ?"
            params.append(hospital_id)
        if branch_id:
            query += " AND a.branch_id = ?"
            params.append(branch_id)
        if doctor_id:
            query += " AND a.doctor_id = ?"
            params.append(doctor_id)
        if patient_id:
            query += " AND a.patient_id = ?"
            params.append(patient_id)
        if appt_status:
            query += " AND a.status = ?"
            params.append(appt_status)

        query += " ORDER BY a.appointment_date DESC, a.start_time DESC"
        rows = conn.execute(query, params).fetchall()

        result = []
        for r in rows:
            result.append({
                "id": r["id"],
                "booking_reference": r["booking_reference"],
                "patient_id": r["patient_id"],
                "patient_name": r["resolved_patient_full_name"],
                "patient_phone": r["resolved_patient_phone"],
                "patient": {
                    "id": r["patient_id"],
                    "first_name": r["resolved_patient_first_name"],
                    "last_name": r["resolved_patient_last_name"],
                    "email": r["resolved_patient_email"],
                    "phone": r["resolved_patient_phone"]
                },
                "doctor_id": r["doctor_id"],
                "doctor": {
                    "id": r["doctor_id"],
                    "first_name": r["doctor_first_name"],
                    "last_name": r["doctor_last_name"],
                    "qualification": r["doctor_qualification"],
                    "speciality": r["speciality_name"]
                },
                "speciality_id": r["resolved_speciality_id"],
                "speciality_name": r["speciality_name"],
                "hospital_id": r["hospital_id"],
                "hospital": {
                    "id": r["hospital_id"],
                    "name": r["hospital_name"],
                    "slug": r["hospital_slug"]
                },
                "branch_id": r["branch_id"],
                "branch_name": r["branch_name"],
                "branch": {
                    "id": r["branch_id"],
                    "name": r["branch_name"],
                    "code": r["branch_code"]
                },
                "doctor_assignment_id": r["doctor_assignment_id"],
                "slot_id": r["slot_id"],
                "appointment_date": r["appointment_date"],
                "start_time": r["start_time"],
                "end_time": r["end_time"],
                "consultation_type": r["consultation_type"],
                "consultation_fee": r["consultation_fee"],
                "currency": r["currency"],
                "status": r["status"],
                "chief_complaint": r["chief_complaint"],
                "symptoms": r["symptoms"],
                "cancellation_reason": r["cancellation_reason"],
                "cancelled_at": r["cancelled_at"],
                "payment_status": r["payment_status"],
                "created_at": r["created_at"]
            })
        return result

@router.get("/appointments/{id}")
def get_appointment_details(
    id: str,
    user: UserContext = Depends(get_current_user)
):
    """
    Retrieve single appointment details.
    Enforces tenant boundaries: hospital admins can only view their hospital's appointments.
    """
    with get_db() as conn:
        appt = conn.execute(
            """
            SELECT a.*,
                   COALESCE(NULLIF(trim(hs.name), ''), sp.name) AS speciality_name
            FROM appointments a
            LEFT JOIN doctor_assignments da ON a.doctor_assignment_id = da.id
            LEFT JOIN hospital_specialities hs
                ON hs.hospital_id = a.hospital_id AND hs.speciality_id = COALESCE(a.speciality_id, da.speciality_id)
            LEFT JOIN specialities sp ON COALESCE(a.speciality_id, da.speciality_id) = sp.id
            WHERE a.id = ?
            """,
            (id,),
        ).fetchone()
        if not appt:
            raise HTTPException(status_code=404, detail="Appointment not found.")

        if not user.is_super_admin:
            if user.is_hospital_admin:
                if appt["hospital_id"] not in user.hospital_ids:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot access appointment of another hospital."
                    )
            elif user.is_doctor:
                if user.user_id != appt["doctor_id"]:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot access appointment of another doctor."
                    )
            elif user.is_patient:
                if user.user_id != appt["patient_id"]:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot access another patient's appointment."
                    )
            else:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Insufficient role permissions."
                )
        return dict(appt)

@router.post("/appointments/{id}/status")
def update_appointment_status(
    id: str,
    req: UpdateStatusRequest,
    user: UserContext = Depends(require_any_role)
):
    """
    Updates appointment state (e.g. in_consultation, completed, no_show).
    Enforces tenant boundaries for hospital administrators and doctors.
    """
    with get_db(immediate=True) as conn:
        appt = conn.execute("SELECT * FROM appointments WHERE id = ?", (id,)).fetchone()
        if not appt:
            raise HTTPException(status_code=404, detail="Appointment not found.")

        if not user.is_super_admin:
            if user.is_hospital_admin:
                if appt["hospital_id"] not in user.hospital_ids:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot modify appointment of another hospital."
                    )
            elif user.is_doctor:
                if user.user_id != appt["doctor_id"]:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot modify another doctor's appointment."
                    )
            else:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Only hospital administrators or the assigned doctor may update appointment status."
                )

        now_iso = datetime.now(timezone.utc).isoformat()
        conn.execute(
            "UPDATE appointments SET status = ?, updated_at = ? WHERE id = ?",
            (req.status, now_iso, id)
        )
        return {"success": True, "status": req.status}

@router.post("/consultations/soap")
def save_soap_notes(
    req: SOAPNoteRequest,
    user: UserContext = Depends(get_current_user)
):
    """
    Saves SOAP clinical documentation in EHR and marks consultation completed.
    """
    with get_db(immediate=True) as conn:
        appt = conn.execute("SELECT * FROM appointments WHERE id = ?", (req.appointment_id,)).fetchone()
        if not appt:
            raise HTTPException(status_code=404, detail="Appointment not found.")

        if not user.is_super_admin:
            if user.is_hospital_admin:
                if appt["hospital_id"] not in user.hospital_ids:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot record SOAP notes for another hospital."
                    )
            elif user.is_doctor:
                if user.user_id != appt["doctor_id"]:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot record SOAP notes for another doctor's consultation."
                    )
            else:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Only clinicians or hospital administrators may record SOAP notes."
                )

        now_iso = datetime.now(timezone.utc).isoformat()
        cons_id = f"cons-{secrets.token_hex(6)}"

        conn.execute(
            """
            INSERT OR REPLACE INTO consultations (
                id, appointment_id, patient_id, doctor_id, status, clinical_summary, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                cons_id, req.appointment_id, appt["patient_id"], appt["doctor_id"],
                "completed", req.assessment, now_iso, now_iso
            )
        )

        # Save notes
        for stype, content in [
            ("subjective", req.subjective),
            ("objective", req.objective),
            ("assessment", req.assessment),
            ("plan", req.plan)
        ]:
            note_id = f"note-{secrets.token_hex(6)}"
            conn.execute(
                """
                INSERT INTO consultation_notes (id, consultation_id, soap_type, note_content, is_private_to_clinicians, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (note_id, cons_id, stype, content, 0, now_iso)
            )

        # Mark appointment completed
        conn.execute(
            "UPDATE appointments SET status = 'completed', updated_at = ? WHERE id = ?",
            (now_iso, req.appointment_id)
        )

        return {"success": True, "consultation_id": cons_id}
