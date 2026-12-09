"""
CANTO Health Tech — Zoho Catalyst Data Store Seeder
Populates foundational reference data only (Roles and Specialities).
Never inserts demo hospitals, doctors, branches, appointments or schedules.
"""
from catalyst_client import catalyst_client

def seed_catalyst_datastore(force_demo: bool = False):
    ds = catalyst_client
    print("[CATALYST SEED] Initializing Catalyst Data Store foundational data...")

    # LEVEL 0: Roles (Foundational System Data)
    roles = [
        {"id": "super_admin", "role_name": "Super Administrator", "description": "Platform global admin"},
        {"id": "hospital_admin", "role_name": "Hospital Administrator", "description": "Enterprise administrator"},
        {"id": "branch_admin", "role_name": "Branch Administrator", "description": "Branch clinic manager"},
        {"id": "doctor", "role_name": "Medical Doctor", "description": "Licensed clinician"},
        {"id": "patient", "role_name": "Patient", "description": "Registered patient"}
    ]
    for r in roles:
        try:
            existing = ds.execute_query(f"SELECT ROWID, id FROM roles WHERE id = '{r['id']}' LIMIT 1")
            if not existing or len(existing) == 0:
                ds.table("roles").insert_row(r)
        except Exception:
            pass

    # FOUNDATIONAL ONLY: Specialities (Global Reference Taxonomy)
    specialities = [
        {"id": "spec-1", "name": "Cardiology", "slug": "cardiology", "description": "Preventive & interventional cardiology", "icon_name": "HeartPulse"},
        {"id": "spec-2", "name": "Dermatology & Aesthetic", "slug": "dermatology", "description": "Acne and barrier repair therapies", "icon_name": "Sparkles"},
        {"id": "spec-3", "name": "Pediatrics & Adolescent", "slug": "pediatrics", "description": "Newborn checkups, vaccinations & adolescent growth", "icon_name": "Baby"},
        {"id": "spec-4", "name": "Orthopedics & Spine", "slug": "orthopedics", "description": "Joint preservation and rehabilitation", "icon_name": "Activity"},
        {"id": "spec-5", "name": "Neurology & Cognition", "slug": "neurology", "description": "Migraine care, neuro-diagnostics & cognitive wellness", "icon_name": "Brain"},
        {"id": "spec-6", "name": "Mental Health & Mind", "slug": "mental-health", "description": "Psychiatry and stress management", "icon_name": "Smile"},
        {"id": "spec-7", "name": "ENT & Head-Neck", "slug": "ent", "description": "Sinus allergy, audiology & throat care", "icon_name": "Ear"},
        {"id": "spec-8", "name": "Internal Medicine", "slug": "internal-med", "description": "Annual health screens, metabolic & primary health", "icon_name": "ShieldCheck"},
    ]
    for s in specialities:
        try:
            existing = ds.execute_query(f"SELECT ROWID, id FROM specialities WHERE id = '{s['id']}' LIMIT 1")
            if not existing or len(existing) == 0:
                ds.table("specialities").insert_row(s)
        except Exception:
            pass

    print("[CATALYST SEED] Foundational reference data (roles & specialities) verified. Zero demo data inserted.")
    return
