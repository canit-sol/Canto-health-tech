import json
import secrets
from datetime import datetime, date, timedelta, timezone
from backend.database import get_db, init_db

def seed_database():
    """
    Seeds the SQLite database with comprehensive multi-hospital healthcare data:
    - 2 Independent Hospitals (CANTO Central Health & Apex Metro Care)
    - 4 Physical Branches (Indiranagar, Koramangala, HSR Layout, Whitefield)
    - Clinical Departments & Public Specialties
    - Multi-Tenant Demo Users & Roles (Super Admin, Hospital Admins, Branch Admin, Doctors, Patient)
    - Exclusive and Cross-Hospital Doctor Assignments with Facility-Specific Fees
    - Non-Overlapping Schedule Rules & Schedule Exceptions
    - Discrete Bookable Slots for Today and Next 5 Days
    - Historical Booked Appointment with Immutable Snapshots & Simulated WhatsApp Pass
    """
    init_db()

    now_iso = datetime.now(timezone.utc).isoformat()
    today = date.today()

    with get_db(immediate=True) as conn:
        print("[SEED] Seeding Roles...")
        roles = [
            ("super_admin", "Platform Super Administrator"),
            ("hospital_admin", "Hospital Enterprise Administrator"),
            ("branch_admin", "Branch Facility Manager"),
            ("doctor", "Licensed Medical Clinician"),
            ("patient", "Registered Patient Profile"),
        ]
        conn.executemany(
            "INSERT OR IGNORE INTO roles (id, description) VALUES (?, ?)",
            roles
        )

        print("[SEED] Seeding Clinical Specialties...")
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
            """
            INSERT OR IGNORE INTO specialities (id, name, slug, description, icon_name, is_active)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            specialities
        )

        print("[SEED] Seeding Medical Departments...")
        departments = [
            ("dept-1", "Department of Cardiology", "CARD", "Invasive and non-invasive cardiovascular medicine", 1),
            ("dept-2", "Department of Dermatology", "DERM", "General and aesthetic dermatologic care", 1),
            ("dept-3", "Department of Psychiatry & Behavioral Health", "PSYC", "Clinical psychiatry and behavioral therapies", 1),
            ("dept-4", "Department of Orthopedics", "ORTHO", "Surgical arthroscopy, joint care and rehabilitation", 1),
            ("dept-5", "Department of Internal Medicine", "MED", "General internal medicine and executive health", 1),
        ]
        conn.executemany(
            """
            INSERT OR IGNORE INTO departments (id, name, code, description, is_active)
            VALUES (?, ?, ?, ?, ?)
            """,
            departments
        )

        print("[SEED] Seeding Independent Hospital Networks...")
        hospitals = [
            (
                "hosp-1",
                "CANTO Central Health",
                "Canto Central Health & Research Institute Pvt Ltd",
                "REG-KA-2026-9812",
                "canto-central",
                "Academic tertiary healthcare network & precision wellness",
                "Flagship hospital providing multi-specialty clinical excellence, advanced diagnostics, and integrated digital care across Bengaluru.",
                "/CANTO.png",
                "https://images.unsplash.com/photo-1519494026892-80bbd2d6fd0d?auto=format&fit=crop&q=80&w=1200",
                "https://cantohealth.io",
                "care@cantohealth.io",
                "+91 80 4912 0000",
                "Bengaluru",
                "Karnataka",
                "560038",
                "Asia/Kolkata",
                json.dumps(["NABH", "NABL"]),
                1,
                now_iso,
                now_iso
            ),
            (
                "hosp-2",
                "Apex Metro Care",
                "Apex Metro Integrated Health Institute Ltd",
                "REG-KA-2026-4421",
                "apex-metro",
                "Advanced interventional medicine & robotic surgical institute",
                "Modern specialized hospital network catering to tech corridors with 24/7 cardiac ICU, sports medicine, and adolescent wellness.",
                "https://images.unsplash.com/photo-1584515979956-d9f6e5d09982?auto=format&fit=crop&q=80&w=260",
                "https://images.unsplash.com/photo-1586773860418-d37222d8fce3?auto=format&fit=crop&q=80&w=1200",
                "https://apexmetrocare.com",
                "contact@apexmetrocare.com",
                "+91 80 4421 9900",
                "Bengaluru",
                "Karnataka",
                "560102",
                "Asia/Kolkata",
                json.dumps(["JCI", "NABH"]),
                1,
                now_iso,
                now_iso
            )
        ]
        conn.executemany(
            """
            INSERT OR IGNORE INTO hospitals (
                id, name, legal_name, license_number, slug, tagline, description,
                logo_url, cover_image_url, website_url, contact_email, contact_phone,
                city, state, postal_code, timezone, accreditations, is_active, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            hospitals
        )

        print("[SEED] Seeding Physical Branches...")
        branches = [
            # CANTO Central Branches
            ("branch-1", "hosp-1", "Indiranagar Care Hub", "CANTO-BLR-01", "100 Feet Road, HAL 2nd Stage, Indiranagar", "Bengaluru", "Karnataka", "560038", "Asia/Kolkata", "+91 80 4912 0101", "indiranagar@cantohealth.io", 1, now_iso),
            ("branch-2", "hosp-1", "Koramangala Wellness Center", "CANTO-BLR-02", "80 Feet Road, 4th Block, Koramangala", "Bengaluru", "Karnataka", "560034", "Asia/Kolkata", "+91 80 4912 0102", "koramangala@cantohealth.io", 1, now_iso),
            # Apex Metro Branches
            ("branch-3", "hosp-2", "HSR Technology Park Clinic", "APEX-BLR-01", "Sector 3, 27th Main Road, HSR Layout", "Bengaluru", "Karnataka", "560102", "Asia/Kolkata", "+91 80 4421 0101", "hsr@apexmetrocare.com", 1, now_iso),
            ("branch-4", "hosp-2", "Whitefield Acute Care Pavilion", "APEX-BLR-02", "ITPL Main Road, EPIP Zone, Whitefield", "Bengaluru", "Karnataka", "560066", "Asia/Kolkata", "+91 80 4421 0102", "whitefield@apexmetrocare.com", 1, now_iso)
        ]
        conn.executemany(
            """
            INSERT OR IGNORE INTO branches (
                id, hospital_id, name, code, address_line1, city, state, postal_code, timezone, phone, email, is_active, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            branches
        )

        print("[SEED] Deploying Departments to Branches...")
        branch_departments = [
            ("bd-1", "branch-1", "dept-2", "Level 2, Suite 201", 1), # Indiranagar - Dermatology
            ("bd-2", "branch-1", "dept-1", "Level 3, Suite 302", 1), # Indiranagar - Cardiology
            ("bd-3", "branch-2", "dept-4", "Level 1, Ortho Wing", 1), # Koramangala - Orthopedics
            ("bd-4", "branch-3", "dept-3", "Tower B, 4th Floor", 1), # HSR - Psychiatry
            ("bd-5", "branch-4", "dept-1", "Pavilion A, Heart Ctr", 1), # Whitefield - Cardiology
            ("bd-6", "branch-4", "dept-4", "Pavilion B, Sports Med", 1), # Whitefield - Orthopedics
        ]
        conn.executemany(
            """
            INSERT OR IGNORE INTO branch_departments (id, branch_id, department_id, floor_location, is_active)
            VALUES (?, ?, ?, ?, ?)
            """,
            branch_departments
        )

        print("[SEED] Seeding Demo User Profiles...")
        profiles = [
            # Platform Super Admin
            ("usr-super-admin", "admin@cantohealth.io", "Siddharth", "Verma", "+91 98450 00001", "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=260", now_iso, now_iso),
            # CANTO Hospital Admin
            ("usr-canto-admin", "admin.canto@cantohealth.io", "Meera", "Nair", "+91 98450 00002", "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&q=80&w=260", now_iso, now_iso),
            # Apex Hospital Admin
            ("usr-apex-admin", "admin.apex@apexmetrocare.com", "Rajesh", "Kulkarni", "+91 98450 00003", "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&q=80&w=260", now_iso, now_iso),
            # Indiranagar Branch Admin
            ("usr-branch-admin", "branch.indiranagar@cantohealth.io", "Kavita", "Rao", "+91 98450 00004", "https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&q=80&w=260", now_iso, now_iso),
            # Patient Arjun Mehta
            ("usr-patient-arjun", "arjun.mehta@cantohealth.io", "Arjun", "Mehta", "+91 99001 23456", "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=260", now_iso, now_iso),
            # Doctor 1: Dr. Ananya Sharma (Dermatology)
            ("doc-1", "dr.ananya@cantohealth.io", "Dr. Ananya", "Sharma", "+91 98450 11223", "https://images.unsplash.com/photo-1559839734-2b71ea197ec2?auto=format&fit=crop&q=80&w=260", now_iso, now_iso),
            # Doctor 2: Dr. Rohit Menon (Cardiology - Cross-Hospital)
            ("doc-2", "dr.rohit@cantohealth.io", "Dr. Rohit", "Menon", "+91 98450 22334", "https://images.unsplash.com/photo-1622253692010-333f2da6031d?auto=format&fit=crop&q=80&w=260", now_iso, now_iso),
            # Doctor 3: Dr. Zara Khan (Psychiatry)
            ("doc-3", "dr.zara@cantohealth.io", "Dr. Zara", "Khan", "+91 98450 33445", "https://images.unsplash.com/photo-1594824813571-638f02638520?auto=format&fit=crop&q=80&w=260", now_iso, now_iso),
            # Doctor 4: Dr. Vikram Patil (Orthopedics - Cross-Hospital)
            ("doc-4", "dr.vikram@cantohealth.io", "Dr. Vikram", "Patil", "+91 98450 44556", "https://images.unsplash.com/photo-1537368910025-700350fe46c7?auto=format&fit=crop&q=80&w=260", now_iso, now_iso),
        ]
        conn.executemany(
            """
            INSERT OR IGNORE INTO profiles (id, email, first_name, last_name, phone, avatar_url, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            profiles
        )

        print("[SEED] Seeding User Roles (Tenant-Scoped RBAC)...")
        user_roles = [
            ("ur-1", "usr-super-admin", "super_admin", None, None, now_iso),
            ("ur-2", "usr-canto-admin", "hospital_admin", "hosp-1", None, now_iso),
            ("ur-3", "usr-apex-admin", "hospital_admin", "hosp-2", None, now_iso),
            ("ur-4", "usr-branch-admin", "branch_admin", "hosp-1", "branch-1", now_iso),
            ("ur-5", "usr-patient-arjun", "patient", None, None, now_iso),
            ("ur-6", "doc-1", "doctor", "hosp-1", "branch-1", now_iso),
            ("ur-7", "doc-2", "doctor", "hosp-1", "branch-1", now_iso),
            ("ur-8", "doc-3", "doctor", "hosp-2", "branch-3", now_iso),
            ("ur-9", "doc-4", "doctor", "hosp-1", "branch-2", now_iso),
        ]
        conn.executemany(
            """
            INSERT OR IGNORE INTO user_roles (id, user_id, role_id, hospital_id, branch_id, granted_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            user_roles
        )

        print("[SEED] Seeding Demo Sessions (Instant Local Auth)...")
        demo_sessions = [
            ("canto_sess_super_admin_test_token", "usr-super-admin", (datetime.now(timezone.utc) + timedelta(days=90)).isoformat(), now_iso),
            ("canto_sess_canto_admin_test_token", "usr-canto-admin", (datetime.now(timezone.utc) + timedelta(days=90)).isoformat(), now_iso),
            ("canto_sess_apex_admin_test_token", "usr-apex-admin", (datetime.now(timezone.utc) + timedelta(days=90)).isoformat(), now_iso),
            ("canto_sess_branch_admin_test_token", "usr-branch-admin", (datetime.now(timezone.utc) + timedelta(days=90)).isoformat(), now_iso),
            ("canto_sess_patient_arjun_test_token", "usr-patient-arjun", (datetime.now(timezone.utc) + timedelta(days=90)).isoformat(), now_iso),
            ("canto_sess_dr_ananya_test_token", "doc-1", (datetime.now(timezone.utc) + timedelta(days=90)).isoformat(), now_iso),
            ("canto_sess_dr_rohit_test_token", "doc-2", (datetime.now(timezone.utc) + timedelta(days=90)).isoformat(), now_iso),
            ("canto_sess_dr_zara_test_token", "doc-3", (datetime.now(timezone.utc) + timedelta(days=90)).isoformat(), now_iso),
            ("canto_sess_dr_vikram_test_token", "doc-4", (datetime.now(timezone.utc) + timedelta(days=90)).isoformat(), now_iso),
        ]
        conn.executemany(
            """
            INSERT OR IGNORE INTO user_sessions (token, user_id, expires_at, created_at)
            VALUES (?, ?, ?, ?)
            """,
            demo_sessions
        )

        print("[SEED] Seeding Patient Record...")
        conn.execute(
            """
            INSERT OR IGNORE INTO patients (
                id, date_of_birth, gender, blood_group, emergency_contact_name,
                emergency_contact_phone, allergies, medical_history_summary, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                "usr-patient-arjun",
                "2001-05-14",
                "male",
                "O+",
                "Kunal Mehta (Brother)",
                "+91 99001 88776",
                "Penicillin, Shellfish",
                "Occasional seasonal allergic rhinitis, marathon runner, no prior surgeries.",
                now_iso
            )
        )

        print("[SEED] Seeding Clinicians (Doctors)...")
        doctors = [
            ("doc-1", "KMC-78412-2017", "MBBS, MD (Dermatology), DNB", 9, "Specialist in adolescent acne protocols, barrier restoration, and minimally-invasive aesthetic dermatology.", 900.0, 1, now_iso),
            ("doc-2", "KMC-65921-2015", "MBBS, MD (General Medicine), DM (Cardiology)", 12, "Interventional and preventive cardiologist focusing on early arterial screening and dyslipidemia.", 1200.0, 1, now_iso),
            ("doc-3", "KMC-81203-2019", "MBBS, MD (Psychiatry), Fellowship Child & Adolescent", 7, "Youth-focused psychiatrist experienced in digital burnout, ADHD assessments, and compassion-focused psychotherapy.", 1400.0, 1, now_iso),
            ("doc-4", "KMC-54019-2012", "MBBS, MS (Orthopedics), MCh Sports Medicine", 14, "Consultant orthopedic and arthroscopic surgeon catering to modern runners, desk ergonomics, and knee preservation.", 1000.0, 1, now_iso),
        ]
        conn.executemany(
            """
            INSERT OR IGNORE INTO doctors (
                id, medical_license_number, qualification, experience_years, bio, consultation_fee, is_verified, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            doctors
        )

        print("[SEED] Linking Doctor Specialties...")
        doc_specialities = [
            ("ds-1", "doc-1", "spec-2", 1), # Dr. Ananya -> Dermatology
            ("ds-2", "doc-2", "spec-1", 1), # Dr. Rohit -> Cardiology
            ("ds-3", "doc-3", "spec-6", 1), # Dr. Zara -> Mental Health
            ("ds-4", "doc-4", "spec-4", 1), # Dr. Vikram -> Orthopedics
        ]
        conn.executemany(
            """
            INSERT OR IGNORE INTO doctor_specialities (id, doctor_id, speciality_id, is_primary)
            VALUES (?, ?, ?, ?)
            """,
            doc_specialities
        )

        print("[SEED] Seeding Doctor Assignments (Cross-Hospital Deployments)...")
        # Notice: Dr. Rohit (doc-2) practices at CANTO Central (bd-2) and Apex Metro (bd-5) with different fees!
        # Dr. Vikram (doc-4) practices at CANTO Central (bd-3) and Apex Metro (bd-6) with different fees!
        doctor_assignments = [
            # Dr. Ananya: Exclusive to CANTO Indiranagar (Dermatology)
            ("assign-1", "doc-1", "bd-1", 900.0, "both", "2026-01-01", None, 1, now_iso),
            # Dr. Rohit: CANTO Indiranagar (Cardiology) - Fee ₹1,200
            ("assign-2", "doc-2", "bd-2", 1200.0, "both", "2026-01-01", None, 1, now_iso),
            # Dr. Rohit: Apex Metro Whitefield (Cardiology) - Fee ₹1,500
            ("assign-3", "doc-2", "bd-5", 1500.0, "both", "2026-01-01", None, 1, now_iso),
            # Dr. Zara: Exclusive to Apex Metro HSR (Psychiatry) - Fee ₹1,400
            ("assign-4", "doc-3", "bd-4", 1400.0, "both", "2026-01-01", None, 1, now_iso),
            # Dr. Vikram: CANTO Koramangala (Orthopedics) - Fee ₹1,000
            ("assign-5", "doc-4", "bd-3", 1000.0, "in_person", "2026-01-01", None, 1, now_iso),
            # Dr. Vikram: Apex Metro Whitefield (Orthopedics) - Fee ₹1,300
            ("assign-6", "doc-4", "bd-6", 1300.0, "in_person", "2026-01-01", None, 1, now_iso),
        ]
        conn.executemany(
            """
            INSERT OR IGNORE INTO doctor_assignments (
                id, doctor_id, branch_department_id, consultation_fee, consultation_mode, start_date, end_date, is_active, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            doctor_assignments
        )

        print("[SEED] Seeding Recurring Weekly Schedule Rules (Non-Overlapping)...")
        # Day of week: 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat
        schedule_rules = [
            # Dr. Ananya (assign-1): Mon, Tue, Wed, Thu, Fri (09:30-13:00 morning, 16:00-19:00 evening)
            ("sr-1", "assign-1", 1, "morning", "09:30", "13:00", "11:15", "11:45", 20, 1),
            ("sr-2", "assign-1", 1, "evening", "16:00", "19:00", None, None, 20, 1),
            ("sr-3", "assign-1", 2, "morning", "09:30", "13:00", "11:15", "11:45", 20, 1),
            ("sr-4", "assign-1", 3, "morning", "09:30", "13:00", "11:15", "11:45", 20, 1),
            ("sr-5", "assign-1", 4, "morning", "09:30", "13:00", "11:15", "11:45", 20, 1),
            ("sr-6", "assign-1", 5, "morning", "09:30", "13:00", "11:15", "11:45", 20, 1),

            # Dr. Rohit (assign-2 at CANTO Indiranagar): Mon & Wed (09:30-13:30)
            ("sr-7", "assign-2", 1, "morning", "09:30", "13:30", None, None, 30, 1),
            ("sr-8", "assign-2", 3, "morning", "09:30", "13:30", None, None, 30, 1),

            # Dr. Rohit (assign-3 at Apex Whitefield): Tue & Thu (09:30-13:30) - Completely disjoint from assign-2!
            ("sr-9", "assign-3", 2, "morning", "09:30", "13:30", None, None, 30, 1),
            ("sr-10", "assign-3", 4, "morning", "09:30", "13:30", None, None, 30, 1),

            # Dr. Zara (assign-4 at Apex HSR): Mon, Wed, Fri (14:30-18:30)
            ("sr-11", "assign-4", 1, "evening", "14:30", "18:30", None, None, 45, 1),
            ("sr-12", "assign-4", 3, "evening", "14:30", "18:30", None, None, 45, 1),
            ("sr-13", "assign-4", 5, "evening", "14:30", "18:30", None, None, 45, 1),

            # Dr. Vikram (assign-5 at CANTO Koramangala): Mon & Fri (14:00-18:00)
            ("sr-14", "assign-5", 1, "evening", "14:00", "18:00", None, None, 20, 1),
            ("sr-15", "assign-5", 5, "evening", "14:00", "18:00", None, None, 20, 1),

            # Dr. Vikram (assign-6 at Apex Whitefield): Tue & Sat (10:00-14:00) - Disjoint!
            ("sr-16", "assign-6", 2, "morning", "10:00", "14:00", None, None, 20, 1),
            ("sr-17", "assign-6", 6, "morning", "10:00", "14:00", None, None, 20, 1),
        ]
        conn.executemany(
            """
            INSERT OR IGNORE INTO schedule_rules (
                id, doctor_assignment_id, day_of_week, session_type, start_time, end_time,
                break_start_time, break_end_time, slot_duration_minutes, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            schedule_rules
        )

        print("[SEED] Generating Discrete Appointment Slots for Next 5 Days...")
        slots = []
        for offset in range(5):
            slot_date = today + timedelta(days=offset)
            dow = (slot_date.weekday() + 1) % 7 # Python Monday=0 -> our Sun=0..Sat=6 mapping (weekday()+1)%7: Mon=1, Sun=0

            # Find active rules for this day of week
            cursor = conn.execute(
                "SELECT * FROM schedule_rules WHERE day_of_week = ? AND is_active = 1",
                (dow,)
            )
            rules_for_day = cursor.fetchall()

            for r in rules_for_day:
                assign_id = r["doctor_assignment_id"]
                dur = r["slot_duration_minutes"]
                start_h, start_m = map(int, r["start_time"].split(":"))
                end_h, end_m = map(int, r["end_time"].split(":"))

                curr_dt = datetime(slot_date.year, slot_date.month, slot_date.day, start_h, start_m)
                end_dt = datetime(slot_date.year, slot_date.month, slot_date.day, end_h, end_m)

                # Check break times if any
                break_start_dt = None
                break_end_dt = None
                if r["break_start_time"] and r["break_end_time"]:
                    bsh, bsm = map(int, r["break_start_time"].split(":"))
                    beh, bem = map(int, r["break_end_time"].split(":"))
                    break_start_dt = datetime(slot_date.year, slot_date.month, slot_date.day, bsh, bsm)
                    break_end_dt = datetime(slot_date.year, slot_date.month, slot_date.day, beh, bem)

                slot_idx = 0
                while curr_dt + timedelta(minutes=dur) <= end_dt:
                    slot_end = curr_dt + timedelta(minutes=dur)

                    # Skip if falls in break
                    is_in_break = False
                    if break_start_dt and break_end_dt:
                        if not (slot_end <= break_start_dt or curr_dt >= break_end_dt):
                            is_in_break = True

                    if not is_in_break:
                        slot_id = f"slot-{assign_id}-{slot_date.isoformat()}-{slot_idx}"
                        t_start = curr_dt.strftime("%H:%M")
                        t_end = slot_end.strftime("%H:%M")
                        utc_start = curr_dt.replace(tzinfo=timezone.utc).isoformat()
                        utc_end = slot_end.replace(tzinfo=timezone.utc).isoformat()

                        slots.append((
                            slot_id, assign_id, slot_date.isoformat(), t_start, t_end,
                            utc_start, utc_end, "available", None, now_iso
                        ))
                        slot_idx += 1

                    curr_dt = slot_end

        conn.executemany(
            """
            INSERT OR IGNORE INTO appointment_slots (
                id, doctor_assignment_id, slot_date, start_time, end_time,
                start_timestamp_utc, end_timestamp_utc, status, reserved_until, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            slots
        )
        print(f"Generated {len(slots)} discrete slots across active assignments.")

        print("[SEED] Seeding Realistic Confirmed Appointment with Immutable Snapshot...")
        # Reserve one slot for Arjun Mehta with Dr. Ananya Sharma today
        first_slot = conn.execute(
            """
            SELECT id, slot_date, start_time, end_time FROM appointment_slots
            WHERE doctor_assignment_id = 'assign-1' AND slot_date = ?
            ORDER BY start_time ASC LIMIT 1
            """,
            (today.isoformat(),)
        ).fetchone()

        if first_slot:
            booked_slot_id = first_slot["id"]
            # Mark slot booked
            conn.execute(
                "UPDATE appointment_slots SET status = 'booked' WHERE id = ?",
                (booked_slot_id,)
            )

            # Insert immutable appointment
            appt_id = "appt-demo-arjun-01"
            booking_ref = f"CANTO-{today.year}-X8F9"
            conn.execute(
                """
                INSERT OR IGNORE INTO appointments (
                    id, booking_reference, patient_id, doctor_id, hospital_id, branch_id,
                    doctor_assignment_id, slot_id, appointment_date, start_time, end_time,
                    consultation_type, consultation_fee, currency, status, chief_complaint,
                    symptoms, payment_status, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    appt_id,
                    booking_ref,
                    "usr-patient-arjun",
                    "doc-1",
                    "hosp-1",
                    "branch-1",
                    "assign-1",
                    booked_slot_id,
                    first_slot["slot_date"],
                    first_slot["start_time"],
                    first_slot["end_time"],
                    "in_person",
                    900.0,
                    "INR",
                    "confirmed",
                    "Acne vulgaris flare-up and persistent skin barrier sensitivity",
                    "Patient reports inflammatory papules on lower cheeks aggravated over the last 3 weeks.",
                    "paid",
                    now_iso,
                    now_iso
                )
            )

            # Insert Simulated WhatsApp Notification
            conn.execute(
                """
                INSERT OR IGNORE INTO whatsapp_notifications (
                    id, appointment_id, patient_id, patient_phone, template_id,
                    template_params, simulated_message_id, status, attempt_count,
                    submitted_at, delivered_at, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    "notif-demo-01",
                    appt_id,
                    "usr-patient-arjun",
                    "+91 99001 23456",
                    "canto_appointment_confirmed_v1",
                    json.dumps({
                        "patient_name": "Arjun",
                        "doctor_name": "Dr. Ananya Sharma",
                        "hospital_name": "CANTO Central Health",
                        "branch_name": "Indiranagar Care Hub",
                        "date": first_slot["slot_date"],
                        "time": first_slot["start_time"],
                        "booking_reference": booking_ref
                    }),
                    "sim_cpaas_9812401",
                    "delivered",
                    1,
                    now_iso,
                    now_iso,
                    now_iso
                )
            )

            # Insert Consultation Record
            conn.execute(
                """
                INSERT OR IGNORE INTO consultations (
                    id, appointment_id, patient_id, doctor_id, status, clinical_summary, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    "cons-demo-01",
                    appt_id,
                    "usr-patient-arjun",
                    "doc-1",
                    "in_progress",
                    "Initial dermatological evaluation for inflammatory papules on lower cheeks with mild erythema.",
                    now_iso,
                    now_iso
                )
            )

            # Insert SOAP Notes
            soap_notes = [
                ("note-1", "cons-demo-01", "subjective", "Patient reports 3-month history of inflammatory papules on cheeks. Active outdoor runner.", 0, now_iso),
                ("note-2", "cons-demo-01", "objective", "Grade II inflammatory papules with minimal post-inflammatory erythema. Normal barrier hydration otherwise.", 0, now_iso),
                ("note-3", "cons-demo-01", "assessment", "Acne vulgaris grade 2 with mild follicular hyperkeratosis.", 0, now_iso),
                ("note-4", "cons-demo-01", "plan", "Prescribed gentle non-foaming ceramide cleanser + Adapalene 0.1% gel on alternate nights. Follow up in 3 weeks.", 0, now_iso),
            ]
            conn.executemany(
                """
                INSERT OR IGNORE INTO consultation_notes (
                    id, consultation_id, soap_type, note_content, is_private_to_clinicians, created_at
                ) VALUES (?, ?, ?, ?, ?, ?)
                """,
                soap_notes
            )

    print("[SUCCESS] Seed script completed successfully! Persistent SQLite database populated.")

if __name__ == "__main__":
    seed_database()
