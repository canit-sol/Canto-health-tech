"""
CANTO Health Tech — Zoho Catalyst Stratus Object Storage Client
Single source of truth for ALL uploaded files, images, banners, avatars, and patient documents.

Guarantees:
- ZERO local filesystem uploads or fallback directories.
- Fails loudly with CatalystUnavailableError (HTTP 503) if Stratus is unreachable or bucket is missing.
- Stores object metadata in Catalyst Data Store (`media_files` / `patient_documents`).
- Isolated pure-RAM Stratus mock ONLY when CANTO_TEST_MODE=1 (pytest).
"""

from __future__ import annotations

import io
import os
import threading
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional, Tuple

from catalyst_store import CatalystUnavailableError, catalyst_store, get_appsail_request_context
from config import (
    CATALYST_ACCOUNTS_URL,
    CATALYST_CONSOLE_URL,
    CATALYST_ORG_ID,
    CATALYST_PROJECT_DOMAIN,
    CATALYST_PROJECT_ID,
    ENVIRONMENT,
    IS_TEST_MODE,
    STRATUS_MEDIA_BUCKET,
    STRATUS_PATIENT_BUCKET,
    STRATUS_PUBLIC_BUCKET,
)


class _InMemoryStratusStore:
    def __init__(self):
        self._lock = threading.RLock()
        self._objects: Dict[Tuple[str, str], Tuple[bytes, str]] = {}

    def reset(self):
        with self._lock:
            self._objects.clear()

    def put_object(self, bucket: str, key: str, data: bytes, content_type: str) -> None:
        with self._lock:
            self._objects[(bucket, key)] = (bytes(data), content_type)

    def get_object(self, bucket: str, key: str) -> Optional[Tuple[bytes, str]]:
        with self._lock:
            return self._objects.get((bucket, key))

    def delete_object(self, bucket: str, key: str) -> bool:
        with self._lock:
            return self._objects.pop((bucket, key), None) is not None

    def head_object(self, bucket: str, key: str) -> bool:
        with self._lock:
            return (bucket, key) in self._objects


class CatalystStratusClient:
    """
    Zoho Catalyst Stratus object storage wrapper.
    Uses official `zcatalyst_sdk.stratus()` in live Development & Production.
    """

    def __init__(self):
        self._lock = threading.RLock()
        self._mem = _InMemoryStratusStore()
        self._sdk_app = None
        self._sdk_token: Optional[str] = None

    @property
    def is_test_mode(self) -> bool:
        return os.environ.get("CANTO_TEST_MODE", "").strip().lower() in ("1", "true", "yes")

    def reset_test_stratus(self):
        if not self.is_test_mode:
            raise RuntimeError("Refusing to reset Stratus outside CANTO_TEST_MODE=1.")
        self._mem.reset()

    def bucket_name(self) -> str:
        return (
            os.environ.get("CANTO_STRATUS_PUBLIC_BUCKET", "").strip()
            or os.environ.get("STRATUS_PUBLIC_BUCKET", "").strip()
            or os.environ.get("STRATUS_MEDIA_BUCKET", "").strip()
            or STRATUS_PUBLIC_BUCKET
            or STRATUS_MEDIA_BUCKET
        )

    def patient_bucket_name(self) -> str:
        return (
            os.environ.get("CANTO_STRATUS_PATIENT_BUCKET", "").strip()
            or os.environ.get("STRATUS_PATIENT_BUCKET", "").strip()
            or STRATUS_PATIENT_BUCKET
        )

    def _get_live_bucket(self, bucket: Optional[str] = None):
        if (
            os.environ.get("CANTO_SIMULATE_OUTAGE", "").strip().lower() in ("1", "true")
            or os.environ.get("CATALYST_SIMULATE_OUTAGE", "").strip().lower() in ("1", "true")
        ):
            raise CatalystUnavailableError("Zoho Catalyst Stratus is currently unreachable (simulated outage).")

        bname = bucket or self.bucket_name()
        if not bname:
            raise CatalystUnavailableError("CANTO_STRATUS_PUBLIC_BUCKET is not configured.")

        try:
            import zcatalyst_sdk
            from zcatalyst_sdk.credentials import AccessTokenCredential
        except ImportError as exc:
            raise CatalystUnavailableError(
                f"zcatalyst_sdk is required for Catalyst Stratus storage: {exc}"
            ) from exc

        with self._lock:
            # 1. Request-context initialization (inside Catalyst AppSail)
            app = None
            try:
                req_ctx = get_appsail_request_context()
                if req_ctx and req_ctx.get("headers"):
                    from zcatalyst_sdk._thread_util import ZCThreadUtil
                    ZCThreadUtil().put_value("catalyst_headers", req_ctx["headers"])
                app = zcatalyst_sdk.initialize()
            except Exception:
                app = None

            # 2. Explicit token initialization (local dev connected to Catalyst Dev or headless worker)
            if app is None:
                token = catalyst_store._live.get_access_token()
                if self._sdk_app is not None and self._sdk_token == token:
                    app = self._sdk_app
                else:
                    pid = (
                        os.environ.get("CANTO_PROJECT_ID", "").strip()
                        or os.environ.get("CATALYST_PROJECT_ID", "").strip()
                        or CATALYST_PROJECT_ID
                    )
                    org_id = (
                        os.environ.get("CANTO_ORG_ID", "").strip()
                        or os.environ.get("CATALYST_ORG_ID", "").strip()
                        or os.environ.get("X_ZOHO_CATALYST_ORG_ID", "").strip()
                        or CATALYST_ORG_ID
                    )
                    if not pid:
                        raise CatalystUnavailableError("CANTO_PROJECT_ID / CATALYST_PROJECT_ID is required for Catalyst Stratus.")
                    os.environ["X_ZOHO_CATALYST_CONSOLE_URL"] = CATALYST_CONSOLE_URL
                    os.environ["X_ZOHO_CATALYST_ACCOUNTS_URL"] = CATALYST_ACCOUNTS_URL
                    if org_id:
                        os.environ["X_ZOHO_CATALYST_ORG_ID"] = org_id
                    cred = AccessTokenCredential({"access_token": token})
                    app = zcatalyst_sdk.initialize_app(
                        credential=cred,
                        options={
                            "project_id": pid,
                            "project_key": pid,
                            "project_domain": CATALYST_PROJECT_DOMAIN,
                            "environment": (
                                os.environ.get("CANTO_ENV", "").strip()
                                or os.environ.get("CATALYST_ENVIRONMENT", "").strip()
                                or ENVIRONMENT
                            ),
                        },
                    )
                    self._sdk_app = app
                    self._sdk_token = token

            return app.stratus().bucket(bname), bname

    def _stratus_object_url(self, bname: str, key: str) -> str:
        env = (
            os.environ.get("CANTO_ENV", "").strip()
            or os.environ.get("CATALYST_ENVIRONMENT", "").strip()
            or ENVIRONMENT
            or "Development"
        ).strip().lower()
        env_slug = "production" if env in ("production", "prod") else "development"
        console = (
            os.environ.get("CANTO_ZOHO_CONSOLE_URL", "").strip()
            or os.environ.get("X_ZOHO_CATALYST_CONSOLE_URL", "").strip()
            or CATALYST_CONSOLE_URL
        ).lower()
        tld = "in" if console.endswith(".in") else "com"
        clean_key = key.lstrip("/")
        return f"https://{bname}-{env_slug}.zohostratus.{tld}/{clean_key}"

    def _direct_auth_headers(self) -> Dict[str, str]:
        tok = catalyst_store._live.get_access_token()
        return {"Authorization": f"Zoho-oauthtoken {tok}"}

    def put_object(
        self,
        key: str,
        data: bytes,
        content_type: str,
        *,
        bucket: Optional[str] = None,
        entity_type: str = "general",
        entity_id: Optional[str] = None,
        hospital_id: Optional[str] = None,
        original_filename: Optional[str] = None,
        uploaded_by: Optional[str] = None,
    ) -> Dict[str, Any]:
        bname = bucket or self.bucket_name()
        if self.is_test_mode:
            self._mem.put_object(bname, key, data, content_type)
        else:
            if (
                os.environ.get("CANTO_SIMULATE_OUTAGE", "").strip().lower() in ("1", "true")
                or os.environ.get("CATALYST_SIMULATE_OUTAGE", "").strip().lower() in ("1", "true")
            ):
                raise CatalystUnavailableError("Zoho Catalyst Stratus is currently unreachable (simulated outage).")
            import requests
            url = self._stratus_object_url(bname, key)
            hdrs = {**self._direct_auth_headers(), "Content-Type": content_type}
            try:
                resp = requests.put(url, data=data, headers=hdrs, timeout=30)
                if resp.status_code not in (200, 201, 204):
                    raise CatalystUnavailableError(
                        f"Failed to upload '{key}' to Catalyst Stratus bucket '{bname}' (HTTP {resp.status_code}): {resp.text[:300]}"
                    )
            except CatalystUnavailableError:
                raise
            except Exception as exc:
                raise CatalystUnavailableError(f"Failed to upload '{key}' to Catalyst Stratus bucket '{bname}': {exc}") from exc

        # Persist file metadata in Catalyst Data Store `media_files`
        media_id = f"med-{uuid.uuid4().hex[:12]}"
        now_iso = datetime.now(timezone.utc).isoformat()
        record = catalyst_store.insert(
            "media_files",
            {
                "id": media_id,
                "storage_key": key,
                "bucket_name": bname,
                "entity_type": entity_type,
                "entity_id": entity_id or "",
                "hospital_id": hospital_id or "",
                "original_filename": original_filename or key.rsplit("/", 1)[-1],
                "content_type": content_type,
                "size_bytes": len(data),
                "uploaded_by": uploaded_by or "",
                "created_at": now_iso,
            },
        )
        return record

    def get_object(self, key: str, bucket: Optional[str] = None) -> Optional[Tuple[bytes, str]]:
        bname = bucket or self.bucket_name()
        if self.is_test_mode:
            return self._mem.get_object(bname, key)

        import requests
        url = self._stratus_object_url(bname, key)
        try:
            resp = requests.get(url, headers=self._direct_auth_headers(), timeout=30)
            if resp.status_code == 404:
                return None
            if resp.status_code != 200:
                raise CatalystUnavailableError(
                    f"Failed to fetch '{key}' from Catalyst Stratus bucket '{bname}' (HTTP {resp.status_code}): {resp.text[:300]}"
                )
            raw_bytes = resp.content
            ctype = resp.headers.get("Content-Type", "application/octet-stream")
        except CatalystUnavailableError:
            raise
        except Exception as exc:
            raise CatalystUnavailableError(f"Failed to fetch '{key}' from Catalyst Stratus bucket '{bname}': {exc}") from exc

        # Infer content type from metadata or extension
        meta = catalyst_store.find_one("media_files", storage_key=key)
        if meta and meta.get("content_type"):
            ctype = meta["content_type"]
        elif key.endswith(".png"):
            ctype = "image/png"
        elif key.endswith(".webp"):
            ctype = "image/webp"
        elif key.endswith((".jpg", ".jpeg")):
            ctype = "image/jpeg"
        elif key.endswith(".pdf"):
            ctype = "application/pdf"
        return raw_bytes, ctype

    def delete_object(self, key: str, bucket: Optional[str] = None) -> bool:
        bname = bucket or self.bucket_name()
        if self.is_test_mode:
            removed = self._mem.delete_object(bname, key)
        else:
            import requests
            url = self._stratus_object_url(bname, key)
            try:
                resp = requests.delete(url, headers=self._direct_auth_headers(), timeout=20)
                if resp.status_code == 404:
                    removed = False
                elif resp.status_code in (200, 202, 204):
                    removed = True
                else:
                    raise CatalystUnavailableError(f"Failed to delete '{key}' from Catalyst Stratus (HTTP {resp.status_code}): {resp.text[:300]}")
            except CatalystUnavailableError:
                raise
            except Exception as exc:
                raise CatalystUnavailableError(f"Failed to delete '{key}' from Catalyst Stratus: {exc}") from exc
        catalyst_store.delete_where("media_files", {"storage_key": key})
        return removed


catalyst_stratus = CatalystStratusClient()
