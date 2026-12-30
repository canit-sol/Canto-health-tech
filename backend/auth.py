"""
CANTO Health Tech — Authentication, Password Security & RBAC Context
Backed 100% by Zoho Catalyst Data Store (`users`, `user_roles`, `user_sessions`, `doctors`, `doctor_assignments`).
Zero SQLite or local persistence.
"""

import contextvars
import json
import os
import time
import secrets
import bcrypt
from datetime import datetime, timedelta, timezone
from typing import Optional, List, Dict, Any, Set
from pydantic import BaseModel
from fastapi import Header, HTTPException, status, Depends, Request

from catalyst_store import catalyst_store
from common_passwords import COMMON_PASSWORDS

MIN_PASSWORD_LENGTH = 8

_CURRENT_CLIENT_IP: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar(
    "canto_current_client_ip",
    default=None,
)

_AUDIT_REDACT_KEYS = frozenset(
    {
        "password",
        "new_password",
        "current_password",
        "password_hash",
        "salt",
        "token",
        "raw_token",
        "set_password_token",
        "reset_token",
        "action_url",
        "set_password_link",
        "reset_url",
        "secret",
        "smtp_password",
    }
)


def set_current_client_ip(ip: Optional[str]):
    return _CURRENT_CLIENT_IP.set((ip or "").strip()[:45] or None)


def reset_current_client_ip(token) -> None:
    if token is not None:
        _CURRENT_CLIENT_IP.reset(token)


def get_current_client_ip() -> Optional[str]:
    return _CURRENT_CLIENT_IP.get()


def _scrub_audit_dict(payload: Any) -> Any:
    if isinstance(payload, dict):
        cleaned: Dict[str, Any] = {}
        for k, v in payload.items():
            if str(k).strip().lower() in _AUDIT_REDACT_KEYS:
                continue
            cleaned[k] = _scrub_audit_dict(v)
        return cleaned
    if isinstance(payload, list):
        return [_scrub_audit_dict(x) for x in payload]
    return payload


def write_security_audit(
    actor_user_id: Optional[str],
    action: str,
    entity_type: str,
    entity_id: str,
    old_values: Optional[Dict[str, Any]] = None,
    new_values: Optional[Dict[str, Any]] = None,
    ip_address: Optional[str] = None,
) -> None:
    """
    Writes a secret-free audit log row recording actor, target, IP, and timestamp.
    """
    try:
        now_iso = datetime.now(timezone.utc).isoformat()
        safe_old = _scrub_audit_dict(old_values) if old_values is not None else None
        safe_new = _scrub_audit_dict(dict(new_values)) if isinstance(new_values, dict) else {"timestamp": now_iso}
        if isinstance(safe_new, dict) and "timestamp" not in safe_new:
            safe_new["timestamp"] = now_iso
        resolved_ip = (ip_address or get_current_client_ip() or "").strip()[:45] or None
        catalyst_store.insert(
            "audit_logs",
            {
                "id": f"aud-{secrets.token_hex(6)}",
                "user_id": actor_user_id,
                "action": (action or "AUDIT")[:20],
                "entity_type": (entity_type or "entity")[:50],
                "entity_id": (str(entity_id) if entity_id else "unknown")[:64],
                "old_values": json.dumps(safe_old, default=str) if safe_old is not None else None,
                "new_values": json.dumps(safe_new, default=str) if safe_new is not None else None,
                "ip_address": resolved_ip,
            },
        )
    except Exception:
        pass


def check_password_rules(password: str, email: Optional[str] = None) -> Optional[str]:
    """
    Validates password length (>= 8), email non-equality, and common-password rejection.
    Returns a user-facing error message if invalid, or None if valid.
    """
    if not password or len(password) < MIN_PASSWORD_LENGTH:
        return f"Password must be at least {MIN_PASSWORD_LENGTH} characters long."

    normalized = password.strip().lower()
    if email and normalized == email.strip().lower():
        return "Password cannot be the same as your email address."

    if password.lower() in COMMON_PASSWORDS or normalized in COMMON_PASSWORDS:
        return "This password is too common and easy to guess. Please choose a more unique password."

    return None


def hash_password(password: str, email: Optional[str] = None) -> str:
    err = check_password_rules(password, email=email)
    if err:
        raise ValueError(err)
    salt = bcrypt.gensalt(rounds=12)
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(plain_password: str, hashed_password: Optional[str]) -> bool:
    if not hashed_password or not plain_password:
        return False
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))
    except Exception:
        return False


def validate_password_strength(password: str, email: Optional[str] = None) -> None:
    err = check_password_rules(password, email=email)
    if err:
        raise HTTPException(
            status_code=422,
            detail=err,
        )


def get_client_ip(request: Request) -> str:
    """
    Resolve client IP safely behind trusted reverse proxies.
    Never trusts the leftmost X-Forwarded-For entry (client-spoofable).
    Uses the entry at index -TRUSTED_PROXY_COUNT (default 1, appended by the edge proxy),
    falling back to the socket peer address when absent or when TRUSTED_PROXY_COUNT <= 0.
    """
    trust_proxy = (os.environ.get("CANTO_TRUST_PROXY_HEADERS") or os.environ.get("TRUST_PROXY_HEADERS", "true")).lower() in ("true", "1", "yes")
    try:
        trusted_proxy_count = max(0, int(os.environ.get("TRUSTED_PROXY_COUNT", "1")))
    except ValueError:
        trusted_proxy_count = 1

    if trust_proxy and trusted_proxy_count > 0:
        forwarded_for = request.headers.get("x-forwarded-for")
        if forwarded_for:
            parts = [p.strip() for p in forwarded_for.split(",") if p.strip()]
            if len(parts) >= trusted_proxy_count:
                return parts[-trusted_proxy_count]
        real_ip = request.headers.get("x-real-ip")
        if real_ip and real_ip.strip():
            return real_ip.strip()
    return request.client.host if request.client else "127.0.0.1"


# Sliding-window rate-limit counters (in-memory per worker; reset on AppSail restart).
# Durable per-account 5-attempt / 15-min lockout is stored in Catalyst Data Store `users` (`failed_login_attempts`, `locked_until`).
_RATE_LIMIT_STORE: Dict[str, List[float]] = {}
_FAILED_LOGIN_STORE: Dict[str, List[float]] = {}


def check_rate_limit(key: str, max_requests: int = 5, window_seconds: int = 300) -> bool:
    now = time.time()
    cutoff = now - window_seconds
    timestamps = [t for t in _RATE_LIMIT_STORE.get(key, []) if t > cutoff]
    if len(timestamps) >= max_requests:
        _RATE_LIMIT_STORE[key] = timestamps
        return False
    timestamps.append(now)
    _RATE_LIMIT_STORE[key] = timestamps
    return True


def record_failed_login(identifier: str) -> None:
    now = time.time()
    cutoff = now - 300
    attempts = [t for t in _FAILED_LOGIN_STORE.get(identifier, []) if t > cutoff]
    attempts.append(now)
    _FAILED_LOGIN_STORE[identifier] = attempts


def clear_failed_logins(identifier: str) -> None:
    _FAILED_LOGIN_STORE.pop(identifier, None)


def is_login_rate_limited(identifier: str, max_attempts: int = 5, window_seconds: int = 300) -> bool:
    now = time.time()
    cutoff = now - window_seconds
    attempts = [t for t in _FAILED_LOGIN_STORE.get(identifier, []) if t > cutoff]
    _FAILED_LOGIN_STORE[identifier] = attempts
    return len(attempts) >= max_attempts


def reset_rate_limit_stores() -> None:
    import sys
    _RATE_LIMIT_STORE.clear()
    _FAILED_LOGIN_STORE.clear()
    for mod_name in ("auth", "backend.auth"):
        if mod_name in sys.modules:
            mod = sys.modules[mod_name]
            if hasattr(mod, "_RATE_LIMIT_STORE"):
                mod._RATE_LIMIT_STORE.clear()
            if hasattr(mod, "_FAILED_LOGIN_STORE"):
                mod._FAILED_LOGIN_STORE.clear()


class UserRole(BaseModel):
    role_id: str
    hospital_id: Optional[str] = None
    branch_id: Optional[str] = None


class UserContext(BaseModel):
    user_id: str
    email: str
    first_name: str
    last_name: str
    roles: List[UserRole]

    @property
    def is_super_admin(self) -> bool:
        return any(r.role_id == "super_admin" for r in self.roles)

    @property
    def is_hospital_admin(self) -> bool:
        return self.is_super_admin or any(r.role_id == "hospital_admin" for r in self.roles)

    @property
    def hospital_ids(self) -> Set[str]:
        return {r.hospital_id for r in self.roles if r.role_id == "hospital_admin" and r.hospital_id}

    @property
    def is_branch_admin(self) -> bool:
        return self.is_super_admin or any(r.role_id == "branch_admin" for r in self.roles)

    @property
    def branch_ids(self) -> Set[str]:
        return {r.branch_id for r in self.roles if r.role_id == "branch_admin" and r.branch_id}

    @property
    def is_doctor(self) -> bool:
        return any(r.role_id == "doctor" for r in self.roles)

    @property
    def is_patient(self) -> bool:
        return any(r.role_id == "patient" for r in self.roles)

    @property
    def has_any_role(self) -> bool:
        return bool(
            self.is_super_admin
            or self.is_hospital_admin
            or self.is_branch_admin
            or self.is_doctor
            or self.is_patient
        )

    @property
    def doctor_hospital_ids(self) -> Set[str]:
        return {r.hospital_id for r in self.roles if r.role_id == "doctor" and r.hospital_id}


def verify_turnstile_token(token: Optional[str], remote_ip: Optional[str] = None) -> None:
    """
    Verifies Cloudflare Turnstile bot-protection token when TURNSTILE_SECRET_KEY is configured.
    When TURNSTILE_SECRET_KEY is unset (local/test), allows requests cleanly.
    """
    secret = os.environ.get("TURNSTILE_SECRET_KEY", "").strip()
    if not secret:
        return
    if not token or not token.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Bot verification is required. Please complete the security check.",
        )
    try:
        import requests
        resp = requests.post(
            "https://challenges.cloudflare.com/turnstile/v0/siteverify",
            data={"secret": secret, "response": token.strip(), "remoteip": remote_ip or ""},
            timeout=5,
        )
        ok = resp.status_code == 200 and bool(resp.json().get("success"))
    except Exception:
        ok = False
    if not ok:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Bot verification failed. Please try again.",
        )


def create_user_session(user_id: str, duration_days: int = 30, duration_hours: Optional[int] = None) -> str:
    """Creates a new persistent session token in Zoho Catalyst Data Store (`user_sessions`)."""
    token = f"canto_sess_{secrets.token_hex(24)}"
    now = datetime.now(timezone.utc)
    if duration_hours is not None:
        expires_at = now + timedelta(hours=duration_hours)
    else:
        expires_at = now + timedelta(days=duration_days)
    catalyst_store.insert(
        "user_sessions",
        {
            "token": token,
            "user_id": user_id,
            "created_at": now.isoformat(),
            "expires_at": expires_at.isoformat(),
        },
    )
    _SESSION_LAST_ACTIVE[token] = time.time()
    return token


_SESSION_LAST_ACTIVE: Dict[str, float] = {}
ADMIN_IDLE_TIMEOUT_SECONDS = int(os.environ.get("CANTO_ADMIN_IDLE_TIMEOUT_SECONDS", "1800"))


def _is_not_expired(expires_at: Optional[str]) -> bool:
    if not expires_at:
        return False
    now_iso = datetime.now(timezone.utc).isoformat()
    try:
        dt = datetime.fromisoformat(str(expires_at).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt > datetime.now(timezone.utc)
    except Exception:
        return str(expires_at) > now_iso


def get_current_user_optional(authorization: Optional[str] = Header(None)) -> Optional[UserContext]:
    """
    Extracts and verifies Bearer token against Catalyst Data Store (`user_sessions`, `users`, `user_roles`).
    Returns None if no token provided or invalid/expired.
    """
    if not authorization or not authorization.startswith("Bearer "):
        return None

    token = authorization.split("Bearer ", 1)[1].strip()
    if not token:
        return None

    session_row = catalyst_store.find_one("user_sessions", token=token)
    if not session_row or not _is_not_expired(session_row.get("expires_at")):
        return None

    user_id = session_row["user_id"]
    profile = catalyst_store.find_one("users", id=user_id)
    if not profile or profile.get("is_active") is False:
        return None
    doc_row = catalyst_store.find_one("doctors", id=user_id)
    if doc_row and str(doc_row.get("status") or "active").strip().lower() in ("deleted", "archived"):
        catalyst_store.delete_where("user_sessions", {"user_id": user_id})
        return None

    role_rows = catalyst_store.select("user_roles", where={"user_id": user_id})
    roles = [
        UserRole(
            role_id=r["role_id"],
            hospital_id=r.get("hospital_id"),
            branch_id=r.get("branch_id"),
        )
        for r in role_rows
    ]

    is_admin_role = any(r.role_id in ("super_admin", "hospital_admin", "branch_admin") for r in roles)
    if is_admin_role and ADMIN_IDLE_TIMEOUT_SECONDS > 0:
        now_ts = time.time()
        last_ts = _SESSION_LAST_ACTIVE.get(token)
        if last_ts is not None and (now_ts - last_ts) > ADMIN_IDLE_TIMEOUT_SECONDS:
            catalyst_store.delete_where("user_sessions", {"token": token})
            _SESSION_LAST_ACTIVE.pop(token, None)
            return None
        _SESSION_LAST_ACTIVE[token] = now_ts

    return UserContext(
        user_id=user_id,
        email=profile.get("email") or "",
        first_name=profile.get("first_name") or "",
        last_name=profile.get("last_name") or "",
        roles=roles,
    )


def get_current_user(user: Optional[UserContext] = Depends(get_current_user_optional)) -> UserContext:
    """Strict dependency requiring a valid authenticated session."""
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please log in.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


def require_super_admin(user: UserContext = Depends(get_current_user)) -> UserContext:
    if not user.is_super_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: Super administrator privileges required.",
        )
    return user


def require_hospital_admin(user: UserContext = Depends(get_current_user)) -> UserContext:
    if not user.is_hospital_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: Hospital administrator privileges required.",
        )
    return user


def require_doctor(user: UserContext = Depends(get_current_user)) -> UserContext:
    if not user.is_doctor and not user.is_super_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: Clinician privileges required.",
        )
    return user


def require_patient(user: UserContext = Depends(get_current_user)) -> UserContext:
    if not user.is_patient and not user.is_super_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: Patient privileges required.",
        )
    return user


def require_any_role(user: UserContext = Depends(get_current_user)) -> UserContext:
    """Default-deny guard: accounts with zero assigned roles are rejected with 403."""
    if not user.has_any_role:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: No active role assigned to this account.",
        )
    return user


def get_doctor_affiliated_hospital_ids(store_or_unused: Any, user: UserContext) -> Set[str]:
    """Returns hospital IDs (at most one per single-hospital invariant) where the doctor belongs."""
    hosp_ids = set(user.doctor_hospital_ids)
    doc_row = catalyst_store.find_one("doctors", id=user.user_id)
    if doc_row and doc_row.get("hospital_id"):
        hosp_ids.add(doc_row["hospital_id"])

    assignments = catalyst_store.select("doctor_assignments", where={"doctor_id": user.user_id, "is_active": True})
    if assignments:
        bd_ids = {a.get("branch_department_id") for a in assignments if a.get("branch_department_id")}
        direct_branch_ids = {a.get("branch_id") for a in assignments if a.get("branch_id")}
        if bd_ids:
            bds = catalyst_store.select("branch_departments", where={"id": list(bd_ids)})
            for bd in bds:
                if bd.get("branch_id"):
                    direct_branch_ids.add(bd["branch_id"])
        if direct_branch_ids:
            branches = catalyst_store.select("branches", where={"id": list(direct_branch_ids)})
            for b in branches:
                if b.get("hospital_id"):
                    hosp_ids.add(b["hospital_id"])
    return hosp_ids
