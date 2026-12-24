"""
CANTO Health Tech — Shared Input Validator Unit Tests
Tests valid, empty, too short, too long, wrong characters, and boundary values for every rule.
"""

import os
import sys
import unittest
from datetime import datetime, timedelta
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
for _p in (str(BACKEND_DIR), str(ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from validators import (
    IST,
    clamp_page_size,
    strip_control_and_html,
    validate_age,
    validate_booking_date_ist,
    validate_email_addr,
    validate_experience_years,
    validate_https_url_strict,
    validate_india_phone,
    validate_money,
    validate_org_name,
    validate_person_name,
    validate_pin_code,
    validate_registration_number,
    validate_slug,
    validate_slot_duration,
    validate_text_area,
    validate_time_range,
)


class TestValidators(unittest.TestCase):
    def test_india_phone(self):
        self.assertEqual(validate_india_phone("9876543210"), "+919876543210")
        self.assertEqual(validate_india_phone("+91 98765-43210"), "+919876543210")
        self.assertIsNone(validate_india_phone("", required=False))
        for bad in ("", "5876543210", "987654321", "98765432101", "98765abcde"):
            with self.assertRaises(ValueError):
                validate_india_phone(bad, required=True)

    def test_email(self):
        self.assertEqual(validate_email_addr("  User@Example.COM "), "user@example.com")
        for bad in ("", "no-at-sign", "user @example.com", ("a" * 245) + "@example.com"):
            with self.assertRaises(ValueError):
                validate_email_addr(bad, required=True)

    def test_person_and_org_names(self):
        self.assertEqual(validate_person_name("  Dr.  Asha   Rao-Nair  "), "Dr. Asha Rao-Nair")
        self.assertEqual(validate_org_name("RPS & Care 24"), "RPS & Care 24")
        for bad in ("", "A", "A" * 61, "John123", "<>", "John 😊"):
            with self.assertRaises(ValueError):
                validate_person_name(bad, required=True)

    def test_age_and_pin_code(self):
        self.assertEqual(validate_age(0), 0)
        self.assertEqual(validate_age(120), 120)
        for bad in (-1, 121, "abc"):
            with self.assertRaises(ValueError):
                validate_age(bad)
        self.assertEqual(validate_pin_code("560001"), "560001")
        for bad in ("060001", "56001", "5600001", "56000a"):
            with self.assertRaises(ValueError):
                validate_pin_code(bad)

    def test_money_and_urls(self):
        self.assertEqual(validate_money(0), 0.0)
        self.assertEqual(validate_money(100000), 100000.0)
        self.assertEqual(validate_money(499.99), 499.99)
        for bad in (-1, 100000.01, 10.123, "abc"):
            with self.assertRaises(ValueError):
                validate_money(bad)
        self.assertEqual(validate_https_url_strict("https://example.com/path"), "https://example.com/path")
        for bad in ("http://example.com", "javascript:alert(1)", "data:text/html,hi", "https://" + "a" * 300 + ".com"):
            with self.assertRaises(ValueError):
                validate_https_url_strict(bad)

    def test_doctor_fields_text_slug_dates(self):
        self.assertEqual(validate_experience_years(0), 0)
        self.assertEqual(validate_experience_years(70), 70)
        with self.assertRaises(ValueError):
            validate_experience_years(71)
        self.assertEqual(validate_registration_number("KMC-1234/A"), "KMC-1234/A")
        with self.assertRaises(ValueError):
            validate_registration_number("123")
        self.assertEqual(validate_slot_duration(20), 20)
        with self.assertRaises(ValueError):
            validate_slot_duration(25)
        self.assertEqual(validate_text_area("<script>hi</script>Note\x00", max_len=300), "hiNote")
        self.assertEqual(validate_slug("rps-main"), "rps-main")
        for bad in ("ab", "-rps", "rps-", "admin", "rps!"):
            with self.assertRaises(ValueError):
                validate_slug(bad)
        today = datetime.now(IST).date()
        self.assertEqual(validate_booking_date_ist(today.isoformat()), today.isoformat())
        with self.assertRaises(ValueError):
            validate_booking_date_ist((today - timedelta(days=1)).isoformat())
        with self.assertRaises(ValueError):
            validate_booking_date_ist((today + timedelta(days=91)).isoformat())
        validate_time_range("09:00", "09:30")
        with self.assertRaises(ValueError):
            validate_time_range("09:30", "09:00")
        self.assertEqual(clamp_page_size(200), 50)
        self.assertEqual(strip_control_and_html("<b>Ok</b>\x00"), "Ok")


if __name__ == "__main__":
    unittest.main()
