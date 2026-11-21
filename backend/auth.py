import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional, List, Dict, Any, Set
from pydantic import BaseModel
from fastapi import Header, HTTPException, status, Depends
from backend.database import get_db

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
