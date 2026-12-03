"""
Automated tests for PNG/JPG image upload endpoint (POST /api/uploads/image)
and public delivery (GET /api/catalyst/public/flow/media/{filename}).
"""

import base64
import os
import shutil
import unittest
from datetime import datetime, timezone
from pathlib import Path
from fastapi.testclient import TestClient

TEST_DB_PATH = Path(__file__).resolve().parent / "test_uploads.db"
TEST_UPLOADS_DIR = Path(__file__).resolve().parent / "tmp_test_uploads"
os.environ.setdefault("CANTO_MASTER_KEY", "upload-test-master-key-min-32-chars!!")

from backend.main import app
from backend.database import get_db, init_db
from backend.auth import create_user_session

VALID_PNG_BYTES = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc```\x00\x00"
    b"\x00\x04\x00\x01\xf6\x178U\x00\x00\x00\x00IEND\xaeB`\x82"
)
VALID_JPG_BYTES = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xd9"


class TestImageUpload(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._prev_db_path = os.environ.get("CANTO_DB_PATH")
        cls._prev_uploads_dir = os.environ.get("CANTO_UPLOADS_DIR")
        os.environ["CANTO_DB_PATH"] = str(TEST_DB_PATH)
        os.environ["CANTO_UPLOADS_DIR"] = str(TEST_UPLOADS_DIR)

        for p in [TEST_DB_PATH, Path(str(TEST_DB_PATH) + "-wal"), Path(str(TEST_DB_PATH) + "-shm")]:
            if p.exists():
                p.unlink()
        if TEST_UPLOADS_DIR.exists():
            shutil.rmtree(TEST_UPLOADS_DIR)

        init_db()
        cls.client = TestClient(app)

        now_iso = datetime.now(timezone.utc).isoformat()
        with get_db(immediate=True) as conn:
            conn.execute(
                """
                INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at)
                VALUES ('usr-up-sa', 'up-sa@canto.test', 'Super', 'Admin', '+91 90000 00101', ?, ?)
                """,
                (now_iso, now_iso),
            )
            conn.execute(
                """
                INSERT INTO user_roles (id, user_id, role_id, granted_at)
                VALUES ('ur-up-sa', 'usr-up-sa', 'super_admin', ?)
                """,
                (now_iso,),
            )
            conn.execute(
                """
                INSERT INTO profiles (id, email, first_name, last_name, phone, created_at, updated_at)
                VALUES ('usr-up-pat', 'up-pat@canto.test', 'Patient', 'User', '+91 90000 00102', ?, ?)
                """,
                (now_iso, now_iso),
            )
            conn.execute(
                """
                INSERT INTO user_roles (id, user_id, role_id, granted_at)
                VALUES ('ur-up-pat', 'usr-up-pat', 'patient', ?)
                """,
                (now_iso,),
            )

        cls.sa_token = create_user_session("usr-up-sa")
        cls.pat_token = create_user_session("usr-up-pat")

    @classmethod
    def tearDownClass(cls):
        if cls._prev_db_path is None:
            os.environ.pop("CANTO_DB_PATH", None)
        else:
            os.environ["CANTO_DB_PATH"] = cls._prev_db_path

        if cls._prev_uploads_dir is None:
            os.environ.pop("CANTO_UPLOADS_DIR", None)
        else:
            os.environ["CANTO_UPLOADS_DIR"] = cls._prev_uploads_dir

        for p in [TEST_DB_PATH, Path(str(TEST_DB_PATH) + "-wal"), Path(str(TEST_DB_PATH) + "-shm")]:
            if p.exists():
                try:
                    p.unlink()
                except Exception:
                    pass
        if TEST_UPLOADS_DIR.exists():
            shutil.rmtree(TEST_UPLOADS_DIR, ignore_errors=True)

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
        b64_png = "data:image/png;base64," + base64.b64encode(VALID_PNG_BYTES).decode()
        res_png = self.client.post(
            "/api/uploads/image",
            headers={"Authorization": f"Bearer {self.sa_token}"},
            json={"filename": "hospital-logo.png", "data": b64_png},
        )
        self.assertEqual(res_png.status_code, 200, res_png.text)
        png_url = res_png.json()["url"]
        self.assertTrue(png_url.startswith("/api/catalyst/public/flow/media/img-"))
        self.assertTrue(png_url.endswith(".png"))

        fetched_png = self.client.get(png_url)
        self.assertEqual(fetched_png.status_code, 200)
        self.assertEqual(fetched_png.headers["content-type"], "image/png")
        self.assertEqual(fetched_png.content, VALID_PNG_BYTES)

        b64_jpg = "data:image/jpeg;base64," + base64.b64encode(VALID_JPG_BYTES).decode()
        res_jpg = self.client.post(
            "/api/uploads/image",
            headers={"Authorization": f"Bearer {self.sa_token}"},
            json={"filename": "doctor.JPG", "data": b64_jpg},
        )
        self.assertEqual(res_jpg.status_code, 200, res_jpg.text)
        jpg_url = res_jpg.json()["url"]
        self.assertTrue(jpg_url.endswith(".jpg"))

        fetched_jpg = self.client.get(jpg_url)
        self.assertEqual(fetched_jpg.status_code, 200)
        self.assertEqual(fetched_jpg.headers["content-type"], "image/jpeg")
        self.assertEqual(fetched_jpg.content, VALID_JPG_BYTES)

        # Traversal/unknown filenames rejected safely
        res_bad = self.client.get("/api/catalyst/public/flow/media/..secret.png")
        self.assertEqual(res_bad.status_code, 404)
