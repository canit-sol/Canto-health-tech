"""
Automated tests for PNG/JPG image upload endpoint (POST /api/uploads/image)
and public delivery (GET /api/catalyst/public/flow/media/{filename})
backed strictly by Zoho Catalyst Stratus + Catalyst Data Store (`media_files`) with zero local disk files.
"""

import base64
import os
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "upload-test-master-key-min-32-chars!!")

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
for _p in (str(BACKEND_DIR), str(ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from fastapi.testclient import TestClient

from auth import create_user_session, reset_rate_limit_stores
from catalyst_store import catalyst_store
from catalyst_stratus import catalyst_stratus
from main import app

VALID_PNG_BYTES = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc```\x00\x00"
    b"\x00\x04\x00\x01\xf6\x178U\x00\x00\x00\x00IEND\xaeB`\x82"
)
VALID_JPG_BYTES = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xd9"


class TestImageUpload(unittest.TestCase):
    def setUp(self):
        os.environ["CANTO_TEST_MODE"] = "1"
        os.environ.pop("CATALYST_SIMULATE_OUTAGE", None)
        catalyst_store.reset_test_store()
        catalyst_stratus.reset_test_stratus()
        reset_rate_limit_stores()

        now_iso = datetime.now(timezone.utc).isoformat()
        for rid in ("super_admin", "hospital_admin", "branch_admin", "doctor", "patient"):
            catalyst_store.insert("roles", {"id": rid, "role_name": rid.replace("_", " ").title(), "description": rid})

        catalyst_store.insert(
            "users",
            {
                "id": "usr-up-sa",
                "role_id": "super_admin",
                "email": "up-sa@canto.test",
                "first_name": "Super",
                "last_name": "Admin",
                "phone": "+91 90000 00101",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-up-sa",
                "user_id": "usr-up-sa",
                "role_id": "super_admin",
                "granted_at": now_iso,
            },
        )
        catalyst_store.insert(
            "users",
            {
                "id": "usr-up-pat",
                "role_id": "patient",
                "email": "up-pat@canto.test",
                "first_name": "Patient",
                "last_name": "User",
                "phone": "+91 90000 00102",
                "is_active": True,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {
                "id": "ur-up-pat",
                "user_id": "usr-up-pat",
                "role_id": "patient",
                "granted_at": now_iso,
            },
        )

        self.sa_token = create_user_session("usr-up-sa")
        self.pat_token = create_user_session("usr-up-pat")
        self.client = TestClient(app)

    def test_01_auth_and_role_guards(self):
        b64_png = "data:image/png;base64," + base64.b64encode(VALID_PNG_BYTES).decode()
        res_unauth = self.client.post("/api/uploads/image", json={"filename": "logo.png", "data": b64_png})
        self.assertEqual(res_unauth.status_code, 401)

        res_pat = self.client.post(
            "/api/uploads/image",
            headers={"Authorization": f"Bearer {self.pat_token}"},
            json={"filename": "logo.png", "data": b64_png},
        )
        self.assertEqual(res_pat.status_code, 403)

    def test_02_rejects_non_png_or_jpg_files(self):
        fake_svg = "data:image/png;base64," + base64.b64encode(b"<svg></svg>").decode()
        res_spoof = self.client.post(
            "/api/uploads/image",
            headers={"Authorization": f"Bearer {self.sa_token}"},
            json={"filename": "spoof.png", "data": fake_svg},
        )
        self.assertEqual(res_spoof.status_code, 400)

        res_ext = self.client.post(
            "/api/uploads/image",
            headers={"Authorization": f"Bearer {self.sa_token}"},
            json={"filename": "anim.gif", "data": base64.b64encode(VALID_PNG_BYTES).decode()},
        )
        self.assertEqual(res_ext.status_code, 400)

    def test_03_upload_and_serve_png_and_jpg(self):
        local_uploads_dir = BACKEND_DIR / "uploads"
        existed_before = local_uploads_dir.exists()

        b64_png = "data:image/png;base64," + base64.b64encode(VALID_PNG_BYTES).decode()
        res_png = self.client.post(
            "/api/uploads/image",
            headers={"Authorization": f"Bearer {self.sa_token}"},
            json={"filename": "hospital-logo.png", "data": b64_png},
        )
        self.assertEqual(res_png.status_code, 200, res_png.text)
        png_body = res_png.json()
        png_url = png_body["url"]
        self.assertEqual(png_body["storage_provider"], "zoho_catalyst_stratus")
        self.assertTrue(png_url.startswith("/api/catalyst/public/flow/media/img-"))
        self.assertTrue(png_url.endswith(".png"))

        # Verify Stratus object + Catalyst Data Store `media_files` metadata
        png_key = png_body["storage_key"]
        self.assertEqual(catalyst_stratus.get_object(png_key), (VALID_PNG_BYTES, "image/png"))
        png_meta = catalyst_store.find_one("media_files", storage_key=png_key)
        self.assertIsNotNone(png_meta)
        self.assertEqual(png_meta["content_type"], "image/png")
        self.assertEqual(png_meta["size_bytes"], len(VALID_PNG_BYTES))
        self.assertEqual(png_meta["original_filename"], "hospital-logo.png")

        fetched_png = self.client.get(png_url)
        self.assertEqual(fetched_png.status_code, 200)
        self.assertEqual(fetched_png.headers["content-type"], "image/png")
        self.assertEqual(fetched_png.headers.get("x-storage-provider"), "zoho-catalyst-stratus")
        self.assertEqual(fetched_png.content, VALID_PNG_BYTES)

        b64_jpg = "data:image/jpeg;base64," + base64.b64encode(VALID_JPG_BYTES).decode()
        res_jpg = self.client.post(
            "/api/uploads/image",
            headers={"Authorization": f"Bearer {self.sa_token}"},
            json={"filename": "doctor.JPG", "data": b64_jpg},
        )
        self.assertEqual(res_jpg.status_code, 200, res_jpg.text)
        jpg_body = res_jpg.json()
        jpg_url = jpg_body["url"]
        self.assertEqual(jpg_body["storage_provider"], "zoho_catalyst_stratus")
        self.assertTrue(jpg_url.endswith(".jpg"))

        # Verify Stratus object + Catalyst Data Store `media_files` metadata for JPG
        jpg_key = jpg_body["storage_key"]
        self.assertEqual(catalyst_stratus.get_object(jpg_key), (VALID_JPG_BYTES, "image/jpeg"))
        jpg_meta = catalyst_store.find_one("media_files", storage_key=jpg_key)
        self.assertIsNotNone(jpg_meta)
        self.assertEqual(jpg_meta["content_type"], "image/jpeg")
        self.assertEqual(jpg_meta["size_bytes"], len(VALID_JPG_BYTES))
        self.assertEqual(jpg_meta["original_filename"], "doctor.JPG")

        fetched_jpg = self.client.get(jpg_url)
        self.assertEqual(fetched_jpg.status_code, 200)
        self.assertEqual(fetched_jpg.headers["content-type"], "image/jpeg")
        self.assertEqual(fetched_jpg.headers.get("x-storage-provider"), "zoho-catalyst-stratus")
        self.assertEqual(fetched_jpg.content, VALID_JPG_BYTES)

        # Zero local disk upload files created
        if not existed_before:
            self.assertFalse(local_uploads_dir.exists())
        else:
            self.assertFalse((local_uploads_dir / png_body["filename"]).exists())
            self.assertFalse((local_uploads_dir / jpg_body["filename"]).exists())

        # Traversal/unknown filenames rejected safely
        res_bad = self.client.get("/api/catalyst/public/flow/media/..secret.png")
        self.assertEqual(res_bad.status_code, 404)


if __name__ == "__main__":
    unittest.main()
