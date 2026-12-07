"""
Shared hospital landing-profile validation, HTML-stripping, Coming Soon payload builders,
and publish-readiness checklist helpers across SQLite and Zoho Catalyst routers/services.
"""

import html
import json
import re
from typing import Any, Dict, List, Optional
from fastapi import HTTPException, status

ALLOWED_HERO_LAYOUTS = ("image_right", "image_left")
ALLOWED_LANDING_TEMPLATES = ("default",)
ALLOWED_SOCIAL_KEYS = ("website", "instagram", "facebook", "linkedin", "youtube")
MAX_HOSPITAL_QUOTE_LENGTH = 150
_INTERNAL_UPLOADED_MEDIA_RE = re.compile(r"^/api/catalyst/public/flow/media/img-[a-f0-9]{16}\.(png|jpg|webp)$")

_SCRIPT_STYLE_RE = re.compile(r"<(script|style)\b[^>]*>.*?</\1>", re.IGNORECASE | re.DOTALL)
_BLOCK_BREAK_RE = re.compile(r"<(?:br\s*/?|/(?:p|div|li|h[1-6]|blockquote))>", re.IGNORECASE)
_ANY_TAG_RE = re.compile(r"<[^>]*>")
_MULTI_NEWLINE_RE = re.compile(r"\n{3,}")
_TRAILING_SPACE_NL_RE = re.compile(r"[ \t]+\n")
_LEADING_SPACE_NL_RE = re.compile(r"\n[ \t]+")


def strip_html_preserve_breaks(raw: Optional[str]) -> str:
    """
    Strips all HTML/script/style markup while preserving explicit line breaks
    (<br>, </p>, </div>, etc. and existing newlines) as plain text.
    """
    if not raw:
        return ""
    text = _SCRIPT_STYLE_RE.sub("", str(raw))
    text = _BLOCK_BREAK_RE.sub("\n", text)
    text = _ANY_TAG_RE.sub("", text)
    text = html.unescape(text)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = _TRAILING_SPACE_NL_RE.sub("\n", text)
    text = _LEADING_SPACE_NL_RE.sub("\n", text)
    text = _MULTI_NEWLINE_RE.sub("\n\n", text)
    return text.strip()


def validate_hospital_quote(raw: Optional[str]) -> str:
    """Strips HTML from hero quote and enforces the 150-character maximum."""
    cleaned = strip_html_preserve_breaks(raw)
    if len(cleaned) > MAX_HOSPITAL_QUOTE_LENGTH:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Hero quote must be {MAX_HOSPITAL_QUOTE_LENGTH} characters or fewer (got {len(cleaned)}).",
        )
    return cleaned


def validate_hero_layout(value: Optional[str], allow_none: bool = True) -> str:
    """Enforces hero_layout enum ('image_right' or 'image_left') at the API layer."""
    if value is None:
        if allow_none:
            return "image_right"
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="hero_layout must be 'image_right' or 'image_left'.",
        )
    cleaned = str(value).strip()
    if cleaned not in ALLOWED_HERO_LAYOUTS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="hero_layout must be 'image_right' or 'image_left'.",
        )
    return cleaned


def validate_landing_template(value: Optional[str], allow_none: bool = True) -> str:
    """Enforces supported landing_template identifier ('default')."""
    if value is None:
        if allow_none:
            return "default"
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="landing_template must be 'default'.",
        )
    cleaned = str(value).strip()
    if cleaned not in ALLOWED_LANDING_TEMPLATES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="landing_template must be 'default'.",
        )
    return cleaned


def validate_https_image_url(value: Optional[str], field_name: str = "hero_image_url") -> Optional[str]:
    """Validates an image URL is blank/None, an internal uploaded media path, or uses https:// cleanly."""
    if value is None:
        return None
    trimmed = str(value).strip()
    if not trimmed:
        return None
    if _INTERNAL_UPLOADED_MEDIA_RE.match(trimmed):
        return trimmed
    if not trimmed.lower().startswith("https://") or len(trimmed) <= 8 or re.search(r"[\s<>'\"]", trimmed):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"{field_name} must be an uploaded image or start with https:// (leave blank to omit image).",
        )
    return "https://" + trimmed[8:]


def validate_https_url(value: Optional[str], field_name: str = "url") -> Optional[str]:
    """Validates an external link (map link, social link, website) is blank/None or clean https://."""
    if value is None:
        return None
    trimmed = str(value).strip()
    if not trimmed:
        return None
    if not trimmed.lower().startswith("https://") or len(trimmed) <= 8 or re.search(r"[\s<>'\"]", trimmed):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"{field_name} must start with https:// (leave blank to omit).",
        )
    return "https://" + trimmed[8:]


def parse_social_links(raw: Optional[Any]) -> Dict[str, str]:
    """Parses stored hospital social_links JSON into a clean 5-key dictionary."""
    result: Dict[str, str] = {k: "" for k in ALLOWED_SOCIAL_KEYS}
    if not raw:
        return result
    data = raw
    if isinstance(raw, str):
        try:
            data = json.loads(raw)
        except Exception:
            return result
    if isinstance(data, dict):
        for k in ALLOWED_SOCIAL_KEYS:
            val = data.get(k)
            if isinstance(val, str):
                result[k] = val.strip()
    return result


def validate_social_links(raw: Optional[Dict[str, Optional[str]]]) -> Dict[str, str]:
    """Validates up to 5 hospital social media URLs (website, instagram, facebook, linkedin, youtube)."""
    cleaned: Dict[str, str] = {k: "" for k in ALLOWED_SOCIAL_KEYS}
    if not raw:
        return cleaned
    for k in ALLOWED_SOCIAL_KEYS:
        val = raw.get(k)
        if val is not None and str(val).strip():
            validated = validate_https_url(str(val), f"social_links.{k}")
            cleaned[k] = validated or ""
    return cleaned


def build_coming_soon_payload(hospital_row: Dict[str, Any], extra: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """
    Standard Coming Soon payload returned by every public endpoint when a hospital
    has is_published = False/0, leaking zero branches, specialities, doctors, or slots.
    """
    payload: Dict[str, Any] = {
        "coming_soon": True,
        "is_published": False,
        "message": "This hospital page is coming soon. Online booking will open shortly.",
        "hospital": {
            "id": hospital_row.get("id") or str(hospital_row.get("ROWID") or ""),
            "name": hospital_row.get("name"),
            "slug": hospital_row.get("slug"),
            "logo_url": hospital_row.get("logo_url"),
            "contact_phone": hospital_row.get("contact_phone") or hospital_row.get("phone"),
            "contact_email": hospital_row.get("contact_email"),
            "city": hospital_row.get("city"),
            "state": hospital_row.get("state"),
            "landing_template": hospital_row.get("landing_template") or "default",
            "is_published": False,
        },
    }
    if extra:
        payload.update(extra)
    return payload


def _format_checklist_result(has_quote: bool, has_branch: bool, has_schedule: bool) -> Dict[str, Any]:
    items: List[Dict[str, Any]] = [
        {"key": "quote", "label": "Set hospital quote", "met": bool(has_quote)},
        {"key": "active_branch", "label": "At least one active branch", "met": bool(has_branch)},
        {"key": "doctor_schedule", "label": "At least one doctor with an active schedule", "met": bool(has_schedule)},
    ]
    missing = [item["label"] for item in items if not item["met"]]
    return {
        "can_publish": len(missing) == 0,
        "items": items,
        "missing": missing,
    }


def compute_publish_checklist_sqlite(
    conn,
    hospital_id: str,
    pending_quote: Optional[str] = None,
) -> Dict[str, Any]:
    """Evaluates hospital-admin publish prerequisites against SQLite."""
    if pending_quote is not None:
        effective_quote = strip_html_preserve_breaks(pending_quote)
    else:
        row = conn.execute("SELECT quote FROM hospitals WHERE id = ?", (hospital_id,)).fetchone()
        effective_quote = strip_html_preserve_breaks(row["quote"] if row else "")
    has_quote = len(effective_quote) > 0

    branch_count = conn.execute(
        "SELECT COUNT(*) FROM branches WHERE hospital_id = ? AND is_active = 1",
        (hospital_id,),
    ).fetchone()[0]
    has_branch = branch_count > 0

    sched_count = conn.execute(
        """
        SELECT COUNT(*)
        FROM schedule_rules sr
        JOIN doctor_assignments da ON sr.doctor_assignment_id = da.id
        JOIN branch_departments bd ON da.branch_department_id = bd.id
        JOIN branches b ON bd.branch_id = b.id
        WHERE b.hospital_id = ? AND b.is_active = 1 AND da.is_active = 1 AND sr.is_active = 1
        """,
        (hospital_id,),
    ).fetchone()[0]
    has_schedule = sched_count > 0

    return _format_checklist_result(has_quote, has_branch, has_schedule)


def compute_publish_checklist_catalyst(
    client,
    hospital_rowid: int,
    pending_quote: Optional[str] = None,
) -> Dict[str, Any]:
    """Evaluates hospital-admin publish prerequisites against Catalyst Data Store."""
    hosp = client.table("hospitals").get_row(hospital_rowid) or {}
    if pending_quote is not None:
        effective_quote = strip_html_preserve_breaks(pending_quote)
    else:
        effective_quote = strip_html_preserve_breaks(hosp.get("quote"))
    has_quote = len(effective_quote) > 0

    branches_res = client.execute_query(f"SELECT ROWID, is_active FROM branches WHERE hospital_id = {hospital_rowid}")
    active_b_ids = [
        b["branches"]["ROWID"]
        for b in branches_res
        if b["branches"].get("is_active") is not False
    ]
    has_branch = len(active_b_ids) > 0

    has_schedule = False
    if active_b_ids:
        b_ids_str = ",".join(str(bid) for bid in active_b_ids)
        bd_res = client.execute_query(f"SELECT ROWID, is_active FROM branch_departments WHERE branch_id IN ({b_ids_str})")
        active_bd_ids = [
            bd["branch_departments"]["ROWID"]
            for bd in bd_res
            if bd["branch_departments"].get("is_active") is not False
        ]
        if active_bd_ids:
            bd_ids_str = ",".join(str(bdid) for bdid in active_bd_ids)
            da_res = client.execute_query(
                f"SELECT ROWID, is_active FROM doctor_assignments WHERE branch_department_id IN ({bd_ids_str})"
            )
            active_da_ids = [
                da["doctor_assignments"]["ROWID"]
                for da in da_res
                if da["doctor_assignments"].get("is_active") is not False
            ]
            if active_da_ids:
                da_ids_str = ",".join(str(daid) for daid in active_da_ids)
                sr_res = client.execute_query(
                    f"SELECT ROWID, is_active FROM schedule_rules WHERE doctor_assignment_id IN ({da_ids_str})"
                )
                has_schedule = any(sr["schedule_rules"].get("is_active") is not False for sr in sr_res)

    return _format_checklist_result(has_quote, has_branch, has_schedule)
