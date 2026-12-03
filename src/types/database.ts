export type RoleType = 'patient' | 'doctor' | 'hospital_admin' | 'super_admin';

export interface Hospital {
  id: string;
  ROWID?: number | string;
  name: string;
  slug?: string;
  legal_name?: string;
  license_number?: string;
  description?: string;
  logo_url?: string;
  address?: string;
  city?: string;
  contact_email: string;
  contact_phone: string;
  admin_name?: string;
  admin_email?: string;
  booking_url?: string;
  timezone: string;
  status?: 'active' | 'onboarding' | 'archived';
  is_active: boolean;
  is_demo: boolean;
  created_at: string;
  updated_at?: string;
}

export interface Branch {
  id: string;
  hospital_id: string;
  name: string;
  code: string;
  address_line1: string;
  city: string;
  state: string;
  postal_code: string;
  timezone: string;
  phone: string;
  email: string;
  is_active: boolean;
  is_demo: boolean;
}

export interface Department {
  id: string;
  name: string;
  code: string;
  description?: string;
  is_active: boolean;
}

export interface BranchDepartment {
  id: string;
  branch_id: string;
  department_id: string;
  head_doctor_id?: string;
  floor_location?: string;
  is_active: boolean;
}

export interface Speciality {
  id: string;
  name: string;
  slug: string;
  description?: string;
  icon_name: string;
  is_active: boolean;
}

export interface Profile {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  phone?: string;
  avatar_url?: string;
  created_at: string;
}

export interface DoctorQualificationItem {
  degree: string;
  institution: string;
  year: number | string;
  type?: 'degree' | 'fellowship' | 'training';
}

export interface DoctorSocialLinks {
  instagram?: string;
  linkedin?: string;
  facebook?: string;
  x?: string;
  youtube?: string;
  website?: string;
  instagram_post?: string;
  youtube_video?: string;
  linkedin_embed?: string;
}

export interface Doctor {
  id: string;
  profile: Profile;
  medical_license_number: string;
  qualification: string;
  experience_years: number;
  bio?: string;
  consultation_fee: number;
  is_verified: boolean;
  is_demo: boolean;
  specialities: Speciality[];
  registration_number?: string | null;
  registration_council?: string | null;
  registration_year?: number | null;
  registration_verified?: boolean;
  awards?: string[];
  memberships?: string[];
  qualifications_detail?: DoctorQualificationItem[];
  social_links?: DoctorSocialLinks;
  show_social_public?: boolean;
}

export interface DoctorAssignment {
  id: string;
  doctor_id: string;
  branch_department_id: string;
  hospital_id?: string;
  branch_id?: string;
  consultation_fee?: number;
  booking_url?: string;
  consultation_mode: 'in_person' | 'video' | 'both';
  start_date: string;
  end_date?: string;
  is_active: boolean;
}

export interface Patient {
  id: string;
  profile: Profile;
  date_of_birth: string;
  gender: 'female' | 'male' | 'non_binary' | 'other' | 'prefer_not_to_say';
  blood_group?: string;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
  allergies?: string;
  medical_history_summary?: string;
  is_demo: boolean;
}

export interface ScheduleRule {
  id: string;
  doctor_assignment_id: string;
  day_of_week: number; // 0=Sun..6=Sat
  session_type: 'morning' | 'evening' | 'full_day';
  start_time: string; // "09:00"
  end_time: string;   // "13:00"
  slot_duration_minutes: number;
  is_active: boolean;
}

export interface ScheduleException {
  id: string;
  doctor_assignment_id: string;
  exception_date: string;
  session_type: 'morning' | 'evening' | 'full_day' | 'custom';
  exception_type: 'leave' | 'holiday' | 'custom_hours';
  start_time?: string;
  end_time?: string;
  reason?: string;
}

export interface AppointmentSlot {
  id: string;
  doctor_assignment_id: string;
  slot_date: string;
  start_time: string;
  end_time: string;
  start_timestamp_utc: string;
  end_timestamp_utc: string;
  status: 'available' | 'reserved' | 'booked' | 'blocked';
  reserved_until?: string;
}

export interface Appointment {
  id: string;
  booking_reference: string;
  patient_id: string;
  patient?: Patient;
  doctor_id: string;
  doctor?: Doctor;
  branch_id: string;
  branch?: Branch;
  slot_id: string;
  appointment_date: string;
  start_time: string;
  end_time: string;
  consultation_type: 'in_person' | 'video';
  status: 'requested' | 'booked' | 'in_consultation' | 'completed' | 'cancelled' | 'no_show';
  chief_complaint: string;
  symptoms?: string;
  cancellation_reason?: string;
  cancelled_at?: string;
  cancelled_by?: string;
  payment_status: 'pending' | 'paid' | 'refunded' | 'exempt';
  is_demo: boolean;
  created_at: string;
}

export interface WhatsAppNotification {
  id: string;
  appointment_id?: string;
  patient_id: string;
  patient_phone: string;
  template_id: string;
  template_params: Record<string, any>;
  zoho_message_id?: string;
  status: 'queued' | 'submitted' | 'sent' | 'delivered' | 'read' | 'failed';
  attempt_count: number;
  submitted_at?: string;
  delivered_at?: string;
  created_at: string;
}

export interface ConsultationNote {
  id: string;
  consultation_id: string;
  soap_type: 'subjective' | 'objective' | 'assessment' | 'plan';
  note_content: string;
  is_private_to_clinicians: boolean;
  created_at: string;
}

export interface PrescriptionItem {
  id: string;
  medication_name: string;
  dosage: string;
  frequency: string;
  duration_days: number;
  instructions?: string;
  substitution_allowed: boolean;
}

export interface Prescription {
  id: string;
  consultation_id: string;
  patient_id: string;
  doctor_id: string;
  issued_date: string;
  valid_until: string;
  diagnosis: string;
  status: 'active' | 'dispensed' | 'cancelled';
  items: PrescriptionItem[];
}

export interface Consultation {
  id: string;
  appointment_id: string;
  patient_id: string;
  doctor_id: string;
  started_at?: string;
  ended_at?: string;
  status: 'in_progress' | 'completed' | 'referred';
  clinical_summary?: string;
  notes?: ConsultationNote[];
  prescription?: Prescription;
}

export interface HospitalAdminUser {
  id?: string;
  user_rowid?: number;
  email: string;
  name: string;
  phone?: string;
}

export interface HospitalAdminSession {
  token: string;
  user: HospitalAdminUser;
  hospital: Hospital;
  role: 'primary_admin' | 'staff' | 'branch_admin' | 'super_admin';
  branch_id?: string | number | null;
  permissions: string[];
  is_superadmin_access?: boolean;
  auditor_email?: string;
}

export interface HospitalInviteDetails {
  valid: boolean;
  token: string;
  admin_name: string;
  admin_email: string;
  hospital_name: string;
  hospital_slug: string;
  role: string;
  expires_at?: string;
}
