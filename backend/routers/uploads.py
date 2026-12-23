"""
CANTO Health Tech — Zoho Catalyst Stratus Media & Document Upload Router
100% backed by Zoho Catalyst Stratus + Catalyst Data Store (`media_files`, `patient_documents`).
Zero local filesystem storage — uploaded files survive AppSail restarts cleanly.
"""

import base64
import binascii
import io
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Response, status
from pydantic import BaseModel, Field

from auth import get_current_user_optional
from catalyst_auth import get_current_doctor_or_admin
from catalyst_store import catalyst_store
from catalyst_stratus import catalyst_stratus

router = APIRouter(tags=["Uploads & Stratus Media"])

MAX_IMAGE_BYTES = 2 * 1024 * 1024  # 2 MB
MAX_DOCUMENT_BYTES = 5 * 1024 * 1024  # 5 MB for patient documents (PDF/PNG/JPG)
SAFE_MEDIA_NAME_RE = re.compile(r"^img-[a-f0-9]{16}\.(png|jpg|webp)$")
SAFE_OBJECT_KEY_RE = re.compile(r"^(hospitals|branches|doctors|patients|media)/[a-zA-Z0-9._/-]{4,180}$")
ALLOWED_IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}
ALLOWED_DOC_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg", ".webp"}
ALLOWED_PREFIXES = {
    "hospital": "hospitals",
    "hospitals": "hospitals",
    "logo": "hospitals",
    "banner": "hospitals",
    "hero": "hospitals",
    "branch": "branches",
    "branches": "branches",
    "doctor": "doctors",
    "doctors": "doctors",
    "avatar": "doctors",
    "patient": "patients",
    "patients": "patients",
    "document": "patients",
}


def require_image_uploader(authorization: Optional[str] = Header(None)):
    """Allows authenticated admins (super/hospital/branch) or doctors."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required to upload images.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user = get_current_user_optional(authorization)
    if user is not None:
        if user.is_super_admin or user.is_hospital_admin or user.is_branch_admin or user.is_doctor:
            return user
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only hospital administrators or clinicians may upload images.",
        )

    cat_ctx = get_current_doctor_or_admin(authorization)
    role = getattr(cat_ctx, "role", None)
    if role in ("super_admin", "primary_admin", "hospital_admin", "branch_admin", "staff"):
        return cat_ctx
    roles = getattr(cat_ctx, "roles", [])
    if any(getattr(r, "role_id", None) in ("super_admin", "hospital_admin", "branch_admin", "doctor") for r in roles):
        return cat_ctx

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Only hospital administrators or clinicians may upload images.",
    )


def _detect_media_signature(raw: bytes, allow_pdf: bool = False) -> Optional[tuple[str, str]]:
    """Checks binary file signatures (magic bytes) to verify authentic PNG, JPEG, WebP, or PDF files."""
    if len(raw) >= 8 and raw[:8] == b"\x89PNG\r\n\x1a\n":
        return ".png", "image/png"
    if len(raw) >= 3 and raw[:3] == b"\xff\xd8\xff":
        return ".jpg", "image/jpeg"
    if len(raw) >= 12 and raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return ".webp", "image/webp"
    if allow_pdf and len(raw) >= 5 and raw[:5] == b"%PDF-":
        return ".pdf", "application/pdf"
    return None


class ImageUploadRequest(BaseModel):
    filename: str = Field(..., min_length=1, max_length=255)
    data: str = Field(..., min_length=8)
    category: Optional[str] = Field(None, description="hospitals | branches | doctors | patients")
    entity_id: Optional[str] = None
    hospital_id: Optional[str] = None


class PatientDocumentUploadRequest(BaseModel):
    patient_id: str = Field(..., min_length=1)
    consultation_id: Optional[str] = None
    hospital_id: Optional[str] = None
    document_type: str = Field("medical_record", max_length=30)
    filename: str = Field(..., min_length=1, max_length=255)
    data: str = Field(..., min_length=8)


def _decode_base64_payload(data_str: str, max_bytes: int, allow_pdf: bool = False) -> bytes:
    raw_b64 = data_str.strip()
    if raw_b64.startswith("data:"):
        header, _, b64_part = raw_b64.partition(",")
        low_h = header.lower()
        allowed_headers = (
            "data:image/png;base64",
            "data:image/jpeg;base64",
            "data:image/jpg;base64",
            "data:image/webp;base64",
        ) + (("data:application/pdf;base64",) if allow_pdf else ())
        if not b64_part or not any(low_h.startswith(p) for p in allowed_headers):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Unsupported file format." if allow_pdf else "Only PNG, JPG, and WebP image files are allowed.",
            )
        raw_b64 = b64_part

    if len(raw_b64) > (max_bytes * 2):
        raise HTTPException(
            status_code=413,
            detail=f"File exceeds the {max_bytes // (1024 * 1024)} MB maximum size.",
        )

    try:
        raw_bytes = base64.b64decode(raw_b64, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid file encoding.")

    if len(raw_bytes) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="File is empty.")
    if len(raw_bytes) > max_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"File exceeds the {max_bytes // (1024 * 1024)} MB maximum size.",
        )
    return raw_bytes


@router.post("/api/uploads/image")
def upload_image(
    req: ImageUploadRequest,
    uploader=Depends(require_image_uploader),
):
    """Validates and stores a PNG, JPG, or WebP image directly in Zoho Catalyst Stratus."""
    ext_hint = Path(req.filename.strip()).suffix.lower()
    if ext_hint and ext_hint not in ALLOWED_IMAGE_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only PNG, JPG, and WebP image files are allowed.",
        )

    raw_bytes = _decode_base64_payload(req.data, MAX_IMAGE_BYTES, allow_pdf=False)
    detected = _detect_media_signature(raw_bytes, allow_pdf=False)
    if not detected:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid file content. Please upload a valid PNG, JPG, or WebP image.",
        )

    canonical_ext, media_type = detected
    cat_clean = (req.category or "hospitals").strip().lower()
    if cat_clean in ("hero", "banner"):
        try:
            from PIL import Image, ImageOps

            img = Image.open(io.BytesIO(raw_bytes))
            img = ImageOps.exif_transpose(img)
            if img.width > 1920:
                new_height = max(1, int(img.height * (1920.0 / img.width)))
                img = img.resize((1920, new_height), Image.Resampling.LANCZOS)
            if img.mode not in ("RGB", "RGBA"):
                img = img.convert("RGBA" if "A" in img.getbands() else "RGB")
            buf = io.BytesIO()
            img.save(buf, format="WEBP", quality=85, method=4)
            if buf.tell() > MAX_IMAGE_BYTES:
                buf = io.BytesIO()
                img.save(buf, format="WEBP", quality=70, method=4)
            if buf.tell() <= MAX_IMAGE_BYTES:
                raw_bytes = buf.getvalue()
                canonical_ext = ".webp"
                media_type = "image/webp"
        except ImportError:
            pass
    stored_name = f"img-{uuid.uuid4().hex[:16]}{canonical_ext}"
    prefix = ALLOWED_PREFIXES.get(cat_clean, "hospitals")
    storage_key = f"{prefix}/{stored_name}"

    uploader_id = getattr(uploader, "user_id", None) or str(getattr(uploader, "user_rowid", ""))
    meta = catalyst_stratus.put_object(
        key=storage_key,
        data=raw_bytes,
        content_type=media_type,
        entity_type=prefix,
        entity_id=req.entity_id,
        hospital_id=req.hospital_id,
        original_filename=req.filename.strip(),
        uploaded_by=uploader_id,
    )

    return {
        "success": True,
        "id": meta.get("id"),
        "url": f"/api/catalyst/public/flow/media/{stored_name}",
        "storage_key": storage_key,
        "bucket": meta.get("bucket_name") or catalyst_stratus.bucket_name(),
        "storage_provider": "zoho_catalyst_stratus",
        "filename": stored_name,
        "content_type": media_type,
        "size_bytes": len(raw_bytes),
    }


@router.post("/api/uploads/document")
def upload_patient_document(
    req: PatientDocumentUploadRequest,
    uploader=Depends(require_image_uploader),
):
    """Stores a patient medical document/attachment in Catalyst Stratus + `patient_documents`."""
    ext_hint = Path(req.filename.strip()).suffix.lower()
    if ext_hint and ext_hint not in ALLOWED_DOC_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only PDF, PNG, JPG, and WebP documents are allowed.",
        )

    raw_bytes = _decode_base64_payload(req.data, MAX_DOCUMENT_BYTES, allow_pdf=True)
    detected = _detect_media_signature(raw_bytes, allow_pdf=True)
    if not detected:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid file signature. Upload a valid PDF, PNG, JPG, or WebP file.",
        )

    canonical_ext, media_type = detected
    stored_name = f"doc-{uuid.uuid4().hex[:16]}{canonical_ext}"
    storage_key = f"patients/{req.patient_id}/{stored_name}"
    uploader_id = getattr(uploader, "user_id", None) or str(getattr(uploader, "user_rowid", "")) or "system"

    meta = catalyst_stratus.put_object(
        key=storage_key,
        data=raw_bytes,
        content_type=media_type,
        bucket=catalyst_stratus.patient_bucket_name(),
        entity_type="patients",
        entity_id=req.patient_id,
        hospital_id=req.hospital_id,
        original_filename=req.filename.strip(),
        uploaded_by=uploader_id,
    )

    doc_id = f"pdoc-{uuid.uuid4().hex[:12]}"
    now_iso = datetime.now(timezone.utc).isoformat()
    catalyst_store.insert(
        "patient_documents",
        {
            "id": doc_id,
            "patient_id": req.patient_id,
            "consultation_id": req.consultation_id or "",
            "hospital_id": req.hospital_id or "",
            "document_type": req.document_type,
            "file_name": req.filename.strip(),
            "storage_path": storage_key,
            "storage_key": storage_key,
            "bucket_name": meta.get("bucket_name") or catalyst_stratus.patient_bucket_name(),
            "file_size_bytes": len(raw_bytes),
            "mime_type": media_type,
            "uploaded_by": uploader_id,
            "created_at": now_iso,
        },
    )

    return {
        "success": True,
        "document_id": doc_id,
        "storage_key": storage_key,
        "bucket": meta.get("bucket_name") or catalyst_stratus.patient_bucket_name(),
        "storage_provider": "zoho_catalyst_stratus",
        "content_type": media_type,
        "size_bytes": len(raw_bytes),
    }


@router.get("/api/catalyst/public/flow/media/{filename}")
def get_uploaded_media(filename: str):
    """Streams validated uploaded images directly from Zoho Catalyst Stratus."""
    if not SAFE_MEDIA_NAME_RE.match(filename):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image not found.")

    # Resolve exact storage_key from Catalyst Data Store `media_files`
    storage_key = None
    bucket_name = None
    for mf in catalyst_store.list_all("media_files"):
        sk = mf.get("storage_key") or ""
        if sk.endswith(f"/{filename}") or sk == filename:
            storage_key = sk
            bucket_name = mf.get("bucket_name")
            break

    candidate_keys = [storage_key] if storage_key else [f"hospitals/{filename}", f"branches/{filename}", f"doctors/{filename}"]
    obj = None
    for k in candidate_keys:
        if not k:
            continue
        obj = catalyst_stratus.get_object(k, bucket=bucket_name)
        if obj is not None:
            break

    if obj is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image not found.")

    raw_bytes, media_type = obj
    return Response(
        content=raw_bytes,
        media_type=media_type,
        headers={
            "Cache-Control": "public, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
            "X-Storage-Provider": "zoho-catalyst-stratus",
        },
    )


@router.delete("/api/uploads/media/{filename}")
def delete_uploaded_media(
    filename: str,
    _uploader=Depends(require_image_uploader),
):
    """Deletes an uploaded image from Catalyst Stratus and its metadata row from Catalyst Data Store."""
    if not SAFE_MEDIA_NAME_RE.match(filename):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image not found.")

    target_key = None
    target_bucket = None
    for mf in catalyst_store.list_all("media_files"):
        sk = mf.get("storage_key") or ""
        if sk.endswith(f"/{filename}") or sk == filename:
            target_key = sk
            target_bucket = mf.get("bucket_name")
            break
    if not target_key:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image not found.")

    catalyst_stratus.delete_object(target_key, bucket=target_bucket)
    return {"success": True, "deleted": filename, "storage_key": target_key}


@router.get("/api/uploads/document/{doc_id}/signed-url")
def get_patient_document_signed_url(
    doc_id: str,
    authorization: Optional[str] = Header(None),
):
    """
    Returns a short-lived (5-minute) HMAC-signed download URL for a private patient document
    in `canto-patient-dev`, strictly enforcing tenant & role authorization.
    """
    from auth_utils import create_signed_token
    from config import get_master_key

    user = get_current_user_optional(authorization)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    doc = catalyst_store.find_one("patient_documents", id=doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")

    doc_hosp_id = doc.get("hospital_id") or ""
    doc_patient_id = doc.get("patient_id") or ""
    if not user.is_super_admin:
        if user.is_hospital_admin and doc_hosp_id and doc_hosp_id in user.hospital_ids:
            pass
        elif user.is_doctor and doc_hosp_id and doc_hosp_id in user.doctor_hospital_ids:
            pass
        elif user.is_patient and doc_patient_id == user.user_id:
            pass
        else:
            raise HTTPException(status_code=403, detail="Forbidden: Cannot access this patient document.")

    token = create_signed_token(
        {
            "doc_id": doc_id,
            "storage_key": doc.get("storage_key") or doc.get("storage_path"),
            "bucket": doc.get("bucket_name") or catalyst_stratus.patient_bucket_name(),
            "sub": user.user_id,
        },
        get_master_key(),
        expires_in_seconds=300,
    )
    return {
        "success": True,
        "document_id": doc_id,
        "expires_in_seconds": 300,
        "signed_url": f"/api/uploads/document/download?token={token}",
    }


@router.get("/api/uploads/document/download")
def download_patient_document_signed(token: Optional[str] = None):
    """Streams a private patient document from Stratus after verifying the short-lived signed token."""
    from auth_utils import verify_signed_token
    from config import get_master_key

    if not token or not token.strip():
        raise HTTPException(status_code=401, detail="Invalid or expired document download link.")
    payload = verify_signed_token(token.strip(), get_master_key())
    if not payload or not payload.get("storage_key"):
        raise HTTPException(status_code=401, detail="Invalid or expired document download link.")

    obj = catalyst_stratus.get_object(
        payload["storage_key"],
        bucket=payload.get("bucket") or catalyst_stratus.patient_bucket_name(),
    )
    if obj is None:
        raise HTTPException(status_code=404, detail="Document not found.")

    raw_bytes, media_type = obj
    return Response(
        content=raw_bytes,
        media_type=media_type,
        headers={
            "Cache-Control": "private, no-store, max-age=0",
            "X-Content-Type-Options": "nosniff",
            "X-Robots-Tag": "noindex, nofollow",
            "X-Storage-Provider": "zoho-catalyst-stratus",
        },
    )
