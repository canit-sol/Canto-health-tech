"""
One-time migration script: rebuild schedule_rules and schedule_exceptions
to include 'afternoon'/'custom' session types and 'branch_closure' exception type.
"""
import sqlite3
from pathlib import Path

DB_PATH = Path(__file__).parent / "canto.db"
conn = sqlite3.connect(str(DB_PATH))
conn.execute("PRAGMA foreign_keys = OFF;")

# --- 1. Rebuild schedule_rules ---
conn.execute("""
CREATE TABLE IF NOT EXISTS schedule_rules_new (
    id TEXT PRIMARY KEY,
    doctor_assignment_id TEXT NOT NULL REFERENCES doctor_assignments(id) ON DELETE CASCADE,
    day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    session_type TEXT NOT NULL CHECK (session_type IN ('morning', 'afternoon', 'evening', 'full_day', 'custom')),
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    break_start_time TEXT,
    break_end_time TEXT,
    slot_duration_minutes INTEGER NOT NULL DEFAULT 20,
    effective_start_date TEXT,
    effective_end_date TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    UNIQUE(doctor_assignment_id, day_of_week, session_type)
)
""")
conn.execute("""
INSERT OR IGNORE INTO schedule_rules_new
SELECT id, doctor_assignment_id, day_of_week, session_type, start_time, end_time,
       break_start_time, break_end_time, slot_duration_minutes,
       effective_start_date, effective_end_date, is_active
FROM schedule_rules
""")
conn.execute("DROP TABLE schedule_rules")
conn.execute("ALTER TABLE schedule_rules_new RENAME TO schedule_rules")
print("[MIGRATION] schedule_rules rebuilt with afternoon/custom session types.")

# --- 2. Rebuild schedule_exceptions ---
conn.execute("""
CREATE TABLE IF NOT EXISTS schedule_exceptions_new (
    id TEXT PRIMARY KEY,
    hospital_id TEXT REFERENCES hospitals(id) ON DELETE CASCADE,
    branch_id TEXT REFERENCES branches(id) ON DELETE CASCADE,
    doctor_assignment_id TEXT REFERENCES doctor_assignments(id) ON DELETE CASCADE,
    exception_date TEXT NOT NULL,
    session_type TEXT NOT NULL DEFAULT 'full_day',
    exception_type TEXT NOT NULL CHECK (
        exception_type IN ('doctor_leave', 'hospital_holiday', 'branch_closure', 'modified_hours', 'additional_session', 'break_override')
    ),
    start_time TEXT,
    end_time TEXT,
    break_start_time TEXT,
    break_end_time TEXT,
    slot_duration_minutes INTEGER,
    reason TEXT,
    is_facility_closure INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
)
""")
conn.execute("""
INSERT OR IGNORE INTO schedule_exceptions_new SELECT * FROM schedule_exceptions
""")
conn.execute("DROP TABLE schedule_exceptions")
conn.execute("ALTER TABLE schedule_exceptions_new RENAME TO schedule_exceptions")
print("[MIGRATION] schedule_exceptions rebuilt with branch_closure type.")

conn.execute("PRAGMA foreign_keys = ON;")
conn.commit()
conn.close()
print("[SUCCESS] All constraint migrations applied successfully.")
