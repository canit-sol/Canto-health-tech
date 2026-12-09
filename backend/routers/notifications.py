"""
CANTO Health Tech — WhatsApp Notifications Outbox Router
100% backed by Zoho Catalyst Data Store (`whatsapp_notifications`, `appointments`, `hospitals`).
"""

import json
from typing import Optional
from fastapi import APIRouter, Depends, Query, HTTPException, status

from catalyst_store import catalyst_store
from auth import require_any_role, get_doctor_affiliated_hospital_ids, UserContext

router = APIRouter(prefix="/api/notifications", tags=["WhatsApp Notifications"])


@router.get("")
def list_notifications(
    hospital_id: Optional[str] = Query(None),
    patient_id: Optional[str] = Query(None),
    user: UserContext = Depends(require_any_role),
):
    """Lists WhatsApp notifications from Catalyst Data Store with default-deny role & tenant scoping."""
    if not user.is_super_admin:
        if user.is_hospital_admin:
            if not user.hospital_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: No hospital scope assigned.",
                )
            if hospital_id and hospital_id not in user.hospital_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot view notifications for another hospital.",
                )
        elif user.is_doctor:
            if hospital_id and hospital_id not in get_doctor_affiliated_hospital_ids(None, user):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot view notifications for another hospital.",
                )
        elif user.is_patient:
            if patient_id and patient_id != user.user_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot view another patient's notifications.",
                )
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Insufficient role permissions.",
            )

    notifs = catalyst_store.select("whatsapp_notifications", order_by="created_at", desc=True)
    appts_by_id = {a["id"]: a for a in catalyst_store.list_all("appointments")}
    hosps_by_id = {h["id"]: h for h in catalyst_store.list_all("hospitals")}

    result = []
    for n in notifs:
        appt = appts_by_id.get(n.get("appointment_id") or "") or {}
        a_hosp_id = appt.get("hospital_id")
        a_doc_id = appt.get("doctor_id")

        if not user.is_super_admin:
            if user.is_hospital_admin and a_hosp_id not in user.hospital_ids:
                continue
            elif user.is_doctor and a_doc_id != user.user_id:
                continue
            elif user.is_patient and n.get("patient_id") != user.user_id:
                continue

        if hospital_id and a_hosp_id != hospital_id:
            continue
        if patient_id and n.get("patient_id") != patient_id:
            continue

        p_dict = {}
        if n.get("template_params"):
            try:
                p_dict = json.loads(n["template_params"])
            except Exception:
                p_dict = {}

        hosp = hosps_by_id.get(a_hosp_id or "") or {}
        result.append(
            {
                "id": n["id"],
                "appointment_id": n.get("appointment_id"),
                "booking_reference": appt.get("booking_reference"),
                "hospital_id": a_hosp_id,
                "hospital_name": hosp.get("name"),
                "patient_id": n.get("patient_id"),
                "patient_phone": n.get("patient_phone"),
                "template_id": n.get("template_id"),
                "template_params": p_dict,
                "simulated_message_id": n.get("simulated_message_id") or n.get("provider_message_id"),
                "status": n.get("status") or n.get("notification_status"),
                "attempt_count": int(n.get("attempt_count") or 0),
                "submitted_at": n.get("submitted_at"),
                "delivered_at": n.get("delivered_at"),
                "created_at": n.get("created_at"),
            }
        )

    return result
