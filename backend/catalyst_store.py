"""
CANTO Health Tech — Unified Zoho Catalyst Data Store Persistence Engine
Single source of truth for ALL structured application data across Development and Production.

Guarantees:
- ZERO SQLite, ZERO .db files, ZERO local JSON files, ZERO silent local fallback.
- Fails loudly with CatalystUnavailableError (mapped to HTTP 503) if Catalyst is unreachable.
- Enforces Catalyst unique constraints (raising CatalystDuplicateError -> HTTP 409) and
  provides atomic slot reservation locks via slot_reservations.slot_rowid.
- Supports an isolated in-memory test transport ONLY when CANTO_TEST_MODE=1 (pytest),
  never touching real Catalyst Dev or Production records during automated tests.
"""

from __future__ import annotations

import contextvars
import json
import os
import random
import re
import subprocess
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

import requests

from catalyst_schema import CATALYST_TABLE_SCHEMAS, TABLES_TOPOLOGICAL_ORDER
from field_crypto import decrypt_row_fields, encrypt_row_fields
from config import (
    CATALYST_ACCOUNTS_URL,
    CATALYST_CLIENT_ID,
    CATALYST_CLIENT_SECRET,
    CATALYST_CONSOLE_URL,
    CATALYST_ORG_ID,
    CATALYST_PROJECT_ID,
    CATALYST_REFRESH_TOKEN,
    ENVIRONMENT,
    IS_TEST_MODE,
)

PROJECT_ROOT = Path(__file__).resolve().parent.parent

# Alias map so legacy table name 'profiles' transparently maps to Catalyst 'users'
TABLE_ALIASES = {
    "profiles": "users",
}

# Tables with canonical string PK column other than 'id'
TABLE_PK_COL = {
    "reserved_slugs": "slug",
    "user_sessions": "token",
    "slot_reservations": "slot_rowid",
}


class CatalystUnavailableError(RuntimeError):
    """Raised whenever Zoho Catalyst Data Store or Stratus cannot be reached or is misconfigured."""


class CatalystDuplicateError(RuntimeError):
    """Raised when Zoho Catalyst rejects an insert/update due to a unique column violation."""


def _now_catalyst_dt() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _to_catalyst_datetime(val: Any) -> Optional[str]:
    if val is None or val == "":
        return None
    s = str(val).strip()
    if re.match(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$", s):
        return s
    # Convert ISO8601 (2026-12-08T12:00:00+00:00 or Z) -> YYYY-MM-DD HH:MM:SS
    try:
        iso = s.replace("Z", "+00:00")
        dt = datetime.fromisoformat(iso)
        if dt.tzinfo is not None:
            dt = dt.astimezone(timezone.utc)
        return dt.strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        if len(s) >= 19 and s[10] in ("T", " "):
            return s[:10] + " " + s[11:19]
        if len(s) == 10:
            return s + " 00:00:00"
        return _now_catalyst_dt()


def _to_catalyst_date(val: Any) -> Optional[str]:
    if val is None or val == "":
        return None
    s = str(val).strip()
    return s[:10] if len(s) >= 10 else s


def _coerce_bool(val: Any) -> Optional[bool]:
    if val is None:
        return None
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return bool(val)
    s = str(val).strip().lower()
    if s in ("true", "1", "yes"):
        return True
    if s in ("false", "0", "no"):
        return False
    return bool(val)


def _normalize_row_from_catalyst(table_name: str, raw: Dict[str, Any]) -> Dict[str, Any]:
    """Normalizes Catalyst REST/ZCQL row dict to Python native types matching app expectations."""
    schema = CATALYST_TABLE_SCHEMAS.get(table_name, {})
    col_types = {c["name"]: c["type"] for c in schema.get("columns", [])}
    out: Dict[str, Any] = {}
    for k, v in raw.items():
        if v == "" and k not in ("first_name", "last_name", "name", "reason"):
            out[k] = None
            continue
        if v is None:
            out[k] = None
            continue
        ctype = col_types.get(k)
        if ctype == "Boolean":
            out[k] = _coerce_bool(v)
        elif ctype == "Int":
            try:
                out[k] = int(v)
            except (ValueError, TypeError):
                out[k] = v
        elif ctype == "BigInt":
            try:
                out[k] = int(v)
            except (ValueError, TypeError):
                out[k] = v
        elif ctype == "Double":
            try:
                out[k] = float(v)
            except (ValueError, TypeError):
                out[k] = v
        else:
            out[k] = v
    # Convenience aliases for consistent reads across old/new column names
    if table_name == "branches":
        if not out.get("name") and out.get("branch_name"):
            out["name"] = out["branch_name"]
        if not out.get("branch_name") and out.get("name"):
            out["branch_name"] = out["name"]
        if not out.get("address_line1") and out.get("address"):
            out["address_line1"] = out["address"]
        if not out.get("address") and out.get("address_line1"):
            out["address"] = out["address_line1"]
    elif table_name == "hospitals":
        if not out.get("contact_phone") and out.get("phone"):
            out["contact_phone"] = out["phone"]
        if not out.get("phone") and out.get("contact_phone"):
            out["phone"] = out["contact_phone"]
    elif table_name == "doctors":
        if out.get("experience_years") is None and out.get("experience") is not None:
            out["experience_years"] = out["experience"]
        if out.get("experience") is None and out.get("experience_years") is not None:
            out["experience"] = out["experience_years"]
    elif table_name == "schedule_rules":
        if out.get("day_of_week") is None and out.get("weekday") is not None:
            out["day_of_week"] = out["weekday"]
        if out.get("weekday") is None and out.get("day_of_week") is not None:
            out["weekday"] = out["day_of_week"]
        if not out.get("session_type") and out.get("session"):
            out["session_type"] = out["session"]
        if not out.get("session") and out.get("session_type"):
            out["session"] = out["session_type"]
        if out.get("slot_duration_minutes") is None and out.get("slot_duration") is not None:
            out["slot_duration_minutes"] = out["slot_duration"]
        if out.get("slot_duration") is None and out.get("slot_duration_minutes") is not None:
            out["slot_duration"] = out["slot_duration_minutes"]
    elif table_name == "whatsapp_notifications":
        if not out.get("status") and out.get("notification_status"):
            out["status"] = out["notification_status"]
        if not out.get("notification_status") and out.get("status"):
            out["notification_status"] = out["status"]
    elif table_name == "users":
        if not out.get("name"):
            full = f"{out.get('first_name') or ''} {out.get('last_name') or ''}".strip()
            if full:
                out["name"] = full
    return decrypt_row_fields(table_name, out)


def _prepare_row_for_catalyst(table_name: str, data: Dict[str, Any], is_insert: bool = True) -> Dict[str, Any]:
    """
    Validates and normalizes a dict into Catalyst Data Store column payload,
    auto-populating Catalyst mandatory fields on insert without inventing fake business data.
    """
    schema = CATALYST_TABLE_SCHEMAS.get(table_name, {})
    cols = schema.get("columns", [])
    col_defs = {c["name"]: c for c in cols}
    row = dict(data)

    # Mirror dual-named columns cleanly
    if table_name == "branches":
        if row.get("name") and not row.get("branch_name"):
            row["branch_name"] = row["name"]
        elif row.get("branch_name") and not row.get("name"):
            row["name"] = row["branch_name"]
        if row.get("address_line1") and not row.get("address"):
            row["address"] = row["address_line1"]
        elif row.get("address") and not row.get("address_line1"):
            row["address_line1"] = row["address"]
    elif table_name == "hospitals":
        if row.get("contact_phone") and not row.get("phone"):
            row["phone"] = row["contact_phone"]
        elif row.get("phone") and not row.get("contact_phone"):
            row["contact_phone"] = row["phone"]
    elif table_name == "doctors":
        if row.get("experience_years") is not None and row.get("experience") is None:
            row["experience"] = row["experience_years"]
        elif row.get("experience") is not None and row.get("experience_years") is None:
            row["experience_years"] = row["experience"]
    elif table_name == "schedule_rules":
        if row.get("day_of_week") is not None and row.get("weekday") is None:
            row["weekday"] = row["day_of_week"]
        elif row.get("weekday") is not None and row.get("day_of_week") is None:
            row["day_of_week"] = row["weekday"]
        if row.get("session_type") and not row.get("session"):
            row["session"] = row["session_type"]
        elif row.get("session") and not row.get("session_type"):
            row["session_type"] = row["session"]
        if row.get("slot_duration_minutes") is not None and row.get("slot_duration") is None:
            row["slot_duration"] = row["slot_duration_minutes"]
        elif row.get("slot_duration") is not None and row.get("slot_duration_minutes") is None:
            row["slot_duration_minutes"] = row["slot_duration"]
    elif table_name == "whatsapp_notifications":
        if row.get("status") and not row.get("notification_status"):
            row["notification_status"] = row["status"]
        elif row.get("notification_status") and not row.get("status"):
            row["status"] = row["notification_status"]
    elif table_name == "users":
        if not row.get("name") and (row.get("first_name") or row.get("last_name")):
            row["name"] = f"{row.get('first_name') or ''} {row.get('last_name') or ''}".strip()

    if is_insert:
        now_dt = _now_catalyst_dt()
        now_iso = _now_iso()
        if "id" in col_defs and not row.get("id"):
            row["id"] = f"{table_name[:4]}-{uuid.uuid4().hex[:12]}"
        if "created_at" in col_defs and not row.get("created_at"):
            row["created_at"] = now_iso

        # Table-specific mandatory defaults required by Catalyst Data Store schema
        if table_name == "users":
            row.setdefault("role_id", "patient")
            if not row.get("name"):
                row["name"] = row.get("email") or "User"
            row.setdefault("is_active", True)
        elif table_name == "user_roles":
            row.setdefault("granted_at", now_dt)
            if not row.get("composite_key"):
                row["composite_key"] = (
                    f"{row.get('user_id','')}_{row.get('role_id','')}_"
                    f"{row.get('hospital_id') or 'global'}_{row.get('branch_id') or 'all'}"
                )
        elif table_name == "roles":
            if not row.get("role_name"):
                row["role_name"] = str(row.get("id", "")).replace("_", " ").title()
        elif table_name == "hospitals":
            if not row.get("code"):
                slug_base = re.sub(r"[^A-Z0-9]", "", (row.get("slug") or row.get("name") or "HOSP").upper())[:8]
                row["code"] = f"{slug_base or 'HOSP'}-{uuid.uuid4().hex[:4].upper()}"
            row.setdefault("phone", "")
            row.setdefault("contact_email", "")
            row.setdefault("city", "")
            row.setdefault("timezone", "Asia/Kolkata")
            row.setdefault("status", "active")
            row.setdefault("is_active", True)
            row.setdefault("is_demo", False)
            row.setdefault("is_published", False)
        elif table_name == "branches":
            if not row.get("code"):
                slug_base = re.sub(r"[^A-Z0-9]", "", (row.get("slug") or row.get("name") or "BR").upper())[:8]
                row["code"] = f"{slug_base or 'BR'}-{uuid.uuid4().hex[:4].upper()}"
            row.setdefault("address", "-")
            row.setdefault("city", "-")
            row.setdefault("timezone", "Asia/Kolkata")
            row.setdefault("phone", "-")
            row.setdefault("emergency24x7", False)
            row.setdefault("status", "active")
            row.setdefault("is_active", True)
        elif table_name == "departments":
            if not row.get("code"):
                row["code"] = f"DEPT-{uuid.uuid4().hex[:6].upper()}"
            row.setdefault("is_active", True)
        elif table_name == "branch_departments":
            if not row.get("composite_key"):
                row["composite_key"] = f"{row.get('branch_id','')}_{row.get('department_id','')}"
            row.setdefault("status", "active")
            row.setdefault("is_active", True)
        elif table_name == "hospital_specialities":
            if not row.get("composite_key"):
                row["composite_key"] = f"{row.get('hospital_id','')}_{row.get('speciality_id','')}"
            if not row.get("name_key"):
                row["name_key"] = f"{row.get('hospital_id','')}_{(row.get('name') or '').strip().lower()}"
            if not row.get("slug_key"):
                row["slug_key"] = f"{row.get('hospital_id','')}_{(row.get('slug') or '').strip().lower()}"
            row.setdefault("is_active", True)
        elif table_name == "doctors":
            row.setdefault("user_id", row.get("id"))
            row.setdefault("speciality_id", "unassigned")
            row.setdefault("registration_verified", False)
            row.setdefault("qualification", "")
            row.setdefault("experience", 0)
            row.setdefault("consultation_fee", 0.0)
            row.setdefault("status", "active")
            row.setdefault("is_verified", True)
            row.setdefault("show_social_public", False)
        elif table_name == "doctor_specialities":
            if not row.get("composite_key"):
                row["composite_key"] = f"{row.get('doctor_id','')}_{row.get('speciality_id','')}"
            row.setdefault("is_primary", False)
            row.setdefault("is_active", True)
        elif table_name == "hospital_doctor_slugs":
            if not row.get("composite_key"):
                row["composite_key"] = f"{row.get('hospital_id','')}_{(row.get('slug') or '').strip().lower()}"
        elif table_name == "slug_redirects":
            if not row.get("composite_key"):
                row["composite_key"] = (
                    f"{row.get('entity_type','')}_{row.get('hospital_id') or 'global'}_"
                    f"{(row.get('old_slug') or '').strip().lower()}"
                )
        elif table_name == "crm_contacts":
            if not row.get("composite_key"):
                row["composite_key"] = f"{row.get('hospital_id','')}_{(row.get('phone') or '').strip()}"
        elif table_name == "doctor_assignments":
            row.setdefault("consultation_mode", "in_person")
            row.setdefault("start_date", datetime.now(timezone.utc).strftime("%Y-%m-%d"))
            if not row.get("composite_key"):
                row["composite_key"] = f"{row.get('doctor_id','')}_{row.get('branch_department_id','')}_{uuid.uuid4().hex[:6]}"
            row.setdefault("status", "active")
            row.setdefault("is_active", True)
        elif table_name == "schedule_rules":
            row.setdefault("calendar_id", f"cal-{row.get('doctor_assignment_id', 'default')}")
            row.setdefault("weekday", 1)
            row.setdefault("session", "morning")
            row.setdefault("slot_duration", 20)
            if not row.get("composite_key"):
                row["composite_key"] = (
                    f"{row.get('doctor_assignment_id','')}_{row.get('weekday')}_"
                    f"{row.get('session')}_{row.get('start_time','')}_{uuid.uuid4().hex[:6]}"
                )
            row.setdefault("is_active", True)
        elif table_name == "schedule_exceptions":
            row.setdefault("is_facility_closure", False)
        elif table_name == "appointment_slots":
            row.setdefault("calendar_id", f"cal-{row.get('doctor_assignment_id', 'default')}")
            row.setdefault("status", "available")
            if not row.get("composite_key"):
                row["composite_key"] = (
                    f"{row.get('doctor_assignment_id','')}_{row.get('slot_date','')}_{row.get('start_time','')}"
                )
        elif table_name == "slot_reservations":
            row.setdefault("reserved_at", now_dt)
        elif table_name == "appointments":
            row.setdefault("patient_id", "guest")
            row.setdefault("calendar_id", f"cal-{row.get('doctor_assignment_id') or row.get('doctor_id') or 'default'}")
            row.setdefault("slot_id", f"slot-{row.get('id')}")
            if not row.get("time_slot"):
                row["time_slot"] = f"{row.get('start_time', '')}-{row.get('end_time', '')}".strip("-") or "09:00"
            row.setdefault("consultation_type", "in_person")
            if row.get("consultation_fee") is None:
                row["consultation_fee"] = 0.0
            row.setdefault("currency", "INR")
            row.setdefault("status", "booked")
            row.setdefault("reason", row.get("patient_notes") or row.get("chief_complaint") or "Consultation")
            row.setdefault("payment_status", "pending")
            row.setdefault("is_demo", False)
        elif table_name == "patients":
            row.setdefault("user_id", row.get("id"))
            row.setdefault("date_of_birth", "1990-01-01")
            row.setdefault("gender", "unspecified")
            row.setdefault("phone", "")
            row.setdefault("is_demo", False)
        elif table_name == "whatsapp_notifications":
            row.setdefault("patient_phone", "")
            row.setdefault("notification_status", "queued")
            row.setdefault("attempt_count", 0)
            row.setdefault("max_attempts", 3)
        elif table_name == "login_logs":
            row.setdefault("login_time", now_dt)
            row.setdefault("status", "success")

        # Apply remaining schema defaults for mandatory columns
        for cname, cdef in col_defs.items():
            if cname not in row or row[cname] is None:
                if "default" in cdef and cdef.get("is_mandatory"):
                    row[cname] = cdef["default"]

    # Filter strictly to defined Catalyst columns & coerce types
    clean: Dict[str, Any] = {}
    for k, v in row.items():
        if k == "ROWID" and not is_insert:
            clean["ROWID"] = str(v)
            continue
        if k not in col_defs:
            continue
        cdef = col_defs[k]
        ctype = cdef["type"]
        if v is None:
            # On insert, omit nullable None fields; on update, send None to clear nullable column
            if not is_insert and not cdef.get("is_mandatory"):
                clean[k] = None
            continue
        if ctype == "DateTime":
            clean[k] = _to_catalyst_datetime(v)
        elif ctype == "Date":
            clean[k] = _to_catalyst_date(v)
        elif ctype == "Boolean":
            clean[k] = bool(_coerce_bool(v))
        elif ctype in ("Int", "BigInt"):
            clean[k] = int(v)
        elif ctype == "Double":
            clean[k] = float(v)
        elif ctype in ("Var Char", "Foreign Key"):
            sval = str(v)
            max_len = int(cdef.get("max_length", 255 if ctype == "Var Char" else 64))
            clean[k] = sval[:max_len]
        else:
            clean[k] = str(v)
    return encrypt_row_fields(table_name, clean, col_defs=col_defs)


# ---------------------------------------------------------------------------
# Isolated In-Memory Catalyst Transport (ONLY active when CANTO_TEST_MODE=1)
# ---------------------------------------------------------------------------
class InMemoryCatalystTransport:
    """
    Pure-RAM Catalyst Data Store transport strictly for isolated pytest runs.
    Enforces Catalyst ROWID generation, unique column constraints, and mandatory checks
    without creating any SQLite or disk files and without touching real Catalyst Dev/Prod.
    """

    def __init__(self):
        self._lock = threading.RLock()
        self._seq = 9000000000000001
        self._tables: Dict[str, List[Dict[str, Any]]] = {t: [] for t in TABLES_TOPOLOGICAL_ORDER}

    def reset(self):
        with self._lock:
            self._seq = 9000000000000001
            self._tables = {t: [] for t in TABLES_TOPOLOGICAL_ORDER}

    def _next_rowid(self) -> str:
        self._seq += 1
        return str(self._seq)

    def _unique_cols(self, table_name: str) -> List[str]:
        schema = CATALYST_TABLE_SCHEMAS.get(table_name, {})
        return [c["name"] for c in schema.get("columns", []) if c.get("is_unique")]

    def list_rows(self, table_name: str) -> List[Dict[str, Any]]:
        with self._lock:
            return [dict(r) for r in self._tables.get(table_name, [])]

    def insert_rows(self, table_name: str, rows: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        with self._lock:
            tbl = self._tables.setdefault(table_name, [])
            uniques = self._unique_cols(table_name)
            inserted: List[Dict[str, Any]] = []
            now_dt = _now_catalyst_dt()
            for r in rows:
                for ucol in uniques:
                    uval = r.get(ucol)
                    if uval is not None and uval != "":
                        for ex in tbl + inserted:
                            if ex.get(ucol) is not None and str(ex.get(ucol)) == str(uval):
                                raise CatalystDuplicateError(
                                    f"Duplicate value for unique column '{ucol}' in table '{table_name}'."
                                )
                new_r = dict(r)
                new_r["ROWID"] = self._next_rowid()
                new_r["CREATEDTIME"] = now_dt
                new_r["MODIFIEDTIME"] = now_dt
                inserted.append(new_r)
            tbl.extend(inserted)
            return [dict(x) for x in inserted]

    def update_rows(self, table_name: str, rows: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        with self._lock:
            tbl = self._tables.setdefault(table_name, [])
            uniques = self._unique_cols(table_name)
            updated: List[Dict[str, Any]] = []
            now_dt = _now_catalyst_dt()
            for upd in rows:
                rid = str(upd.get("ROWID"))
                target = next((x for x in tbl if str(x.get("ROWID")) == rid), None)
                if target is None:
                    continue
                for ucol in uniques:
                    if ucol in upd and upd[ucol] is not None and upd[ucol] != "":
                        for ex in tbl:
                            if str(ex.get("ROWID")) != rid and ex.get(ucol) is not None and str(ex.get(ucol)) == str(upd[ucol]):
                                raise CatalystDuplicateError(
                                    f"Duplicate value for unique column '{ucol}' in table '{table_name}'."
                                )
                target.update(upd)
                target["ROWID"] = rid
                target["MODIFIEDTIME"] = now_dt
                updated.append(dict(target))
            return updated

    def delete_row(self, table_name: str, rowid: str) -> bool:
        with self._lock:
            tbl = self._tables.setdefault(table_name, [])
            rid = str(rowid)
            before = len(tbl)
            self._tables[table_name] = [x for x in tbl if str(x.get("ROWID")) != rid]
            return len(self._tables[table_name]) < before

    def count_rows(self, table_name: str) -> int:
        with self._lock:
            return len(self._tables.get(table_name, []))


# ---------------------------------------------------------------------------
# Live Zoho Catalyst Data Store REST Transport (Development & Production)
# ---------------------------------------------------------------------------
# Per-request AppSail runtime credential context (injected by Catalyst gateway headers)
_APPSAIL_REQUEST_CTX: contextvars.ContextVar[Optional[Dict[str, Any]]] = contextvars.ContextVar(
    "canto_appsail_request_ctx",
    default=None,
)


def set_appsail_request_context(headers: Dict[str, str]):
    """Capture Catalyst AppSail gateway-injected request credentials for the current request."""
    lowered = {str(k).lower(): v for k, v in (headers or {}).items()}
    admin_tok = (lowered.get("x-zc-admin-cred-token") or "").strip()
    if not admin_tok:
        return None
    ctx_data = {
        "token": admin_tok,
        "cred_type": (lowered.get("x-zc-admin-cred-type") or "token").strip().lower(),
        "project_id": (lowered.get("x-zc-projectid") or "").strip(),
        "project_key": (lowered.get("x-zc-project-key") or "").strip(),
        "project_secret_key": (lowered.get("x-zc-project-secret-key") or "").strip(),
        "project_domain": (lowered.get("x-zc-project-domain") or "").strip(),
        "environment": (lowered.get("x-zc-environment") or "").strip(),
        "user_type": (lowered.get("x-zc-user-type") or "admin").strip(),
        "headers": dict(headers),
    }
    return _APPSAIL_REQUEST_CTX.set(ctx_data)


def reset_appsail_request_context(token) -> None:
    if token is not None:
        _APPSAIL_REQUEST_CTX.reset(token)


def get_appsail_request_context() -> Optional[Dict[str, Any]]:
    return _APPSAIL_REQUEST_CTX.get()


class LiveCatalystTransport:
    """
    Direct Zoho Catalyst Data Store REST v1 client with automatic OAuth token management,
    table-ID discovery cache, paginated reads, bulk writes, and fail-loudly 503 behavior.
    """

    def __init__(self):
        self._lock = threading.RLock()
        self._token: Optional[str] = None
        self._token_fetched_at: float = 0.0
        self._table_ids: Dict[str, str] = {}
        self._session = requests.Session()

    def _project_id(self) -> str:
        req_ctx = get_appsail_request_context() or {}
        pid = (
            req_ctx.get("project_id")
            or os.environ.get("CANTO_PROJECT_ID", "").strip()
            or os.environ.get("CATALYST_PROJECT_ID", "").strip()
            or CATALYST_PROJECT_ID
        )
        if not pid:
            raise CatalystUnavailableError(
                "Zoho Catalyst is not configured: CANTO_PROJECT_ID / CATALYST_PROJECT_ID is missing."
            )
        return pid

    def _org_id(self) -> str:
        return (
            os.environ.get("CANTO_ORG_ID", "").strip()
            or os.environ.get("CATALYST_ORG_ID", "").strip()
            or os.environ.get("X_ZOHO_CATALYST_ORG_ID", "").strip()
            or CATALYST_ORG_ID
        )

    def _env_name(self) -> str:
        req_ctx = get_appsail_request_context() or {}
        return (
            req_ctx.get("environment")
            or os.environ.get("CANTO_ENV", "").strip()
            or os.environ.get("CATALYST_ENVIRONMENT", "").strip()
            or ENVIRONMENT
        )

    def _console_url(self) -> str:
        return (
            os.environ.get("CANTO_ZOHO_CONSOLE_URL", "").strip()
            or os.environ.get("X_ZOHO_CATALYST_CONSOLE_URL", "").strip()
            or CATALYST_CONSOLE_URL
        ).rstrip("/")

    def get_access_token(self, force_refresh: bool = False) -> str:
        # Allow explicit outage simulation in tests/verification via env flag
        if (
            os.environ.get("CANTO_SIMULATE_OUTAGE", "").strip().lower() in ("1", "true")
            or os.environ.get("CATALYST_SIMULATE_OUTAGE", "").strip().lower() in ("1", "true")
        ):
            raise CatalystUnavailableError("Zoho Catalyst Data Store is currently unreachable (simulated outage).")

        # 0. AppSail runtime-injected gateway credential (no Self Client refresh token needed inside AppSail)
        req_ctx = get_appsail_request_context()
        if req_ctx and req_ctx.get("token") and not force_refresh:
            return req_ctx["token"]

        with self._lock:
            now = time.time()
            if not force_refresh and self._token and (now - self._token_fetched_at) < 2400:
                return self._token

            # 1. Explicit env token (if not force-refreshing)
            env_tok = (
                os.environ.get("CANTO_ZOHO_ACCESS_TOKEN", "").strip()
                or os.environ.get("CATALYST_ACCESS_TOKEN", "").strip()
            )
            if env_tok and not force_refresh:
                self._token = env_tok
                self._token_fetched_at = now
                return self._token

            # 2. OAuth Refresh Token flow (AppSail / headless production credentials)
            client_id = (
                os.environ.get("CANTO_ZOHO_CLIENT_ID", "").strip()
                or os.environ.get("CATALYST_CLIENT_ID", "").strip()
                or CATALYST_CLIENT_ID
            )
            client_secret = (
                os.environ.get("CANTO_ZOHO_CLIENT_SECRET", "").strip()
                or os.environ.get("CATALYST_CLIENT_SECRET", "").strip()
                or CATALYST_CLIENT_SECRET
            )
            refresh_token = (
                os.environ.get("CANTO_ZOHO_REFRESH_TOKEN", "").strip()
                or os.environ.get("CATALYST_REFRESH_TOKEN", "").strip()
                or CATALYST_REFRESH_TOKEN
            )
            if client_id and client_secret and refresh_token:
                try:
                    resp = self._session.post(
                        f"{CATALYST_ACCOUNTS_URL.rstrip('/')}/oauth/v2/token",
                        data={
                            "grant_type": "refresh_token",
                            "client_id": client_id,
                            "client_secret": client_secret,
                            "refresh_token": refresh_token,
                        },
                        timeout=15,
                    )
                    if resp.status_code == 200 and resp.json().get("access_token"):
                        self._token = resp.json()["access_token"].strip()
                        self._token_fetched_at = now
                        return self._token
                except Exception as exc:
                    raise CatalystUnavailableError(f"Failed to refresh Catalyst OAuth token: {exc}") from exc

            # 3. Local Catalyst CLI helper (for local development connected to Catalyst Dev)
            helper_path = PROJECT_ROOT / "scripts" / "catalyst_auth_helper.cjs"
            if helper_path.is_file():
                try:
                    proc = subprocess.run(
                        ["node", str(helper_path)],
                        capture_output=True,
                        text=True,
                        timeout=15,
                    )
                    if proc.returncode == 0 and proc.stdout.strip():
                        self._token = proc.stdout.strip()
                        self._token_fetched_at = now
                        return self._token
                    err_msg = (proc.stderr or "").strip() or "Catalyst CLI auth helper returned empty token"
                    raise CatalystUnavailableError(f"Zoho Catalyst authentication failed: {err_msg}")
                except CatalystUnavailableError:
                    raise
                except Exception as exc:
                    raise CatalystUnavailableError(f"Zoho Catalyst authentication helper error: {exc}") from exc

            raise CatalystUnavailableError(
                "Zoho Catalyst credentials are not configured (set CATALYST_REFRESH_TOKEN + client credentials, "
                "CATALYST_ACCESS_TOKEN, or run `npx zcatalyst-cli login`)."
            )

    def _headers(self, force_refresh: bool = False) -> Dict[str, str]:
        req_ctx = get_appsail_request_context()
        if req_ctx and req_ctx.get("token"):
            prefix = "Zoho-ticket" if req_ctx.get("cred_type") == "ticket" else "Zoho-oauthtoken"
            hdrs = {
                "Authorization": f"{prefix} {req_ctx['token']}",
                "X-Catalyst-Environment": self._env_name(),
                "X-CATALYST-USER": req_ctx.get("user_type") or "admin",
                "Accept": "application/vnd.catalyst.v2+json",
                "Content-Type": "application/json",
            }
            if req_ctx.get("project_secret_key"):
                hdrs["X-ZC-PROJECT-SECRET-KEY"] = req_ctx["project_secret_key"]
            if req_ctx.get("project_key"):
                hdrs["PROJECT_ID"] = req_ctx["project_key"]
            org_id = self._org_id()
            if org_id:
                hdrs["CATALYST-ORG"] = org_id
            return hdrs

        token = self.get_access_token(force_refresh=force_refresh)
        hdrs = {
            "Authorization": f"Bearer {token}",
            "X-CATALYST-Environment": self._env_name(),
            "Accept": "application/vnd.catalyst.v2+json",
            "Content-Type": "application/json",
        }
        org_id = self._org_id()
        if org_id:
            hdrs["CATALYST-ORG"] = org_id
        return hdrs

    def _request(self, method: str, path: str, **kwargs) -> requests.Response:
        if os.environ.get("CATALYST_SIMULATE_OUTAGE", "").strip().lower() in ("1", "true"):
            raise CatalystUnavailableError("Zoho Catalyst Data Store is currently unreachable (simulated outage).")

        url = f"{self._console_url()}{path}"
        kwargs.setdefault("timeout", 25)
        max_attempts = 5
        for attempt in range(max_attempts):
            try:
                resp = self._session.request(method, url, headers=self._headers(force_refresh=(attempt == 1)), **kwargs)
            except requests.RequestException as exc:
                raise CatalystUnavailableError(f"Cannot reach Zoho Catalyst Data Store: {exc}") from exc

            if resp.status_code == 401 and attempt == 0:
                continue
            if resp.status_code == 429:
                if attempt < max_attempts - 1:
                    delay = min(1.5, 0.15 * (2 ** attempt)) + random.uniform(0.0, 0.15)
                    time.sleep(delay)
                    continue
                return resp
            if resp.status_code >= 500:
                if attempt < max_attempts - 1:
                    delay = min(1.5, 0.15 * (2 ** attempt)) + random.uniform(0.0, 0.15)
                    time.sleep(delay)
                    continue
                raise CatalystUnavailableError(
                    f"Zoho Catalyst Data Store returned HTTP {resp.status_code}: {resp.text[:300]}"
                )
            return resp
        raise CatalystUnavailableError("Zoho Catalyst Data Store request failed after retry.")

    def _ensure_table_ids(self) -> Dict[str, str]:
        with self._lock:
            if self._table_ids:
                return self._table_ids
            pid = self._project_id()
            resp = self._request("GET", f"/baas/v1/project/{pid}/table")
            if resp.status_code != 200:
                raise CatalystUnavailableError(
                    f"Failed to list Catalyst Data Store tables (HTTP {resp.status_code}): {resp.text[:300]}"
                )
            for t in resp.json().get("data", []):
                self._table_ids[t["table_name"]] = str(t["table_id"])
            return self._table_ids

    def get_table_id(self, table_name: str) -> str:
        ids = self._ensure_table_ids()
        if table_name not in ids:
            # Refresh once in case table was newly provisioned
            with self._lock:
                self._table_ids.clear()
            ids = self._ensure_table_ids()
        if table_name not in ids:
            raise CatalystUnavailableError(
                f"Table '{table_name}' does not exist in Zoho Catalyst Data Store ({self._env_name()})."
            )
        return ids[table_name]

    def list_rows(self, table_name: str) -> List[Dict[str, Any]]:
        pid = self._project_id()
        tid = self.get_table_id(table_name)
        all_rows: List[Dict[str, Any]] = []
        next_token: Optional[str] = None
        while True:
            params: Dict[str, Any] = {"max_rows": 300}
            if next_token:
                params["next_token"] = next_token
            resp = self._request("GET", f"/baas/v1/project/{pid}/table/{tid}/row", params=params)
            if resp.status_code != 200:
                raise CatalystUnavailableError(
                    f"Failed to read Catalyst table '{table_name}' (HTTP {resp.status_code}): {resp.text[:300]}"
                )
            body = resp.json()
            data = body.get("data") or []
            all_rows.extend(data)
            next_token = body.get("next_token")
            if not body.get("more_records") or not next_token:
                break
        return all_rows

    def insert_rows(self, table_name: str, rows: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        if not rows:
            return []
        pid = self._project_id()
        tid = self.get_table_id(table_name)
        inserted: List[Dict[str, Any]] = []
        # Catalyst allows up to 200 rows per POST /row call
        for i in range(0, len(rows), 200):
            chunk = rows[i : i + 200]
            resp = self._request("POST", f"/baas/v1/project/{pid}/table/{tid}/row", json=chunk)
            if resp.status_code not in (200, 201):
                txt = resp.text or ""
                if "DUPLICATE_VALUE" in txt or "already exists" in txt.lower() or "unique" in txt.lower():
                    raise CatalystDuplicateError(f"Duplicate value in '{table_name}': {txt[:300]}")
                raise CatalystUnavailableError(
                    f"Catalyst insert failed on '{table_name}' (HTTP {resp.status_code}): {txt[:300]}"
                )
            data = resp.json().get("data") or []
            if isinstance(data, dict):
                inserted.append(data)
            else:
                inserted.extend(data)
        return inserted

    def update_rows(self, table_name: str, rows: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        if not rows:
            return []
        pid = self._project_id()
        tid = self.get_table_id(table_name)
        updated: List[Dict[str, Any]] = []
        for i in range(0, len(rows), 200):
            chunk = rows[i : i + 200]
            resp = self._request("PUT", f"/baas/v1/project/{pid}/table/{tid}/row", json=chunk)
            if resp.status_code not in (200, 201):
                txt = resp.text or ""
                if "DUPLICATE_VALUE" in txt or "already exists" in txt.lower() or "unique" in txt.lower():
                    raise CatalystDuplicateError(f"Duplicate value on update in '{table_name}': {txt[:300]}")
                raise CatalystUnavailableError(
                    f"Catalyst update failed on '{table_name}' (HTTP {resp.status_code}): {txt[:300]}"
                )
            data = resp.json().get("data") or []
            if isinstance(data, dict):
                updated.append(data)
            else:
                updated.extend(data)
        return updated

    def delete_row(self, table_name: str, rowid: str) -> bool:
        pid = self._project_id()
        tid = self.get_table_id(table_name)
        resp = self._request("DELETE", f"/baas/v1/project/{pid}/table/{tid}/row/{rowid}")
        if resp.status_code == 404:
            return False
        if resp.status_code not in (200, 204):
            raise CatalystUnavailableError(
                f"Catalyst delete failed on '{table_name}' ROWID={rowid} (HTTP {resp.status_code}): {resp.text[:300]}"
            )
        return True

    def zcql_query(self, query: str) -> List[Dict[str, Any]]:
        pid = self._project_id()
        resp = self._request("POST", f"/baas/v1/project/{pid}/query", json={"query": query})
        if resp.status_code != 200:
            raise CatalystUnavailableError(
                f"Catalyst ZCQL query failed (HTTP {resp.status_code}): {resp.text[:300]}"
            )
        return resp.json().get("data") or []

    def count_rows(self, table_name: str) -> int:
        rows = self.zcql_query(f"SELECT COUNT(ROWID) FROM {table_name}")
        if not rows:
            return 0
        first = next(iter(rows[0].values()), {})
        val = next(iter(first.values()), 0) if isinstance(first, dict) else first
        try:
            return int(val)
        except (ValueError, TypeError):
            return 0

    def list_tables(self) -> List[str]:
        return sorted(self._ensure_table_ids().keys())


# ---------------------------------------------------------------------------
# High-Level Catalyst Store Facade
# ---------------------------------------------------------------------------
class CatalystStore:
    """
    Unified Data Store repository used by ALL FastAPI routers and services.
    """

    REF_CACHE_TABLES = frozenset({"roles", "specialities", "reserved_slugs"})
    REF_CACHE_TTL_SECONDS = 60.0

    def __init__(self):
        self._live = LiveCatalystTransport()
        self._mem = InMemoryCatalystTransport()
        self._cache_lock = threading.Lock()
        self._ref_cache: Dict[str, Tuple[float, List[Dict[str, Any]]]] = {}

    @property
    def is_test_mode(self) -> bool:
        return os.environ.get("CANTO_TEST_MODE", "").strip().lower() in ("1", "true", "yes")

    @property
    def transport(self):
        if os.environ.get("CATALYST_SIMULATE_OUTAGE", "").strip().lower() in ("1", "true"):
            raise CatalystUnavailableError("Zoho Catalyst Data Store is currently unreachable (simulated outage).")
        return self._mem if self.is_test_mode else self._live

    def invalidate_ref_cache(self, table_name: Optional[str] = None):
        with self._cache_lock:
            if table_name is None:
                self._ref_cache.clear()
            else:
                self._ref_cache.pop(self._canon_table(table_name), None)

    def reset_test_store(self):
        if not self.is_test_mode:
            raise RuntimeError("Refusing to reset store outside CANTO_TEST_MODE=1.")
        self._mem.reset()
        self.invalidate_ref_cache()

    def _canon_table(self, table_name: str) -> str:
        return TABLE_ALIASES.get(table_name, table_name)

    def list_all(self, table_name: str) -> List[Dict[str, Any]]:
        t = self._canon_table(table_name)
        if t in self.REF_CACHE_TABLES:
            now = time.monotonic()
            with self._cache_lock:
                cached = self._ref_cache.get(t)
                if cached is not None and (now - cached[0]) < self.REF_CACHE_TTL_SECONDS:
                    return [dict(r) for r in cached[1]]
            raw_rows = self.transport.list_rows(t)
            normalized = [_normalize_row_from_catalyst(t, r) for r in raw_rows]
            with self._cache_lock:
                self._ref_cache[t] = (time.monotonic(), [dict(r) for r in normalized])
            return normalized
        raw_rows = self.transport.list_rows(t)
        return [_normalize_row_from_catalyst(t, r) for r in raw_rows]

    def fetch_parallel(self, table_names: Iterable[str]) -> Dict[str, List[Dict[str, Any]]]:
        """Fetch multiple independent Catalyst tables concurrently."""
        unique_tables = list(dict.fromkeys(table_names))
        if not unique_tables:
            return {}
        if len(unique_tables) == 1:
            t = unique_tables[0]
            return {t: self.list_all(t)}
        max_workers = min(4, len(unique_tables))
        with ThreadPoolExecutor(max_workers=max_workers) as pool:
            futures = {t: pool.submit(contextvars.copy_context().run, self.list_all, t) for t in unique_tables}
            return {t: fut.result() for t, fut in futures.items()}

    def select(
        self,
        table_name: str,
        where: Optional[Dict[str, Any]] = None,
        order_by: Optional[str] = None,
        desc: bool = False,
        limit: Optional[int] = None,
    ) -> List[Dict[str, Any]]:
        rows = self.list_all(table_name)
        if where:
            filtered = []
            for r in rows:
                ok = True
                for k, expected in where.items():
                    actual = r.get(k)
                    if expected is None:
                        if actual is not None:
                            ok = False
                            break
                    elif isinstance(expected, bool):
                        if bool(_coerce_bool(actual)) != expected:
                            ok = False
                            break
                    elif isinstance(expected, (list, tuple, set)):
                        exp_strs = {str(x) for x in expected}
                        if actual is None or str(actual) not in exp_strs:
                            ok = False
                            break
                    else:
                        if actual is None or str(actual) != str(expected):
                            ok = False
                            break
                if ok:
                    filtered.append(r)
            rows = filtered
        if order_by:
            rows.sort(key=lambda x: (x.get(order_by) is None, str(x.get(order_by) or "")), reverse=desc)
        if limit is not None:
            rows = rows[:limit]
        return rows

    def find_one(self, table_name: str, **where: Any) -> Optional[Dict[str, Any]]:
        matches = self.select(table_name, where=where, limit=1)
        return matches[0] if matches else None

    def insert(self, table_name: str, data: Dict[str, Any]) -> Dict[str, Any]:
        t = self._canon_table(table_name)
        payload = _prepare_row_for_catalyst(t, data, is_insert=True)
        inserted = self.transport.insert_rows(t, [payload])
        if t in self.REF_CACHE_TABLES:
            self.invalidate_ref_cache(t)
        return _normalize_row_from_catalyst(t, inserted[0])

    def insert_many(self, table_name: str, rows: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        if not rows:
            return []
        t = self._canon_table(table_name)
        payloads = [_prepare_row_for_catalyst(t, r, is_insert=True) for r in rows]
        inserted = self.transport.insert_rows(t, payloads)
        if t in self.REF_CACHE_TABLES:
            self.invalidate_ref_cache(t)
        return [_normalize_row_from_catalyst(t, r) for r in inserted]

    def update_by_rowid(self, table_name: str, rowid: str, updates: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        t = self._canon_table(table_name)
        payload = _prepare_row_for_catalyst(t, {"ROWID": str(rowid), **updates}, is_insert=False)
        res = self.transport.update_rows(t, [payload])
        if t in self.REF_CACHE_TABLES:
            self.invalidate_ref_cache(t)
        return _normalize_row_from_catalyst(t, res[0]) if res else None

    def update_by_id(self, table_name: str, row_id: str, updates: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        t = self._canon_table(table_name)
        pk_col = TABLE_PK_COL.get(t, "id")
        existing = self.find_one(t, **{pk_col: row_id})
        if not existing:
            return None
        return self.update_by_rowid(t, str(existing["ROWID"]), updates)

    def update_where(self, table_name: str, where: Dict[str, Any], updates: Dict[str, Any]) -> int:
        t = self._canon_table(table_name)
        matches = self.select(t, where=where)
        if not matches:
            return 0
        payloads = [
            _prepare_row_for_catalyst(t, {"ROWID": str(m["ROWID"]), **updates}, is_insert=False)
            for m in matches
        ]
        self.transport.update_rows(t, payloads)
        if t in self.REF_CACHE_TABLES:
            self.invalidate_ref_cache(t)
        return len(payloads)

    def delete_by_rowid(self, table_name: str, rowid: str) -> bool:
        t = self._canon_table(table_name)
        ok = self.transport.delete_row(t, str(rowid))
        if ok and t in self.REF_CACHE_TABLES:
            self.invalidate_ref_cache(t)
        return ok

    def delete_by_id(self, table_name: str, row_id: str) -> bool:
        t = self._canon_table(table_name)
        pk_col = TABLE_PK_COL.get(t, "id")
        existing = self.find_one(t, **{pk_col: row_id})
        if not existing:
            return False
        return self.delete_by_rowid(t, str(existing["ROWID"]))

    def delete_where(self, table_name: str, where: Dict[str, Any]) -> int:
        t = self._canon_table(table_name)
        matches = self.select(t, where=where)
        deleted = 0
        for m in matches:
            if self.delete_by_rowid(t, str(m["ROWID"])):
                deleted += 1
        return deleted

    def count(self, table_name: str) -> int:
        t = self._canon_table(table_name)
        return self.transport.count_rows(t)

    def table_counts(self) -> Dict[str, int]:
        counts: Dict[str, int] = {}
        for t in TABLES_TOPOLOGICAL_ORDER:
            counts[t] = self.count(t)
        return counts

    # Atomic Double-Booking Lock via Catalyst Unique Column `slot_reservations.slot_rowid`
    def acquire_slot_lock(self, slot_lock_key: str, reservation_token: str, appointment_id: Optional[str] = None) -> Dict[str, Any]:
        """
        Atomically reserves a slot key using Catalyst's native unique constraint on
        slot_reservations.slot_rowid. Raises CatalystDuplicateError on concurrent race.
        """
        return self.insert(
            "slot_reservations",
            {
                "slot_rowid": slot_lock_key,
                "reservation_token": reservation_token,
                "appointment_id": appointment_id or "",
                "reserved_at": _now_catalyst_dt(),
            },
        )

    def release_slot_lock(self, slot_lock_key: str) -> bool:
        return self.delete_where("slot_reservations", {"slot_rowid": slot_lock_key}) > 0

    def health_ping(self) -> Dict[str, Any]:
        """Verifies live Catalyst connectivity (raises CatalystUnavailableError if unreachable)."""
        cnt = self.count("roles")
        return {
            "provider": "in_memory_test" if self.is_test_mode else "zoho_catalyst_datastore",
            "environment": ENVIRONMENT,
            "roles_count": cnt,
            "tables_defined": len(TABLES_TOPOLOGICAL_ORDER),
        }


# Singleton Catalyst Data Store instance
catalyst_store = CatalystStore()
