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
from fastapi import APIRouter, Depends, HTTPException, status, Request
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
    is_login_rate_limited,
    record_failed_login,
    clear_failed_logins,
    _is_not_expired,
)

router = APIRouter(prefix="/api/auth", tags=["Authentication & Password Management"])

_USERNAME_RE = re.compile(r"^[a-zA-Z0-9._-]{3,40}$")
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
LOCKOUT_THRESHOLD = 5
LOCKOUT_MINUTES = 15


def hash_one_time_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def frontend_base_url() -> str:
    return os.environ.get("CANTO_FRONTEND_URL", "").strip().rstrip("/") or "http://localhost:5173"


def create_one_time_token(user_id: str, token_type: str = "account_invite", ttl_hours: int = 48) -> Tuple[str, str]:
    """
    Creates a single-use token, stores ONLY its SHA-256 hash in `password_reset_tokens`,
    and returns `(raw_token, expires_at_iso)`.
    """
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
) -> None:
    try:
        catalyst_store.insert(
            "audit_logs",
            {
                "id": f"aud-{secrets.token_hex(6)}",
                "user_id": actor_user_id,
                "action": action[:20],
                "entity_type": entity_type[:50],
                "entity_id": str(entity_id)[:64],
                "old_values": json.dumps(old_values, default=str) if old_values is not None else None,
                "new_values": json.dumps(new_values, default=str) if new_values is not None else None,
            },
        )
    except Exception:
        pass


class LoginRequest(BaseModel):
    email: str = Field(..., description="Registered user email or username")
    password: str = Field(..., min_length=1, description="Account password")


class ForgotPasswordRequest(BaseModel):
    email: str = Field(..., description="Registered account email or username")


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


@router.post("/login")
def login(req: LoginRequest, request: Request):
    """
    Authenticates by email or username and bcrypt password hash against Catalyst Data Store.
    Enforces minimum 8-char validation, rejects empty/null password hashes,
    and applies sliding-window IP & account rate limiting.
    """
    client_ip = get_client_ip(request)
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
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    if user.get("is_active") is False:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated. Contact your administrator.",
        )

    locked_until_raw = user.get("locked_until")
    if locked_until_raw and str(locked_until_raw).strip() and _is_not_expired(str(locked_until_raw)):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Account locked for 15 minutes due to 5 failed login attempts. Please try again later.",
        )

    pwd_hash = user.get("password_hash")
    if not pwd_hash or not str(pwd_hash).strip():
        record_failed_login(client_ip)
        record_failed_login(normalized_email)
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

    token = create_user_session(user["id"])

    try:
        catalyst_store.insert(
            "login_logs",
            {
                "id": f"ll-{secrets.token_hex(6)}",
                "user_id": user["id"],
                "ip_address": client_ip,
                "status": "success",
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
def forgot_password(req: ForgotPasswordRequest):
    """Generates a single-use password reset token (stored hashed) and sends it via email."""
    normalized_email = req.email.lower().strip()
    user = _find_user_by_email_or_username(normalized_email)
    if not user:
        return {
            "success": True,
            "message": "If an account exists with this email address, a password reset link has been sent.",
        }

    raw_token, expires_at = create_one_time_token(user["id"], token_type="password_reset", ttl_hours=24)
    action_url = f"{frontend_base_url()}/reset-password?token={raw_token}"
    send_email(
        user.get("email") or normalized_email,
        "password_reset",
        {
            "name": user.get("name") or user.get("first_name") or "there",
            "action_url": action_url,
        },
    )

    resp: Dict[str, Any] = {
        "success": True,
        "message": "If an account exists with this email address, a password reset link has been sent.",
    }
    if IS_TEST_MODE:
        resp["reset_token"] = raw_token
        resp["expires_at"] = expires_at
        resp["reset_url"] = f"/reset-password?token={raw_token}"
    return resp


@router.post("/set-password")
@router.post("/reset-password")
def set_or_reset_password(req: SetPasswordRequest):
    """Sets or resets user password using a single-use token (stored SHA-256 hashed)."""
    validate_password_strength(req.new_password)
    now_iso = datetime.now(timezone.utc).isoformat()

    token_hash = hash_one_time_token(req.token)
    token_row = catalyst_store.find_one("password_reset_tokens", token=token_hash)
    if not token_row:
        token_row = catalyst_store.find_one("password_reset_tokens", token=req.token)
    if not token_row or token_row.get("used_at") or not _is_not_expired(token_row.get("expires_at")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid, expired, or previously used password setup token.",
        )

    user_id = token_row["user_id"]
    profile_row = catalyst_store.find_one("users", id=user_id)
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
                "updated_at": now_iso,
            },
        )

    catalyst_store.update_by_rowid(
        "password_reset_tokens",
        str(token_row["ROWID"]),
        {"used_at": now_iso},
    )

    catalyst_store.delete_where("user_sessions", {"user_id": user_id})
    _write_auth_audit(user_id, "PASSWORD_SET", "user", user_id, None, {"password_reset": True})

    return {
        "success": True,
        "message": "Password successfully configured. You may now log in with your credentials.",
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
        _write_auth_audit(
            user.user_id,
            "ACCOUNT_UPDATED",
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
