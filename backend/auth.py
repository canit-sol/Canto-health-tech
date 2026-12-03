import os
import time
import secrets
import bcrypt
from datetime import datetime, timedelta, timezone
from typing import Optional, List, Dict, Any, Set
from pydantic import BaseModel
from fastapi import Header, HTTPException, status, Depends, Request
from database import get_db
from common_passwords import COMMON_PASSWORDS

MIN_PASSWORD_LENGTH = 8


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
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=err
        )

def get_client_ip(request: Request) -> str:
    trust_proxy = os.environ.get("TRUST_PROXY_HEADERS", "true").lower() in ("true", "1", "yes")
    if trust_proxy:
        forwarded_for = request.headers.get("x-forwarded-for")
        if forwarded_for:
            client_ip = forwarded_for.split(",")[0].strip()
            if client_ip:
                return client_ip
        real_ip = request.headers.get("x-real-ip")
        if real_ip:
            return real_ip.strip()
    return request.client.host if request.client else "127.0.0.1"

# Sliding window rate limiter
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

def create_user_session(user_id: str, duration_days: int = 30) -> str:
    """
    Creates a new persistent session token for the user in SQLite.
    """
    token = f"canto_sess_{secrets.token_hex(24)}"
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(days=duration_days)

    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO user_sessions (token, user_id, created_at, expires_at)
            VALUES (?, ?, ?, ?)
            """,
            (token, user_id, now.isoformat(), expires_at.isoformat())
        )
    return token

def get_current_user_optional(authorization: Optional[str] = Header(None)) -> Optional[UserContext]:
    """
    Extracts and verifies Bearer token against SQLite database.
    Resolves user profile and RBAC permissions strictly from database tables.
    Returns None if no token provided or invalid.
    """
    if not authorization or not authorization.startswith("Bearer "):
        return None

    token = authorization.split("Bearer ", 1)[1].strip()
    if not token:
        return None

    now_iso = datetime.now(timezone.utc).isoformat()

    with get_db() as conn:
        # 1. Verify session exists and is not expired
        cursor = conn.execute(
            """
            SELECT s.token, s.user_id, s.expires_at, p.email, p.first_name, p.last_name
            FROM user_sessions s
            JOIN profiles p ON s.user_id = p.id
            WHERE s.token = ? AND s.expires_at > ?
            """,
            (token, now_iso)
        )
        session_row = cursor.fetchone()
        if not session_row:
            return None

        user_id = session_row["user_id"]

        # 2. Query all database-backed roles and tenancy scopes
        role_cursor = conn.execute(
            """
            SELECT role_id, hospital_id, branch_id
            FROM user_roles
            WHERE user_id = ?
            """,
            (user_id,)
        )
        roles = [
            UserRole(
                role_id=r["role_id"],
                hospital_id=r["hospital_id"],
                branch_id=r["branch_id"]
            )
            for r in role_cursor.fetchall()
        ]

        return UserContext(
            user_id=user_id,
            email=session_row["email"],
            first_name=session_row["first_name"],
            last_name=session_row["last_name"],
            roles=roles
        )

def get_current_user(user: Optional[UserContext] = Depends(get_current_user_optional)) -> UserContext:
    """
    Strict dependency requiring a valid authenticated session.
    """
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
            detail="Access forbidden: Super administrator privileges required."
        )
    return user

def require_hospital_admin(user: UserContext = Depends(get_current_user)) -> UserContext:
    if not user.is_hospital_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: Hospital administrator privileges required."
        )
    return user

def require_doctor(user: UserContext = Depends(get_current_user)) -> UserContext:
    if not user.is_doctor and not user.is_super_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: Clinician privileges required."
        )
    return user

def require_patient(user: UserContext = Depends(get_current_user)) -> UserContext:
    if not user.is_patient and not user.is_super_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: Patient privileges required."
        )
    return user


def require_any_role(user: UserContext = Depends(get_current_user)) -> UserContext:
    """Default-deny guard: accounts with zero assigned roles are rejected with 403."""
    if not user.has_any_role:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: No active role assigned to this account."
        )
    return user


def get_doctor_affiliated_hospital_ids(conn, user: UserContext) -> Set[str]:
    """Returns hospital IDs where the doctor holds a role row or an active clinical assignment."""
    hosp_ids = set(user.doctor_hospital_ids)
    rows = conn.execute(
        """
        SELECT DISTINCT b.hospital_id
        FROM doctor_assignments da
        JOIN branch_departments bd ON da.branch_department_id = bd.id
        JOIN branches b ON bd.branch_id = b.id
        WHERE da.doctor_id = ? AND da.is_active = 1
        """,
        (user.user_id,),
    ).fetchall()
    for r in rows:
        if r["hospital_id"]:
            hosp_ids.add(r["hospital_id"])
    return hosp_ids
