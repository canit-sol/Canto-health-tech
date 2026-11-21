import os
import json
import sqlite3
from pathlib import Path
from fastapi.testclient import TestClient
from backend.main import app
from backend.database import get_db, DB_PATH
from backend.seed import seed_database

def run_phase1_verification():
    print("=" * 70)
    print("CANTO HEALTH FLOW — PHASE 1 AUTOMATED VERIFICATION SUITE")
    print("=" * 70)

    # 1. Verify Database File Existence and Persistence
    print("\n[TEST 1] Verifying SQLite Database File & Configuration...")
    assert DB_PATH.exists(), f"Database file does not exist at {DB_PATH}"
    db_size = os.path.getsize(DB_PATH)
    print(f"  -> SQLite DB path: {DB_PATH}")
    print(f"  -> SQLite DB size: {db_size:,} bytes")
    assert db_size > 0, "Database file is empty!"

    with get_db() as conn:
        # Check WAL mode
        journal_mode = conn.execute("PRAGMA journal_mode;").fetchone()[0]
        print(f"  -> Journal mode: {journal_mode.upper()} (expected WAL)")
        assert journal_mode.upper() == "WAL", f"Expected WAL mode, got {journal_mode}"

        # Check Foreign Keys
        fk_status = conn.execute("PRAGMA foreign_keys;").fetchone()[0]
        print(f"  -> Foreign keys enabled: {bool(fk_status)}")
        assert fk_status == 1, "Foreign keys are not enabled!"

    print("  [PASS] SQLite persistence, WAL mode, and Foreign Keys verified.")

    # 2. Verify Foreign Key Constraint Enforcement
    print("\n[TEST 2] Verifying Foreign Key Referential Integrity Enforcement...")
    with get_db() as conn:
        try:
            # Attempt to insert a branch referencing a non-existent hospital
            conn.execute(
                """
                INSERT INTO branches (
                    id, hospital_id, name, code, address_line1, city, state, postal_code, phone, email, created_at
                ) VALUES ('b-fake', 'h-nonexistent', 'Fake Branch', 'FAKE-01', 'Street', 'City', 'State', '000', 'phone', 'email', 'now')
                """
            )
            assert False, "Foreign key constraint failed to prevent invalid parent reference!"
        except sqlite3.IntegrityError:
            print("  -> Successfully rejected orphaned branch insertion due to FOREIGN KEY constraint.")
    print("  [PASS] Foreign Key Integrity strictly enforced by SQLite engine.")

    # 3. Verify Multi-Hospital Seed Entities
    print("\n[TEST 3] Verifying Multi-Hospital Entities & Accreditations...")
    with get_db() as conn:
        hospitals = conn.execute("SELECT id, name, slug, accreditations FROM hospitals").fetchall()
        print(f"  -> Total hospitals seeded: {len(hospitals)}")
        assert len(hospitals) >= 2, "Expected at least 2 independent hospitals seeded."
        for h in hospitals:
            acc = json.loads(h["accreditations"])
            print(f"     • {h['name']} ({h['slug']}) — Accreditations: {acc}")
            assert len(acc) > 0, f"Accreditations should be explicitly present for {h['name']}"

        branches = conn.execute("SELECT id, name, code, hospital_id FROM branches").fetchall()
        print(f"  -> Total physical branches seeded: {len(branches)}")
        assert len(branches) >= 4, "Expected at least 4 branches."

        # Verify cross-hospital doctors
        cross_docs = conn.execute(
            """
            SELECT d.id, p.first_name, p.last_name, COUNT(DISTINCT b.hospital_id) as hospital_count
            FROM doctor_assignments da
            JOIN doctors d ON da.doctor_id = d.id
            JOIN profiles p ON d.id = p.id
            JOIN branch_departments bd ON da.branch_department_id = bd.id
            JOIN branches b ON bd.branch_id = b.id
            GROUP BY d.id
            HAVING COUNT(DISTINCT b.hospital_id) > 1
            """
        ).fetchall()
        print(f"  -> Cross-hospital doctors verified: {len(cross_docs)}")
        for cd in cross_docs:
            print(f"     • {cd['first_name']} {cd['last_name']} (practices at {cd['hospital_count']} hospitals)")
        assert len(cross_docs) >= 2, "Expected at least 2 cross-hospital doctors."

    print("  [PASS] Multi-hospital entities, branches, and cross-hospital doctors verified.")

    # 4. Verify Local Authentication & Database-Backed RBAC
    print("\n[TEST 4] Verifying Local Authentication & Database-Backed RBAC...")
    client = TestClient(app)

    demo_users_res = client.get("/api/auth/demo-users")
    assert demo_users_res.status_code == 200
    demo_users = demo_users_res.json()
    print(f"  -> Total demo accounts retrieved: {len(demo_users)}")
    roles_found = {u["role_id"] for u in demo_users}
    print(f"  -> Roles present: {roles_found}")
    assert "super_admin" in roles_found
    assert "hospital_admin" in roles_found
    assert "branch_admin" in roles_found
    assert "doctor" in roles_found
    assert "patient" in roles_found

    # Test /api/auth/me with a valid demo token
    canto_admin = next(u for u in demo_users if u["email"] == "admin.canto@cantohealth.io")
    me_res = client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {canto_admin['token']}"}
    )
    assert me_res.status_code == 200
    me_data = me_res.json()
    print(f"  -> Authenticated as: {me_data['first_name']} {me_data['last_name']} ({me_data['email']})")
    print(f"  -> Database-resolved permissions: is_hospital_admin={me_data['is_hospital_admin']}, hospital_ids={me_data['hospital_ids']}")
    assert me_data["is_hospital_admin"] is True
    assert "hosp-1" in me_data["hospital_ids"]

    # Test unauthenticated access returns 401 on protected endpoint
    bad_res = client.get("/api/auth/me", headers={"Authorization": "Bearer invalid_token_123"})
    assert bad_res.status_code == 401
    print("  -> Unauthenticated request rejected with 401 Unauthorized.")
    print("  [PASS] Database-backed authentication & RBAC boundary verified.")

    # 5. Verify Cross-Hospital Scheduling Conflict Prevention
    print("\n[TEST 5] Verifying Cross-Hospital Scheduling Collision Prevention...")
    # Dr. Rohit (doc-2) has Assignment 2 at CANTO Indiranagar (Mon 09:30-13:30)
    # Attempting to schedule him at Apex Whitefield (assign-3) on Monday 11:00-14:00 must be rejected!
    super_admin = next(u for u in demo_users if u["role_id"] == "super_admin")
    conflict_res = client.post(
        "/api/schedules/rules",
        headers={"Authorization": f"Bearer {super_admin['token']}"},
        json={
            "doctor_assignment_id": "assign-3", # Apex Whitefield
            "day_of_week": 1,                   # Monday (same day as CANTO shift!)
            "session_type": "morning",
            "start_time": "11:00",              # Overlaps with 09:30-13:30!
            "end_time": "14:00",
            "slot_duration_minutes": 30,
            "is_active": True
        }
    )
    print(f"  -> Collision response code: {conflict_res.status_code}")
    assert conflict_res.status_code == 409, f"Expected 409 Conflict, got {conflict_res.status_code}"
    print(f"  -> Conflict detail: {conflict_res.json()['detail']}")
    assert "Scheduling Conflict" in conflict_res.json()["detail"]

    # Now verify that a non-overlapping shift succeeds: Monday evening 15:00-18:00
    valid_res = client.post(
        "/api/schedules/rules",
        headers={"Authorization": f"Bearer {super_admin['token']}"},
        json={
            "doctor_assignment_id": "assign-3", # Apex Whitefield
            "day_of_week": 1,                   # Monday
            "session_type": "evening",
            "start_time": "15:00",              # Disjoint!
            "end_time": "18:00",
            "slot_duration_minutes": 30,
            "is_active": True
        }
    )
    assert valid_res.status_code == 200, f"Expected 200 OK for disjoint shift, got {valid_res.status_code}"
    print("  -> Disjoint shift on same day successfully accepted!")
    print("  [PASS] Cross-hospital collision prevention verified.")

    # 6. Verify Transactional Slot Booking, Immutable Snapshot & Slot Recycling
    print("\n[TEST 6] Verifying Atomic Booking, Frozen Fee Snapshot & Cancellation Recycling...")
    # Find an available slot
    slots_res = client.get("/api/slots?doctor_id=doc-2")
    assert slots_res.status_code == 200
    avail_slots = slots_res.json()
    assert len(avail_slots) > 0, "No available slots for Dr. Rohit"
    test_slot = avail_slots[0]
    slot_id = test_slot["slot_id"]
    fee_at_booking = test_slot["consultation_fee"]
    print(f"  -> Booking Slot {slot_id} ({test_slot['slot_date']} at {test_slot['start_time']}) at fee INR {fee_at_booking}")

    # Book slot
    patient_user = next(u for u in demo_users if u["role_id"] == "patient")
    book_res = client.post(
        "/api/appointments/book",
        headers={"Authorization": f"Bearer {patient_user['token']}"},
        json={
            "slot_id": slot_id,
            "chief_complaint": "Preventive cardiac rhythm evaluation",
            "symptoms": "Occasional palpitations during evening runs",
            "consultation_type": "in_person"
        }
    )
    assert book_res.status_code == 200, f"Booking failed: {book_res.text}"
    book_data = book_res.json()
    appt_id = book_data["appointment_id"]
    booking_ref = book_data["booking_reference"]
    print(f"  -> Appointment booked successfully! Ref: {booking_ref}, Appt ID: {appt_id}")

    # Verify slot is no longer available (concurrency protection)
    slot_check = client.get(f"/api/slots?slot_date={test_slot['slot_date']}")
    active_slot_ids = [s["slot_id"] for s in slot_check.json()]
    assert slot_id not in active_slot_ids, "Booked slot should not appear in available slots!"

    # Attempt to book the same slot again -> MUST return 409 Conflict
    conflict_booking = client.post(
        "/api/appointments/book",
        headers={"Authorization": f"Bearer {patient_user['token']}"},
        json={
            "slot_id": slot_id,
            "chief_complaint": "Duplicate attempt test",
            "consultation_type": "in_person"
        }
    )
    assert conflict_booking.status_code == 409, "Double-booking should be rejected with 409 Conflict!"
    print("  -> Double-booking attempt successfully rejected with 409 Conflict.")

    # Verify Immutable Snapshot on appointments table
    with get_db() as conn:
        appt_row = conn.execute("SELECT * FROM appointments WHERE id = ?", (appt_id,)).fetchone()
        assert appt_row["consultation_fee"] == fee_at_booking
        assert appt_row["hospital_id"] == test_slot["hospital_id"]
        assert appt_row["branch_id"] == test_slot["branch_id"]
        print(f"  -> Verified immutable snapshot: fee=INR {appt_row['consultation_fee']}, hospital={appt_row['hospital_id']}, branch={appt_row['branch_id']}")

    # Test Cancellation & Slot Release
    cancel_res = client.post(
        f"/api/appointments/{appt_id}/cancel",
        headers={"Authorization": f"Bearer {patient_user['token']}"},
        json={"reason": "Schedule adjustment requested by patient"}
    )
    assert cancel_res.status_code == 200
    print("  -> Appointment cancelled successfully.")

    # Verify slot immediately recycled back to 'available'
    slot_check_after = client.get(f"/api/slots?slot_date={test_slot['slot_date']}")
    recycled_slot_ids = [s["slot_id"] for s in slot_check_after.json()]
    assert slot_id in recycled_slot_ids, "Cancelled slot must immediately return to available slots!"
    print("  -> Slot recycled and verified available for rebooking.")
    print("  [PASS] Atomic booking, snapshot immutability, and cancellation recycling verified.")

    # 7. Verify API Endpoints & Health Check
    print("\n[TEST 7] Verifying Core API Endpoints & Health Check...")
    health_res = client.get("/api/health")
    assert health_res.status_code == 200
    assert health_res.json()["status"] == "healthy"

    hospitals_res = client.get("/api/hospitals")
    assert hospitals_res.status_code == 200
    assert len(hospitals_res.json()) >= 2

    canto_res = client.get("/api/hospitals/canto-central")
    assert canto_res.status_code == 200
    assert canto_res.json()["hospital"]["name"] == "CANTO Central Health"
    assert len(canto_res.json()["branches"]) >= 2
    assert len(canto_res.json()["doctors"]) >= 2

    apex_res = client.get("/api/hospitals/apex-metro")
    assert apex_res.status_code == 200
    assert apex_res.json()["hospital"]["name"] == "Apex Metro Care"

    specialities_res = client.get("/api/specialities")
    assert specialities_res.status_code == 200
    assert len(specialities_res.json()) == 8

    doctors_res = client.get("/api/doctors")
    assert doctors_res.status_code == 200
    assert len(doctors_res.json()) >= 4

    print("  [PASS] All core REST endpoints verified successfully.")

    print("\n" + "=" * 70)
    print("ALL 7 PHASE 1 AUTOMATED TESTS PASSED WITH 100% SUCCESS!")
    print("=" * 70)

if __name__ == "__main__":
    run_phase1_verification()
