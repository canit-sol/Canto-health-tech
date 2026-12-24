/**
 * CANTO Health Tech — Shared Frontend Input Validation & Formatting Rules
 * Mirrors `backend/validators.py` limits and patterns.
 */

export const LIMITS = {
  NAME_MIN: 2,
  NAME_MAX: 60,
  EMAIL_MAX: 254,
  PASSWORD_MIN: 8,
  PASSWORD_MAX: 128,
  FEE_MAX: 100000,
  URL_MAX: 300,
  EXP_MIN: 0,
  EXP_MAX: 70,
  REG_MIN: 4,
  REG_MAX: 30,
  BIO_MAX: 1000,
  INSTAGRAM_BIO_MAX: 150,
  REASON_MAX: 300,
  NOTES_MAX: 1000,
  SLUG_MIN: 3,
  SLUG_MAX: 50,
  MAX_BOOKING_DAYS_AHEAD: 90,
  MAX_PAGE_SIZE: 50,
  ALLOWED_SLOT_DURATIONS: [10, 15, 20, 30, 45, 60] as const,
};

export const RESERVED_SLUGS = new Set([
  'admin', 'login', 'logout', 'api', 'health', 'docs', 'redoc', 'openapi',
  'set-password', 'reset-password', 'forgot-password', 'developer',
  'hospital-admin', 'doctor', 'patient', 'privacy', 'terms', 'assets',
]);

export function stripHtmlAndControl(raw: string): string {
  return (raw || '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .replace(/<[^>]+>/g, '');
}

export function normalizeIndiaPhoneInput(raw: string): string {
  let s = (raw || '').trim();
  if (s.startsWith('+91')) s = s.slice(3);
  const digits = s.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2, 12);
  }
  return digits.slice(0, 10);
}

export function validateIndiaPhone(raw: string, required = true): string | null {
  const digits = normalizeIndiaPhoneInput(raw);
  if (!digits) return required ? 'Mobile number is required.' : null;
  if (!/^[6-9]\d{9}$/.test(digits)) {
    return 'Enter a valid 10-digit Indian mobile number starting with 6-9.';
  }
  return null;
}

export function validateEmail(raw: string, required = true): string | null {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return required ? 'Email address is required.' : null;
  if (s.length > LIMITS.EMAIL_MAX || /\s/.test(s) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)) {
    return 'Enter a valid email address (max 254 characters, no spaces).';
  }
  return null;
}

export function validatePersonName(raw: string, label = 'Name', required = true): string | null {
  const s = stripHtmlAndControl(raw).replace(/\s+/g, ' ').trim();
  if (!s) return required ? `${label} is required.` : null;
  if (s.length < LIMITS.NAME_MIN || s.length > LIMITS.NAME_MAX || !/^[A-Za-z][A-Za-z .'-]{1,59}$/.test(s)) {
    return `${label} must be 2-60 characters using letters, spaces, ., ', or -.`;
  }
  return null;
}

export function validateOrgName(raw: string, label = 'Name', required = true): string | null {
  const s = stripHtmlAndControl(raw).replace(/\s+/g, ' ').trim();
  if (!s) return required ? `${label} is required.` : null;
  if (s.length < LIMITS.NAME_MIN || s.length > LIMITS.NAME_MAX || !/^[A-Za-z0-9][A-Za-z0-9 .'\-&]{1,59}$/.test(s)) {
    return `${label} must be 2-60 characters using letters, digits, spaces, ., ', -, or &.`;
  }
  return null;
}

export function validateAge(raw: string | number, required = false): string | null {
  if (raw === '' || raw === null || raw === undefined) return required ? 'Age is required.' : null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 120) return 'Age must be a whole number between 0 and 120.';
  return null;
}

export function validatePinCode(raw: string, required = false): string | null {
  const s = (raw || '').trim();
  if (!s) return required ? 'PIN code is required.' : null;
  if (!/^[1-9]\d{5}$/.test(s)) return 'PIN code must be exactly 6 digits and cannot start with 0.';
  return null;
}

export function validatePassword(raw: string, email?: string): string | null {
  if (!raw || raw.length < LIMITS.PASSWORD_MIN) return 'Password must be at least 8 characters.';
  if (raw.length > LIMITS.PASSWORD_MAX) return 'Password must be at most 128 characters.';
  if (email && raw.trim().toLowerCase() === email.trim().toLowerCase()) {
    return 'Password cannot be the same as your email address.';
  }
  return null;
}

export function validateMoney(raw: string | number | null | undefined, required = false): string | null {
  if (raw === '' || raw === null || raw === undefined) return required ? 'Amount is required.' : null;
  const n = Number(raw);
  if (Number.isNaN(n) || n < 0 || n > LIMITS.FEE_MAX) return 'Amount must be between ₹0 and ₹1,00,000.';
  if (Math.round(n * 100) !== n * 100) return 'Amount can have at most 2 decimal places.';
  return null;
}

export function formatINR(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) return '';
  return `₹${Number(amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function validateHttpsUrl(raw: string, label = 'URL'): string | null {
  const s = (raw || '').trim();
  if (!s) return null;
  const low = s.toLowerCase();
  if (low.startsWith('javascript:') || low.startsWith('data:') || low.startsWith('vbscript:')) {
    return `${label} uses a forbidden URL scheme.`;
  }
  if (s.length > LIMITS.URL_MAX || !low.startsWith('https://')) {
    return `${label} must start with https:// and be at most 300 characters.`;
  }
  try {
    const u = new URL(s);
    if (!u.hostname.includes('.')) return `${label} must include a valid host.`;
  } catch {
    return `${label} is not a valid URL.`;
  }
  return null;
}

export function validateSlug(raw: string, label = 'Slug'): string | null {
  const s = (raw || '').trim().toLowerCase();
  if (s.length < LIMITS.SLUG_MIN || s.length > LIMITS.SLUG_MAX || !/^[a-z0-9](?:[a-z0-9-]{1,48}[a-z0-9])$/.test(s)) {
    return `${label} must be 3-50 lowercase letters, digits, or hyphens (no leading/trailing hyphen).`;
  }
  if (RESERVED_SLUGS.has(s)) return `${label} '${s}' is reserved.`;
  return null;
}

export function formatDateDDMMMYYYY(isoDate: string): string {
  if (!isoDate) return '';
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

export function formatTime12h(hhmm: string): string {
  if (!hhmm || !hhmm.includes(':')) return hhmm || '';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}
