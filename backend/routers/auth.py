from typing import List, Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from backend.database import get_db
from backend.auth import get_current_user, get_current_user_optional, create_user_session, UserContext

router = APIRouter(prefix="/api/auth", tags=["Authentication & Demo Users"])

class DemoUserItem(BaseModel):
    user_id: str
    email: str
    first_name: str
    last_name: str
    role_id: str
    role_description: str
    hospital_id: Optional[str] = None
    hospital_name: Optional[str] = None
    branch_id: Optional[str] = None
    branch_name: Optional[str] = None
    avatar_url: Optional[str] = None
    token: str

class LoginRequest(BaseModel):
    user_id: Optional[str] = None
    email: Optional[str] = None

@router.get("/demo-users", response_model=List[DemoUserItem])
def get_demo_users():
    """
    Returns available local demo users with pre-generated session tokens for instant role switching.
    Each user's permissions and tenancy scopes are resolved strictly from the database.
    """
    with get_db() as conn:
        cursor = conn.execute(
            """
            SELECT 
                p.id as user_id, p.email, p.first_name, p.last_name, p.avatar_url,
                ur.role_id, r.description as role_description,
                ur.hospital_id, h.name as hospital_name,
                ur.branch_id, b.name as branch_name,
                s.token
            FROM profiles p
            JOIN user_roles ur ON p.id = ur.user_id
            JOIN roles r ON ur.role_id = r.id
            LEFT JOIN hospitals h ON ur.hospital_id = h.id
            LEFT JOIN branches b ON ur.branch_id = b.id
            LEFT JOIN user_sessions s ON p.id = s.user_id
            ORDER BY 
                CASE ur.role_id 
                    WHEN 'super_admin' THEN 1
                    WHEN 'hospital_admin' THEN 2
                    WHEN 'branch_admin' THEN 3
                    WHEN 'doctor' THEN 4
                    WHEN 'patient' THEN 5
                    ELSE 6 
                END,
                p.first_name ASC
            """
        )
        rows = cursor.fetchall()
        result = []
        for row in rows:
            token = row["token"]
            # If no active token found, generate one
            if not token:
                token = create_user_session(row["user_id"])
            result.append(DemoUserItem(
                user_id=row["user_id"],
                email=row["email"],
                first_name=row["first_name"],
                last_name=row["last_name"],
                role_id=row["role_id"],
                role_description=row["role_description"],
                hospital_id=row["hospital_id"],
                hospital_name=row["hospital_name"],
                branch_id=row["branch_id"],
                branch_name=row["branch_name"],
                avatar_url=row["avatar_url"],
                token=token
            ))
        return result

@router.post("/login")
def demo_login(req: LoginRequest):
    """
    Authenticates by email or user_id and returns a persistent local session token.
    """
    with get_db() as conn:
        if req.user_id:
            user = conn.execute("SELECT * FROM profiles WHERE id = ?", (req.user_id,)).fetchone()
        elif req.email:
            user = conn.execute("SELECT * FROM profiles WHERE email = ?", (req.email,)).fetchone()
        else:
            raise HTTPException(status_code=400, detail="Must provide user_id or email.")

        if not user:
            raise HTTPException(status_code=404, detail="User profile not found.")

        token = create_user_session(user["id"])
        
        # Load roles
        roles = conn.execute(
            """
            SELECT ur.role_id, r.description, ur.hospital_id, ur.branch_id
            FROM user_roles ur
            JOIN roles r ON ur.role_id = r.id
            WHERE ur.user_id = ?
            """,
            (user["id"],)
        ).fetchall()

        return {
            "success": True,
            "token": token,
            "user": {
                "id": user["id"],
                "email": user["email"],
                "first_name": user["first_name"],
                "last_name": user["last_name"],
                "avatar_url": user["avatar_url"],
                "roles": [dict(r) for r in roles]
            }
        }

@router.get("/me")
def get_me(user: UserContext = Depends(get_current_user)):
    """
    Returns authenticated user profile and permissions resolved from the database.
    """
    with get_db() as conn:
        profile = conn.execute("SELECT * FROM profiles WHERE id = ?", (user.user_id,)).fetchone()
        return {
            "user_id": user.user_id,
            "email": user.email,
            "first_name": user.first_name,
            "last_name": user.last_name,
            "avatar_url": profile["avatar_url"] if profile else None,
            "roles": [r.dict() for r in user.roles],
            "is_super_admin": user.is_super_admin,
            "is_hospital_admin": user.is_hospital_admin,
            "hospital_ids": list(user.hospital_ids),
            "is_branch_admin": user.is_branch_admin,
            "branch_ids": list(user.branch_ids),
            "is_doctor": user.is_doctor,
            "is_patient": user.is_patient
        }

@router.post("/logout")
def logout(user: UserContext = Depends(get_current_user)):
    with get_db() as conn:
        conn.execute("DELETE FROM user_sessions WHERE user_id = ?", (user.user_id,))
    return {"success": True, "message": "Logged out successfully."}
