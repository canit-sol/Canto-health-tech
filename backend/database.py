import sqlite3
import os
from pathlib import Path
from contextlib import contextmanager

# Local SQLite database path (persisted across restarts)
BACKEND_DIR = Path(__file__).resolve().parent
DB_PATH = BACKEND_DIR / "canto.db"
SCHEMA_PATH = BACKEND_DIR / "schema.sql"

def get_db_connection() -> sqlite3.Connection:
    """
    Creates and configures a persistent SQLite connection.
    Enforces Foreign Key constraints and Write-Ahead Logging (WAL) for high concurrency.
    """
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False, timeout=20.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA synchronous = NORMAL;")
    return conn

@contextmanager
def get_db(immediate: bool = False):
    """
    Context manager for database transactions.
    If immediate=True, acquires an IMMEDIATE write lock to prevent write-write conflicts.
    """
    conn = get_db_connection()
    try:
        if immediate:
            conn.execute("BEGIN IMMEDIATE;")
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

def init_db():
    """
    Initializes database schema from schema.sql and applies non-destructive Phase 2 migrations.
    """
    if not SCHEMA_PATH.exists():
        raise FileNotFoundError(f"Schema file not found at: {SCHEMA_PATH}")

    with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
        schema_sql = f.read()

    with get_db(immediate=True) as conn:
        conn.executescript(schema_sql)

        # 1. doctor_assignments.speciality_id
        assign_cols = [r["name"] for r in conn.execute("PRAGMA table_info(doctor_assignments);").fetchall()]
        if "speciality_id" not in assign_cols:
            conn.execute("ALTER TABLE doctor_assignments ADD COLUMN speciality_id TEXT REFERENCES specialities(id);")

        # 2. appointments.digital_token
        appt_cols = [r["name"] for r in conn.execute("PRAGMA table_info(appointments);").fetchall()]
        if "digital_token" not in appt_cols:
            conn.execute("ALTER TABLE appointments ADD COLUMN digital_token TEXT;")

        # 3. schedule_rules.effective_start_date & effective_end_date
        rule_cols = [r["name"] for r in conn.execute("PRAGMA table_info(schedule_rules);").fetchall()]
        if "effective_start_date" not in rule_cols:
            conn.execute("ALTER TABLE schedule_rules ADD COLUMN effective_start_date TEXT;")
            conn.execute("ALTER TABLE schedule_rules ADD COLUMN effective_end_date TEXT;")

        # 4. schedule_rules check constraint for 'afternoon'
        sr_row = conn.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='schedule_rules'").fetchone()
        if sr_row and "'afternoon'" not in sr_row["sql"]:
            conn.execute("PRAGMA foreign_keys = OFF;")
            conn.execute("""
                CREATE TABLE schedule_rules_new (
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
                );
            """)
            conn.execute("""
                INSERT OR IGNORE INTO schedule_rules_new (
                    id, doctor_assignment_id, day_of_week, session_type, start_time, end_time,
                    break_start_time, break_end_time, slot_duration_minutes, effective_start_date, effective_end_date, is_active
                ) SELECT id, doctor_assignment_id, day_of_week, session_type, start_time, end_time,
                         break_start_time, break_end_time, slot_duration_minutes, effective_start_date, effective_end_date, is_active
                FROM schedule_rules;
            """)
            conn.execute("DROP TABLE schedule_rules;")
            conn.execute("ALTER TABLE schedule_rules_new RENAME TO schedule_rules;")
            conn.execute("PRAGMA foreign_keys = ON;")

        # 5. schedule_exceptions check constraint for 'branch_closure'
        se_row = conn.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='schedule_exceptions'").fetchone()
        if se_row and "'branch_closure'" not in se_row["sql"]:
            conn.execute("PRAGMA foreign_keys = OFF;")
            conn.execute("""
                CREATE TABLE schedule_exceptions_new (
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
                );
            """)
            conn.execute("INSERT OR IGNORE INTO schedule_exceptions_new SELECT * FROM schedule_exceptions;")
            conn.execute("DROP TABLE schedule_exceptions;")
            conn.execute("ALTER TABLE schedule_exceptions_new RENAME TO schedule_exceptions;")
            conn.execute("PRAGMA foreign_keys = ON;")

if __name__ == "__main__":
    print(f"Initializing database and applying Phase 2 migrations at: {DB_PATH}")
    init_db()
    print("Database schema successfully initialized and migrated.")
