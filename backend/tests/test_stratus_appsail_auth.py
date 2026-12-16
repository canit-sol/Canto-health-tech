import os
import sys
import time
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

os.environ["CANTO_TEST_MODE"] = "1"
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from catalyst_store import CatalystUnavailableError, catalyst_store  # noqa: E402
from catalyst_stratus import CatalystStratusClient  # noqa: E402


class TestStratusAppSailAuth(unittest.TestCase):
    def setUp(self):
        catalyst_store.reset_test_store()
        self.client = CatalystStratusClient()

    def test_01_live_put_get_delete_uses_signed_stratus_and_baas_headers(self):
        future_expiry = int(time.time() * 1000) + 3_600_000
        sig_resp = MagicMock(
            status_code=200,
            json=lambda: {"data": {"signature": "sig=abc123&exp=999", "expiry_time": future_expiry}},
        )
        del_resp = MagicMock(status_code=200, text='{"status":"success"}')

        put_resp = MagicMock(status_code=200, text="OK")
        get_resp = MagicMock(
            status_code=200,
            content=b"\x89PNG\r\n\x1a\nfake",
            headers={"Content-Type": "image/png"},
        )

        with patch.object(CatalystStratusClient, "is_test_mode", new_callable=lambda: property(lambda _s: False)), \
             patch.object(catalyst_store._live, "_project_id", return_value="10290800000021001"), \
             patch.object(catalyst_store._live, "_request", side_effect=[sig_resp, del_resp]) as mock_baas, \
             patch("requests.put", return_value=put_resp) as mock_put, \
             patch("requests.get", return_value=get_resp) as mock_get:
            rec = self.client.put_object(
                "hospitals/test-logo.png",
                b"\x89PNG\r\n\x1a\nfake",
                "image/png",
                bucket="canto-public-dev",
                entity_type="hospitals",
                entity_id="hosp-1",
            )
            self.assertEqual(rec["storage_key"], "hospitals/test-logo.png")
            self.assertEqual(rec["bucket_name"], "canto-public-dev")

            # Signature endpoint called via verified BaaS client
            mock_baas.assert_any_call(
                "POST",
                "/baas/v1/project/10290800000021001/bucket/signature",
                params={"bucket_name": "canto-public-dev"},
            )
            put_url = mock_put.call_args.args[0]
            self.assertIn("/_signed/hospitals/test-logo.png", put_url)
            self.assertEqual(mock_put.call_args.kwargs["params"], {"sig": ["abc123"], "exp": ["999"]})

            # Subsequent get reuses cached signature (no extra signature call)
            fetched = self.client.get_object("hospitals/test-logo.png", bucket="canto-public-dev")
            self.assertIsNotNone(fetched)
            self.assertEqual(fetched[0], b"\x89PNG\r\n\x1a\nfake")
            self.assertEqual(fetched[1], "image/png")
            self.assertEqual(mock_get.call_args.kwargs["params"], {"sig": ["abc123"], "exp": ["999"]})

            # Delete calls BaaS admin bulk-object delete endpoint
            removed = self.client.delete_object("hospitals/test-logo.png", bucket="canto-public-dev")
            self.assertTrue(removed)
            mock_baas.assert_any_call(
                "PUT",
                "/baas/v1/project/10290800000021001/bucket/object",
                params={"bucket_name": "canto-public-dev"},
                json={"objects": [{"key": "hospitals/test-logo.png", "version_id": None}], "ttl_in_seconds": None},
            )

    def test_02_put_retries_once_on_401_and_fails_loudly_with_503_error(self):
        future_expiry = int(time.time() * 1000) + 3_600_000
        sig1 = MagicMock(status_code=200, json=lambda: {"data": {"signature": "sig=old", "expiry_time": future_expiry}})
        sig2 = MagicMock(status_code=200, json=lambda: {"data": {"signature": "sig=new", "expiry_time": future_expiry}})
        unauth = MagicMock(status_code=401, text="unauthorized")

        with patch.object(CatalystStratusClient, "is_test_mode", new_callable=lambda: property(lambda _s: False)), \
             patch.object(catalyst_store._live, "_project_id", return_value="10290800000021001"), \
             patch.object(catalyst_store._live, "_request", side_effect=[sig1, sig2]), \
             patch("requests.put", side_effect=[unauth, unauth]) as mock_put:
            with self.assertRaises(CatalystUnavailableError):
                self.client.put_object("hospitals/fail.png", b"123", "image/png", bucket="canto-public-dev")
            self.assertEqual(mock_put.call_count, 2)


if __name__ == "__main__":
    unittest.main()
