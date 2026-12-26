"""
CANTO Health Tech — Zoho Catalyst Data Store Canonical Schema Definition
Strictly ordered in topological dependency levels (0 through 10).
Every table obeys Catalyst Data Store's max-2-unique-varchar column limit.
"""

TABLES_TOPOLOGICAL_ORDER = [
    # Level 0: Independent Taxonomy & Platform Config
    "roles",
    "departments",
    "specialities",
    "reserved_slugs",
    "integrations",

    # Level 1: Tenant Roots, Base Users & Keyword Index
    "hospitals",
    "users",
    "speciality_search_terms",
    "email_log",
    "hospital_requirements",

    # Level 2: Facilities, Clinical Identities, Sessions, Media & Audit Logs
    "hospital_licenses",
    "hospital_faqs",
    "branches",
    "hospital_specialities",
    "doctors",
    "patients",
    "user_sessions",
    "password_reset_tokens",
    "media_files",
    "login_logs",
    "audit_logs",

    # Level 3: Multi-Tenant RBAC, Slugs, CRM & Department Deployments
    "branch_departments",
    "branch_specialities",
    "hospital_admins",
    "user_roles",
    "doctor_specialities",
    "hospital_doctor_slugs",
    "slug_redirects",
    "crm_contacts",

    # Level 4: Doctor Contracts
    "doctor_assignments",

    # Level 5: Facility Calendars
    "calendars",

    # Level 6: Shift Rules, Exceptions & Discrete Slots
    "schedule_rules",
    "schedule_exceptions",
    "appointment_slots",

    # Level 7: Concurrency Locks & Appointments
    "slot_reservations",
    "appointments",

    # Level 8: Financials, EHR Encounters, Notifications & Logs
    "appointment_status_history",
    "payments",
    "consultations",
    "whatsapp_notifications",
    "integration_logs",
    "external_entity_mappings",

    # Level 9: SOAP Notes, Prescription Headers & Documents
    "consultation_notes",
    "prescriptions",
    "patient_documents",

    # Level 10: Pharmaceutical Line Items
    "prescription_items"
]

# Schema definitions with Catalyst Data Store column types and constraints
CATALYST_TABLE_SCHEMAS = {
    # LEVEL 0
    "roles": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 32, "is_unique": True, "is_mandatory": True},
            {"name": "role_name", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "description", "type": "Var Char", "max_length": 255, "is_mandatory": False}
        ]
    },
    "departments": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "name", "type": "Var Char", "max_length": 100, "is_unique": False, "is_mandatory": True},
            {"name": "code", "type": "Var Char", "max_length": 30, "is_unique": False, "is_mandatory": True},
            {"name": "description", "type": "Text", "is_mandatory": False},
            {"name": "icon_name", "type": "Var Char", "max_length": 50, "is_mandatory": False, "default": "Heart"},
            {"name": "hospital_id", "type": "Foreign Key", "parent_table": "hospitals", "is_mandatory": False},
            {"name": "is_active", "type": "Boolean", "is_mandatory": True, "default": True}
        ]
    },
    "specialities": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "name", "type": "Var Char", "max_length": 100, "is_unique": False, "is_mandatory": True},
            {"name": "slug", "type": "Var Char", "max_length": 100, "is_unique": False, "is_mandatory": True},
            {"name": "description", "type": "Text", "is_mandatory": False},
            {"name": "icon_name", "type": "Var Char", "max_length": 50, "is_mandatory": False, "default": "Stethoscope"},
            {"name": "hospital_id", "type": "Foreign Key", "parent_table": "hospitals", "is_mandatory": False},
            {"name": "is_active", "type": "Boolean", "is_mandatory": True, "default": True}
        ]
    },
    "reserved_slugs": {
        "columns": [
            {"name": "slug", "type": "Var Char", "max_length": 100, "is_unique": True, "is_mandatory": True},
            {"name": "reason", "type": "Var Char", "max_length": 255, "is_mandatory": False},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False}
        ]
    },
    "integrations": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "provider", "type": "Var Char", "max_length": 60, "is_mandatory": True},
            {"name": "configuration", "type": "Text", "is_mandatory": True},
            {"name": "status", "type": "Var Char", "max_length": 20, "is_mandatory": True, "default": "active"}
        ]
    },

    # LEVEL 1
    "hospitals": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "name", "type": "Var Char", "max_length": 150, "is_mandatory": True},
            {"name": "code", "type": "Var Char", "max_length": 30, "is_unique": False, "is_mandatory": True},
            {"name": "legal_name", "type": "Var Char", "max_length": 200, "is_mandatory": False},
            {"name": "license_number", "type": "Var Char", "max_length": 100, "is_unique": False, "is_mandatory": False},
            {"name": "slug", "type": "Var Char", "max_length": 100, "is_unique": True, "is_mandatory": True},
            {"name": "address", "type": "Text", "is_mandatory": False},
            {"name": "phone", "type": "Var Char", "max_length": 30, "is_mandatory": True},
            {"name": "contact_email", "type": "Var Char", "max_length": 150, "is_mandatory": True},
            {"name": "city", "type": "Var Char", "max_length": 80, "is_mandatory": True},
            {"name": "state", "type": "Var Char", "max_length": 80, "is_mandatory": False},
            {"name": "postal_code", "type": "Var Char", "max_length": 20, "is_mandatory": False},
            {"name": "timezone", "type": "Var Char", "max_length": 50, "is_mandatory": True, "default": "Asia/Kolkata"},
            {"name": "tagline", "type": "Var Char", "max_length": 255, "is_mandatory": False},
            {"name": "description", "type": "Text", "is_mandatory": False},
            {"name": "logo_url", "type": "Text", "is_mandatory": False},
            {"name": "cover_image_url", "type": "Text", "is_mandatory": False},
            {"name": "website_url", "type": "Var Char", "max_length": 255, "is_mandatory": False},
            {"name": "accreditations", "type": "Text", "is_mandatory": False, "default": "[]"},
            {"name": "quote", "type": "Text", "is_mandatory": False},
            {"name": "subtitle", "type": "Var Char", "max_length": 255, "is_mandatory": False},
            {"name": "about", "type": "Text", "is_mandatory": False},
            {"name": "hero_image_url", "type": "Text", "is_mandatory": False},
            {"name": "hero_layout", "type": "Var Char", "max_length": 20, "is_mandatory": False, "default": "image_right"},
            {"name": "highlights", "type": "Text", "is_mandatory": False, "default": "[]"},
            {"name": "focus_text", "type": "Text", "is_mandatory": False},
            {"name": "focus_image_url", "type": "Text", "is_mandatory": False},
            {"name": "landing_template", "type": "Var Char", "max_length": 50, "is_mandatory": False, "default": "default"},
            {"name": "is_published", "type": "Boolean", "is_mandatory": False, "default": False},
            {"name": "contact_phone", "type": "Var Char", "max_length": 30, "is_mandatory": False},
            {"name": "social_links", "type": "Text", "is_mandatory": False, "default": "{}"},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "updated_at", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "status", "type": "Var Char", "max_length": 20, "is_mandatory": True, "default": "active"},
            {"name": "is_active", "type": "Boolean", "is_mandatory": True, "default": True},
            {"name": "is_demo", "type": "Boolean", "is_mandatory": True, "default": False}
        ]
    },
    "users": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "role_id", "type": "Foreign Key", "parent_table": "roles", "is_mandatory": True},
            {"name": "auth_user_id", "type": "Var Char", "max_length": 64, "is_unique": False, "is_mandatory": False},
            {"name": "name", "type": "Var Char", "max_length": 150, "is_mandatory": True},
            {"name": "first_name", "type": "Var Char", "max_length": 80, "is_mandatory": False},
            {"name": "last_name", "type": "Var Char", "max_length": 80, "is_mandatory": False},
            {"name": "email", "type": "Var Char", "max_length": 150, "is_unique": True, "is_mandatory": True},
            {"name": "phone", "type": "Var Char", "max_length": 255, "is_mandatory": False},
            {"name": "avatar_url", "type": "Text", "is_mandatory": False},
            {"name": "password_hash", "type": "Var Char", "max_length": 255, "is_mandatory": False},
            {"name": "salt", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "username", "type": "Var Char", "max_length": 100, "is_mandatory": False},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "updated_at", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "last_login_at", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "failed_login_attempts", "type": "Int", "is_mandatory": False, "default": 0},
            {"name": "locked_until", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "is_active", "type": "Boolean", "is_mandatory": True, "default": True}
        ]
    },
    "email_log": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "recipient", "type": "Var Char", "max_length": 200, "is_mandatory": True},
            {"name": "template", "type": "Var Char", "max_length": 64, "is_mandatory": True},
            {"name": "status", "type": "Var Char", "max_length": 20, "is_mandatory": True},
            {"name": "error", "type": "Text", "is_mandatory": False},
            {"name": "attempts", "type": "Int", "is_mandatory": False, "default": 1},
            {"name": "sent_at", "type": "Var Char", "max_length": 64, "is_mandatory": True}
        ]
    },
    "hospital_requirements": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "hospital_id", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "hospital_slug", "type": "Var Char", "max_length": 80, "is_mandatory": False},
            {"name": "hospital_name", "type": "Var Char", "max_length": 150, "is_mandatory": True},
            {"name": "contact_person", "type": "Var Char", "max_length": 120, "is_mandatory": True},
            {"name": "designation", "type": "Var Char", "max_length": 120, "is_mandatory": False},
            {"name": "official_email", "type": "Var Char", "max_length": 254, "is_mandatory": True},
            {"name": "contact_number", "type": "Var Char", "max_length": 30, "is_mandatory": True},
            {"name": "city", "type": "Var Char", "max_length": 80, "is_mandatory": True},
            {"name": "state", "type": "Var Char", "max_length": 80, "is_mandatory": True},
            {"name": "branch_count", "type": "Var Char", "max_length": 32, "is_mandatory": False},
            {"name": "specialities_json", "type": "Text", "is_mandatory": False},
            {"name": "doctor_count", "type": "Var Char", "max_length": 32, "is_mandatory": False},
            {"name": "doctors_across_branches", "type": "Boolean", "is_mandatory": False, "default": False},
            {"name": "current_management_json", "type": "Text", "is_mandatory": False},
            {"name": "wants_online_booking", "type": "Boolean", "is_mandatory": False, "default": True},
            {"name": "wants_reschedule_cancel", "type": "Boolean", "is_mandatory": False, "default": True},
            {"name": "reminder_channels_json", "type": "Text", "is_mandatory": False},
            {"name": "doctors_manage_schedules", "type": "Boolean", "is_mandatory": False, "default": True},
            {"name": "wants_doctor_profiles", "type": "Boolean", "is_mandatory": False, "default": True},
            {"name": "doctors_access_appointments", "type": "Boolean", "is_mandatory": False, "default": True},
            {"name": "uses_his", "type": "Boolean", "is_mandatory": False, "default": False},
            {"name": "wants_his_integration", "type": "Var Char", "max_length": 20, "is_mandatory": False},
            {"name": "specific_requirements", "type": "Text", "is_mandatory": False},
            {"name": "additional_notes", "type": "Text", "is_mandatory": False},
            {"name": "status", "type": "Var Char", "max_length": 24, "is_mandatory": True, "default": "new"},
            {"name": "submission_key", "type": "Var Char", "max_length": 128, "is_mandatory": False},
            {"name": "dedupe_fingerprint", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "updated_at", "type": "Var Char", "max_length": 64, "is_mandatory": False}
        ]
    },
    "speciality_search_terms": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "speciality_id", "type": "Foreign Key", "parent_table": "specialities", "is_mandatory": True},
            {"name": "search_term", "type": "Var Char", "max_length": 100, "is_mandatory": True}
        ]
    },

    # LEVEL 2
    "hospital_licenses": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "hospital_id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "plan_name", "type": "Var Char", "max_length": 120, "is_mandatory": True},
            {"name": "max_doctors", "type": "Int", "is_mandatory": True},
            {"name": "valid_from", "type": "Var Char", "max_length": 32, "is_mandatory": False},
            {"name": "valid_until", "type": "Var Char", "max_length": 32, "is_mandatory": False},
            {"name": "status", "type": "Var Char", "max_length": 20, "is_mandatory": True, "default": "active"},
            {"name": "notes", "type": "Text", "is_mandatory": False},
            {"name": "warn_30d_sent", "type": "Boolean", "is_mandatory": False, "default": False},
            {"name": "warn_7d_sent", "type": "Boolean", "is_mandatory": False, "default": False},
            {"name": "warn_90pct_sent", "type": "Boolean", "is_mandatory": False, "default": False},
            {"name": "updated_by", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "updated_at", "type": "Var Char", "max_length": 64, "is_mandatory": False}
        ]
    },
    "hospital_faqs": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "hospital_id", "type": "Foreign Key", "parent_table": "hospitals", "is_mandatory": True},
            {"name": "question", "type": "Var Char", "max_length": 255, "is_mandatory": True},
            {"name": "answer", "type": "Text", "is_mandatory": True},
            {"name": "sort_order", "type": "Int", "is_mandatory": True, "default": 0},
            {"name": "is_published", "type": "Boolean", "is_mandatory": True, "default": True},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "updated_at", "type": "Var Char", "max_length": 64, "is_mandatory": False}
        ]
    },
    "branches": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "hospital_id", "type": "Foreign Key", "parent_table": "hospitals", "is_mandatory": True},
            {"name": "branch_name", "type": "Var Char", "max_length": 150, "is_mandatory": True},
            {"name": "code", "type": "Var Char", "max_length": 30, "is_unique": True, "is_mandatory": True},
            {"name": "address", "type": "Text", "is_mandatory": True},
            {"name": "city", "type": "Var Char", "max_length": 80, "is_mandatory": True},
            {"name": "state", "type": "Var Char", "max_length": 80, "is_mandatory": False},
            {"name": "postal_code", "type": "Var Char", "max_length": 20, "is_mandatory": False},
            {"name": "timezone", "type": "Var Char", "max_length": 50, "is_mandatory": True, "default": "Asia/Kolkata"},
            {"name": "phone", "type": "Var Char", "max_length": 30, "is_mandatory": True},
            {"name": "email", "type": "Var Char", "max_length": 150, "is_mandatory": False},
            {"name": "emergency24x7", "type": "Boolean", "is_mandatory": True, "default": True},
            {"name": "name", "type": "Var Char", "max_length": 150, "is_mandatory": False},
            {"name": "slug", "type": "Var Char", "max_length": 100, "is_mandatory": False},
            {"name": "address_line1", "type": "Text", "is_mandatory": False},
            {"name": "image_url", "type": "Text", "is_mandatory": False},
            {"name": "map_url", "type": "Text", "is_mandatory": False},
            {"name": "category", "type": "Var Char", "max_length": 120, "is_mandatory": False},
            {"name": "operating_hours", "type": "Var Char", "max_length": 120, "is_mandatory": False},
            {"name": "emergency_phone", "type": "Var Char", "max_length": 40, "is_mandatory": False},
            {"name": "description", "type": "Text", "is_mandatory": False},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "status", "type": "Var Char", "max_length": 20, "is_mandatory": True, "default": "active"},
            {"name": "is_active", "type": "Boolean", "is_mandatory": True, "default": True}
        ]
    },
    "hospital_specialities": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": False, "is_mandatory": True},
            {"name": "hospital_id", "type": "Foreign Key", "parent_table": "hospitals", "is_mandatory": True},
            {"name": "speciality_id", "type": "Foreign Key", "parent_table": "specialities", "is_mandatory": True},
            {"name": "name", "type": "Var Char", "max_length": 100, "is_mandatory": True},
            {"name": "slug", "type": "Var Char", "max_length": 100, "is_mandatory": True},
            {"name": "description", "type": "Text", "is_mandatory": False},
            {"name": "icon_name", "type": "Var Char", "max_length": 50, "is_mandatory": False, "default": "Stethoscope"},
            {"name": "is_active", "type": "Boolean", "is_mandatory": True, "default": True},
            {"name": "composite_key", "type": "Var Char", "max_length": 150, "is_unique": True, "is_mandatory": True},
            {"name": "name_key", "type": "Var Char", "max_length": 180, "is_unique": True, "is_mandatory": True},
            {"name": "slug_key", "type": "Var Char", "max_length": 180, "is_unique": False, "is_mandatory": True},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "updated_at", "type": "Var Char", "max_length": 64, "is_mandatory": False}
        ]
    },
    "doctors": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "user_id", "type": "Foreign Key", "parent_table": "users", "is_mandatory": True},
            {"name": "speciality_id", "type": "Foreign Key", "parent_table": "specialities", "is_mandatory": True},
            {"name": "registration_number", "type": "Var Char", "max_length": 255, "is_mandatory": False},
            {"name": "registration_council", "type": "Var Char", "max_length": 150, "is_mandatory": False},
            {"name": "registration_year", "type": "Int", "is_mandatory": False},
            {"name": "registration_verified", "type": "Boolean", "is_mandatory": True, "default": False},
            {"name": "medical_license_number", "type": "Var Char", "max_length": 255, "is_unique": True, "is_mandatory": False},
            {"name": "qualification", "type": "Var Char", "max_length": 200, "is_mandatory": True},
            {"name": "experience", "type": "Int", "is_mandatory": True, "default": 0},
            {"name": "bio", "type": "Text", "is_mandatory": False},
            {"name": "consultation_fee", "type": "Double", "is_mandatory": False},
            {"name": "status", "type": "Var Char", "max_length": 20, "is_mandatory": True, "default": "active"},
            {"name": "is_verified", "type": "Boolean", "is_mandatory": True, "default": True},
            {"name": "awards", "type": "Text", "is_mandatory": False, "default": "[]"},
            {"name": "memberships", "type": "Text", "is_mandatory": False, "default": "[]"},
            {"name": "qualifications_detail", "type": "Text", "is_mandatory": False, "default": "[]"},
            {"name": "social_links", "type": "Text", "is_mandatory": False, "default": "{}"},
            {"name": "show_social_public", "type": "Boolean", "is_mandatory": True, "default": False},
            {"name": "time_off_until", "type": "Date", "is_mandatory": False},
            {"name": "designation", "type": "Var Char", "max_length": 150, "is_mandatory": False, "default": "Consultant Specialist"},
            {"name": "title", "type": "Var Char", "max_length": 30, "is_mandatory": False, "default": "Dr."},
            {"name": "languages", "type": "Text", "is_mandatory": False, "default": "[]"},
            {"name": "areas_of_expertise", "type": "Text", "is_mandatory": False, "default": "[]"},
            {"name": "conditions_treated", "type": "Text", "is_mandatory": False, "default": "[]"},
            {"name": "procedures_offered", "type": "Text", "is_mandatory": False, "default": "[]"},
            {"name": "clinical_background", "type": "Text", "is_mandatory": False},
            {"name": "follow_up_policy", "type": "Text", "is_mandatory": False, "default": "{}"},
            {"name": "public_contact", "type": "Text", "is_mandatory": False, "default": "{}"},
            {"name": "hospital_id", "type": "Foreign Key", "parent_table": "hospitals", "is_mandatory": False},
            {"name": "experience_years", "type": "Int", "is_mandatory": False, "default": 0},
            {"name": "avatar_url", "type": "Text", "is_mandatory": False},
            {"name": "follow_up_days", "type": "Int", "is_mandatory": False},
            {"name": "follow_up_fee", "type": "Double", "is_mandatory": False},
            {"name": "linkedin_url", "type": "Text", "is_mandatory": False},
            {"name": "instagram_url", "type": "Text", "is_mandatory": False},
            {"name": "instagram_bio", "type": "Var Char", "max_length": 150, "is_mandatory": False},
            {"name": "facebook_url", "type": "Text", "is_mandatory": False},
            {"name": "x_url", "type": "Text", "is_mandatory": False},
            {"name": "youtube_url", "type": "Text", "is_mandatory": False},
            {"name": "website_url", "type": "Text", "is_mandatory": False},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False}
        ]
    },
    "patients": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "user_id", "type": "Foreign Key", "parent_table": "users", "is_mandatory": True},
            {"name": "name", "type": "Var Char", "max_length": 255, "is_mandatory": True},
            {"name": "date_of_birth", "type": "Date", "is_mandatory": True},
            {"name": "gender", "type": "Var Char", "max_length": 20, "is_mandatory": True},
            {"name": "phone", "type": "Var Char", "max_length": 255, "is_mandatory": True},
            {"name": "email", "type": "Var Char", "max_length": 255, "is_mandatory": False},
            {"name": "city", "type": "Var Char", "max_length": 80, "is_mandatory": False},
            {"name": "blood_group", "type": "Var Char", "max_length": 10, "is_mandatory": False},
            {"name": "emergency_contact_name", "type": "Var Char", "max_length": 255, "is_mandatory": False},
            {"name": "emergency_contact_phone", "type": "Var Char", "max_length": 255, "is_mandatory": False},
            {"name": "allergies", "type": "Text", "is_mandatory": False},
            {"name": "medical_history_summary", "type": "Text", "is_mandatory": False},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "is_demo", "type": "Boolean", "is_mandatory": True, "default": False}
        ]
    },
    "user_sessions": {
        "columns": [
            {"name": "token", "type": "Var Char", "max_length": 160, "is_unique": True, "is_mandatory": True},
            {"name": "user_id", "type": "Foreign Key", "parent_table": "users", "is_mandatory": True},
            {"name": "expires_at", "type": "Var Char", "max_length": 64, "is_mandatory": True},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False}
        ]
    },
    "password_reset_tokens": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "user_id", "type": "Foreign Key", "parent_table": "users", "is_mandatory": True},
            {"name": "token", "type": "Var Char", "max_length": 160, "is_unique": True, "is_mandatory": True},
            {"name": "token_type", "type": "Var Char", "max_length": 32, "is_mandatory": False, "default": "reset"},
            {"name": "expires_at", "type": "Var Char", "max_length": 64, "is_mandatory": True},
            {"name": "used_at", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False}
        ]
    },
    "media_files": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "storage_key", "type": "Var Char", "max_length": 255, "is_unique": True, "is_mandatory": True},
            {"name": "bucket_name", "type": "Var Char", "max_length": 120, "is_mandatory": True},
            {"name": "entity_type", "type": "Var Char", "max_length": 40, "is_mandatory": False},
            {"name": "entity_id", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "hospital_id", "type": "Foreign Key", "parent_table": "hospitals", "is_mandatory": False},
            {"name": "original_filename", "type": "Var Char", "max_length": 255, "is_mandatory": False},
            {"name": "content_type", "type": "Var Char", "max_length": 100, "is_mandatory": True},
            {"name": "size_bytes", "type": "BigInt", "is_mandatory": True},
            {"name": "uploaded_by", "type": "Foreign Key", "parent_table": "users", "is_mandatory": False},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False}
        ]
    },
    "login_logs": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "user_id", "type": "Foreign Key", "parent_table": "users", "is_mandatory": False},
            {"name": "login_time", "type": "DateTime", "is_mandatory": True},
            {"name": "ip_address", "type": "Var Char", "max_length": 45, "is_mandatory": False},
            {"name": "user_agent", "type": "Var Char", "max_length": 255, "is_mandatory": False},
            {"name": "status", "type": "Var Char", "max_length": 20, "is_mandatory": True},
            {"name": "failure_reason", "type": "Var Char", "max_length": 100, "is_mandatory": False}
        ]
    },
    "audit_logs": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "user_id", "type": "Foreign Key", "parent_table": "users", "is_mandatory": False},
            {"name": "action", "type": "Var Char", "max_length": 20, "is_mandatory": True},
            {"name": "entity_type", "type": "Var Char", "max_length": 50, "is_mandatory": True},
            {"name": "entity_id", "type": "Var Char", "max_length": 64, "is_mandatory": True},
            {"name": "old_values", "type": "Text", "is_mandatory": False},
            {"name": "new_values", "type": "Text", "is_mandatory": False},
            {"name": "ip_address", "type": "Var Char", "max_length": 45, "is_mandatory": False}
        ]
    },

    # LEVEL 3
    "branch_departments": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "branch_id", "type": "Foreign Key", "parent_table": "branches", "is_mandatory": True},
            {"name": "department_id", "type": "Foreign Key", "parent_table": "departments", "is_mandatory": True},
            {"name": "head_doctor_id", "type": "Foreign Key", "parent_table": "doctors", "is_mandatory": False},
            {"name": "floor_location", "type": "Var Char", "max_length": 80, "is_mandatory": False},
            {"name": "composite_key", "type": "Var Char", "max_length": 150, "is_unique": True, "is_mandatory": True},
            {"name": "status", "type": "Var Char", "max_length": 20, "is_mandatory": True, "default": "active"},
            {"name": "is_active", "type": "Boolean", "is_mandatory": True, "default": True}
        ]
    },
    "branch_specialities": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "hospital_id", "type": "Var Char", "max_length": 64, "is_mandatory": True},
            {"name": "branch_id", "type": "Var Char", "max_length": 64, "is_mandatory": True},
            {"name": "speciality_id", "type": "Var Char", "max_length": 64, "is_mandatory": True},
            {"name": "composite_key", "type": "Var Char", "max_length": 150, "is_unique": True, "is_mandatory": True},
            {"name": "is_active", "type": "Boolean", "is_mandatory": True, "default": True},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False}
        ]
    },
    "hospital_admins": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "user_id", "type": "Foreign Key", "parent_table": "users", "is_mandatory": True},
            {"name": "hospital_id", "type": "Foreign Key", "parent_table": "hospitals", "is_mandatory": True},
            {"name": "branch_id", "type": "Foreign Key", "parent_table": "branches", "is_mandatory": False},
            {"name": "role", "type": "Var Char", "max_length": 40, "is_mandatory": True},
            {"name": "permissions", "type": "Text", "is_mandatory": False, "default": "[]"},
            {"name": "invitation_token", "type": "Var Char", "max_length": 128, "is_unique": True, "is_mandatory": False},
            {"name": "invitation_expires_at", "type": "DateTime", "is_mandatory": False},
            {"name": "invited_by_user_id", "type": "Foreign Key", "parent_table": "users", "is_mandatory": False},
            {"name": "status", "type": "Var Char", "max_length": 20, "is_mandatory": True, "default": "active"}
        ]
    },
    "user_roles": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "user_id", "type": "Foreign Key", "parent_table": "users", "is_mandatory": True},
            {"name": "role_id", "type": "Foreign Key", "parent_table": "roles", "is_mandatory": True},
            {"name": "hospital_id", "type": "Foreign Key", "parent_table": "hospitals", "is_mandatory": False},
            {"name": "branch_id", "type": "Foreign Key", "parent_table": "branches", "is_mandatory": False},
            {"name": "composite_key", "type": "Var Char", "max_length": 150, "is_unique": True, "is_mandatory": True},
            {"name": "granted_at", "type": "DateTime", "is_mandatory": True}
        ]
    },
    "doctor_specialities": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "doctor_id", "type": "Foreign Key", "parent_table": "doctors", "is_mandatory": True},
            {"name": "speciality_id", "type": "Foreign Key", "parent_table": "specialities", "is_mandatory": True},
            {"name": "hospital_id", "type": "Foreign Key", "parent_table": "hospitals", "is_mandatory": False},
            {"name": "is_primary", "type": "Boolean", "is_mandatory": True, "default": False},
            {"name": "is_active", "type": "Boolean", "is_mandatory": True, "default": True},
            {"name": "composite_key", "type": "Var Char", "max_length": 150, "is_unique": True, "is_mandatory": True}
        ]
    },
    "hospital_doctor_slugs": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": False, "is_mandatory": True},
            {"name": "hospital_id", "type": "Foreign Key", "parent_table": "hospitals", "is_mandatory": True},
            {"name": "doctor_id", "type": "Foreign Key", "parent_table": "doctors", "is_unique": True, "is_mandatory": True},
            {"name": "slug", "type": "Var Char", "max_length": 120, "is_mandatory": True},
            {"name": "composite_key", "type": "Var Char", "max_length": 180, "is_unique": True, "is_mandatory": True},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False}
        ]
    },
    "slug_redirects": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "entity_type", "type": "Var Char", "max_length": 30, "is_mandatory": True},
            {"name": "hospital_id", "type": "Foreign Key", "parent_table": "hospitals", "is_mandatory": False},
            {"name": "old_slug", "type": "Var Char", "max_length": 120, "is_mandatory": True},
            {"name": "new_slug", "type": "Var Char", "max_length": 120, "is_mandatory": True},
            {"name": "entity_id", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "composite_key", "type": "Var Char", "max_length": 200, "is_unique": True, "is_mandatory": True},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False}
        ]
    },
    "crm_contacts": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "hospital_id", "type": "Foreign Key", "parent_table": "hospitals", "is_mandatory": True},
            {"name": "branch_id", "type": "Foreign Key", "parent_table": "branches", "is_mandatory": False},
            {"name": "doctor_id", "type": "Foreign Key", "parent_table": "doctors", "is_mandatory": False},
            {"name": "name", "type": "Var Char", "max_length": 150, "is_mandatory": True},
            {"name": "phone", "type": "Var Char", "max_length": 40, "is_mandatory": True},
            {"name": "email", "type": "Var Char", "max_length": 150, "is_mandatory": False},
            {"name": "source", "type": "Var Char", "max_length": 60, "is_mandatory": False, "default": "patient_booking"},
            {"name": "booking_count", "type": "Int", "is_mandatory": False, "default": 1},
            {"name": "last_booking_date", "type": "Var Char", "max_length": 32, "is_mandatory": False},
            {"name": "composite_key", "type": "Var Char", "max_length": 150, "is_unique": True, "is_mandatory": True},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "updated_at", "type": "Var Char", "max_length": 64, "is_mandatory": False}
        ]
    },

    # LEVEL 4
    "doctor_assignments": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "doctor_id", "type": "Foreign Key", "parent_table": "doctors", "is_mandatory": True},
            {"name": "branch_department_id", "type": "Foreign Key", "parent_table": "branch_departments", "is_mandatory": True},
            {"name": "branch_id", "type": "Foreign Key", "parent_table": "branches", "is_mandatory": False},
            {"name": "speciality_id", "type": "Foreign Key", "parent_table": "specialities", "is_mandatory": False},
            {"name": "consultation_fee", "type": "Double", "is_mandatory": False},
            {"name": "follow_up_days", "type": "Int", "is_mandatory": False},
            {"name": "follow_up_fee", "type": "Double", "is_mandatory": False},
            {"name": "consultation_mode", "type": "Var Char", "max_length": 20, "is_mandatory": True, "default": "both"},
            {"name": "start_date", "type": "Date", "is_mandatory": True},
            {"name": "end_date", "type": "Date", "is_mandatory": False},
            {"name": "composite_key", "type": "Var Char", "max_length": 150, "is_unique": True, "is_mandatory": True},
            {"name": "designation", "type": "Var Char", "max_length": 150, "is_mandatory": False},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "status", "type": "Var Char", "max_length": 20, "is_mandatory": True, "default": "active"},
            {"name": "is_active", "type": "Boolean", "is_mandatory": True, "default": True}
        ]
    },

    # LEVEL 5
    "calendars": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "doctor_assignment_id", "type": "Foreign Key", "parent_table": "doctor_assignments", "is_mandatory": True},
            {"name": "hospital_id", "type": "Foreign Key", "parent_table": "hospitals", "is_mandatory": True},
            {"name": "branch_id", "type": "Foreign Key", "parent_table": "branches", "is_mandatory": True},
            {"name": "department_id", "type": "Foreign Key", "parent_table": "departments", "is_mandatory": True},
            {"name": "doctor_id", "type": "Foreign Key", "parent_table": "doctors", "is_mandatory": True},
            {"name": "time_slots", "type": "Text", "is_mandatory": False, "default": "[]"},
            {"name": "slot_duration", "type": "Int", "is_mandatory": True, "default": 20},
            {"name": "status", "type": "Var Char", "max_length": 20, "is_mandatory": True, "default": "active"}
        ]
    },

    # LEVEL 6
    "schedule_rules": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "calendar_id", "type": "Foreign Key", "parent_table": "calendars", "is_mandatory": True},
            {"name": "doctor_assignment_id", "type": "Foreign Key", "parent_table": "doctor_assignments", "is_mandatory": True},
            {"name": "weekday", "type": "Int", "is_mandatory": True},
            {"name": "session", "type": "Var Char", "max_length": 30, "is_mandatory": True},
            {"name": "start_time", "type": "Var Char", "max_length": 10, "is_mandatory": True},
            {"name": "end_time", "type": "Var Char", "max_length": 10, "is_mandatory": True},
            {"name": "break_start_time", "type": "Var Char", "max_length": 10, "is_mandatory": False},
            {"name": "break_end_time", "type": "Var Char", "max_length": 10, "is_mandatory": False},
            {"name": "slot_duration", "type": "Int", "is_mandatory": True, "default": 20},
            {"name": "effective_from", "type": "Date", "is_mandatory": False},
            {"name": "effective_to", "type": "Date", "is_mandatory": False},
            {"name": "day_of_week", "type": "Int", "is_mandatory": False},
            {"name": "session_type", "type": "Var Char", "max_length": 30, "is_mandatory": False},
            {"name": "slot_duration_minutes", "type": "Int", "is_mandatory": False, "default": 20},
            {"name": "effective_start_date", "type": "Var Char", "max_length": 32, "is_mandatory": False},
            {"name": "effective_end_date", "type": "Var Char", "max_length": 32, "is_mandatory": False},
            {"name": "composite_key", "type": "Var Char", "max_length": 150, "is_unique": True, "is_mandatory": True},
            {"name": "is_active", "type": "Boolean", "is_mandatory": True, "default": True}
        ]
    },
    "schedule_exceptions": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "calendar_id", "type": "Foreign Key", "parent_table": "calendars", "is_mandatory": False},
            {"name": "doctor_assignment_id", "type": "Foreign Key", "parent_table": "doctor_assignments", "is_mandatory": False},
            {"name": "hospital_id", "type": "Foreign Key", "parent_table": "hospitals", "is_mandatory": False},
            {"name": "branch_id", "type": "Foreign Key", "parent_table": "branches", "is_mandatory": False},
            {"name": "exception_date", "type": "Date", "is_mandatory": True},
            {"name": "exception_type", "type": "Var Char", "max_length": 30, "is_mandatory": True},
            {"name": "start_time", "type": "Var Char", "max_length": 10, "is_mandatory": False},
            {"name": "end_time", "type": "Var Char", "max_length": 10, "is_mandatory": False},
            {"name": "session_type", "type": "Var Char", "max_length": 30, "is_mandatory": False},
            {"name": "slot_duration_minutes", "type": "Int", "is_mandatory": False},
            {"name": "break_start_time", "type": "Var Char", "max_length": 10, "is_mandatory": False},
            {"name": "break_end_time", "type": "Var Char", "max_length": 10, "is_mandatory": False},
            {"name": "reason", "type": "Var Char", "max_length": 255, "is_mandatory": False},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "is_facility_closure", "type": "Boolean", "is_mandatory": True, "default": False}
        ]
    },
    "appointment_slots": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "calendar_id", "type": "Foreign Key", "parent_table": "calendars", "is_mandatory": True},
            {"name": "doctor_assignment_id", "type": "Foreign Key", "parent_table": "doctor_assignments", "is_mandatory": True},
            {"name": "slot_date", "type": "Date", "is_mandatory": True},
            {"name": "start_time", "type": "Var Char", "max_length": 10, "is_mandatory": True},
            {"name": "end_time", "type": "Var Char", "max_length": 10, "is_mandatory": True},
            {"name": "start_timestamp_utc", "type": "DateTime", "is_mandatory": True},
            {"name": "end_timestamp_utc", "type": "DateTime", "is_mandatory": True},
            {"name": "status", "type": "Var Char", "max_length": 20, "is_mandatory": True, "default": "available"},
            {"name": "reservation_token", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "reserved_by", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "reserved_until", "type": "DateTime", "is_mandatory": False},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "composite_key", "type": "Var Char", "max_length": 150, "is_unique": True, "is_mandatory": True}
        ]
    },

    # LEVEL 7
    "slot_reservations": {
        "columns": [
            {"name": "slot_rowid", "type": "Foreign Key", "parent_table": "appointment_slots", "is_unique": True, "is_mandatory": True},
            {"name": "reservation_token", "type": "Var Char", "max_length": 64, "is_mandatory": True},
            {"name": "appointment_id", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "reserved_at", "type": "DateTime", "is_mandatory": True}
        ]
    },
    "appointments": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "booking_reference", "type": "Var Char", "max_length": 24, "is_unique": True, "is_mandatory": True},
            {"name": "digital_token", "type": "Var Char", "max_length": 10, "is_mandatory": False},
            {"name": "patient_id", "type": "Foreign Key", "parent_table": "patients", "is_mandatory": True},
            {"name": "doctor_id", "type": "Foreign Key", "parent_table": "doctors", "is_mandatory": True},
            {"name": "hospital_id", "type": "Foreign Key", "parent_table": "hospitals", "is_mandatory": True},
            {"name": "branch_id", "type": "Foreign Key", "parent_table": "branches", "is_mandatory": True},
            {"name": "calendar_id", "type": "Foreign Key", "parent_table": "calendars", "is_mandatory": True},
            {"name": "slot_id", "type": "Foreign Key", "parent_table": "appointment_slots", "is_mandatory": True},
            {"name": "appointment_date", "type": "Date", "is_mandatory": True},
            {"name": "time_slot", "type": "Var Char", "max_length": 20, "is_mandatory": True},
            {"name": "start_time", "type": "Var Char", "max_length": 10, "is_mandatory": True},
            {"name": "end_time", "type": "Var Char", "max_length": 10, "is_mandatory": True},
            {"name": "consultation_type", "type": "Var Char", "max_length": 20, "is_mandatory": True, "default": "in_person"},
            {"name": "consultation_fee", "type": "Double", "is_mandatory": False},
            {"name": "currency", "type": "Var Char", "max_length": 3, "is_mandatory": True, "default": "INR"},
            {"name": "status", "type": "Var Char", "max_length": 20, "is_mandatory": True, "default": "booked"},
            {"name": "reason", "type": "Text", "is_mandatory": True},
            {"name": "symptoms", "type": "Text", "is_mandatory": False},
            {"name": "cancellation_reason", "type": "Text", "is_mandatory": False},
            {"name": "cancelled_at", "type": "DateTime", "is_mandatory": False},
            {"name": "cancelled_by", "type": "Foreign Key", "parent_table": "users", "is_mandatory": False},
            {"name": "payment_status", "type": "Var Char", "max_length": 20, "is_mandatory": True, "default": "pending"},
            {"name": "is_demo", "type": "Boolean", "is_mandatory": True, "default": False},
            {"name": "patient_first_name", "type": "Var Char", "max_length": 255, "is_mandatory": False},
            {"name": "patient_last_name", "type": "Var Char", "max_length": 255, "is_mandatory": False},
            {"name": "patient_name", "type": "Var Char", "max_length": 255, "is_mandatory": False},
            {"name": "patient_phone", "type": "Var Char", "max_length": 255, "is_mandatory": False},
            {"name": "patient_email", "type": "Var Char", "max_length": 255, "is_mandatory": False},
            {"name": "patient_notes", "type": "Text", "is_mandatory": False},
            {"name": "chief_complaint", "type": "Text", "is_mandatory": False},
            {"name": "doctor_assignment_id", "type": "Foreign Key", "parent_table": "doctor_assignments", "is_mandatory": False},
            {"name": "patient_age", "type": "Int", "is_mandatory": False},
            {"name": "patient_gender", "type": "Var Char", "max_length": 20, "is_mandatory": False},
            {"name": "patient_city", "type": "Var Char", "max_length": 100, "is_mandatory": False},
            {"name": "patient_pin_code", "type": "Var Char", "max_length": 10, "is_mandatory": False},
            {"name": "whatsapp_consent", "type": "Boolean", "is_mandatory": False, "default": False},
            {"name": "whatsapp_consent_at", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "booking_for_self", "type": "Boolean", "is_mandatory": False, "default": True},
            {"name": "speciality_id", "type": "Foreign Key", "parent_table": "specialities", "is_mandatory": False},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "updated_at", "type": "Var Char", "max_length": 64, "is_mandatory": False}
        ]
    },

    # LEVEL 8
    "appointment_status_history": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "appointment_id", "type": "Foreign Key", "parent_table": "appointments", "is_mandatory": True},
            {"name": "old_status", "type": "Var Char", "max_length": 20, "is_mandatory": False},
            {"name": "new_status", "type": "Var Char", "max_length": 20, "is_mandatory": True},
            {"name": "changed_by", "type": "Foreign Key", "parent_table": "users", "is_mandatory": False},
            {"name": "changed_at", "type": "DateTime", "is_mandatory": True}
        ]
    },
    "payments": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "appointment_id", "type": "Foreign Key", "parent_table": "appointments", "is_mandatory": True},
            {"name": "patient_id", "type": "Foreign Key", "parent_table": "patients", "is_mandatory": True},
            {"name": "hospital_id", "type": "Foreign Key", "parent_table": "hospitals", "is_mandatory": True},
            {"name": "currency", "type": "Var Char", "max_length": 3, "is_mandatory": True, "default": "INR"},
            {"name": "amount", "type": "Double", "is_mandatory": True},
            {"name": "tax_amount", "type": "Double", "is_mandatory": True, "default": 0.0},
            {"name": "total_amount", "type": "Double", "is_mandatory": True},
            {"name": "gateway_provider", "type": "Var Char", "max_length": 30, "is_mandatory": True},
            {"name": "gateway_order_id", "type": "Var Char", "max_length": 100, "is_unique": True, "is_mandatory": False},
            {"name": "gateway_payment_id", "type": "Var Char", "max_length": 100, "is_unique": False, "is_mandatory": False},
            {"name": "status", "type": "Var Char", "max_length": 20, "is_mandatory": True, "default": "pending"},
            {"name": "refund_amount", "type": "Double", "is_mandatory": True, "default": 0.0},
            {"name": "paid_at", "type": "DateTime", "is_mandatory": False}
        ]
    },
    "consultations": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "appointment_id", "type": "Foreign Key", "parent_table": "appointments", "is_unique": True, "is_mandatory": True},
            {"name": "patient_id", "type": "Foreign Key", "parent_table": "patients", "is_mandatory": True},
            {"name": "doctor_id", "type": "Foreign Key", "parent_table": "doctors", "is_mandatory": True},
            {"name": "status", "type": "Var Char", "max_length": 20, "is_mandatory": True, "default": "in_progress"},
            {"name": "clinical_summary", "type": "Text", "is_mandatory": False},
            {"name": "started_at", "type": "DateTime", "is_mandatory": False},
            {"name": "ended_at", "type": "DateTime", "is_mandatory": False},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "updated_at", "type": "Var Char", "max_length": 64, "is_mandatory": False}
        ]
    },
    "whatsapp_notifications": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "appointment_id", "type": "Foreign Key", "parent_table": "appointments", "is_mandatory": False},
            {"name": "patient_id", "type": "Foreign Key", "parent_table": "patients", "is_mandatory": False},
            {"name": "patient_phone", "type": "Var Char", "max_length": 30, "is_mandatory": True},
            {"name": "notification_status", "type": "Var Char", "max_length": 20, "is_mandatory": True, "default": "queued"},
            {"name": "status", "type": "Var Char", "max_length": 20, "is_mandatory": False, "default": "queued"},
            {"name": "simulated_message_id", "type": "Var Char", "max_length": 100, "is_mandatory": False},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "template_id", "type": "Var Char", "max_length": 100, "is_mandatory": False},
            {"name": "template_params", "type": "Text", "is_mandatory": False, "default": "{}"},
            {"name": "provider_message_id", "type": "Var Char", "max_length": 100, "is_unique": True, "is_mandatory": False},
            {"name": "attempt_count", "type": "Int", "is_mandatory": True, "default": 0},
            {"name": "max_attempts", "type": "Int", "is_mandatory": True, "default": 3},
            {"name": "next_attempt_at", "type": "DateTime", "is_mandatory": False},
            {"name": "last_error_code", "type": "Var Char", "max_length": 50, "is_mandatory": False},
            {"name": "last_error_details", "type": "Text", "is_mandatory": False},
            {"name": "submitted_at", "type": "DateTime", "is_mandatory": False},
            {"name": "delivered_at", "type": "DateTime", "is_mandatory": False},
            {"name": "read_at", "type": "DateTime", "is_mandatory": False}
        ]
    },
    "integration_logs": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "integration_id", "type": "Foreign Key", "parent_table": "integrations", "is_mandatory": False},
            {"name": "system_name", "type": "Var Char", "max_length": 60, "is_mandatory": True},
            {"name": "idempotency_key", "type": "Var Char", "max_length": 120, "is_unique": True, "is_mandatory": False},
            {"name": "direction", "type": "Var Char", "max_length": 10, "is_mandatory": True},
            {"name": "event_type", "type": "Var Char", "max_length": 80, "is_mandatory": True},
            {"name": "entity_type", "type": "Var Char", "max_length": 50, "is_mandatory": False},
            {"name": "entity_id", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "payload", "type": "Text", "is_mandatory": False},
            {"name": "response_code", "type": "Int", "is_mandatory": False},
            {"name": "response_body", "type": "Text", "is_mandatory": False},
            {"name": "status", "type": "Var Char", "max_length": 20, "is_mandatory": True},
            {"name": "retry_count", "type": "Int", "is_mandatory": True, "default": 0},
            {"name": "error_message", "type": "Text", "is_mandatory": False}
        ]
    },
    "external_entity_mappings": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "entity_type", "type": "Var Char", "max_length": 50, "is_mandatory": True},
            {"name": "internal_entity_id", "type": "Var Char", "max_length": 64, "is_mandatory": True},
            {"name": "external_system", "type": "Var Char", "max_length": 40, "is_mandatory": True},
            {"name": "external_entity_id", "type": "Var Char", "max_length": 100, "is_mandatory": True},
            {"name": "composite_key", "type": "Var Char", "max_length": 150, "is_unique": True, "is_mandatory": True},
            {"name": "sync_status", "type": "Var Char", "max_length": 20, "is_mandatory": True, "default": "synced"},
            {"name": "last_synced_at", "type": "DateTime", "is_mandatory": True},
            {"name": "metadata", "type": "Text", "is_mandatory": False, "default": "{}"}
        ]
    },

    # LEVEL 9
    "consultation_notes": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "consultation_id", "type": "Foreign Key", "parent_table": "consultations", "is_mandatory": True},
            {"name": "soap_type", "type": "Var Char", "max_length": 20, "is_mandatory": True},
            {"name": "note_content", "type": "Text", "is_mandatory": True},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False},
            {"name": "is_private_to_clinicians", "type": "Boolean", "is_mandatory": True, "default": False}
        ]
    },
    "prescriptions": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "consultation_id", "type": "Foreign Key", "parent_table": "consultations", "is_mandatory": True},
            {"name": "patient_id", "type": "Foreign Key", "parent_table": "patients", "is_mandatory": True},
            {"name": "doctor_id", "type": "Foreign Key", "parent_table": "doctors", "is_mandatory": True},
            {"name": "issued_date", "type": "Date", "is_mandatory": True},
            {"name": "valid_until", "type": "Date", "is_mandatory": True},
            {"name": "diagnosis", "type": "Text", "is_mandatory": True},
            {"name": "general_instructions", "type": "Text", "is_mandatory": False},
            {"name": "status", "type": "Var Char", "max_length": 20, "is_mandatory": True, "default": "active"}
        ]
    },
    "patient_documents": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "patient_id", "type": "Foreign Key", "parent_table": "patients", "is_mandatory": True},
            {"name": "consultation_id", "type": "Foreign Key", "parent_table": "consultations", "is_mandatory": False},
            {"name": "document_type", "type": "Var Char", "max_length": 30, "is_mandatory": True},
            {"name": "file_name", "type": "Var Char", "max_length": 255, "is_mandatory": True},
            {"name": "storage_path", "type": "Text", "is_unique": False, "is_mandatory": True},
            {"name": "bucket_name", "type": "Var Char", "max_length": 120, "is_mandatory": False},
            {"name": "storage_key", "type": "Text", "is_mandatory": False},
            {"name": "hospital_id", "type": "Foreign Key", "parent_table": "hospitals", "is_mandatory": False},
            {"name": "file_size_bytes", "type": "BigInt", "is_mandatory": True},
            {"name": "mime_type", "type": "Var Char", "max_length": 100, "is_mandatory": True},
            {"name": "uploaded_by", "type": "Foreign Key", "parent_table": "users", "is_mandatory": True},
            {"name": "created_at", "type": "Var Char", "max_length": 64, "is_mandatory": False}
        ]
    },

    # LEVEL 10
    "prescription_items": {
        "columns": [
            {"name": "id", "type": "Var Char", "max_length": 64, "is_unique": True, "is_mandatory": True},
            {"name": "prescription_id", "type": "Foreign Key", "parent_table": "prescriptions", "is_mandatory": True},
            {"name": "medication_name", "type": "Var Char", "max_length": 150, "is_mandatory": True},
            {"name": "dosage", "type": "Var Char", "max_length": 50, "is_mandatory": True},
            {"name": "frequency", "type": "Var Char", "max_length": 50, "is_mandatory": True},
            {"name": "duration_days", "type": "Int", "is_mandatory": True},
            {"name": "instructions", "type": "Text", "is_mandatory": False},
            {"name": "substitution_allowed", "type": "Boolean", "is_mandatory": True, "default": True}
        ]
    }
}
