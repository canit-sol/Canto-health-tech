import json
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, HTTPException, status
from database import get_db
from auth import get_current_user, require_any_role, get_doctor_affiliated_hospital_ids, UserContext

router = APIRouter(prefix="/api/notifications", tags=["Simulated WhatsApp Outbox"])

@router.get("")
def list_notifications(
    hospital_id: Optional[str] = Query(None),
    patient_id: Optional[str] = Query(None),
    user: UserContext = Depends(require_any_role)
):
    """
    List simulated WhatsApp notifications.
    Enforces default-deny role and tenant scoping.
    """
    with get_db() as conn:
        if not user.is_super_admin:
            if user.is_hospital_admin:
                if not user.hospital_ids:
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: No hospital scope assigned.")
                if hospital_id and hospital_id not in user.hospital_ids:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot view notifications for another hospital."
                    )
            elif user.is_doctor:
                if hospital_id and hospital_id not in get_doctor_affiliated_hospital_ids(conn, user):
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot view notifications for another hospital."
                    )
            elif user.is_patient:
                if patient_id and patient_id != user.user_id:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot view another patient's notifications."
                    )
            else:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Insufficient role permissions."
                )

        query = """
            SELECT n.*, a.booking_reference, a.hospital_id, h.name as hospital_name
            FROM whatsapp_notifications n
            LEFT JOIN appointments a ON n.appointment_id = a.id
            LEFT JOIN hospitals h ON a.hospital_id = h.id
            WHERE 1=1
        """
        params = []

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
                query += " AND n.patient_id = ?"
                params.append(user.user_id)

        if hospital_id:
            query += " AND a.hospital_id = ?"
            params.append(hospital_id)

        if patient_id:
            query += " AND n.patient_id = ?"
            params.append(patient_id)

        query += " ORDER BY n.created_at DESC"
        rows = conn.execute(query, params).fetchall()

        result = []
        for r in rows:
            p_dict = {}
            if r["template_params"]:
                try:
                    p_dict = json.loads(r["template_params"])
                except Exception:
                    p_dict = {}

            result.append({
                "id": r["id"],
                "appointment_id": r["appointment_id"],
                "booking_reference": r["booking_reference"],
                "hospital_id": r["hospital_id"],
                "hospital_name": r["hospital_name"],
                "patient_id": r["patient_id"],
                "patient_phone": r["patient_phone"],
                "template_id": r["template_id"],
                "template_params": p_dict,
                "simulated_message_id": r["simulated_message_id"],
                "status": r["status"],
                "attempt_count": r["attempt_count"],
                "submitted_at": r["submitted_at"],
                "delivered_at": r["delivered_at"],
                "created_at": r["created_at"]
            })

        return result
