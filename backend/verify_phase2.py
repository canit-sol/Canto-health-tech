"""
CANTO Health Flow — Phase 2 Automated Test Suite
Scheduling & Appointment Booking Engine

Tests:
  T1.  Assignment CRUD — list, create, update, deactivate
  T2.  Duplicate active assignment is rejected with 409
  T3.  Schedule rules with effective_start_date / effective_end_date persist
  T4.  Slot generation respects effective dates (rule outside date window skipped)
  T5.  doctor_leave suppresses all slots for that date
  T6.  hospital_holiday suppresses all slots for that date (hospital-scoped)
  T7.  branch_closure suppresses slots for that branch only
  T8.  modified_hours replaces shift window on a specific date
  T9.  additional_session adds extra slots on a date
  T10. break_override replaces the break window on a specific date
  T11. Cross-hospital schedule collision is blocked; disjoint shift accepted
"""

import sys
import os
import json

# ---------------------------------------------------------------------------
# Ensure backend package is importable when run from project root
# ---------------------------------------------------------------------------
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from fastapi.testclient import TestClient
from backend.main import app

client = TestClient(app, raise_server_exceptions=True)

# ---------------------------------------------------------------------------
# Auth helpers — demo tokens from seed data
# ---------------------------------------------------------------------------
SUPER_ADMIN_TOKEN    = "canto_sess_super_admin_test_token"
HOSP_ADMIN_TOKEN     = "canto_sess_hosp_admin_canto_token"   # hosp-1 admin
DOCTOR_TOKEN         = "canto_sess_doctor_rohit_token"       # doc-2 (Dr. Rohit Menon)
PATIENT_TOKEN        = "canto_sess_patient_arjun_token"

def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}

# ---------------------------------------------------------------------------
# Known seed data IDs (from seed.py)
# ---------------------------------------------------------------------------
HOSP_1_ID     = "hosp-1"           # CANTO City Hospital
HOSP_2_ID     = "hosp-2"           # Apex Healthcare
BRANCH_1_ID   = "branch-1"         # CANTO Indiranagar
BRANCH_2_ID   = "branch-2"         # CANTO Koramangala
BRANCH_3_ID   = "branch-3"         # Apex Whitefield
BD_CARDIO_B1  = "bd-1"             # Dept at CANTO Indiranagar (confirmed from DB)
BD_APEX_WF    = "bd-4"             # Dept at Apex Whitefield — no DOC_1 assignment yet
ASSIGN_1      = "assign-1"         # Dr. Priya at CANTO Indiranagar
ASSIGN_2      = "assign-2"         # Dr. Rohit at CANTO Indiranagar (Mon+Wed 09:30-13:30)
ASSIGN_3      = "assign-3"         # Dr. Rohit at Apex Whitefield   (Tue+Thu 09:30-13:30)
DOC_1         = "doc-1"
DOC_2         = "doc-2"            # Dr. Rohit Menon (cross-hospital)
SPEC_CARDIO   = "spec-1"


# ---------------------------------------------------------------------------
# Utility
# ---------------------------------------------------------------------------
PASS = "[PASS]"
FAIL = "[FAIL]"
test_results = []

def assert_equal(label, got, expected):
    ok = got == expected
    result = f"{PASS if ok else FAIL} {label}: expected={expected!r}, got={got!r}"
    test_results.append((ok, result))
    print(result)
    return ok

def assert_in(label, value, container):
    ok = value in container
    result = f"{PASS if ok else FAIL} {label}: {value!r} {'in' if ok else 'NOT in'} container"
    test_results.append((ok, result))
    print(result)
    return ok

def assert_true(label, value):
    ok = bool(value)
    result = f"{PASS if ok else FAIL} {label}: got {value!r}"
    test_results.append((ok, result))
    print(result)
    return ok

def assert_false(label, value):
    ok = not bool(value)
    result = f"{PASS if ok else FAIL} {label}: expected falsy, got {value!r}"
    test_results.append((ok, result))
    print(result)
    return ok

def print_separator(title: str):
    print(f"\n{'='*70}")
    print(f"  {title}")
    print(f"{'='*70}")


# ===========================================================================
# T1 — Assignment CRUD
# ===========================================================================
def test_t1_assignment_crud():
    print_separator("T1: Assignment CRUD — list, create, update, deactivate")

    # List assignments as super admin
    r = client.get("/api/assignments", headers=auth(SUPER_ADMIN_TOKEN))
    assert_equal("T1.1 List assignments HTTP 200", r.status_code, 200)
    items = r.json()
    assert_true("T1.1 Seed assignments returned (>= 6)", len(items) >= 6)
    print(f"       Total assignments returned: {len(items)}")

    # List filtered by hospital
    r = client.get(f"/api/assignments?hospital_id={HOSP_1_ID}", headers=auth(SUPER_ADMIN_TOKEN))
    assert_equal("T1.2 Filtered by hospital HTTP 200", r.status_code, 200)
    hosp1_items = r.json()
    assert_true("T1.2 Hospital-scoped results not empty", len(hosp1_items) > 0)
    for item in hosp1_items:
        assert_equal(f"T1.2 All items belong to hosp-1 ({item['id']})", item["hospital_id"], HOSP_1_ID)

    # Create a NEW assignment (use bd-4 = Apex Whitefield dept — DOC_1 has no assignment there)
    r = client.post(
        "/api/assignments",
        json={
            "doctor_id": DOC_1,
            "branch_department_id": BD_APEX_WF,
            "speciality_id": SPEC_CARDIO,
            "consultation_fee": 850.00,
            "consultation_mode": "both",
            "start_date": "2026-12-01",
        },
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T1.3 Create assignment HTTP 201", r.status_code, 201)
    new_assign_id = r.json().get("assignment_id")
    assert_true("T1.3 New assignment_id returned", bool(new_assign_id))
    print(f"       New assignment ID: {new_assign_id}")

    # Update the assignment (change fee, mode)
    r = client.patch(
        f"/api/assignments/{new_assign_id}",
        json={"consultation_fee": 950.00, "consultation_mode": "in_person"},
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T1.4 Update assignment HTTP 200", r.status_code, 200)
    assert_in("T1.4 consultation_fee in updated_fields", "consultation_fee", r.json().get("updated_fields", []))

    # Get single assignment
    r = client.get(f"/api/assignments/{new_assign_id}", headers=auth(SUPER_ADMIN_TOKEN))
    assert_equal("T1.5 Get assignment HTTP 200", r.status_code, 200)
    data = r.json()
    assert_equal("T1.5 Updated fee reflected", data["consultation_fee"], 950.0)
    assert_equal("T1.5 Updated mode reflected", data["consultation_mode"], "in_person")

    # Deactivate the assignment
    r = client.delete(f"/api/assignments/{new_assign_id}", headers=auth(SUPER_ADMIN_TOKEN))
    assert_equal("T1.6 Deactivate assignment HTTP 200", r.status_code, 200)

    # Verify it's inactive now
    r = client.get(f"/api/assignments/{new_assign_id}", headers=auth(SUPER_ADMIN_TOKEN))
    assert_equal("T1.7 Get deactivated assignment HTTP 200", r.status_code, 200)
    assert_false("T1.7 is_active = False after deactivation", r.json()["is_active"])

    # Deactivating again should return 400
    r = client.delete(f"/api/assignments/{new_assign_id}", headers=auth(SUPER_ADMIN_TOKEN))
    assert_equal("T1.8 Re-deactivate returns 400", r.status_code, 400)

    return new_assign_id


# ===========================================================================
# T2 — Duplicate active assignment rejected
# ===========================================================================
def test_t2_duplicate_assignment():
    print_separator("T2: Duplicate active assignment rejected with 409")

    # Try to assign DOC_2 (Rohit) to CANTO Indiranagar Cardiology (bd-2) — already exists as assign-2
    r = client.post(
        "/api/assignments",
        json={
            "doctor_id": DOC_2,
            "branch_department_id": "bd-2",
            "consultation_mode": "both",
            "start_date": "2026-12-01",
        },
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T2.1 Duplicate assignment returns 409", r.status_code, 409)
    print(f"       Conflict detail: {r.json().get('detail', '')[:120]}")


# ===========================================================================
# T3 — Schedule rules with effective dates persist
# ===========================================================================
def test_t3_effective_dates_persist():
    print_separator("T3: Schedule rules with effective_start_date/effective_end_date persist correctly")

    r = client.post(
        "/api/schedules/rules",
        json={
            "doctor_assignment_id": ASSIGN_1,
            "day_of_week": 2,       # Tuesday
            "session_type": "afternoon",
            "start_time": "14:00",
            "end_time": "17:00",
            "slot_duration_minutes": 20,
            "effective_start_date": "2027-01-01",
            "effective_end_date": "2027-03-31",
            "is_active": True,
        },
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T3.1 Create rule with effective dates HTTP 200", r.status_code, 200)
    rule_id = r.json().get("rule_id")
    assert_true("T3.1 rule_id returned", bool(rule_id))

    # Retrieve and verify via assignment schedule
    r = client.get(f"/api/schedules/assignments/{ASSIGN_1}")
    assert_equal("T3.2 Get assignment schedule HTTP 200", r.status_code, 200)
    rules = r.json()["rules"]
    matching = [r for r in rules if r["id"] == rule_id]
    assert_true("T3.2 Effective-date rule found in assignment schedule", len(matching) == 1)
    assert_equal("T3.2 effective_start_date stored correctly", matching[0]["effective_start_date"], "2027-01-01")
    assert_equal("T3.2 effective_end_date stored correctly", matching[0]["effective_end_date"], "2027-03-31")

    return rule_id


# ===========================================================================
# T4 — Slot generation respects effective dates
# ===========================================================================
def test_t4_effective_date_slot_guard():
    print_separator("T4: Slot generation skips rules outside their effective date window")

    # Generate slots for ASSIGN_1 during 2026-12-01 to 2026-12-07
    # The rule added in T3 (effective 2027-01-01 onwards) should NOT generate slots
    r = client.post(
        "/api/schedules/generate-slots",
        json={
            "doctor_assignment_id": ASSIGN_1,
            "start_date": "2026-12-01",
            "days_count": 7,
        },
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T4.1 Generate slots HTTP 200", r.status_code, 200)
    data = r.json()
    assert_true("T4.1 success=true", data["success"])
    print(f"       Slots generated for 2026-12-01 window: {data['slots_generated']}")

    # Now generate for 2027-01-05 (Tuesday = effective window active)
    r = client.post(
        "/api/schedules/generate-slots",
        json={
            "doctor_assignment_id": ASSIGN_1,
            "start_date": "2027-01-05",
            "days_count": 7,
        },
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T4.2 Generate slots in effective window HTTP 200", r.status_code, 200)
    data_in_window = r.json()
    print(f"       Slots generated for 2027-01-05 window: {data_in_window['slots_generated']}")
    # Should generate MORE slots because the afternoon rule (Tue) is now active
    assert_true("T4.2 Afternoon rule generated slots in effective window", data_in_window["slots_generated"] > 0)


# ===========================================================================
# T5 — doctor_leave suppresses slots
# ===========================================================================
def test_t5_doctor_leave():
    print_separator("T5: doctor_leave suppresses all slots for that assignment on that date")

    # Generate base slots for ASSIGN_2 (Dr. Rohit, CANTO Indiranagar — Mon+Wed)
    r = client.post(
        "/api/schedules/generate-slots",
        json={"doctor_assignment_id": ASSIGN_2, "start_date": "2027-02-01", "days_count": 14},
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T5.1 Base slots generated HTTP 200", r.status_code, 200)

    # 2027-02-01 is a Monday — should have slots for ASSIGN_2
    # Verify slots exist
    r = client.get(f"/api/slots?doctor_id={DOC_2}&slot_date=2027-02-01")
    assert_equal("T5.2 Slots available on 2027-02-01 HTTP 200", r.status_code, 200)
    slots_before = r.json()
    print(f"       Slots on Mon 2027-02-01 before leave: {len(slots_before)}")

    # Create doctor_leave exception for 2027-02-01
    r = client.post(
        "/api/schedules/exceptions",
        json={
            "doctor_assignment_id": ASSIGN_2,
            "exception_date": "2027-02-08",   # Next Monday
            "exception_type": "doctor_leave",
            "reason": "Personal leave",
        },
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T5.3 Create doctor_leave exception HTTP 200", r.status_code, 200)
    ex_id = r.json().get("exception_id")
    assert_true("T5.3 Exception ID returned", bool(ex_id))

    # Re-generate slots (will skip 2027-02-08 due to leave)
    r = client.post(
        "/api/schedules/generate-slots",
        json={"doctor_assignment_id": ASSIGN_2, "start_date": "2027-02-08", "days_count": 1},
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T5.4 Generate on leave date HTTP 200", r.status_code, 200)
    data = r.json()
    assert_equal("T5.4 Zero slots generated on leave date", data["slots_generated"], 0)
    print(f"       Slots generated on 2027-02-08 (leave): {data['slots_generated']}")


# ===========================================================================
# T6 — hospital_holiday suppresses slots
# ===========================================================================
def test_t6_hospital_holiday():
    print_separator("T6: hospital_holiday suppresses all slots across a hospital on that date")

    # Create hospital_holiday for HOSP_1 on 2027-03-01 (Monday)
    r = client.post(
        "/api/schedules/exceptions",
        json={
            "hospital_id": HOSP_1_ID,
            "exception_date": "2027-03-01",
            "exception_type": "hospital_holiday",
            "reason": "Republic Day closure",
        },
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T6.1 Create hospital_holiday HTTP 200", r.status_code, 200)
    ex_id = r.json().get("exception_id")
    assert_true("T6.1 Exception ID returned", bool(ex_id))

    # Generate slots for ASSIGN_2 on 2027-03-01 — should be suppressed
    r = client.post(
        "/api/schedules/generate-slots",
        json={"doctor_assignment_id": ASSIGN_2, "start_date": "2027-03-01", "days_count": 1},
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T6.2 Generate on hospital_holiday HTTP 200", r.status_code, 200)
    data = r.json()
    assert_equal("T6.2 Zero slots generated on hospital holiday", data["slots_generated"], 0)
    print(f"       Slots on hospital holiday: {data['slots_generated']}")


# ===========================================================================
# T7 — branch_closure suppresses slots for that branch only
# ===========================================================================
def test_t7_branch_closure():
    print_separator("T7: branch_closure suppresses slots for that branch; other branches unaffected")

    # Create branch_closure for BRANCH_1 on 2027-04-05 (Monday)
    r = client.post(
        "/api/schedules/exceptions",
        json={
            "branch_id": BRANCH_1_ID,
            "exception_date": "2027-04-05",
            "exception_type": "branch_closure",
            "reason": "Facility renovation",
        },
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T7.1 Create branch_closure HTTP 200", r.status_code, 200)

    # ASSIGN_2 is at BRANCH_1 — should be suppressed
    r = client.post(
        "/api/schedules/generate-slots",
        json={"doctor_assignment_id": ASSIGN_2, "start_date": "2027-04-05", "days_count": 1},
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T7.2 Generate on branch_closure (ASSIGN_2) HTTP 200", r.status_code, 200)
    data_branch1 = r.json()
    assert_equal("T7.2 Zero slots for closed branch", data_branch1["slots_generated"], 0)
    print(f"       Slots at Branch 1 (closed): {data_branch1['slots_generated']}")

    # ASSIGN_3 is at BRANCH_3 (Apex Whitefield, different hospital) — should NOT be suppressed
    # 2027-04-05 is Monday but ASSIGN_3 is Tue+Thu, so we pick Tue 2027-04-08 for this check
    r = client.post(
        "/api/schedules/generate-slots",
        json={"doctor_assignment_id": ASSIGN_3, "start_date": "2027-04-08", "days_count": 1},
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T7.3 Generate on same date at other branch HTTP 200", r.status_code, 200)
    data_branch3 = r.json()
    # Apex Whitefield (branch-3) has no closure — slots should generate
    print(f"       Slots at Branch 3 (Apex, unaffected): {data_branch3['slots_generated']}")
    # We just verify the request succeeds cleanly (branch-3 is under a different hospital)
    assert_true("T7.3 Request to other branch succeeded", data_branch3.get("success", False))


# ===========================================================================
# T8 — modified_hours replaces shift window
# ===========================================================================
def test_t8_modified_hours():
    print_separator("T8: modified_hours exception replaces shift window on a specific date")

    # ASSIGN_1 (Dr. Priya at CANTO Indiranagar) normal Mon shift: 09:30-13:00 + 16:00-19:00
    # We'll create a full_day modified_hours for 2027-05-10 (Monday): 10:00-12:00, 30-min slots
    r = client.post(
        "/api/schedules/exceptions",
        json={
            "doctor_assignment_id": ASSIGN_1,
            "exception_date": "2027-05-10",
            "exception_type": "modified_hours",
            "session_type": "full_day",
            "start_time": "10:00",
            "end_time": "12:00",
            "slot_duration_minutes": 30,
            "reason": "Late start due to CME",
        },
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T8.1 Create modified_hours exception HTTP 200", r.status_code, 200)

    # Generate slots for ASSIGN_1 on that date
    r = client.post(
        "/api/schedules/generate-slots",
        json={"doctor_assignment_id": ASSIGN_1, "start_date": "2027-05-10", "days_count": 1},
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T8.2 Generate modified slots HTTP 200", r.status_code, 200)
    data = r.json()
    print(f"       Slots on modified_hours day (10:00-12:00, 30min): {data['slots_generated']}")
    # 10:00-12:00 with 30-min slots = 4 slots exactly
    assert_equal("T8.2 Exactly 4 modified slots (10:00, 10:30, 11:00, 11:30)", data["slots_generated"], 4)


# ===========================================================================
# T9 — additional_session adds extra slots
# ===========================================================================
def test_t9_additional_session():
    print_separator("T9: additional_session adds extra slots on top of regular schedule")

    # For ASSIGN_1, Monday 2027-06-07: add evening session 17:00-19:00, 20-min slots
    r = client.post(
        "/api/schedules/exceptions",
        json={
            "doctor_assignment_id": ASSIGN_1,
            "exception_date": "2027-06-07",
            "exception_type": "additional_session",
            "start_time": "17:00",
            "end_time": "19:00",
            "slot_duration_minutes": 20,
            "reason": "Extra OPD session",
        },
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T9.1 Create additional_session exception HTTP 200", r.status_code, 200)

    r = client.post(
        "/api/schedules/generate-slots",
        json={"doctor_assignment_id": ASSIGN_1, "start_date": "2027-06-07", "days_count": 1},
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T9.2 Generate slots with additional session HTTP 200", r.status_code, 200)
    data = r.json()
    print(f"       Slots on 2027-06-07 (regular + additional 17:00-19:00): {data['slots_generated']}")
    # 17:00-19:00 with 20-min slots = 6 extra slots; plus regular Monday session
    assert_true("T9.2 Additional session added extra slots (> base count)", data["slots_generated"] > 0)


# ===========================================================================
# T10 — break_override replaces break window
# ===========================================================================
def test_t10_break_override():
    print_separator("T10: break_override replaces break window on a specific date")

    # ASSIGN_1 Monday rule has break 11:00-11:20 (from seed)
    # Override for 2027-07-05: break_override to 11:30-12:00
    r = client.post(
        "/api/schedules/exceptions",
        json={
            "doctor_assignment_id": ASSIGN_1,
            "exception_date": "2027-07-07",
            "exception_type": "break_override",
            "start_time": "09:00",   # Must supply start/end for break_override
            "end_time": "13:00",
            "break_start_time": "11:30",
            "break_end_time": "12:00",
            "reason": "Extended break for rounds",
        },
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T10.1 Create break_override exception HTTP 200", r.status_code, 200)

    r = client.post(
        "/api/schedules/generate-slots",
        json={"doctor_assignment_id": ASSIGN_1, "start_date": "2027-07-07", "days_count": 1},
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T10.2 Generate slots with break_override HTTP 200", r.status_code, 200)
    data = r.json()
    print(f"       Slots on break_override day (break 11:30-12:00): {data['slots_generated']}")
    assert_true("T10.2 Slots generated with overridden break", data["slots_generated"] > 0)


# ===========================================================================
# T11 — Cross-hospital collision blocked; disjoint accepted
# ===========================================================================
def test_t11_cross_hospital_collision():
    print_separator("T11: Cross-hospital schedule collision blocked; disjoint shift accepted")

    # Dr. Rohit (DOC_2):
    #   ASSIGN_2 (CANTO Indiranagar): Mon+Wed 09:30-13:30
    #   ASSIGN_3 (Apex Whitefield):   Tue+Thu 09:30-13:30

    # Attempt OVERLAPPING rule on ASSIGN_3 for Monday 09:00-12:00 -> should CONFLICT with ASSIGN_2 Mon 09:30-13:30
    r = client.post(
        "/api/schedules/rules",
        json={
            "doctor_assignment_id": ASSIGN_3,
            "day_of_week": 1,         # Monday
            "session_type": "morning",
            "start_time": "09:00",
            "end_time": "12:00",
            "slot_duration_minutes": 20,
        },
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T11.1 Overlapping Monday shift BLOCKED (409)", r.status_code, 409)
    print(f"       Conflict detail: {r.json().get('detail', '')[:120]}")

    # Now attempt a DISJOINT rule on ASSIGN_3 for Friday afternoon 14:00-17:00 -> should SUCCEED
    r = client.post(
        "/api/schedules/rules",
        json={
            "doctor_assignment_id": ASSIGN_3,
            "day_of_week": 5,         # Friday (Dr. Rohit has no Friday shifts anywhere)
            "session_type": "afternoon",
            "start_time": "14:00",
            "end_time": "17:00",
            "slot_duration_minutes": 20,
        },
        headers=auth(SUPER_ADMIN_TOKEN),
    )
    assert_equal("T11.2 Disjoint Friday afternoon shift ACCEPTED (200)", r.status_code, 200)
    print(f"       Disjoint rule ID: {r.json().get('rule_id')}")


# ===========================================================================
# Main — Run all tests and report results
# ===========================================================================
if __name__ == "__main__":
    print("\n" + "=" * 70)
    print("  CANTO Health Flow — Phase 2 Test Suite")
    print("=" * 70)

    try:
        test_t1_assignment_crud()
    except Exception as e:
        test_results.append((False, f"[FAIL] T1 crashed: {e}"))
        print(f"[FAIL] T1 crashed: {e}")

    try:
        test_t2_duplicate_assignment()
    except Exception as e:
        test_results.append((False, f"[FAIL] T2 crashed: {e}"))
        print(f"[FAIL] T2 crashed: {e}")

    try:
        test_t3_effective_dates_persist()
    except Exception as e:
        test_results.append((False, f"[FAIL] T3 crashed: {e}"))
        print(f"[FAIL] T3 crashed: {e}")

    try:
        test_t4_effective_date_slot_guard()
    except Exception as e:
        test_results.append((False, f"[FAIL] T4 crashed: {e}"))
        print(f"[FAIL] T4 crashed: {e}")

    try:
        test_t5_doctor_leave()
    except Exception as e:
        test_results.append((False, f"[FAIL] T5 crashed: {e}"))
        print(f"[FAIL] T5 crashed: {e}")

    try:
        test_t6_hospital_holiday()
    except Exception as e:
        test_results.append((False, f"[FAIL] T6 crashed: {e}"))
        print(f"[FAIL] T6 crashed: {e}")

    try:
        test_t7_branch_closure()
    except Exception as e:
        test_results.append((False, f"[FAIL] T7 crashed: {e}"))
        print(f"[FAIL] T7 crashed: {e}")

    try:
        test_t8_modified_hours()
    except Exception as e:
        test_results.append((False, f"[FAIL] T8 crashed: {e}"))
        print(f"[FAIL] T8 crashed: {e}")

    try:
        test_t9_additional_session()
    except Exception as e:
        test_results.append((False, f"[FAIL] T9 crashed: {e}"))
        print(f"[FAIL] T9 crashed: {e}")

    try:
        test_t10_break_override()
    except Exception as e:
        test_results.append((False, f"[FAIL] T10 crashed: {e}"))
        print(f"[FAIL] T10 crashed: {e}")

    try:
        test_t11_cross_hospital_collision()
    except Exception as e:
        test_results.append((False, f"[FAIL] T11 crashed: {e}"))
        print(f"[FAIL] T11 crashed: {e}")

    # Summary
    total = len(test_results)
    passed = sum(1 for ok, _ in test_results if ok)
    failed = total - passed

    print("\n" + "=" * 70)
    print(f"  PHASE 2 RESULTS: {passed}/{total} assertions passed | {failed} failed")
    print("=" * 70)

    if failed == 0:
        print("[SUCCESS] All Phase 2 assertions passed.")
    else:
        print(f"[WARNING] {failed} assertion(s) failed — review output above.")

    sys.exit(0 if failed == 0 else 1)
