-- ============================================================================
-- MIGRATION: 20261110000006_security_functions_and_rls.sql
-- DESCRIPTION: Security Definer Helper Functions & Granular RLS Policies
-- ============================================================================

-- 1. HELPER SECURITY DEFINER FUNCTIONS
CREATE OR REPLACE FUNCTION auth.get_admin_hospital_id()
RETURNS UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT hospital_id 
  FROM public.user_roles 
  WHERE user_id = auth.uid() 
    AND role_id = 'hospital_admin' 
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION auth.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles 
    WHERE user_id = auth.uid() AND role_id = 'super_admin'
  );
$$;

-- 2. ENABLE RLS ACROSS ALL TABLES
ALTER TABLE public.hospitals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branch_departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.specialities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_specialities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointment_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consultations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consultation_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prescription_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinical_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.external_entity_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.integration_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_login_logs ENABLE ROW LEVEL SECURITY;

-- 3. POLICIES EXAMPLES
-- Public discovery read
CREATE POLICY "Public read active hospitals" ON public.hospitals FOR SELECT USING (is_active = TRUE);
CREATE POLICY "Public read active branches" ON public.branches FOR SELECT USING (is_active = TRUE);
CREATE POLICY "Public read active specialities" ON public.specialities FOR SELECT USING (is_active = TRUE);
CREATE POLICY "Public read verified doctors" ON public.doctors FOR SELECT USING (is_verified = TRUE);
CREATE POLICY "Public read active assignments" ON public.doctor_assignments FOR SELECT USING (is_active = TRUE);
CREATE POLICY "Public read available slots" ON public.appointment_slots FOR SELECT USING (status = 'available');

-- Patient appointments policy
CREATE POLICY "Patients view own appointments" ON public.appointments FOR SELECT 
USING (patient_id = auth.uid() OR doctor_id = auth.uid() OR auth.is_super_admin());

-- Consultations policy
CREATE POLICY "Patients and doctors view clinical consultations" ON public.consultations FOR SELECT
USING (patient_id = auth.uid() OR doctor_id = auth.uid() OR auth.is_super_admin());
