"""
CANTO Health Tech — Shared Server-Side Input Validation & Sanitization Rules
Single source of truth matching `src/lib/validators.ts`.
"""

from __future__ import annotations

import html
import re
from datetime import date, datetime, timedelta, timezone
from typing import Any, Iterable, Optional
from urllib.parse import urlparse
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

try:
    IST = ZoneInfo("Asia/Kolkata")
except ZoneInfoNotFoundError:
    IST = timezone(timedelta(hours=5, minutes=30))

# Shared Limits
NAME_MIN_LEN = 2
NAME_MAX_LEN = 60
EMAIL_MAX_LEN = 254
PASSWORD_MIN_LEN = 8
PASSWORD_MAX_LEN = 128
FEE_MAX = 100000.0
URL_MAX_LEN = 300
EXP_MIN = 0
EXP_MAX = 70
REG_MIN_LEN = 4
REG_MAX_LEN = 30
BIO_MAX_LEN = 1000
INSTAGRAM_BIO_MAX_LEN = 150
TEXTAREA_MAX_LEN = 1000
REASON_MAX_LEN = 300
SLUG_MIN_LEN = 3
SLUG_MAX_LEN = 50
MAX_BOOKING_DAYS_AHEAD = 90
MAX_PAGE_SIZE = 50
ALLOWED_SLOT_DURATIONS = frozenset({10, 15, 20, 30, 45, 60})
RESERVED_SLUGS = frozenset({
    "admin", "login", "logout", "api", "health", "docs", "redoc", "openapi",
    "set-password", "reset-password", "forgot-password", "developer",
    "hospital-admin", "doctor", "patient", "privacy", "terms", "assets",
})

_CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_SCRIPT_STYLE_BLOCK_RE = re.compile(r"<(script|style)\b[^>]*>.*?</\1>", re.IGNORECASE | re.DOTALL)
_HTML_TAG_RE = re.compile(r"<[^>]+>")
_PERSON_NAME_RE = re.compile(r"^[A-Za-z][A-Za-z .'\-]{1,59}$")
_ORG_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 .'\-&]{1,59}$")
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_INDIA_PHONE_RE = re.compile(r"^[6-9]\d{9}$")
_PIN_CODE_RE = re.compile(r"^[1-9]\d{5}$")
_REG_NO_RE = re.compile(r"^[A-Za-z0-9/\-]{4,30}$")
_SLUG_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{1,48}[a-z0-9])$")


def strip_control_and_html(value: str) -> str:
    cleaned = _CONTROL_CHARS_RE.sub("", value or "")
    cleaned = _SCRIPT_STYLE_BLOCK_RE.sub("", cleaned)
    cleaned = _HTML_TAG_RE.sub("", cleaned)
    return cleaned


def validate_india_phone(raw: Optional[str], required: bool = True) -> Optional[str]:
    if raw is None or not str(raw).strip():
        if required:
            raise ValueError("Mobile number is required.")
        return None
    s = _CONTROL_CHARS_RE.sub("", str(raw)).strip()
    if s.startswith("+91"):
        s = s[3:]
    elif s.startswith("91") and len(re.sub(r"\D", "", s)) == 12:
        s = s[2:]
    digits = re.sub(r"[\s\-()]+", "", s)
    if not _INDIA_PHONE_RE.match(digits):
        raise ValueError("Enter a valid 10-digit Indian mobile number starting with 6-9.")
    return f"+91{digits}"


def validate_email_addr(raw: Optional[str], required: bool = True) -> Optional[str]:
    if raw is None or not str(raw).strip():
        if required:
            raise ValueError("Email address is required.")
        return None
    s = _CONTROL_CHARS_RE.sub("", str(raw)).strip().lower()
    if len(s) > EMAIL_MAX_LEN or " " in s or not _EMAIL_RE.match(s):
        raise ValueError("Enter a valid email address (max 254 characters, no spaces).")
    return s


def validate_person_name(raw: Optional[str], label: str = "Name", required: bool = True) -> Optional[str]:
    if raw is None or not str(raw).strip():
        if required:
            raise ValueError(f"{label} is required.")
        return None
    cleaned = re.sub(r"\s+", " ", strip_control_and_html(str(raw))).strip()
    if len(cleaned) < NAME_MIN_LEN or len(cleaned) > NAME_MAX_LEN or not _PERSON_NAME_RE.match(cleaned):
        raise ValueError(f"{label} must be 2-60 characters using letters, spaces, ., ', or -.")
    return cleaned


def validate_org_name(raw: Optional[str], label: str = "Name", required: bool = True) -> Optional[str]:
    if raw is None or not str(raw).strip():
        if required:
            raise ValueError(f"{label} is required.")
        return None
    cleaned = re.sub(r"\s+", " ", strip_control_and_html(str(raw))).strip()
    if len(cleaned) < NAME_MIN_LEN or len(cleaned) > NAME_MAX_LEN or not _ORG_NAME_RE.match(cleaned):
        raise ValueError(f"{label} must be 2-60 characters using letters, digits, spaces, ., ', -, or &.")
    return cleaned


def validate_age(raw: Any, required: bool = False) -> Optional[int]:
    if raw is None or raw == "":
        if required:
            raise ValueError("Age is required.")
        return None
    try:
        val = int(raw)
    except (TypeError, ValueError):
        raise ValueError("Age must be a whole number between 0 and 120.")
    if val < 0 or val > 120:
        raise ValueError("Age must be between 0 and 120.")
    return val


def validate_pin_code(raw: Optional[str], required: bool = False) -> Optional[str]:
    if raw is None or not str(raw).strip():
        if required:
            raise ValueError("PIN code is required.")
        return None
    s = _CONTROL_CHARS_RE.sub("", str(raw)).strip()
    if not _PIN_CODE_RE.match(s):
        raise ValueError("PIN code must be exactly 6 digits and cannot start with 0.")
    return s


def validate_money(raw: Any, required: bool = False) -> Optional[float]:
    if raw is None or raw == "":
        if required:
            raise ValueError("Amount is required.")
        return None
    try:
        val = float(raw)
    except (TypeError, ValueError):
        raise ValueError("Amount must be a valid number.")
    if val < 0 or val > FEE_MAX:
        raise ValueError("Amount must be between ₹0 and ₹1,00,000.")
    if round(val, 2) != val:
        raise ValueError("Amount can have at most 2 decimal places.")
    return val


def validate_https_url_strict(raw: Optional[str], label: str = "URL") -> Optional[str]:
    if raw is None or not str(raw).strip():
        return None
    s = _CONTROL_CHARS_RE.sub("", str(raw)).strip()
    low = s.lower()
    if low.startswith(("javascript:", "data:", "vbscript:")):
        raise ValueError(f"{label} uses a forbidden URL scheme.")
    if len(s) > URL_MAX_LEN or not low.startswith("https://"):
        raise ValueError(f"{label} must start with https:// and be at most 300 characters.")
    parsed = urlparse(s)
    if not parsed.netloc or "." not in parsed.netloc:
        raise ValueError(f"{label} must include a valid host.")
    return s


def validate_experience_years(raw: Any) -> int:
    try:
        val = int(raw)
    except (TypeError, ValueError):
        raise ValueError("Experience must be a whole number between 0 and 70 years.")
    if val < EXP_MIN or val > EXP_MAX:
        raise ValueError("Experience must be between 0 and 70 years.")
    return val


def validate_registration_number(raw: Optional[str], required: bool = False) -> Optional[str]:
    if raw is None or not str(raw).strip():
        if required:
            raise ValueError("Registration number is required.")
        return None
    s = _CONTROL_CHARS_RE.sub("", str(raw)).strip()
    if not _REG_NO_RE.match(s):
        raise ValueError("Registration number must be 4-30 alphanumeric, '-', or '/' characters.")
    return s


def validate_slot_duration(raw: Any) -> int:
    try:
        val = int(raw)
    except (TypeError, ValueError):
        raise ValueError("Slot duration must be one of 10, 15, 20, 30, 45, or 60 minutes.")
    if val not in ALLOWED_SLOT_DURATIONS:
        raise ValueError("Slot duration must be one of 10, 15, 20, 30, 45, or 60 minutes.")
    return val


def validate_text_area(raw: Optional[str], max_len: int = TEXTAREA_MAX_LEN, label: str = "Text") -> Optional[str]:
    if raw is None:
        return None
    cleaned = strip_control_and_html(str(raw)).strip()
    if not cleaned:
        return None
    if len(cleaned) > max_len:
        raise ValueError(f"{label} must be at most {max_len} characters.")
    return cleaned


def validate_slug(raw: Optional[str], label: str = "Slug") -> str:
    s = _CONTROL_CHARS_RE.sub("", str(raw or "")).strip().lower()
    if len(s) < SLUG_MIN_LEN or len(s) > SLUG_MAX_LEN or not _SLUG_RE.match(s):
        raise ValueError(f"{label} must be 3-50 lowercase letters, digits, or hyphens (no leading/trailing hyphen).")
    if s in RESERVED_SLUGS:
        raise ValueError(f"{label} '{s}' is reserved.")
    return s


def validate_booking_date_ist(raw_date: str) -> str:
    try:
        d = date.fromisoformat(str(raw_date).strip()[:10])
    except ValueError:
        raise ValueError("Appointment date must be in YYYY-MM-DD format.")
    today_ist = datetime.now(IST).date()
    if d < today_ist:
        raise ValueError("Appointment date cannot be in the past.")
    if d > today_ist + timedelta(days=MAX_BOOKING_DAYS_AHEAD):
        raise ValueError(f"Appointment date cannot be more than {MAX_BOOKING_DAYS_AHEAD} days ahead.")
    return d.isoformat()


def validate_time_range(start_time: str, end_time: str) -> None:
    if end_time <= start_time:
        raise ValueError("End time must be after start time.")


def clamp_page_size(page_size: int) -> int:
    return max(1, min(int(page_size or 20), MAX_PAGE_SIZE))


def escape_html_output(value: Optional[str]) -> str:
    return html.escape(value or "", quote=True)
