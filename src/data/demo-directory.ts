import { DoctorSocialLinks } from '../types/database';

export type EntityType = 'hospital' | 'clinic';

export interface DirectoryBranch {
  id: string;
  name: string;
  slug: string;
  address: string;
  city: string;
  phone: string;
  emergency24x7?: boolean;
  specialities: string[];
}

export interface DirectoryDoctor {
  id: string;
  name: string;
  slug: string;
  designation: string;
  qualification: string;
  speciality: string;
  experience: number;
  fee: number;
  languages: string[];
  hospitalName: string;
  hospitalSlug?: string;
  branchNames?: string[];
  branchSlugs?: string[];
  branchFees?: Record<string, number>;
  isIndependent?: boolean;
  demo: boolean;
  realDoctorId?: string;
  avatar_url?: string;
  bio?: string;
  registration_number?: string | null;
  registration_council?: string | null;
  registration_year?: number | null;
  registration_verified?: boolean;
  qualifications_detail?: { degree: string; institution: string; year: number | string; type?: 'degree' | 'fellowship' | 'training' }[];
  awards?: string[];
  memberships?: string[];
  social_links?: DoctorSocialLinks;
  show_social_public?: boolean;
  time_off_until?: string | null;
  weekly_schedule_override?: Record<string, { day: string; morning?: string; evening?: string; isOff?: boolean }[]>;
}

export interface DirectoryHospital {
  id: string;
  name: string;
  slug: string;
  type: EntityType;
  city: string;
  shortAbout: string;
  contact: {
    phone: string;
    email: string;
    website: string;
  };
  branches: DirectoryBranch[];
  doctors: DirectoryDoctor[];
  demo: boolean;
}

// ---------------------------------------------------------------------------
// DEMO HOSPITALS (RPS Hospitals, VS Hospitals) + DEMO CLINICS (CLF Clinic, etc.)
// DOCTORS: Doc 1, Doc 2, Doc 3, etc.
// Plain initials tile placeholders only. Strictly separated with demo: true.
// ---------------------------------------------------------------------------

export const demoHospitals: DirectoryHospital[] = [
  {
    id: 'demo-hosp-rps',
    name: 'RPS Hospitals',
    slug: 'rps-hospitals',
    type: 'hospital',
    city: 'Bengaluru',
    shortAbout: 'Comprehensive multi-specialty tertiary healthcare hospital equipped with advanced cardiac care, trauma units, and robotic surgery infrastructure.',
    contact: {
      phone: '+91 80 2341 8800',
      email: 'care@rpshospitals.in',
      website: 'https://rpshospitals.in',
    },
    demo: true,
    branches: [
      {
        id: 'demo-br-rps-1',
        name: 'RPS Central Campus',
        slug: 'rps-central-campus',
        address: 'Bellary Road, Near Hebbal Flyover, Hebbal',
        city: 'Bengaluru',
        phone: '+91 80 2341 8801',
        emergency24x7: true,
        specialities: ['Cardiology', 'Neurology & Cognition', 'Orthopedics & Spine'],
      },
      {
        id: 'demo-br-rps-2',
        name: 'RPS City Care Hub',
        slug: 'rps-city-care',
        address: 'Margosa Road, Between 15th & 16th Cross, Malleshwaram',
        city: 'Bengaluru',
        phone: '+91 80 2341 8802',
        emergency24x7: false,
        specialities: ['Internal Medicine', 'Pediatrics & Adolescent', 'ENT & Head-Neck'],
      },
    ],
    doctors: [
      {
        id: 'demo-doc-1',
        name: 'Doc 1',
        slug: 'doc-1',
        designation: 'Senior Consultant Cardiologist',
        qualification: 'MBBS, MD (General Medicine), DM (Cardiology)',
        speciality: 'Cardiology',
        experience: 16,
        fee: 1400,
        languages: ['English', 'Hindi', 'Kannada'],
        hospitalName: 'RPS Hospitals',
        hospitalSlug: 'rps-hospitals',
        branchNames: ['RPS Central Campus'],
        branchSlugs: ['rps-central-campus'],
        demo: true,
        bio: 'Senior cardiologist specializing in interventional cardiology, radial coronary angiography, and preventive cardiovascular diagnostics.',
        registration_number: 'KMC-41209-2008',
        registration_council: 'Karnataka Medical Council',
        registration_year: 2008,
        registration_verified: false,
        qualifications_detail: [
          { degree: 'MBBS', institution: 'Bangalore Medical College & Research Institute', year: 2002, type: 'degree' },
          { degree: 'MD (General Medicine)', institution: 'Madras Medical College, Chennai', year: 2005, type: 'degree' },
          { degree: 'DM (Cardiology)', institution: 'Sri Jayadeva Institute of Cardiovascular Sciences', year: 2008, type: 'degree' },
        ],
        branchFees: { 'RPS Central Campus': 1400 },
      },
      {
        id: 'demo-doc-2',
        name: 'Doc 2',
        slug: 'doc-2',
        designation: 'Director of Neurosurgery',
        qualification: 'MBBS, MS (General Surgery), MCh (Neurosurgery)',
        speciality: 'Neurology & Cognition',
        experience: 20,
        fee: 1800,
        languages: ['English', 'Tamil', 'Hindi'],
        hospitalName: 'RPS Hospitals',
        hospitalSlug: 'rps-hospitals',
        branchNames: ['RPS Central Campus'],
        branchSlugs: ['rps-central-campus'],
        demo: true,
        bio: 'Senior neurosurgeon specializing in minimally invasive spine surgery, microvascular decompression, and complex neuro-trauma recovery.',
      },
      {
        id: 'demo-doc-3',
        name: 'Doc 3',
        slug: 'doc-3',
        designation: 'Consultant Orthopedic Surgeon',
        qualification: 'MBBS, MS (Orthopedics), Fellowship Joint Reconstruction',
        speciality: 'Orthopedics & Spine',
        experience: 12,
        fee: 1100,
        languages: ['English', 'Telugu', 'Hindi'],
        hospitalName: 'RPS Hospitals',
        hospitalSlug: 'rps-hospitals',
        branchNames: ['RPS Central Campus'],
        branchSlugs: ['rps-central-campus'],
        demo: true,
        bio: 'Specialist in arthroscopic joint preservation, computer-navigated total knee replacements, and sports injury management.',
      },
      {
        id: 'demo-doc-4',
        name: 'Doc 4',
        slug: 'doc-4',
        designation: 'Consultant Pediatrician',
        qualification: 'MBBS, DCH, DNB (Pediatrics)',
        speciality: 'Pediatrics & Adolescent',
        experience: 9,
        fee: 950,
        languages: ['English', 'Kannada', 'Hindi'],
        hospitalName: 'RPS Hospitals',
        hospitalSlug: 'rps-hospitals',
        branchNames: ['RPS City Care Hub'],
        branchSlugs: ['rps-city-care'],
        demo: true,
        bio: 'Compassionate pediatric specialist caring for newborn growth milestones, developmental assessments, and childhood immunizations.',
      },
      {
        id: 'demo-doc-5',
        name: 'Doc 5',
        slug: 'doc-5',
        designation: 'Senior ENT & Head-Neck Specialist',
        qualification: 'MBBS, MS (ENT), Fellowship Rhinology',
        speciality: 'ENT & Head-Neck',
        experience: 15,
        fee: 1200,
        languages: ['English', 'Malayalam', 'Hindi'],
        hospitalName: 'RPS Hospitals',
        hospitalSlug: 'rps-hospitals',
        branchNames: ['RPS City Care Hub'],
        branchSlugs: ['rps-city-care'],
        demo: true,
        bio: 'Consultant otorhinolaryngologist experienced in endoscopic sinus surgeries, hearing restoration, and chronic allergy therapies.',
      },
      {
        id: 'demo-doc-6',
        name: 'Doc 6',
        slug: 'doc-6',
        designation: 'Consultant Physician',
        qualification: 'MBBS, MD (Internal Medicine)',
        speciality: 'Internal Medicine',
        experience: 11,
        fee: 900,
        languages: ['English', 'Kannada', 'Hindi'],
        hospitalName: 'RPS Hospitals',
        hospitalSlug: 'rps-hospitals',
        branchNames: ['RPS City Care Hub'],
        branchSlugs: ['rps-city-care'],
        demo: true,
        bio: 'Primary care and internal medicine clinician dedicated to adult metabolic disorders, hypertension management, and annual preventive checks.',
      },
    ],
  },
  {
    id: 'demo-hosp-vs',
    name: 'VS Hospitals',
    slug: 'vs-hospitals',
    type: 'hospital',
    city: 'Mumbai',
    shortAbout: 'Premier multi-specialty institution renowned for advanced cardiology, robotic joint replacement, oncology, and comprehensive surgical interventions.',
    contact: {
      phone: '+91 22 2640 1200',
      email: 'care@vshospitals.org',
      website: 'https://vshospitals.org',
    },
    demo: true,
    branches: [
      {
        id: 'demo-br-vs-1',
        name: 'VS Hospital Bandra Central',
        slug: 'bandra-central',
        address: 'Turner Road, Near Waterfield Junction, Bandra West',
        city: 'Mumbai',
        phone: '+91 22 2640 1201',
        emergency24x7: true,
        specialities: ['Cardiology', 'Orthopedics & Spine', 'Dermatology & Aesthetic'],
      },
      {
        id: 'demo-br-vs-2',
        name: 'VS Care Pavilion Andheri',
        slug: 'andheri-pavilion',
        address: 'Link Road, Opp Metro Station, Andheri West',
        city: 'Mumbai',
        phone: '+91 22 2640 1301',
        emergency24x7: false,
        specialities: ['Neurology & Cognition', 'Mental Health & Mind', 'Internal Medicine'],
      },
      {
        id: 'demo-br-vs-3',
        name: 'VS Health Center Powai',
        slug: 'powai-center',
        address: 'Central Avenue, Hiranandani Gardens, Powai',
        city: 'Mumbai',
        phone: '+91 22 2640 1401',
        emergency24x7: false,
        specialities: ['Pediatrics & Adolescent', 'ENT & Head-Neck'],
      },
    ],
    doctors: [
      {
        id: 'demo-doc-7',
        name: 'Doc 7',
        slug: 'doc-7',
        designation: 'Chief Cardiac Surgeon',
        qualification: 'MBBS, MS, MCh (Cardiothoracic Surgery)',
        speciality: 'Cardiology',
        experience: 22,
        fee: 2200,
        languages: ['English', 'Marathi', 'Hindi'],
        hospitalName: 'VS Hospitals',
        hospitalSlug: 'vs-hospitals',
        branchNames: ['VS Hospital Bandra Central'],
        branchSlugs: ['bandra-central'],
        demo: true,
        bio: 'Pioneer in arterial revascularization, beating heart bypass procedures, and minimally invasive valve surgeries.',
      },
      {
        id: 'demo-doc-8',
        name: 'Doc 8',
        slug: 'doc-8',
        designation: 'Senior Consultant Dermatologist',
        qualification: 'MBBS, MD (Dermatology, Venereology & Leprosy)',
        speciality: 'Dermatology & Aesthetic',
        experience: 14,
        fee: 1300,
        languages: ['English', 'Bengali', 'Hindi'],
        hospitalName: 'VS Hospitals',
        hospitalSlug: 'vs-hospitals',
        branchNames: ['VS Hospital Bandra Central'],
        branchSlugs: ['bandra-central'],
        demo: true,
        bio: 'Renowned clinical dermatologist focusing on psoriasis treatment, autoimmune skin therapies, and cosmetic dermatology.',
      },
      {
        id: 'demo-doc-9',
        name: 'Doc 9',
        slug: 'doc-9',
        designation: 'Consultant Spine Surgeon',
        qualification: 'MBBS, MS (Orthopedics), Fellowship Spine Surgery',
        speciality: 'Orthopedics & Spine',
        experience: 12,
        fee: 1500,
        languages: ['English', 'Gujarati', 'Hindi'],
        hospitalName: 'VS Hospitals',
        hospitalSlug: 'vs-hospitals',
        branchNames: ['VS Hospital Bandra Central'],
        branchSlugs: ['bandra-central'],
        demo: true,
        bio: 'Spine care specialist experienced in endoscopic disc surgeries, postural rehabilitation, and scoliosis management.',
      },
      {
        id: 'demo-doc-10',
        name: 'Doc 10',
        slug: 'doc-10',
        designation: 'Consultant Neuropsychiatrist',
        qualification: 'MBBS, MD (Psychiatry)',
        speciality: 'Mental Health & Mind',
        experience: 8,
        fee: 1200,
        languages: ['English', 'Gujarati', 'Hindi'],
        hospitalName: 'VS Hospitals',
        hospitalSlug: 'vs-hospitals',
        branchNames: ['VS Care Pavilion Andheri'],
        branchSlugs: ['andheri-pavilion'],
        demo: true,
        bio: 'Focuses on clinical anxiety, sleep hygiene, young adult stress management, and neuro-cognitive behavioral guidance.',
      },
      {
        id: 'demo-doc-11',
        name: 'Doc 11',
        slug: 'doc-11',
        designation: 'Senior Pediatrician',
        qualification: 'MBBS, MD (Pediatrics), Fellowship Pediatric Pulmonology',
        speciality: 'Pediatrics & Adolescent',
        experience: 10,
        fee: 1100,
        languages: ['English', 'Marathi', 'Hindi'],
        hospitalName: 'VS Hospitals',
        hospitalSlug: 'vs-hospitals',
        branchNames: ['VS Health Center Powai'],
        branchSlugs: ['powai-center'],
        demo: true,
        bio: 'Pediatric care specialist with clinical interest in childhood asthma, respiratory allergies, and developmental immunology.',
      },
    ],
  },
];

export const demoClinics: DirectoryHospital[] = [
  {
    id: 'demo-clinic-clf',
    name: 'CLF Clinic',
    slug: 'clf-clinic',
    type: 'clinic',
    city: 'Bengaluru',
    shortAbout: 'Neighborhood primary care and diagnostic clinic providing comprehensive family wellness, routine pediatric care, and preventative medicine.',
    contact: {
      phone: '+91 80 4120 7733',
      email: 'care@clfclinic.in',
      website: 'https://clfclinic.in',
    },
    demo: true,
    // Single branch clinic: per rule, page will show address and specialities directly
    branches: [
      {
        id: 'demo-br-clf-1',
        name: 'CLF Indiranagar Hub',
        slug: 'clf-indiranagar',
        address: '12th Main Road, HAL 2nd Stage, Indiranagar',
        city: 'Bengaluru',
        phone: '+91 80 4120 7733',
        emergency24x7: false,
        specialities: ['Internal Medicine', 'Pediatrics & Adolescent', 'Dermatology & Aesthetic'],
      },
    ],
    doctors: [
      {
        id: 'demo-doc-12',
        name: 'Doc 12',
        slug: 'doc-12',
        designation: 'Family Medicine Consultant',
        qualification: 'MBBS, DNB (Family Medicine)',
        speciality: 'Internal Medicine',
        experience: 10,
        fee: 700,
        languages: ['English', 'Tamil', 'Hindi'],
        hospitalName: 'CLF Clinic',
        hospitalSlug: 'clf-clinic',
        branchNames: ['CLF Indiranagar Hub'],
        branchSlugs: ['clf-indiranagar'],
        demo: true,
        bio: 'Family physician passionate about preventive lifestyle medicine, diabetes monitoring, and long-term holistic wellness.',
      },
      {
        id: 'demo-doc-13',
        name: 'Doc 13',
        slug: 'doc-13',
        designation: 'Consultant Pediatrician',
        qualification: 'MBBS, MD (Pediatrics)',
        speciality: 'Pediatrics & Adolescent',
        experience: 8,
        fee: 750,
        languages: ['English', 'Kannada', 'Hindi'],
        hospitalName: 'CLF Clinic',
        hospitalSlug: 'clf-clinic',
        branchNames: ['CLF Indiranagar Hub'],
        branchSlugs: ['clf-indiranagar'],
        demo: true,
        bio: 'Pediatric practitioner focused on infant nutrition, immunization charts, and adolescent development.',
      },
      {
        id: 'demo-doc-14',
        name: 'Doc 14',
        slug: 'doc-14',
        designation: 'Consultant Dermatologist',
        qualification: 'MBBS, DDVL (Dermatology)',
        speciality: 'Dermatology & Aesthetic',
        experience: 6,
        fee: 850,
        languages: ['English', 'Hindi', 'Punjabi'],
        hospitalName: 'CLF Clinic',
        hospitalSlug: 'clf-clinic',
        branchNames: ['CLF Indiranagar Hub'],
        branchSlugs: ['clf-indiranagar'],
        demo: true,
        bio: 'Clinical dermatologist experienced in eczema, acne management, chemical peels, and hair-fall diagnostics.',
      },
    ],
  },
  {
    id: 'demo-clinic-2',
    name: 'MindTree Cognitive Clinic',
    slug: 'mindtree-clinic',
    type: 'clinic',
    city: 'Bengaluru',
    shortAbout: 'Specialized mental wellness and cognitive behavioral center focusing on evidence-based therapies, stress management, and adolescent counseling.',
    contact: {
      phone: '+91 80 4150 9922',
      email: 'support@mindtreeclinic.org',
      website: 'https://mindtreeclinic.org',
    },
    demo: true,
    // Single branch clinic: per rule, page will show address and specialities directly
    branches: [
      {
        id: 'demo-br-mt-1',
        name: 'Koramangala 5th Block',
        slug: 'koramangala-5th-block',
        address: 'Koramangala Club Road, 5th Block, Koramangala',
        city: 'Bengaluru',
        phone: '+91 80 4150 9922',
        emergency24x7: false,
        specialities: ['Mental Health & Mind', 'Neurology & Cognition'],
      },
    ],
    doctors: [
      {
        id: 'demo-doc-15',
        name: 'Doc 15',
        slug: 'doc-15',
        designation: 'Senior Clinical Psychologist',
        qualification: 'M.Phil (Clinical Psychology), Ph.D.',
        speciality: 'Mental Health & Mind',
        experience: 12,
        fee: 1600,
        languages: ['English', 'Hindi', 'Gujarati'],
        hospitalName: 'MindTree Cognitive Clinic',
        hospitalSlug: 'mindtree-clinic',
        branchNames: ['Koramangala 5th Block'],
        branchSlugs: ['koramangala-5th-block'],
        demo: true,
        bio: 'Expert in cognitive behavioral therapy (CBT), adult anxiety remediation, and executive burnout resilience.',
      },
      {
        id: 'demo-doc-16',
        name: 'Doc 16',
        slug: 'doc-16',
        designation: 'Consultant Neuro-Cognitive Specialist',
        qualification: 'MBBS, MD (Psychiatry), Fellowship Neuro-Psychiatry',
        speciality: 'Neurology & Cognition',
        experience: 9,
        fee: 1400,
        languages: ['English', 'Bengali', 'Hindi'],
        hospitalName: 'MindTree Cognitive Clinic',
        hospitalSlug: 'mindtree-clinic',
        branchNames: ['Koramangala 5th Block'],
        branchSlugs: ['koramangala-5th-block'],
        demo: true,
        bio: 'Specialist in memory assessments, adult ADHD diagnostics, and early neurodegenerative intervention.',
      },
    ],
  },
  {
    id: 'demo-clinic-3',
    name: 'Aura Skin & Aesthetic Care',
    slug: 'aura-skin-clinic',
    type: 'clinic',
    city: 'Pune',
    shortAbout: 'Boutique aesthetic dermatology and trichology clinic offering precision laser procedures and clinical skincare protocols.',
    contact: {
      phone: '+91 20 2615 4400',
      email: 'care@auraskinclinic.in',
      website: 'https://auraskinclinic.in',
    },
    demo: true,
    // Multi-branch clinic: shows branch cards
    branches: [
      {
        id: 'demo-br-as-1',
        name: 'Koregaon Park Flagship',
        slug: 'koregaon-park',
        address: 'North Main Road, Lane 5, Koregaon Park',
        city: 'Pune',
        phone: '+91 20 2615 4401',
        emergency24x7: false,
        specialities: ['Dermatology & Aesthetic', 'Internal Medicine'],
      },
      {
        id: 'demo-br-as-2',
        name: 'Kothrud Care Pavilion',
        slug: 'kothrud',
        address: 'Paud Road, Near Vanaz Corner, Kothrud',
        city: 'Pune',
        phone: '+91 20 2615 4402',
        emergency24x7: false,
        specialities: ['Dermatology & Aesthetic', 'ENT & Head-Neck'],
      },
    ],
    doctors: [
      {
        id: 'demo-doc-17',
        name: 'Doc 17',
        slug: 'doc-17',
        designation: 'Chief Aesthetic Dermatologist',
        qualification: 'MBBS, MD (Dermatology), Fellowship Aesthetic Medicine',
        speciality: 'Dermatology & Aesthetic',
        experience: 13,
        fee: 1100,
        languages: ['English', 'Marathi', 'Hindi'],
        hospitalName: 'Aura Skin & Aesthetic Care',
        hospitalSlug: 'aura-skin-clinic',
        branchNames: ['Koregaon Park Flagship'],
        branchSlugs: ['koregaon-park'],
        demo: true,
        bio: 'Clinical aesthetician focused on laser resurfacing, pigmentation therapy, and customized anti-aging regimes.',
      },
      {
        id: 'demo-doc-18',
        name: 'Doc 18',
        slug: 'doc-18',
        designation: 'Consultant Lifestyle Physician',
        qualification: 'MBBS, MD (Internal Medicine)',
        speciality: 'Internal Medicine',
        experience: 11,
        fee: 800,
        languages: ['English', 'Hindi', 'Marathi'],
        hospitalName: 'Aura Skin & Aesthetic Care',
        hospitalSlug: 'aura-skin-clinic',
        branchNames: ['Koregaon Park Flagship'],
        branchSlugs: ['koregaon-park'],
        demo: true,
        bio: 'Integrative internal medicine specialist addressing gut-skin axis, hormonal acne, and metabolic wellness.',
      },
    ],
  },
];

export const soloDoctors: DirectoryDoctor[] = [
  {
    id: 'solo-doc-19',
    name: 'Doc 19',
    slug: 'doc-19',
    designation: 'Senior Cardiologist & Arrhythmia Specialist',
    qualification: 'MBBS, MD, DM (Cardiology), FACC',
    speciality: 'Cardiology',
    experience: 18,
    fee: 1500,
    languages: ['English', 'Bengali', 'Hindi'],
    hospitalName: 'Independent practice',
    isIndependent: true,
    demo: true,
    bio: 'Independent cardiac electrophysiologist advising on palpitations, pacemaker checkups, and secondary prevention of coronary artery disease.',
  },
  {
    id: 'solo-doc-20',
    name: 'Doc 20',
    slug: 'doc-20',
    designation: 'Senior Consultant ENT & Allergy Specialist',
    qualification: 'MBBS, DLO, DNB (ENT)',
    speciality: 'ENT & Head-Neck',
    experience: 15,
    fee: 1000,
    languages: ['English', 'Kannada', 'Hindi'],
    hospitalName: 'Independent practice',
    isIndependent: true,
    demo: true,
    bio: 'Private consultant for chronic sinusitis, adult hearing assessments, vertigo evaluation, and vocal cord wellness.',
  },
  {
    id: 'solo-doc-21',
    name: 'Doc 21',
    slug: 'doc-21',
    designation: 'Consultant Spine & Sports Injury Specialist',
    qualification: 'MBBS, MS (Orthopedics), MCh (Orth)',
    speciality: 'Orthopedics & Spine',
    experience: 12,
    fee: 1200,
    languages: ['English', 'Malayalam', 'Hindi'],
    hospitalName: 'Independent practice',
    isIndependent: true,
    demo: true,
    bio: 'Independent orthopedic practitioner specializing in runners knee injuries, cervical posture corrections, and non-surgical joint preservation.',
  },
];
