"""
CANTO Health Tech — Catalyst API Router
Provides endpoints for the complete Catalyst vertical slice, background jobs,
and Stratus document management.
"""
import secrets
from typing import Optional, List, Any, Dict
from fastapi import APIRouter, Header, HTTPException, Query, Request, Depends
from pydantic import BaseModel, Field
from catalyst_service import catalyst_service
from config import CANTO_CRON_SECRET
from auth import get_client_ip
from catalyst_auth import (
    get_current_hospital_admin,
    get_current_catalyst_user,
    get_current_developer_admin,
    get_current_doctor_or_admin,
    require_super_admin,
    revoke_token,
    HospitalAdminContext,
    CatalystUserContext
)


router = APIRouter(prefix="/api/catalyst", tags=["Zoho Catalyst Core Endpoints"])

# Request models
class RegisterUserRequest(BaseModel):
    email: str
    name: str
    role_id: str = "patient"
    phone: Optional[str] = None

class LoginRequest(BaseModel):
    email: str

class CreateHospitalRequest(BaseModel):
    name: str
    code: str
    city: str
    contact_email: str
    phone: str

class UpdateHospitalRequest(BaseModel):
    name: Optional[str] = None
    code: Optional[str] = None
    city: Optional[str] = None
    contact_email: Optional[str] = None
    phone: Optional[str] = None
    quote: Optional[str] = None
    about: Optional[str] = None
    hero_image_url: Optional[str] = None
    hero_layout: Optional[str] = None
    landing_template: Optional[str] = None
    is_published: Optional[bool] = None
    status: Optional[str] = None
    is_active: Optional[bool] = None


class UpdateHospitalProfileRequest(BaseModel):
    slug: Optional[str] = None
    quote: Optional[str] = None
    about: Optional[str] = None
    hero_image_url: Optional[str] = None
    hero_layout: Optional[str] = None
    landing_template: Optional[str] = None
    is_published: Optional[bool] = None

class CreateBranchRequest(BaseModel):
    hospital_id: int
    branch_name: str
    code: str
    address: str
    city: str
    phone: str

class UpdateBranchRequest(BaseModel):
    branch_name: Optional[str] = None
    code: Optional[str] = None
    address: Optional[str] = None
    city: Optional[str] = None
    phone: Optional[str] = None
    emergency24x7: Optional[bool] = None
    status: Optional[str] = None
    is_active: Optional[bool] = None

class DoctorAssignmentRequest(BaseModel):
    doctor_rowid: int
    branch_dept_rowid: int
    consultation_fee: float
    consultation_mode: str = "in_person"

class GenerateSlotsRequest(BaseModel):
    calendar_rowid: int
    num_days: int = 5

class PatientLookupRequest(BaseModel):
    phone: Optional[str] = None
    email: Optional[str] = None

class PatientUpsertRequest(BaseModel):
    name: str
    phone: str
    email: Optional[str] = None
    date_of_birth: Optional[str] = None
    gender: Optional[str] = "prefer_not_to_say"

class UpdateBranchScheduleRequest(BaseModel):
    consultation_fee: Optional[float] = None
    working_days: List[str] = Field(default_factory=list)
    morning_start: str = "09:30"
    morning_end: str = "13:00"
    evening_start: Optional[str] = None
    evening_end: Optional[str] = None
    has_evening: bool = False
    slot_duration: int = 20
    designation: Optional[str] = None

class ReserveSlotRequest(BaseModel):
    slot_rowid: Any
    patient_rowid: Any

class ConfirmAppointmentRequest(BaseModel):
    slot_rowid: Any
    lease_token: str
    patient_rowid: Any
    chief_complaint: str
    consultation_type: str = "in_person"
    symptoms: Optional[str] = None

class CancelAppointmentRequest(BaseModel):
    reason: str = "Patient request"
    user_rowid: Optional[Any] = "patient"

class DocumentUploadIntentRequest(BaseModel):
    patient_id: str
    hospital_id: str
    file_name: str
    mime_type: str = "application/pdf"

class OnboardHospitalRequest(BaseModel):
    name: str
    code: str
    city: str
    contact_email: str
    phone: str
    admin_name: str
    admin_email: str
    admin_phone: Optional[str] = None

class ActivateAdminRequest(BaseModel):
    token: str
    password: str

class HospitalAdminLoginRequest(BaseModel):
    email: str
    password: str

class DeveloperAdminLoginRequest(BaseModel):
    email: str
    password: str

class DeveloperAccessHospitalRequest(BaseModel):
    hospital_id: int
    reason: str = "Developer Administrative Workspace Inspection"


# 1. Health & Table Metadata
@router.get("/health")
def health():
    return catalyst_service.get_health_status()

@router.get("/tables")
def tables(dev_ctx: CatalystUserContext = Depends(get_current_developer_admin)):
    counts = catalyst_service.list_table_counts()
    return {
        "status": "success",
        "total_tables": len(counts),
        "tables": counts
    }

# 3. Hospitals & Branches Management (Full CRUD)
@router.post("/hospitals")
def create_hospital(req: CreateHospitalRequest, dev_ctx: CatalystUserContext = Depends(get_current_developer_admin)):
    h = catalyst_service.create_hospital(req.name, req.code, req.city, req.contact_email, req.phone)
    return {"success": True, "hospital": h}

@router.get("/hospitals")
def list_hospitals(user_ctx: CatalystUserContext = Depends(get_current_catalyst_user)):
    res = catalyst_service.client.execute_query("SELECT * FROM hospitals WHERE is_active = true LIMIT 50")
    return [r["hospitals"] for r in res]

@router.get("/hospitals/{id}")
def get_hospital(id: int, user_ctx: CatalystUserContext = Depends(get_current_catalyst_user)):
    return catalyst_service.get_hospital(id)

@router.put("/hospitals/{id}")
def update_hospital(id: int, req: UpdateHospitalRequest, dev_ctx: CatalystUserContext = Depends(get_current_developer_admin)):
    updated = catalyst_service.update_hospital(id, req.dict(exclude_unset=True))
    return {"success": True, "hospital": updated}

@router.delete("/hospitals/{id}")
def delete_hospital(id: int, dev_ctx: CatalystUserContext = Depends(get_current_developer_admin)):
    deactivated = catalyst_service.delete_hospital(id)
    return {"success": True, "hospital": deactivated, "message": "Hospital deactivated successfully"}

@router.post("/branches")
def create_branch(req: CreateBranchRequest, admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin)):
    b = catalyst_service.create_branch(req.hospital_id, req.branch_name, req.code, req.address, req.city, req.phone)
    return {"success": True, "branch": b}

@router.get("/branches")
def list_branches(hospital_id: Optional[int] = Query(None), user_ctx: CatalystUserContext = Depends(get_current_catalyst_user)):
    q = "SELECT * FROM branches WHERE is_active = true"
    if hospital_id:
        q += f" AND hospital_id = {hospital_id}"
    q += " LIMIT 50"
    res = catalyst_service.client.execute_query(q)
    return [r["branches"] for r in res]

@router.get("/branches/{id}")
def get_branch(id: int, user_ctx: CatalystUserContext = Depends(get_current_catalyst_user)):
    return catalyst_service.get_branch(id)

@router.put("/branches/{id}")
def update_branch(id: int, req: UpdateBranchRequest, admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin)):
    updated = catalyst_service.update_branch(id, req.dict(exclude_unset=True))
    return {"success": True, "branch": updated}

@router.delete("/branches/{id}")
def delete_branch(id: int, admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin)):
    deactivated = catalyst_service.delete_branch(id)
    return {"success": True, "branch": deactivated, "message": "Branch deactivated successfully"}

# 4. Doctor Assignments & Calendars
@router.post("/assignments")
def assign_doctor(req: DoctorAssignmentRequest, admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin)):
    assign = catalyst_service.assign_doctor_to_branch(req.doctor_rowid, req.branch_dept_rowid, req.consultation_fee, req.consultation_mode)
    return {"success": True, "assignment": assign}

@router.get("/assignments")
def list_assignments(doctor_rowid: Optional[int] = Query(None), user_ctx: CatalystUserContext = Depends(get_current_catalyst_user)):
    q = "SELECT * FROM doctor_assignments WHERE is_active = true"
    if doctor_rowid:
        q += f" AND doctor_id = {doctor_rowid}"
    q += " LIMIT 50"
    res = catalyst_service.client.execute_query(q)
    return [r["doctor_assignments"] for r in res]

# 5. Schedules & Discrete Slot Generation
@router.post("/schedules/generate")
def generate_slots(req: GenerateSlotsRequest, admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin)):
    slots = catalyst_service.generate_slots_for_calendar(req.calendar_rowid, req.num_days)
    return {"success": True, "generated_count": len(slots), "slots": slots}

@router.get("/schedules/{calendar_rowid}/slots")
def get_available_slots(calendar_rowid: int, slot_date: Optional[str] = Query(None), user_ctx: CatalystUserContext = Depends(get_current_catalyst_user)):
    q = f"SELECT * FROM appointment_slots WHERE calendar_id = {calendar_rowid} AND status = 'available'"
    if slot_date:
        q += f" AND slot_date = '{slot_date}'"
    q += " ORDER BY start_time ASC LIMIT 100"
    res = catalyst_service.client.execute_query(q)
    return [r["appointment_slots"] for r in res]

# 5b. Patient Management & Branch Slot Endpoints
@router.post("/patients/lookup")
def lookup_patient(req: PatientLookupRequest, user_ctx: CatalystUserContext = Depends(get_current_catalyst_user)):
    return catalyst_service.lookup_patient(phone=req.phone, email=req.email)

@router.post("/patients/upsert")
def upsert_patient(req: PatientUpsertRequest, user_ctx: CatalystUserContext = Depends(get_current_catalyst_user)):
    return catalyst_service.upsert_patient(
        name=req.name,
        phone=req.phone,
        email=req.email,
        date_of_birth=req.date_of_birth,
        gender=req.gender
    )

@router.get("/patients/{patient_id}/appointments")
def get_patient_appointments(patient_id: str, user_ctx: CatalystUserContext = Depends(get_current_catalyst_user)):
    return catalyst_service.get_patient_appointments(patient_id)

@router.get("/doctors/{doctor_id}/branches/{branch_id}/slots")
def get_branch_slots(doctor_id: str, branch_id: str, slot_date: Optional[str] = Query(None), user_ctx: CatalystUserContext = Depends(get_current_catalyst_user)):
    return catalyst_service.get_branch_slots(doctor_id=doctor_id, branch_id=branch_id, slot_date=slot_date)

@router.post("/doctors/{doctor_id}/branches/{branch_id}/schedule")
def update_branch_schedule(doctor_id: str, branch_id: str, req: UpdateBranchScheduleRequest, admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin)):
    return catalyst_service.update_branch_schedule(
        doctor_id=doctor_id,
        branch_id=branch_id,
        consultation_fee=req.consultation_fee,
        working_days=req.working_days,
        morning_start=req.morning_start,
        morning_end=req.morning_end,
        evening_start=req.evening_start,
        evening_end=req.evening_end,
        has_evening=req.has_evening,
        slot_duration=req.slot_duration,
        designation=req.designation,
        viewer_ctx=admin_ctx
    )

# 6. Atomic Appointment Booking (Two-Phase Lease Token Pattern)
@router.post("/appointments/reserve")
def reserve_slot(req: ReserveSlotRequest, user_ctx: CatalystUserContext = Depends(get_current_catalyst_user)):
    return catalyst_service.reserve_appointment_slot(req.slot_rowid, req.patient_rowid)

@router.post("/appointments/confirm")
def confirm_appointment(req: ConfirmAppointmentRequest, user_ctx: CatalystUserContext = Depends(get_current_catalyst_user)):
    return catalyst_service.confirm_appointment(
        slot_identifier=req.slot_rowid,
        lease_token=req.lease_token,
        patient_identifier=req.patient_rowid,
        chief_complaint=req.chief_complaint,
        consultation_type=req.consultation_type,
        symptoms=req.symptoms
    )

@router.get("/appointments/{id}")
def get_appointment(id: Any, user_ctx: CatalystUserContext = Depends(get_current_catalyst_user)):
    # Try ROWID or string id
    if str(id).isdigit():
        appt = catalyst_service.client.table("appointments").get_row(int(id))
        if appt:
            return appt
    res = catalyst_service.client.execute_query(f"SELECT * FROM appointments WHERE id = '{id}' OR booking_reference = '{id}' LIMIT 1")
    if res and len(res) > 0:
        return res[0]["appointments"]
    raise HTTPException(status_code=404, detail="Appointment not found")

@router.post("/appointments/{id}/cancel")
def cancel_appointment(id: Any, req: CancelAppointmentRequest, user_ctx: CatalystUserContext = Depends(get_current_catalyst_user)):
    return catalyst_service.cancel_appointment(id, req.reason, req.user_rowid)

# 7. Stratus File Storage (Presigned Upload URL)
@router.post("/documents/upload-intent")
def get_upload_intent(req: DocumentUploadIntentRequest, user_ctx: CatalystUserContext = Depends(get_current_catalyst_user)):
    bucket = catalyst_service.client.stratus().bucket("canto-patient-records")
    storage_key = f"hospitals/{req.hospital_id}/patients/{req.patient_id}/{req.file_name}"
    presigned = bucket.generate_presigned_url(storage_key, url_action="PUT", expiry=900)
    return {
        "success": True,
        "storage_key": storage_key,
        "upload_url": presigned["signature"],
        "expires_in_seconds": 900
    }

# 8. Background Jobs (Protected by Catalyst Cron Secret)
@router.post("/jobs/release-expired")
def release_expired_reservations_job(request: Request, x_catalyst_cron_secret: Optional[str] = Header(None)):
    if not CANTO_CRON_SECRET or not x_catalyst_cron_secret or not secrets.compare_digest(x_catalyst_cron_secret, CANTO_CRON_SECRET):
        raise HTTPException(status_code=401, detail="Unauthorized job trigger: Invalid cron secret.")
    freed = catalyst_service.release_expired_reservations()
    return {"success": True, "freed_slots_count": freed}

@router.post("/jobs/whatsapp-dispatcher")
def whatsapp_dispatcher_job(request: Request, x_catalyst_cron_secret: Optional[str] = Header(None)):
    if not CANTO_CRON_SECRET or not x_catalyst_cron_secret or not secrets.compare_digest(x_catalyst_cron_secret, CANTO_CRON_SECRET):
        raise HTTPException(status_code=401, detail="Unauthorized job trigger: Invalid cron secret.")
    dispatched = catalyst_service.dispatch_whatsapp_notifications()
    return {"success": True, "dispatched_notifications_count": dispatched}


@router.post("/jobs/license-warnings")
def license_warnings_job(request: Request, x_catalyst_cron_secret: Optional[str] = Header(None)):
    if not CANTO_CRON_SECRET or not x_catalyst_cron_secret or not secrets.compare_digest(x_catalyst_cron_secret, CANTO_CRON_SECRET):
        raise HTTPException(status_code=401, detail="Unauthorized job trigger: Invalid cron secret.")
    from catalyst_store import catalyst_store as _store
    from licensing import check_and_send_license_warnings

    licenses = _store.list_all("hospital_licenses")
    checked = 0
    for lic in licenses:
        hid = lic.get("hospital_id")
        if hid:
            check_and_send_license_warnings(str(hid))
            checked += 1
    return {"success": True, "checked_hospitals": checked}

# 9. Hospital Admin Portal & Multi-Tenant Access Endpoints
@router.post("/hospitals/onboard")
def onboard_hospital(req: OnboardHospitalRequest, dev_ctx: CatalystUserContext = Depends(get_current_developer_admin)):
    """
    Developer Admin onboards a new hospital and provisions a single-use invitation
    for the primary administrator.
    """
    return catalyst_service.create_hospital_with_primary_admin(
        name=req.name,
        code=req.code,
        city=req.city,
        contact_email=req.contact_email,
        phone=req.phone,
        admin_name=req.admin_name,
        admin_email=req.admin_email,
        admin_phone=req.admin_phone
    )

@router.get("/hospital-admin/invite/{token}")
def get_invitation_details(token: str):
    """Inspects and validates an invitation token."""
    return catalyst_service.get_invitation_details(token)

@router.post("/hospital-admin/activate")
def activate_admin_account(req: ActivateAdminRequest):
    """Activates an administrator account with password and invalidates the token."""
    return catalyst_service.activate_primary_admin(req.token, req.password)

@router.post("/developer/login")
def developer_admin_login(req: DeveloperAdminLoginRequest, request: Request):
    """Authenticates a CANTO platform developer administrator with individual email and password."""
    client_ip = get_client_ip(request)
    return catalyst_service.authenticate_developer_admin(req.email, req.password, client_ip=client_ip)

@router.get("/developer/me")
def get_current_developer_profile(dev_ctx: CatalystUserContext = Depends(get_current_developer_admin)):
    """Returns the authenticated developer administrator profile."""
    return {
        "success": True,
        "developer": {
            "user_rowid": dev_ctx.user_rowid,
            "user_id": dev_ctx.user_id,
            "email": dev_ctx.email,
            "name": dev_ctx.name,
            "role": "super_admin"
        }
    }

@router.post("/developer/signout")
def developer_signout(
    ctx: CatalystUserContext = Depends(get_current_developer_admin),
    authorization: Optional[str] = Header(None)
):
    """Revokes active developer session on server."""
    if authorization and authorization.startswith("Bearer "):
        token = authorization.split("Bearer ", 1)[1].strip()
        revoke_token(token)
    return {"success": True, "message": "Developer session signed out and revoked."}

@router.post("/hospital-admin/login")
def hospital_admin_login(req: HospitalAdminLoginRequest, request: Request):
    """Authenticates a hospital administrator with email & password."""
    client_ip = get_client_ip(request)
    return catalyst_service.authenticate_hospital_admin(req.email, req.password, client_ip=client_ip)

@router.post("/hospital-admin/signout")
def hospital_admin_signout(
    admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin),
    authorization: Optional[str] = Header(None)
):
    """Revokes active hospital admin session on server."""
    if authorization and authorization.startswith("Bearer "):
        token = authorization.split("Bearer ", 1)[1].strip()
        revoke_token(token)
    return {"success": True, "message": "Hospital admin session signed out and revoked."}

@router.get("/hospital-admin/me")
def get_current_admin_profile(admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin)):

    """Returns the authenticated hospital administrator profile and permitted tenant."""
    return {
        "success": True,
        "admin": {
            "user_rowid": admin_ctx.user_rowid,
            "user_id": admin_ctx.user_id,
            "email": admin_ctx.email,
            "name": admin_ctx.name,
            "hospital_id": admin_ctx.hospital_id,
            "branch_id": admin_ctx.branch_id,
            "role": admin_ctx.role,
            "permissions": admin_ctx.permissions,
            "is_superadmin_access": admin_ctx.is_superadmin_access,
            "auditor_email": admin_ctx.auditor_email
        }
    }

def enforce_hospital_tenant_access(requested_id: int, admin_ctx: HospitalAdminContext) -> int:
    """
    Enforces strict hospital tenant authorization.
    Rejects invalid or unauthorized tenant IDs with 404 or 403.
    Zero silent context switching.
    """
    if admin_ctx.is_superadmin_access:
        hosp_row = catalyst_service.client.table("hospitals").get_row(requested_id)
        if not hosp_row:
            raise HTTPException(status_code=404, detail=f"Hospital ID {requested_id} not found.")
        return requested_id

    if not admin_ctx.can_access_hospital(requested_id):
        raise HTTPException(
            status_code=403,
            detail=f"Access forbidden: You do not have administrative privileges for hospital ID {requested_id}."
        )

    hosp_row = catalyst_service.client.table("hospitals").get_row(requested_id)
    if not hosp_row:
        raise HTTPException(status_code=404, detail=f"Hospital ID {requested_id} not found.")
    return requested_id

def enforce_branch_tenant_access(branch_id: int, admin_ctx: HospitalAdminContext) -> dict:
    """
    Enforces strict branch tenant authorization.
    Rejects unauthorized branch access with 403 Forbidden.
    """
    branch_row = catalyst_service.client.table("branches").get_row(branch_id)
    if not branch_row:
        raise HTTPException(status_code=404, detail=f"Branch ID {branch_id} not found.")
    
    hosp_id = branch_row.get("hospital_id")
    enforce_hospital_tenant_access(hosp_id, admin_ctx)

    if admin_ctx.role == "branch_admin":
        if admin_ctx.branch_id != branch_id:
            raise HTTPException(
                status_code=403,
                detail=f"Access forbidden: You are only authorized to administer branch ID {admin_ctx.branch_id}."
            )
    return branch_row

@router.get("/hospital-admin/dashboard/{hospital_id}")
def get_hospital_dashboard(hospital_id: int, admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin)):
    """
    Returns hospital operational dashboard data.
    Enforces strict tenant scoping: cross-hospital requests are rejected with 403 Forbidden.
    """
    target_id = enforce_hospital_tenant_access(hospital_id, admin_ctx)
    return catalyst_service.get_hospital_dashboard_data(target_id, admin_ctx)


@router.get("/hospital-admin/hospitals/{hospital_id}/profile")
def get_catalyst_hospital_profile(hospital_id: int, admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin)):
    """Returns hospital landing-page profile and publish-readiness checklist."""
    target_id = enforce_hospital_tenant_access(hospital_id, admin_ctx)
    return catalyst_service.get_hospital_profile(target_id, admin_ctx)


@router.put("/hospital-admin/hospitals/{hospital_id}/profile")
def update_catalyst_hospital_profile(
    hospital_id: int,
    req: UpdateHospitalProfileRequest,
    admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin),
):
    """Updates hospital landing-page fields and publish state with checklist validation."""
    target_id = enforce_hospital_tenant_access(hospital_id, admin_ctx)
    return catalyst_service.update_hospital_profile(target_id, req.model_dump(exclude_unset=True), admin_ctx)

# 10. Dedicated Hospital Admin Operations with Tenant Authorization

class UpdateAppointmentStatusRequest(BaseModel):
    status: str
    reason: Optional[str] = None

class AddSpecialistDoctorRequest(BaseModel):
    name: str
    email: str
    phone: Optional[str] = None
    speciality_id: Optional[int] = 1
    qualification: str
    experience: Optional[int] = 5
    consultation_fee: Optional[float] = 800.0
    branch_id: Optional[int] = None
    practice_days: Optional[List[str]] = ["Mon", "Wed", "Fri"]
    start_time: Optional[str] = "09:00"
    end_time: Optional[str] = "17:00"
    avatar_url: Optional[str] = None

class SessionTiming(BaseModel):
    session_name: str = "morning"
    start_time: str = "09:00"
    end_time: str = "13:00"

class UpdateDoctorScheduleRequest(BaseModel):
    branch_id: Optional[int] = None
    consultation_fee: Optional[float] = None
    practice_days: Optional[List[str]] = None
    sessions: Optional[List[SessionTiming]] = None
    slot_duration_minutes: Optional[int] = 15
    start_time: Optional[str] = None
    end_time: Optional[str] = None

class UpdateDoctorProfileRequest(BaseModel):
    name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    avatar_url: Optional[str] = None
    qualification: Optional[str] = None
    designation: Optional[str] = None
    experience: Optional[int] = None
    speciality_id: Optional[int] = None
    speciality_ids: Optional[List[int]] = None
    additional_speciality_ids: Optional[List[int]] = None
    additional_specialities: Optional[List[str]] = None
    status: Optional[str] = None
    is_active: Optional[bool] = None
    consultation_fee: Optional[float] = None

class CreateHospitalBranchCustomRequest(BaseModel):
    name: str
    code: Optional[str] = None
    address: str
    city: Optional[str] = "Bengaluru"
    phone: str
    emergency_phone: Optional[str] = None
    operating_hours: Optional[str] = None
    category: Optional[str] = None
    image_url: Optional[str] = None

class UpdateHospitalBranchCustomRequest(BaseModel):
    name: Optional[str] = None
    address: Optional[str] = None
    phone: Optional[str] = None
    emergency_phone: Optional[str] = None
    operating_hours: Optional[str] = None
    category: Optional[str] = None
    image_url: Optional[str] = None

class CreateDepartmentCustomRequest(BaseModel):
    name: str
    code: Optional[str] = None
    description: Optional[str] = None
    icon: Optional[str] = "Heart"
    is_active: Optional[bool] = True
    doctor_ids: Optional[List[int]] = []

class UpdateDepartmentCustomRequest(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    icon_name: Optional[str] = None
    icon: Optional[str] = None
    status: Optional[str] = None
    is_active: Optional[bool] = True
    doctor_ids: Optional[List[int]] = None

class AffiliateDoctorRequest(BaseModel):
    doctor_id: int
    branch_id: int
    consultation_fee: float = 900.0
    designation: str = "Consultant Specialist"
    working_days: Optional[List[str]] = None
    sessions: Optional[List[Dict[str, Any]]] = None
    slot_duration: int = 20
    break_start_time: str = "13:00"
    break_end_time: str = "14:00"
    hospital_id: Optional[int] = None

@router.put("/hospital-admin/appointments/{appointment_id}/status")
def update_appointment_status_endpoint(
    appointment_id: int,
    req: UpdateAppointmentStatusRequest,
    admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin)
):
    """Updates appointment status and releases slot idempotently on cancellation."""
    return catalyst_service.update_hospital_appointment_status(
        appointment_rowid=appointment_id,
        new_status=req.status,
        admin_ctx=admin_ctx,
        reason=req.reason
    )

@router.post("/hospital-admin/appointments/{appointment_id}/sync-sheets")
def sync_appointment_sheets_endpoint(
    appointment_id: int,
    admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin)
):
    """Triggers Google Sheets sync for an appointment."""
    return catalyst_service.sync_hospital_appointment_sheets(
        appointment_rowid=appointment_id,
        admin_ctx=admin_ctx
    )

@router.post("/hospital-admin/appointments/{appointment_id}/send-whatsapp")
def send_appointment_whatsapp_endpoint(
    appointment_id: int,
    admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin)
):
    """Dispatches WhatsApp notification pass for an appointment."""
    return catalyst_service.send_hospital_appointment_whatsapp(
        appointment_rowid=appointment_id,
        admin_ctx=admin_ctx
    )

@router.post("/hospital-admin/doctors/{hospital_id}")
def add_specialist_doctor_endpoint(
    hospital_id: int,
    req: AddSpecialistDoctorRequest,
    admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin)
):
    """Adds a new specialist doctor to the hospital roster."""
    target_id = enforce_hospital_tenant_access(hospital_id, admin_ctx)
    return catalyst_service.add_hospital_specialist_doctor(
        hospital_id=target_id,
        doc_data=req.dict(),
        admin_ctx=admin_ctx
    )

@router.put("/hospital-admin/doctors/{doctor_id}/profile")
def update_doctor_profile_endpoint(
    doctor_id: int,
    req: UpdateDoctorProfileRequest,
    hospital_id: int = Query(...),
    admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin)
):
    """Updates doctor profile and qualifications with field-level permissions."""
    target_id = enforce_hospital_tenant_access(hospital_id, admin_ctx)
    return catalyst_service.update_doctor_profile_by_admin(
        doctor_id=doctor_id,
        hospital_id=target_id,
        profile_data=req.dict(exclude_unset=True),
        admin_ctx=admin_ctx
    )

@router.put("/hospital-admin/doctors/{doctor_id}/schedule")
def update_doctor_schedule_endpoint(
    doctor_id: int,
    req: UpdateDoctorScheduleRequest,
    hospital_id: int = Query(...),
    admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin)
):
    """Updates practice schedule and fee for a doctor across multiple daily sessions and slot durations."""
    target_id = enforce_hospital_tenant_access(hospital_id, admin_ctx)
    return catalyst_service.update_doctor_schedule(
        doctor_id=doctor_id,
        hospital_id=target_id,
        schedule_data=req.dict(exclude_unset=True),
        admin_ctx=admin_ctx
    )

@router.get("/hospital-admin/available-doctors")
def get_available_platform_doctors_endpoint(
    hospital_id: int = Query(...),
    admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin)
):
    """
    Returns platform doctors for cross-hospital affiliation.
    Enables single central doctor identity across hospitals without duplicate doctor rows.
    """
    target_id = enforce_hospital_tenant_access(hospital_id, admin_ctx)
    return {
        "success": True,
        "doctors": catalyst_service.get_platform_doctors_for_affiliation(target_id, viewer_ctx=admin_ctx)
    }

@router.post("/hospital-admin/affiliate-doctor")
def affiliate_existing_doctor_endpoint(
    req: AffiliateDoctorRequest,
    hospital_id: Optional[int] = Query(None),
    admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin)
):
    """
    Affiliates an existing registered doctor to a hospital branch without duplicating doctor profile.
    """
    effective_hosp_id = hospital_id if hospital_id is not None else (req.hospital_id if req.hospital_id is not None else getattr(admin_ctx, "hospital_id", None))
    target_id = enforce_hospital_tenant_access(effective_hosp_id, admin_ctx)
    return catalyst_service.affiliate_doctor_to_branch(
        hospital_id=target_id,
        branch_id=req.branch_id,
        doctor_id=req.doctor_id,
        consultation_fee=req.consultation_fee,
        designation=req.designation,
        working_days=req.working_days,
        sessions=req.sessions,
        slot_duration=req.slot_duration,
        break_start_time=req.break_start_time,
        break_end_time=req.break_end_time,
        viewer_ctx=admin_ctx
    )

@router.post("/hospital-admin/branches/{hospital_id}")
def create_hospital_branch_endpoint(
    hospital_id: int,
    req: CreateHospitalBranchCustomRequest,
    admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin)
):
    """Adds a new physical branch to the hospital."""
    target_id = enforce_hospital_tenant_access(hospital_id, admin_ctx)
    return catalyst_service.create_hospital_branch_custom(
        hospital_id=target_id,
        branch_data=req.dict(),
        admin_ctx=admin_ctx
    )

@router.put("/hospital-admin/branches/{branch_id}")
def update_hospital_branch_endpoint(
    branch_id: int,
    req: UpdateHospitalBranchCustomRequest,
    admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin)
):
    """Updates campus branch details."""
    enforce_branch_tenant_access(branch_id, admin_ctx)
    return catalyst_service.update_hospital_branch_custom(
        branch_id=branch_id,
        branch_data=req.dict(exclude_unset=True),
        admin_ctx=admin_ctx
    )


@router.post("/hospital-admin/departments/{hospital_id}")
def create_department_endpoint(
    hospital_id: int,
    req: CreateDepartmentCustomRequest,
    admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin)
):
    """Adds a clinical department/speciality."""
    target_id = enforce_hospital_tenant_access(hospital_id, admin_ctx)
    return catalyst_service.create_hospital_department_custom(
        hospital_id=target_id,
        dept_data=req.dict(),
        admin_ctx=admin_ctx
    )


@router.put("/hospital-admin/departments/{dept_id}")
def update_department_endpoint(
    dept_id: int,
    req: UpdateDepartmentCustomRequest,
    admin_ctx: HospitalAdminContext = Depends(get_current_hospital_admin)
):
    """Updates department details."""
    return catalyst_service.update_hospital_department_custom(
        dept_id=dept_id,
        dept_data=req.dict(exclude_unset=True),
        admin_ctx=admin_ctx
    )

@router.post("/developer/access-hospital")
def developer_access_hospital(
    req: DeveloperAccessHospitalRequest,
    current_user: CatalystUserContext = Depends(require_super_admin)
):
    """
    Developer Superadmin explicit, audited workspace access to any hospital.
    Eliminates silent impersonation.
    """
    return catalyst_service.developer_access_hospital(
        hospital_rowid=req.hospital_id,
        super_admin_user=current_user,
        reason=req.reason
    )


# ==============================================================================
# 11. COMPLETE DOCTOR PROFILE & PRACTICE EDITOR ENDPOINTS
# ==============================================================================

class AvatarUploadRequest(BaseModel):
    image_data: str


@router.get("/doctor-editor/{doctor_id}")
def get_doctor_editor_endpoint(
    doctor_id: str,
    viewer_ctx: Any = Depends(get_current_doctor_or_admin)
):
    """
    Returns complete structured doctor profile, multi-hospital affiliations,
    schedules, and available options for the Complete Doctor Profile Editor.
    """
    return catalyst_service.get_complete_doctor_profile(doctor_id, viewer_ctx)


@router.put("/doctor-editor/{doctor_id}")
def save_doctor_editor_endpoint(
    doctor_id: str,
    payload: Dict[str, Any],
    request: Request,
    viewer_ctx: Any = Depends(get_current_doctor_or_admin)
):
    """
    Saves all 8 sections (A through H) of the doctor profile and practice schedule
    with strict role-based access control and confirmed appointment preservation.
    """
    client_ip = request.client.host if request.client else None
    return catalyst_service.save_complete_doctor_profile(
        doctor_identifier=doctor_id,
        payload=payload,
        viewer_ctx=viewer_ctx,
        ip_address=client_ip
    )


@router.post("/doctor-editor/upload-avatar")
def upload_doctor_avatar_endpoint(
    req: AvatarUploadRequest,
    viewer_ctx: Any = Depends(get_current_doctor_or_admin)
):
    """
    Registers an avatar URL / image data for the doctor profile.
    """
    return {"success": True, "avatar_url": req.image_data}


# ==============================================================================
# 12. AUTHORITATIVE PUBLIC PATIENT-FACING DOCTOR ENDPOINTS (ZERO HARDCODING)
# ==============================================================================

@router.get("/public/doctors/{hospital_slug}/{doctor_slug}")
def get_public_hospital_doctor_endpoint(hospital_slug: str, doctor_slug: str):
    """
    Public authoritative endpoint for patient-facing booking page (HospitalDoctorBookingPage.tsx).
    Single source of truth from Catalyst Data Store.
    """
    return catalyst_service.get_public_doctor_profile(hospital_slug, doctor_slug)


@router.get("/public/doctors/{identifier}")
def get_public_doctor_profile_endpoint(identifier: str):
    """
    Public authoritative endpoint for patient-facing doctor profile page (DoctorProfilePage.tsx).
    Single source of truth from Catalyst Data Store.
    """
    return catalyst_service.get_public_doctor_by_identifier(identifier)


@router.get("/public/hospitals/{hospital_slug}/specialities")
def get_public_hospital_specialities_endpoint(hospital_slug: str):
    """
    Public authoritative endpoint for a hospital's active specialities and their assigned doctors.
    Only active specialities with active, eligible doctor assignments appear.
    """
    return catalyst_service.get_public_hospital_specialities(hospital_slug)



