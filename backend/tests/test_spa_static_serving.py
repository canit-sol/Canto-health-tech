import os
import sys
import unittest
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
for _p in (str(BACKEND_DIR), str(ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from fastapi.testclient import TestClient  # noqa: E402
import main as main_mod  # noqa: E402


class TestSpaStaticServing(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(main_mod.app)
        cls.dist_dir = main_mod._DIST_DIR
        assert cls.dist_dir is not None and (cls.dist_dir / "index.html").is_file(), (
            "dist/index.html must exist before running SPA static serving tests (run npm run build)."
        )
        assets_dir = cls.dist_dir / "assets"
        asset_files = [p.name for p in assets_dir.iterdir() if p.is_file() and not p.name.endswith(".map")]
        assert asset_files, "Expected at least one built asset in dist/assets/"
        cls.sample_asset = asset_files[0]

    def test_root_and_login_return_index_with_no_cache(self):
        for path in ("/", "/login"):
            resp = self.client.get(path)
            self.assertEqual(resp.status_code, 200, path)
            self.assertIn("text/html", resp.headers.get("content-type", ""))
            self.assertIn("no-cache", resp.headers.get("cache-control", ""))
            self.assertIn("<div id=\"root\"", resp.text)

    def test_spa_deep_links_return_index_html(self):
        for path in ("/rps", "/rps/dr-x/book", "/admin/hospital/rps", "/set-password?token=abc"):
            resp = self.client.get(path)
            self.assertEqual(resp.status_code, 200, path)
            self.assertIn("text/html", resp.headers.get("content-type", ""))
            self.assertIn("<div id=\"root\"", resp.text)

    def test_unknown_api_path_returns_json_404_never_index(self):
        resp = self.client.get("/api/does-not-exist")
        self.assertEqual(resp.status_code, 404)
        self.assertIn("application/json", resp.headers.get("content-type", ""))
        self.assertEqual(resp.json().get("detail"), "API endpoint not found.")

    def test_assets_served_with_long_immutable_cache(self):
        resp = self.client.get(f"/assets/{self.sample_asset}")
        self.assertEqual(resp.status_code, 200)
        cc = resp.headers.get("cache-control", "")
        self.assertIn("max-age=31536000", cc)
        self.assertIn("immutable", cc)

    def test_blocks_source_maps_env_and_backend_files(self):
        r_map = self.client.get("/assets/index.js.map")
        self.assertEqual(r_map.status_code, 404)

        for secret_path in ("/.env", "/main.py", "/config.py", "/../backend/.env"):
            r = self.client.get(secret_path)
            # Either 404 or SPA index.html; must never leak file contents
            self.assertNotIn("CANTO_MASTER_KEY", r.text)
            self.assertNotIn("FastAPI", r.text)


if __name__ == "__main__":
    unittest.main()
