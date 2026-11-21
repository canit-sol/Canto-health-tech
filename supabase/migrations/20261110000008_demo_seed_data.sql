-- ============================================================================
-- MIGRATION: 20261110000008_demo_seed_data.sql
-- DESCRIPTION: Isolated Demo Fixtures (Strictly marked is_demo = TRUE)
-- ============================================================================

-- Seed Standard Specialities (Discovery catalog)
INSERT INTO public.specialities (id, name, slug, description, icon_name, is_active) VALUES
    ('00000000-0000-0000-0000-000000000001', 'Cardiology', 'cardiology', 'Heart, vascular diagnostics and cardiovascular health management', 'HeartPulse', TRUE),
    ('00000000-0000-0000-0000-000000000002', 'Dermatology & Skin', 'dermatology', 'Advanced dermatological care, acne therapy, and aesthetic wellness', 'Sparkles', TRUE),
    ('00000000-0000-0000-0000-000000000003', 'Pediatrics & Adolescent', 'pediatrics', 'Comprehensive child healthcare, developmental milestones and immunizations', 'Baby', TRUE),
    ('00000000-0000-0000-0000-000000000004', 'Orthopedics & Sports Med', 'orthopedics', 'Joint mobility, sports injury recovery and spine health', 'Activity', TRUE),
    ('00000000-0000-0000-0000-000000000005', 'Neurology & Brain Health', 'neurology', 'Neuro-diagnostics, migraine prevention and cognitive wellness', 'Brain', TRUE),
    ('00000000-0000-0000-0000-000000000006', 'Mental Health & Psychiatry', 'mental-health', 'Therapeutic counseling, anxiety/depression and neurodiversity care', 'Smile', TRUE),
    ('00000000-0000-0000-0000-000000000007', 'ENT & Head-Neck Care', 'ent', 'Ear, nose, throat diagnostics, sinus relief and audiology', 'Ear', TRUE),
    ('00000000-0000-0000-0000-000000000008', 'Internal & Preventive Med', 'internal-medicine', 'Primary care, lifestyle diagnostics and preventive annual checks', 'ShieldCheck', TRUE)
ON CONFLICT (id) DO NOTHING;

-- Seed Demo Hospital
INSERT INTO public.hospitals (id, name, legal_name, license_number, contact_email, contact_phone, timezone, is_active, is_demo) VALUES
    ('10000000-0000-0000-0000-000000000001', 'CANTO Central Health', 'Canto Health Technologies Private Limited', 'REG-KA-2026-9812', 'operations@cantohealth.io', '+91 80 4912 0000', 'Asia/Kolkata', TRUE, TRUE)
ON CONFLICT (id) DO NOTHING;

-- Seed Demo Branches
INSERT INTO public.branches (id, hospital_id, name, code, address_line1, city, state, postal_code, timezone, phone, email, is_active, is_demo) VALUES
    ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Indiranagar Care Hub', 'CANTO-BLR-01', '100 Feet Road, HAL 2nd Stage, Indiranagar', 'Bengaluru', 'Karnataka', '560038', 'Asia/Kolkata', '+91 80 4912 0101', 'indiranagar@cantohealth.io', TRUE, TRUE),
    ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'Koramangala Wellness Center', 'CANTO-BLR-02', '80 Feet Road, 4th Block, Koramangala', 'Bengaluru', 'Karnataka', '560034', 'Asia/Kolkata', '+91 80 4912 0102', 'koramangala@cantohealth.io', TRUE, TRUE),
    ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000003', 'HSR Innovation Clinic', 'CANTO-BLR-03', 'Sector 3, 27th Main Road, HSR Layout', 'Bengaluru', 'Karnataka', '560102', 'Asia/Kolkata', '+91 80 4912 0103', 'hsr@cantohealth.io', TRUE, TRUE)
ON CONFLICT (id) DO NOTHING;
