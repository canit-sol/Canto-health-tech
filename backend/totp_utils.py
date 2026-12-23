"""
CANTO Health Tech — RFC 6238 TOTP Two-Factor Authentication (Pure Python, Zero Extra Dependencies)
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote


def generate_totp_secret(num_bytes: int = 20) -> str:
    """Generates a Base32-encoded TOTP secret."""
    return base64.b32encode(secrets.token_bytes(num_bytes)).decode("ascii").rstrip("=")


def _totp_at(secret_b32: str, counter: int, digits: int = 6) -> str:
    padded = secret_b32.strip().upper()
    pad_len = (-len(padded)) % 8
    key = base64.b32decode(padded + ("=" * pad_len), casefold=True)
    msg = struct.pack(">Q", counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return str(code_int % (10 ** digits)).zfill(digits)


def verify_totp_code(secret_b32: str, code: str, window: int = 1, step_seconds: int = 30) -> bool:
    """Constant-time verification of a 6-digit TOTP code within +/- `window` steps."""
    clean = (code or "").strip().replace(" ", "")
    if not clean.isdigit() or len(clean) != 6 or not secret_b32:
        return False
    now_counter = int(time.time()) // step_seconds
    for offset in range(-window, window + 1):
        expected = _totp_at(secret_b32, now_counter + offset)
        if hmac.compare_digest(expected, clean):
            return True
    return False


def build_otpauth_uri(secret_b32: str, account_email: str, issuer: str = "CANTO Health Tech") -> str:
    label = quote(f"{issuer}:{account_email}")
    iss = quote(issuer)
    return f"otpauth://totp/{label}?secret={secret_b32}&issuer={iss}&algorithm=SHA1&digits=6&period=30"
