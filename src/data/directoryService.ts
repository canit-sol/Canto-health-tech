import { cantoDB } from '../lib/supabaseClient';
import { 
  DirectoryHospital, 
  DirectoryBranch, 
  DirectoryDoctor, 
  demoHospitals, 
  demoClinics, 
  soloDoctors 
} from './demo-directory';

// ---------------------------------------------------------------------------
// Real CANTO hospital representation dynamically built from database layer
// ---------------------------------------------------------------------------
export function getRealCantoHospital(): DirectoryHospital {
  const dbHosp = cantoDB.getHospitals()[0] || {
    id: 'hosp-1',
    name: 'CANTO Central Health',
    contact_email: 'care@cantohealth.io',
    contact_phone: '+91 80 4912 0000',
  };
  const dbBranches = cantoDB.getBranches();
  const dbDoctors = cantoDB.getDoctors();

  const branchSpecialityMap: Record<string, string[]> = {
    'branch-1': ['Cardiology', 'Dermatology & Aesthetic', 'Internal Medicine'],
    'branch-2': ['Pediatrics & Adolescent', 'Orthopedics & Spine', 'Neurology & Cognition'],
    'branch-3': ['Mental Health & Mind', 'ENT & Head-Neck', 'Dermatology & Aesthetic'],
  };

  const branches: DirectoryBranch[] = dbBranches.map((b) => {
    const slug = b.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    return {
      id: b.id,
      name: b.name,
      slug,
      address: b.address_line1,
      city: b.city,
      phone: b.phone,
      emergency24x7: b.id === 'branch-1',
      specialities: branchSpecialityMap[b.id] || ['General Practice'],
    };
  });

  const doctorBranchMap: Record<string, { names: string[]; slugs: string[] }> = {
    'doc-1': { names: ['Indiranagar Care Hub'], slugs: ['indiranagar-care-hub'] },
    'doc-2': { names: ['Indiranagar Care Hub', 'Koramangala Wellness Center'], slugs: ['indiranagar-care-hub', 'koramangala-wellness-center'] },
    'doc-3': { names: ['HSR Innovation Clinic'], slugs: ['hsr-innovation-clinic'] },
    'doc-4': { names: ['Koramangala Wellness Center'], slugs: ['koramangala-wellness-center'] },
  };

  const doctorLanguageMap: Record<string, string[]> = {
    'doc-1': ['English', 'Hindi', 'Kannada'],
    'doc-2': ['English', 'Malayalam', 'Hindi'],
    'doc-3': ['English', 'Urdu', 'Hindi'],
    'doc-4': ['English', 'Kannada', 'Marathi'],
  };

  const doctorBranchFeeMap: Record<string, Record<string, number>> = {
    'doc-1': { 'Indiranagar Care Hub': 900 },
    'doc-2': { 'Indiranagar Care Hub': 1200, 'Koramangala Wellness Center': 1500 },
    'doc-3': { 'HSR Innovation Clinic': 1400 },
    'doc-4': { 'Koramangala Wellness Center': 1000 },
  };

  const doctorScheduleMap: Record<string, Record<string, { day: string; morning?: string; evening?: string; isOff?: boolean }[]>> = {
    'doc-1': {
      'Indiranagar Care Hub': [
        { day: 'Mon', morning: '9:30 AM to 1:00 PM', evening: '4:00 PM to 7:00 PM' },
        { day: 'Tue', morning: '9:30 AM to 1:00 PM' },
        { day: 'Wed', morning: '9:30 AM to 1:00 PM', evening: '4:00 PM to 7:00 PM' },
        { day: 'Thu', morning: '9:30 AM to 1:00 PM' },
        { day: 'Fri', morning: '9:30 AM to 1:00 PM', evening: '4:00 PM to 7:00 PM' },
        { day: 'Sat', morning: '10:00 AM to 1:00 PM' },
        { day: 'Sun', isOff: true },
      ]
    },
    'doc-2': {
      'Indiranagar Care Hub': [
        { day: 'Mon', morning: '9:30 AM to 1:30 PM' },
        { day: 'Tue', isOff: true },
        { day: 'Wed', morning: '9:30 AM to 1:30 PM' },
        { day: 'Thu', isOff: true },
        { day: 'Fri', isOff: true },
        { day: 'Sat', isOff: true },
        { day: 'Sun', isOff: true },
      ],
      'Koramangala Wellness Center': [
        { day: 'Mon', isOff: true },
        { day: 'Tue', morning: '9:30 AM to 1:30 PM' },
        { day: 'Wed', isOff: true },
        { day: 'Thu', morning: '9:30 AM to 1:30 PM' },
        { day: 'Fri', isOff: true },
        { day: 'Sat', isOff: true },
        { day: 'Sun', isOff: true },
      ]
    },
    'doc-3': {
      'HSR Innovation Clinic': [
        { day: 'Mon', evening: '2:30 PM to 6:30 PM' },
        { day: 'Tue', isOff: true },
        { day: 'Wed', evening: '2:30 PM to 6:30 PM' },
        { day: 'Thu', isOff: true },
        { day: 'Fri', evening: '2:30 PM to 6:30 PM' },
        { day: 'Sat', isOff: true },
        { day: 'Sun', isOff: true },
      ]
    },
    'doc-4': {
      'Koramangala Wellness Center': [
        { day: 'Mon', evening: '2:00 PM to 6:00 PM' },
        { day: 'Tue', isOff: true },
        { day: 'Wed', isOff: true },
        { day: 'Thu', isOff: true },
        { day: 'Fri', evening: '2:00 PM to 6:00 PM' },
        { day: 'Sat', isOff: true },
        { day: 'Sun', isOff: true },
      ]
    }
  };

  const doctors: DirectoryDoctor[] = dbDoctors.map((doc) => {
    const fullName = `${doc.profile.first_name} ${doc.profile.last_name}`;
    const slug = fullName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    const primarySpec = doc.specialities?.[0]?.name || 'General Medicine';
    const brInfo = doctorBranchMap[doc.id] || { names: [branches[0]?.name || 'Main'], slugs: [branches[0]?.slug || 'main'] };

    return {
      id: doc.id,
      name: fullName,
      slug,
      designation: doc.experience_years >= 15 ? 'Lead Consultant' : doc.experience_years >= 10 ? 'Senior Consultant' : 'Consultant',
      qualification: doc.qualification,
      speciality: primarySpec,
      experience: doc.experience_years,
      fee: doc.consultation_fee,
      languages: doctorLanguageMap[doc.id] || ['English', 'Hindi'],
      hospitalName: 'CANTO Central Health',
      hospitalSlug: 'canto-central',
      branchNames: brInfo.names,
      branchSlugs: brInfo.slugs,
      branchFees: doctorBranchFeeMap[doc.id] || { [brInfo.names[0] || 'Main']: doc.consultation_fee },
      demo: false, // REAL DOCTOR from database!
      realDoctorId: doc.id,
      avatar_url: doc.profile.avatar_url,
      bio: doc.bio,
      registration_number: doc.registration_number,
      registration_council: doc.registration_council,
      registration_year: doc.registration_year,
      registration_verified: doc.registration_verified,
      qualifications_detail: doc.qualifications_detail,
      awards: doc.awards,
      memberships: doc.memberships,
      social_links: doc.social_links,
      show_social_public: doc.show_social_public,
      time_off_until: doc.id === 'doc-3' ? '26 Nov 2026' : null,
      weekly_schedule_override: doctorScheduleMap[doc.id],
    };
  });

  return {
    id: dbHosp.id,
    name: dbHosp.name,
    slug: 'canto-central',
    type: 'hospital',
    city: 'Bengaluru',
    shortAbout: 'Premier healthcare network providing multi-specialty clinical care, advanced diagnostics, and integrated outpatient consultations.',
    contact: {
      phone: dbHosp.contact_phone || '+91 80 4912 0000',
      email: dbHosp.contact_email || 'care@cantohealth.io',
      website: 'https://cantohealth.io',
    },
    branches,
    doctors,
    demo: false,
  };
}

// ---------------------------------------------------------------------------
// Query Services
// ---------------------------------------------------------------------------

export function getAllHospitals(): DirectoryHospital[] {
  return [getRealCantoHospital(), ...demoHospitals];
}

export function getAllClinics(): DirectoryHospital[] {
  return [...demoClinics];
}

export function getAllDirectoryDoctors(): DirectoryDoctor[] {
  const hospitals = getAllHospitals();
  const clinics = getAllClinics();
  const all: DirectoryDoctor[] = [];

  hospitals.forEach(h => all.push(...h.doctors));
  clinics.forEach(c => all.push(...c.doctors));
  all.push(...soloDoctors);

  return all;
}

export function getHospitalOrClinicBySlug(slug: string): DirectoryHospital | undefined {
  const all = [...getAllHospitals(), ...getAllClinics()];
  return all.find(e => e.slug === slug);
}

export function getDoctorBySlug(slug: string): DirectoryDoctor | undefined {
  const all = getAllDirectoryDoctors();
  // 1. Exact slug match
  const exact = all.find((d) => d.slug.toLowerCase() === slug.toLowerCase());
  if (exact) return exact;

  // 2. Slug without dr- prefix
  const normalized = slug.toLowerCase().replace(/^dr-/, '');
  const prefixMatch = all.find((d) => d.slug.toLowerCase().replace(/^dr-/, '') === normalized);
  if (prefixMatch) return prefixMatch;

  // 3. Fallback to ID match
  return all.find((d) => d.id === slug);
}

export function getCitiesList(): string[] {
  const hospitals = getAllHospitals();
  const clinics = getAllClinics();
  const cities = new Set<string>();

  hospitals.forEach(h => cities.add(h.city));
  clinics.forEach(c => cities.add(c.city));

  return Array.from(cities).sort();
}

export function getSpecialitiesList(): string[] {
  const doctors = getAllDirectoryDoctors();
  const specs = new Set<string>();

  doctors.forEach(d => {
    if (d.speciality) specs.add(d.speciality);
  });

  return Array.from(specs).sort();
}

export function getDirectoryCounts() {
  const hospitals = getAllHospitals();
  const clinics = getAllClinics();
  const doctors = getAllDirectoryDoctors();

  return {
    hospitalsCount: hospitals.length,
    clinicsCount: clinics.length,
    doctorsCount: doctors.length,
  };
}
