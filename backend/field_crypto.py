"""
CANTO Health Tech — Application-Level Field Encryption (AES-256-GCM)
Derives a 256-bit key from CANTO_MASTER_KEY using HKDF-SHA256 and supports
key rotation via CANTO_PREVIOUS_MASTER_KEYS (comma-separated retired keys).

Ciphertext envelope:
  enc:v1:<urlsafe_base64(12-byte nonce + AES-GCM ciphertext + 16-byte tag)>
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets
from typing import Dict, Iterable, List, Optional, Tuple

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

ENC_PREFIX = "enc:v1:"
_HKDF_INFO = b"canto-field-encryption-v1"
_HKDF_SALT = b"canto-health-tech-aesgcm"


def _derive_aes_key(master_key: str) -> bytes:
    hkdf = HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=_HKDF_SALT,
        info=_HKDF_INFO,
    )
    return hkdf.derive(master_key.encode("utf-8"))


def _active_master_key() -> Optional[str]:
    key = (os.environ.get("CANTO_MASTER_KEY") or "").strip()
    if len(key) >= 16:
        return key
    try:
        from config import CANTO_MASTER_KEY
        cfg_key = (CANTO_MASTER_KEY or "").strip()
        if len(cfg_key) >= 16:
            return cfg_key
    except Exception:
        pass
    return None


def _all_decryption_keys() -> List[bytes]:
    keys: List[bytes] = []
    active = _active_master_key()
    if active:
        keys.append(_derive_aes_key(active))
    prev_raw = (os.environ.get("CANTO_PREVIOUS_MASTER_KEYS") or "").strip()
    if prev_raw:
        for item in prev_raw.split(","):
            k = item.strip()
            if len(k) >= 16:
                keys.append(_derive_aes_key(k))
    return keys


def is_encrypted_value(value: Optional[str]) -> bool:
    return isinstance(value, str) and value.startswith(ENC_PREFIX)


def encrypt_field(value: Optional[str], deterministic: bool = False) -> Optional[str]:
    """
    Encrypts a plaintext string with AES-256-GCM using the active CANTO_MASTER_KEY.
    Idempotent: returns None/empty unchanged and never double-encrypts `enc:v1:...` values.
    When `deterministic=True` (for unique-constrained columns such as medical_license_number),
    derives a domain-separated 12-byte nonce via HMAC-SHA256 so identical plaintexts
    produce identical ciphertexts and preserve Catalyst `is_unique` enforcement.
    """
    if value is None:
        return None
    text = str(value)
    if text == "" or text.startswith(ENC_PREFIX):
        return text
    master_key = _active_master_key()
    if not master_key:
        return text
    aes_key = _derive_aes_key(master_key)
    if deterministic:
        nonce = hmac.new(aes_key, text.strip().encode("utf-8"), hashlib.sha256).digest()[:12]
    else:
        nonce = secrets.token_bytes(12)
    ct = AESGCM(aes_key).encrypt(nonce, text.encode("utf-8"), None)
    token = base64.urlsafe_b64encode(nonce + ct).decode("ascii")
    return f"{ENC_PREFIX}{token}"


def decrypt_field(value: Optional[str]) -> Optional[str]:
    """
    Decrypts an `enc:v1:...` string using CANTO_MASTER_KEY or any retired key in
    CANTO_PREVIOUS_MASTER_KEYS. Legacy plaintext strings pass through unchanged.
    """
    if value is None:
        return None
    text = str(value)
    if not text.startswith(ENC_PREFIX):
        return text
    b64_payload = text[len(ENC_PREFIX):]
    try:
        raw = base64.urlsafe_b64decode(b64_payload.encode("ascii"))
    except Exception:
        return text
    if len(raw) < 13:
        return text
    nonce, ct = raw[:12], raw[12:]
    for aes_key in _all_decryption_keys():
        try:
            pt = AESGCM(aes_key).decrypt(nonce, ct, None)
            return pt.decode("utf-8")
        except Exception:
            continue
    return text


def blind_index(value: Optional[str]) -> Optional[str]:
    """Deterministic HMAC-SHA256 index for exact equality lookups if needed."""
    if not value:
        return None
    master_key = _active_master_key()
    if not master_key:
        return None
    return hmac.new(master_key.encode("utf-8"), str(value).strip().lower().encode("utf-8"), hashlib.sha256).hexdigest()


# Table -> sensitive personal/clinical columns encrypted at rest when column capacity allows
ENCRYPTED_TABLE_FIELDS: Dict[str, Tuple[str, ...]] = {
    "users": ("phone",),
    "patients": (
        "name",
        "phone",
        "email",
        "emergency_contact_name",
        "emergency_contact_phone",
        "allergies",
        "medical_history_summary",
    ),
    "appointments": (
        "patient_name",
        "patient_first_name",
        "patient_last_name",
        "patient_phone",
        "patient_email",
        "reason",
        "symptoms",
        "patient_notes",
        "chief_complaint",
    ),
    "doctors": (
        "registration_number",
        "medical_license_number",
    ),
    "consultation_notes": ("note_content",),
    "prescriptions": ("diagnosis", "general_instructions"),
}


_DETERMINISTIC_FIELDS: Dict[str, Tuple[str, ...]] = {
    "doctors": ("medical_license_number",),
}


def validate_encrypted_column_capacities(min_varchar_length: int = 180) -> List[str]:
    """
    Verifies every encrypted column in CATALYST_TABLE_SCHEMAS has sufficient capacity
    (Text or Var Char >= min_varchar_length) for `enc:v1:...` ciphertexts.
    Fails loudly with the exact `table.column` name if any column is too short.
    Returns the sorted list of encrypted `table.column` names.
    """
    from catalyst_schema import CATALYST_TABLE_SCHEMAS

    encrypted_cols: List[str] = []
    for table_name, fields in ENCRYPTED_TABLE_FIELDS.items():
        schema = CATALYST_TABLE_SCHEMAS.get(table_name) or {}
        col_defs = {c["name"]: c for c in schema.get("columns", [])}
        for col in fields:
            cdef = col_defs.get(col)
            if not cdef:
                raise RuntimeError(
                    f"Encrypted field '{table_name}.{col}' is not defined in CATALYST_TABLE_SCHEMAS."
                )
            if cdef.get("type") == "Var Char":
                max_len = int(cdef.get("max_length") or 0)
                if max_len < min_varchar_length:
                    raise RuntimeError(
                        f"Encrypted column '{table_name}.{col}' has max_length={max_len}, "
                        f"which is too short for enc:v1 ciphertext (minimum {min_varchar_length})."
                    )
            encrypted_cols.append(f"{table_name}.{col}")
    return sorted(encrypted_cols)


def encrypt_row_fields(
    table_name: str,
    row: Dict[str, object],
    col_defs: Optional[Dict[str, Dict[str, object]]] = None,
) -> Dict[str, object]:
    """
    Encrypts configured sensitive fields for `table_name`.
    Fails loudly if a Var Char column is too short for the ciphertext.
    """
    fields = ENCRYPTED_TABLE_FIELDS.get(table_name)
    if not fields:
        return row
    det_cols = _DETERMINISTIC_FIELDS.get(table_name, ())
    out = dict(row)
    for col in fields:
        val = out.get(col)
        if val is None or val == "" or not isinstance(val, str):
            continue
        enc_val = encrypt_field(val, deterministic=(col in det_cols))
        if not enc_val:
            continue
        if col_defs and col in col_defs:
            cdef = col_defs[col]
            if cdef.get("type") == "Var Char":
                max_len = int(cdef.get("max_length") or 255)
                if len(enc_val) > max_len:
                    raise ValueError(
                        f"Encrypted value for '{table_name}.{col}' ({len(enc_val)} chars) "
                        f"exceeds column max_length={max_len}."
                    )
        out[col] = enc_val
    return out


def decrypt_row_fields(table_name: str, row: Dict[str, object]) -> Dict[str, object]:
    fields = ENCRYPTED_TABLE_FIELDS.get(table_name)
    if not fields:
        return row
    out = dict(row)
    for col in fields:
        val = out.get(col)
        if isinstance(val, str) and val.startswith(ENC_PREFIX):
            out[col] = decrypt_field(val)
    return out
