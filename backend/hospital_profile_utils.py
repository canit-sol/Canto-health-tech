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
ALLOWED_HIGHLIGHT_ICONS = ("stethoscope", "heart", "shield", "building", "clock", "award", "users", "sparkles")
MAX_HOSPITAL_QUOTE_LENGTH = 150
MAX_HOSPITAL_SUBTITLE_LENGTH = 200
MAX_HIGHLIGHT_TITLE_LENGTH = 60
MAX_HIGHLIGHTS_COUNT = 4
MAX_FOCUS_TEXT_LENGTH = 500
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
            status_code=422,
            detail=f"Hero quote must be {MAX_HOSPITAL_QUOTE_LENGTH} characters or fewer (got {len(cleaned)}).",
        )
    return cleaned


def validate_hospital_subtitle(raw: Optional[str]) -> str:
    """Strips HTML from hero subtitle and enforces the 200-character maximum."""
    cleaned = strip_html_preserve_breaks(raw).replace("\n", " ").strip()
    if len(cleaned) > MAX_HOSPITAL_SUBTITLE_LENGTH:
        raise HTTPException(
            status_code=422,
            detail=f"Subtitle must be {MAX_HOSPITAL_SUBTITLE_LENGTH} characters or fewer (got {len(cleaned)}).",
        )
    return cleaned


def validate_focus_text(raw: Optional[str]) -> str:
    """Strips HTML from focus_text and enforces the 500-character maximum."""
    cleaned = strip_html_preserve_breaks(raw)
    if len(cleaned) > MAX_FOCUS_TEXT_LENGTH:
        raise HTTPException(
            status_code=422,
            detail=f"Focus text must be {MAX_FOCUS_TEXT_LENGTH} characters or fewer (got {len(cleaned)}).",
        )
    return cleaned


def validate_hospital_highlights(raw: Any) -> str:
    """Validates up to 4 admin highlights ({icon, title}), stripping HTML and returning canonical JSON."""
    if raw is None or raw == "":
        return "[]"
    items = raw
    if isinstance(raw, str):
        try:
            items = json.loads(raw)
        except Exception:
            raise HTTPException(status_code=422, detail="highlights must be valid JSON.")
    if not isinstance(items, list):
        raise HTTPException(status_code=422, detail="highlights must be a list.")
    if len(items) > MAX_HIGHLIGHTS_COUNT:
        raise HTTPException(
            status_code=422,
            detail=f"At most {MAX_HIGHLIGHTS_COUNT} highlights are allowed.",
        )
    sanitized: List[Dict[str, str]] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        title = strip_html_preserve_breaks(item.get("title")).replace("\n", " ").strip()
        if not title:
            continue
        if len(title) > MAX_HIGHLIGHT_TITLE_LENGTH:
            raise HTTPException(
                status_code=422,
                detail=f"Highlight title must be {MAX_HIGHLIGHT_TITLE_LENGTH} characters or fewer.",
            )
        icon = str(item.get("icon") or "sparkles").strip().lower()
        if icon not in ALLOWED_HIGHLIGHT_ICONS:
            icon = "sparkles"
        sanitized.append({"icon": icon, "title": title})
    return json.dumps(sanitized)


def validate_hero_layout(value: Optional[str], allow_none: bool = True) -> str:
    """Enforces hero_layout enum ('image_right' or 'image_left') at the API layer."""
    if value is None:
        if allow_none:
            return "image_right"
        raise HTTPException(
            status_code=422,
            detail="hero_layout must be 'image_right' or 'image_left'.",
        )
    cleaned = str(value).strip()
    if cleaned not in ALLOWED_HERO_LAYOUTS:
        raise HTTPException(
            status_code=422,
            detail="hero_layout must be 'image_right' or 'image_left'.",
        )
    return cleaned


def validate_landing_template(value: Optional[str], allow_none: bool = True) -> str:
    """Enforces supported landing_template identifier ('default')."""
    if value is None:
        if allow_none:
            return "default"
        raise HTTPException(
            status_code=422,
            detail="landing_template must be 'default'.",
        )
    cleaned = str(value).strip()
    if cleaned not in ALLOWED_LANDING_TEMPLATES:
        raise HTTPException(
            status_code=422,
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
            status_code=422,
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
            status_code=422,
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


DOCTOR_SOCIAL_FIELDS = (
    ("linkedin_url", "linkedin"),
    ("instagram_url", "instagram"),
    ("facebook_url", "facebook"),
    ("x_url", "x"),
    ("youtube_url", "youtube"),
    ("website_url", "website"),
)


def extract_doctor_social_urls(doc_row: Dict[str, Any]) -> Dict[str, Optional[str]]:
    """
    Extracts the 6 doctor social/web URLs from explicit doctor columns,
    falling back to legacy `social_links` JSON keys when a column is empty.
    """
    raw_sl = doc_row.get("social_links")
    sl_dict: Dict[str, Any] = {}
    if isinstance(raw_sl, dict):
        sl_dict = raw_sl
    elif isinstance(raw_sl, str) and raw_sl.strip():
        try:
            parsed = json.loads(raw_sl)
            if isinstance(parsed, dict):
                sl_dict = parsed
        except Exception:
            sl_dict = {}

    out: Dict[str, Optional[str]] = {}
    for col_name, sl_key in DOCTOR_SOCIAL_FIELDS:
        val = doc_row.get(col_name)
        if not val or not str(val).strip():
            val = sl_dict.get(sl_key)
            if not val and sl_key == "x":
                val = sl_dict.get("twitter")
        cleaned = str(val).strip() if val and str(val).strip() else None
        out[col_name] = cleaned
    return out


_RESERVED_IG_SEGMENTS = {"p", "reel", "reels", "stories", "explore", "tv", "accounts", "direct"}


def extract_instagram_handle(instagram_url: Optional[str]) -> Optional[str]:
    """Derives the clean Instagram @handle (without @) from an https://instagram.com/<handle> URL."""
    if not instagram_url or not str(instagram_url).strip():
        return None
    raw = str(instagram_url).strip()
    if not raw.lower().startswith("https://"):
        return None
    without_proto = raw[8:]
    host, _, path = without_proto.partition("/")
    host_l = host.lower().split(":")[0]
    if host_l not in ("instagram.com", "www.instagram.com", "m.instagram.com"):
        return None
    clean_path = path.split("?")[0].split("#")[0].strip("/")
    if not clean_path:
        return None
    first_seg = clean_path.split("/")[0].lstrip("@").strip()
    if not first_seg or first_seg.lower() in _RESERVED_IG_SEGMENTS:
        return None
    return first_seg


_IG_USERNAME_RE = re.compile(r"^[A-Za-z0-9._]{1,30}$")


def validate_instagram_username(raw: Optional[str]) -> Optional[str]:
    """Validates optional Instagram username (strips leading @, 1-30 chars of A-Z, 0-9, ., _)."""
    if raw is None:
        return None
    cleaned = str(raw).strip().lstrip("@").strip()
    if not cleaned:
        return None
    if cleaned.lower() in _RESERVED_IG_SEGMENTS or not _IG_USERNAME_RE.match(cleaned):
        raise HTTPException(
            status_code=422,
            detail="instagram_username must be 1-30 characters (letters, numbers, periods, or underscores).",
        )
    return cleaned


def validate_instagram_display_name(raw: Optional[str]) -> Optional[str]:
    """Validates optional Instagram display name (plain text, max 80 chars)."""
    if raw is None:
        return None
    cleaned = strip_html_preserve_breaks(raw).replace("\n", " ").strip()
    if not cleaned:
        return None
    if len(cleaned) > 80:
        raise HTTPException(
            status_code=422,
            detail="instagram_display_name must be 80 characters or fewer.",
        )
    return cleaned


def validate_optional_social_count(raw: Any, field_name: str) -> Optional[int]:
    """Validates optional non-negative follower/following integer count."""
    if raw is None or str(raw).strip() == "":
        return None
    try:
        val = int(raw)
    except (TypeError, ValueError):
        raise HTTPException(status_code=422, detail=f"{field_name} must be a whole number.")
    if val < 0 or val > 100_000_000:
        raise HTTPException(
            status_code=422,
            detail=f"{field_name} must be between 0 and 100,000,000.",
        )
    return val


def validate_instagram_bio(raw: Optional[str]) -> Optional[str]:
    """Validates optional Instagram bio (plain text, max 150 chars)."""
    if raw is None:
        return None
    cleaned = strip_html_preserve_breaks(raw)
    if not cleaned:
        return None
    if len(cleaned) > 150:
        raise HTTPException(
            status_code=422,
            detail="instagram_bio must be 150 characters or fewer.",
        )
    return cleaned


def extract_doctor_instagram_pip_fields(doc_row: Dict[str, Any]) -> Dict[str, Any]:
    """Returns Instagram social profile fields for a doctor row."""
    urls = extract_doctor_social_urls(doc_row)
    stored_username = str(doc_row.get("instagram_username") or "").strip().lstrip("@").strip() or None
    handle = stored_username or extract_instagram_handle(urls.get("instagram_url"))
    bio_val = str(doc_row.get("instagram_bio") or "").strip() or None
    display_name = str(doc_row.get("instagram_display_name") or "").strip() or None

    def _to_opt_int(val: Any) -> Optional[int]:
        if val is None or str(val).strip() == "":
            return None
        try:
            n = int(val)
            return n if n >= 0 else None
        except (TypeError, ValueError):
            return None

    return {
        "instagram_username": handle,
        "instagram_handle": handle,
        "instagram_display_name": display_name,
        "instagram_followers_count": _to_opt_int(doc_row.get("instagram_followers_count")),
        "instagram_following_count": _to_opt_int(doc_row.get("instagram_following_count")),
        "instagram_bio": bio_val,
    }


def dedupe_address_parts(parts: list) -> Optional[str]:
    """Joins address parts while deduplicating comma-separated segments case-insensitively."""
    seen = set()
    out = []
    for raw in parts:
        val = str(raw or "").strip()
        if not val:
            continue
        for seg in [s.strip() for s in val.split(",") if s.strip()]:
            key = seg.lower()
            if key in seen:
                continue
            existing = ", ".join(out).lower()
            if existing and re.search(rf"(?:^|[,\s]){re.escape(key)}(?:$|[,\s])", existing):
                seen.add(key)
                continue
            seen.add(key)
            out.append(seg)
    return ", ".join(out) or None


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
