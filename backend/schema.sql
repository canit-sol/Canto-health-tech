-- ============================================================================
-- CANTO HEALTH FLOW — LOCAL SQLITE SCHEMA (POSTGRESQL-COMPATIBLE)
-- ============================================================================

PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

-- 1. HOSPITALS (Tenant Root Boundary)
CREATE TABLE IF NOT EXISTS hospitals (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    legal_name TEXT NOT NULL,
    license_number TEXT NOT NULL UNIQUE,
    slug TEXT NOT NULL UNIQUE,
    tagline TEXT,
    description TEXT,
    logo_url TEXT,
    cover_image_url TEXT,
    website_url TEXT,
    contact_email TEXT NOT NULL,
    contact_phone TEXT NOT NULL,
    city TEXT NOT NULL,
    state TEXT NOT NULL,
    postal_code TEXT,
    timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    accreditations TEXT NOT NULL DEFAULT '[]', -- JSON array string
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 2. BRANCHES (Physical Facility Nodes)
CREATE TABLE IF NOT EXISTS branches (
    id TEXT PRIMARY KEY,
    hospital_id TEXT NOT NULL REFERENCES hospitals(id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    code TEXT NOT NULL UNIQUE,
    address_line1 TEXT NOT NULL,
    city TEXT NOT NULL,
    state TEXT NOT NULL,
    postal_code TEXT NOT NULL,
    timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    phone TEXT NOT NULL,
    email TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);

-- 3. DEPARTMENTS (Medical Clinical Taxonomy)
CREATE TABLE IF NOT EXISTS departments (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    code TEXT NOT NULL UNIQUE,
    description TEXT,
    is_active INTEGER NOT NULL DEFAULT 1
);

-- 4. BRANCH_DEPARTMENTS (Junction: Branch Deployments)
CREATE TABLE IF NOT EXISTS branch_departments (
    id TEXT PRIMARY KEY,
    branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
    head_doctor_id TEXT,
    floor_location TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    UNIQUE(branch_id, department_id)
);

-- 5. SPECIALITIES (Public Discovery Taxonomy)
CREATE TABLE IF NOT EXISTS specialities (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    slug TEXT NOT NULL UNIQUE,
    description TEXT,
    icon_name TEXT NOT NULL DEFAULT 'Stethoscope',
    is_active INTEGER NOT NULL DEFAULT 1
);

-- 6. PROFILES (Identity Profiles)
CREATE TABLE IF NOT EXISTS profiles (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    phone TEXT,
    avatar_url TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 7. ROLES & USER_ROLES (Multi-Tenant RBAC)
CREATE TABLE IF NOT EXISTS roles (
    id TEXT PRIMARY KEY,
    description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_roles (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
    hospital_id TEXT REFERENCES hospitals(id) ON DELETE CASCADE,
    branch_id TEXT REFERENCES branches(id) ON DELETE CASCADE,
    granted_at TEXT NOT NULL,
    UNIQUE(user_id, role_id, hospital_id, branch_id)
);

-- 8. USER_SESSIONS (Local Session Management for Demo & Auth)
CREATE TABLE IF NOT EXISTS user_sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
);

-- 9. PATIENTS
CREATE TABLE IF NOT EXISTS patients (
    id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
    date_of_birth TEXT NOT NULL,
    gender TEXT NOT NULL,
    blood_group TEXT,
    emergency_contact_name TEXT,
    emergency_contact_phone TEXT,
    allergies TEXT,
    medical_history_summary TEXT,
    created_at TEXT NOT NULL
);

-- 10. DOCTORS
CREATE TABLE IF NOT EXISTS doctors (
    id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
    medical_license_number TEXT NOT NULL UNIQUE,
    qualification TEXT NOT NULL,
    experience_years INTEGER NOT NULL,
    bio TEXT,
    consultation_fee REAL NOT NULL, -- base fee
    is_verified INTEGER NOT NULL DEFAULT 1,
    registration_number TEXT,
    registration_council TEXT,
    registration_year INTEGER,
    registration_verified INTEGER NOT NULL DEFAULT 0,
    awards TEXT,
    memberships TEXT,
    qualifications_detail TEXT,
    social_links TEXT,
    show_social_public INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

-- 11. DOCTOR_SPECIALITIES (Junction)
CREATE TABLE IF NOT EXISTS doctor_specialities (
    id TEXT PRIMARY KEY,
    doctor_id TEXT NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
    speciality_id TEXT NOT NULL REFERENCES specialities(id) ON DELETE RESTRICT,
    is_primary INTEGER NOT NULL DEFAULT 0,
    UNIQUE(doctor_id, speciality_id)
);

-- 12. DOCTOR_ASSIGNMENTS (Doctor Deployments to Branch Departments)
CREATE TABLE IF NOT EXISTS doctor_assignments (
    id TEXT PRIMARY KEY,
    doctor_id TEXT NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
    branch_department_id TEXT NOT NULL REFERENCES branch_departments(id) ON DELETE RESTRICT,
    speciality_id TEXT REFERENCES specialities(id) ON DELETE SET NULL,
    consultation_fee REAL, -- facility-specific fee override
    consultation_mode TEXT NOT NULL DEFAULT 'both',
    start_date TEXT NOT NULL,
    end_date TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    UNIQUE(doctor_id, branch_department_id)
);

-- 13. SCHEDULE_RULES (Weekly Recurring Shift Patterns)
CREATE TABLE IF NOT EXISTS schedule_rules (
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

-- 14. SCHEDULE_EXCEPTIONS (Leaves, Holidays, Modified Hours, Breaks, Additional Sessions, Closures)
CREATE TABLE IF NOT EXISTS schedule_exceptions (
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

-- 15. APPOINTMENT_SLOTS (Discrete Bookable Time Slots)
CREATE TABLE IF NOT EXISTS appointment_slots (
    id TEXT PRIMARY KEY,
    doctor_assignment_id TEXT NOT NULL REFERENCES doctor_assignments(id) ON DELETE CASCADE,
    slot_date TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    start_timestamp_utc TEXT NOT NULL,
    end_timestamp_utc TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'reserved', 'booked', 'blocked')),
    reserved_until TEXT,
    created_at TEXT NOT NULL,
    UNIQUE(doctor_assignment_id, slot_date, start_time)
);

-- 16. APPOINTMENTS (Immutable Historical Bookings)
CREATE TABLE IF NOT EXISTS appointments (
    id TEXT PRIMARY KEY,
    booking_reference TEXT NOT NULL UNIQUE,
    digital_token TEXT,
    patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    doctor_id TEXT NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
    hospital_id TEXT NOT NULL REFERENCES hospitals(id) ON DELETE RESTRICT,
    branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
    doctor_assignment_id TEXT NOT NULL REFERENCES doctor_assignments(id) ON DELETE RESTRICT,
    slot_id TEXT NOT NULL REFERENCES appointment_slots(id) ON DELETE RESTRICT,
    appointment_date TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    consultation_type TEXT NOT NULL DEFAULT 'in_person',
    consultation_fee REAL NOT NULL, -- frozen at moment of booking
    currency TEXT NOT NULL DEFAULT 'INR',
    status TEXT NOT NULL DEFAULT 'confirmed' CHECK (
        status IN ('requested', 'confirmed', 'in_consultation', 'completed', 'cancelled', 'no_show')
    ),
    chief_complaint TEXT NOT NULL,
    symptoms TEXT,
    cancellation_reason TEXT,
    cancelled_at TEXT,
    cancelled_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
    payment_status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- Partial Unique Index (Prevents double bookings while allowing rebooking of cancelled slots)
CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_active_slot 
ON appointments(slot_id) 
WHERE status IN ('requested', 'confirmed', 'in_consultation', 'completed');

-- 17. WHATSAPP_NOTIFICATIONS (Local Simulated Outbox)
CREATE TABLE IF NOT EXISTS whatsapp_notifications (
    id TEXT PRIMARY KEY,
    appointment_id TEXT REFERENCES appointments(id) ON DELETE RESTRICT,
    patient_id TEXT NOT NULL,
    patient_phone TEXT NOT NULL,
    template_id TEXT NOT NULL,
    template_params TEXT NOT NULL, -- JSON string
    simulated_message_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'submitted', 'sent', 'delivered', 'read', 'failed')),
    attempt_count INTEGER NOT NULL DEFAULT 0,
    submitted_at TEXT,
    delivered_at TEXT,
    created_at TEXT NOT NULL
);

-- 18. CLINICAL CONSULTATIONS & SOAP NOTES (EHR)
CREATE TABLE IF NOT EXISTS consultations (
    id TEXT PRIMARY KEY,
    appointment_id TEXT NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE CASCADE,
    patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    doctor_id TEXT NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
    status TEXT NOT NULL DEFAULT 'in_progress',
    clinical_summary TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS consultation_notes (
    id TEXT PRIMARY KEY,
    consultation_id TEXT NOT NULL REFERENCES consultations(id) ON DELETE CASCADE,
    soap_type TEXT NOT NULL CHECK (soap_type IN ('subjective', 'objective', 'assessment', 'plan')),
    note_content TEXT NOT NULL,
    is_private_to_clinicians INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

-- Performance Indexes
CREATE INDEX IF NOT EXISTS idx_branches_hospital ON branches(hospital_id);
CREATE INDEX IF NOT EXISTS idx_doc_assign_doctor ON doctor_assignments(doctor_id);
CREATE INDEX IF NOT EXISTS idx_slots_assignment_date ON appointment_slots(doctor_assignment_id, slot_date, status);
CREATE INDEX IF NOT EXISTS idx_appt_patient ON appointments(patient_id, appointment_date DESC);
CREATE INDEX IF NOT EXISTS idx_appt_doctor ON appointments(doctor_id, appointment_date, status);
CREATE INDEX IF NOT EXISTS idx_appt_hospital ON appointments(hospital_id, appointment_date DESC);
CREATE INDEX IF NOT EXISTS idx_appt_branch ON appointments(branch_id, appointment_date DESC);
CREATE INDEX IF NOT EXISTS idx_user_roles_user ON user_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON user_sessions(token);
