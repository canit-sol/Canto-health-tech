"""
Verifies Super Admin Open Workspace routing to /admin/hospital/<slug>?tab=profile,
legacy /developer/admin* redirects, absence of duplicate per-hospital views in AdminDashboard,
and availability of editable tabs & Super Admin banner tools on HospitalAdminDashboard.
"""

import os
import sys
import unittest
from pathlib import Path
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ["CANTO_TEST_MODE"] = "1"
os.environ.setdefault("CANTO_MASTER_KEY", "test-master-key-32-bytes-minimum-padding-0001")

from main import app  # noqa: E402
from auth import create_user_session  # noqa: E402
from catalyst_store import catalyst_store  # noqa: E402


class TestSuperAdminWorkspaceRouting(unittest.TestCase):
    def setUp(self):
        catalyst_store.reset_test_store()
        catalyst_store.insert("roles", {"id": "super_admin", "description": "Super Admin"})
        catalyst_store.insert("roles", {"id": "hospital_admin", "description": "Hospital Admin"})
        catalyst_store.insert(
            "users",
            {
                "id": "sa-route-1",
                "email": "sa@canto.test",
                "username": "sa@canto.test",
                "first_name": "Super",
                "last_name": "Admin",
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "user_roles",
            {"id": "ur-sa-r1", "user_id": "sa-route-1", "role_id": "super_admin", "hospital_id": None},
        )
        catalyst_store.insert(
            "hospitals",
            {
                "id": "hosp-route-1",
                "name": "Route Care Hospital",
                "slug": "route-care",
                "is_published": True,
                "is_active": True,
            },
        )
        catalyst_store.insert(
            "branches",
            {
                "id": "br-route-1",
                "hospital_id": "hosp-route-1",
                "name": "Main Branch",
                "slug": "main-branch",
                "is_active": True,
            },
        )
        self.sa_headers = {"Authorization": f"Bearer {create_user_session('sa-route-1')}"}
        self.client = TestClient(app)

    def test_01_superadmin_hospital_dashboard_api_accessible(self):
        res = self.client.get("/api/hospitals/route-care", headers=self.sa_headers)
        self.assertEqual(res.status_code, 200, res.text)
        body = res.json()
        self.assertEqual(body["hospital"]["slug"], "route-care")
        self.assertEqual(len(body.get("branches", [])), 1)

    def test_02_open_workspace_and_redirects_in_frontend(self):
        admin_dash = (ROOT / "src" / "components" / "admin" / "AdminDashboard.tsx").read_text(encoding="utf-8")
        hosp_dash = (ROOT / "src" / "components" / "hospital-admin" / "HospitalAdminDashboard.tsx").read_text(encoding="utf-8")
        router_src = (ROOT / "src" / "lib" / "router.tsx").read_text(encoding="utf-8")

        # Open Workspace and hospital clicks route to /admin/hospital/<slug>?tab=profile
        self.assertIn("navigate(`/admin/hospital/${encodeURIComponent(slug)}?tab=${mappedTab}`)", admin_dash)
        self.assertNotIn("Active Facilities", admin_dash)
        self.assertNotIn("selectHospitalTab", admin_dash)

        # Legacy /developer/admin* redirects to /admin or /admin/hospital/<hosp>
        self.assertIn("pathname.startsWith('/developer/')", router_src)
        self.assertIn("`/admin/hospital/${encodeURIComponent(hospParam)}`", router_src)

        # HospitalAdminDashboard exposes all editable tabs and all 5 Super Admin banner tools
        for label in ("Hospital Profile", "Branches", "Specialities", "Doctors", "Appointments"):
            self.assertIn(f"label: '{label}'", hosp_dash)
        for tool_label in ("Admins", "Licenses", "Audit Log", "WhatsApp Outbox", "Send Test Email"):
            self.assertIn(f"<span>{tool_label}</span>", hosp_dash)
