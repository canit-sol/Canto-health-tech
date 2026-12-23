"""
CANTO Health Tech — Super Admin Hospital Admin Accounts & License Management Router
100% backed by Zoho Catalyst Data Store.
"""

import json
import re
import secrets
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

from auth import (
    UserContext,
    check_rate_limit,
    get_client_ip,
    get_current_user,
    require_super_admin,
    write_security_audit,
)
from catalyst_store import CatalystDuplicateError, catalyst_store
from email_service import send_email
from licensing import (
    check_and_send_license_warnings,
    get_hospital_license_summary,
)
from routers.auth import create_one_time_token, frontend_base_url, invalidate_user_tokens

router = APIRouter(prefix="/api/admin/hospitals", tags=["Super Admin Accounts & Licensing"])
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _write_audit(
    actor_id: str,
    action: str,
    entity_type: str,
    entity_id: str,
    old_values: Optional[Dict[str, Any]] = None,
    new_values: Optional[Dict[str, Any]] = None,
    ip_address: Optional[str] = None,
) -> None:
    write_security_audit(
        actor_user_id=actor_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        old_values=old_values,
        new_values=new_values,
        ip_address=ip_address,
    )


def _admin_invite_status(user_row: Dict[str, Any]) -> str:
    if user_row.get("is_active") is False:
        return "Deactivated"
    if user_row.get("password_hash") and str(user_row["password_hash"]).strip():
        return "Active"
    return "Pending"


class CreateHospitalAdminRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    email: str = Field(..., min_length=5, max_length=150)
    phone: Optional[str] = Field(None, max_length=30)


class UpdateAdminStatusRequest(BaseModel):
    is_active: bool


class UpsertHospitalLicenseRequest(BaseModel):
    plan_name: str = Field(..., min_length=1, max_length=120)
    max_doctors: int = Field(..., ge=0, le=10000)
    valid_from: Optional[str] = None
    valid_until: Optional[str] = None
    status: str = Field("active", pattern="^(active|suspended|expired)$")
    notes: Optional[str] = None


@router.get("/{hospital_id}/admins")
def list_hospital_admins(
    hospital_id: str,
    _admin: UserContext = Depends(require_super_admin),
):
    """Lists all Hospital Admins scoped to `hospital_id` with invite & last-login status."""
    hosp = catalyst_store.find_one("hospitals", id=hospital_id)
    if not hosp:
        raise HTTPException(status_code=404, detail="Hospital not found.")

    ur_rows = catalyst_store.select("user_roles", where={"hospital_id": hospital_id, "role_id": "hospital_admin"})
    admin_user_ids = {ur.get("user_id") for ur in ur_rows if ur.get("user_id")}
    users_by_id = {u["id"]: u for u in catalyst_store.list_all("users") if u.get("id")}

    admins: List[Dict[str, Any]] = []
    for uid in sorted(admin_user_ids):
        u = users_by_id.get(uid)
        if not u:
            continue
        admins.append(
            {
                "id": u["id"],
                "name": u.get("name") or f"{u.get('first_name') or ''} {u.get('last_name') or ''}".strip() or u.get("email"),
                "email": u.get("email") or "",
                "phone": u.get("phone") or "",
                "username": u.get("username") or u.get("email") or "",
                "is_active": u.get("is_active") is not False,
                "has_password": bool(u.get("password_hash") and str(u["password_hash"]).strip()),
                "invite_status": _admin_invite_status(u),
                "last_login_at": u.get("last_login_at"),
                "locked_until": u.get("locked_until"),
                "created_at": u.get("created_at"),
            }
        )
    admins.sort(key=lambda a: (a.get("name") or "").lower())
    return {"hospital_id": hospital_id, "admins": admins}


@router.post("/{hospital_id}/admins", status_code=201)
def create_hospital_admin(
    hospital_id: str,
    req: CreateHospitalAdminRequest,
    super_admin: UserContext = Depends(require_super_admin),
):
    """Creates a Hospital Admin for `hospital_id` and sends a 48-hour single-use invite email."""
    hosp = catalyst_store.find_one("hospitals", id=hospital_id)
    if not hosp:
        raise HTTPException(status_code=404, detail="Hospital not found.")

    clean_email = req.email.strip().lower()
    clean_name = req.name.strip()
    if not clean_name:
        raise HTTPException(status_code=422, detail="Please provide the administrator's full name.")
    if not _EMAIL_RE.match(clean_email):
        raise HTTPException(status_code=422, detail="Please provide a valid email address.")

    existing_user = catalyst_store.find_one("users", email=clean_email)
    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This email is already in use by another account.",
        )

    now_iso = datetime.now(timezone.utc).isoformat()
    user_id = f"ha-{secrets.token_hex(5)}"
    parts = clean_name.split(None, 1)
    first_name = parts[0] if parts else clean_name
    last_name = parts[1] if len(parts) > 1 else ""

    try:
        created_user = catalyst_store.insert(
            "users",
            {
                "id": user_id,
                "role_id": "hospital_admin",
                "name": clean_name,
                "first_name": first_name,
                "last_name": last_name,
                "email": clean_email,
                "username": clean_email,
                "phone": req.phone.strip() if req.phone else None,
                "password_hash": None,
                "is_active": True,
                "failed_login_attempts": 0,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
    except CatalystDuplicateError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This email cannot be used.",
        )

    catalyst_store.insert(
        "user_roles",
        {
            "id": f"ur-{secrets.token_hex(4)}",
            "user_id": user_id,
            "role_id": "hospital_admin",
            "hospital_id": hospital_id,
            "composite_key": f"{user_id}_hospital_admin_{hospital_id}_all",
            "granted_at": now_iso,
        },
    )
    catalyst_store.insert(
        "hospital_admins",
        {
            "id": f"hadm-{secrets.token_hex(4)}",
            "user_id": user_id,
            "hospital_id": hospital_id,
            "is_primary": False,
            "can_manage_billing": True,
            "can_manage_staff": True,
            "is_active": True,
        },
    )

    raw_token, expires_at = create_one_time_token(user_id, token_type="account_invite", ttl_hours=48)
    base = frontend_base_url()
    hosp_slug = hosp.get("slug") or hospital_id
    email_res = send_email(
        clean_email,
        "account_invite",
        {
            "name": clean_name,
            "hospital_name": hosp.get("name") or hospital_id,
            "hospital_slug": hosp_slug,
            "public_url": f"{base}/{hosp_slug}",
            "role": "Hospital Admin",
            "username": clean_email,
            "dashboard_url": f"{base}/admin/hospital/{hosp_slug}",
            "login_url": f"{base}/login",
            "action_url": f"{base}/set-password?token={raw_token}",
        },
    )

    _write_audit(
        super_admin.user_id,
        "ADMIN_CREATED",
        "hospital_admin",
        user_id,
        None,
        {"hospital_id": hospital_id, "email": clean_email, "name": clean_name, "email_status": email_res.get("status")},
    )

    return {
        "success": True,
        "invite_sent": email_res.get("status") == "sent",
        "email_status": email_res.get("status"),
        "email_error": email_res.get("error"),
        "admin": {
            "id": user_id,
            "name": clean_name,
            "email": clean_email,
            "phone": req.phone.strip() if req.phone else "",
            "username": clean_email,
            "is_active": True,
            "has_password": False,
            "invite_status": "Pending",
            "last_login_at": None,
            "created_at": created_user.get("created_at") or now_iso,
        },
        "expires_at": expires_at,
    }


def _resolve_hospital_admin(hospital_id: str, user_id: str) -> Dict[str, Any]:
    ur = catalyst_store.find_one(
        "user_roles", user_id=user_id, role_id="hospital_admin", hospital_id=hospital_id
    )
    if not ur:
        raise HTTPException(status_code=404, detail="Hospital admin not found for this hospital.")
    u = catalyst_store.find_one("users", id=user_id)
    if not u:
        raise HTTPException(status_code=404, detail="Admin user record not found.")
    return u


@router.put("/{hospital_id}/admins/{user_id}/status")
def update_hospital_admin_status(
    hospital_id: str,
    user_id: str,
    req: UpdateAdminStatusRequest,
    super_admin: UserContext = Depends(require_super_admin),
):
    """Deactivates or reactivates a Hospital Admin account and logs the change."""
    u = _resolve_hospital_admin(hospital_id, user_id)
    old_active = u.get("is_active") is not False
    now_iso = datetime.now(timezone.utc).isoformat()
    catalyst_store.update_by_rowid(
        "users",
        str(u["ROWID"]),
        {"is_active": bool(req.is_active), "updated_at": now_iso},
    )
    if not req.is_active:
        catalyst_store.delete_where("user_sessions", {"user_id": user_id})
        invalidate_user_tokens(user_id)
        try:
            catalyst_store.update_where(
                "hospital_admins",
                {"user_id": user_id, "hospital_id": hospital_id},
                {"status": "inactive"},
            )
        except Exception:
            pass
    else:
        try:
            catalyst_store.update_where(
                "hospital_admins",
                {"user_id": user_id, "hospital_id": hospital_id},
                {"status": "active"},
            )
        except Exception:
            pass

    _write_audit(
        super_admin.user_id,
        "ADMIN_DEACTIVATED" if not req.is_active else "ADMIN_REACTIVATED",
        "hospital_admin",
        user_id,
        {"is_active": old_active},
        {"is_active": bool(req.is_active), "hospital_id": hospital_id},
    )
    return {"success": True, "is_active": bool(req.is_active)}


@router.post("/{hospital_id}/admins/{user_id}/resend-invite")
def resend_hospital_admin_invite(
    hospital_id: str,
    user_id: str,
    request: Request,
    super_admin: UserContext = Depends(require_super_admin),
):
    """Sends a fresh 48-hour single-use account_invite email to the Hospital Admin."""
    client_ip = get_client_ip(request)
    if not check_rate_limit(f"admin_resend_ip:{client_ip}", max_requests=20, window_seconds=300):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many invite resend requests. Please wait a few minutes.",
        )
    hosp = catalyst_store.find_one("hospitals", id=hospital_id) or {}
    u = _resolve_hospital_admin(hospital_id, user_id)
    target_email = (u.get("email") or "").strip().lower()
    if target_email and not check_rate_limit(f"resend_email:{target_email}", max_requests=5, window_seconds=300):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many invite resend requests for this email. Please wait a few minutes.",
        )
    raw_token, expires_at = create_one_time_token(user_id, token_type="account_invite", ttl_hours=48)
    base = frontend_base_url()
    hosp_slug = hosp.get("slug") or hospital_id
    email_res = send_email(
        u["email"],
        "account_invite",
        {
            "name": u.get("name") or "Administrator",
            "hospital_name": hosp.get("name") or hospital_id,
            "hospital_slug": hosp_slug,
            "public_url": f"{base}/{hosp_slug}",
            "role": "Hospital Admin",
            "username": u.get("username") or u["email"],
            "dashboard_url": f"{base}/admin/hospital/{hosp_slug}",
            "login_url": f"{base}/login",
            "action_url": f"{base}/set-password?token={raw_token}",
        },
    )
    _write_audit(
        super_admin.user_id,
        "ADMIN_INVITE",
        "hospital_admin",
        user_id,
        None,
        {"hospital_id": hospital_id, "email": u.get("email"), "email_status": email_res.get("status")},
        ip_address=client_ip,
    )
    return {
        "success": email_res.get("status") != "failed",
        "invite_sent": email_res.get("status") == "sent",
        "email_status": email_res.get("status"),
        "email_error": email_res.get("error"),
        "message": (
            f"Invite delivery failed: {email_res.get('error')}"
            if email_res.get("status") == "failed"
            else "Invitation email sent."
        ),
        "expires_at": expires_at,
    }


@router.post("/{hospital_id}/admins/{user_id}/force-reset")
def force_hospital_admin_reset(
    hospital_id: str,
    user_id: str,
    request: Request,
    super_admin: UserContext = Depends(require_super_admin),
):
    """Revokes sessions and emails a 1-hour single-use password reset link to the Hospital Admin."""
    client_ip = get_client_ip(request)
    u = _resolve_hospital_admin(hospital_id, user_id)
    catalyst_store.delete_where("user_sessions", {"user_id": user_id})
    raw_token, expires_at = create_one_time_token(user_id, token_type="password_reset", ttl_hours=1)
    base = frontend_base_url()
    email_res = send_email(
        u["email"],
        "password_reset",
        {
            "name": u.get("name") or "Administrator",
            "action_url": f"{base}/reset-password?token={raw_token}",
        },
    )
    _write_audit(
        super_admin.user_id,
        "ADMIN_FORCE_RESET",
        "hospital_admin",
        user_id,
        None,
        {"hospital_id": hospital_id, "email": u.get("email"), "email_status": email_res.get("status")},
        ip_address=client_ip,
    )
    return {
        "success": email_res.get("status") != "failed",
        "email_status": email_res.get("status"),
        "email_error": email_res.get("error"),
        "message": (
            f"Reset email failed: {email_res.get('error')}"
            if email_res.get("status") == "failed"
            else "Password reset email sent."
        ),
        "expires_at": expires_at,
    }


@router.get("/{hospital_id}/license")
def get_hospital_license(
    hospital_id: str,
    user: UserContext = Depends(get_current_user),
):
    """Returns read-only license summary for Super Admin or scoped Hospital Admin."""
    if not user.is_super_admin:
        if not (user.is_hospital_admin and hospital_id in user.hospital_ids):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permissions to access this page.",
            )
    hosp = catalyst_store.find_one("hospitals", id=hospital_id)
    if not hosp:
        raise HTTPException(status_code=404, detail="Hospital not found.")
    return get_hospital_license_summary(hospital_id)


@router.put("/{hospital_id}/license")
def upsert_hospital_license(
    hospital_id: str,
    req: UpsertHospitalLicenseRequest,
    super_admin: UserContext = Depends(require_super_admin),
):
    """Super Admin creates/updates a hospital's doctor seat license and audit-logs the change."""
    hosp = catalyst_store.find_one("hospitals", id=hospital_id)
    if not hosp:
        raise HTTPException(status_code=404, detail="Hospital not found.")

    now_iso = datetime.now(timezone.utc).isoformat()
    existing = catalyst_store.find_one("hospital_licenses", hospital_id=hospital_id)
    old_snap = dict(existing) if existing else None

    if existing:
        updates: Dict[str, Any] = {
            "plan_name": req.plan_name.strip(),
            "max_doctors": req.max_doctors,
            "valid_from": req.valid_from.strip() if req.valid_from else None,
            "valid_until": req.valid_until.strip() if req.valid_until else None,
            "status": req.status,
            "notes": req.notes.strip() if req.notes else None,
            "updated_by": super_admin.user_id,
            "updated_at": now_iso,
        }
        if req.valid_until != existing.get("valid_until"):
            updates["warn_30d_sent"] = False
            updates["warn_7d_sent"] = False
        if req.max_doctors != existing.get("max_doctors"):
            updates["warn_90pct_sent"] = False
        catalyst_store.update_by_rowid("hospital_licenses", str(existing["ROWID"]), updates)
    else:
        catalyst_store.insert(
            "hospital_licenses",
            {
                "id": f"lic-{secrets.token_hex(5)}",
                "hospital_id": hospital_id,
                "plan_name": req.plan_name.strip(),
                "max_doctors": req.max_doctors,
                "valid_from": req.valid_from.strip() if req.valid_from else None,
                "valid_until": req.valid_until.strip() if req.valid_until else None,
                "status": req.status,
                "notes": req.notes.strip() if req.notes else None,
                "warn_30d_sent": False,
                "warn_7d_sent": False,
                "warn_90pct_sent": False,
                "updated_by": super_admin.user_id,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )

    summary = get_hospital_license_summary(hospital_id)
    _write_audit(
        super_admin.user_id,
        "LICENSE_UPDATED",
        "hospital_license",
        hospital_id,
        old_snap,
        summary,
    )

    # Notify hospital admins of license update
    ur_rows = catalyst_store.select("user_roles", where={"hospital_id": hospital_id, "role_id": "hospital_admin"})
    users_by_id = {u["id"]: u for u in catalyst_store.list_all("users") if u.get("id")}
    for ur in ur_rows:
        u = users_by_id.get(ur.get("user_id") or "")
        if u and u.get("is_active", True) is not False and u.get("email"):
            send_email(
                u["email"],
                "license_updated",
                {
                    "hospital_name": hosp.get("name") or hospital_id,
                    "plan_name": summary["plan_name"],
                    "status": summary["status"],
                    "max_doctors": summary["max_doctors"],
                    "valid_until": summary.get("valid_until") or "N/A",
                },
            )

    check_and_send_license_warnings(hospital_id)
    return {"success": True, "license": get_hospital_license_summary(hospital_id)}


@router.get("/{hospital_id}/audit-logs")
def list_hospital_audit_logs(
    hospital_id: str,
    limit: int = 100,
    user: UserContext = Depends(require_super_admin),
):
    """Returns audit log entries for a hospital's admin/doctor accounts and license changes."""
    hosp = catalyst_store.find_one("hospitals", id=hospital_id)
    if not hosp:
        raise HTTPException(status_code=404, detail="Hospital not found.")

    ur_rows = catalyst_store.select("user_roles", where={"hospital_id": hospital_id})
    hospital_user_ids = {ur.get("user_id") for ur in ur_rows if ur.get("user_id")}
    doctors = catalyst_store.select("doctors", where={"hospital_id": hospital_id})
    hospital_doctor_ids = {d.get("id") for d in doctors if d.get("id")}
    for d in doctors:
        if d.get("user_id"):
            hospital_user_ids.add(d["user_id"])

    users_by_id = {u.get("id"): u for u in catalyst_store.list_all("users") if u.get("id")}
    all_logs = catalyst_store.list_all("audit_logs")

    matched: List[Dict[str, Any]] = []
    for row in all_logs:
        etype = (row.get("entity_type") or "").strip()
        eid = str(row.get("entity_id") or "")
        is_match = (
            eid == hospital_id
            or (etype in ("hospital_admin", "user", "hospital_license") and eid in hospital_user_ids)
            or (etype == "doctor" and eid in hospital_doctor_ids)
        )
        if not is_match:
            continue
        actor = users_by_id.get(row.get("user_id") or "") or {}
        actor_name = f"{actor.get('first_name') or ''} {actor.get('last_name') or ''}".strip() or actor.get("email") or row.get("user_id") or "System"
        matched.append(
            {
                "id": row.get("id"),
                "when": row.get("CREATEDTIME") or row.get("created_at") or "",
                "actor_id": row.get("user_id") or "",
                "actor_name": actor_name,
                "actor_email": actor.get("email") or "",
                "ip_address": row.get("ip_address") or "",
                "action": row.get("action") or "",
                "entity_type": etype,
                "entity_id": eid,
                "old_values": row.get("old_values"),
                "new_values": row.get("new_values"),
            }
        )

    matched.sort(key=lambda r: str(r.get("when") or ""), reverse=True)
    safe_limit = max(1, min(limit, 500))
    return {"hospital_id": hospital_id, "logs": matched[:safe_limit]}


class SendTestEmailRequest(BaseModel):
    to_email: str = Field(..., min_length=5, max_length=255)
    template: str = Field(default="admin_account_created")


@router.post("/{hospital_id}/test-email")
def send_hospital_test_email(
    hospital_id: str,
    req: SendTestEmailRequest,
    user: UserContext = Depends(require_super_admin),
):
    """Super Admin diagnostic: sends a real template email and returns the email_log result."""
    hosp = catalyst_store.find_one("hospitals", id=hospital_id)
    if not hosp:
        raise HTTPException(status_code=404, detail="Hospital not found.")

    to_email = req.to_email.strip().lower()
    if "@" not in to_email or "." not in to_email.split("@")[-1]:
        raise HTTPException(status_code=422, detail="Please enter a valid recipient email address.")

    allowed_templates = {"admin_account_created", "account_invite", "password_reset", "license_updated"}
    tpl = req.template.strip() if req.template.strip() in allowed_templates else "admin_account_created"

    hosp_name = hosp.get("name") or hospital_id
    hosp_slug = hosp.get("slug") or hospital_id
    base = frontend_base_url()
    context = {
        "name": "SMTP Verification Test",
        "hospital_name": hosp_name,
        "hospital_slug": hosp_slug,
        "public_url": f"{base}/{hosp_slug}",
        "role": "Hospital Admin",
        "username": to_email,
        "dashboard_url": f"{base}/admin/hospital/{hosp_slug}",
        "login_url": f"{base}/login",
        "action_url": f"{base}/set-password?token=smtp-verification-preview",
        "plan_name": "Production Verification",
        "status": "active",
        "max_doctors": "Unlimited",
        "valid_until": "N/A",
    }

    email_res = send_email(to_email, tpl, context)
    ok = email_res.get("status") != "failed"
    logs = [
        r
        for r in catalyst_store.list_all("email_log")
        if str(r.get("recipient") or "").strip().lower() == to_email and r.get("template") == tpl
    ]
    logs.sort(key=lambda r: str(r.get("CREATEDTIME") or r.get("sent_at") or ""), reverse=True)
    latest = logs[0] if logs else None

    _write_audit(
        user.user_id,
        "TEST_EMAIL_SENT",
        "hospital",
        hospital_id,
        None,
        {"to_email": to_email, "template": tpl, "status": email_res.get("status")},
    )

    return {
        "success": ok,
        "email_status": email_res.get("status"),
        "email_error": email_res.get("error"),
        "email_log": latest,
    }


@router.get("/{hospital_id}/email-logs")
def list_hospital_email_logs(
    hospital_id: str,
    limit: int = 50,
    user: UserContext = Depends(require_super_admin),
):
    """Returns recent email delivery logs for accounts belonging to a hospital (never exposes tokens)."""
    hosp = catalyst_store.find_one("hospitals", id=hospital_id)
    if not hosp:
        raise HTTPException(status_code=404, detail="Hospital not found.")

    ur_rows = catalyst_store.select("user_roles", where={"hospital_id": hospital_id})
    user_ids = {ur.get("user_id") for ur in ur_rows if ur.get("user_id")}
    for d in catalyst_store.select("doctors", where={"hospital_id": hospital_id}):
        if d.get("user_id"):
            user_ids.add(d["user_id"])
    users_by_id = {u.get("id"): u for u in catalyst_store.list_all("users") if u.get("id")}
    recipients = {
        str(users_by_id[uid].get("email") or "").strip().lower()
        for uid in user_ids
        if uid in users_by_id and users_by_id[uid].get("email")
    }

    rows = [
        r
        for r in catalyst_store.list_all("email_log")
        if str(r.get("recipient") or "").strip().lower() in recipients
    ]
    rows.sort(key=lambda r: str(r.get("sent_at") or r.get("CREATEDTIME") or ""), reverse=True)
    safe_limit = max(1, min(limit, 200))
    return {"hospital_id": hospital_id, "logs": rows[:safe_limit]}
