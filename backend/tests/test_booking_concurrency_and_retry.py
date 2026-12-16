import os
import sys
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch

os.environ["CANTO_TEST_MODE"] = "1"
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from fastapi.testclient import TestClient  # noqa: E402
from main import app  # noqa: E402
from catalyst_store import LiveCatalystTransport, catalyst_store  # noqa: E402


class TestBookingConcurrencyAndRetry(unittest.TestCase):
    def setUp(self):
        catalyst_store.reset_test_store()
        self.client = TestClient(app)

        catalyst_store.insert("users", {
            "id": "u-pat-conc",
            "email": "pat-conc@test.invalid",
            "first_name": "Pat",
            "last_name": "Conc",
            "role_id": "patient",
            "is_active": True,
        })
        catalyst_store.insert("user_roles", {"id": "ur-pat-conc", "user_id": "u-pat-conc", "role_id": "patient"})
        catalyst_store.insert("user_sessions", {
            "token": "tok-pat-conc",
            "user_id": "u-pat-conc",
            "expires_at": (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat(),
        })
        catalyst_store.insert("hospitals", {"id": "hosp-c", "name": "Conc Hosp", "slug": "conc-hosp", "is_active": True, "is_published": True, "status": "active"})
        catalyst_store.insert("branches", {"id": "br-c", "hospital_id": "hosp-c", "name": "Main", "slug": "main", "is_active": True})
        catalyst_store.insert("users", {"id": "doc-c", "email": "doc-c@test.invalid", "first_name": "Doc", "last_name": "C", "role_id": "doctor", "is_active": True})
        catalyst_store.insert("doctors", {"id": "doc-c", "hospital_id": "hosp-c", "medical_license_number": "MC-1"})
        catalyst_store.insert("doctor_assignments", {"id": "asg-c", "doctor_id": "doc-c", "branch_id": "br-c", "is_active": True})
        catalyst_store.insert("appointment_slots", {
            "id": "slot-conc-1",
            "doctor_assignment_id": "asg-c",
            "slot_date": "2026-12-20",
            "start_time": "10:00",
            "end_time": "10:30",
            "status": "available",
        })

    def test_01_twenty_concurrent_bookings_allow_only_one_winner(self):
        headers = {"Authorization": "Bearer tok-pat-conc"}

        def _book(_idx: int):
            return self.client.post(
                "/api/appointments/book",
                headers=headers,
                json={"slot_id": "slot-conc-1", "chief_complaint": "Concurrent test"},
            ).status_code

        with ThreadPoolExecutor(max_workers=20) as pool:
            codes = list(pool.map(_book, range(20)))

        self.assertEqual(codes.count(200), 1, f"Expected 1 winner, got {codes}")
        self.assertEqual(codes.count(409), 19, f"Expected 19 conflicts, got {codes}")
        self.assertEqual(len(catalyst_store.list_all("appointments")), 1)

    def test_02_live_transport_retries_429_with_bounded_backoff_and_never_retries_409(self):
        transport = LiveCatalystTransport()
        r429 = MagicMock(status_code=429, text="Concurrency limit reached")
        r200 = MagicMock(status_code=200, text="{}")
        r409 = MagicMock(status_code=409, text="Duplicate")

        with patch.object(transport, "_headers", return_value={"Authorization": "Bearer x"}), \
             patch("time.sleep") as mock_sleep, \
             patch.object(transport._session, "request", side_effect=[r429, r429, r200]) as mock_req:
            resp = transport._request("GET", "/baas/v1/project/p/table")
            self.assertEqual(resp.status_code, 200)
            self.assertEqual(mock_req.call_count, 3)
            self.assertEqual(mock_sleep.call_count, 2)

        with patch.object(transport, "_headers", return_value={"Authorization": "Bearer x"}), \
             patch("time.sleep") as mock_sleep, \
             patch.object(transport._session, "request", return_value=r429) as mock_req:
            resp = transport._request("GET", "/baas/v1/project/p/table")
            self.assertEqual(resp.status_code, 429)
            self.assertEqual(mock_req.call_count, 5)
            self.assertEqual(mock_sleep.call_count, 4)

        with patch.object(transport, "_headers", return_value={"Authorization": "Bearer x"}), \
             patch("time.sleep") as mock_sleep, \
             patch.object(transport._session, "request", return_value=r409) as mock_req:
            resp = transport._request("POST", "/baas/v1/project/p/table/t/row")
            self.assertEqual(resp.status_code, 409)
            self.assertEqual(mock_req.call_count, 1)
            self.assertEqual(mock_sleep.call_count, 0)


if __name__ == "__main__":
    unittest.main()
