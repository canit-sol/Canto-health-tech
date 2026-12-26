/**
 * Canonical frontend slug normalization & validation helpers aligned with backend/slug_utils.py.
 */

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const RESERVED_SLUGS = new Set([
  'about', 'account', 'admin', 'api', 'appointments', 'assets', 'auth',
  'book', 'booking', 'branch-admin', 'branches', 'canto', 'catalyst',
  'contact', 'dashboard', 'design-system', 'dev', 'developer', 'directory',
  'doctor', 'doctors', 'forgot-password', 'health', 'help', 'hospital', 'hospital-admin',
  'hospitals', 'login', 'logout', 'patient', 'portal', 'privacy', 'profile',
  'public', 'register', 'requirements', 'reset-password', 'set-password', 'settings',
  'signin', 'signup', 'specialities', 'static', 'super-admin', 'support',
  'system', 'terms', 'webhook',
]);

export function normalizeSlugText(value: string): string {
  return (value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function validateHospitalSlug(rawSlug: string): string | null {
  const candidate = (rawSlug || '').trim();
  if (!candidate) {
    return 'Slug cannot be empty.';
  }
  if (candidate !== candidate.toLowerCase()) {
    return 'Slug must use lowercase letters only.';
  }
  if (!SLUG_PATTERN.test(candidate)) {
    return 'Use only lowercase letters, numbers, and single hyphens (e.g. apollo-bangalore).';
  }
  if (RESERVED_SLUGS.has(candidate)) {
    return `The slug "${candidate}" is a reserved platform path.`;
  }
  return null;
}

export function resolveDoctorBookingUrl(
  hospitalSlug: string | undefined,
  hospitalName: string | undefined,
  doctorItem: any
): string | null {
  if (doctorItem?.booking_url && !doctorItem.booking_url.startsWith('/hospital/')) {
    return doctorItem.booking_url;
  }
  const hSlug = normalizeSlugText(hospitalSlug || '') || normalizeSlugText(hospitalName || '');
  if (!hSlug) return null;
  const profileName =
    doctorItem?.profile?.name ||
    `${doctorItem?.profile?.first_name || ''} ${doctorItem?.profile?.last_name || ''}`.trim() ||
    doctorItem?.name ||
    '';
  const dSlug =
    doctorItem?.doctor_slug ||
    doctorItem?.slug ||
    normalizeSlugText(profileName);
  if (!dSlug) return null;
  return `/${hSlug}/${dSlug}`;
}
