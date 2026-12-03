"""
Milestone 1 Security & Multi-Tenant Remediation Automated Test Suite.

Covers:
1. Cross-hospital leak remediation on GET/PUT /api/catalyst/doctor-editor/{doctor_id}
2. Sibling-hospital disclosure removal on /api/catalyst/hospital-admin/available-doctors
3. Hospital-scoped public doctor profile (/api/catalyst/public/doctors/{hospital_slug}/{doctor_slug})
4. Cross-hospital & branch_admin write protection across admin/doctor schedule endpoints
5. Removal of all hardcoded dev passwords/bypasses and universal login rate limiting
   (enforced in Development and for 127.0.0.1 / localhost).
"""

import os
import unittest
from pathlib import Path

os.environ.setdefault("CANTO_MASTER_KEY", "milestone1-test-master-key-min-32-chars!!")
os.environ["CATALYST_ENVIRONMENT"] = "Development"
os.environ["TRUST_PROXY_HEADERS"] = "true"

from fastapi.testclient import TestClient

from backend.main import app
from backend.auth_utils import generate_salt, hash_password as pbkdf2_hash
from backend.auth import hash_password as bcrypt_hash
from catalyst_client import catalyst_client
from catalyst_auth import (
    create_catalyst_admin_session,
    create_catalyst_developer_session,
    create_catalyst_session,
)


class TestMilestone1Security(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.ds = catalyst_client.datastore()
        cls._backup_tables()
        cls._seed_fixtures()

    @classmethod
    def tearDownClass(cls):
        cls._restore_tables()

    @classmethod
    def _backup_tables(cls):
        cls._saved_tables = {}
        for name, tbl in cls.ds._tables.items():
            cls._saved_tables[name] = dict(tbl._rows)

    @classmethod
    def _restore_tables(cls):
        for name, rows in cls._saved_tables.items():
            tbl = cls.ds.table(name)
            tbl._rows = dict(rows)

    @classmethod
    def _clear_tables(cls, names):
        for name in names:
            tbl = cls.ds.table(name)
            tbl._rows.clear()

    @classmethod
    def _seed_fixtures(cls):
        cls._clear_tables([
            "users",
            "roles",
            "user_roles",
            "hospitals",
            "branches",
            "departments",
            "specialities",
            "branch_departments",
            "doctors",
            "doctor_specialities",
            "doctor_assignments",
            "schedule_rules",
            "schedule_exceptions",
            "hospital_admins",
            "login_logs",
            "audit_logs",
        ])

        # Roles
        cls.ds.table("roles").insert_row({"id": "super_admin", "name": "Super Admin"})
        cls.ds.table("roles").insert_row({"id": "hospital_admin", "name": "Hospital Admin"})
        cls.ds.table("roles").insert_row({"id": "branch_admin", "name": "Branch Admin"})
        cls.ds.table("roles").insert_row({"id": "doctor", "name": "Doctor"})

        # Speciality
        spec = cls.ds.table("specialities").insert_row({
            "name": "Cardiology",
            "slug": "cardiology",
            "is_active": True,
        })

        # Hospitals A & B
        cls.hosp_a = cls.ds.table("hospitals").insert_row({
            "id": "hosp-a",
            "name": "Apollo Care",
            "code": "APOLLO",
            "slug": "apollo",
            "city": "Bengaluru",
            "is_published": True,
            "is_active": True,
        })
        cls.hosp_b = cls.ds.table("hospitals").insert_row({
            "id": "hosp-b",
            "name": "Manipal Health",
            "code": "MANIPAL",
            "slug": "manipal",
            "city": "Bengaluru",
            "is_published": True,
            "is_active": True,
        })

        # Branches: A1, B1, B2
        cls.branch_a1 = cls.ds.table("branches").insert_row({
            "id": "br-a1",
            "hospital_id": cls.hosp_a["ROWID"],
            "branch_name": "Apollo Jayanagar",
            "code": "AP-JAY",
            "city": "Bengaluru",
            "is_active": True,
        })
        cls.branch_b1 = cls.ds.table("branches").insert_row({
            "id": "br-b1",
            "hospital_id": cls.hosp_b["ROWID"],
            "branch_name": "Manipal HAL",
            "code": "MN-HAL",
            "city": "Bengaluru",
            "is_active": True,
        })
        cls.branch_b2 = cls.ds.table("branches").insert_row({
            "id": "br-b2",
            "hospital_id": cls.hosp_b["ROWID"],
            "branch_name": "Manipal Whitefield",
            "code": "MN-WFD",
            "city": "Bengaluru",
            "is_active": True,
        })

        # Branch Departments
        cls.bd_a1 = cls.ds.table("branch_departments").insert_row({
            "id": "bd-a1",
            "branch_id": cls.branch_a1["ROWID"],
            "department_id": spec["ROWID"],
            "is_active": True,
        })
        cls.bd_b1 = cls.ds.table("branch_departments").insert_row({
            "id": "bd-b1",
            "branch_id": cls.branch_b1["ROWID"],
            "department_id": spec["ROWID"],
            "is_active": True,
        })
        cls.bd_b2 = cls.ds.table("branch_departments").insert_row({
            "id": "bd-b2",
            "branch_id": cls.branch_b2["ROWID"],
            "department_id": spec["ROWID"],
            "is_active": True,
        })

        # Users: Superadmin, Admin A, Branch Admin B1, Doctor Shared (A + B1), Doctor B-only (B2)
        sa_salt = generate_salt(16)
        cls.sa_password = "RealDevSuperPass!99"
        cls.sa_user = cls.ds.table("users").insert_row({
            "id": "usr-sa",
            "email": "super@cantohealth.io",
            "name": "Platform Super",
            "password_hash": pbkdf2_hash(cls.sa_password, sa_salt),
            "salt": sa_salt,
            "is_active": True,
        })
        cls.ds.table("user_roles").insert_row({
            "user_id": cls.sa_user["ROWID"],
            "role_id": "super_admin",
        })

        cls.admin_a_password = "RealAdminAPass!88"
        cls.admin_a_user = cls.ds.table("users").insert_row({
            "id": "usr-admin-a",
            "email": "admin.a@apollo.test",
            "name": "Apollo Admin",
            "password_hash": bcrypt_hash(cls.admin_a_password),
            "is_active": True,
        })
        cls.ds.table("hospital_admins").insert_row({
            "user_id": cls.admin_a_user["ROWID"],
            "hospital_id": cls.hosp_a["ROWID"],
            "role": "primary_admin",
            "permissions": '["all"]',
            "status": "active",
        })

        cls.admin_b1_user = cls.ds.table("users").insert_row({
            "id": "usr-admin-b1",
            "email": "branch.b1@manipal.test",
            "name": "Manipal HAL Branch Admin",
            "password_hash": bcrypt_hash("RealBranchB1!77"),
            "is_active": True,
        })
        cls.ds.table("hospital_admins").insert_row({
            "user_id": cls.admin_b1_user["ROWID"],
            "hospital_id": cls.hosp_b["ROWID"],
            "branch_id": cls.branch_b1["ROWID"],
            "role": "branch_admin",
            "permissions": '["schedules"]',
            "status": "active",
        })

        # Shared Doctor (Apollo A1 + Manipal B1)
        cls.doc_shared_user = cls.ds.table("users").insert_row({
            "id": "usr-doc-shared",
            "email": "dr.shared@canto.test",
            "name": "Dr. Ananya Sharma",
            "phone": "+91 98000 11111",
            "password_hash": bcrypt_hash("SharedDocPass!66"),
            "is_active": True,
        })
        cls.ds.table("user_roles").insert_row({
            "user_id": cls.doc_shared_user["ROWID"],
            "role_id": "doctor",
        })
        cls.doc_shared = cls.ds.table("doctors").insert_row({
            "id": "doc-shared",
            "user_id": cls.doc_shared_user["ROWID"],
            "name": "Dr. Ananya Sharma",
            "speciality_id": spec["ROWID"],
            "qualification": "MBBS, DM",
            "experience": 12,
            "registration_number": "KMC-10001",
            "registration_verified": False,
            "is_active": True,
        })
        cls.assign_shared_a1 = cls.ds.table("doctor_assignments").insert_row({
            "id": "assign-shared-a1",
            "doctor_id": cls.doc_shared["ROWID"],
            "branch_department_id": cls.bd_a1["ROWID"],
            "consultation_fee": 1000.0,
            "designation": "Senior Cardiologist",
            "is_active": True,
        })
        cls.assign_shared_b1 = cls.ds.table("doctor_assignments").insert_row({
            "id": "assign-shared-b1",
            "doctor_id": cls.doc_shared["ROWID"],
            "branch_department_id": cls.bd_b1["ROWID"],
            "consultation_fee": 1400.0,
            "designation": "Visiting Cardiologist",
            "is_active": True,
        })

        # Doctor B-only (Manipal Whitefield B2 ONLY)
        cls.doc_b_user = cls.ds.table("users").insert_row({
            "id": "usr-doc-b",
            "email": "dr.manipal@canto.test",
            "name": "Dr. Vikram Rao",
            "phone": "+91 98000 22222",
            "password_hash": bcrypt_hash("DocBOnlyPass!55"),
            "is_active": True,
        })
        cls.ds.table("user_roles").insert_row({
            "user_id": cls.doc_b_user["ROWID"],
            "role_id": "doctor",
        })
        cls.doc_b = cls.ds.table("doctors").insert_row({
            "id": "doc-b-only",
            "user_id": cls.doc_b_user["ROWID"],
            "name": "Dr. Vikram Rao",
            "speciality_id": spec["ROWID"],
            "qualification": "MBBS, MS",
            "experience": 8,
            "registration_number": "KMC-20002",
            "registration_verified": False,
            "is_active": True,
        })
        cls.assign_b2 = cls.ds.table("doctor_assignments").insert_row({
            "id": "assign-b2",
            "doctor_id": cls.doc_b["ROWID"],
            "branch_department_id": cls.bd_b2["ROWID"],
            "consultation_fee": 1200.0,
            "designation": "Consultant",
            "is_active": True,
        })

        # Empty-hash user to ensure zero hardcoded fallback logins
        no_pw_user = cls.ds.table("users").insert_row({
            "id": "usr-no-pw",
            "email": "nopw.admin@apollo.test",
            "name": "No Password Admin",
            "password_hash": "",
            "salt": "",
            "is_active": True,
        })
        cls.ds.table("hospital_admins").insert_row({
            "user_id": no_pw_user["ROWID"],
            "hospital_id": cls.hosp_a["ROWID"],
            "role": "primary_admin",
            "status": "active",
        })

        # Session tokens
        cls.token_sa = create_catalyst_developer_session(cls.sa_user["ROWID"], cls.sa_user["email"])
        cls.token_admin_a = create_catalyst_admin_session(
            user_rowid=cls.admin_a_user["ROWID"],
            hospital_id=cls.hosp_a["ROWID"],
            role="primary_admin",
            email=cls.admin_a_user["email"],
        )
        cls.token_admin_b1 = create_catalyst_admin_session(
            user_rowid=cls.admin_b1_user["ROWID"],
            hospital_id=cls.hosp_b["ROWID"],
            role="branch_admin",
            email=cls.admin_b1_user["email"],
        )
        cls.token_doc_shared = create_catalyst_session(cls.doc_shared_user["ROWID"])
        cls.token_doc_b = create_catalyst_session(cls.doc_b_user["ROWID"])

    def setUp(self):
        # Clear login_logs before each test so rate-limit tests start clean
        self._clear_tables(["login_logs"])

    def test_01_doctor_editor_cross_hospital_isolation_get(self):
        """Hospital A admin gets ONLY Hospital A affiliations and options; never sees Manipal."""
        res = self.client.get(
            f"/api/catalyst/doctor-editor/{self.doc_shared['ROWID']}",
            headers={"Authorization": f"Bearer {self.token_admin_a}"},
        )
        self.assertEqual(res.status_code, 200)
        body = res.json()

        aff_hosp_ids = [a["hospital_id"] for a in body["affiliations"]]
        self.assertEqual(aff_hosp_ids, [self.hosp_a["ROWID"]])
        self.assertEqual([b["branch_id"] for b in body["affiliations"][0]["branches"]], [self.branch_a1["ROWID"]])

        opt_hosp_ids = [h["hospital_id"] for h in body["options"]["hospitals"]]
        opt_branch_ids = [b["branch_id"] for b in body["options"]["branches"]]
        self.assertEqual(opt_hosp_ids, [self.hosp_a["ROWID"]])
        self.assertEqual(opt_branch_ids, [self.branch_a1["ROWID"]])

        # Verify Hospital B admin (b1) gets 403 on Hospital A-only or B2-only doctor
        res_b2 = self.client.get(
            f"/api/catalyst/doctor-editor/{self.doc_b['ROWID']}",
            headers={"Authorization": f"Bearer {self.token_admin_a}"},
        )
        self.assertEqual(res_b2.status_code, 403)

        # Verify Branch Admin B1 gets 403 on Doctor B who works only in Branch B2
        res_branch_isolation = self.client.get(
            f"/api/catalyst/doctor-editor/{self.doc_b['ROWID']}",
            headers={"Authorization": f"Bearer {self.token_admin_b1}"},
        )
        self.assertEqual(res_branch_isolation.status_code, 403)

        # Verify Branch Admin B1 on shared doctor sees ONLY Branch B1
        res_b1_shared = self.client.get(
            f"/api/catalyst/doctor-editor/{self.doc_shared['ROWID']}",
            headers={"Authorization": f"Bearer {self.token_admin_b1}"},
        )
        self.assertEqual(res_b1_shared.status_code, 200)
        b1_body = res_b1_shared.json()
        self.assertEqual([a["hospital_id"] for a in b1_body["affiliations"]], [self.hosp_b["ROWID"]])
        self.assertEqual([b["branch_id"] for b in b1_body["affiliations"][0]["branches"]], [self.branch_b1["ROWID"]])
        self.assertEqual([b["branch_id"] for b in b1_body["options"]["branches"]], [self.branch_b1["ROWID"]])

        # Super Admin sees both hospitals
        res_sa = self.client.get(
            f"/api/catalyst/doctor-editor/{self.doc_shared['ROWID']}",
            headers={"Authorization": f"Bearer {self.token_sa}"},
        )
        self.assertEqual(res_sa.status_code, 200)
        self.assertEqual(
            {a["hospital_id"] for a in res_sa.json()["affiliations"]},
            {self.hosp_a["ROWID"], self.hosp_b["ROWID"]},
        )

    def test_02_doctor_editor_cross_hospital_write_protection(self):
        """Unauthorized cross-hospital or cross-doctor mutations must fail with 403."""
        # 1. Doctor B cannot edit shared doctor's profile
        res_other_doc = self.client.put(
            f"/api/catalyst/doctor-editor/{self.doc_shared['ROWID']}",
            headers={"Authorization": f"Bearer {self.token_doc_b}"},
            json={"personal": {"name": "Hacked Name"}},
        )
        self.assertEqual(res_other_doc.status_code, 403)

        # 2. Doctor cannot self-verify credentials
        res_self_verify = self.client.put(
            f"/api/catalyst/doctor-editor/{self.doc_shared['ROWID']}",
            headers={"Authorization": f"Bearer {self.token_doc_shared}"},
            json={"qualifications": {"registration_verified": True}},
        )
        self.assertEqual(res_self_verify.status_code, 200)
        doc_row = self.ds.table("doctors").get_row(self.doc_shared["ROWID"])
        self.assertFalse(bool(doc_row.get("registration_verified")))

        # 3. Hospital A Admin attempting to alter Hospital B affiliation/fee in PUT gets 403
        res_cross_aff = self.client.put(
            f"/api/catalyst/doctor-editor/{self.doc_shared['ROWID']}",
            headers={"Authorization": f"Bearer {self.token_admin_a}"},
            json={
                "affiliations": [
                    {
                        "hospital_id": self.hosp_b["ROWID"],
                        "branches": [
                            {
                                "branch_id": self.branch_b1["ROWID"],
                                "assignment_id": self.assign_shared_b1["ROWID"],
                                "consultation_fee": 1.0,
                            }
                        ],
                    }
                ]
            },
        )
        self.assertEqual(res_cross_aff.status_code, 403)
        b1_assign = self.ds.table("doctor_assignments").get_row(self.assign_shared_b1["ROWID"])
        self.assertEqual(float(b1_assign["consultation_fee"]), 1400.0)

        # 4. Hospital A Admin cannot edit B-only doctor via /hospital-admin/doctors/{id}/profile
        res_profile_cross = self.client.put(
            f"/api/catalyst/hospital-admin/doctors/{self.doc_b['ROWID']}/profile?hospital_id={self.hosp_a['ROWID']}",
            headers={"Authorization": f"Bearer {self.token_admin_a}"},
            json={"name": "Cross Tenant Overwrite"},
        )
        self.assertEqual(res_profile_cross.status_code, 403)

        # 5. Hospital A Admin cannot update Hospital B branch schedule
        res_sched_cross = self.client.post(
            f"/api/catalyst/doctors/{self.doc_shared['ROWID']}/branches/{self.branch_b1['ROWID']}/schedule",
            headers={"Authorization": f"Bearer {self.token_admin_a}"},
            json={"consultation_fee": 123.0, "working_days": ["Mon"]},
        )
        self.assertEqual(res_sched_cross.status_code, 403)

    def test_03_available_doctors_redacts_sibling_hospitals(self):
        """Non-super-admins must not receive sibling hospital names on available-doctors."""
        res_a = self.client.get(
            f"/api/catalyst/hospital-admin/available-doctors?hospital_id={self.hosp_a['ROWID']}",
            headers={"Authorization": f"Bearer {self.token_admin_a}"},
        )
        self.assertEqual(res_a.status_code, 200)
        docs = res_a.json()["doctors"]
        self.assertTrue(len(docs) >= 2)
        for doc in docs:
            self.assertEqual(doc["existing_hospitals"], [])
            self.assertEqual(doc["current_affiliations"], [])
            self.assertNotIn("Manipal Health", str(doc))

        # Hospital A admin querying Hospital B returns 403
        res_cross = self.client.get(
            f"/api/catalyst/hospital-admin/available-doctors?hospital_id={self.hosp_b['ROWID']}",
            headers={"Authorization": f"Bearer {self.token_admin_a}"},
        )
        self.assertEqual(res_cross.status_code, 403)

        # Superadmin audited token still sees sibling hospitals
        res_audit = self.client.post(
            "/api/catalyst/developer/access-hospital",
            headers={"Authorization": f"Bearer {self.token_sa}"},
            json={"hospital_id": self.hosp_a["ROWID"], "reason": "Platform verification"},
        )
        self.assertEqual(res_audit.status_code, 200)
        audited_tok = res_audit.json()["token"]
        res_sa_avail = self.client.get(
            f"/api/catalyst/hospital-admin/available-doctors?hospital_id={self.hosp_a['ROWID']}",
            headers={"Authorization": f"Bearer {audited_tok}"},
        )
        self.assertEqual(res_sa_avail.status_code, 200)
        shared_entry = next(d for d in res_sa_avail.json()["doctors"] if d["doctor_rowid"] == self.doc_shared["ROWID"])
        self.assertIn("Manipal Health", shared_entry["existing_hospitals"])

    def test_04_public_hospital_doctor_profile_is_strictly_scoped(self):
        """Public hospital doctor endpoint leaks zero sibling hospitals and returns 404 if unaffiliated."""
        res = self.client.get("/api/catalyst/public/doctors/apollo/doc-shared")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        aff_h_ids = [a["hospital"]["ROWID"] for a in body["affiliations"]]
        self.assertEqual(aff_h_ids, [self.hosp_a["ROWID"]])
        self.assertNotIn("Manipal Health", str(body["affiliations"]))

        # Doctor B-only is NOT affiliated with Apollo -> 404
        res_404 = self.client.get("/api/catalyst/public/doctors/apollo/doc-b-only")
        self.assertEqual(res_404.status_code, 404)

    def test_05_no_hardcoded_dev_passwords_and_universal_rate_limiting(self):
        """Every hardcoded dev password fails (401) and rate limit (429) enforces in Development + localhost."""
        bad_passwords = ["Dev@Canto2026", "Password@123", "Fortis@2026", "Admin@123", "admin"]

        # Test developer login rejects every hardcoded bypass password even in Development
        for idx, pw in enumerate(bad_passwords):
            r = self.client.post(
                "/api/catalyst/developer/login",
                headers={"X-Forwarded-For": f"203.0.113.{10 + idx}"},
                json={"email": self.sa_user["email"], "password": pw},
            )
            self.assertEqual(r.status_code, 401, f"Dev login unexpectedly accepted '{pw}'")

        # Empty-hash hospital admin rejects every hardcoded password
        for idx, pw in enumerate(bad_passwords):
            r = self.client.post(
                "/api/catalyst/hospital-admin/login",
                headers={"X-Forwarded-For": f"203.0.113.{30 + idx}"},
                json={"email": "nopw.admin@apollo.test", "password": pw},
            )
            self.assertEqual(r.status_code, 401, f"Hospital admin login accepted '{pw}' for empty hash")

        # Real credentials succeed in Development
        ok_dev = self.client.post(
            "/api/catalyst/developer/login",
            headers={"X-Forwarded-For": "203.0.113.99"},
            json={"email": self.sa_user["email"], "password": self.sa_password},
        )
        self.assertEqual(ok_dev.status_code, 200)
        self.assertTrue(ok_dev.json().get("token"))

        ok_hosp = self.client.post(
            "/api/catalyst/hospital-admin/login",
            headers={"X-Forwarded-For": "203.0.113.98"},
            json={"email": self.admin_a_user["email"], "password": self.admin_a_password},
        )
        self.assertEqual(ok_hosp.status_code, 200)
        self.assertTrue(ok_hosp.json().get("token"))

        # Rate limiting must trigger on 6th attempt EVEN for 127.0.0.1 in Development
        for i in range(5):
            r_fail = self.client.post(
                "/api/catalyst/hospital-admin/login",
                headers={"X-Forwarded-For": "127.0.0.1"},
                json={"email": self.admin_a_user["email"], "password": "WrongPassword!99"},
            )
            self.assertEqual(r_fail.status_code, 401, f"Attempt {i+1} should be 401")

        r_locked = self.client.post(
            "/api/catalyst/hospital-admin/login",
            headers={"X-Forwarded-For": "127.0.0.1"},
            json={"email": self.admin_a_user["email"], "password": self.admin_a_password},
        )
        self.assertEqual(r_locked.status_code, 429)


if __name__ == "__main__":
    unittest.main()
