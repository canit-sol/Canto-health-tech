import { apiUrl, extractApiError } from '../lib/apiConfig';
import type {
  DirectoryHospital,
  DirectoryBranch,
  DirectoryDoctor,
} from '../types/directory';

/**
 * Maps an authoritative backend hospital payload to DirectoryHospital without
 * injecting fabricated or hardcoded fallback records.
 */
export function convertApiHospitalToDirectory(
  hosp: any,
  rawBranches: any[] = [],
  rawDoctors: any[] = []
): DirectoryHospital {
  const branches: DirectoryBranch[] = rawBranches.map((b) => ({
    id: String(b.id || b.ROWID || ''),
    name: b.name || b.branch_name || '',
    slug:
      b.slug ||
      (b.name || b.branch_name || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, ''),
    address: b.address_line1 || b.address || '',
    city: b.city || hosp.city || '',
    phone: b.phone || hosp.contact_phone || '',
    emergency24x7: Boolean(b.emergency24x7),
    specialities: Array.isArray(b.specialities)
      ? b.specialities.map((s: any) => (typeof s === 'string' ? s : s?.name)).filter(Boolean)
      : [],
  }));

  const doctors: DirectoryDoctor[] = rawDoctors.map((doc) => {
    const firstName = doc.profile?.first_name || doc.first_name || '';
    const lastName = doc.profile?.last_name || doc.last_name || '';
    const fullName = doc.name || `${firstName} ${lastName}`.trim();
    const slug =
      doc.doctor_slug ||
      doc.slug ||
      fullName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    const primarySpec =
      doc.speciality_name ||
      doc.speciality ||
      (Array.isArray(doc.specialities) && doc.specialities[0]?.name) ||
      '';
    const docBranches: any[] = Array.isArray(doc.branches) ? doc.branches : [];
    const brNames = docBranches.map((b) => b.name || b.branch_name).filter(Boolean);
    const brSlugs = docBranches
      .map((b) => b.slug || b.branch_slug)
      .filter(Boolean);

    return {
      id: String(doc.id || doc.ROWID || ''),
      name: fullName,
      slug,
      designation: doc.designation || '',
      qualification: doc.qualification || '',
      speciality: primarySpec,
      experience: Number(doc.experience_years ?? doc.experience ?? 0),
      fee: Number(doc.consultation_fee ?? doc.fee ?? 0),
      languages: Array.isArray(doc.languages) ? doc.languages : [],
      hospitalName: hosp.name || '',
      hospitalSlug: hosp.slug || '',
      branchNames: brNames,
      branchSlugs: brSlugs,
      demo: false,
      realDoctorId: String(doc.id || doc.ROWID || ''),
      avatar_url: doc.profile?.avatar_url || doc.avatar_url,
      bio: doc.bio,
      registration_number: doc.registration_number || doc.medical_license_number,
      registration_council: doc.registration_council,
      registration_year: doc.registration_year,
      registration_verified: Boolean(doc.registration_verified ?? doc.is_verified),
      qualifications_detail: Array.isArray(doc.qualifications_detail) ? doc.qualifications_detail : [],
      awards: Array.isArray(doc.awards) ? doc.awards : [],
      memberships: Array.isArray(doc.memberships) ? doc.memberships : [],
      social_links: doc.social_links,
      show_social_public: doc.show_social_public,
    };
  });

  const slug =
    hosp.slug ||
    (hosp.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

  return {
    id: String(hosp.id || hosp.ROWID || ''),
    name: hosp.name || '',
    slug,
    type: 'hospital',
    city: hosp.city || '',
    shortAbout: hosp.description || hosp.about || '',
    contact: {
      phone: hosp.contact_phone || '',
      email: hosp.contact_email || '',
      website: hosp.social_links?.website || '',
    },
    branches,
    doctors,
    demo: false,
  };
}

/**
 * Fetches all hospitals from the backend API. Propagates errors (including HTTP 503
 * CATALYST_UNAVAILABLE) rather than returning mock or fallback data.
 */
export async function fetchAllHospitals(): Promise<DirectoryHospital[]> {
  const res = await fetch(apiUrl('/api/hospitals'));
  if (!res.ok) {
    throw await extractApiError(res, 'Unable to load hospitals.');
  }
  const rows = await res.json();
  if (!Array.isArray(rows)) {
    return [];
  }
  return rows.map((h) => convertApiHospitalToDirectory(h, h.branches || [], h.doctors || []));
}

/**
 * Fetches a single hospital (with branches & doctors) by slug from the backend API.
 * Returns null strictly on HTTP 404; throws ApiError on 5xx / 503 / network failures.
 */
export async function fetchHospitalBySlug(slug: string): Promise<DirectoryHospital | null> {
  const res = await fetch(apiUrl(`/api/hospitals/${encodeURIComponent(slug)}`));
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    throw await extractApiError(res, 'Unable to load hospital details.');
  }
  const data = await res.json();
  const hosp = data.hospital || data;
  if (!hosp || !hosp.id) {
    return null;
  }
  return convertApiHospitalToDirectory(hosp, data.branches || [], data.doctors || []);
}

/**
 * Fetches all doctors from the backend API. Never falls back to mock data.
 */
export async function fetchAllDirectoryDoctors(): Promise<DirectoryDoctor[]> {
  const res = await fetch(apiUrl('/api/doctors'));
  if (!res.ok) {
    throw await extractApiError(res, 'Unable to load doctors.');
  }
  const rows = await res.json();
  if (!Array.isArray(rows)) {
    return [];
  }
  return rows.map((doc: any) => {
    const firstName = doc.profile?.first_name || doc.first_name || '';
    const lastName = doc.profile?.last_name || doc.last_name || '';
    const fullName = doc.name || `${firstName} ${lastName}`.trim();
    const slug =
      doc.doctor_slug ||
      doc.slug ||
      fullName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    return {
      id: String(doc.id || ''),
      name: fullName,
      slug,
      designation: doc.designation || '',
      qualification: doc.qualification || '',
      speciality: doc.speciality_name || doc.specialities?.[0]?.name || '',
      experience: Number(doc.experience_years ?? 0),
      fee: Number(doc.consultation_fee ?? 0),
      languages: Array.isArray(doc.languages) ? doc.languages : [],
      hospitalName: doc.hospital_name || '',
      hospitalSlug: doc.hospital_slug || '',
      branchNames: Array.isArray(doc.assignments)
        ? doc.assignments.map((a: any) => a.branch_name).filter(Boolean)
        : [],
      branchSlugs: Array.isArray(doc.assignments)
        ? doc.assignments.map((a: any) => a.branch_slug).filter(Boolean)
        : [],
      demo: false,
      realDoctorId: String(doc.id || ''),
      avatar_url: doc.profile?.avatar_url || doc.avatar_url,
      bio: doc.bio,
    };
  });
}

/**
 * Fetches specialities from the backend API. Never returns hardcoded fallback lists.
 */
export async function fetchSpecialitiesList(): Promise<string[]> {
  const res = await fetch(apiUrl('/api/specialities'));
  if (!res.ok) {
    throw await extractApiError(res, 'Unable to load specialities.');
  }
  const rows = await res.json();
  if (!Array.isArray(rows)) {
    return [];
  }
  return Array.from(
    new Set(rows.map((s: any) => (typeof s === 'string' ? s : s?.name)).filter(Boolean))
  ).sort();
}
