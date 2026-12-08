import sqlite3
import os
from pathlib import Path
from contextlib import contextmanager
from typing import Optional, Union

# Local SQLite database path (persisted across restarts)
BACKEND_DIR = Path(__file__).resolve().parent

def get_db_path() -> Path:
    env_path = os.environ.get("CANTO_DB_PATH")
    if env_path:
        return Path(env_path)
    return BACKEND_DIR / "canto.db"

DB_PATH = get_db_path()
SCHEMA_PATH = BACKEND_DIR / "schema.sql"

def get_db_connection(db_path: Optional[Union[str, Path]] = None) -> sqlite3.Connection:
    """
    Creates and configures a persistent SQLite connection.
    Enforces Foreign Key constraints and Write-Ahead Logging (WAL) for high concurrency.
    """
    resolved_path = Path(db_path) if db_path else get_db_path()
    conn = sqlite3.connect(str(resolved_path), check_same_thread=False, timeout=20.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA synchronous = NORMAL;")
    return conn

@contextmanager
def get_db(immediate: bool = False, db_path: Optional[Union[str, Path]] = None):
    """
    Context manager for database transactions.
    If immediate=True, acquires an IMMEDIATE write lock to prevent write-write conflicts.
    """
    conn = get_db_connection(db_path=db_path)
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
        crm_exists = conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='crm_contacts'").fetchone()
        if crm_exists:
            cols = [r["name"] for r in conn.execute("PRAGMA table_info(crm_contacts)").fetchall()]
            if "hospital_id" not in cols:
                conn.execute("DROP TABLE crm_contacts;")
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

        # 3b. departments and specialities hospital_id & icon_name
        dept_cols = [r["name"] for r in conn.execute("PRAGMA table_info(departments);").fetchall()]
        if "icon_name" not in dept_cols:
            conn.execute("ALTER TABLE departments ADD COLUMN icon_name TEXT DEFAULT 'Heart';")
        if "hospital_id" not in dept_cols:
            conn.execute("ALTER TABLE departments ADD COLUMN hospital_id TEXT REFERENCES hospitals(id);")

        spec_cols = [r["name"] for r in conn.execute("PRAGMA table_info(specialities);").fetchall()]
        if "hospital_id" not in spec_cols:
            conn.execute("ALTER TABLE specialities ADD COLUMN hospital_id TEXT REFERENCES hospitals(id);")

        doc_spec_cols = [r["name"] for r in conn.execute("PRAGMA table_info(doctor_specialities);").fetchall()]
        if "hospital_id" not in doc_spec_cols:
            conn.execute("ALTER TABLE doctor_specialities ADD COLUMN hospital_id TEXT REFERENCES hospitals(id);")
        if "is_active" not in doc_spec_cols:
            conn.execute("ALTER TABLE doctor_specialities ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;")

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

        # 6. Patient Flow Tables: hospital_doctor_slugs, slug_redirects, reserved_slugs, crm_contacts, password_reset_tokens
        conn.execute("""
            CREATE TABLE IF NOT EXISTS hospital_doctor_slugs (
                id TEXT PRIMARY KEY,
                hospital_id TEXT NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
                doctor_id TEXT NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
                slug TEXT NOT NULL,
                created_at TEXT NOT NULL,
                UNIQUE(hospital_id, slug),
                UNIQUE(hospital_id, doctor_id)
            );
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS slug_redirects (
                id TEXT PRIMARY KEY,
                entity_type TEXT NOT NULL CHECK (entity_type IN ('hospital', 'doctor')),
                entity_id TEXT NOT NULL,
                hospital_id TEXT REFERENCES hospitals(id) ON DELETE CASCADE,
                old_slug TEXT NOT NULL,
                new_slug TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS reserved_slugs (
                slug TEXT PRIMARY KEY,
                reason TEXT,
                created_at TEXT NOT NULL
            );
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS password_reset_tokens (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
                token TEXT NOT NULL UNIQUE,
                token_type TEXT NOT NULL DEFAULT 'set_password',
                expires_at TEXT NOT NULL,
                used_at TEXT,
                created_at TEXT NOT NULL
            );
        """)

        # crm_contacts table migration
        crm_cols = [r["name"] for r in conn.execute("PRAGMA table_info(crm_contacts);").fetchall()]
        if not crm_cols or "hospital_id" not in crm_cols:
            conn.execute("PRAGMA foreign_keys = OFF;")
            conn.execute("""
                CREATE TABLE IF NOT EXISTS crm_contacts_new (
                    id TEXT PRIMARY KEY,
                    hospital_id TEXT NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
                    phone TEXT NOT NULL,
                    name TEXT NOT NULL,
                    email TEXT,
                    branch_id TEXT REFERENCES branches(id) ON DELETE SET NULL,
                    doctor_id TEXT REFERENCES doctors(id) ON DELETE SET NULL,
                    source TEXT DEFAULT 'patient_booking',
                    last_booking_date TEXT,
                    booking_count INTEGER DEFAULT 1,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    UNIQUE(hospital_id, phone)
                );
            """)
            conn.execute("DROP TABLE IF EXISTS crm_contacts;")
            conn.execute("ALTER TABLE crm_contacts_new RENAME TO crm_contacts;")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_crm_contacts_hosp_phone ON crm_contacts(hospital_id, phone);")
            conn.execute("PRAGMA foreign_keys = ON;")

        # Profiles password_hash & username migration
        prof_cols = [r["name"] for r in conn.execute("PRAGMA table_info(profiles);").fetchall()]
        if "password_hash" not in prof_cols:
            conn.execute("ALTER TABLE profiles ADD COLUMN password_hash TEXT;")
        if "username" not in prof_cols:
            conn.execute("ALTER TABLE profiles ADD COLUMN username TEXT;")
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_username_lower ON profiles(lower(username)) WHERE username IS NOT NULL AND username != '';"
        )

        # Hospital specialities mapping table (per-hospital source of truth)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS hospital_specialities (
                id TEXT PRIMARY KEY,
                hospital_id TEXT NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
                speciality_id TEXT NOT NULL REFERENCES specialities(id) ON DELETE CASCADE,
                name TEXT,
                slug TEXT,
                description TEXT,
                icon_name TEXT,
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT,
                UNIQUE(hospital_id, speciality_id)
            );
        """)
        hs_cols = [r["name"] for r in conn.execute("PRAGMA table_info(hospital_specialities);").fetchall()]
        if "name" not in hs_cols:
            conn.execute("ALTER TABLE hospital_specialities ADD COLUMN name TEXT;")
        if "slug" not in hs_cols:
            conn.execute("ALTER TABLE hospital_specialities ADD COLUMN slug TEXT;")
        if "updated_at" not in hs_cols:
            conn.execute("ALTER TABLE hospital_specialities ADD COLUMN updated_at TEXT;")
        # Backfill missing name/slug on existing hospital_specialities rows from specialities
        conn.execute("""
            UPDATE hospital_specialities
            SET name = COALESCE(NULLIF(trim(name), ''), (SELECT s.name FROM specialities s WHERE s.id = hospital_specialities.speciality_id)),
                slug = COALESCE(NULLIF(trim(slug), ''), (SELECT s.slug FROM specialities s WHERE s.id = hospital_specialities.speciality_id))
            WHERE name IS NULL OR trim(name) = '' OR slug IS NULL OR trim(slug) = '';
        """)
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_hosp_spec_unique_name ON hospital_specialities(hospital_id, lower(trim(name))) WHERE name IS NOT NULL AND trim(name) != '';"
        )
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_hosp_spec_unique_slug ON hospital_specialities(hospital_id, lower(trim(slug))) WHERE slug IS NOT NULL AND trim(slug) != '';"
        )

        # Hospitals landing, publishing & social_links columns
        h_cols = [r["name"] for r in conn.execute("PRAGMA table_info(hospitals);").fetchall()]
        if "social_links" not in h_cols:
            conn.execute("ALTER TABLE hospitals ADD COLUMN social_links TEXT NOT NULL DEFAULT '{}';")
        if "quote" not in h_cols:
            conn.execute("ALTER TABLE hospitals ADD COLUMN quote TEXT;")
        if "about" not in h_cols:
            conn.execute("ALTER TABLE hospitals ADD COLUMN about TEXT;")
        if "hero_image_url" not in h_cols:
            conn.execute("ALTER TABLE hospitals ADD COLUMN hero_image_url TEXT;")
        if "hero_layout" not in h_cols:
            conn.execute("ALTER TABLE hospitals ADD COLUMN hero_layout TEXT NOT NULL DEFAULT 'image_right';")
        if "landing_template" not in h_cols:
            conn.execute("ALTER TABLE hospitals ADD COLUMN landing_template TEXT NOT NULL DEFAULT 'default';")
        if "is_published" not in h_cols:
            conn.execute("ALTER TABLE hospitals ADD COLUMN is_published INTEGER NOT NULL DEFAULT 0;")
            # One-time backfill: existing active hospitals stay live when introducing is_published
            conn.execute("UPDATE hospitals SET is_published = 1 WHERE is_active = 1;")

        # 7. Branches and appointments extra fields
        b_cols = [r["name"] for r in conn.execute("PRAGMA table_info(branches);").fetchall()]
        if "slug" not in b_cols:
            conn.execute("ALTER TABLE branches ADD COLUMN slug TEXT;")
        if "image_url" not in b_cols:
            conn.execute("ALTER TABLE branches ADD COLUMN image_url TEXT;")
        if "map_url" not in b_cols:
            conn.execute("ALTER TABLE branches ADD COLUMN map_url TEXT;")
        if "category" not in b_cols:
            conn.execute("ALTER TABLE branches ADD COLUMN category TEXT;")
        if "operating_hours" not in b_cols:
            conn.execute("ALTER TABLE branches ADD COLUMN operating_hours TEXT;")
        if "emergency_phone" not in b_cols:
            conn.execute("ALTER TABLE branches ADD COLUMN emergency_phone TEXT;")
        if "description" not in b_cols:
            conn.execute("ALTER TABLE branches ADD COLUMN description TEXT;")

        a_cols = [r["name"] for r in conn.execute("PRAGMA table_info(appointments);").fetchall()]
        if "patient_name" not in a_cols:
            conn.execute("ALTER TABLE appointments ADD COLUMN patient_name TEXT;")
        if "patient_first_name" not in a_cols:
            conn.execute("ALTER TABLE appointments ADD COLUMN patient_first_name TEXT;")
        if "patient_last_name" not in a_cols:
            conn.execute("ALTER TABLE appointments ADD COLUMN patient_last_name TEXT;")
        if "patient_age" not in a_cols:
            conn.execute("ALTER TABLE appointments ADD COLUMN patient_age INTEGER;")
        if "patient_gender" not in a_cols:
            conn.execute("ALTER TABLE appointments ADD COLUMN patient_gender TEXT;")
        if "patient_phone" not in a_cols:
            conn.execute("ALTER TABLE appointments ADD COLUMN patient_phone TEXT;")
        if "patient_notes" not in a_cols:
            conn.execute("ALTER TABLE appointments ADD COLUMN patient_notes TEXT;")
        if "patient_email" not in a_cols:
            conn.execute("ALTER TABLE appointments ADD COLUMN patient_email TEXT;")
        if "patient_city" not in a_cols:
            conn.execute("ALTER TABLE appointments ADD COLUMN patient_city TEXT;")
        if "patient_pin_code" not in a_cols:
            conn.execute("ALTER TABLE appointments ADD COLUMN patient_pin_code TEXT;")
        if "whatsapp_consent" not in a_cols:
            conn.execute("ALTER TABLE appointments ADD COLUMN whatsapp_consent INTEGER NOT NULL DEFAULT 0;")
        if "whatsapp_consent_at" not in a_cols:
            conn.execute("ALTER TABLE appointments ADD COLUMN whatsapp_consent_at TEXT;")
        if "booking_for_self" not in a_cols:
            conn.execute("ALTER TABLE appointments ADD COLUMN booking_for_self INTEGER NOT NULL DEFAULT 1;")
        if "speciality_id" not in a_cols:
            conn.execute("ALTER TABLE appointments ADD COLUMN speciality_id TEXT REFERENCES specialities(id);")

        # 7b. Rebuild appointments table if CHECK constraint still uses 'confirmed' instead of 'booked'
        appt_tbl_row = conn.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='appointments'").fetchone()
        if appt_tbl_row and "'booked'" not in (appt_tbl_row["sql"] or ""):
            existing_appt_cols = [r["name"] for r in conn.execute("PRAGMA table_info(appointments);").fetchall()]
            target_appt_cols = [
                "id", "booking_reference", "digital_token", "patient_id", "doctor_id",
                "hospital_id", "branch_id", "doctor_assignment_id", "slot_id",
                "appointment_date", "start_time", "end_time", "consultation_type",
                "consultation_fee", "currency", "status", "chief_complaint", "symptoms",
                "cancellation_reason", "cancelled_at", "cancelled_by", "payment_status",
                "patient_name", "patient_first_name", "patient_last_name",
                "patient_age", "patient_gender", "patient_phone", "patient_notes",
                "patient_email", "patient_city", "patient_pin_code",
                "whatsapp_consent", "whatsapp_consent_at", "booking_for_self",
                "speciality_id", "created_at", "updated_at",
            ]
            shared_cols = [c for c in target_appt_cols if c in existing_appt_cols]
            select_exprs = [
                "CASE WHEN status = 'confirmed' THEN 'booked' ELSE status END AS status" if c == "status" else c
                for c in shared_cols
            ]

            conn.execute("PRAGMA foreign_keys = OFF;")
            conn.execute("""
                CREATE TABLE appointments_new (
                    id TEXT PRIMARY KEY,
                    booking_reference TEXT NOT NULL UNIQUE,
                    digital_token TEXT,
                    patient_id TEXT,
                    doctor_id TEXT NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
                    hospital_id TEXT NOT NULL REFERENCES hospitals(id) ON DELETE RESTRICT,
                    branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
                    doctor_assignment_id TEXT NOT NULL REFERENCES doctor_assignments(id) ON DELETE RESTRICT,
                    slot_id TEXT,
                    appointment_date TEXT NOT NULL,
                    start_time TEXT NOT NULL,
                    end_time TEXT NOT NULL,
                    consultation_type TEXT NOT NULL DEFAULT 'in_person',
                    consultation_fee REAL NOT NULL,
                    currency TEXT NOT NULL DEFAULT 'INR',
                    status TEXT NOT NULL DEFAULT 'booked' CHECK (
                        status IN ('requested', 'booked', 'in_consultation', 'completed', 'cancelled', 'no_show')
                    ),
                    chief_complaint TEXT NOT NULL,
                    symptoms TEXT,
                    cancellation_reason TEXT,
                    cancelled_at TEXT,
                    cancelled_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
                    payment_status TEXT NOT NULL DEFAULT 'pending',
                    patient_name TEXT,
                    patient_first_name TEXT,
                    patient_last_name TEXT,
                    patient_age INTEGER,
                    patient_gender TEXT CHECK (patient_gender IS NULL OR patient_gender IN ('Male', 'Female', 'Other')),
                    patient_phone TEXT,
                    patient_notes TEXT,
                    patient_email TEXT,
                    patient_city TEXT,
                    patient_pin_code TEXT,
                    whatsapp_consent INTEGER NOT NULL DEFAULT 0,
                    whatsapp_consent_at TEXT,
                    booking_for_self INTEGER NOT NULL DEFAULT 1,
                    speciality_id TEXT REFERENCES specialities(id),
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
            """)
            conn.execute(
                f"INSERT INTO appointments_new ({', '.join(shared_cols)}) SELECT {', '.join(select_exprs)} FROM appointments;"
            )
            conn.execute("DROP TABLE appointments;")
            conn.execute("ALTER TABLE appointments_new RENAME TO appointments;")
            conn.execute("""
                CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_active_slot
                ON appointments(slot_id)
                WHERE slot_id IS NOT NULL AND status IN ('requested', 'booked', 'in_consultation', 'completed');
            """)
            conn.execute("""
                CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_assignment_slot
                ON appointments(doctor_assignment_id, appointment_date, start_time)
                WHERE status IN ('requested', 'booked', 'in_consultation', 'completed');
            """)
            conn.execute("PRAGMA foreign_keys = ON;")

        conn.execute("UPDATE appointments SET status = 'booked' WHERE status = 'confirmed';")

        # 8. Double booking protection partial unique index
        conn.execute("""
            CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_no_double_booking 
            ON appointments (doctor_assignment_id, appointment_date, start_time) 
            WHERE status != 'cancelled';
        """)

        # 9. Foundational Reference Data (Canonical Roles, Specialities, Reserved Slugs)
        # Seed ONLY if missing; never insert demo hospitals, doctors, branches or appointments.
        roles = [
            ("super_admin", "Platform Super Administrator"),
            ("hospital_admin", "Hospital Enterprise Administrator"),
            ("branch_admin", "Branch Facility Manager"),
            ("doctor", "Licensed Medical Clinician"),
            ("patient", "Registered Patient Profile"),
        ]
        conn.executemany("INSERT OR IGNORE INTO roles (id, description) VALUES (?, ?)", roles)

        specialities = [
            ("spec-1", "Cardiology", "cardiology", "Preventive cardiology, arrhythmia & heart health", "HeartPulse", 1),
            ("spec-2", "Dermatology & Aesthetic", "dermatology", "Acne therapy, clinical dermatology & laser skin care", "Sparkles", 1),
            ("spec-3", "Pediatrics & Adolescent", "pediatrics", "Newborn checkups, vaccinations & adolescent growth", "Baby", 1),
            ("spec-4", "Orthopedics & Spine", "orthopedics", "Sports injuries, joint preservation & spine diagnostics", "Activity", 1),
            ("spec-5", "Neurology & Cognition", "neurology", "Migraine care, neuro-diagnostics & cognitive wellness", "Brain", 1),
            ("spec-6", "Mental Health & Mind", "mental-health", "Anxiety, stress resilience & young adult therapy", "Smile", 1),
            ("spec-7", "ENT & Head-Neck", "ent", "Sinus allergy, audiology & throat care", "Ear", 1),
            ("spec-8", "Internal Medicine", "internal-med", "Annual health screens, metabolic & primary health", "ShieldCheck", 1),
        ]
        conn.executemany(
            "INSERT OR IGNORE INTO specialities (id, name, slug, description, icon_name, is_active) VALUES (?, ?, ?, ?, ?, ?)",
            specialities
        )

        from slug_utils import RESERVED_SLUGS
        from datetime import datetime, timezone
        now_iso = datetime.now(timezone.utc).isoformat()
        for s in sorted(RESERVED_SLUGS):
            conn.execute("INSERT OR IGNORE INTO reserved_slugs (slug, reason, created_at) VALUES (?, ?, ?)", (s, "System reserved path", now_iso))

        # Backfill missing 'doctor' role rows in user_roles for existing assigned doctors
        missing_doc_roles = conn.execute(
            """
            SELECT DISTINCT d.id AS doctor_id, b.hospital_id, b.id AS branch_id
            FROM doctors d
            JOIN profiles p ON d.id = p.id
            JOIN doctor_assignments da ON d.id = da.doctor_id AND da.is_active = 1
            JOIN branch_departments bd ON da.branch_department_id = bd.id
            JOIN branches b ON bd.branch_id = b.id
            WHERE NOT EXISTS (
                SELECT 1 FROM user_roles ur
                WHERE ur.user_id = d.id AND ur.role_id = 'doctor'
                  AND COALESCE(ur.hospital_id, '') = COALESCE(b.hospital_id, '')
            )
            """
        ).fetchall()
        for row in missing_doc_roles:
            ur_id = f"ur-doc-{row['doctor_id']}-{row['hospital_id']}"
            conn.execute(
                """
                INSERT OR IGNORE INTO user_roles (id, user_id, role_id, hospital_id, branch_id, granted_at)
                VALUES (?, ?, 'doctor', ?, ?, ?)
                """,
                (ur_id, row["doctor_id"], row["hospital_id"], row["branch_id"], now_iso),
            )

        # 10. Single-Hospital Doctor Invariant: one doctor can belong to ONLY ONE hospital
        doc_cols = [r["name"] for r in conn.execute("PRAGMA table_info(doctors);").fetchall()]
        if "hospital_id" not in doc_cols:
            conn.execute("ALTER TABLE doctors ADD COLUMN hospital_id TEXT REFERENCES hospitals(id);")

        conn.execute(
            """
            UPDATE doctors
            SET hospital_id = COALESCE(
                (SELECT b.hospital_id
                 FROM doctor_assignments da
                 JOIN branch_departments bd ON da.branch_department_id = bd.id
                 JOIN branches b ON bd.branch_id = b.id
                 WHERE da.doctor_id = doctors.id
                 ORDER BY da.is_active DESC, da.created_at ASC
                 LIMIT 1),
                (SELECT ur.hospital_id
                 FROM user_roles ur
                 WHERE ur.user_id = doctors.id AND ur.role_id = 'doctor' AND ur.hospital_id IS NOT NULL
                 ORDER BY ur.granted_at ASC
                 LIMIT 1),
                (SELECT hds.hospital_id
                 FROM hospital_doctor_slugs hds
                 WHERE hds.doctor_id = doctors.id
                 ORDER BY hds.created_at ASC
                 LIMIT 1)
            )
            WHERE hospital_id IS NULL;
            """
        )

        # Backfill hospital_specialities ONLY from real existing hospital-scoped doctor/assignment/owned records
        # (Never from unreferenced global specialities — brand-new hospitals start with 0 specialities)
        conn.execute(
            """
            INSERT OR IGNORE INTO hospital_specialities (
                id, hospital_id, speciality_id, name, slug, description, icon_name, is_active, created_at
            )
            SELECT
                'hs-' || substr(hex(randomblob(4)), 1, 8),
                src.hospital_id,
                s.id,
                s.name,
                s.slug,
                s.description,
                COALESCE(s.icon_name, 'Stethoscope'),
                COALESCE(s.is_active, 1),
                ?
            FROM (
                SELECT DISTINCT COALESCE(ds.hospital_id, d.hospital_id) AS hospital_id, ds.speciality_id
                FROM doctor_specialities ds
                JOIN doctors d ON ds.doctor_id = d.id
                WHERE COALESCE(ds.hospital_id, d.hospital_id) IS NOT NULL
                UNION
                SELECT DISTINCT b.hospital_id, da.speciality_id
                FROM doctor_assignments da
                JOIN branch_departments bd ON da.branch_department_id = bd.id
                JOIN branches b ON bd.branch_id = b.id
                WHERE da.speciality_id IS NOT NULL
                UNION
                SELECT DISTINCT s2.hospital_id, s2.id AS speciality_id
                FROM specialities s2
                WHERE s2.hospital_id IS NOT NULL
            ) src
            JOIN specialities s ON s.id = src.speciality_id
            JOIN hospitals h ON h.id = src.hospital_id
            WHERE NOT EXISTS (
                SELECT 1 FROM hospital_specialities hs
                WHERE hs.hospital_id = src.hospital_id AND hs.speciality_id = s.id
            );
            """,
            (now_iso,),
        )
        # Ensure doctor_specialities.hospital_id is populated from doctors.hospital_id where NULL
        conn.execute(
            """
            UPDATE doctor_specialities
            SET hospital_id = (SELECT d.hospital_id FROM doctors d WHERE d.id = doctor_specialities.doctor_id)
            WHERE hospital_id IS NULL
              AND EXISTS (SELECT 1 FROM doctors d WHERE d.id = doctor_specialities.doctor_id AND d.hospital_id IS NOT NULL);
            """
        )

        conn.execute("CREATE INDEX IF NOT EXISTS idx_doctors_hospital ON doctors(hospital_id);")
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_hds_single_hospital_doctor ON hospital_doctor_slugs(doctor_id);"
        )
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_user_roles_doctor_single_hospital ON user_roles(user_id) WHERE role_id = 'doctor';"
        )

        # Database triggers preventing a single doctor from spanning multiple hospitals
        conn.executescript(
            """
            CREATE TRIGGER IF NOT EXISTS trg_doctors_single_hospital_immutable
            BEFORE UPDATE OF hospital_id ON doctors
            FOR EACH ROW
            WHEN OLD.hospital_id IS NOT NULL AND (NEW.hospital_id IS NULL OR NEW.hospital_id != OLD.hospital_id)
            BEGIN
                SELECT RAISE(ABORT, 'A doctor can belong to only one hospital and cannot be reassigned to another hospital.');
            END;

            CREATE TRIGGER IF NOT EXISTS trg_doctor_assignments_single_hospital_insert
            BEFORE INSERT ON doctor_assignments
            FOR EACH ROW
            WHEN (
                (SELECT d.hospital_id FROM doctors d WHERE d.id = NEW.doctor_id) IS NOT NULL
                AND (SELECT d.hospital_id FROM doctors d WHERE d.id = NEW.doctor_id) != (
                    SELECT b.hospital_id
                    FROM branch_departments bd
                    JOIN branches b ON bd.branch_id = b.id
                    WHERE bd.id = NEW.branch_department_id
                )
            )
            OR EXISTS (
                SELECT 1
                FROM doctor_assignments da2
                JOIN branch_departments bd2 ON da2.branch_department_id = bd2.id
                JOIN branches b2 ON bd2.branch_id = b2.id
                WHERE da2.doctor_id = NEW.doctor_id
                  AND b2.hospital_id != (
                      SELECT b_new.hospital_id
                      FROM branch_departments bd_new
                      JOIN branches b_new ON bd_new.branch_id = b_new.id
                      WHERE bd_new.id = NEW.branch_department_id
                  )
            )
            OR EXISTS (
                SELECT 1 FROM user_roles ur
                WHERE ur.user_id = NEW.doctor_id
                  AND ur.role_id = 'doctor'
                  AND ur.hospital_id IS NOT NULL
                  AND ur.hospital_id != (
                      SELECT b_new.hospital_id
                      FROM branch_departments bd_new
                      JOIN branches b_new ON bd_new.branch_id = b_new.id
                      WHERE bd_new.id = NEW.branch_department_id
                  )
            )
            OR EXISTS (
                SELECT 1 FROM hospital_doctor_slugs hds
                WHERE hds.doctor_id = NEW.doctor_id
                  AND hds.hospital_id != (
                      SELECT b_new.hospital_id
                      FROM branch_departments bd_new
                      JOIN branches b_new ON bd_new.branch_id = b_new.id
                      WHERE bd_new.id = NEW.branch_department_id
                  )
            )
            BEGIN
                SELECT RAISE(ABORT, 'A doctor can belong to only one hospital and cannot be assigned across multiple hospitals.');
            END;

            CREATE TRIGGER IF NOT EXISTS trg_doctor_assignments_single_hospital_update
            BEFORE UPDATE OF doctor_id, branch_department_id ON doctor_assignments
            FOR EACH ROW
            WHEN (
                (SELECT d.hospital_id FROM doctors d WHERE d.id = NEW.doctor_id) IS NOT NULL
                AND (SELECT d.hospital_id FROM doctors d WHERE d.id = NEW.doctor_id) != (
                    SELECT b.hospital_id
                    FROM branch_departments bd
                    JOIN branches b ON bd.branch_id = b.id
                    WHERE bd.id = NEW.branch_department_id
                )
            )
            OR EXISTS (
                SELECT 1
                FROM doctor_assignments da2
                JOIN branch_departments bd2 ON da2.branch_department_id = bd2.id
                JOIN branches b2 ON bd2.branch_id = b2.id
                WHERE da2.doctor_id = NEW.doctor_id
                  AND da2.id != NEW.id
                  AND b2.hospital_id != (
                      SELECT b_new.hospital_id
                      FROM branch_departments bd_new
                      JOIN branches b_new ON bd_new.branch_id = b_new.id
                      WHERE bd_new.id = NEW.branch_department_id
                  )
            )
            BEGIN
                SELECT RAISE(ABORT, 'A doctor can belong to only one hospital and cannot be assigned across multiple hospitals.');
            END;

            CREATE TRIGGER IF NOT EXISTS trg_hds_single_hospital_insert
            BEFORE INSERT ON hospital_doctor_slugs
            FOR EACH ROW
            WHEN (
                (SELECT d.hospital_id FROM doctors d WHERE d.id = NEW.doctor_id) IS NOT NULL
                AND (SELECT d.hospital_id FROM doctors d WHERE d.id = NEW.doctor_id) != NEW.hospital_id
            )
            OR EXISTS (
                SELECT 1
                FROM doctor_assignments da
                JOIN branch_departments bd ON da.branch_department_id = bd.id
                JOIN branches b ON bd.branch_id = b.id
                WHERE da.doctor_id = NEW.doctor_id
                  AND b.hospital_id != NEW.hospital_id
            )
            OR EXISTS (
                SELECT 1 FROM user_roles ur
                WHERE ur.user_id = NEW.doctor_id
                  AND ur.role_id = 'doctor'
                  AND ur.hospital_id IS NOT NULL
                  AND ur.hospital_id != NEW.hospital_id
            )
            BEGIN
                SELECT RAISE(ABORT, 'A doctor can belong to only one hospital and cannot hold slugs in multiple hospitals.');
            END;

            CREATE TRIGGER IF NOT EXISTS trg_hds_single_hospital_update
            BEFORE UPDATE OF hospital_id, doctor_id ON hospital_doctor_slugs
            FOR EACH ROW
            WHEN (
                (SELECT d.hospital_id FROM doctors d WHERE d.id = NEW.doctor_id) IS NOT NULL
                AND (SELECT d.hospital_id FROM doctors d WHERE d.id = NEW.doctor_id) != NEW.hospital_id
            )
            OR EXISTS (
                SELECT 1
                FROM doctor_assignments da
                JOIN branch_departments bd ON da.branch_department_id = bd.id
                JOIN branches b ON bd.branch_id = b.id
                WHERE da.doctor_id = NEW.doctor_id
                  AND b.hospital_id != NEW.hospital_id
            )
            BEGIN
                SELECT RAISE(ABORT, 'A doctor can belong to only one hospital and cannot hold slugs in multiple hospitals.');
            END;

            CREATE TRIGGER IF NOT EXISTS trg_user_roles_doctor_single_hospital_insert
            BEFORE INSERT ON user_roles
            FOR EACH ROW
            WHEN NEW.role_id = 'doctor' AND NEW.hospital_id IS NOT NULL AND (
                (
                    (SELECT d.hospital_id FROM doctors d WHERE d.id = NEW.user_id) IS NOT NULL
                    AND (SELECT d.hospital_id FROM doctors d WHERE d.id = NEW.user_id) != NEW.hospital_id
                )
                OR EXISTS (
                    SELECT 1
                    FROM doctor_assignments da
                    JOIN branch_departments bd ON da.branch_department_id = bd.id
                    JOIN branches b ON bd.branch_id = b.id
                    WHERE da.doctor_id = NEW.user_id
                      AND b.hospital_id != NEW.hospital_id
                )
                OR EXISTS (
                    SELECT 1 FROM hospital_doctor_slugs hds
                    WHERE hds.doctor_id = NEW.user_id
                      AND hds.hospital_id != NEW.hospital_id
                )
            )
            BEGIN
                SELECT RAISE(ABORT, 'A doctor can belong to only one hospital and cannot hold doctor roles in multiple hospitals.');
            END;

            CREATE TRIGGER IF NOT EXISTS trg_user_roles_doctor_single_hospital_update
            BEFORE UPDATE OF user_id, role_id, hospital_id ON user_roles
            FOR EACH ROW
            WHEN NEW.role_id = 'doctor' AND NEW.hospital_id IS NOT NULL AND (
                (
                    (SELECT d.hospital_id FROM doctors d WHERE d.id = NEW.user_id) IS NOT NULL
                    AND (SELECT d.hospital_id FROM doctors d WHERE d.id = NEW.user_id) != NEW.hospital_id
                )
                OR EXISTS (
                    SELECT 1
                    FROM doctor_assignments da
                    JOIN branch_departments bd ON da.branch_department_id = bd.id
                    JOIN branches b ON bd.branch_id = b.id
                    WHERE da.doctor_id = NEW.user_id
                      AND b.hospital_id != NEW.hospital_id
                )
            )
            BEGIN
                SELECT RAISE(ABORT, 'A doctor can belong to only one hospital and cannot hold doctor roles in multiple hospitals.');
            END;
            """
        )

if __name__ == "__main__":
    print(f"Initializing database and applying Phase 2 migrations at: {DB_PATH}")
    init_db()
    print("Database schema successfully initialized and migrated.")

