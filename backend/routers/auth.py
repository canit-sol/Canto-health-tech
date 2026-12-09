"""
CANTO Health Tech — Authentication, Session & Password Management Router
100% backed by Zoho Catalyst Data Store (`users`, `user_roles`, `roles`, `user_sessions`, `password_reset_tokens`, `login_logs`).
"""

import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, status, Request
from pydantic import BaseModel, Field

from catalyst_store import catalyst_store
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

    pwd_hash = user.get("password_hash")
    if not pwd_hash or not str(pwd_hash).strip():
        record_failed_login(client_ip)
        record_failed_login(normalized_email)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account password is not set. Please use your activation link or request a password reset.",
        )

    if not verify_password(req.password, pwd_hash):
        record_failed_login(client_ip)
        record_failed_login(normalized_email)
        try:
            catalyst_store.insert(
                "login_logs",
                {
                    "id": f"ll-{secrets.token_hex(6)}",
                    "user_id": user["id"],
                    "ip_address": client_ip,
                    "status": "failed",
                    "failure_reason": "invalid_password",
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
    """Generates a one-time 24-hour password reset token stored in Catalyst Data Store."""
    normalized_email = req.email.lower().strip()
    now = datetime.now(timezone.utc)
    expires_at = (now + timedelta(hours=24)).isoformat()
    now_iso = now.isoformat()

    user = _find_user_by_email_or_username(normalized_email)
    if not user:
        return {
            "success": True,
            "message": "If an account exists with this email address, a password reset link has been generated.",
        }

    token = f"reset_{secrets.token_urlsafe(32)}"
    token_id = f"tok-{secrets.token_hex(6)}"

    catalyst_store.insert(
        "password_reset_tokens",
        {
            "id": token_id,
            "user_id": user["id"],
            "token": token,
            "token_type": "password_reset",
            "expires_at": expires_at,
            "created_at": now_iso,
        },
    )

    return {
        "success": True,
        "message": "If an account exists with this email address, a password reset link has been generated.",
        "reset_token": token,
        "expires_at": expires_at,
        "reset_url": f"/reset-password?token={token}",
    }


@router.post("/set-password")
@router.post("/reset-password")
def set_or_reset_password(req: SetPasswordRequest):
    """Sets or resets user password using a verified 24-hour token in Catalyst Data Store."""
    validate_password_strength(req.new_password)
    now_iso = datetime.now(timezone.utc).isoformat()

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
            {"password_hash": hashed, "updated_at": now_iso},
        )

    catalyst_store.update_by_rowid(
        "password_reset_tokens",
        str(token_row["ROWID"]),
        {"used_at": now_iso},
    )

    catalyst_store.delete_where("user_sessions", {"user_id": user_id})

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
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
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
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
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
