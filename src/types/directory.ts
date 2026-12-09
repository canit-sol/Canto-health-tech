import { DoctorSocialLinks } from './database';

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
