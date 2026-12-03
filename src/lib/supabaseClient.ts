import { createClient } from '@supabase/supabase-js';
import { 
  Hospital, Branch, Speciality, Doctor, DoctorAssignment, 
  AppointmentSlot, Appointment, Patient, WhatsAppNotification, 
  Consultation, ConsultationNote, Prescription, DoctorSocialLinks 
} from '../types/database';

const supabaseUrl = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL) || '';
const supabaseAnonKey = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY) || '';

export const supabase = (supabaseUrl && supabaseAnonKey) 
  ? createClient(supabaseUrl, supabaseAnonKey) 
  : null;

// ============================================================================
// IN-MEMORY RELATIONAL REPOSITORY (MIRRORS SUPABASE POSTGRESQL SCHEMA EXACTLY)
// Used for high-fidelity interactive local demonstration and offline testing.
// ============================================================================

type EventListener = () => void;
const listeners = new Set<EventListener>();

function notifyListeners() {
  listeners.forEach(fn => fn());
}

export function subscribeToDatabase(fn: EventListener) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

// Initial Seed Data (strictly separated with is_demo = true)
export const initialSpecialities: Speciality[] = [
  { id: 'spec-1', name: 'Cardiology', slug: 'cardiology', description: 'Preventive cardiology, arrhythmia & heart health', icon_name: 'HeartPulse', is_active: true },
  { id: 'spec-2', name: 'Dermatology & Aesthetic', slug: 'dermatology', description: 'Acne therapy, clinical dermatology & laser skin care', icon_name: 'Sparkles', is_active: true },
  { id: 'spec-3', name: 'Pediatrics & Adolescent', slug: 'pediatrics', description: 'Newborn checkups, vaccinations & adolescent growth', icon_name: 'Baby', is_active: true },
  { id: 'spec-4', name: 'Orthopedics & Spine', slug: 'orthopedics', description: 'Sports injuries, joint preservation & spine diagnostics', icon_name: 'Activity', is_active: true },
  { id: 'spec-5', name: 'Neurology & Cognition', slug: 'neurology', description: 'Migraine care, neuro-diagnostics & cognitive wellness', icon_name: 'Brain', is_active: true },
  { id: 'spec-6', name: 'Mental Health & Mind', slug: 'mental-health', description: 'Anxiety, stress resilience & young adult therapy', icon_name: 'Smile', is_active: true },
  { id: 'spec-7', name: 'ENT & Head-Neck', slug: 'ent', description: 'Sinus allergy, audiology & throat care', icon_name: 'Ear', is_active: true },
  { id: 'spec-8', name: 'Internal Medicine', slug: 'internal-med', description: 'Annual health screens, metabolic & primary health', icon_name: 'ShieldCheck', is_active: true },
];

export const initialHospitals: Hospital[] = [];
export const initialBranches: Branch[] = [];
export const initialDoctors: Doctor[] = [];
export const initialAssignments: DoctorAssignment[] = [];
export const initialPatient: Patient = {
  id: 'pat-guest',
  profile: {
    id: 'pat-guest',
    email: '',
    first_name: '',
    last_name: '',
    phone: '',
    created_at: new Date().toISOString()
  },
  date_of_birth: '',
  gender: 'other',
  is_demo: false,
};
export const initialSlotsData: AppointmentSlot[] = [];
export const initialAppointments: Appointment[] = [];
export const initialWhatsAppNotifications: WhatsAppNotification[] = [];
export const initialConsultations: Consultation[] = [];

// ============================================================================
// SINGLETON DATABASE ENGINE (CLIENT-SIDE RELATIONAL STORE)
// ============================================================================

class CantoDatabaseEngine {
  private hospitals: Hospital[] = [...initialHospitals];
  private branches: Branch[] = [...initialBranches];
  private specialities: Speciality[] = [...initialSpecialities];
  private doctors: Doctor[] = [...initialDoctors];
  private assignments: DoctorAssignment[] = [...initialAssignments];
  private slots: AppointmentSlot[] = [...initialSlotsData];
  private appointments: Appointment[] = [...initialAppointments];
  private notifications: WhatsAppNotification[] = [...initialWhatsAppNotifications];
  private consultations: Consultation[] = [...initialConsultations];
  private currentPatient: Patient = { ...initialPatient };

  constructor() {}

  // Queries
  getHospitals() { return this.hospitals; }
  getBranches() { return this.branches; }
  getSpecialities() { return this.specialities; }
  getDoctors() { return this.doctors; }
  getPatient() { return this.currentPatient; }
  getAssignments() { return this.assignments; }
  
  getSlotsForDoctor(doctorId: string, dateStr?: string, assignmentId?: string) {
    const docAssignmentIds = new Set(
      this.assignments
        .filter(a => a.doctor_id === doctorId && a.is_active && (!assignmentId || a.id === assignmentId))
        .map(a => a.id)
    );
    if (docAssignmentIds.size === 0) return [];
    return this.slots.filter(s => 
      docAssignmentIds.has(s.doctor_assignment_id) &&
      (!dateStr || s.slot_date === dateStr)
    );
  }

  getAppointments() { return this.appointments; }
  
  getDoctorAppointments(doctorId: string) {
    return this.appointments.filter(a => a.doctor_id === doctorId);
  }

  getPatientAppointments(patientId: string) {
    return this.appointments.filter(a => a.patient_id === patientId);
  }

  getWhatsAppNotifications() { return this.notifications; }
  getConsultations() { return this.consultations; }

  // Transactional RPC: book_appointment_slot
  async bookAppointmentSlot(params: {
    slotId: string;
    chiefComplaint: string;
    symptoms?: string;
    consultationType: 'in_person' | 'video';
  }): Promise<{ success: boolean; appointment: Appointment; bookingReference: string }> {
    // 1. Concurrency row lock check
    const slot = this.slots.find(s => s.id === params.slotId);
    if (!slot) {
      throw new Error('Not Found: The requested appointment slot does not exist.');
    }
    if (slot.status !== 'available') {
      throw new Error('Conflict: This slot is no longer available. It may have just been booked by another patient.');
    }

    // 2. Validate doctor assignment
    const assignment = this.assignments.find(a => a.id === slot.doctor_assignment_id);
    if (!assignment || !assignment.is_active) {
      throw new Error('Unprocessable: The doctor assignment for this slot is inactive.');
    }

    const doctor = this.doctors.find(d => d.id === assignment.doctor_id);
    const branch = this.branches[0];

    // 3. Atomic transition
    slot.status = 'booked';

    const bookingRef = `CANTO-${slot.slot_date.substring(0, 4)}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    const newAppointment: Appointment = {
      id: `appt-${Date.now()}`,
      booking_reference: bookingRef,
      patient_id: this.currentPatient.id,
      patient: this.currentPatient,
      doctor_id: assignment.doctor_id,
      doctor: doctor,
      branch_id: branch.id,
      branch: branch,
      slot_id: slot.id,
      appointment_date: slot.slot_date,
      start_time: slot.start_time,
      end_time: slot.end_time,
      consultation_type: params.consultationType,
      status: 'booked',
      chief_complaint: params.chiefComplaint,
      symptoms: params.symptoms,
      payment_status: 'pending',
      is_demo: true,
      created_at: new Date().toISOString()
    };

    this.appointments.unshift(newAppointment);

    // 4. Enqueue into WhatsApp Outbox (Zoho CPaaS)
    const newNotif: WhatsAppNotification = {
      id: `notif-${Date.now()}`,
      appointment_id: newAppointment.id,
      patient_id: this.currentPatient.id,
      patient_phone: this.currentPatient.profile.phone || '+91 99001 23456',
      template_id: 'canto_appointment_confirmed_v1',
      template_params: {
        patient_name: this.currentPatient.profile.first_name,
        booking_reference: bookingRef,
        date: slot.slot_date,
        time: slot.start_time
      },
      zoho_message_id: `zoho_cpaas_${Date.now()}`,
      status: 'queued',
      attempt_count: 0,
      created_at: new Date().toISOString()
    };
    this.notifications.unshift(newNotif);

    // Simulate async Zoho worker dispatching message after 2 seconds
    setTimeout(() => {
      newNotif.status = 'submitted';
      newNotif.submitted_at = new Date().toISOString();
      notifyListeners();
      setTimeout(() => {
        newNotif.status = 'delivered';
        newNotif.delivered_at = new Date().toISOString();
        notifyListeners();
      }, 3000);
    }, 2000);

    notifyListeners();
    return { success: true, appointment: newAppointment, bookingReference: bookingRef };
  }

  // Transactional RPC: cancel_appointment
  async cancelAppointment(appointmentId: string, reason: string): Promise<{ success: boolean; slotFreed: boolean }> {
    const appt = this.appointments.find(a => a.id === appointmentId);
    if (!appt) {
      throw new Error('Not Found: Appointment record does not exist.');
    }
    if (['completed', 'cancelled', 'no_show'].includes(appt.status)) {
      throw new Error(`Bad Request: Cannot cancel an appointment with status: ${appt.status}`);
    }

    appt.status = 'cancelled';
    appt.cancellation_reason = reason;
    appt.cancelled_at = new Date().toISOString();

    // Free the linked slot (Partial unique index allows slot to be rebooked)
    const slot = this.slots.find(s => s.id === appt.slot_id);
    let slotFreed = false;
    if (slot) {
      slot.status = 'available';
      slotFreed = true;
    }

    // Enqueue cancellation WhatsApp outbox notification
    this.notifications.unshift({
      id: `notif-${Date.now()}`,
      appointment_id: appt.id,
      patient_id: appt.patient_id,
      patient_phone: this.currentPatient.profile.phone || '+91 99001 23456',
      template_id: 'canto_appointment_cancelled_v1',
      template_params: {
        patient_name: this.currentPatient.profile.first_name,
        booking_reference: appt.booking_reference,
        date: appt.appointment_date,
        reason: reason || 'Schedule adjustment'
      },
      zoho_message_id: `zoho_cpaas_cancel_${Date.now()}`,
      status: 'queued',
      attempt_count: 0,
      created_at: new Date().toISOString()
    });

    notifyListeners();
    return { success: true, slotFreed };
  }

  // Doctor Action: update social links and visibility
  updateDoctorSocialLinks(doctorId: string, links: DoctorSocialLinks, showPublic: boolean) {
    const doc = this.doctors.find(d => d.id === doctorId);
    if (doc) {
      doc.social_links = { ...links };
      doc.show_social_public = showPublic;
      notifyListeners();
    }
  }

  // Doctor Action: update appointment status
  updateAppointmentStatus(appointmentId: string, status: Appointment['status']) {
    const appt = this.appointments.find(a => a.id === appointmentId);
    if (appt) {
      appt.status = status;
      notifyListeners();
    }
  }

  // Doctor Action: Save SOAP note & complete consultation
  saveConsultationSOAP(appointmentId: string, soap: { subjective: string; objective: string; assessment: string; plan: string; prescriptionItems?: any[] }) {
    let cons = this.consultations.find(c => c.appointment_id === appointmentId);
    const appt = this.appointments.find(a => a.id === appointmentId);
    if (appt) {
      appt.status = 'completed';
    }

    if (!cons) {
      cons = {
        id: `cons-${Date.now()}`,
        appointment_id: appointmentId,
        patient_id: appt?.patient_id || this.currentPatient.id,
        doctor_id: appt?.doctor_id || this.doctors[0].id,
        status: 'completed',
        clinical_summary: soap.assessment,
        notes: []
      };
      this.consultations.push(cons);
    }

    cons.status = 'completed';
    cons.clinical_summary = soap.assessment;
    cons.notes = [
      { id: `n-${Date.now()}-1`, consultation_id: cons.id, soap_type: 'subjective', note_content: soap.subjective, is_private_to_clinicians: false, created_at: new Date().toISOString() },
      { id: `n-${Date.now()}-2`, consultation_id: cons.id, soap_type: 'objective', note_content: soap.objective, is_private_to_clinicians: false, created_at: new Date().toISOString() },
      { id: `n-${Date.now()}-3`, consultation_id: cons.id, soap_type: 'assessment', note_content: soap.assessment, is_private_to_clinicians: false, created_at: new Date().toISOString() },
      { id: `n-${Date.now()}-4`, consultation_id: cons.id, soap_type: 'plan', note_content: soap.plan, is_private_to_clinicians: false, created_at: new Date().toISOString() },
    ];

    notifyListeners();
  }

  // Admin Action: Add or Edit Doctor
  upsertDoctor(doctorData: Partial<Doctor>) {
    if (doctorData.id) {
      const idx = this.doctors.findIndex(d => d.id === doctorData.id);
      if (idx !== -1) {
        this.doctors[idx] = { ...this.doctors[idx], ...doctorData } as Doctor;
      }
    } else {
      const newId = `doc-${Date.now()}`;
      const newDoc: Doctor = {
        id: newId,
        profile: {
          id: newId,
          email: doctorData.profile?.email || 'new.doctor@cantohealth.io',
          first_name: doctorData.profile?.first_name || 'Dr. New',
          last_name: doctorData.profile?.last_name || 'Doctor',
          phone: doctorData.profile?.phone || '+91 98450 00000',
          avatar_url: doctorData.profile?.avatar_url || 'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?auto=format&fit=crop&q=80&w=260&h=260',
          created_at: new Date().toISOString()
        },
        medical_license_number: doctorData.medical_license_number || 'KMC-PENDING',
        qualification: doctorData.qualification || 'MBBS, MD',
        experience_years: doctorData.experience_years || 5,
        bio: doctorData.bio || 'General physician and healthcare provider.',
        consultation_fee: doctorData.consultation_fee || 800,
        is_verified: doctorData.is_verified ?? true,
        is_demo: true,
        specialities: doctorData.specialities || [this.specialities[0]]
      };
      this.doctors.push(newDoc);
      this.assignments.push({
        id: `assign-${Date.now()}`,
        doctor_id: newId,
        branch_department_id: 'bd-new',
        consultation_mode: 'both',
        start_date: new Date().toISOString().split('T')[0],
        is_active: true
      });
    }
    notifyListeners();
  }

  // Admin Action: Add Branch
  addBranch(branchData: Partial<Branch>) {
    const newBranch: Branch = {
      id: `branch-${Date.now()}`,
      hospital_id: branchData.hospital_id || 'hosp-1',
      name: branchData.name || 'New Wellness Hub',
      code: branchData.code || `CANTO-BLR-${Math.floor(10 + Math.random() * 90)}`,
      address_line1: branchData.address_line1 || 'Outer Ring Road',
      city: branchData.city || 'Bengaluru',
      state: 'Karnataka',
      postal_code: branchData.postal_code || '560103',
      timezone: 'Asia/Kolkata',
      phone: branchData.phone || '+91 80 4912 0199',
      email: branchData.email || 'branch@cantohealth.io',
      is_active: true,
      is_demo: false
    };
    this.branches.push(newBranch);
    notifyListeners();
    return newBranch;
  }

  // Developer / Superadmin Action: Onboard New Hospital
  addHospital(data: {
    name: string;
    slug?: string;
    legal_name?: string;
    description?: string;
    logo_url?: string;
    address?: string;
    city?: string;
    contact_email: string;
    contact_phone: string;
    admin_name?: string;
    admin_email?: string;
    initialBranchName?: string;
    initialBranchCode?: string;
    initialBranchAddress?: string;
    initialBranchPhone?: string;
  }): Hospital {
    const rawSlug = (data.slug || generateHospitalSlug(data.name)).toLowerCase().trim();
    let finalSlug = rawSlug;
    let counter = 1;
    while (this.hospitals.some(h => (h.slug || generateHospitalSlug(h.name)).toLowerCase() === finalSlug)) {
      finalSlug = `${rawSlug}-${counter}`;
      counter++;
    }

    const hospId = `hosp-${Date.now()}`;
    const newHospital: Hospital = {
      id: hospId,
      name: data.name,
      slug: finalSlug,
      legal_name: data.legal_name || `${data.name} Healthcare Private Limited`,
      license_number: `REG-KA-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
      description: data.description || 'Comprehensive clinical care and multispeciality outpatient consultations.',
      logo_url: data.logo_url || '/CANTO.png',
      address: data.address || 'Central Medical Centre',
      city: data.city || 'Bengaluru',
      contact_email: data.contact_email,
      contact_phone: data.contact_phone,
      admin_name: data.admin_name || 'Hospital Admin',
      admin_email: data.admin_email || data.contact_email,
      booking_url: `/hospital/${finalSlug}`,
      timezone: 'Asia/Kolkata',
      status: 'active',
      is_active: true,
      is_demo: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    this.hospitals.push(newHospital);

    // Initial branch creation
    const branchId = `branch-${Date.now()}`;
    const branchName = data.initialBranchName || `${data.name} Main Center`;
    const newBranch: Branch = {
      id: branchId,
      hospital_id: hospId,
      name: branchName,
      code: data.initialBranchCode || `${finalSlug.toUpperCase().slice(0, 5)}-01`,
      address_line1: data.initialBranchAddress || data.address || 'Main Branch Road',
      city: data.city || 'Bengaluru',
      state: 'Karnataka',
      postal_code: '560001',
      timezone: 'Asia/Kolkata',
      phone: data.initialBranchPhone || data.contact_phone,
      email: data.contact_email,
      is_active: true,
      is_demo: false
    };
    this.branches.push(newBranch);

    // Automatically assign initial doctor roster to this hospital with hospital-specific nested URLs
    this.doctors.slice(0, 2).forEach((doc) => {
      const docSlug = generateDoctorSlug(doc);
      this.assignments.push({
        id: `assign-${doc.id}-${hospId}`,
        doctor_id: doc.id,
        hospital_id: hospId,
        branch_id: branchId,
        branch_department_id: 'bd-1',
        consultation_fee: doc.consultation_fee,
        booking_url: `/hospital/${finalSlug}/${docSlug}`,
        consultation_mode: 'both',
        start_date: new Date().toISOString().split('T')[0],
        is_active: true
      });
    });

    notifyListeners();
    return newHospital;
  }

  // Developer / Superadmin Action: Update Hospital Details
  updateHospital(id: string, updates: Partial<Hospital>): Hospital {
    const idx = this.hospitals.findIndex(h => h.id === id);
    if (idx === -1) {
      throw new Error(`Hospital with ID ${id} not found.`);
    }
    const updated: Hospital = {
      ...this.hospitals[idx],
      ...updates,
      updated_at: new Date().toISOString()
    };
    this.hospitals[idx] = updated;
    notifyListeners();
    return updated;
  }

  // Developer / Superadmin Action: Archive Hospital (Soft-Archive)
  archiveHospital(id: string): Hospital {
    const idx = this.hospitals.findIndex(h => h.id === id);
    if (idx === -1) {
      throw new Error(`Hospital with ID ${id} not found.`);
    }
    if (id === 'hosp-1') {
      throw new Error('CANTO Central Health is the default platform tenant and cannot be archived.');
    }
    this.hospitals[idx] = {
      ...this.hospitals[idx],
      status: 'archived',
      is_active: false,
      updated_at: new Date().toISOString()
    };
    notifyListeners();
    return this.hospitals[idx];
  }

  // Developer / Superadmin Action: Unarchive Hospital
  unarchiveHospital(id: string): Hospital {
    const idx = this.hospitals.findIndex(h => h.id === id);
    if (idx === -1) {
      throw new Error(`Hospital with ID ${id} not found.`);
    }
    this.hospitals[idx] = {
      ...this.hospitals[idx],
      status: 'active',
      is_active: true,
      updated_at: new Date().toISOString()
    };
    notifyListeners();
    return this.hospitals[idx];
  }

  getHospitalBySlug(slug: string): Hospital | undefined {
    const clean = slug.toLowerCase().trim();
    if (!clean) return undefined;

    return this.hospitals.find(h => {
      const hSlug = (h.slug || generateHospitalSlug(h.name)).toLowerCase();
      return (
        hSlug === clean ||
        h.id.toLowerCase() === clean ||
        hSlug.replace(/-health$|-institute$|-center$|-clinic$|-hub$/, '') === clean.replace(/-health$|-institute$|-center$|-clinic$|-hub$/, '')
      );
    });
  }

  getHospitalDoctors(hospitalIdOrSlug: string): { doctor: Doctor; fee: number; booking_url: string; branchNames: string[] }[] {
    const hospital = this.getHospitalBySlug(hospitalIdOrSlug);
    if (!hospital) return [];

    const hospBranches = this.branches.filter(b => b.hospital_id === hospital.id);
    const hospBranchIds = new Set(hospBranches.map(b => b.id));

    // Find assignments for this hospital
    const directAssignments = this.assignments.filter(a => a.hospital_id === hospital.id || hospBranchIds.has(a.branch_id || ''));
    
    // If none assigned yet, return empty list
    if (directAssignments.length === 0) {
      return [];
    }

    const result: { doctor: Doctor; fee: number; booking_url: string; branchNames: string[] }[] = [];
    const seenDoctors = new Set<string>();

    for (const assign of directAssignments) {
      if (seenDoctors.has(assign.doctor_id)) continue;
      const doc = this.doctors.find(d => d.id === assign.doctor_id);
      if (doc) {
        seenDoctors.add(doc.id);
        const hSlug = hospital.slug || generateHospitalSlug(hospital.name);
        result.push({
          doctor: doc,
          fee: assign.consultation_fee || doc.consultation_fee,
          booking_url: assign.booking_url || `/hospital/${hSlug}/${generateDoctorSlug(doc)}`,
          branchNames: hospBranches.map(b => b.name)
        });
      }
    }

    return result;
  }

  getDoctorByHospitalAndSlug(hospitalSlug: string, doctorSlug: string): {
    hospital: Hospital;
    doctor: Doctor;
    assignment: DoctorAssignment;
    branches: Branch[];
    booking_url: string;
  } | null {
    const hospital = this.getHospitalBySlug(hospitalSlug);
    if (!hospital) return null;

    const cleanDocSlug = doctorSlug.toLowerCase().trim();
    const normalizedDocSlug = cleanDocSlug.replace(/^dr-/, '');
    const doctor = this.doctors.find(d => {
      const dSlug = generateDoctorSlug(d).toLowerCase();
      const normDSlug = dSlug.replace(/^dr-/, '');
      const rawFullNameSlug = `${d.profile.first_name} ${d.profile.last_name}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const normRawSlug = rawFullNameSlug.replace(/^dr-/, '');
      return (
        dSlug === cleanDocSlug ||
        normDSlug === normalizedDocSlug ||
        rawFullNameSlug === cleanDocSlug ||
        normRawSlug === normalizedDocSlug ||
        d.id.toLowerCase() === cleanDocSlug
      );
    });
    if (!doctor) return null;

    const hospBranches = this.branches.filter(b => b.hospital_id === hospital.id);
    const activeBranches = hospBranches.length > 0 ? hospBranches : [this.branches[0]];
    const hSlug = hospital.slug || generateHospitalSlug(hospital.name);
    const dSlug = generateDoctorSlug(doctor);

    let assignment = this.assignments.find(a => a.doctor_id === doctor.id && (a.hospital_id === hospital.id || !a.hospital_id));
    if (!assignment) {
      assignment = {
        id: `assign-${doctor.id}-${hospital.id}`,
        doctor_id: doctor.id,
        hospital_id: hospital.id,
        branch_id: activeBranches[0].id,
        branch_department_id: 'bd-1',
        consultation_fee: doctor.consultation_fee,
        consultation_mode: 'both',
        booking_url: `/hospital/${hSlug}/${dSlug}`,
        start_date: new Date().toISOString().split('T')[0],
        is_active: true
      };
      this.assignments.push(assignment);
    }

    return {
      hospital,
      doctor,
      assignment,
      branches: activeBranches,
      booking_url: `/hospital/${hSlug}/${dSlug}`
    };
  }

  assignDoctorToHospital(params: {
    doctorId: string;
    hospitalId: string;
    branchId: string;
    consultation_fee?: number;
    consultation_mode?: 'in_person' | 'video' | 'both';
  }): DoctorAssignment {
    const hospital = this.hospitals.find(h => h.id === params.hospitalId) || this.hospitals[0];
    const doctor = this.doctors.find(d => d.id === params.doctorId) || this.doctors[0];
    const hSlug = hospital.slug || generateHospitalSlug(hospital.name);
    const dSlug = generateDoctorSlug(doctor);

    const assignment: DoctorAssignment = {
      id: `assign-${params.doctorId}-${params.hospitalId}-${Date.now()}`,
      doctor_id: params.doctorId,
      hospital_id: params.hospitalId,
      branch_id: params.branchId,
      branch_department_id: 'bd-1',
      consultation_fee: params.consultation_fee || doctor.consultation_fee,
      consultation_mode: params.consultation_mode || 'both',
      booking_url: `/hospital/${hSlug}/${dSlug}`,
      start_date: new Date().toISOString().split('T')[0],
      is_active: true
    };

    this.assignments.push(assignment);
    notifyListeners();
    return assignment;
  }
}

export function generateHospitalSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

export function generateDoctorSlug(doctor: Doctor): string {
  const name = `${doctor.profile.first_name} ${doctor.profile.last_name}`;
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

export const cantoDB = new CantoDatabaseEngine();
