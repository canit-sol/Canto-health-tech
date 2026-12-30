"""
CANTO Health Tech — Authentication, Session & Password Management Router
100% backed by Zoho Catalyst Data Store (`users`, `user_roles`, `roles`, `user_sessions`, `password_reset_tokens`, `login_logs`).
"""

import hashlib
import json
import os
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional, Dict, Any, Tuple
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status, Request
from pydantic import BaseModel, Field

from catalyst_store import catalyst_store
from config import IS_TEST_MODE
from email_service import send_email
from auth import (
    get_current_user,
    create_user_session,
    UserContext,
    hash_password,
    verify_password,
    validate_password_strength,
    get_client_ip,
    check_rate_limit,
    is_login_rate_limited,
    record_failed_login,
    clear_failed_logins,
    verify_turnstile_token,
    write_security_audit,
    _is_not_expired,
)
from totp_utils import build_otpauth_uri, generate_totp_secret, verify_totp_code

router = APIRouter(prefix="/api/auth", tags=["Authentication & Password Management"])

_USERNAME_RE = re.compile(r"^[a-zA-Z0-9._-]{3,40}$")
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
LOCKOUT_THRESHOLD = 5
LOCKOUT_MINUTES = 15


def hash_one_time_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def frontend_base_url() -> str:
    return os.environ.get("CANTO_FRONTEND_URL", "").strip().rstrip("/") or "http://localhost:5173"


def invalidate_user_tokens(user_id: str) -> int:
    """Marks every unused one-time invite/reset token for `user_id` as used so older tokens cannot be redeemed."""
    now_iso = datetime.now(timezone.utc).isoformat()
    rows = catalyst_store.select("password_reset_tokens", where={"user_id": user_id})
    invalidated = 0
    for row in rows:
        if not row.get("used_at") and row.get("ROWID"):
            catalyst_store.update_by_rowid(
                "password_reset_tokens",
                str(row["ROWID"]),
                {"used_at": now_iso},
            )
            invalidated += 1
    return invalidated


def create_one_time_token(user_id: str, token_type: str = "account_invite", ttl_hours: float = 48) -> Tuple[str, str]:
    """
    Invalidates any older unused tokens for `user_id`, creates a fresh 32+ byte single-use token,
    stores ONLY its SHA-256 hash in `password_reset_tokens`, and returns `(raw_token, expires_at_iso)`.
    """
    invalidate_user_tokens(user_id)
    prefix = "invite_" if token_type == "account_invite" else "reset_"
    raw_token = f"{prefix}{secrets.token_urlsafe(32)}"
    token_hash = hash_one_time_token(raw_token)
    now = datetime.now(timezone.utc)
    expires_at = (now + timedelta(hours=ttl_hours)).isoformat()
    catalyst_store.insert(
        "password_reset_tokens",
        {
            "id": f"tok-{secrets.token_hex(6)}",
            "user_id": user_id,
            "token": token_hash,
            "token_type": token_type,
            "expires_at": expires_at,
            "created_at": now.isoformat(),
        },
    )
    return raw_token, expires_at


def _write_auth_audit(
    actor_user_id: Optional[str],
    action: str,
    entity_type: str,
    entity_id: str,
    old_values: Optional[Dict[str, Any]] = None,
    new_values: Optional[Dict[str, Any]] = None,
    ip_address: Optional[str] = None,
) -> None:
    write_security_audit(
        actor_user_id=actor_user_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        old_values=old_values,
        new_values=new_values,
        ip_address=ip_address,
    )


class LoginRequest(BaseModel):
    email: str = Field(..., description="Registered user email or username")
    password: str = Field(..., min_length=1, description="Account password")
    totp_code: Optional[str] = Field(None, description="Optional 6-digit TOTP two-factor code")
    cf_turnstile_token: Optional[str] = Field(None, description="Cloudflare Turnstile token")


class ForgotPasswordRequest(BaseModel):
    email: str = Field(..., description="Registered account email or username")
    cf_turnstile_token: Optional[str] = Field(None, description="Cloudflare Turnstile token")


class TOTPVerifyRequest(BaseModel):
    code: str = Field(..., min_length=6, max_length=8)


class SetPasswordRequest(BaseModel):
    token: str = Field(..., description="One-time password setup/reset token")
    new_password: str = Field(..., min_length=8, description="New password (minimum 8 characters)")


class UpdateAccountSecurityRequest(BaseModel):
    username: Optional[str] = None
    email: Optional[str] = None
    current_password: Optional[str] = None
    new_password: Optional[str] = None


def _find_user_by_email_or_username(identifier: str) -> Optional[Dict[str, Any]]:
    norm = identifier.strip().lower()
    if not norm:
        return None
    for u in catalyst_store.list_all("users"):
        if (u.get("email") or "").strip().lower() == norm:
            return u
        if u.get("username") and str(u.get("username")).strip().lower() == norm:
            return u
    return None


def _is_deleted_doctor_account(user_id: str) -> bool:
    doc = catalyst_store.find_one("doctors", id=user_id)
    if not doc:
        return False
    return str(doc.get("status") or "active").strip().lower() in ("deleted", "archived")


@router.post("/login")
def login(req: LoginRequest, request: Request):
    """
    Authenticates by email or username and bcrypt password hash against Catalyst Data Store.
    Enforces minimum 8-char validation, rejects empty/null password hashes,
    and applies sliding-window IP & account rate limiting.
    """
    client_ip = get_client_ip(request)
    verify_turnstile_token(req.cf_turnstile_token, remote_ip=client_ip)
    normalized_email = req.email.lower().strip()

    if is_login_rate_limited(client_ip) or is_login_rate_limited(normalized_email):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed login attempts. Please wait 5 minutes before trying again.",
        )

    user = _find_user_by_email_or_username(normalized_email)

    if not user:
        record_failed_login(client_ip)
        record_failed_login(normalized_email)
        _write_auth_audit(
            None,
            "LOGIN_FAILED",
            "user",
            normalized_email[:64] or "unknown",
            None,
            {"reason": "unknown_account", "identifier": normalized_email},
            ip_address=client_ip,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    if user.get("is_active") is False or _is_deleted_doctor_account(user["id"]):
        _write_auth_audit(
            user["id"],
            "LOGIN_BLOCKED",
            "user",
            user["id"],
            None,
            {"reason": "account_deactivated"},
            ip_address=client_ip,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated. Contact your administrator.",
        )

    locked_until_raw = user.get("locked_until")
    if locked_until_raw and str(locked_until_raw).strip() and _is_not_expired(str(locked_until_raw)):
        _write_auth_audit(
            user["id"],
            "LOGIN_LOCKED",
            "user",
            user["id"],
            None,
            {"reason": "account_locked"},
            ip_address=client_ip,
        )
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Account locked for 15 minutes due to 5 failed login attempts. Please try again later.",
        )

    pwd_hash = user.get("password_hash")
    if not pwd_hash or not str(pwd_hash).strip():
        record_failed_login(client_ip)
        record_failed_login(normalized_email)
        _write_auth_audit(
            user["id"],
            "LOGIN_FAILED",
            "user",
            user["id"],
            None,
            {"reason": "password_not_set"},
            ip_address=client_ip,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    if not verify_password(req.password, pwd_hash):
        record_failed_login(client_ip)
        record_failed_login(normalized_email)
        failed_count = int(user.get("failed_login_attempts") or 0) + 1
        lock_updates: Dict[str, Any] = {"failed_login_attempts": failed_count}
        if failed_count >= LOCKOUT_THRESHOLD:
            lock_updates["locked_until"] = (
                datetime.now(timezone.utc) + timedelta(minutes=LOCKOUT_MINUTES)
            ).isoformat()
        if user.get("ROWID"):
            try:
                catalyst_store.update_by_rowid("users", str(user["ROWID"]), lock_updates)
            except Exception:
                pass
        try:
            catalyst_store.insert(
                "login_logs",
                {
                    "id": f"ll-{secrets.token_hex(6)}",
                    "user_id": user["id"],
                    "ip_address": client_ip,
                    "status": "failed",
                    "failure_reason": "account_locked" if failed_count >= LOCKOUT_THRESHOLD else "invalid_password",
                },
            )
        except Exception:
            pass
        _write_auth_audit(
            user["id"],
            "LOGIN_LOCKOUT" if failed_count >= LOCKOUT_THRESHOLD else "LOGIN_FAILED",
            "user",
            user["id"],
            None,
            {
                "failed_attempts": failed_count,
                "locked": failed_count >= LOCKOUT_THRESHOLD,
            },
            ip_address=client_ip,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    clear_failed_logins(client_ip)
    clear_failed_logins(normalized_email)
    now_iso = datetime.now(timezone.utc).isoformat()
    if user.get("ROWID"):
        try:
            catalyst_store.update_by_rowid(
                "users",
                str(user["ROWID"]),
                {
                    "failed_login_attempts": 0,
                    "locked_until": None,
                    "last_login_at": now_iso,
                },
            )
        except Exception:
            pass

    role_defs = {r["id"]: r.get("description") or "" for r in catalyst_store.list_all("roles")}
    user_role_rows = catalyst_store.select("user_roles", where={"user_id": user["id"]})
    roles = [
        {
            "role_id": ur["role_id"],
            "description": role_defs.get(ur["role_id"], ""),
            "hospital_id": ur.get("hospital_id"),
            "branch_id": ur.get("branch_id"),
        }
        for ur in user_role_rows
    ]

    # TOTP Two-Factor verification when enabled on the account
    salt_val = str(user.get("salt") or "")
    if salt_val.startswith("totp:"):
        totp_secret = salt_val[5:]
        if not req.totp_code or not verify_totp_code(totp_secret, req.totp_code):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Two-factor authentication code required or invalid.",
                headers={"X-TOTP-Required": "true"},
            )

    is_admin_login = any(r["role_id"] in ("super_admin", "hospital_admin", "branch_admin") for r in roles)
    token = create_user_session(user["id"], duration_hours=8 if is_admin_login else 24)

    return {
        "success": True,
        "token": token,
        "user": {
            "id": user["id"],
            "email": user["email"],
            "username": user.get("username"),
            "first_name": user.get("first_name") or "",
            "last_name": user.get("last_name") or "",
            "avatar_url": user.get("avatar_url"),
            "roles": roles,
        },
    }


@router.post("/forgot-password")
def forgot_password(req: ForgotPasswordRequest, request: Request, background_tasks: BackgroundTasks):
    """Generates a single-use password reset token (1h expiry, stored SHA-256 hashed) and sends it via email."""
    client_ip = get_client_ip(request)
    verify_turnstile_token(req.cf_turnstile_token, remote_ip=client_ip)
    normalized_email = req.email.lower().strip()
    if not check_rate_limit(f"forgot_ip:{client_ip}", max_requests=10, window_seconds=300) or (
        normalized_email and not check_rate_limit(f"forgot_email:{normalized_email}", max_requests=3, window_seconds=300)
    ):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many password reset requests. Please wait a few minutes before trying again.",
        )

    generic_message = "If an account exists with this email address, a password reset link has been sent."
    user = _find_user_by_email_or_username(normalized_email)
    if not user or user.get("is_active") is False or _is_deleted_doctor_account(user["id"]):
        return {
            "success": True,
            "message": generic_message,
        }

    raw_token, expires_at = create_one_time_token(user["id"], token_type="password_reset", ttl_hours=1)
    action_url = f"{frontend_base_url()}/reset-password?token={raw_token}"
    background_tasks.add_task(
        send_email,
        user.get("email") or normalized_email,
        "password_reset",
        {
            "name": user.get("name") or user.get("first_name") or "there",
            "action_url": action_url,
        },
    )
    _write_auth_audit(
        user["id"],
        "PASSWORD_RESET_REQ",
        "user",
        user["id"],
        None,
        {"email_status": "queued"},
        ip_address=client_ip,
    )

    resp: Dict[str, Any] = {
        "success": True,
        "message": generic_message,
    }
    if IS_TEST_MODE:
        resp["reset_token"] = raw_token
        resp["expires_at"] = expires_at
        resp["reset_url"] = f"/reset-password?token={raw_token}"
    return resp


@router.post("/resend-invite")
def public_resend_invite(req: ForgotPasswordRequest, request: Request):
    """
    Re-sends an invitation link for a pending (no-password) active account.
    Always returns the same generic message (no user enumeration) and is rate-limited per IP and per email.
    """
    client_ip = get_client_ip(request)
    verify_turnstile_token(req.cf_turnstile_token, remote_ip=client_ip)
    normalized_email = req.email.lower().strip()
    if not check_rate_limit(f"resend_ip:{client_ip}", max_requests=10, window_seconds=300) or (
        normalized_email and not check_rate_limit(f"resend_email:{normalized_email}", max_requests=3, window_seconds=300)
    ):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many invite resend requests. Please wait a few minutes before trying again.",
        )

    generic_message = "If an eligible pending account exists for this email address, a fresh link has been sent."
    user = _find_user_by_email_or_username(normalized_email)
    if not user or user.get("is_active") is False or _is_deleted_doctor_account(user["id"]):
        return {"success": True, "message": generic_message}

    has_pwd = bool(user.get("password_hash") and str(user.get("password_hash")).strip())
    if has_pwd:
        raw_token, _ = create_one_time_token(user["id"], token_type="password_reset", ttl_hours=1)
        email_res = send_email(
            user.get("email") or normalized_email,
            "password_reset",
            {
                "name": user.get("name") or user.get("first_name") or "there",
                "action_url": f"{frontend_base_url()}/reset-password?token={raw_token}",
            },
        )
        _write_auth_audit(
            user["id"],
            "PASSWORD_RESET_REQ",
            "user",
            user["id"],
            None,
            {"email_status": email_res.get("status")},
            ip_address=client_ip,
        )
        return {"success": True, "message": generic_message}

    user_roles = catalyst_store.select("user_roles", where={"user_id": user["id"]})
    primary_role = user_roles[0] if user_roles else {}
    hosp_id = primary_role.get("hospital_id")
    hosp = catalyst_store.find_one("hospitals", id=hosp_id) if hosp_id else {}
    hosp = hosp or {}
    base = frontend_base_url()
    hosp_slug = hosp.get("slug") or hosp_id or ""
    role_id = primary_role.get("role_id") or user.get("role_id") or ""
    if role_id == "doctor":
        hds = catalyst_store.find_one("hospital_doctor_slugs", doctor_id=user["id"], hospital_id=hosp_id) if hosp_id else None
        doc_slug = (hds or {}).get("slug") or user["id"]
        role_label = "Doctor"
        dash_url = f"{base}/admin/hospital/{hosp_slug}/doctor/{doc_slug}" if hosp_slug else f"{base}/admin"
    elif role_id == "hospital_admin":
        role_label = "Hospital Admin"
        dash_url = f"{base}/admin/hospital/{hosp_slug}" if hosp_slug else f"{base}/admin"
    else:
        role_label = "Account"
        dash_url = f"{base}/admin"

    raw_token, _ = create_one_time_token(user["id"], token_type="account_invite", ttl_hours=48)
    email_res = send_email(
        user.get("email") or normalized_email,
        "account_invite",
        {
            "name": user.get("name") or user.get("first_name") or "there",
            "hospital_name": hosp.get("name") or "CANTO Health",
            "hospital_slug": hosp_slug,
            "public_url": f"{base}/{hosp_slug}" if hosp_slug else "",
            "role": role_label,
            "username": user.get("username") or user.get("email") or normalized_email,
            "dashboard_url": dash_url,
            "login_url": f"{base}/login",
            "action_url": f"{base}/set-password?token={raw_token}",
        },
    )
    _write_auth_audit(
        user["id"],
        "INVITE_RESENT",
        "user",
        user["id"],
        None,
        {"email_status": email_res.get("status")},
        ip_address=client_ip,
    )
    return {"success": True, "message": generic_message}


@router.post("/set-password")
@router.post("/reset-password")
def set_or_reset_password(req: SetPasswordRequest, request: Request):
    """Sets or resets user password using a single-use token (stored SHA-256 hashed)."""
    validate_password_strength(req.new_password)
    now_iso = datetime.now(timezone.utc).isoformat()
    client_ip = get_client_ip(request)

    token_hash = hash_one_time_token(req.token)
    token_row = catalyst_store.find_one("password_reset_tokens", token=token_hash)
    if not token_row:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid password setup link. Please check your link or request a new one.",
        )
    if token_row.get("used_at"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This link has already been used. Please sign in or request a new link.",
        )
    if not _is_not_expired(token_row.get("expires_at")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This link has expired. Request a new password setup link below.",
        )

    user_id = token_row["user_id"]
    profile_row = catalyst_store.find_one("users", id=user_id)
    if not profile_row or profile_row.get("is_active") is False or _is_deleted_doctor_account(user_id):
        invalidate_user_tokens(user_id)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been deactivated and cannot be recovered.",
        )
    user_email = profile_row.get("email") if profile_row else None
    validate_password_strength(req.new_password, email=user_email)

    hashed = hash_password(req.new_password, email=user_email)

    if profile_row:
        catalyst_store.update_by_rowid(
            "users",
            str(profile_row["ROWID"]),
            {
                "password_hash": hashed,
                "failed_login_attempts": 0,
                "locked_until": None,
                "last_login_at": now_iso,
                "updated_at": now_iso,
            },
        )

    catalyst_store.update_by_rowid(
        "password_reset_tokens",
        str(token_row["ROWID"]),
        {"used_at": now_iso},
    )
    invalidate_user_tokens(user_id)

    catalyst_store.delete_where("user_sessions", {"user_id": user_id})
    _write_auth_audit(
        user_id,
        "PASSWORD_RESET" if token_row.get("token_type") == "password_reset" else "PASSWORD_SET",
        "user",
        user_id,
        None,
        {"token_type": token_row.get("token_type") or "account_invite"},
        ip_address=client_ip,
    )

    # Issue a fresh authenticated session & resolve the user's dashboard path
    auth_token: Optional[str] = None
    roles_payload = []
    hospital_info: Optional[Dict[str, Any]] = None
    redirect_path = "/login"
    user_payload: Optional[Dict[str, Any]] = None

    if profile_row and profile_row.get("is_active", True) is not False:
        auth_token = create_user_session(user_id)
        role_defs = {r["id"]: r.get("description") or "" for r in catalyst_store.list_all("roles")}
        user_role_rows = catalyst_store.select("user_roles", where={"user_id": user_id})
        for ur in user_role_rows:
            hid = ur.get("hospital_id")
            h_row = catalyst_store.find_one("hospitals", id=hid) if hid else None
            h_slug = (h_row or {}).get("slug") or hid or ""
            d_slug = ""
            if ur.get("role_id") == "doctor" and hid:
                hds = catalyst_store.find_one("hospital_doctor_slugs", doctor_id=user_id, hospital_id=hid)
                d_slug = (hds or {}).get("slug") or ""
            roles_payload.append(
                {
                    "role_id": ur["role_id"],
                    "description": role_defs.get(ur["role_id"], ""),
                    "hospital_id": hid,
                    "hospital_slug": h_slug or None,
                    "doctor_slug": d_slug or None,
                    "branch_id": ur.get("branch_id"),
                }
            )
            if not hospital_info and h_row:
                hospital_info = {
                    "id": h_row.get("id"),
                    "name": h_row.get("name"),
                    "slug": h_row.get("slug"),
                }

        role_ids = [r["role_id"] for r in roles_payload]
        if "super_admin" in role_ids:
            redirect_path = "/admin?welcome=1"
        elif "hospital_admin" in role_ids:
            ha_role = next((r for r in roles_payload if r["role_id"] == "hospital_admin"), None)
            slug = (ha_role or {}).get("hospital_slug") or ""
            redirect_path = f"/admin/hospital/{slug}?welcome=1" if slug else "/admin?welcome=1"
        elif "doctor" in role_ids:
            doc_role = next((r for r in roles_payload if r["role_id"] == "doctor"), None)
            h_slug = (doc_role or {}).get("hospital_slug") or ""
            d_slug = (doc_role or {}).get("doctor_slug") or ""
            if h_slug and d_slug:
                redirect_path = f"/admin/hospital/{h_slug}/doctor/{d_slug}?welcome=1"
            else:
                redirect_path = "/admin?welcome=1"

        user_payload = {
            "id": profile_row["id"],
            "email": profile_row.get("email"),
            "username": profile_row.get("username"),
            "first_name": profile_row.get("first_name"),
            "last_name": profile_row.get("last_name"),
            "name": profile_row.get("name"),
            "roles": roles_payload,
        }

    return {
        "success": True,
        "message": "Password configured. Redirecting to your workspace...",
        "token": auth_token,
        "user": user_payload,
        "hospital": hospital_info,
        "redirect_path": redirect_path,
        "first_login_welcome": token_row.get("token_type") in ("account_invite", "set_password"),
    }


@router.get("/me")
def get_me(user: UserContext = Depends(get_current_user)):
    """Returns authenticated user profile and permissions resolved from Catalyst Data Store."""
    profile = catalyst_store.find_one("users", id=user.user_id) or {}
    return {
        "user_id": user.user_id,
        "email": user.email,
        "username": profile.get("username"),
        "first_name": user.first_name,
        "last_name": user.last_name,
        "avatar_url": profile.get("avatar_url"),
        "roles": [r.model_dump() for r in user.roles],
        "is_super_admin": user.is_super_admin,
        "is_hospital_admin": user.is_hospital_admin,
        "hospital_ids": list(user.hospital_ids),
        "is_branch_admin": user.is_branch_admin,
        "branch_ids": list(user.branch_ids),
        "is_doctor": user.is_doctor,
        "is_patient": user.is_patient,
    }


@router.get("/account")
def get_account_security(user: UserContext = Depends(get_current_user)):
    """Returns current login credentials metadata (username, email, name) for account security settings."""
    profile = catalyst_store.find_one("users", id=user.user_id)
    if not profile:
        raise HTTPException(status_code=404, detail="Account profile not found.")
    return {
        "success": True,
        "account": {
            "user_id": profile["id"],
            "username": profile.get("username") or "",
            "email": profile.get("email") or "",
            "first_name": profile.get("first_name") or "",
            "last_name": profile.get("last_name") or "",
            "phone": profile.get("phone") or "",
            "has_password": bool(profile.get("password_hash")),
        },
    }


@router.put("/account")
def update_account_security(
    req: UpdateAccountSecurityRequest,
    user: UserContext = Depends(get_current_user),
):
    """Updates login username, email, and/or password in Catalyst Data Store."""
    now_iso = datetime.now(timezone.utc).isoformat()
    all_users = catalyst_store.list_all("users")
    profile = next((u for u in all_users if u.get("id") == user.user_id), None)
    if not profile:
        raise HTTPException(status_code=404, detail="Account profile not found.")

    updates: Dict[str, Any] = {}
    effective_email = profile.get("email") or ""

    if req.username is not None:
        clean_un = req.username.strip()
        if clean_un:
            if not _USERNAME_RE.match(clean_un):
                raise HTTPException(
                    status_code=422,
                    detail="Username must be 3-40 characters using only letters, numbers, dots, underscores, or hyphens.",
                )
            clash_un = next(
                (
                    u
                    for u in all_users
                    if u.get("id") != user.user_id
                    and u.get("username")
                    and str(u["username"]).strip().lower() == clean_un.lower()
                ),
                None,
            )
            if clash_un:
                raise HTTPException(status_code=409, detail="This username is already taken.")
            updates["username"] = clean_un
        else:
            updates["username"] = None

    if req.email is not None:
        clean_email = req.email.strip().lower()
        if not clean_email or not _EMAIL_RE.match(clean_email):
            raise HTTPException(
                status_code=422,
                detail="Please enter a valid login email address.",
            )
        if clean_email != effective_email.lower():
            clash_em = next(
                (
                    u
                    for u in all_users
                    if u.get("id") != user.user_id
                    and (u.get("email") or "").strip().lower() == clean_email
                ),
                None,
            )
            if clash_em:
                raise HTTPException(status_code=409, detail="This email address is already in use.")
            updates["email"] = clean_email
            effective_email = clean_email

    password_changed = False
    if req.new_password is not None and req.new_password != "":
        existing_hash = profile.get("password_hash") or ""
        if existing_hash:
            if not req.current_password:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Current password is required to set a new password.",
                )
            if not verify_password(req.current_password, existing_hash):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Current password is incorrect.",
                )
        validate_password_strength(req.new_password, email=effective_email)
        updates["password_hash"] = hash_password(req.new_password, email=effective_email)
        password_changed = True

    if updates:
        updates["updated_at"] = now_iso
        refreshed = catalyst_store.update_by_rowid("users", str(profile["ROWID"]), updates) or profile
        if password_changed:
            invalidate_user_tokens(user.user_id)
            catalyst_store.delete_where("user_sessions", {"user_id": user.user_id})
        _write_auth_audit(
            user.user_id,
            "PASSWORD_CHANGED" if password_changed else "ACCOUNT_UPDATED",
            "user",
            user.user_id,
            {"email": profile.get("email"), "username": profile.get("username")},
            {"email": refreshed.get("email"), "username": refreshed.get("username"), "password_changed": password_changed},
        )
    else:
        refreshed = profile

    return {
        "success": True,
        "password_changed": password_changed,
        "message": "Security settings updated successfully.",
        "account": {
            "user_id": refreshed["id"],
            "username": refreshed.get("username") or "",
            "email": refreshed.get("email") or "",
            "first_name": refreshed.get("first_name") or "",
            "last_name": refreshed.get("last_name") or "",
            "phone": refreshed.get("phone") or "",
            "has_password": bool(refreshed.get("password_hash")),
        },
    }


@router.post("/logout")
def logout(user: UserContext = Depends(get_current_user)):
    catalyst_store.delete_where("user_sessions", {"user_id": user.user_id})
    return {"success": True, "message": "Logged out successfully."}


@router.post("/logout-all")
def logout_all_sessions(user: UserContext = Depends(get_current_user)):
    catalyst_store.delete_where("user_sessions", {"user_id": user.user_id})
    _write_auth_audit(
        user.user_id,
        "LOGOUT_ALL",
        "user",
        user.user_id,
        None,
        {"revoked_all": True},
    )
    return {"success": True, "message": "Signed out from all devices and sessions."}


@router.post("/totp/setup")
def setup_totp_2fa(user: UserContext = Depends(get_current_user)):
    """Generates a TOTP secret and otpauth:// URI for Super Admin or Hospital Admin 2FA enrollment."""
    if not (user.is_super_admin or user.is_hospital_admin):
        raise HTTPException(status_code=403, detail="Two-factor setup is restricted to administrators.")
    secret = generate_totp_secret()
    profile = catalyst_store.find_one("users", id=user.user_id)
    if not profile:
        raise HTTPException(status_code=404, detail="User not found.")
    catalyst_store.update_by_rowid("users", str(profile["ROWID"]), {"salt": f"totp_pending:{secret}"})
    return {
        "success": True,
        "secret": secret,
        "otpauth_uri": build_otpauth_uri(secret, user.email),
    }


@router.post("/totp/verify")
def verify_and_enable_totp_2fa(req: TOTPVerifyRequest, user: UserContext = Depends(get_current_user)):
    """Verifies a 6-digit TOTP code and activates two-factor authentication on the admin account."""
    profile = catalyst_store.find_one("users", id=user.user_id)
    if not profile:
        raise HTTPException(status_code=404, detail="User not found.")
    salt_val = str(profile.get("salt") or "")
    if not salt_val.startswith("totp_pending:"):
        raise HTTPException(status_code=400, detail="No pending two-factor setup found. Start setup first.")
    secret = salt_val[len("totp_pending:") :]
    if not verify_totp_code(secret, req.code):
        raise HTTPException(status_code=400, detail="Invalid verification code. Please try again.")
    catalyst_store.update_by_rowid("users", str(profile["ROWID"]), {"salt": f"totp:{secret}"})
    _write_auth_audit(user.user_id, "TOTP_ENABLED", "user", user.user_id, None, {"totp_enabled": True})
    return {"success": True, "totp_enabled": True}
