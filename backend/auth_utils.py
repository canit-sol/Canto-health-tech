"""
CANTO Health Tech — Cryptographic Authentication Utilities
Provides secure password hashing, salt generation, and high-entropy invitation token helpers.
"""
import hashlib
import secrets
from typing import Optional, Dict, Any, List

def generate_salt(length: int = 16) -> str:
    """Generates a cryptographically random hexadecimal salt."""
    return secrets.token_hex(length)

def hash_password(password: str, salt: str) -> str:
    """
    Computes a PBKDF2-HMAC-SHA256 password hash with 100,000 iterations.
    Guarantees no plaintext or shared passwords in storage.
    """
    key = hashlib.pbkdf2_hmac(
        'sha256',
        password.encode('utf-8'),
        salt.encode('utf-8'),
        100000
    )
    return key.hex()

def verify_password(password: str, salt: str, expected_hash: str) -> bool:
    """Verifies a plaintext password against the expected salt and PBKDF2 hash in constant time."""
    if not salt or not expected_hash:
        return False
    computed = hash_password(password, salt)
    return secrets.compare_digest(computed, expected_hash)

def generate_invitation_token(prefix: str = "inv") -> str:
    """Generates a high-entropy, URL-safe invitation token."""
    return f"{prefix}_{secrets.token_urlsafe(32)}"

import base64
import json
import time
import hmac

def create_signed_token(payload: dict, secret_key: str, expires_in_seconds: int = 86400 * 7) -> str:
    """
    Creates a cryptographically signed, tamper-proof bearer token using HMAC-SHA256.
    Embeds issue timestamp, expiration, unique jti, and last_active.
    """
    payload_copy = dict(payload)
    now = int(time.time())
    payload_copy["iat"] = now
    payload_copy["exp"] = now + expires_in_seconds
    if "last_active" not in payload_copy:
        payload_copy["last_active"] = now
    if "jti" not in payload_copy:
        payload_copy["jti"] = secrets.token_hex(16)

    payload_bytes = json.dumps(payload_copy, separators=(',', ':'), sort_keys=True).encode('utf-8')
    payload_b64 = base64.urlsafe_b64encode(payload_bytes).decode('utf-8').rstrip('=')
    
    header_b64 = "canto_sec"
    msg = f"{header_b64}.{payload_b64}".encode('utf-8')
    sig = hmac.new(secret_key.encode('utf-8'), msg, hashlib.sha256).digest()
    sig_b64 = base64.urlsafe_b64encode(sig).decode('utf-8').rstrip('=')
    
    return f"{header_b64}.{payload_b64}.{sig_b64}"

def verify_signed_token(token: str, secret_key: str, idle_timeout_seconds: Optional[int] = None) -> Optional[dict]:
    """
    Verifies the HMAC-SHA256 signature, absolute expiration, and optional idle timeout of a signed token in constant time.
    Returns decoded payload if valid; returns None if invalid, expired, or idle.
    """
    if not token or not isinstance(token, str):
        return None
    
    parts = token.split(".")
    if len(parts) != 3 or parts[0] != "canto_sec":
        return None
    
    header_b64, payload_b64, sig_b64 = parts
    msg = f"{header_b64}.{payload_b64}".encode('utf-8')
    expected_sig = hmac.new(secret_key.encode('utf-8'), msg, hashlib.sha256).digest()
    expected_sig_b64 = base64.urlsafe_b64encode(expected_sig).decode('utf-8').rstrip('=')
    
    if not secrets.compare_digest(sig_b64, expected_sig_b64):
        return None
    
    try:
        # Re-pad base64
        rem = len(payload_b64) % 4
        padded = payload_b64 + ('=' * (4 - rem) if rem else '')
        payload_bytes = base64.urlsafe_b64decode(padded)
        payload = json.loads(payload_bytes.decode('utf-8'))
        
        now = int(time.time())
        # Expiry check
        if payload.get("exp") and int(payload["exp"]) < now:
            return None
        
        # Idle timeout check
        if idle_timeout_seconds and payload.get("last_active"):
            if now - int(payload["last_active"]) > idle_timeout_seconds:
                return None
        
        return payload
    except Exception:
        return None

