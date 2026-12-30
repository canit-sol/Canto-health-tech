import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useRouter } from '../../lib/router';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { useToast } from '../common/Toast';
import { PatientNotFound404 } from './PatientNotFound404';
import { BranchSelectionStep } from './BranchSelectionStep';
import { BookingConfirmationCard } from './BookingConfirmationCard';
import { HospitalComingSoon } from './HospitalComingSoon';
import { formatDeduplicatedAddress } from './HospitalLandingTemplate';
import { DoctorSocialLinks as DoctorSocialIconLinks } from '../common/DoctorSocialLinks';
import { DoctorSocialProfileCard } from '../common/DoctorSocialProfileCard';
import {
  DoctorInstagramPip,
  extractInstagramHandle,
  getInstagramPipBio,
} from '../common/DoctorInstagramPip';
import { SocialLinkPills, DoctorSocialLinks } from '../ui/SocialLinkPills';
import {
  DSButton,
  DSInput,
  DSTextarea,
  DSCard,
  DSBadge,
  DSEmptyState,
  DSPageContainer,
  DSPageHeader,
  DSSectionLabel,
  DSSkeleton,
  DSSkeletonCard,
  DSSkeletonSlotGrid,
} from '../design-system';
import {
  Building2,
  MapPin,
  Phone,
  Mail,
  Clock,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Stethoscope,
  User,
  Users,
  ShieldCheck,
  HeartPulse,
  Sparkles,
  Activity,
  Brain,
  Smile,
  Baby,
  Ear,
  Check,
  Search,
  Award,
  Info,
  AlertCircle,
  RefreshCw,
  Briefcase,
  Globe,
  Menu,
  X,
  CreditCard,
} from 'lucide-react';

interface HospitalPatientFlowProps {
  hospitalSlug: string;
  directDoctorSlug?: string;
  directBookMode?: boolean;
}

interface HospitalData {
  id: string;
  name: string;
  slug: string;
  tagline?: string;
  description?: string;
  logo_url?: string;
  cover_image_url?: string;
  contact_phone?: string;
  contact_email?: string;
  city?: string;
  accreditations?: string[];
}

interface BranchItem {
  id: string;
  name: string;
  slug: string;
  code: string;
  address_line1: string;
  city: string;
  state?: string | null;
  phone: string;
  image_url?: string | null;
  map_url?: string | null;
  doctor_count: number;
  speciality_count: number;
}

interface SpecialityItem {
  id: string;
  name: string;
  slug: string;
  icon_name?: string;
  description?: string;
  doctor_count: number;
}

interface DoctorItem {
  id: string;
  doctor_slug: string;
  assignment_id: string;
  name: string;
  first_name: string;
  last_name: string;
  avatar_url?: string;
  qualification?: string | null;
  experience_years?: number | null;
  bio?: string | null;
  designation?: string | null;
  speciality_name?: string;
  branch_name?: string;
  branch_address?: string | null;
  consultation_fee?: number | null;
  slot_duration_minutes?: number | null;
  working_days: string[];
  speciality_id?: string;
  next_available?: {
    date: string;
    start_time: string;
    end_time: string;
    label: string;
  } | null;
  is_verified?: boolean;
  registration_verified?: boolean;
  medical_license_number?: string | null;
  registration_council?: string | null;
  registration_year?: number | null;
  languages?: string[];
  expertise_areas?: string[];
  areas_of_expertise?: string[];
  awards?: string[];
  memberships?: string[];
  qualifications_detail?: string[];
  social_links?: DoctorSocialLinks;
  show_social_public?: boolean;
}

interface PatientFormErrors {
  firstName?: string;
  lastName?: string;
  age?: string;
  gender?: string;
  phone?: string;
  email?: string;
  notes?: string;
  pinCode?: string;
}

function stripHtmlTags(raw: string): string {
  return raw.replace(/<[^>]*>/g, '').trim();
}

function formatTime12Hour(time24?: string | null): string {
  if (!time24) return '';
  const [hStr, mStr] = time24.split(':');
  const hours = Number(hStr);
  const minutes = Number(mStr);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return time24;
  const period = hours >= 12 ? 'PM' : 'AM';
  const h12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${h12}:${String(minutes).padStart(2, '0')} ${period}`;
}

function formatDateLongLabel(iso?: string | null): string {
  if (!iso) return '';
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return iso;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  const weekday = d.toLocaleDateString('en-US', { weekday: 'short' });
  const day = String(d.getDate()).padStart(2, '0');
  const month = d.toLocaleDateString('en-US', { month: 'short' });
  return `${weekday}, ${day} ${month} ${d.getFullYear()}`;
}

type SlotPeriodKey = 'morning' | 'afternoon' | 'evening';

function getSlotPeriod(time24: string): SlotPeriodKey {
  const [hStr, mStr] = time24.split(':');
  const totalMinutes = Number(hStr) * 60 + Number(mStr);
  if (totalMinutes < 12 * 60) return 'morning';
  if (totalMinutes <= 17 * 60) return 'afternoon';
  return 'evening';
}

const SLOT_PERIOD_GROUPS: Array<{ key: SlotPeriodKey; label: string }> = [
  { key: 'morning', label: 'Morning' },
  { key: 'afternoon', label: 'Afternoon' },
  { key: 'evening', label: 'Evening' },
];

interface SlotItem {
  start_time: string;
  end_time: string;
  session_type: string;
  duration_minutes: number;
  status: string;
}

function getInitials(name?: string): string {
  if (!name) return '';
  const cleaned = name.replace(/^Dr\.?\s+/i, '').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return (parts[0]?.slice(0, 2) || '').toUpperCase();
}

export const HospitalPatientFlow: React.FC<HospitalPatientFlowProps> = ({
  hospitalSlug,
  directDoctorSlug,
  directBookMode = false,
}) => {
  const { queryParams, navigate } = useRouter();
  const { showToast } = useToast();

  // Route resolution state
  const [resolveStatus, setResolveStatus] = useState<'loading' | 'valid' | 'redirect' | 'coming_soon' | '404' | 'error'>('loading');
  const [notFoundSlug, setNotFoundSlug] = useState<string>('');
  const [flowError, setFlowError] = useState<string>('');
  const [retryCount, setRetryCount] = useState<number>(0);

  // Core Data loaded dynamically from DB
  const [hospital, setHospital] = useState<HospitalData | null>(null);
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [isLoadingHospital, setIsLoadingHospital] = useState(true);

  // Active step parameters from query string
  const selectedBranchSlug = queryParams.get('branch') || '';
  const selectedSpecSlug = queryParams.get('speciality') || '';
  const selectedDoctorSlug = directDoctorSlug || queryParams.get('doctor') || '';
  const wantsDetailsStep = queryParams.get('step') === 'details';
  const dateParam = queryParams.get('date') || '';
  const slotParam = queryParams.get('slot') || '';
  const endParam = queryParams.get('end') || '';

  // Step 2: Specialities for selected branch
  const [specialities, setSpecialities] = useState<SpecialityItem[]>([]);
  const [isLoadingSpecialities, setIsLoadingSpecialities] = useState(false);
  const [specialitiesError, setSpecialitiesError] = useState<string>('');

  // Step 3: Doctors for selected branch & speciality
  const [doctors, setDoctors] = useState<DoctorItem[]>([]);
  const [isLoadingDoctors, setIsLoadingDoctors] = useState(false);
  const [doctorsError, setDoctorsError] = useState<string>('');

  // Step 4: Active Doctor Details & Booking Data
  const [directDoctorData, setDirectDoctorData] = useState<any>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isLoadingDoctorProfile, setIsLoadingDoctorProfile] = useState(false);
  const [doctorProfileError, setDoctorProfileError] = useState<string>('');

  // Booking Form State
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [slots, setSlots] = useState<SlotItem[]>([]);
  const [slotTimezone, setSlotTimezone] = useState<string>('');
  const [slotEmptyReason, setSlotEmptyReason] = useState<string>('');
  const [slotsError, setSlotsError] = useState<string>('');
  const [isLoadingSlots, setIsLoadingSlots] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<SlotItem | null>(null);
  const [dateWeekPage, setDateWeekPage] = useState<0 | 1>(0);

  const [bookingForSelf, setBookingForSelf] = useState(true);
  const [patientFirstName, setPatientFirstName] = useState('');
  const [patientLastName, setPatientLastName] = useState('');
  const [patientAge, setPatientAge] = useState('');
  const [patientGender, setPatientGender] = useState<'Male' | 'Female' | 'Other' | ''>('');
  const [patientPhoneDigits, setPatientPhoneDigits] = useState('');
  const [patientEmail, setPatientEmail] = useState('');
  const [patientNotes, setPatientNotes] = useState('');
  const [patientCity, setPatientCity] = useState('');
  const [patientPinCode, setPatientPinCode] = useState('');
  const [whatsappConsent, setWhatsappConsent] = useState(false);
  const [expandedSlotGroups, setExpandedSlotGroups] = useState<Record<string, boolean>>({});
  const [formErrors, setFormErrors] = useState<PatientFormErrors>({});
  const [isSubmittingBooking, setIsSubmittingBooking] = useState(false);

  const firstNameInputRef = useRef<HTMLInputElement | null>(null);
  const lastNameInputRef = useRef<HTMLInputElement | null>(null);
  const ageInputRef = useRef<HTMLInputElement | null>(null);
  const phoneInputRef = useRef<HTMLInputElement | null>(null);
  const patientDetailsRef = useRef<HTMLFormElement | null>(null);
  const proceedSectionRef = useRef<HTMLDivElement | null>(null);
  const bookingSectionRef = useRef<HTMLDivElement | null>(null);
  const selectedDateButtonRef = useRef<HTMLButtonElement | null>(null);

  // Step 5: Confirmed Booking Receipt
  const [confirmedReceipt, setConfirmedReceipt] = useState<any>(null);

  // ============================================================================
  // 1. DYNAMIC ROUTE RESOLUTION VIA BACKEND API (No hardcoded reserved list)
  // ============================================================================
  useEffect(() => {
    let isCancelled = false;
    setResolveStatus('loading');
    setFlowError('');

    const resolvePath = directDoctorSlug
      ? (directBookMode ? `${hospitalSlug}/${directDoctorSlug}/book` : `${hospitalSlug}/${directDoctorSlug}`)
      : `${hospitalSlug}/book`;

    fetch(apiUrl(`/api/catalyst/public/flow/resolve/${resolvePath}`))
      .then(async (res) => {
        if (isCancelled) return;
        if (res.status === 404) {
          setResolveStatus('404');
          setNotFoundSlug(resolvePath);
          return;
        }
        if (!res.ok) {
          const apiErr = await extractApiError(
            res,
            'Unable to connect to the booking service right now. Please try again.'
          );
          setFlowError(apiErr.message);
          setResolveStatus('error');
          return;
        }
        const data = await res.json();
        if (isCancelled) return;

        if (data.type === 'redirect') {
          setResolveStatus('redirect');
          navigate(data.redirect_to, { replace: true });
          return;
        }

        if (data.type === 'coming_soon' || data.coming_soon || data.is_published === false) {
          if (data.hospital) {
            setHospital(data.hospital);
          }
          setIsLoadingHospital(false);
          setResolveStatus('coming_soon');
          return;
        }

        if (data.type === 'reserved' || data.type === '404') {
          setResolveStatus('404');
          setNotFoundSlug(resolvePath);
          return;
        }

        setResolveStatus('valid');
      })
      .catch(() => {
        if (!isCancelled) {
          setFlowError('Unable to reach the booking service. Please check your connection and try again.');
          setResolveStatus('error');
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [hospitalSlug, directDoctorSlug, directBookMode, navigate, retryCount]);

  // ============================================================================
  // 2. FETCH HOSPITAL BRANDING & PHYSICAL BRANCHES
  // ============================================================================
  useEffect(() => {
    if (resolveStatus !== 'valid') return;

    let isCancelled = false;
    setIsLoadingHospital(true);
    setFlowError('');

    fetch(apiUrl(`/api/catalyst/public/flow/${hospitalSlug}`))
      .then(async (res) => {
        if (isCancelled) return;
        if (res.status === 404) {
          setIsLoadingHospital(false);
          setResolveStatus('404');
          setNotFoundSlug(hospitalSlug);
          return;
        }
        if (!res.ok) {
          const apiErr = await extractApiError(
            res,
            'Unable to load hospital details right now. Please try again.'
          );
          setFlowError(apiErr.message);
          setIsLoadingHospital(false);
          setResolveStatus('error');
          return;
        }
        const data = await res.json();
        if (isCancelled) return;
        if (data.redirect) {
          navigate(data.redirect_to, { replace: true });
          return;
        }
        if (data.coming_soon || data.is_published === false) {
          if (data.hospital) setHospital(data.hospital);
          setIsLoadingHospital(false);
          setResolveStatus('coming_soon');
          return;
        }
        setHospital(data.hospital);
        setBranches(data.branches || []);
        setIsLoadingHospital(false);
      })
      .catch(() => {
        if (!isCancelled) {
          setFlowError('Unable to reach the booking service. Please check your connection and try again.');
          setIsLoadingHospital(false);
          setResolveStatus('error');
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [hospitalSlug, resolveStatus, navigate, retryCount]);

  // ============================================================================
  // 3. FETCH SPECIALITIES FOR BRANCH (Only specialities with active doctors)
  // ============================================================================
  useEffect(() => {
    if (!selectedBranchSlug || resolveStatus !== 'valid') {
      setSpecialities([]);
      setSpecialitiesError('');
      return;
    }

    let isCancelled = false;
    setIsLoadingSpecialities(true);
    setSpecialitiesError('');

    fetch(apiUrl(`/api/catalyst/public/flow/${hospitalSlug}/branches/${selectedBranchSlug}/specialities`))
      .then(async (res) => {
        if (isCancelled) return;
        if (!res.ok) {
          const apiErr = await extractApiError(res, 'Unable to load specialities for this branch.');
          setSpecialities([]);
          setSpecialitiesError(apiErr.message);
          setIsLoadingSpecialities(false);
          return;
        }
        const data = await res.json();
        if (isCancelled) return;
        setSpecialities(data.specialities || []);
        setIsLoadingSpecialities(false);
      })
      .catch(() => {
        if (!isCancelled) {
          setSpecialities([]);
          setSpecialitiesError('Unable to reach the booking service to load specialities.');
          setIsLoadingSpecialities(false);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [hospitalSlug, selectedBranchSlug, resolveStatus, retryCount]);

  // ============================================================================
  // 4. FETCH DOCTORS FOR BRANCH & SPECIALITY
  // ============================================================================
  useEffect(() => {
    if (!selectedBranchSlug || !selectedSpecSlug || resolveStatus !== 'valid') {
      setDoctors([]);
      setDoctorsError('');
      return;
    }

    let isCancelled = false;
    setIsLoadingDoctors(true);
    setDoctorsError('');

    fetch(apiUrl(`/api/catalyst/public/flow/${hospitalSlug}/branches/${selectedBranchSlug}/specialities/${selectedSpecSlug}/doctors`))
      .then(async (res) => {
        if (isCancelled) return;
        if (!res.ok) {
          const apiErr = await extractApiError(res, 'Unable to load doctors for this speciality.');
          setDoctors([]);
          setDoctorsError(apiErr.message);
          setIsLoadingDoctors(false);
          return;
        }
        const data = await res.json();
        if (isCancelled) return;
        setDoctors(data.doctors || []);
        setIsLoadingDoctors(false);
      })
      .catch(() => {
        if (!isCancelled) {
          setDoctors([]);
          setDoctorsError('Unable to reach the booking service to load doctors.');
          setIsLoadingDoctors(false);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [hospitalSlug, selectedBranchSlug, selectedSpecSlug, resolveStatus, retryCount]);

  // ============================================================================
  // 5. FETCH DIRECT DOCTOR PROFILE (Slug 2 or selected in flow)
  // ============================================================================
  useEffect(() => {
    if (!selectedDoctorSlug || resolveStatus !== 'valid') {
      setDirectDoctorData(null);
      setDoctorProfileError('');
      return;
    }

    let isCancelled = false;
    setIsLoadingDoctorProfile(true);
    setDoctorProfileError('');

    fetch(apiUrl(`/api/catalyst/public/flow/${hospitalSlug}/doctors/${selectedDoctorSlug}`))
      .then(async (res) => {
        if (isCancelled) return;
        if (res.status === 404) {
          setIsLoadingDoctorProfile(false);
          setResolveStatus('404');
          setNotFoundSlug(`${hospitalSlug}/${selectedDoctorSlug}`);
          return;
        }
        if (!res.ok) {
          const apiErr = await extractApiError(res, 'Unable to load clinician profile.');
          setDoctorProfileError(apiErr.message);
          setIsLoadingDoctorProfile(false);
          return;
        }
        const data = await res.json();
        if (isCancelled) return;
        if (data.redirect) {
          navigate(data.redirect_to, { replace: true });
          return;
        }
        setDirectDoctorData(data);
        setIsLoadingDoctorProfile(false);

        // Validate branch & branch-specific speciality combination on direct doctor URLs
        if (data.branches && data.branches.length > 0) {
          const matchedBranch =
            data.branches.find((b: any) => b.branch_slug === selectedBranchSlug) ||
            data.branches[0];
          const branchSpecs: any[] = Array.isArray(matchedBranch?.specialities) && matchedBranch.specialities.length > 0
            ? matchedBranch.specialities
            : matchedBranch?.speciality
            ? [matchedBranch.speciality]
            : [];
          const matchedSpec =
            branchSpecs.find((sp: any) => sp.slug === selectedSpecSlug) ||
            branchSpecs[0] ||
            null;
          const nextBranchSlug = matchedBranch?.branch_slug || '';
          const nextSpecSlug = matchedSpec?.slug || '';
          const needsBranchFix = nextBranchSlug && selectedBranchSlug !== nextBranchSlug;
          const needsSpecFix = nextSpecSlug && selectedSpecSlug !== nextSpecSlug;
          if (directDoctorSlug && (needsBranchFix || needsSpecFix)) {
            const docBase = directBookMode
              ? `/${hospitalSlug}/${selectedDoctorSlug}/book`
              : `/${hospitalSlug}/${selectedDoctorSlug}`;
            const qs = new URLSearchParams();
            if (nextBranchSlug) qs.set('branch', nextBranchSlug);
            if (nextSpecSlug) qs.set('speciality', nextSpecSlug);
            if (dateParam) qs.set('date', dateParam);
            if (slotParam) qs.set('slot', slotParam);
            if (endParam) qs.set('end', endParam);
            if (wantsDetailsStep) qs.set('step', 'details');
            navigate(`${docBase}?${qs.toString()}`, { replace: true });
          }
        }
      })
      .catch(() => {
        if (!isCancelled) {
          setDoctorProfileError('Unable to reach the booking service to load this clinician profile.');
          setIsLoadingDoctorProfile(false);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [hospitalSlug, selectedDoctorSlug, resolveStatus, selectedBranchSlug, directBookMode, navigate, retryCount]);

  // Active chosen doctor details (branch + branch-specific speciality aware)
  const activeBranchInfo = useMemo(() => {
    if (!directDoctorData?.branches || directDoctorData.branches.length === 0) return null;
    return (
      directDoctorData.branches.find((b: any) => b.branch_slug === selectedBranchSlug) ||
      directDoctorData.branches[0] ||
      null
    );
  }, [directDoctorData, selectedBranchSlug]);

  const activeBranchSpecialities: any[] = useMemo(() => {
    if (!activeBranchInfo) return [];
    if (Array.isArray(activeBranchInfo.specialities) && activeBranchInfo.specialities.length > 0) {
      return activeBranchInfo.specialities;
    }
    return activeBranchInfo.speciality ? [activeBranchInfo.speciality] : [];
  }, [activeBranchInfo]);

  const activeBranchSpecEntry = useMemo(() => {
    if (activeBranchSpecialities.length === 0) return null;
    return (
      activeBranchSpecialities.find((sp: any) => sp.slug === selectedSpecSlug) ||
      activeBranchSpecialities[0] ||
      null
    );
  }, [activeBranchSpecialities, selectedSpecSlug]);

  const effectiveSpecSlug = activeBranchSpecEntry?.slug || selectedSpecSlug || '';

  const activeDoctor: DoctorItem | null = useMemo(() => {
    const d = directDoctorData?.doctor;
    const effFeeRaw =
      activeBranchSpecEntry?.consultation_fee ?? activeBranchInfo?.consultation_fee ?? null;
    const effFee = effFeeRaw != null && Number(effFeeRaw) > 0 ? Number(effFeeRaw) : null;
    const effWorkingDays =
      Array.isArray(activeBranchSpecEntry?.working_days) && activeBranchSpecEntry.working_days.length > 0
        ? activeBranchSpecEntry.working_days
        : activeBranchInfo?.working_days || [];

    if (doctors.length > 0 && selectedDoctorSlug) {
      const match = doctors.find((item) => item.doctor_slug === selectedDoctorSlug);
      if (match) {
        return {
          ...match,
          assignment_id: activeBranchSpecEntry?.assignment_id || activeBranchInfo?.assignment_id || match.assignment_id,
          speciality_name: activeBranchSpecEntry?.name || activeBranchInfo?.speciality?.name || match.speciality_name,
          consultation_fee: effFee ?? match.consultation_fee,
          slot_duration_minutes: activeBranchSpecEntry?.slot_duration_minutes ?? activeBranchInfo?.slot_duration_minutes ?? match.slot_duration_minutes,
          working_days: effWorkingDays.length > 0 ? effWorkingDays : match.working_days,
          is_verified: d?.is_verified,
          registration_verified: Boolean(d?.registration_verified),
          medical_license_number: d?.medical_license_number || null,
          registration_council: d?.registration_council || null,
          registration_year: d?.registration_year || null,
          designation: activeBranchSpecEntry?.designation || activeBranchInfo?.designation || d?.designation || match.designation || null,
          languages: Array.isArray(d?.languages) ? d.languages : [],
          expertise_areas: Array.isArray(d?.expertise_areas)
            ? d.expertise_areas
            : Array.isArray(d?.areas_of_expertise)
            ? d.areas_of_expertise
            : [],
          areas_of_expertise: Array.isArray(d?.areas_of_expertise)
            ? d.areas_of_expertise
            : Array.isArray(d?.expertise_areas)
            ? d.expertise_areas
            : [],
          awards: Array.isArray(d?.awards) ? d.awards : [],
          memberships: Array.isArray(d?.memberships) ? d.memberships : [],
          qualifications_detail: Array.isArray(d?.qualifications_detail) ? d.qualifications_detail : [],
          social_links: d?.social_links || match.social_links || undefined,
          show_social_public: d?.show_social_public ?? match.show_social_public,
          linkedin_url: d?.linkedin_url ?? (match as any).linkedin_url ?? null,
          instagram_url: d?.instagram_url ?? (match as any).instagram_url ?? null,
          instagram_username: d?.instagram_username ?? (match as any).instagram_username ?? null,
          instagram_display_name: d?.instagram_display_name ?? (match as any).instagram_display_name ?? null,
          instagram_followers_count: d?.instagram_followers_count ?? (match as any).instagram_followers_count ?? null,
          instagram_following_count: d?.instagram_following_count ?? (match as any).instagram_following_count ?? null,
          instagram_bio: d?.instagram_bio ?? (match as any).instagram_bio ?? null,
          instagram_handle: d?.instagram_handle ?? (match as any).instagram_handle ?? null,
          facebook_url: d?.facebook_url ?? (match as any).facebook_url ?? null,
          x_url: d?.x_url ?? (match as any).x_url ?? null,
          youtube_url: d?.youtube_url ?? (match as any).youtube_url ?? null,
          website_url: d?.website_url ?? (match as any).website_url ?? null,
        };
      }
    }
    if (d) {
      return {
        id: d.id,
        doctor_slug: d.doctor_slug,
        assignment_id: activeBranchSpecEntry?.assignment_id || activeBranchInfo?.assignment_id || '',
        name: d.name,
        first_name: d.first_name,
        last_name: d.last_name,
        avatar_url: d.avatar_url,
        qualification: d.qualification,
        experience_years: d.experience_years,
        bio: d.bio,
        designation: activeBranchSpecEntry?.designation || activeBranchInfo?.designation || d.designation || null,
        speciality_name: activeBranchSpecEntry?.name || activeBranchInfo?.speciality?.name || d.specialities?.[0]?.name,
        branch_name: activeBranchInfo?.branch_name,
        branch_address: activeBranchInfo?.full_address || activeBranchInfo?.address || null,
        consultation_fee: effFee,
        slot_duration_minutes: activeBranchSpecEntry?.slot_duration_minutes ?? activeBranchInfo?.slot_duration_minutes ?? null,
        working_days: effWorkingDays,
        next_available: activeBranchSpecEntry?.next_available || activeBranchInfo?.next_available || null,
        is_verified: d.is_verified,
        registration_verified: Boolean(d.registration_verified),
        medical_license_number: d.medical_license_number || null,
        registration_council: d.registration_council || null,
        registration_year: d.registration_year || null,
        languages: Array.isArray(d.languages) ? d.languages : [],
        expertise_areas: Array.isArray(d.expertise_areas)
          ? d.expertise_areas
          : Array.isArray(d.areas_of_expertise)
          ? d.areas_of_expertise
          : [],
        areas_of_expertise: Array.isArray(d.areas_of_expertise)
          ? d.areas_of_expertise
          : Array.isArray(d.expertise_areas)
          ? d.expertise_areas
          : [],
        awards: Array.isArray(d.awards) ? d.awards : [],
        memberships: Array.isArray(d.memberships) ? d.memberships : [],
        qualifications_detail: Array.isArray(d.qualifications_detail) ? d.qualifications_detail : [],
        social_links: d.social_links || undefined,
        show_social_public: d.show_social_public,
        linkedin_url: d.linkedin_url ?? null,
        instagram_url: d.instagram_url ?? null,
        instagram_username: d.instagram_username ?? null,
        instagram_display_name: d.instagram_display_name ?? null,
        instagram_followers_count: d.instagram_followers_count ?? null,
        instagram_following_count: d.instagram_following_count ?? null,
        instagram_bio: d.instagram_bio ?? null,
        instagram_handle: d.instagram_handle ?? null,
        facebook_url: d.facebook_url ?? null,
        x_url: d.x_url ?? null,
        youtube_url: d.youtube_url ?? null,
        website_url: d.website_url ?? null,
      };
    }
    return null;
  }, [doctors, selectedDoctorSlug, directDoctorData, selectedBranchSlug]);

  // Active selected branch object
  const activeBranch = useMemo(() => {
    return branches.find((b) => b.slug === selectedBranchSlug) || null;
  }, [branches, selectedBranchSlug]);

  // Active selected speciality object
  const activeSpeciality = useMemo(() => {
    return specialities.find((s) => s.slug === selectedSpecSlug) || null;
  }, [specialities, selectedSpecSlug]);

  // Available next 14 dates for appointment booking (local calendar YYYY-MM-DD)
  const availableDates = useMemo(() => {
    const list = [];
    const today = new Date();
    for (let i = 0; i < 14; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const iso = `${y}-${m}-${day}`;
      const weekday = d.toLocaleDateString('en-US', { weekday: 'short' });
      const dayNum = d.getDate();
      const month = d.toLocaleDateString('en-US', { month: 'short' });
      list.push({ iso, weekday, dayNum, month, isToday: i === 0 });
    }
    return list;
  }, []);

  // Resolve active doctor's working days for the chosen branch from real API data
  const activeBranchSchedule = useMemo(() => {
    if (!directDoctorData?.branches || directDoctorData.branches.length === 0) return null;
    return (
      directDoctorData.branches.find((b: any) => b.branch_slug === selectedBranchSlug) ||
      directDoctorData.branches[0] ||
      null
    );
  }, [directDoctorData, selectedBranchSlug]);

  const knownWorkingDays: string[] | null = useMemo(() => {
    if (activeBranchSpecEntry && Array.isArray(activeBranchSpecEntry.working_days)) {
      return activeBranchSpecEntry.working_days;
    }
    if (activeBranchSchedule && Array.isArray(activeBranchSchedule.working_days)) {
      return activeBranchSchedule.working_days;
    }
    if (activeDoctor && Array.isArray(activeDoctor.working_days) && !isLoadingDoctorProfile) {
      return activeDoctor.working_days;
    }
    return null;
  }, [activeBranchSpecEntry, activeBranchSchedule, activeDoctor, isLoadingDoctorProfile]);

  const dateOptions = useMemo(() => {
    const scheduledSet = knownWorkingDays ? new Set(knownWorkingDays) : null;
    return availableDates.map((item) => ({
      ...item,
      isScheduled: scheduledSet ? scheduledSet.has(item.weekday) : true,
    }));
  }, [availableDates, knownWorkingDays]);

  // Reset selectedDate when changing doctor or branch so the first valid scheduled date auto-selects
  useEffect(() => {
    setSelectedDate('');
  }, [selectedDoctorSlug, selectedBranchSlug]);

  // Auto-select the first available scheduled date (or clear when doctor has no schedule)
  useEffect(() => {
    if (!selectedDoctorSlug || !knownWorkingDays) return;
    const firstScheduled = dateOptions.find((d) => d.isScheduled);
    if (!firstScheduled) {
      if (selectedDate !== '') {
        setSelectedDate('');
      }
      return;
    }
    const preferredIdx = dateParam
      ? dateOptions.findIndex((d) => d.iso === dateParam && d.isScheduled)
      : -1;
    const firstScheduledIdx = dateOptions.findIndex((d) => d.isScheduled);
    const preferredOption = preferredIdx >= 0 ? dateOptions[preferredIdx] : null;
    const currentOption = dateOptions.find((d) => d.iso === selectedDate);
    if (preferredOption && selectedDate !== preferredOption.iso) {
      setSelectedDate(preferredOption.iso);
      setDateWeekPage(preferredIdx >= 7 ? 1 : 0);
    } else if (!selectedDate || !currentOption || !currentOption.isScheduled) {
      setSelectedDate(firstScheduled.iso);
      setDateWeekPage(firstScheduledIdx >= 7 ? 1 : 0);
    }
  }, [selectedDoctorSlug, knownWorkingDays, dateOptions, selectedDate, dateParam]);

  // Keep the selected date visible on narrow 375px viewports when auto-selected
  useEffect(() => {
    if (selectedDate && selectedDateButtonRef.current) {
      selectedDateButtonRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'center',
      });
    }
  }, [selectedDate]);

  // ============================================================================
  // 6. FETCH REAL-TIME SERVER-GENERATED SLOTS IN BRANCH TIMEZONE
  // ============================================================================
  useEffect(() => {
    if (!selectedDoctorSlug || !selectedBranchSlug || !selectedDate || resolveStatus !== 'valid') {
      setSlots([]);
      setSlotEmptyReason('');
      setSlotsError('');
      return;
    }

    let isCancelled = false;
    setIsLoadingSlots(true);
    setSelectedSlot(null);
    setExpandedSlotGroups({});
    setSlotEmptyReason('');
    setSlotsError('');

    const specQuery = effectiveSpecSlug ? `&speciality_slug=${encodeURIComponent(effectiveSpecSlug)}` : '';
    fetch(
      apiUrl(
        `/api/catalyst/public/flow/${hospitalSlug}/doctors/${selectedDoctorSlug}/slots?branch_slug=${encodeURIComponent(selectedBranchSlug)}&date=${encodeURIComponent(selectedDate)}${specQuery}`
      )
    )
      .then(async (res) => {
        if (isCancelled) return;
        if (!res.ok) {
          const apiErr = await extractApiError(res, 'Unable to load available time slots.');
          setSlots([]);
          setSlotsError(apiErr.message);
          setIsLoadingSlots(false);
          return;
        }
        const data = await res.json();
        if (isCancelled) return;
        setSlots(data.slots || []);
        setSlotTimezone(data.branch_timezone || '');
        setSlotEmptyReason(data.reason || data.message || '');
        setIsLoadingSlots(false);
      })
      .catch(() => {
        if (!isCancelled) {
          setSlots([]);
          setSlotEmptyReason('');
          setSlotsError('Unable to connect to the scheduling service. Please try again.');
          setIsLoadingSlots(false);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [hospitalSlug, selectedDoctorSlug, selectedBranchSlug, effectiveSpecSlug, selectedDate, resolveStatus, retryCount]);

  const doctorRouteBase = `/${hospitalSlug}/${selectedDoctorSlug}${directBookMode ? '/book' : ''}`;

  // Navigation handlers
  const handleSelectBranch = (bSlug: string) => {
    if (directDoctorSlug) {
      const targetBranch = directDoctorData?.branches?.find((b: any) => b.branch_slug === bSlug);
      const targetSpecs: any[] =
        Array.isArray(targetBranch?.specialities) && targetBranch.specialities.length > 0
          ? targetBranch.specialities
          : targetBranch?.speciality
          ? [targetBranch.speciality]
          : [];
      const preservedSpec =
        targetSpecs.find((sp: any) => sp.slug === selectedSpecSlug)?.slug || targetSpecs[0]?.slug || '';
      const qs = new URLSearchParams({ branch: bSlug });
      if (preservedSpec) qs.set('speciality', preservedSpec);
      navigate(`/${hospitalSlug}/${directDoctorSlug}${directBookMode ? '/book' : ''}?${qs.toString()}`);
    } else {
      navigate(`/${hospitalSlug}/book?branch=${bSlug}`);
    }
  };

  const handleSelectDoctorSpeciality = (sSlug: string) => {
    if (!directDoctorSlug) return;
    const qs = new URLSearchParams();
    if (selectedBranchSlug) qs.set('branch', selectedBranchSlug);
    if (sSlug) qs.set('speciality', sSlug);
    navigate(`/${hospitalSlug}/${directDoctorSlug}${directBookMode ? '/book' : ''}?${qs.toString()}`);
  };

  const handleSelectSpeciality = (sSlug: string) => {
    navigate(`/${hospitalSlug}/book?branch=${selectedBranchSlug}&speciality=${sSlug}`);
  };

  const handleSelectDoctor = (dSlug: string) => {
    navigate(`/${hospitalSlug}/${dSlug}/book?branch=${selectedBranchSlug}&speciality=${selectedSpecSlug}`);
  };

  const effectiveSlot: SlotItem | null = useMemo(() => {
    if (selectedSlot) return selectedSlot;
    if (slotParam) {
      const match = slots.find((s) => s.start_time === slotParam);
      if (match) return match;
      return {
        start_time: slotParam,
        end_time: endParam || '',
        session_type: 'in_person',
        duration_minutes: activeDoctor?.slot_duration_minutes || 20,
        status: 'available',
      };
    }
    return null;
  }, [selectedSlot, slotParam, endParam, slots, activeDoctor]);

  const effectiveDate = selectedDate || dateParam;
  const isDetailsStep = Boolean(selectedDoctorSlug && wantsDetailsStep && effectiveDate && effectiveSlot);

  const handleSelectSlot = (slot: SlotItem) => {
    setSelectedSlot(slot);
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        proceedSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    }
  };

  const handleProceedToDetails = () => {
    const slotToBook = effectiveSlot;
    if (!slotToBook || !effectiveDate) {
      showToast({
        type: 'info',
        title: 'Select a Time Slot',
        message: 'Please choose an appointment date and time slot first.',
      });
      return;
    }
    const qs = new URLSearchParams();
    if (selectedBranchSlug) qs.set('branch', selectedBranchSlug);
    if (selectedSpecSlug) qs.set('speciality', selectedSpecSlug);
    qs.set('date', effectiveDate);
    qs.set('slot', slotToBook.start_time);
    if (slotToBook.end_time) qs.set('end', slotToBook.end_time);
    qs.set('step', 'details');
    navigate(`${doctorRouteBase}?${qs.toString()}`);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleBackToSchedule = () => {
    const qs = new URLSearchParams();
    if (selectedBranchSlug) qs.set('branch', selectedBranchSlug);
    if (selectedSpecSlug) qs.set('speciality', selectedSpecSlug);
    const searchStr = qs.toString();
    navigate(`${doctorRouteBase}${searchStr ? `?${searchStr}` : ''}`);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleBackStep = (step: 'branch' | 'speciality' | 'doctors') => {
    if (step === 'branch') {
      navigate(`/${hospitalSlug}/book`);
    } else if (step === 'speciality') {
      navigate(`/${hospitalSlug}/book?branch=${selectedBranchSlug}`);
    } else if (step === 'doctors') {
      navigate(`/${hospitalSlug}/book?branch=${selectedBranchSlug}&speciality=${selectedSpecSlug}`);
    }
  };

  // ============================================================================
  // 7. HANDLE BOOKING SUBMISSION (No login, No OTP, Double-booking protected)
  // ============================================================================
  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();

    const nextErrors: PatientFormErrors = {};
    const firstTrim = patientFirstName.trim();
    const lastTrim = patientLastName.trim();
    const ageTrim = patientAge.trim();
    const ageNum = /^\d+$/.test(ageTrim) ? Number(ageTrim) : NaN;
    const phoneDigits = patientPhoneDigits.replace(/\D/g, '');
    const emailTrim = patientEmail.trim();
    const cleanedReason = stripHtmlTags(patientNotes);
    const pinTrim = patientPinCode.trim();

    if (!firstTrim) {
      nextErrors.firstName = 'Please enter the patient first name.';
    }
    if (!lastTrim) {
      nextErrors.lastName = 'Please enter the patient last name.';
    }
    if (!Number.isInteger(ageNum) || ageNum < 0 || ageNum > 120) {
      nextErrors.age = 'Enter a valid age between 0 and 120.';
    }
    if (!patientGender) {
      nextErrors.gender = 'Please select gender.';
    }
    if (!/^[6-9]\d{9}$/.test(phoneDigits)) {
      nextErrors.phone = 'Enter a valid 10-digit Indian mobile number starting with 6–9.';
    }
    if (emailTrim && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrim)) {
      nextErrors.email = 'Please enter a valid email address.';
    }
    if (cleanedReason.length > 300) {
      nextErrors.notes = 'Reason for visit must be 300 characters or fewer.';
    }
    if (pinTrim && !/^\d{6}$/.test(pinTrim)) {
      nextErrors.pinCode = 'Enter a valid 6-digit PIN code.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFormErrors(nextErrors);
      if (nextErrors.firstName) {
        firstNameInputRef.current?.focus();
      } else if (nextErrors.lastName) {
        lastNameInputRef.current?.focus();
      } else if (nextErrors.age) {
        ageInputRef.current?.focus();
      } else if (nextErrors.phone) {
        phoneInputRef.current?.focus();
      }
      const firstError = Object.values(nextErrors)[0];
      showToast({ type: 'info', title: 'Check Patient Details', message: firstError || 'Please complete required fields.' });
      return;
    }

    if (!effectiveSlot || !effectiveDate) {
      showToast({
        type: 'info',
        title: 'Slot Selection',
        message: 'Please select a time slot for your appointment.',
      });
      return;
    }

    setFormErrors({});
    setIsSubmittingBooking(true);

    try {
      const payload = {
        hospital_slug: hospitalSlug,
        branch_slug: selectedBranchSlug,
        speciality_slug: selectedSpecSlug || activeBranchSchedule?.speciality?.slug || '',
        doctor_slug: selectedDoctorSlug,
        appointment_date: effectiveDate,
        start_time: effectiveSlot.start_time,
        end_time: effectiveSlot.end_time,
        booking_for_self: bookingForSelf,
        patient_first_name: firstTrim,
        patient_last_name: lastTrim,
        patient_name: `${firstTrim} ${lastTrim}`.trim(),
        patient_age: ageNum,
        patient_gender: patientGender,
        patient_phone: `+91 ${phoneDigits}`,
        patient_email: emailTrim || null,
        patient_notes: cleanedReason || null,
        patient_city: patientCity.trim() || null,
        patient_pin_code: pinTrim || null,
        whatsapp_consent: whatsappConsent,
      };

      const res = await fetch(apiUrl('/api/catalyst/public/flow/book'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.status === 409) {
        const data = await res.json().catch(() => ({}));
        showToast({
          type: 'error',
          title: 'Slot Unavailable',
          message:
            data.detail || 'This time slot was just booked by another patient. Please select another slot.',
        });
        setIsLoadingSlots(true);
        setSelectedSlot(null);
        handleBackToSchedule();
        const slotsRes = await fetch(
          apiUrl(
            `/api/catalyst/public/flow/${hospitalSlug}/doctors/${selectedDoctorSlug}/slots?branch_slug=${selectedBranchSlug}&date=${selectedDate}`
          )
        );
        if (slotsRes.ok) {
          const freshSlots = await slotsRes.json();
          setSlots(freshSlots.slots || []);
        }
        setIsLoadingSlots(false);
        setIsSubmittingBooking(false);
        return;
      }

      if (!res.ok) {
        throw await extractApiError(res, 'Unable to complete appointment booking.');
      }

      const data = await res.json();

      setConfirmedReceipt(data);
      showToast({ type: 'success', title: 'Appointment Booked', message: 'Appointment booked successfully!' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Booking Failed',
        message: err.message || 'An error occurred while booking. Please try again.',
      });
    } finally {
      setIsSubmittingBooking(false);
    }
  };

  // Helper for dynamic Lucide icon rendering
  const renderSpecialityIcon = (iconName?: string) => {
    const iconClass = 'w-6 h-6 text-accent';
    switch (iconName?.toLowerCase()) {
      case 'heartpulse':
      case 'heart':
        return <HeartPulse className={iconClass} aria-hidden="true" />;
      case 'sparkles':
        return <Sparkles className={iconClass} aria-hidden="true" />;
      case 'activity':
        return <Activity className={iconClass} aria-hidden="true" />;
      case 'brain':
        return <Brain className={iconClass} aria-hidden="true" />;
      case 'smile':
        return <Smile className={iconClass} aria-hidden="true" />;
      case 'baby':
        return <Baby className={iconClass} aria-hidden="true" />;
      case 'ear':
        return <Ear className={iconClass} aria-hidden="true" />;
      default:
        return <Stethoscope className={iconClass} aria-hidden="true" />;
    }
  };

  // Determine 4-step progress state
  const currentStepIndex = selectedDoctorSlug
    ? 3
    : selectedBranchSlug && selectedSpecSlug
    ? 2
    : selectedBranchSlug
    ? 1
    : 0;

  const progressSteps: Array<{
    key: 'branch' | 'speciality' | 'doctors' | 'book';
    label: string;
    number: number;
    canNavigateBack: boolean;
  }> = [
    {
      key: 'branch',
      label: 'Branch',
      number: 1,
      canNavigateBack: currentStepIndex > 0,
    },
    {
      key: 'speciality',
      label: 'Speciality',
      number: 2,
      canNavigateBack: currentStepIndex > 1 && Boolean(selectedBranchSlug),
    },
    {
      key: 'doctors',
      label: 'Doctor',
      number: 3,
      canNavigateBack: currentStepIndex > 2 && Boolean(selectedBranchSlug && selectedSpecSlug),
    },
    {
      key: 'book',
      label: 'Book',
      number: 4,
      canNavigateBack: false,
    },
  ];

  // Coming Soon & 404 Route handling
  if (resolveStatus === 'coming_soon') {
    return (
      <HospitalComingSoon
        hospitalName={hospital?.name}
        logoUrl={hospital?.logo_url}
        city={hospital?.city}
        contactPhone={hospital?.contact_phone}
        contactEmail={hospital?.contact_email}
      />
    );
  }

  if (resolveStatus === 'error') {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center px-4 py-12 font-sans text-ink">
        <main className="max-w-[480px] w-full">
          <DSCard surface="white" padding="lg" className="text-center">
            <div
              className="w-12 h-12 bg-status-dangerBg border border-status-dangerBorder rounded-xl flex items-center justify-center mx-auto mb-4 text-status-dangerInk"
              aria-hidden="true"
            >
              <AlertCircle className="w-5 h-5" />
            </div>
            <div className="mb-3">
              <DSBadge variant="danger" size="sm">Service Unavailable</DSBadge>
            </div>
            <h1 className="font-semibold text-ds-h1 text-ink tracking-[-0.02em] mb-2 break-words">
              Unable to Load Booking Page
            </h1>
            <p className="text-sm text-ink-muted leading-relaxed mb-5 break-words">
              {flowError || 'The booking service is temporarily unavailable. Please try again.'}
            </p>
            <DSButton
              variant="primary"
              size="md"
              fullWidth
              icon={<RefreshCw className="w-4 h-4" />}
              onClick={() => setRetryCount((c) => c + 1)}
            >
              Try Again
            </DSButton>
          </DSCard>
        </main>
      </div>
    );
  }

  if (resolveStatus === '404') {
    return <PatientNotFound404 searchedSlug={notFoundSlug} />;
  }

  // Loading skeleton while resolving route or hospital
  if (resolveStatus === 'loading' || isLoadingHospital) {
    return (
      <div className="min-h-screen bg-canvas py-6 sm:py-8">
        <DSPageContainer className="space-y-6">
          <DSCard surface="white" padding="md">
            <div className="flex items-center gap-4">
              <DSSkeleton className="h-12 w-12 shrink-0" rounded="xl" />
              <div className="flex-1 space-y-2">
                <DSSkeleton className="h-6 w-2/5" />
                <DSSkeleton className="h-4 w-1/4" />
              </div>
            </div>
          </DSCard>
          <DSSkeleton className="h-9 w-64" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <DSSkeletonCard lines={3} />
            <DSSkeletonCard lines={3} />
          </div>
        </DSPageContainer>
      </div>
    );
  }

  // ============================================================================
  // STEP 5: CONFIRMED BOOKING RECEIPT SCREEN (COMPACT + VERIFIED EDIT & CANCEL)
  // ============================================================================
  if (confirmedReceipt) {
    return (
      <BookingConfirmationCard
        receipt={confirmedReceipt}
        hospitalSlug={hospitalSlug}
        fallbackBranchSlug={selectedBranchSlug}
        fallbackDoctorSlug={selectedDoctorSlug}
        onUpdateReceipt={(next) => setConfirmedReceipt(next)}
        onBookAnother={() => {
          setConfirmedReceipt(null);
          navigate(`/${hospitalSlug}`);
        }}
      />
    );
  }

  // ============================================================================
  // MAIN PATIENT JOURNEY FLOW
  // ============================================================================
  const hospitalInitial = hospital?.name?.trim().charAt(0).toUpperCase() || '';
  const isDirectDoctorView = Boolean(directDoctorSlug);
  const publicHeaderLinks = [
    { label: 'About', href: `/${hospitalSlug}#about-section` },
    { label: 'Specialities', href: `/${hospitalSlug}#specialities-section` },
    { label: 'Doctors', href: `/${hospitalSlug}#doctors-section` },
    { label: 'Branches', href: `/${hospitalSlug}#branches-section` },
    { label: 'Contact', href: `/${hospitalSlug}#contact-section` },
  ];

  return (
    <div className="min-h-screen bg-canvas flex flex-col">
      {/* 1. TOP HOSPITAL BRANDING HEADER */}
      {isDirectDoctorView ? (
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-ink-divider">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 h-16 md:h-20 flex items-center justify-between gap-4">
            <a
              href={`/${hospitalSlug}`}
              onClick={(e) => {
                e.preventDefault();
                navigate(`/${hospitalSlug}`);
              }}
              className="flex items-center gap-3 min-w-0 text-left rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              {hospital?.logo_url ? (
                <img
                  src={apiUrl(hospital.logo_url)}
                  alt={hospital.name}
                  className="h-9 md:h-10 w-auto max-w-[170px] object-contain shrink-0"
                />
              ) : (
                <>
                  <div
                    className="w-9 h-9 rounded-lg bg-accent text-white flex items-center justify-center font-semibold text-sm shrink-0"
                    aria-hidden="true"
                  >
                    {hospitalInitial || <Building2 className="w-5 h-5" />}
                  </div>
                  <span className="font-semibold text-base sm:text-lg text-ink truncate max-w-[180px] sm:max-w-[240px]">
                    {hospital?.name}
                  </span>
                </>
              )}
            </a>

            <nav className="hidden lg:flex items-center gap-7" aria-label="Hospital navigation">
              {publicHeaderLinks.map((item) => (
                <a
                  key={item.label}
                  href={item.href}
                  className="text-sm font-medium text-ink-body hover:text-accent transition-colors whitespace-nowrap"
                >
                  {item.label}
                </a>
              ))}
            </nav>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (isDetailsStep) {
                    patientDetailsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  } else {
                    bookingSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }
                }}
                className="hidden sm:inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-accent hover:bg-accent-hover text-white text-sm font-semibold transition-colors shadow-subtle whitespace-nowrap"
              >
                <CalendarCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Book Appointment</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileNavOpen((prev) => !prev)}
                aria-label="Toggle navigation menu"
                aria-expanded={mobileNavOpen}
                className="lg:hidden p-2.5 rounded-xl border border-ink-divider text-ink hover:bg-canvas transition-colors"
              >
                {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {mobileNavOpen && (
            <div className="lg:hidden bg-white border-t border-ink-divider px-4 py-4 space-y-1">
              {publicHeaderLinks.map((item) => (
                <a
                  key={item.label}
                  href={item.href}
                  onClick={() => setMobileNavOpen(false)}
                  className="block w-full text-left px-4 py-3 rounded-xl text-base font-medium text-ink-body hover:bg-canvas hover:text-accent transition-colors"
                >
                  {item.label}
                </a>
              ))}
            </div>
          )}
        </header>
      ) : (
        <header className="bg-white backdrop-blur-md border-b border-ink-divider sticky top-0 z-20">
          <DSPageContainer className="py-3 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => navigate(`/${hospitalSlug}`)}
              className="flex items-center gap-3 text-left group min-w-0 flex-1 rounded-xl focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-accent"
            >
              {hospital?.logo_url ? (
                <img
                  src={apiUrl(hospital.logo_url)}
                  alt={hospital.name}
                  className="h-10 w-auto max-w-[160px] object-contain shrink-0"
                />
              ) : (
                <div
                  className="w-10 h-10 rounded-xl bg-accent-soft border border-accent-border/40 text-accent flex items-center justify-center font-semibold text-base shrink-0"
                  aria-hidden="true"
                >
                  {hospitalInitial || <Building2 className="w-5 h-5" />}
                </div>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {!hospital?.logo_url && (
                    <span className="font-semibold text-base sm:text-lg text-ink leading-tight break-words group-hover:text-accent transition-colors">
                      {hospital?.name}
                    </span>
                  )}
                  {hospital?.accreditations && hospital.accreditations.length > 0 && (
                    <DSBadge variant="mint" size="sm" className="hidden sm:inline-flex">
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      {hospital.accreditations[0]}
                    </DSBadge>
                  )}
                </div>
                {(hospital?.tagline || hospital?.city) && (
                  <p className="text-sm text-ink-muted truncate mt-0.5">
                    {[hospital?.city, hospital?.tagline].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>
            </button>

            {hospital?.contact_phone && (
              <a
                href={`tel:${hospital.contact_phone}`}
                aria-label={`Call ${hospital.name} at ${hospital.contact_phone}`}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] min-w-[44px] px-3 py-1.5 text-sm font-semibold text-ink bg-white hover:bg-canvas border border-ink-divider rounded-xl transition-colors shadow-subtle shrink-0"
              >
                <Phone className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">{hospital.contact_phone}</span>
              </a>
            )}
          </DSPageContainer>

          {/* 4-STEP PROGRESS INDICATOR (Browse flow only — never on direct doctor URLs) */}
          <div className="bg-white/85 border-t border-ink-divider py-2">
            <DSPageContainer>
              <nav aria-label="Booking progress">
                <ol className="grid grid-cols-4 gap-1.5 sm:gap-2.5">
                  {progressSteps.map((step, idx) => {
                    const isCompleted = idx < currentStepIndex;
                    const isActive = idx === currentStepIndex;

                    const pillBase =
                      'w-full min-h-[40px] px-1 sm:px-3 py-1.5 rounded-xl border flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 transition-all text-center';

                    if (isCompleted && step.canNavigateBack) {
                      return (
                        <li key={step.key}>
                          <button
                            type="button"
                            onClick={() =>
                              handleBackStep(step.key as 'branch' | 'speciality' | 'doctors')
                            }
                            className={`${pillBase} bg-accent-soft border-accent-border text-accent hover:bg-accent-soft active:scale-[0.98] cursor-pointer`}
                            aria-label={`Go back to step ${step.number}: ${step.label}`}
                          >
                            <span
                              className="w-5 h-5 rounded-full bg-accent text-white inline-flex items-center justify-center shrink-0"
                              aria-hidden="true"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </span>
                            <span className="text-xs sm:text-sm font-semibold leading-none whitespace-nowrap">
                              {step.label}
                            </span>
                          </button>
                        </li>
                      );
                    }

                    if (isActive) {
                      return (
                        <li key={step.key} aria-current="step">
                          <div
                            className={`${pillBase} bg-accent border-accent text-white shadow-subtle`}
                          >
                            <span
                              className="w-5 h-5 rounded-full bg-white text-accent-hover text-xs font-bold inline-flex items-center justify-center shrink-0"
                              aria-hidden="true"
                            >
                              {step.number}
                            </span>
                            <span className="text-xs sm:text-sm font-semibold leading-none whitespace-nowrap">
                              {step.label}
                            </span>
                          </div>
                        </li>
                      );
                    }

                    return (
                      <li key={step.key}>
                        <div
                          className={`${pillBase} bg-white border-ink-divider text-ink-muted`}
                        >
                          <span
                            className="w-5 h-5 rounded-full bg-canvas-subtle text-ink-muted text-xs font-semibold inline-flex items-center justify-center shrink-0"
                            aria-hidden="true"
                          >
                            {step.number}
                          </span>
                          <span className="text-xs sm:text-sm font-medium leading-none whitespace-nowrap">
                            {step.label}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </nav>
            </DSPageContainer>
          </div>
        </header>
      )}

      {/* 2. MAIN STEP CONTENT */}
      <main
        className={`flex-1 w-full mx-auto px-4 sm:px-6 ${
          isDirectDoctorView
            ? 'max-w-[1280px] lg:px-8 pt-6 lg:pt-8 pb-28 lg:pb-16'
            : `max-w-[1120px] pt-6 sm:pt-8 ${isDetailsStep ? 'pb-28 lg:pb-12' : 'pb-12'}`
        }`}
      >
        {/* ==================================================================== */}
        {/* STEP 1: BRANCH SELECTION (or "Booking Not Available Yet") */}
        {/* ==================================================================== */}
        {!selectedBranchSlug && !selectedDoctorSlug && (
          <BranchSelectionStep
            hospitalName={hospital?.name}
            hospitalPhone={hospital?.contact_phone}
            branches={branches}
            onSelectBranch={handleSelectBranch}
          />
        )}

        {/* ==================================================================== */}
        {/* STEP 2: SPECIALITY SELECTION */}
        {/* ==================================================================== */}
        {selectedBranchSlug && !selectedSpecSlug && !selectedDoctorSlug && (
          <section aria-labelledby="speciality-step-heading" className="space-y-6">
            <div className="space-y-3">
              <DSButton
                variant="ghost"
                size="sm"
                icon={<ArrowLeft className="w-4 h-4" />}
                onClick={() => handleBackStep('branch')}
                className="-ml-3"
              >
                Change Branch{activeBranch?.name ? ` (${activeBranch.name})` : ''}
              </DSButton>

              <DSPageHeader
                eyebrow="Step 2 of 4 · Speciality"
                title="Select Clinical Speciality"
                subtitle={
                  activeBranch?.name
                    ? `Specialities staffed with active clinicians at ${activeBranch.name}.`
                    : 'Specialities staffed with active clinicians at this branch.'
                }
              />
            </div>

            {isLoadingSpecialities ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <DSSkeletonCard key={n} lines={2} />
                ))}
              </div>
            ) : specialitiesError ? (
              <DSEmptyState
                icon={<AlertCircle className="w-8 h-8" />}
                title="Unable to Load Specialities"
                description={specialitiesError}
                actionLabel="Try Again"
                onAction={() => setRetryCount((c) => c + 1)}
              />
            ) : specialities.length === 0 ? (
              <DSEmptyState
                icon={<Stethoscope className="w-8 h-8" />}
                title="No Specialities Available"
                description="There are no active clinical specialities scheduled at this branch right now."
                actionLabel="Back to Branch Selection"
                onAction={() => handleBackStep('branch')}
              />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {specialities.map((spec) => (
                  <DSCard
                    key={spec.id}
                    surface="white"
                    padding="md"
                    interactive
                    role="button"
                    tabIndex={0}
                    onClick={() => handleSelectSpeciality(spec.slug)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleSelectSpeciality(spec.slug);
                      }
                    }}
                    className="flex flex-col justify-between group"
                  >
                    <div>
                      <div
                        className="w-11 h-11 bg-accent-soft border border-accent-border rounded-xl flex items-center justify-center mb-3.5 group-hover:scale-105 transition-transform"
                        aria-hidden="true"
                      >
                        {renderSpecialityIcon(spec.icon_name)}
                      </div>
                      <h2 className="font-semibold text-ds-h3 text-ink group-hover:text-accent transition-colors break-words">
                        {spec.name}
                      </h2>
                      {spec.description && (
                        <p className="text-sm text-ink-muted mt-1.5 line-clamp-2 leading-relaxed">
                          {spec.description}
                        </p>
                      )}
                    </div>

                    <div className="mt-5 pt-3.5 border-t border-ink-divider flex items-center justify-between gap-2">
                      <span className="text-[13px] text-ink-muted font-medium">
                        {spec.doctor_count} Doctor{spec.doctor_count === 1 ? '' : 's'}
                      </span>
                      <span className="inline-flex items-center gap-1 text-sm font-semibold text-accent group-hover:translate-x-0.5 transition-transform">
                        Select
                        <ChevronRight className="w-4 h-4" aria-hidden="true" />
                      </span>
                    </div>
                  </DSCard>
                ))}
              </div>
            )}
          </section>
        )}

        {/* ==================================================================== */}
        {/* STEP 3: DOCTOR SELECTION LIST */}
        {/* ==================================================================== */}
        {selectedBranchSlug && selectedSpecSlug && !selectedDoctorSlug && (
          <section aria-labelledby="doctor-step-heading" className="space-y-5">
            <div className="space-y-3">
              <DSButton
                variant="ghost"
                size="sm"
                icon={<ArrowLeft className="w-4 h-4" />}
                onClick={() => handleBackStep('speciality')}
                className="-ml-3"
              >
                Back to Specialities
              </DSButton>

              <DSPageHeader
                eyebrow="Step 3 of 4 · Clinician"
                title="Choose Your Doctor"
                subtitle={
                  activeSpeciality?.name
                    ? `Specialists in ${activeSpeciality.name}${activeBranch?.name ? ` at ${activeBranch.name}` : ''}.`
                    : 'Select a clinician to check upcoming slots and book your visit.'
                }
              />
            </div>

            {isLoadingDoctors ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[1, 2, 3, 4].map((n) => (
                  <DSSkeletonCard key={n} lines={3} />
                ))}
              </div>
            ) : doctorsError ? (
              <DSEmptyState
                icon={<AlertCircle className="w-7 h-7" />}
                title="Unable to Load Doctors"
                description={doctorsError}
                actionLabel="Try Again"
                onAction={() => setRetryCount((c) => c + 1)}
              />
            ) : doctors.length === 0 ? (
              <DSEmptyState
                icon={<User className="w-7 h-7" />}
                title="No Doctors Found"
                description="No active doctors are currently assigned to this speciality at this location."
                actionLabel="Choose Another Speciality"
                onAction={() => handleBackStep('speciality')}
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {doctors.map((doc) => {
                  const qualAndExp = [
                    doc.qualification,
                    doc.experience_years && doc.experience_years > 0
                      ? `${doc.experience_years} yrs exp`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  const displaySpeciality = doc.speciality_name || activeSpeciality?.name || null;
                  const displayBranchName = doc.branch_name || activeBranch?.name || null;
                  const displayBranchAddress =
                    formatDeduplicatedAddress([
                      doc.branch_address || activeBranch?.address_line1,
                      doc.branch_address ? null : activeBranch?.city,
                      doc.branch_address ? null : activeBranch?.state,
                    ]) || null;

                  return (
                    <DSCard
                      key={doc.id}
                      surface="white"
                      padding="md"
                      className="flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-3">
                        {/* Identity row */}
                        <div className="flex items-start gap-3.5">
                          {doc.avatar_url ? (
                            <img
                              src={apiUrl(doc.avatar_url)}
                              alt={doc.name}
                              className="w-12 h-12 rounded-xl object-cover border border-ink-divider shrink-0"
                            />
                          ) : (
                            <div
                              className="w-12 h-12 rounded-xl bg-accent-soft border border-accent-border text-accent flex items-center justify-center font-semibold text-lg shrink-0"
                              aria-hidden="true"
                            >
                              {getInitials(doc.name) || 'DR'}
                            </div>
                          )}

                          <div className="min-w-0 flex-1">
                            <h3 className="font-semibold text-ds-h2 text-ink leading-snug break-words">
                              {doc.name}
                            </h3>
                            {displaySpeciality && (
                              <p className="text-[13px] font-semibold text-accent mt-0.5">
                                {displaySpeciality}
                              </p>
                            )}
                            {qualAndExp && (
                              <p className="text-[13px] text-ink-muted mt-0.5 break-words">
                                {qualAndExp}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* 2-line clinical bio (only if present) */}
                        {doc.bio && (
                          <p className="text-sm text-ink-body line-clamp-2 leading-relaxed">
                            {doc.bio}
                          </p>
                        )}

                        <SocialLinkPills
                          links={doc.social_links}
                          showIfHidden={doc.show_social_public !== false}
                          compact
                        />

                        {/* Branch name & address (only real fields) */}
                        {(displayBranchName || displayBranchAddress) && (
                          <div className="flex items-start gap-2 text-[13px] text-ink-muted">
                            <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0 text-ink-muted" aria-hidden="true" />
                            <span className="leading-snug">
                              {[displayBranchName, displayBranchAddress].filter(Boolean).join(' · ')}
                            </span>
                          </div>
                        )}

                        {/* Working days, slot duration & next available */}
                        {(doc.working_days?.length > 0 ||
                          doc.slot_duration_minutes ||
                          doc.next_available?.label) && (
                          <div className="flex flex-wrap gap-1.5">
                            {doc.working_days && doc.working_days.length > 0 && (
                              <DSBadge variant="mint" size="sm">
                                <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                                {doc.working_days.join(', ')}
                              </DSBadge>
                            )}
                            {doc.slot_duration_minutes && (
                              <DSBadge variant="neutral" size="sm">
                                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                                {doc.slot_duration_minutes} min slots
                              </DSBadge>
                            )}
                            {doc.next_available?.label && (
                              <DSBadge variant="accent" size="sm">
                                Next: {doc.next_available.label}
                              </DSBadge>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Footer: Fee (when set) + Social Links + Single Book CTA */}
                      <div className="pt-3.5 border-t border-ink-divider flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-3 min-w-0">
                          {doc.consultation_fee != null && (
                            <div>
                              <span className="text-[13px] text-ink-muted block leading-tight">
                                Consultation Fee
                              </span>
                              <span className="font-semibold text-ds-h2 text-ink tabular-nums">
                                ₹{doc.consultation_fee}
                              </span>
                            </div>
                          )}
                          <DoctorSocialIconLinks doctor={doc as any} />
                        </div>

                        <DSButton
                          variant="primary"
                          size="md"
                          icon={<ChevronRight className="w-4 h-4" />}
                          iconPosition="right"
                          onClick={() => handleSelectDoctor(doc.doctor_slug)}
                        >
                          Book
                        </DSButton>
                      </div>
                    </DSCard>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* ==================================================================== */}
        {/* STEP 4: DOCTOR PROFILE, SLOT PICKER & PATIENT DETAILS FORM */}
        {/* ==================================================================== */}
        {selectedDoctorSlug && (
          <section
            aria-labelledby="booking-step-heading"
            className={isDirectDoctorView ? 'space-y-6 lg:space-y-8' : 'space-y-6'}
          >
            {(!isDirectDoctorView || isDetailsStep) && (
              <div>
                <DSButton
                  variant="ghost"
                  size="sm"
                  icon={<ArrowLeft className="w-4 h-4" />}
                  onClick={() => {
                    if (isDetailsStep) {
                      handleBackToSchedule();
                    } else {
                      handleBackStep('doctors');
                    }
                  }}
                  className="-ml-3"
                >
                  {isDetailsStep ? 'Back to Date & Time' : 'Back to Doctors List'}
                </DSButton>
              </div>
            )}

            {/* HERO DOCTOR PROFILE CARD (Doctor Profile & Slot Step) */}
            {!isDetailsStep && (isLoadingDoctorProfile && !activeDoctor ? (
              <DSSkeletonCard lines={5} />
            ) : doctorProfileError && !activeDoctor ? (
              <DSEmptyState
                icon={<AlertCircle className="w-8 h-8" />}
                title="Unable to Load Clinician Profile"
                description={doctorProfileError}
                actionLabel="Try Again"
                onAction={() => setRetryCount((c) => c + 1)}
              />
            ) : (
              <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-white via-white to-accent-soft/45 border border-ink-divider/80 p-6 sm:p-8 shadow-xs">
                {/* Subtle heart-pulse watermark decoration at top-right */}
                <svg
                  viewBox="0 0 220 180"
                  fill="none"
                  aria-hidden="true"
                  className="pointer-events-none select-none hidden sm:block absolute -top-3 -right-3 w-52 h-44 text-accent opacity-[0.07]"
                >
                  <path
                    d="M110 156C110 156 34 112 34 62C34 38 52 22 74 22C90 22 103 31 110 44C117 31 130 22 146 22C168 22 186 38 186 62C186 112 110 156 110 156Z"
                    stroke="currentColor"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M18 92H78L94 64L114 118L130 82L142 92H204"
                    stroke="currentColor"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>

                <div className="relative z-10 flex flex-col lg:flex-row lg:items-start gap-6 lg:gap-8">
                  {/* Left: Large 4:5 Portrait */}
                  <div className="w-44 sm:w-48 lg:w-[200px] aspect-[4/5] rounded-2xl overflow-hidden border border-ink-divider bg-gradient-to-br from-accent-soft via-white to-accent-soft shrink-0 shadow-subtle mx-auto sm:mx-0">
                    {activeDoctor?.avatar_url ? (
                      <img
                        src={apiUrl(activeDoctor.avatar_url)}
                        alt={activeDoctor.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div
                        className="w-full h-full flex items-center justify-center text-accent select-none"
                        aria-hidden="true"
                      >
                        <span className="font-semibold text-4xl tracking-tight">
                          {getInitials(activeDoctor?.name) || 'DR'}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Middle: Identity, Bio & 3 Icon Stats */}
                  <div className="flex-1 min-w-0 space-y-3.5">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-3">
                        <h1
                          id="booking-step-heading"
                          className="font-bold text-[32px] sm:text-[36px] lg:text-[38px] leading-[1.12] text-ink tracking-[-0.02em] break-words"
                        >
                          {activeDoctor?.name}
                        </h1>
                        {Boolean(
                          activeDoctor?.registration_verified ||
                            (activeDoctor?.medical_license_number &&
                              activeDoctor.medical_license_number.trim())
                        ) && (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-accent-soft border border-accent-border/60 text-accent text-sm font-medium">
                            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>Verified Clinician</span>
                          </span>
                        )}
                      </div>

                      {(activeDoctor?.speciality_name || activeSpeciality?.name || activeDoctor?.designation) && (
                        <p className="text-base flex flex-wrap items-center gap-2.5">
                          {(activeDoctor?.speciality_name || activeSpeciality?.name) && (
                            <span className="font-semibold text-ink">
                              {activeDoctor?.speciality_name || activeSpeciality?.name}
                            </span>
                          )}
                          {(activeDoctor?.speciality_name || activeSpeciality?.name) && activeDoctor?.designation && (
                            <span className="text-ink-border" aria-hidden="true">|</span>
                          )}
                          {activeDoctor?.designation && (
                            <span className="font-medium text-ink-body">
                              {activeDoctor.designation}
                            </span>
                          )}
                        </p>
                      )}

                      {activeDoctor?.qualification && (
                        <p className="text-base text-ink-muted">
                          {activeDoctor.qualification}
                        </p>
                      )}
                    </div>

                    {activeDoctor?.bio && (
                      <p className="text-base text-ink-body leading-relaxed max-w-2xl">
                        {activeDoctor.bio}
                      </p>
                    )}

                    {/* 3 Icon Stats Row (Experience, Registration No., Consultation Fee) */}
                    {(() => {
                      const stats: Array<{ label: string; value: string; icon: React.ReactNode }> = [];
                      if (activeDoctor?.experience_years && activeDoctor.experience_years > 0) {
                        stats.push({
                          label: 'Experience',
                          value: `${activeDoctor.experience_years}+ Years`,
                          icon: <Briefcase className="w-5 h-5 text-accent" aria-hidden="true" />,
                        });
                      }
                      if (activeDoctor?.medical_license_number && activeDoctor.medical_license_number.trim()) {
                        stats.push({
                          label: 'Registration No.',
                          value: activeDoctor.medical_license_number,
                          icon: <ShieldCheck className="w-5 h-5 text-accent" aria-hidden="true" />,
                        });
                      }
                      if (
                        activeDoctor?.consultation_fee !== undefined &&
                        activeDoctor?.consultation_fee !== null &&
                        Number(activeDoctor.consultation_fee) > 0
                      ) {
                        stats.push({
                          label: 'Consultation Fee',
                          value: `₹${Number(activeDoctor.consultation_fee).toLocaleString('en-IN')}`,
                          icon: <CreditCard className="w-5 h-5 text-accent" aria-hidden="true" />,
                        });
                      }
                      if (stats.length === 0) return null;
                      return (
                        <div className="flex flex-wrap items-center gap-x-7 gap-y-4 pt-2">
                          {stats.map((st) => (
                            <div key={st.label} className="flex items-center gap-3 min-w-0">
                              <span className="w-10 h-10 rounded-full bg-accent-soft/80 border border-accent-border/60 flex items-center justify-center shrink-0">
                                {st.icon}
                              </span>
                              <div className="min-w-0 leading-snug">
                                <span className="block text-base font-semibold text-ink tabular-nums">
                                  {st.value}
                                </span>
                                <span className="block text-sm text-ink-muted">
                                  {st.label}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      );
                    })()}
                  </div>

                  {/* Right Column: Branch, Languages & Areas of Expertise (hidden when empty) */}
                  {(() => {
                    const branchTitle = activeBranch?.name || activeDoctor?.branch_name || '';
                    const branchAddr = activeBranch
                      ? formatDeduplicatedAddress([activeBranch.address_line1, activeBranch.city, activeBranch.state])
                      : activeDoctor?.branch_address || '';
                    const langs: string[] = Array.isArray(activeDoctor?.languages)
                      ? activeDoctor.languages.filter(Boolean)
                      : [];
                    const rawExp = Array.isArray(activeDoctor?.expertise_areas)
                      ? activeDoctor.expertise_areas
                      : Array.isArray(activeDoctor?.areas_of_expertise)
                      ? activeDoctor.areas_of_expertise
                      : [];
                    const expertiseChips = rawExp.filter(Boolean).slice(0, 10);

                    if (!branchTitle && langs.length === 0 && expertiseChips.length === 0) {
                      return null;
                    }

                    return (
                      <div className="w-full lg:w-[300px] xl:w-[320px] shrink-0 space-y-5 pt-5 border-t border-ink-divider lg:pt-0 lg:border-t-0 lg:border-l lg:pl-7">
                        {branchTitle && (
                          <div className="flex items-start gap-3">
                            <span className="w-8 h-8 rounded-full bg-accent-soft text-accent flex items-center justify-center shrink-0 mt-0.5">
                              <MapPin className="w-4 h-4" aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-base font-semibold text-ink leading-snug">{branchTitle}</p>
                              {branchAddr && (
                                <p className="text-sm text-ink-muted leading-snug mt-0.5">{branchAddr}</p>
                              )}
                            </div>
                          </div>
                        )}

                        {langs.length > 0 && (
                          <div className="flex items-start gap-3">
                            <span className="w-8 h-8 rounded-full bg-accent-soft text-accent flex items-center justify-center shrink-0 mt-0.5">
                              <Globe className="w-4 h-4" aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-ink">Languages</p>
                              <p className="text-base text-ink-body mt-0.5">{langs.join(', ')}</p>
                            </div>
                          </div>
                        )}

                        {expertiseChips.length > 0 && (
                          <div className="flex items-start gap-3">
                            <span className="w-8 h-8 rounded-full bg-accent-soft text-accent flex items-center justify-center shrink-0 mt-0.5">
                              <HeartPulse className="w-4 h-4" aria-hidden="true" />
                            </span>
                            <div className="min-w-0 space-y-2">
                              <p className="text-sm font-semibold text-ink">Areas of Expertise</p>
                              <div className="flex flex-wrap gap-2">
                                {expertiseChips.map((tag, idx) => (
                                  <span
                                    key={`${tag}-${idx}`}
                                    className="px-3 py-1 rounded-full bg-accent-soft/75 border border-accent-border/50 text-sm font-medium text-ink"
                                  >
                                    {tag}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </section>
            ))}

            {!isDetailsStep && activeDoctor && (
              <DoctorSocialProfileCard
                doctor={activeDoctor as any}
                doctorName={activeDoctor.name}
                avatarUrl={activeDoctor.avatar_url}
              />
            )}

            <div
              ref={bookingSectionRef}
              className={
                isDetailsStep
                  ? 'grid grid-cols-1 lg:grid-cols-[1fr_310px] gap-6 items-start scroll-mt-28'
                  : 'scroll-mt-28'
              }
            >
              {/* LEFT COLUMN: SCHEDULE STEP OR PATIENT DETAILS STEP */}
              <div className="space-y-6 min-w-0">
                {!isDetailsStep && (
                <DSCard surface="white" padding="lg" className="space-y-6">
                  {/* Booking Card Header */}
                  <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-ink-divider pb-5">
                    <div className="flex items-start gap-3.5">
                      <span
                        className="w-11 h-11 rounded-xl bg-accent-soft border border-accent-border/60 text-accent flex items-center justify-center shrink-0 mt-0.5"
                        aria-hidden="true"
                      >
                        <Calendar className="w-5 h-5" />
                      </span>
                      <div>
                        <h2 className="font-bold text-2xl text-ink leading-tight">
                          Book an Appointment
                        </h2>
                        <p className="text-base text-ink-muted mt-1">
                          Select a date and time that works for you
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      {(() => {
                        const assignedBranches: any[] = Array.isArray(directDoctorData?.branches)
                          ? directDoctorData.branches
                          : [];
                        if (assignedBranches.length >= 2) {
                          return (
                            <div className="relative inline-flex items-center">
                              <MapPin
                                className="w-4 h-4 text-accent pointer-events-none absolute left-3.5"
                                aria-hidden="true"
                              />
                              <select
                                aria-label="Select hospital branch"
                                value={selectedBranchSlug || assignedBranches[0]?.branch_slug || ''}
                                onChange={(e) => handleSelectBranch(e.target.value)}
                                className="appearance-none rounded-full border border-ink-divider bg-white hover:border-accent pl-10 pr-9 py-2.5 text-sm font-semibold text-ink focus:outline-none focus:ring-2 focus:ring-accent cursor-pointer"
                              >
                                {assignedBranches.map((bInfo: any) => (
                                  <option key={bInfo.branch_id} value={bInfo.branch_slug}>
                                    {bInfo.branch_name}
                                  </option>
                                ))}
                              </select>
                              <ChevronDown
                                className="w-4 h-4 text-ink-muted pointer-events-none absolute right-3"
                                aria-hidden="true"
                              />
                            </div>
                          );
                        }
                        const singleName =
                          assignedBranches[0]?.branch_name ||
                          activeBranch?.name ||
                          activeDoctor?.branch_name ||
                          '';
                        if (!singleName) return null;
                        return (
                          <span className="inline-flex items-center gap-2 rounded-full border border-ink-divider bg-white px-4 py-2.5 text-sm font-semibold text-ink">
                            <MapPin className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                            <span>{singleName}</span>
                          </span>
                        );
                      })()}

                      {activeBranchSpecialities.length >= 2 ? (
                        <div className="relative inline-flex items-center">
                          <Stethoscope
                            className="w-4 h-4 text-accent pointer-events-none absolute left-3.5"
                            aria-hidden="true"
                          />
                          <select
                            aria-label="Select speciality for this branch"
                            value={effectiveSpecSlug}
                            onChange={(e) => handleSelectDoctorSpeciality(e.target.value)}
                            className="appearance-none rounded-full border border-ink-divider bg-white hover:border-accent pl-10 pr-9 py-2.5 text-sm font-semibold text-ink focus:outline-none focus:ring-2 focus:ring-accent cursor-pointer"
                          >
                            {activeBranchSpecialities.map((sp: any) => (
                              <option key={sp.id || sp.slug} value={sp.slug}>
                                {sp.name}
                              </option>
                            ))}
                          </select>
                          <ChevronDown
                            className="w-4 h-4 text-ink-muted pointer-events-none absolute right-3"
                            aria-hidden="true"
                          />
                        </div>
                      ) : activeBranchSpecialities.length === 1 ? (
                        <span className="inline-flex items-center gap-2 rounded-full border border-ink-divider bg-white px-4 py-2.5 text-sm font-semibold text-ink">
                          <Stethoscope className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                          <span>{activeBranchSpecialities[0].name}</span>
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {/* Schedule Not Published State */}
                  {knownWorkingDays && knownWorkingDays.length === 0 ? (
                    <div className="rounded-2xl bg-canvas border border-ink-divider p-8 text-center space-y-3">
                      <div className="w-12 h-12 rounded-xl bg-accent-soft border border-accent-border text-accent flex items-center justify-center mx-auto">
                        <Clock className="w-6 h-6" aria-hidden="true" />
                      </div>
                      <h3 className="text-base font-semibold text-ink">
                        No slots available, try another date
                      </h3>
                      <p className="text-base text-ink-muted max-w-md mx-auto leading-relaxed">
                        {activeDoctor?.name || 'This doctor'} has not published clinic hours for this branch yet.
                      </p>
                    </div>
                  ) : (
                    /* Two-column Booking Body: Left (Date + Time) | Right (Your Selection) */
                    <div className="grid grid-cols-1 lg:grid-cols-[1fr_310px] gap-8 items-start">
                      {/* Left Column: 1 Choose Date & 2 Choose Time Slot */}
                      <div className="space-y-7 min-w-0">
                        {/* 1. Choose Date */}
                        <div className="space-y-3.5">
                          <div className="flex items-center gap-2.5">
                            <span
                              className="w-7 h-7 rounded-full bg-accent text-white text-sm font-bold inline-flex items-center justify-center shrink-0"
                              aria-hidden="true"
                            >
                              1
                            </span>
                            <h3 className="font-semibold text-base text-ink">Choose Date</h3>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              aria-label="Previous 7 days"
                              disabled={dateWeekPage === 0}
                              onClick={() => setDateWeekPage(0)}
                              className="w-9 h-9 rounded-full border border-ink-divider bg-white flex items-center justify-center text-ink shrink-0 disabled:opacity-35 disabled:cursor-not-allowed hover:border-accent transition-colors"
                            >
                              <ChevronLeft className="w-4 h-4" />
                            </button>

                            <div
                              className="grid grid-cols-4 sm:grid-cols-7 gap-2 flex-1 min-w-0"
                              role="group"
                              aria-label="Available dates"
                            >
                              {dateOptions.slice(dateWeekPage * 7, dateWeekPage * 7 + 7).map((item) => {
                                const isSelected = selectedDate === item.iso;
                                const isDisabled = !item.isScheduled;
                                return (
                                  <button
                                    key={item.iso}
                                    ref={isSelected ? selectedDateButtonRef : undefined}
                                    type="button"
                                    disabled={isDisabled}
                                    aria-disabled={isDisabled}
                                    aria-pressed={isSelected}
                                    aria-label={`${item.weekday} ${item.dayNum} ${item.month}${isDisabled ? ' — unavailable' : ''}`}
                                    onClick={() => {
                                      if (!isDisabled) setSelectedDate(item.iso);
                                    }}
                                    className={`min-h-[82px] py-2.5 px-1.5 rounded-xl flex flex-col items-center justify-center border transition-all duration-150 ${
                                      isDisabled
                                        ? 'bg-canvas-subtle text-ink-muted/50 border-ink-divider/60 opacity-55 cursor-not-allowed'
                                        : isSelected
                                        ? 'bg-accent text-white border-accent shadow-subtle'
                                        : 'bg-white text-ink border-ink-divider hover:border-accent hover:bg-accent-soft/40'
                                    }`}
                                  >
                                    <span className="text-sm font-medium leading-none">
                                      {item.weekday}
                                    </span>
                                    <span className="font-bold text-xl leading-tight my-1 tabular-nums">
                                      {item.dayNum}
                                    </span>
                                    <span className="text-sm font-medium leading-none">
                                      {item.month}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>

                            <button
                              type="button"
                              aria-label="Next 7 days"
                              disabled={dateWeekPage === 1}
                              onClick={() => setDateWeekPage(1)}
                              className="w-9 h-9 rounded-full border border-ink-divider bg-white flex items-center justify-center text-ink shrink-0 disabled:opacity-35 disabled:cursor-not-allowed hover:border-accent transition-colors"
                            >
                              <ChevronRight className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {/* 2. Choose Time Slot */}
                        <div className="space-y-3.5">
                          {(() => {
                            const bookableSlots = slots.filter((s) => s.status !== 'booked');
                            const shouldGroupByPeriod = bookableSlots.length > 8;
                            const groupedSlots = SLOT_PERIOD_GROUPS.map((grp) => ({
                              ...grp,
                              items: bookableSlots.filter((s) => getSlotPeriod(s.start_time) === grp.key),
                            })).filter((grp) => grp.items.length > 0);

                            return (
                              <>
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2.5">
                                    <span
                                      className="w-7 h-7 rounded-full bg-accent text-white text-sm font-bold inline-flex items-center justify-center shrink-0"
                                      aria-hidden="true"
                                    >
                                      2
                                    </span>
                                    <h3 className="font-semibold text-base text-ink">
                                      Choose Time Slot
                                    </h3>
                                  </div>
                                </div>

                                {isLoadingSlots ? (
                                  <DSSkeletonSlotGrid count={8} />
                                ) : slotsError ? (
                                  <div className="rounded-2xl bg-status-dangerBg border border-status-dangerBorder px-5 py-5 text-center space-y-3">
                                    <p className="text-base font-semibold text-status-dangerInk">
                                      Unable to Load Time Slots
                                    </p>
                                    <p className="text-sm text-status-dangerInk leading-relaxed">
                                      {slotsError}
                                    </p>
                                    <DSButton
                                      type="button"
                                      variant="secondary"
                                      size="sm"
                                      icon={<RefreshCw className="w-4 h-4" />}
                                      onClick={() => setRetryCount((c) => c + 1)}
                                    >
                                      Retry
                                    </DSButton>
                                  </div>
                                ) : bookableSlots.length === 0 ? (
                                  <div className="rounded-2xl bg-canvas border border-ink-divider px-5 py-6 text-center space-y-1.5">
                                    <Clock className="w-6 h-6 text-ink-muted mx-auto" aria-hidden="true" />
                                    <p className="text-base font-semibold text-ink">
                                      No slots available, try another date
                                    </p>
                                    {slotEmptyReason && (
                                      <p className="text-sm text-ink-muted">{slotEmptyReason}</p>
                                    )}
                                  </div>
                                ) : !shouldGroupByPeriod ? (
                                  <div
                                    className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5"
                                    role="group"
                                    aria-label="Available appointment time slots"
                                  >
                                    {bookableSlots.map((slot) => {
                                      const isChosen = selectedSlot?.start_time === slot.start_time;
                                      return (
                                        <button
                                          key={slot.start_time}
                                          type="button"
                                          aria-pressed={isChosen}
                                          onClick={() => handleSelectSlot(slot)}
                                          className={`min-h-[44px] px-3 rounded-xl border text-sm font-semibold tabular-nums whitespace-nowrap inline-flex items-center justify-center gap-1.5 transition-colors ${
                                            isChosen
                                              ? 'bg-accent text-white border-accent shadow-subtle'
                                              : 'bg-white text-ink border-ink-divider hover:border-accent hover:bg-accent-soft/40'
                                          }`}
                                        >
                                          <span>{formatTime12Hour(slot.start_time)}</span>
                                          {isChosen && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
                                        </button>
                                      );
                                    })}
                                  </div>
                                ) : (
                                  <div className="space-y-4">
                                    {groupedSlots.map((group) => {
                                      const isExpanded = !!expandedSlotGroups[group.key];
                                      const visibleItems = isExpanded
                                        ? group.items
                                        : group.items.slice(0, 12);
                                      const remainingCount = group.items.length - visibleItems.length;

                                      return (
                                        <div key={group.key} className="space-y-2.5">
                                          <p className="text-sm font-semibold text-ink-muted">
                                            {group.label} ({group.items.length})
                                          </p>
                                          <div
                                            className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5"
                                            role="group"
                                            aria-label={`${group.label} appointment time slots`}
                                          >
                                            {visibleItems.map((slot) => {
                                              const isChosen =
                                                selectedSlot?.start_time === slot.start_time;
                                              return (
                                                <button
                                                  key={slot.start_time}
                                                  type="button"
                                                  aria-pressed={isChosen}
                                                  onClick={() => handleSelectSlot(slot)}
                                                  className={`min-h-[44px] px-3 rounded-xl border text-sm font-semibold tabular-nums whitespace-nowrap inline-flex items-center justify-center gap-1.5 transition-colors ${
                                                    isChosen
                                                      ? 'bg-accent text-white border-accent shadow-subtle'
                                                      : 'bg-white text-ink border-ink-divider hover:border-accent hover:bg-accent-soft/40'
                                                  }`}
                                                >
                                                  <span>{formatTime12Hour(slot.start_time)}</span>
                                                  {isChosen && (
                                                    <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                                                  )}
                                                </button>
                                              );
                                            })}
                                          </div>
                                          {group.items.length > 12 && (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setExpandedSlotGroups((prev) => ({
                                                  ...prev,
                                                  [group.key]: !prev[group.key],
                                                }))
                                              }
                                              className="text-sm font-semibold text-accent hover:underline pt-1"
                                            >
                                              {isExpanded
                                                ? 'Show fewer times'
                                                : `Show ${remainingCount} more times`}
                                            </button>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </>
                            );
                          })()}
                        </div>
                      </div>

                      {/* Right Column: Your Selection Panel */}
                      <aside
                        ref={proceedSectionRef}
                        aria-label="Your appointment selection"
                        className="rounded-2xl bg-canvas border border-ink-divider p-5 space-y-4 lg:sticky lg:top-24 scroll-mt-28"
                      >
                        <div className="flex items-center gap-2.5">
                          <Calendar className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
                          <h3 className="text-base font-semibold text-ink">Your Selection</h3>
                        </div>

                        <div className="rounded-xl bg-white border border-ink-divider p-4 space-y-3">
                          {(activeBranchInfo?.branch_name || activeBranch?.name) && (
                            <div className="flex items-center gap-2.5 text-sm">
                              <MapPin className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
                              <span className="font-semibold text-ink truncate">
                                {activeBranchInfo?.branch_name || activeBranch?.name}
                              </span>
                            </div>
                          )}
                          {(activeBranchSpecEntry?.name || activeDoctor?.speciality_name) && (
                            <div className="flex items-center gap-2.5 text-sm">
                              <Stethoscope className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
                              <span className="font-semibold text-ink truncate">
                                {activeBranchSpecEntry?.name || activeDoctor?.speciality_name}
                              </span>
                            </div>
                          )}
                          <div className="flex items-center gap-2.5 text-sm">
                            <Calendar className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
                            <span className="font-semibold text-ink">
                              {effectiveDate ? formatDateLongLabel(effectiveDate) : 'Select a date'}
                            </span>
                          </div>
                          <div className="flex items-center gap-2.5 text-sm">
                            <Clock className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
                            <span
                              className={
                                effectiveSlot
                                  ? 'font-semibold text-ink tabular-nums'
                                  : 'font-medium text-ink-muted'
                              }
                            >
                              {effectiveSlot ? formatTime12Hour(effectiveSlot.start_time) : 'Select a time'}
                            </span>
                          </div>
                          {activeDoctor?.consultation_fee != null && Number(activeDoctor.consultation_fee) > 0 && (
                            <div className="flex items-center gap-2.5 text-sm pt-2 border-t border-ink-divider">
                              <CreditCard className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
                              <span className="font-semibold text-ink tabular-nums">
                                ₹{Number(activeDoctor.consultation_fee).toLocaleString('en-IN')}
                              </span>
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={!effectiveSlot}
                          onClick={handleProceedToDetails}
                          className="w-full min-h-[48px] px-5 rounded-full bg-accent hover:bg-accent-hover disabled:opacity-45 disabled:cursor-not-allowed text-white text-base font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-subtle"
                        >
                          <span>Continue to Patient Details</span>
                          <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                        </button>
                      </aside>
                    </div>
                  )}
                </DSCard>
                )}

                {/* PATIENT DETAILS STEP (After clicking Proceed to Book) */}
                {isDetailsStep && (
                <DSCard surface="white" padding="md">
                  <form
                    ref={patientDetailsRef}
                    id="patient-booking-form"
                    onSubmit={handleConfirmBooking}
                    noValidate
                    aria-labelledby="patient-details-heading"
                    className="space-y-5 scroll-mt-36"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-ink-divider/70">
                      <div>
                        <h2 id="patient-details-heading" className="font-semibold text-ds-h1 text-ink">
                          Patient Details
                        </h2>
                        <p className="text-[13px] text-ink-muted mt-0.5">
                          For {activeDoctor?.name || 'consultation'} · No account required
                        </p>
                      </div>

                      <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white border border-ink-divider hover:border-accent-border cursor-pointer select-none self-start sm:self-center">
                        <input
                          type="checkbox"
                          checked={bookingForSelf}
                          onChange={(e) => setBookingForSelf(e.target.checked)}
                          className="w-4 h-4 rounded border-ink-border text-accent focus:ring-accent"
                        />
                        <span className="text-[13px] font-medium text-ink whitespace-nowrap">
                          Booking for myself
                        </span>
                      </label>
                    </div>

                    {/* First name + Last name */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                      <DSInput
                        ref={firstNameInputRef as any}
                        label="First Name"
                        name="patient_first_name"
                        type="text"
                        required
                        autoComplete="given-name"
                        enterKeyHint="next"
                        placeholder="First name"
                        value={patientFirstName}
                        error={formErrors.firstName}
                        onChange={(e) => {
                          setPatientFirstName(e.target.value);
                          if (formErrors.firstName) {
                            setFormErrors((prev) => ({ ...prev, firstName: undefined }));
                          }
                        }}
                      />

                      <DSInput
                        ref={lastNameInputRef as any}
                        label="Last Name"
                        name="patient_last_name"
                        type="text"
                        required
                        autoComplete="family-name"
                        enterKeyHint="next"
                        placeholder="Last name"
                        value={patientLastName}
                        error={formErrors.lastName}
                        onChange={(e) => {
                          setPatientLastName(e.target.value);
                          if (formErrors.lastName) {
                            setFormErrors((prev) => ({ ...prev, lastName: undefined }));
                          }
                        }}
                      />
                    </div>

                    {/* Age (0-120) + Gender Segmented Control */}
                    <div className="grid grid-cols-1 sm:grid-cols-[128px_1fr] gap-4 items-start">
                      <DSInput
                        ref={ageInputRef as any}
                        label="Age (Years)"
                        name="patient_age"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={120}
                        step={1}
                        required
                        placeholder="e.g. 34"
                        value={patientAge}
                        error={formErrors.age}
                        onChange={(e) => {
                          setPatientAge(e.target.value);
                          if (formErrors.age) {
                            setFormErrors((prev) => ({ ...prev, age: undefined }));
                          }
                        }}
                      />

                      <div className="flex flex-col gap-1.5">
                        <span className="text-sm font-semibold text-ink leading-snug">
                          Gender <span className="text-accent ml-0.5 font-bold" aria-hidden="true">*</span>
                        </span>
                        <div
                          role="radiogroup"
                          aria-label="Patient gender"
                          className={`rounded-xl border bg-white p-1 grid grid-cols-3 gap-1 ${
                            formErrors.gender ? 'border-status-dangerSolid' : 'border-ink-border'
                          }`}
                        >
                          {(['Male', 'Female', 'Other'] as const).map((gOption) => {
                            const isPicked = patientGender === gOption;
                            return (
                              <button
                                key={gOption}
                                type="button"
                                role="radio"
                                aria-checked={isPicked}
                                onClick={() => {
                                  setPatientGender(gOption);
                                  if (formErrors.gender) {
                                    setFormErrors((prev) => ({ ...prev, gender: undefined }));
                                  }
                                }}
                                className={`min-h-[34px] sm:min-h-[30px] px-2.5 rounded-lg text-sm font-medium transition-colors ${
                                  isPicked
                                    ? 'bg-accent text-white shadow-subtle'
                                    : 'text-ink-body hover:text-ink hover:bg-white/70'
                                }`}
                              >
                                {gOption}
                              </button>
                            );
                          })}
                        </div>
                        {formErrors.gender && (
                          <p role="alert" className="text-[13px] font-medium text-status-dangerInk">
                            {formErrors.gender}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Mobile (+91 fixed, 10 digits 6-9) + Optional Email */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                      <div className="flex flex-col gap-1.5">
                        <label
                          htmlFor="patient-mobile-input"
                          className="text-sm font-semibold text-ink leading-snug"
                        >
                          Mobile Number <span className="text-accent ml-0.5 font-bold" aria-hidden="true">*</span>
                        </label>
                        <div
                          className={`flex items-stretch rounded-xl border bg-white overflow-hidden transition-colors focus-within:border-accent focus-within:ring-[3px] focus-within:ring-accent-vivid/35 ${
                            formErrors.phone ? 'border-status-dangerSolid' : 'border-ink-border'
                          }`}
                        >
                          <span
                            className="inline-flex items-center px-3 bg-canvas-subtle border-r border-ink-border text-sm font-semibold text-ink select-none shrink-0"
                            aria-hidden="true"
                          >
                            +91
                          </span>
                          <input
                            ref={phoneInputRef as any}
                            id="patient-mobile-input"
                            name="patient_phone"
                            type="tel"
                            inputMode="numeric"
                            required
                            maxLength={10}
                            autoComplete="tel-national"
                            enterKeyHint="next"
                            placeholder="10 digits (starts 6–9)"
                            value={patientPhoneDigits}
                            aria-invalid={formErrors.phone ? 'true' : undefined}
                            onChange={(e) => {
                              const cleaned = e.target.value.replace(/\D/g, '').slice(0, 10);
                              setPatientPhoneDigits(cleaned);
                              if (formErrors.phone) {
                                setFormErrors((prev) => ({ ...prev, phone: undefined }));
                              }
                            }}
                            className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-base sm:text-sm font-sans text-ink placeholder:text-ink-muted/80 bg-white focus:outline-none"
                          />
                        </div>
                        {formErrors.phone && (
                          <p role="alert" className="text-[13px] font-medium text-status-dangerInk">
                            {formErrors.phone}
                          </p>
                        )}
                      </div>

                      <DSInput
                        label="Email Address (Optional)"
                        name="patient_email"
                        type="email"
                        autoComplete="email"
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        enterKeyHint="next"
                        placeholder="For booking copy if needed"
                        value={patientEmail}
                        error={formErrors.email}
                        onChange={(e) => {
                          setPatientEmail(e.target.value);
                          if (formErrors.email) {
                            setFormErrors((prev) => ({ ...prev, email: undefined }));
                          }
                        }}
                      />
                    </div>

                    {/* Reason for visit (max 300 chars, HTML stripped) */}
                    <div>
                      <DSTextarea
                        label="Reason for Visit (Optional)"
                        name="patient_notes"
                        rows={2}
                        maxLength={300}
                        placeholder="Briefly describe symptoms or questions (no HTML tags)"
                        value={patientNotes}
                        error={formErrors.notes}
                        helperText={`${stripHtmlTags(patientNotes).length}/300 characters`}
                        onChange={(e) => {
                          setPatientNotes(e.target.value);
                          if (formErrors.notes) {
                            setFormErrors((prev) => ({ ...prev, notes: undefined }));
                          }
                        }}
                        onBlur={() => setPatientNotes((prev) => stripHtmlTags(prev).slice(0, 300))}
                        className="min-h-[68px]"
                      />
                    </div>

                    {/* Optional City & PIN (never pre-filled) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                      <DSInput
                        label="City (Optional)"
                        name="patient_city"
                        type="text"
                        autoComplete="off"
                        placeholder="Enter city"
                        value={patientCity}
                        onChange={(e) => setPatientCity(e.target.value)}
                      />

                      <DSInput
                        label="PIN Code (Optional)"
                        name="patient_pin_code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={6}
                        placeholder="6-digit PIN"
                        value={patientPinCode}
                        error={formErrors.pinCode}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
                          setPatientPinCode(digits);
                          if (formErrors.pinCode) {
                            setFormErrors((prev) => ({ ...prev, pinCode: undefined }));
                          }
                        }}
                      />
                    </div>

                    {/* WhatsApp consent (unchecked by default) + Privacy link */}
                    <div className="rounded-xl bg-white border border-ink-divider p-3.5 space-y-1.5">
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={whatsappConsent}
                          onChange={(e) => setWhatsappConsent(e.target.checked)}
                          className="w-4 h-4 mt-0.5 rounded border-ink-border text-accent focus:ring-accent shrink-0"
                        />
                        <span className="text-sm text-ink leading-snug">
                          Send appointment confirmation and visit reminders on WhatsApp.
                        </span>
                      </label>
                      <p className="text-[13px] text-ink-muted leading-snug pl-6">
                        Read our{' '}
                        <a
                          href="/privacy"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-accent font-semibold underline hover:text-accent-hover"
                        >
                          Privacy Policy
                        </a>
                        .
                      </p>
                    </div>
                  </form>
                </DSCard>
                )}
              </div>

              {/* RIGHT COLUMN: STICKY DESKTOP SUMMARY PANEL (Patient Details step only) */}
              {isDetailsStep && (
                <aside className="hidden lg:block lg:sticky lg:top-36" aria-label="Appointment summary">
                  <DSCard surface="white" padding="md" className="space-y-4">
                    <div className="flex items-center justify-between border-b border-ink-divider pb-3">
                      <h3 className="font-semibold text-lg text-ink whitespace-nowrap">
                        Appointment Summary
                      </h3>
                    </div>

                    <div className="space-y-3.5 text-sm">
                      <div className="flex items-start gap-2.5">
                        <User className="w-4 h-4 mt-0.5 text-accent shrink-0" aria-hidden="true" />
                        <div className="min-w-0">
                          <span className="text-[13px] text-ink-muted block leading-tight">Doctor</span>
                          <span className="font-semibold text-ink block mt-0.5">{activeDoctor?.name || 'Clinician'}</span>
                          {(activeDoctor?.speciality_name || activeSpeciality?.name) && (
                            <span className="text-[13px] text-accent font-medium block">
                              {activeDoctor?.speciality_name || activeSpeciality?.name}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-start gap-2.5">
                        <MapPin className="w-4 h-4 mt-0.5 text-accent shrink-0" aria-hidden="true" />
                        <div className="min-w-0">
                          <span className="text-[13px] text-ink-muted block leading-tight">Branch &amp; Address</span>
                          <span className="font-semibold text-ink block mt-0.5">
                            {activeBranch?.name || activeDoctor?.branch_name || 'Branch'}
                          </span>
                          {(activeBranch?.address_line1 || activeBranch?.city || activeDoctor?.branch_address) && (
                            <span className="text-[13px] text-ink-muted block leading-snug">
                              {formatDeduplicatedAddress([
                                activeDoctor?.branch_address || activeBranch?.address_line1,
                                activeDoctor?.branch_address ? null : activeBranch?.city,
                                activeDoctor?.branch_address ? null : activeBranch?.state,
                              ])}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-start gap-2.5">
                        <Calendar className="w-4 h-4 mt-0.5 text-accent shrink-0" aria-hidden="true" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[13px] text-ink-muted block leading-tight">Date &amp; Time</span>
                            <button
                              type="button"
                              onClick={handleBackToSchedule}
                              className="text-[13px] font-semibold text-accent hover:underline shrink-0"
                            >
                              Change
                            </button>
                          </div>
                          {effectiveDate && effectiveSlot && (
                            <span className="font-semibold text-ink block mt-0.5 tabular-nums">
                              {effectiveDate} · {formatTime12Hour(effectiveSlot.start_time)}
                            </span>
                          )}
                        </div>
                      </div>

                      {activeDoctor?.consultation_fee != null && (
                        <div className="rounded-xl bg-white border border-ink-divider px-3.5 py-3 flex items-center justify-between gap-2">
                          <div>
                            <span className="text-[13px] text-ink-muted block leading-tight">Consultation Fee</span>
                            <span className="text-[13px] font-semibold text-accent block mt-0.5">
                              Pay at the hospital
                            </span>
                          </div>
                          <span className="font-semibold text-ds-h2 text-ink tabular-nums">
                            ₹{activeDoctor.consultation_fee}
                          </span>
                        </div>
                      )}
                    </div>

                    <DSButton
                      type="submit"
                      form="patient-booking-form"
                      variant="primary"
                      size="md"
                      isLoading={isSubmittingBooking}
                      disabled={!effectiveSlot}
                      className="w-full"
                    >
                      {isSubmittingBooking ? 'Confirming...' : 'Confirm Booking'}
                    </DSButton>
                  </DSCard>
                </aside>
              )}
            </div>

            {/* MOBILE STICKY BOTTOM SUMMARY BAR (Patient Details step only) */}
            {isDetailsStep && (
              <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-ink-divider py-2.5 safe-bottom-bar shadow-elevated">
                <DSPageContainer className="flex items-center justify-between gap-2.5">
                  <div className="min-w-0 leading-tight">
                    <div className="flex items-baseline gap-1.5">
                      {activeDoctor?.consultation_fee != null && (
                        <span className="font-semibold text-base text-ink tabular-nums">
                          ₹{activeDoctor.consultation_fee}
                        </span>
                      )}
                      {effectiveSlot && (
                        <span className="text-[13px] font-medium text-ink-muted truncate tabular-nums">
                          {activeDoctor?.consultation_fee != null ? '· ' : ''}{formatTime12Hour(effectiveSlot.start_time)}
                        </span>
                      )}
                    </div>
                    {activeDoctor?.consultation_fee != null && (
                      <p className="text-[13px] font-medium text-accent">
                        Pay at the hospital
                      </p>
                    )}
                  </div>

                  <DSButton
                    type="submit"
                    form="patient-booking-form"
                    variant="primary"
                    size="sm"
                    isLoading={isSubmittingBooking}
                    disabled={!effectiveSlot}
                    className="shrink-0 min-h-[40px]"
                  >
                    {isSubmittingBooking ? 'Booking...' : 'Confirm Booking'}
                  </DSButton>
                </DSPageContainer>
              </div>
            )}
          </section>
        )}
      </main>

      {/* Mobile Sticky Selection Bar (Direct Doctor Schedule Step) */}
      {selectedDoctorSlug && !isDetailsStep && !confirmedReceipt && knownWorkingDays && knownWorkingDays.length > 0 && (
        <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-ink-divider shadow-elevated px-4 py-3">
          <div className="max-w-[1160px] mx-auto flex items-center justify-between gap-3">
            <div className="min-w-0 leading-snug">
              <p className="text-sm font-semibold text-ink truncate">
                {effectiveDate ? formatDateLongLabel(effectiveDate) : 'Select a date'}
              </p>
              <p className="text-sm text-ink-muted truncate tabular-nums">
                {effectiveSlot ? formatTime12Hour(effectiveSlot.start_time) : 'Select a time'}
              </p>
            </div>
            <button
              type="button"
              disabled={!effectiveSlot}
              onClick={handleProceedToDetails}
              className="min-h-[44px] px-5 rounded-full bg-accent hover:bg-accent-hover disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"
            >
              <span>Continue</span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {selectedDoctorSlug && !isDirectDoctorView && activeDoctor && !isDetailsStep && !confirmedReceipt && (
        <DoctorInstagramPip
          photo={activeDoctor.avatar_url}
          name={activeDoctor.name}
          handle={
            (activeDoctor as any).instagram_handle ||
            extractInstagramHandle(
              (activeDoctor as any).instagram_url || activeDoctor.social_links?.instagram
            )
          }
          bio={getInstagramPipBio((activeDoctor as any).instagram_bio, activeDoctor.bio)}
          sessionKey={activeDoctor.id}
        />
      )}

      {/* DB-DRIVEN HOSPITAL FOOTER (Zero Hardcoded Details) */}
      {hospital && (
        <footer className="border-t border-ink-divider bg-white py-6">
          <DSPageContainer className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-[13px] text-ink-muted">
            <div className="font-semibold text-ink text-sm">{hospital.name}</div>
            <div className="flex flex-wrap items-center gap-4">
              {hospital.contact_phone && (
                <a
                  href={`tel:${hospital.contact_phone}`}
                  className="inline-flex items-center gap-1.5 hover:text-accent-hover transition-colors"
                >
                  <Phone className="w-4 h-4" aria-hidden="true" />
                  <span>{hospital.contact_phone}</span>
                </a>
              )}
              {hospital.contact_email && (
                <a
                  href={`mailto:${hospital.contact_email}`}
                  className="inline-flex items-center gap-1.5 hover:text-accent-hover transition-colors"
                >
                  <Mail className="w-4 h-4" aria-hidden="true" />
                  <span>{hospital.contact_email}</span>
                </a>
              )}
              <a
                href="/privacy"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/privacy');
                }}
                className="hover:text-accent-hover underline transition-colors"
              >
                Privacy Policy
              </a>
            </div>
          </DSPageContainer>
        </footer>
      )}
    </div>
  );
};
