"""
Pytest configuration ensuring ALL automated backend tests run strictly inside the
isolated pure-RAM Catalyst test harness (`CANTO_TEST_MODE=1`) — zero SQLite, zero disk files,
and never touching live Zoho Catalyst Development or Production records.
"""

import os
import sys
from pathlib import Path

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "canto-isolated-test-master-key-min-32-chars!")
os.environ.setdefault("CATALYST_CRON_SECRET", "canto-isolated-test-cron-secret-value")

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
for p in (str(BACKEND_DIR), str(ROOT)):
    if p not in sys.path:
        sys.path.insert(0, p)
