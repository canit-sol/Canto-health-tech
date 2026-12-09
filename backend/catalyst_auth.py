"""
CANTO Health Tech — Catalyst Role-Based Access Control (RBAC) & Multi-Tenant Authorization
Enforces strict facility boundaries (Hospital & Branch isolation) across all Catalyst operations.
"""
import uuid
import secrets
from typing import Optional, List, Set, Dict, Any
from pydantic import BaseModel
from fastapi import Header, HTTPException, Depends, status
from catalyst_client import catalyst_client

class UserRoleScope(BaseModel):
    role_id: str
    hospital_id: Optional[int] = None
    branch_id: Optional[int] = None

class CatalystUserContext(BaseModel):
    user_rowid: int
    user_id: str
    email: str
    name: str
    roles: List[UserRoleScope] = []

    @property
    def is_super_admin(self) -> bool:
        return any(r.role_id in ("super_admin", "admin") for r in self.roles)

    @property
    def is_hospital_admin(self) -> bool:
        return self.is_super_admin or any(r.role_id == "hospital_admin" for r in self.roles)

    @property
    def hospital_ids(self) -> Set[int]:
        return {r.hospital_id for r in self.roles if r.hospital_id is not None}

    @property
    def is_branch_admin(self) -> bool:
        return self.is_super_admin or any(r.role_id in ("hospital_admin", "branch_admin") for r in self.roles)

    @property
    def branch_ids(self) -> Set[int]:
        return {r.branch_id for r in self.roles if r.branch_id is not None}

    @property
    def is_doctor(self) -> bool:
        return any(r.role_id == "doctor" for r in self.roles)

    @property
    def is_patient(self) -> bool:
        return any(r.role_id == "patient" for r in self.roles)

    def can_access_hospital(self, hospital_rowid: int) -> bool:
        if self.is_super_admin:
            return True
        return hospital_rowid in self.hospital_ids

    def can_access_branch(self, branch_rowid: int, hospital_rowid: Optional[int] = None) -> bool:
        if self.is_super_admin:
            return True
        if hospital_rowid and hospital_rowid in self.hospital_ids:
            return True
        return branch_rowid in self.branch_ids

import time
from config import get_master_key, IS_PRODUCTION
from auth_utils import create_signed_token, verify_signed_token
import json

class HospitalAdminContext(BaseModel):
    user_rowid: int
    user_id: str
    email: str
    name: str
    hospital_id: int
    hospital_ids: List[int] = []
    branch_id: Optional[int] = None
    role: str  # 'primary_admin' | 'staff' | 'branch_admin' | 'super_admin'
    permissions: List[str] = []
    is_superadmin_access: bool = False
    auditor_email: Optional[str] = None

    def can_access_hospital(self, target_hospital_id: int) -> bool:
        if self.is_superadmin_access or self.role == "super_admin":
            return True
        if self.hospital_id == target_hospital_id:
            return True
        return target_hospital_id in self.hospital_ids

    def can_access_branch(self, target_branch_id: int) -> bool:
        if self.is_superadmin_access or self.role in ("super_admin", "primary_admin", "staff"):
            return True
        return self.branch_id == target_branch_id

# In-memory active session and revocation registry
_active_sessions: Dict[str, Any] = {}
_revoked_tokens: Set[str] = set()

def revoke_token(token: str):
    _revoked_tokens.add(token)
    _active_sessions.pop(token, None)

def create_catalyst_session(user_rowid: int) -> str:
    payload = {"sub": user_rowid, "type": "user"}
    token = create_signed_token(payload, get_master_key(), expires_in_seconds=28800)
    _active_sessions[token] = {"user_rowid": user_rowid, "last_active": int(time.time())}
    return token

def create_catalyst_developer_session(user_rowid: int, email: str, role: str = "super_admin") -> str:
    payload = {
        "sub": user_rowid,
        "email": email,
        "role": role,
        "is_super_admin": True,
        "type": "developer_admin"
    }
    token = create_signed_token(payload, get_master_key(), expires_in_seconds=28800)
    _active_sessions[token] = {
        "user_rowid": user_rowid,
        "email": email,
        "role": role,
        "is_super_admin": True,
        "type": "developer_admin",
        "last_active": int(time.time())
    }
    return token

def create_catalyst_admin_session(
    user_rowid: int,
    is_superadmin_access: bool = False,
    audited_hospital_id: Optional[int] = None,
    auditor_email: Optional[str] = None,
    hospital_id: Optional[int] = None,
    role: str = "primary_admin",
    email: Optional[str] = None
) -> str:
    payload = {
        "sub": user_rowid,
        "email": email or auditor_email or "",
        "is_superadmin_access": is_superadmin_access,
        "audited_hospital_id": audited_hospital_id,
        "auditor_email": auditor_email,
        "hospital_id": hospital_id,
        "role": role,
        "type": "hospital_admin"
    }
    token = create_signed_token(payload, get_master_key(), expires_in_seconds=28800)
    _active_sessions[token] = {
        "user_rowid": user_rowid,
        "email": email or auditor_email or "",
        "is_superadmin_access": is_superadmin_access,
        "audited_hospital_id": audited_hospital_id,
        "auditor_email": auditor_email,
        "hospital_id": hospital_id,
        "role": role,
        "last_active": int(time.time())
    }
    return token

def get_current_catalyst_user(authorization: Optional[str] = Header(None)) -> CatalystUserContext:
    """
    Validates Bearer token and returns authenticated CatalystUserContext.
    """
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(

            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or malformed Authorization header. Bearer token required.",
            headers={"WWW-Authenticate": "Bearer"}
        )

    token = authorization.split("Bearer ", 1)[1].strip()
    if token in _revoked_tokens:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token has been revoked.",
            headers={"WWW-Authenticate": "Bearer"}
        )

    # 1. Verify cryptographic token signature and expiration
    payload = verify_signed_token(token, get_master_key())
    user_rowid = None
    if payload:
        user_rowid = payload.get("sub")
        if token in _active_sessions and isinstance(_active_sessions[token], dict):
            _active_sessions[token]["last_active"] = int(time.time())

    if not user_rowid:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session token.",
            headers={"WWW-Authenticate": "Bearer"}
        )


    # Fetch user details from Catalyst Data Store & verify active
    user_rows = catalyst_client.execute_query(f"SELECT ROWID, id, email, name, is_active, role_id FROM users WHERE ROWID = {user_rowid} LIMIT 1")
    if not user_rows or len(user_rows) == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User record not found in Catalyst Data Store.")

    u = user_rows[0]["users"]
    if not u.get("is_active", True):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="User account is deactivated.")

    # Build canonical role map (ROWID -> role slug, e.g. 'super_admin') from roles table
    role_map = {}
    try:
        all_roles = catalyst_client.execute_query("SELECT ROWID, id FROM roles")
        for r_entry in all_roles:
            r_data = r_entry.get("roles", {})
            r_id = str(r_data.get("id", ""))
            r_rowid = str(r_data.get("ROWID", ""))
            if r_id:
                role_map[r_id] = r_id
                if r_rowid:
                    role_map[r_rowid] = r_id
    except Exception:
        pass

    # Query user_roles for multi-tenant scopes
    scope_rows = catalyst_client.execute_query(f"SELECT role_id, hospital_id, branch_id FROM user_roles WHERE user_id = {user_rowid}")
    roles: List[UserRoleScope] = []
    for s in scope_rows:
        ur = s["user_roles"]
        raw_r = str(ur.get("role_id", ""))
        canonical_role = role_map.get(raw_r, raw_r)
        roles.append(UserRoleScope(
            role_id=canonical_role,
            hospital_id=int(ur["hospital_id"]) if ur.get("hospital_id") else None,
            branch_id=int(ur["branch_id"]) if ur.get("branch_id") else None
        ))

    # Also include primary user role from users.role_id if present
    primary_r = str(u.get("role_id", ""))
    if primary_r:
        canonical_primary = role_map.get(primary_r, primary_r)
        if not any(r.role_id == canonical_primary for r in roles):
            roles.append(UserRoleScope(
                role_id=canonical_primary,
                hospital_id=None,
                branch_id=None
            ))

    return CatalystUserContext(
        user_rowid=int(u["ROWID"]),
        user_id=str(u.get("id", f"user-{u['ROWID']}")),
        email=str(u["email"]),
        name=str(u["name"]),
        roles=roles
    )

def get_current_hospital_admin(authorization: Optional[str] = Header(None)) -> HospitalAdminContext:
    """
    Validates Bearer token and returns authenticated HospitalAdminContext.
    Verifies that the user has an active hospital administration role or explicitly audited superadmin access.
    Enforces cryptographic signature and user active status check.
    """
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or malformed Authorization header. Bearer token required.",
            headers={"WWW-Authenticate": "Bearer"}
        )

    token = authorization.split("Bearer ", 1)[1].strip()
    if token in _revoked_tokens:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session has been revoked. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"}
        )

    # 1. Verify cryptographic token signature and expiration (valid for 8-hour shift)
    payload = verify_signed_token(token, get_master_key())
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired hospital administration session token.",
            headers={"WWW-Authenticate": "Bearer"}
        )

    user_rowid = payload.get("sub")
    is_superadmin_access = bool(payload.get("is_superadmin_access", False))
    audited_hosp_id = payload.get("audited_hospital_id")
    auditor_email = payload.get("auditor_email")
    token_hosp_id = payload.get("hospital_id")

    if token in _active_sessions and isinstance(_active_sessions[token], dict):
        _active_sessions[token]["last_active"] = int(time.time())

    # 2. Re-validate user account directly against Catalyst Data Store
    user_rows = catalyst_client.execute_query(f"SELECT ROWID, id, email, name, is_active FROM users WHERE ROWID = {user_rowid} LIMIT 1")
    if not user_rows or len(user_rows) == 0:
        if payload.get("email"):
            email_val = payload["email"]
            user_rows = catalyst_client.execute_query(f"SELECT ROWID, id, email, name, is_active FROM users WHERE email = '{email_val}' LIMIT 1")
            if user_rows:
                user_rowid = int(user_rows[0]["users"]["ROWID"])
        if not user_rows or len(user_rows) == 0:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User record not found.")

    u = user_rows[0]["users"]
    if not u.get("is_active", True):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is deactivated. Contact platform administrator.")

    # 3. If explicit superadmin access
    if is_superadmin_access and audited_hosp_id:
        return HospitalAdminContext(
            user_rowid=user_rowid,
            user_id=str(u.get("id", f"user-{u['ROWID']}")),
            email=str(u["email"]),
            name=str(u["name"]),
            hospital_id=int(audited_hosp_id),
            hospital_ids=[int(audited_hosp_id)],
            role="super_admin",
            permissions=["all"],
            is_superadmin_access=True,
            auditor_email=auditor_email
        )

    # 4. Query hospital_admins table for active membership
    admin_rows = catalyst_client.execute_query(
        f"SELECT ROWID, hospital_id, branch_id, role, permissions, status FROM hospital_admins WHERE user_id = {user_rowid} AND status = 'active'"
    )
    if not admin_rows or len(admin_rows) == 0:
        if u.get("email"):
            u_email = u["email"]
            matching_users = catalyst_client.execute_query(f"SELECT ROWID FROM users WHERE email = '{u_email}'")
            if matching_users:
                alt_u_id = matching_users[0]["users"]["ROWID"]
                admin_rows = catalyst_client.execute_query(
                    f"SELECT ROWID, hospital_id, branch_id, role, permissions, status FROM hospital_admins WHERE user_id = {alt_u_id} AND status = 'active'"
                )
        if not admin_rows or len(admin_rows) == 0:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: No active hospital administration assignment found.")

    all_hospital_ids = [int(ar["hospital_admins"]["hospital_id"]) for ar in admin_rows if ar["hospital_admins"].get("hospital_id")]

    # Pick the assignment matching token_hosp_id if provided, else the first active assignment
    chosen_ha = admin_rows[0]["hospital_admins"]
    if token_hosp_id:
        for ar in admin_rows:
            if int(ar["hospital_admins"].get("hospital_id", 0)) == int(token_hosp_id):
                chosen_ha = ar["hospital_admins"]
                break

    raw_perms = chosen_ha.get("permissions", "[]")
    perms = json.loads(raw_perms) if isinstance(raw_perms, str) and raw_perms.startswith("[") else []

    return HospitalAdminContext(
        user_rowid=int(u["ROWID"]),
        user_id=str(u.get("id", f"user-{u['ROWID']}")),
        email=str(u["email"]),
        name=str(u["name"]),
        hospital_id=int(chosen_ha["hospital_id"]),
        hospital_ids=all_hospital_ids,
        branch_id=int(chosen_ha["branch_id"]) if chosen_ha.get("branch_id") else None,
        role=str(chosen_ha.get("role", "hospital_admin")),
        permissions=perms,
        is_superadmin_access=False
    )


def require_super_admin(current_user: CatalystUserContext = Depends(get_current_catalyst_user)) -> CatalystUserContext:
    if not current_user.is_super_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access restricted: Superadmin permission required."
        )
    return current_user

def require_hospital_access(hospital_rowid: int, current_user: CatalystUserContext = Depends(get_current_catalyst_user)) -> CatalystUserContext:
    if not current_user.can_access_hospital(hospital_rowid):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Access denied: User is not authorized to access hospital ID {hospital_rowid}."
        )
    return current_user


def get_current_doctor_or_admin(authorization: Optional[str] = Header(None)) -> Any:
    """
    Validates token and returns HospitalAdminContext if caller is hospital admin/superadmin,
    or CatalystUserContext if caller is a clinician/doctor.
    """
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or malformed Authorization header. Bearer token required.",
            headers={"WWW-Authenticate": "Bearer"}
        )

    # 1. Try hospital admin authentication
    try:
        return get_current_hospital_admin(authorization)
    except HTTPException as e:
        # If it's a 401 (e.g. invalid signature), don't mask it unless it's specifically about not being an admin
        if "not found in Catalyst hospital administration" not in str(e.detail):
            if e.status_code == 401 and "Invalid" in str(e.detail):
                raise e

    # 2. Try general user (doctor) authentication
    return get_current_catalyst_user(authorization)


def get_current_developer_admin(authorization: Optional[str] = Header(None)) -> CatalystUserContext:
    """
    Validates developer admin bearer token and enforces explicit super_admin role.
    Strictly denies non-superadmin tokens with 403 Forbidden.
    """
    user_ctx = get_current_catalyst_user(authorization)
    if not user_ctx.is_super_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: CANTO Developer Admin privileges required."
        )
    return user_ctx


