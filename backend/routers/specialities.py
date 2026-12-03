from typing import List, Optional
from fastapi import APIRouter, Depends
from pydantic import BaseModel
from database import get_db
from auth import get_current_user, require_any_role, UserContext

router = APIRouter(prefix="/api/specialities", tags=["Specialities"])

class SpecialityItem(BaseModel):
    id: str
    name: str
    slug: str
    description: Optional[str] = None
    icon_name: str
    is_active: bool

@router.get("", response_model=List[SpecialityItem])
def list_specialities(user: UserContext = Depends(require_any_role)):
    """
    List clinical discovery specialties.
    """
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM specialities WHERE is_active = 1 ORDER BY name ASC"
        ).fetchall()
        return [
            SpecialityItem(
                id=r["id"],
                name=r["name"],
                slug=r["slug"],
                description=r["description"],
                icon_name=r["icon_name"],
                is_active=bool(r["is_active"])
            )
            for r in rows
        ]
