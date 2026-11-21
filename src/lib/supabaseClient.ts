import { createClient } from '@supabase/supabase-js';
import { 
  Hospital, Branch, Speciality, Doctor, DoctorAssignment, 
  AppointmentSlot, Appointment, Patient, WhatsAppNotification, 
  Consultation, ConsultationNote, Prescription, DoctorSocialLinks 
} from '../types/database';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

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

export const initialHospitals: Hospital[] = [
  {
    id: 'hosp-1',
    name: 'CANTO Central Health',
    legal_name: 'Canto Health Technologies Private Limited',
    license_number: 'REG-KA-2026-9812',
    contact_email: 'care@cantohealth.io',
    contact_phone: '+91 80 4912 0000',
    timezone: 'Asia/Kolkata',
    is_active: true,
    is_demo: true,
    created_at: new Date().toISOString(),
  }
];

export const initialBranches: Branch[] = [
  {
    id: 'branch-1',
    hospital_id: 'hosp-1',
    name: 'Indiranagar Care Hub',
    code: 'CANTO-BLR-01',
    address_line1: '100 Feet Road, HAL 2nd Stage, Indiranagar',
    city: 'Bengaluru',
    state: 'Karnataka',
    postal_code: '560038',
    timezone: 'Asia/Kolkata',
    phone: '+91 80 4912 0101',
    email: 'indiranagar@cantohealth.io',
    is_active: true,
    is_demo: true,
  },
  {
    id: 'branch-2',
    hospital_id: 'hosp-1',
    name: 'Koramangala Wellness Center',
    code: 'CANTO-BLR-02',
    address_line1: '80 Feet Road, 4th Block, Koramangala',
    city: 'Bengaluru',
    state: 'Karnataka',
    postal_code: '560034',
    timezone: 'Asia/Kolkata',
    phone: '+91 80 4912 0102',
    email: 'koramangala@cantohealth.io',
    is_active: true,
    is_demo: true,
  },
  {
    id: 'branch-3',
    hospital_id: 'hosp-1',
    name: 'HSR Innovation Clinic',
    code: 'CANTO-BLR-03',
    address_line1: 'Sector 3, 27th Main Road, HSR Layout',
    city: 'Bengaluru',
    state: 'Karnataka',
    postal_code: '560102',
    timezone: 'Asia/Kolkata',
    phone: '+91 80 4912 0103',
    email: 'hsr@cantohealth.io',
    is_active: true,
    is_demo: true,
  }
];

export const initialDoctors: Doctor[] = [
  {
    id: 'doc-1',
    profile: {
      id: 'doc-1',
      email: 'dr.ananya.sharma@cantohealth.io',
      first_name: 'Dr. Ananya',
      last_name: 'Sharma',
      phone: '+91 98450 11223',
      avatar_url: 'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?auto=format&fit=crop&q=80&w=260&h=260',
      created_at: new Date().toISOString()
    },
    medical_license_number: 'KMC-78412-2017',
    qualification: 'MBBS, MD (Dermatology), DNB',
    experience_years: 9,
    bio: 'Dr. Ananya Sharma is a Lead Consultant in Clinical and Aesthetic Dermatology with over 9 years of dedicated practice. Her primary clinical focus lies in evidence-based management of adolescent and adult acne, barrier repair therapies for sensitive Indian skin types, and gentle dermatological procedures.\n\nShe has designed tailored skincare protocols that prioritize long-term skin health over aggressive interventions. Dr. Sharma regularly conducts clinical workshops on non-invasive laser treatments, chemical peeling techniques, and pediatric dermatoses across leading national medical conferences.\n\nWith a strong focus on patient education, she believes in empowering individuals to understand their skin physiology and maintain long-term skin health with sustainable routines.',
    consultation_fee: 900,
    is_verified: true,
    is_demo: false,
    specialities: [initialSpecialities[1]],
    registration_number: 'KMC-78412-2017',
    registration_council: 'Karnataka Medical Council',
    registration_year: 2017,
    registration_verified: true, // Only doctor with verified registration
    qualifications_detail: [
      { degree: 'MBBS', institution: 'Bangalore Medical College & Research Institute', year: 2014, type: 'degree' },
      { degree: 'MD (Dermatology, Venereology & Leprosy)', institution: 'King Edward Memorial Hospital, Mumbai', year: 2017, type: 'degree' },
      { degree: 'DNB (Dermatology)', institution: 'National Board of Examinations, New Delhi', year: 2018, type: 'degree' },
      { degree: 'Fellowship in Aesthetic Dermatology', institution: 'National Skin Centre, Singapore', year: 2019, type: 'fellowship' },
    ],
    awards: [
      'IADVL National Gold Medal for Young Dermatologists (2020)',
      'State Excellence in Clinical Dermatology Award (2022)'
    ],
    memberships: [
      'Life Member, Indian Association of Dermatologists, Venereologists and Leprologists (IADVL)',
      'Fellow, American Academy of Dermatology (FAAD)'
    ],
    show_social_public: true,
    social_links: {
      instagram: 'https://www.instagram.com/drananyasharma',
      instagram_post: 'https://www.instagram.com/p/C-SkinCareTips123/',
      youtube: 'https://www.youtube.com/@drananyaskin',
      youtube_video: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      linkedin: 'https://www.linkedin.com/in/drananyasharma',
      linkedin_embed: 'https://www.linkedin.com/embed/feed/update/urn:li:share:71234567890',
      facebook: 'https://www.facebook.com/drananyasharmaclinic',
      website: 'https://drananya.com'
    }
  },
  {
    id: 'doc-2',
    profile: {
      id: 'doc-2',
      email: 'dr.rohit.menon@cantohealth.io',
      first_name: 'Dr. Rohit',
      last_name: 'Menon',
      phone: '+91 98450 22334',
      avatar_url: 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?auto=format&fit=crop&q=80&w=260&h=260',
      created_at: new Date().toISOString()
    },
    medical_license_number: 'KMC-65921-2015',
    qualification: 'MBBS, MD (General Medicine), DM (Cardiology)',
    experience_years: 12,
    bio: 'Interventional and preventive cardiologist focusing on early arterial stiffness screening, dyslipidemia in young professionals, coronary artery evaluations, and heart rate variability monitoring.',
    consultation_fee: 1200,
    is_verified: true,
    is_demo: false,
    specialities: [initialSpecialities[0]],
    registration_number: 'KMC-65921-2015',
    registration_council: 'Karnataka Medical Council',
    registration_year: 2015,
    registration_verified: false,
    qualifications_detail: [
      { degree: 'MBBS', institution: 'Kasturba Medical College, Manipal', year: 2010, type: 'degree' },
      { degree: 'MD (General Medicine)', institution: 'Madras Medical College, Chennai', year: 2013, type: 'degree' },
      { degree: 'DM (Cardiology)', institution: 'Sri Jayadeva Institute of Cardiovascular Sciences, Bengaluru', year: 2016, type: 'degree' },
    ],
    awards: [
      'Young Cardiologist Fellowship Award (2018)'
    ],
    memberships: [
      'Cardiological Society of India (CSI)',
      'European Society of Cardiology (ESC)'
    ],
    show_social_public: true,
    social_links: {
      linkedin: 'https://www.linkedin.com/in/drrohitmenon',
      x: 'https://x.com/drrohitcardio',
      youtube_video: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
    }
  },
  {
    id: 'doc-3',
    profile: {
      id: 'doc-3',
      email: 'dr.zara.khan@cantohealth.io',
      first_name: 'Dr. Zara',
      last_name: 'Khan',
      phone: '+91 98450 33445',
      avatar_url: 'https://images.unsplash.com/photo-1594824813571-638f02638520?auto=format&fit=crop&q=80&w=260&h=260',
      created_at: new Date().toISOString()
    },
    medical_license_number: 'KMC-81203-2019',
    qualification: 'MBBS, MD (Psychiatry), Fellowship Child & Adolescent',
    experience_years: 7,
    bio: 'Youth-focused psychiatrist experienced in digital burnout, ADHD assessments, anxiety disorders, and evidence-based compassionate clinical psychotherapy.',
    consultation_fee: 1500,
    is_verified: true,
    is_demo: false,
    specialities: [initialSpecialities[5]],
    registration_number: 'KMC-81203-2019',
    registration_council: 'Karnataka Medical Council',
    registration_year: 2019,
    registration_verified: false,
    qualifications_detail: [
      { degree: 'MBBS', institution: 'St. Johns Medical College, Bengaluru', year: 2015, type: 'degree' },
      { degree: 'MD (Psychiatry)', institution: 'NIMHANS, Bengaluru', year: 2019, type: 'degree' },
      { degree: 'Fellowship in Child & Adolescent Psychiatry', institution: 'NIMHANS, Bengaluru', year: 2021, type: 'fellowship' },
    ],
    show_social_public: false, // Hidden social media section
  },
  {
    id: 'doc-4',
    profile: {
      id: 'doc-4',
      email: 'dr.vikram.patil@cantohealth.io',
      first_name: 'Dr. Vikram',
      last_name: 'Patil',
      phone: '+91 98450 44556',
      avatar_url: 'https://images.unsplash.com/photo-1537368910025-700350fe46c7?auto=format&fit=crop&q=80&w=260&h=260',
      created_at: new Date().toISOString()
    },
    medical_license_number: 'KMC-54019-2012',
    qualification: 'MBBS, MS (Orthopedics), MCh Sports Medicine',
    experience_years: 14,
    bio: 'Consultant orthopedic and arthroscopic surgeon catering to modern runners, desk ergonomics, repetitive strain injuries, and knee preservation.',
    consultation_fee: 1000,
    is_verified: true,
    is_demo: false,
    specialities: [initialSpecialities[3]],
    // Explicitly missing registration details to test "Registration details not provided"
    registration_number: null,
    registration_council: null,
    registration_year: null,
    registration_verified: false,
    qualifications_detail: [
      { degree: 'MBBS', institution: 'Mysore Medical College', year: 2008, type: 'degree' },
      { degree: 'MS (Orthopedics)', institution: 'Sawai Man Singh Medical College, Jaipur', year: 2012, type: 'degree' },
      { degree: 'MCh (Sports Medicine)', institution: 'University of Dundee, UK', year: 2015, type: 'training' },
    ],
    show_social_public: true,
    social_links: {
      linkedin: 'https://www.linkedin.com/in/drvikrampatil'
    }
  }
];

export const initialAssignments: DoctorAssignment[] = [
  { id: 'assign-1', doctor_id: 'doc-1', branch_department_id: 'bd-1', consultation_mode: 'both', start_date: '2026-01-01', is_active: true },
  { id: 'assign-2', doctor_id: 'doc-2', branch_department_id: 'bd-2', consultation_mode: 'both', start_date: '2026-01-01', is_active: true },
  { id: 'assign-3', doctor_id: 'doc-3', branch_department_id: 'bd-3', consultation_mode: 'both', start_date: '2026-01-01', is_active: true },
  { id: 'assign-4', doctor_id: 'doc-4', branch_department_id: 'bd-4', consultation_mode: 'in_person', start_date: '2026-01-01', is_active: true },
];

export const initialPatient: Patient = {
  id: 'pat-1',
  profile: {
    id: 'pat-1',
    email: 'arjun.mehta@cantohealth.io',
    first_name: 'Arjun',
    last_name: 'Mehta',
    phone: '+91 99001 23456',
    avatar_url: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=260&h=260',
    created_at: new Date().toISOString()
  },
  date_of_birth: '2001-05-14',
  gender: 'male',
  blood_group: 'O+',
  allergies: 'Penicillin, Shellfish',
  medical_history_summary: 'Occasional seasonal allergic rhinitis, active runner',
  is_demo: true,
};

// Generate realistic slots for today and next 5 days
function generateSeedSlots(): AppointmentSlot[] {
  const slots: AppointmentSlot[] = [];
  const today = new Date();

  initialAssignments.forEach((assignment) => {
    for (let dayOffset = 0; dayOffset < 5; dayOffset++) {
      const d = new Date(today);
      d.setDate(today.getDate() + dayOffset);
      const dateStr = d.toISOString().split('T')[0];

      // Morning session: 09:30, 10:15, 11:00, 11:45
      const morningTimes = ['09:30', '10:15', '11:00', '11:45'];
      morningTimes.forEach((time, idx) => {
        const [h, m] = time.split(':').map(Number);
        const endH = m + 30 >= 60 ? h + 1 : h;
        const endM = (m + 30) % 60;
        const endTimeStr = `${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`;
        
        slots.push({
          id: `slot-${assignment.id}-${dateStr}-${idx}`,
          doctor_assignment_id: assignment.id,
          slot_date: dateStr,
          start_time: time,
          end_time: endTimeStr,
          start_timestamp_utc: new Date(`${dateStr}T${time}:00+05:30`).toISOString(),
          end_timestamp_utc: new Date(`${dateStr}T${endTimeStr}:00+05:30`).toISOString(),
          status: 'available',
        });
      });

      // Evening session: 16:00, 16:45, 17:30, 18:15
      const eveningTimes = ['16:00', '16:45', '17:30', '18:15'];
      eveningTimes.forEach((time, idx) => {
        const [h, m] = time.split(':').map(Number);
        const endH = m + 30 >= 60 ? h + 1 : h;
        const endM = (m + 30) % 60;
        const endTimeStr = `${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`;
        
        slots.push({
          id: `slot-${assignment.id}-${dateStr}-eve-${idx}`,
          doctor_assignment_id: assignment.id,
          slot_date: dateStr,
          start_time: time,
          end_time: endTimeStr,
          start_timestamp_utc: new Date(`${dateStr}T${time}:00+05:30`).toISOString(),
          end_timestamp_utc: new Date(`${dateStr}T${endTimeStr}:00+05:30`).toISOString(),
          status: 'available',
        });
      });
    }
  });

  return slots;
}

// Initial Appointments
const initialSlotsData = generateSeedSlots();

// Reserve first slot for an existing demo appointment
const seedApptSlot = initialSlotsData[1];
seedApptSlot.status = 'booked';

export const initialAppointments: Appointment[] = [
  {
    id: 'appt-demo-1',
    booking_reference: 'CANTO-2026-X8F9',
    patient_id: initialPatient.id,
    patient: initialPatient,
    doctor_id: initialDoctors[0].id,
    doctor: initialDoctors[0],
    branch_id: initialBranches[0].id,
    branch: initialBranches[0],
    slot_id: seedApptSlot.id,
    appointment_date: seedApptSlot.slot_date,
    start_time: seedApptSlot.start_time,
    end_time: seedApptSlot.end_time,
    consultation_type: 'in_person',
    status: 'confirmed',
    chief_complaint: 'Persistent hormonal acne flare-up and localized hyperpigmentation',
    symptoms: 'Mild irritation on cheeks, exacerbated by friction and humidity',
    payment_status: 'paid',
    is_demo: true,
    created_at: new Date().toISOString()
  }
];

export const initialWhatsAppNotifications: WhatsAppNotification[] = [
  {
    id: 'notif-1',
    appointment_id: 'appt-demo-1',
    patient_id: initialPatient.id,
    patient_phone: initialPatient.profile.phone || '+91 99001 23456',
    template_id: 'canto_appointment_confirmed_v1',
    template_params: {
      patient_name: initialPatient.profile.first_name,
      booking_reference: 'CANTO-2026-X8F9',
      date: seedApptSlot.slot_date,
      time: seedApptSlot.start_time
    },
    zoho_message_id: 'zoho_cpaas_msg_9812401',
    status: 'delivered',
    attempt_count: 1,
    submitted_at: new Date(Date.now() - 3600000).toISOString(),
    delivered_at: new Date(Date.now() - 3500000).toISOString(),
    created_at: new Date(Date.now() - 3600000).toISOString()
  }
];

export const initialConsultations: Consultation[] = [
  {
    id: 'cons-1',
    appointment_id: 'appt-demo-1',
    patient_id: initialPatient.id,
    doctor_id: initialDoctors[0].id,
    status: 'in_progress',
    clinical_summary: 'Initial dermatological review for adult acne vulgaris. Skin barrier compromised.',
    notes: [
      {
        id: 'note-1',
        consultation_id: 'cons-1',
        soap_type: 'subjective',
        note_content: 'Patient reports 3-month history of inflammatory papules on lower cheeks.',
        is_private_to_clinicians: false,
        created_at: new Date().toISOString()
      },
      {
        id: 'note-2',
        consultation_id: 'cons-1',
        soap_type: 'objective',
        note_content: 'Grade II inflammatory papules with minimal post-inflammatory erythema.',
        is_private_to_clinicians: false,
        created_at: new Date().toISOString()
      },
      {
        id: 'note-3',
        consultation_id: 'cons-1',
        soap_type: 'assessment',
        note_content: 'Acne vulgaris grade 2 with mild barrier disruption.',
        is_private_to_clinicians: false,
        created_at: new Date().toISOString()
      },
      {
        id: 'note-4',
        consultation_id: 'cons-1',
        soap_type: 'plan',
        note_content: 'Gentle ceramide cleanser + Adapalene 0.1% gel alternate nights.',
        is_private_to_clinicians: false,
        created_at: new Date().toISOString()
      }
    ]
  }
];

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

  // Queries
  getHospitals() { return this.hospitals; }
  getBranches() { return this.branches; }
  getSpecialities() { return this.specialities; }
  getDoctors() { return this.doctors; }
  getPatient() { return this.currentPatient; }
  getAssignments() { return this.assignments; }
  
  getSlotsForDoctor(doctorId: string, dateStr?: string) {
    const assignment = this.assignments.find(a => a.doctor_id === doctorId && a.is_active);
    if (!assignment) return [];
    return this.slots.filter(s => 
      s.doctor_assignment_id === assignment.id &&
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
      status: 'confirmed',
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
      hospital_id: 'hosp-1',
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
      is_demo: true
    };
    this.branches.push(newBranch);
    notifyListeners();
  }
}

export const cantoDB = new CantoDatabaseEngine();
