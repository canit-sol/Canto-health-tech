"""
Canonical slug normalization, validation, and collision-safe generation
shared across both SQLite routers and Zoho Catalyst Data Store services.
"""

import re
import secrets
from typing import Callable, Iterable, Optional

SLUG_PATTERN = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")

RESERVED_SLUGS = frozenset({
    "about", "account", "admin", "api", "appointments", "assets", "auth",
    "book", "booking", "branch-admin", "branches", "canto", "catalyst",
    "contact", "dashboard", "design-system", "dev", "developer", "directory",
    "doctor", "doctors", "health", "help", "hospital", "hospital-admin",
    "hospitals", "login", "logout", "patient", "portal", "privacy", "profile",
    "public", "register", "requirements", "reset-password", "set-password", "settings",
    "signin", "signup", "specialities", "static", "super-admin", "support",
    "system", "terms", "webhook",
})


def normalize_slug(text: str, fallback: str = "") -> str:
    """Converts arbitrary display text into lowercase hyphen-separated ASCII slug."""
    cleaned = re.sub(r"[^a-z0-9]+", "-", (text or "").lower().strip()).strip("-")
    return cleaned or fallback


def validate_slug(raw_slug: str, reserved_extra: Optional[Iterable[str]] = None) -> str:
    """
    Validates an administrator-edited slug strictly:
    - lowercase ASCII letters, digits, and single internal hyphens only
    - cannot match any reserved platform route word
    Raises ValueError with a clear message on failure.
    """
    if not isinstance(raw_slug, str) or not raw_slug.strip():
        raise ValueError("Slug cannot be empty.")

    candidate = raw_slug.strip()
    if candidate != candidate.lower():
        raise ValueError("Slug must contain lowercase letters only.")

    if not SLUG_PATTERN.match(candidate):
        raise ValueError(
            "Slug must use only lowercase letters, numbers, and single hyphens (for example: apollo-bangalore)."
        )

    all_reserved = set(RESERVED_SLUGS)
    if reserved_extra:
        all_reserved.update(str(s).lower().strip() for s in reserved_extra if s)

    if candidate in all_reserved:
        raise ValueError(f"Slug '{candidate}' is reserved by the system.")

    return candidate


def generate_unique_slug(
    name: str,
    is_taken_fn: Callable[[str], bool],
    fallback_prefix: str = "hospital",
    reserved_extra: Optional[Iterable[str]] = None,
) -> str:
    """
    Generates a collision-safe slug exclusively from the entity's display name
    (never from internal codes), skipping reserved slugs and taken values.
    """
    all_reserved = set(RESERVED_SLUGS)
    if reserved_extra:
        all_reserved.update(str(s).lower().strip() for s in reserved_extra if s)

    base = normalize_slug(name)
    if not base:
        base = f"{fallback_prefix}-{secrets.token_hex(3)}"

    candidate = base
    suffix = 2
    while candidate in all_reserved or is_taken_fn(candidate):
        candidate = f"{base}-{suffix}"
        suffix += 1
    return candidate


def generate_doctor_slug(
    name: str,
    is_taken_fn: Optional[Callable[[str], bool]] = None,
    reserved_extra: Optional[Iterable[str]] = None,
) -> str:
    """Generates a doctor slug preserving 'dr-' prefix when present."""
    clean_name = (name or "").strip()
    if not clean_name.lower().startswith("dr"):
        clean_name = f"dr {clean_name}" if clean_name else "dr specialist"
    checker = is_taken_fn or (lambda _s: False)
    return generate_unique_slug(clean_name, checker, fallback_prefix="dr-specialist", reserved_extra=reserved_extra)
