import os
import sys
import unittest
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
os.environ["CANTO_ALLOWED_ORIGINS"] = "https://canto-health-tech-pckatzjm.onslate.in/"
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from fastapi.testclient import TestClient  # noqa: E402
from config import CORS_ORIGINS, parse_allowed_origins  # noqa: E402
from main import app  # noqa: E402


class TestCorsSlateOrigin(unittest.TestCase):
    def setUp(self):
        self.origin = "https://canto-health-tech-pckatzjm.onslate.in"
        self._added_origin = False
        if self.origin not in CORS_ORIGINS:
            CORS_ORIGINS.append(self.origin)
            self._added_origin = True
        self.client = TestClient(app)

    def tearDown(self):
        if self._added_origin and self.origin in CORS_ORIGINS:
            CORS_ORIGINS.remove(self.origin)

    def test_parse_allowed_origins_normalizes_and_rejects_wildcard(self):
        parsed = parse_allowed_origins(
            "https://canto-health-tech-pckatzjm.onslate.in/, *, https://app.cantohealth.io/",
            include_local_defaults=True,
        )
        self.assertIn("http://localhost:5173", parsed)
        self.assertIn("https://canto-health-tech-pckatzjm.onslate.in", parsed)
        self.assertIn("https://app.cantohealth.io", parsed)
        self.assertNotIn("*", parsed)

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

    def test_error_responses_carry_cors_headers(self):
        origin = "https://canto-health-tech-pckatzjm.onslate.in"
        resp_401 = self.client.get("/api/auth/me", headers={"Origin": origin})
        self.assertEqual(resp_401.status_code, 401)
        self.assertEqual(resp_401.headers.get("access-control-allow-origin"), origin)
        self.assertEqual(resp_401.headers.get("access-control-allow-credentials"), "true")


if __name__ == "__main__":
    unittest.main()
