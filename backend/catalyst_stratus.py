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
            stratus_bucket, bname = self._get_live_bucket(bname)
            try:
                stream = io.BufferedReader(io.BytesIO(data))
                stratus_bucket.put_object(key, stream, {"content_type": content_type})
            except TypeError:
                try:
                    stream = io.BufferedReader(io.BytesIO(data))
                    stratus_bucket.put_object(key, stream)
                except Exception as exc:
                    raise CatalystUnavailableError(f"Failed to upload '{key}' to Catalyst Stratus bucket '{bname}': {exc}") from exc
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

        stratus_bucket, bname = self._get_live_bucket(bname)
        try:
            res = stratus_bucket.get_object(key)
        except Exception as exc:
            msg = str(exc).lower()
            if "404" in msg or "not found" in msg or "no such key" in msg or "does not exist" in msg:
                return None
            raise CatalystUnavailableError(f"Failed to fetch '{key}' from Catalyst Stratus bucket '{bname}': {exc}") from exc

        # zcatalyst_sdk get_object may return bytes, a stream/Response, or dict
        raw_bytes: bytes
        ctype = "application/octet-stream"
        if isinstance(res, bytes):
            raw_bytes = res
        elif hasattr(res, "content"):
            raw_bytes = res.content
            ctype = getattr(res, "headers", {}).get("Content-Type", ctype)
        elif hasattr(res, "read"):
            raw_bytes = res.read()
        elif isinstance(res, dict) and "body" in res:
            body = res["body"]
            raw_bytes = body.read() if hasattr(body, "read") else bytes(body)
        else:
            raise CatalystUnavailableError(f"Unexpected Stratus get_object response type: {type(res)}")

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
            stratus_bucket, bname = self._get_live_bucket(bname)
            try:
                stratus_bucket.delete_object(key)
                removed = True
            except Exception as exc:
                msg = str(exc).lower()
                if "404" in msg or "not found" in msg:
                    removed = False
                else:
                    raise CatalystUnavailableError(f"Failed to delete '{key}' from Catalyst Stratus: {exc}") from exc
        catalyst_store.delete_where("media_files", {"storage_key": key})
        return removed


catalyst_stratus = CatalystStratusClient()
