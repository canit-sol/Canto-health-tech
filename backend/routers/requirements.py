"""
CANTO Health Tech — Hospital Requirements Questionnaire API
Collects pre-onboarding discovery responses in Zoho Catalyst Data Store
(`hospital_requirements`). NEVER auto-creates hospitals, branches, doctors, or accounts.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field

from auth import UserContext, check_rate_limit, get_client_ip, require_super_admin
from catalyst_store import catalyst_store
from validators import strip_control_and_html, validate_email_addr, validate_india_phone

router = APIRouter(prefix="/api/requirements", tags=["requirements"])

ALLOWED_STATUSES = frozenset({"new", "reviewed", "onboarding"})
ALLOWED_HIS_INTEGRATION = frozenset({"yes", "no", "not_sure"})
ALLOWED_MANAGEMENT = frozenset({"phone_calls", "walk_ins", "existing_software", "website", "other"})
ALLOWED_REMINDERS = frozenset({"whatsapp", "sms", "email"})
DUPLICATE_WINDOW_HOURS = 24


class RequirementsSubmitRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Optional pre-linked hospital context (never creates a hospital)
    hospital_slug: Optional[str] = Field(None, max_length=80)
    submission_key: Optional[str] = Field(None, max_length=128)

    # 1. Hospital Details
    hospital_name: str = Field(..., min_length=2, max_length=150)
    contact_person: str = Field(..., min_length=2, max_length=120)
    designation: Optional[str] = Field(None, max_length=120)
    official_email: str = Field(..., min_length=5, max_length=254)
    contact_number: str = Field(..., min_length=10, max_length=20)
    city: str = Field(..., min_length=2, max_length=80)
    state: str = Field(..., min_length=2, max_length=80)

    # 2. Hospital Setup
    branch_count: Optional[str] = Field(None, max_length=32)
    specialities: List[str] = Field(default_factory=list, max_length=40)
    doctor_count: Optional[str] = Field(None, max_length=32)
    doctors_across_branches: Optional[bool] = False

    # 3. Appointment Management
    current_management: List[str] = Field(default_factory=list, max_length=10)
    wants_online_booking: Optional[bool] = True
    wants_reschedule_cancel: Optional[bool] = True
    reminder_channels: List[str] = Field(default_factory=list, max_length=5)

    # 4. Doctor Management
    doctors_manage_schedules: Optional[bool] = True
    wants_doctor_profiles: Optional[bool] = True
    doctors_access_appointments: Optional[bool] = True

    # 5. Additional Requirements
    uses_his: Optional[bool] = False
    wants_his_integration: Optional[str] = Field(None, max_length=20)
    specific_requirements: Optional[str] = Field(None, max_length=1000)

    # 6. Final Step
    additional_notes: Optional[str] = Field(None, max_length=1000)


class RequirementsStatusUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: str = Field(..., min_length=3, max_length=24)


def _clean_text(val: Optional[str], max_len: int, required: bool = False, label: str = "Field") -> str:
    cleaned = strip_control_and_html(val or "").strip()
    if required and len(cleaned) < 2:
        raise HTTPException(status_code=422, detail=f"{label} must be at least 2 characters.")
    if len(cleaned) > max_len:
        raise HTTPException(status_code=422, detail=f"{label} must be at most {max_len} characters.")
    return cleaned


def _clean_list(items: List[str], max_item_len: int = 80, allowed: Optional[frozenset] = None) -> List[str]:
    out: List[str] = []
    seen: set[str] = set()
    for raw in items or []:
        cleaned = strip_control_and_html(str(raw)).strip()
        if not cleaned:
            continue
        if len(cleaned) > max_item_len:
            cleaned = cleaned[:max_item_len]
        key = cleaned.lower()
        if allowed is not None and key not in allowed:
            raise HTTPException(status_code=422, detail=f"Invalid option: {cleaned}")
        if key not in seen:
            seen.add(key)
            out.append(key if allowed is not None else cleaned)
    return out


def _parse_json_list(raw: Any) -> List[str]:
    if isinstance(raw, list):
        return [str(x) for x in raw if str(x).strip()]
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, list):
                return [str(x) for x in parsed if str(x).strip()]
        except Exception:
            return []
    return []


def _serialize_row(row: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": row.get("id") or "",
        "hospital_id": row.get("hospital_id") or None,
        "hospital_slug": row.get("hospital_slug") or None,
        "hospital_name": row.get("hospital_name") or "",
        "contact_person": row.get("contact_person") or "",
        "designation": row.get("designation") or "",
        "official_email": row.get("official_email") or "",
        "contact_number": row.get("contact_number") or "",
        "city": row.get("city") or "",
        "state": row.get("state") or "",
        "branch_count": row.get("branch_count") or "",
        "specialities": _parse_json_list(row.get("specialities_json")),
        "doctor_count": row.get("doctor_count") or "",
        "doctors_across_branches": bool(row.get("doctors_across_branches")),
        "current_management": _parse_json_list(row.get("current_management_json")),
        "wants_online_booking": bool(row.get("wants_online_booking")),
        "wants_reschedule_cancel": bool(row.get("wants_reschedule_cancel")),
        "reminder_channels": _parse_json_list(row.get("reminder_channels_json")),
        "doctors_manage_schedules": bool(row.get("doctors_manage_schedules")),
        "wants_doctor_profiles": bool(row.get("wants_doctor_profiles")),
        "doctors_access_appointments": bool(row.get("doctors_access_appointments")),
        "uses_his": bool(row.get("uses_his")),
        "wants_his_integration": row.get("wants_his_integration") or "",
        "specific_requirements": row.get("specific_requirements") or "",
        "additional_notes": row.get("additional_notes") or "",
        "status": row.get("status") or "new",
        "created_at": row.get("created_at") or "",
        "updated_at": row.get("updated_at") or "",
    }


def _csv_safe(value: Any) -> str:
    """Neutralize spreadsheet formula injection when exporting CSV."""
    s = str(value if value is not None else "")
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


@router.post("/submit", status_code=201)
def submit_hospital_requirements(req: RequirementsSubmitRequest, request: Request):
    """
    Public endpoint for hospital administrators to submit the onboarding
    requirements questionnaire. Does NOT create hospitals, branches, doctors, or users.
    """
    client_ip = get_client_ip(request)
    if not check_rate_limit(f"requirements_ip:{client_ip}", max_requests=10, window_seconds=600):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many submissions from this network. Please try again later.",
        )

    hospital_name = _clean_text(req.hospital_name, 150, required=True, label="Hospital name")
    contact_person = _clean_text(req.contact_person, 120, required=True, label="Primary contact person")
    designation = _clean_text(req.designation, 120, required=False, label="Designation")
    city = _clean_text(req.city, 80, required=True, label="City")
    state = _clean_text(req.state, 80, required=True, label="State")
    branch_count = _clean_text(req.branch_count, 32, required=False, label="Branch count")
    doctor_count = _clean_text(req.doctor_count, 32, required=False, label="Doctor count")
    specific_requirements = _clean_text(req.specific_requirements, 1000, required=False, label="Specific requirements")
    additional_notes = _clean_text(req.additional_notes, 1000, required=False, label="Additional notes")

    try:
        official_email = validate_email_addr(req.official_email) or ""
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))

    try:
        contact_number = validate_india_phone(req.contact_number, required=True) or ""
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))

    if not check_rate_limit(f"requirements_email:{official_email}", max_requests=3, window_seconds=600):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="A questionnaire was recently submitted with this email. Please wait before trying again.",
        )

    specialities = _clean_list(req.specialities, max_item_len=80)
    current_management = _clean_list(req.current_management, max_item_len=40, allowed=ALLOWED_MANAGEMENT)
    reminder_channels = _clean_list(req.reminder_channels, max_item_len=20, allowed=ALLOWED_REMINDERS)

    uses_his = bool(req.uses_his)
    his_integration = ""
    if uses_his and req.wants_his_integration:
        cand = strip_control_and_html(req.wants_his_integration).strip().lower()
        if cand not in ALLOWED_HIS_INTEGRATION:
            raise HTTPException(status_code=422, detail="Invalid HIS integration preference.")
        his_integration = cand

    submission_key = strip_control_and_html(req.submission_key or "").strip()[:128]
    fingerprint_raw = f"{official_email}|{hospital_name.lower()}"
    dedupe_fingerprint = hashlib.sha256(fingerprint_raw.encode("utf-8")).hexdigest()

    # Check duplicate submission (idempotency key or same email+hospital within 24h)
    now_dt = datetime.now(timezone.utc)
    cutoff_iso = (now_dt - timedelta(hours=DUPLICATE_WINDOW_HOURS)).isoformat()
    existing_rows = catalyst_store.select("hospital_requirements")
    for row in existing_rows:
        if submission_key and str(row.get("submission_key") or "") == submission_key:
            return {
                "success": True,
                "duplicate": True,
                "reference_id": row.get("id"),
                "message": "Your questionnaire has already been received. Our team will reach out shortly.",
            }
        if (
            str(row.get("dedupe_fingerprint") or "") == dedupe_fingerprint
            and str(row.get("created_at") or "") >= cutoff_iso
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="We already received a questionnaire for this hospital and email in the last 24 hours. Please contact our team if you need to update it.",
            )

    # Optionally link to an existing hospital record by slug (read-only lookup)
    linked_hospital_id: Optional[str] = None
    linked_hospital_slug = strip_control_and_html(req.hospital_slug or "").strip().lower()[:80] or None
    if linked_hospital_slug:
        matched_hosp = catalyst_store.find_one("hospitals", slug=linked_hospital_slug)
        if matched_hosp:
            linked_hospital_id = str(matched_hosp.get("id") or "") or None
        else:
            linked_hospital_slug = None

    now_iso = now_dt.isoformat()
    ref_id = f"req-{secrets.token_hex(6)}"
    created = catalyst_store.insert(
        "hospital_requirements",
        {
            "id": ref_id,
            "hospital_id": linked_hospital_id or "",
            "hospital_slug": linked_hospital_slug or "",
            "hospital_name": hospital_name,
            "contact_person": contact_person,
            "designation": designation,
            "official_email": official_email,
            "contact_number": contact_number,
            "city": city,
            "state": state,
            "branch_count": branch_count,
            "specialities_json": json.dumps(specialities),
            "doctor_count": doctor_count,
            "doctors_across_branches": bool(req.doctors_across_branches),
            "current_management_json": json.dumps(current_management),
            "wants_online_booking": bool(req.wants_online_booking),
            "wants_reschedule_cancel": bool(req.wants_reschedule_cancel),
            "reminder_channels_json": json.dumps(reminder_channels),
            "doctors_manage_schedules": bool(req.doctors_manage_schedules),
            "wants_doctor_profiles": bool(req.wants_doctor_profiles),
            "doctors_access_appointments": bool(req.doctors_access_appointments),
            "uses_his": uses_his,
            "wants_his_integration": his_integration,
            "specific_requirements": specific_requirements,
            "additional_notes": additional_notes,
            "status": "new",
            "submission_key": submission_key,
            "dedupe_fingerprint": dedupe_fingerprint,
            "created_at": now_iso,
            "updated_at": now_iso,
        },
    )
    return {
        "success": True,
        "reference_id": created.get("id") or ref_id,
        "message": "Thank you! Your requirements have been submitted to the CANTO onboarding team.",
    }


@router.get("")
def list_hospital_requirements(
    status_filter: Optional[str] = Query(None, alias="status"),
    q: Optional[str] = Query(None, max_length=120),
    user: UserContext = Depends(require_super_admin),
):
    """Super Admin only: list all questionnaire submissions, newest first."""
    rows = catalyst_store.select("hospital_requirements")
    items = [_serialize_row(r) for r in rows]

    if status_filter and status_filter.strip().lower() in ALLOWED_STATUSES:
        target = status_filter.strip().lower()
        items = [i for i in items if (i["status"] or "new").lower() == target]

    if q and q.strip():
        needle = q.strip().lower()
        items = [
            i
            for i in items
            if needle in i["hospital_name"].lower()
            or needle in i["contact_person"].lower()
            or needle in i["official_email"].lower()
            or needle in i["city"].lower()
            or needle in i["state"].lower()
        ]

    items.sort(key=lambda r: str(r.get("created_at") or ""), reverse=True)
    return {"total": len(items), "submissions": items}


@router.get("/export.csv")
def export_hospital_requirements_csv(
    user: UserContext = Depends(require_super_admin),
):
    """Super Admin only: download all questionnaire responses as CSV."""
    rows = catalyst_store.select("hospital_requirements")
    items = [_serialize_row(r) for r in rows]
    items.sort(key=lambda r: str(r.get("created_at") or ""), reverse=True)

    headers = [
        "Reference ID",
        "Submitted At",
        "Status",
        "Hospital Name",
        "Linked Hospital Slug",
        "Primary Contact",
        "Designation",
        "Official Email",
        "Contact Number",
        "City",
        "State",
        "Branches",
        "Specialities",
        "Doctors",
        "Doctors Across Branches",
        "Current Management",
        "Online Booking",
        "Cancel/Reschedule",
        "Reminder Channels",
        "Doctors Manage Schedules",
        "Individual Doctor Profiles",
        "Doctors Access Appointments",
        "Uses HIS",
        "Wants HIS Integration",
        "Specific Requirements",
        "Additional Notes",
    ]

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(headers)
    for it in items:
        writer.writerow(
            [
                _csv_safe(it["id"]),
                _csv_safe(it["created_at"]),
                _csv_safe(it["status"]),
                _csv_safe(it["hospital_name"]),
                _csv_safe(it["hospital_slug"] or ""),
                _csv_safe(it["contact_person"]),
                _csv_safe(it["designation"]),
                _csv_safe(it["official_email"]),
                _csv_safe(it["contact_number"]),
                _csv_safe(it["city"]),
                _csv_safe(it["state"]),
                _csv_safe(it["branch_count"]),
                _csv_safe(", ".join(it["specialities"])),
                _csv_safe(it["doctor_count"]),
                "Yes" if it["doctors_across_branches"] else "No",
                _csv_safe(", ".join(it["current_management"])),
                "Yes" if it["wants_online_booking"] else "No",
                "Yes" if it["wants_reschedule_cancel"] else "No",
                _csv_safe(", ".join(it["reminder_channels"])),
                "Yes" if it["doctors_manage_schedules"] else "No",
                "Yes" if it["wants_doctor_profiles"] else "No",
                "Yes" if it["doctors_access_appointments"] else "No",
                "Yes" if it["uses_his"] else "No",
                _csv_safe(it["wants_his_integration"]),
                _csv_safe(it["specific_requirements"]),
                _csv_safe(it["additional_notes"]),
            ]
        )

    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="canto-hospital-requirements.csv"'},
    )


@router.patch("/{req_id}")
def update_requirement_status(
    req_id: str,
    req: RequirementsStatusUpdateRequest,
    user: UserContext = Depends(require_super_admin),
):
    """Super Admin only: update review status of a questionnaire submission."""
    next_status = req.status.strip().lower()
    if next_status not in ALLOWED_STATUSES:
        raise HTTPException(status_code=422, detail="Status must be one of: new, reviewed, onboarding.")
    row = catalyst_store.find_one("hospital_requirements", id=req_id)
    if not row:
        raise HTTPException(status_code=404, detail="Submission not found.")
    updated = catalyst_store.update_by_rowid(
        "hospital_requirements",
        str(row["ROWID"]),
        {"status": next_status, "updated_at": datetime.now(timezone.utc).isoformat()},
    )
    return {"success": True, "submission": _serialize_row(updated)}
