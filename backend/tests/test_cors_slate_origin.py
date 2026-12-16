import os
import sys
import unittest
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from fastapi.testclient import TestClient  # noqa: E402
from main import app  # noqa: E402


class TestCorsSlateOrigin(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_preflight_allows_slate_dev_origin(self):
        origin = "https://canto-health-tech-pckatzjm.onslate.in"
        resp = self.client.options(
            "/api/auth/login",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type,authorization",
            },
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.headers.get("access-control-allow-origin"), origin)
        self.assertEqual(resp.headers.get("access-control-allow-credentials"), "true")
        allow_methods = resp.headers.get("access-control-allow-methods", "")
        for m in ("POST", "GET", "PUT", "PATCH", "DELETE", "OPTIONS"):
            self.assertIn(m, allow_methods)


if __name__ == "__main__":
    unittest.main()
