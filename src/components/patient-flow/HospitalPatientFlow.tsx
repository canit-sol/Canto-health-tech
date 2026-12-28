import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useRouter } from '../../lib/router';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { useToast } from '../common/Toast';
import { PatientNotFound404 } from './PatientNotFound404';
import { BranchSelectionStep } from './BranchSelectionStep';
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
  CheckCircle2,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Stethoscope,
  User,
  ShieldCheck,
  HeartPulse,
  Sparkles,
  Activity,
  Brain,
  Smile,
  Baby,
  Ear,
  Check,
  Printer,
  Search,
  Award,
  Info,
  AlertCircle,
  RefreshCw,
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
  medical_license_number?: string | null;
  registration_council?: string | null;
  registration_year?: number | null;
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

        // If direct doctor link and doctor has 1 branch, auto-select branch if not in URL
        if (data.branches && data.branches.length === 1 && !selectedBranchSlug) {
          const autoBranch = data.branches[0].branch_slug;
          const autoSpec = data.branches[0].speciality?.slug || '';
          const docBase = directBookMode
            ? `/${hospitalSlug}/${selectedDoctorSlug}/book`
            : `/${hospitalSlug}/${selectedDoctorSlug}`;
          navigate(
            `${docBase}?branch=${autoBranch}${autoSpec ? `&speciality=${autoSpec}` : ''}`,
            { replace: true }
          );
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

  // Active chosen doctor details
  const activeDoctor: DoctorItem | null = useMemo(() => {
    const d = directDoctorData?.doctor;
    const activeBranchInfo =
      directDoctorData?.branches?.find((b: any) => b.branch_slug === selectedBranchSlug) ||
      directDoctorData?.branches?.[0];

    if (doctors.length > 0 && selectedDoctorSlug) {
      const match = doctors.find((item) => item.doctor_slug === selectedDoctorSlug);
      if (match) {
        return {
          ...match,
          is_verified: d?.is_verified,
          medical_license_number: d?.medical_license_number || null,
          registration_council: d?.registration_council || null,
          registration_year: d?.registration_year || null,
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
        assignment_id: activeBranchInfo?.assignment_id || '',
        name: d.name,
        first_name: d.first_name,
        last_name: d.last_name,
        avatar_url: d.avatar_url,
        qualification: d.qualification,
        experience_years: d.experience_years,
        bio: d.bio,
        designation: activeBranchInfo?.designation || null,
        speciality_name: activeBranchInfo?.speciality?.name,
        branch_name: activeBranchInfo?.branch_name,
        branch_address: activeBranchInfo?.full_address || activeBranchInfo?.address || null,
        consultation_fee: activeBranchInfo?.consultation_fee ?? null,
        slot_duration_minutes: activeBranchInfo?.slot_duration_minutes ?? null,
        working_days: activeBranchInfo?.working_days || [],
        next_available: activeBranchInfo?.next_available || null,
        is_verified: d.is_verified,
        medical_license_number: d.medical_license_number || null,
        registration_council: d.registration_council || null,
        registration_year: d.registration_year || null,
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
    if (activeBranchSchedule && Array.isArray(activeBranchSchedule.working_days)) {
      return activeBranchSchedule.working_days;
    }
    if (activeDoctor && Array.isArray(activeDoctor.working_days) && !isLoadingDoctorProfile) {
      return activeDoctor.working_days;
    }
    return null;
  }, [activeBranchSchedule, activeDoctor, isLoadingDoctorProfile]);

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

    fetch(
      apiUrl(
        `/api/catalyst/public/flow/${hospitalSlug}/doctors/${selectedDoctorSlug}/slots?branch_slug=${selectedBranchSlug}&date=${selectedDate}`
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
  }, [hospitalSlug, selectedDoctorSlug, selectedBranchSlug, selectedDate, resolveStatus, retryCount]);

  const doctorRouteBase = `/${hospitalSlug}/${selectedDoctorSlug}${directBookMode ? '/book' : ''}`;

  // Navigation handlers
  const handleSelectBranch = (bSlug: string) => {
    if (directDoctorSlug) {
      navigate(`/${hospitalSlug}/${directDoctorSlug}${directBookMode ? '/book' : ''}?branch=${bSlug}`);
    } else {
      navigate(`/${hospitalSlug}/book?branch=${bSlug}`);
    }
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
  // STEP 5: CONFIRMED BOOKING RECEIPT SCREEN
  // ============================================================================
  if (confirmedReceipt) {
    return (
      <div className="min-h-screen bg-canvas py-8 sm:py-12">
        <DSPageContainer className="max-w-[600px]">
          <DSCard surface="white" padding="lg">
            <div className="text-center mb-6">
              <div
                className="w-14 h-14 bg-accent-soft border border-accent-border rounded-2xl flex items-center justify-center mx-auto mb-4 text-accent"
                aria-hidden="true"
              >
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div className="mb-3">
                <DSBadge variant="success" size="sm">Booked</DSBadge>
              </div>
              <h1 className="font-semibold text-ds-h1 text-ink tracking-[-0.02em] break-words">
                Your Consultation is Booked
              </h1>
              <p className="text-sm text-ink-muted mt-1.5">
                Please present your digital queue token at reception upon arrival.
              </p>
            </div>

            {/* Digital Queue Token Highlight (Soft Mint Surface) */}
            <DSCard surface="mint" padding="md" className="text-center mb-5 shadow-none">
              <DSSectionLabel className="text-accent">
                Digital Queue Token
              </DSSectionLabel>
              <div className="font-semibold text-4xl sm:text-5xl text-accent my-1.5 tracking-wide tabular-nums">
                {confirmedReceipt.digital_token}
              </div>
              <div className="text-xs text-accent tabular-nums">
                Reference: {confirmedReceipt.booking_reference}
              </div>
            </DSCard>

            {/* Appointment Details List */}
            <div className="rounded-[20px] border border-ink-divider bg-white p-5 space-y-3.5 text-sm text-ink mb-6">
              {confirmedReceipt.patient_name && (
                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-1 border-b border-ink-divider pb-3">
                  <span className="text-ink-muted">Patient</span>
                  <span className="font-semibold text-ink sm:text-right">
                    {confirmedReceipt.patient_name}
                    {confirmedReceipt.patient_age !== null && confirmedReceipt.patient_age !== undefined
                      ? ` (${confirmedReceipt.patient_age} yrs${confirmedReceipt.patient_gender ? `, ${confirmedReceipt.patient_gender}` : ''})`
                      : ''}
                  </span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-1 border-b border-ink-divider pb-3">
                <span className="text-ink-muted">Clinician</span>
                <span className="font-semibold text-ink sm:text-right">
                  {confirmedReceipt.doctor?.name}
                </span>
              </div>

              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-1 border-b border-ink-divider pb-3">
                <span className="text-ink-muted">Hospital &amp; Branch</span>
                <div className="sm:text-right">
                  <div className="font-semibold text-ink">{confirmedReceipt.hospital?.name}</div>
                  {confirmedReceipt.branch?.name && (
                    <div className="text-[13px] text-ink-muted">
                      {[confirmedReceipt.branch.name, formatDeduplicatedAddress([confirmedReceipt.branch.address, confirmedReceipt.branch.city])]
                        .filter(Boolean)
                        .join(', ')}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-1 border-b border-ink-divider pb-3">
                <span className="text-ink-muted">Date &amp; Slot</span>
                <span className="font-semibold text-ink">
                  {confirmedReceipt.appointment_date} · {confirmedReceipt.start_time} – {confirmedReceipt.end_time}
                </span>
              </div>

              <div className={`flex flex-col sm:flex-row sm:justify-between sm:items-center gap-1 ${confirmedReceipt.consultation_fee != null ? 'border-b border-ink-divider pb-3' : ''}`}>
                <span className="text-ink-muted">Visit Type</span>
                <span className="font-semibold text-accent inline-flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  In-Person Clinical Visit
                </span>
              </div>

              {confirmedReceipt.consultation_fee != null && (
                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-1">
                  <span className="text-ink-muted">Consultation Fee</span>
                  <span className="font-semibold text-ink">
                    ₹{confirmedReceipt.consultation_fee} · Pay at the hospital
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-3">
              <DSButton
                variant="primary"
                size="lg"
                fullWidth
                onClick={() => {
                  setConfirmedReceipt(null);
                  navigate(`/${hospitalSlug}`);
                }}
              >
                Book Another Appointment
              </DSButton>

              <DSButton
                variant="secondary"
                size="md"
                fullWidth
                icon={<Printer className="w-5 h-5" />}
                onClick={() => window.print()}
              >
                Print / Save Confirmation
              </DSButton>
            </div>
          </DSCard>
        </DSPageContainer>
      </div>
    );
  }

  // ============================================================================
  // MAIN PATIENT JOURNEY FLOW
  // ============================================================================
  const hospitalInitial = hospital?.name?.trim().charAt(0).toUpperCase() || '';

  return (
    <div className="min-h-screen bg-canvas flex flex-col">
      {/* 1. TOP HOSPITAL BRANDING HEADER (100% DB-DRIVEN) */}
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
                <p className="text-[13px] text-ink-muted truncate mt-0.5">
                  {[hospital?.city, hospital?.tagline].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>
          </button>

          {hospital?.contact_phone && (
            <a
              href={`tel:${hospital.contact_phone}`}
              aria-label={`Call ${hospital.name} at ${hospital.contact_phone}`}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] min-w-[44px] px-3 py-1.5 text-[13px] font-semibold text-ink bg-white hover:bg-canvas border border-ink-divider rounded-xl transition-colors shadow-subtle shrink-0"
            >
              <Phone className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{hospital.contact_phone}</span>
            </a>
          )}
        </DSPageContainer>

        {/* 4-STEP PROGRESS INDICATOR (Branch -> Speciality -> Doctor -> Book) */}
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
                        <span className="text-[11px] sm:text-sm font-semibold leading-none whitespace-nowrap">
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
                        <span className="text-[11px] sm:text-sm font-semibold leading-none whitespace-nowrap">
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
                      <span className="text-[11px] sm:text-sm font-medium leading-none whitespace-nowrap">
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

      {/* 2. MAIN STEP CONTENT */}
      <main
        className={`flex-1 max-w-[1120px] w-full mx-auto px-4 sm:px-6 pt-6 sm:pt-8 ${
          isDetailsStep ? 'pb-28 lg:pb-12' : 'pb-12'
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
          <section aria-labelledby="booking-step-heading" className="space-y-5">
            <div>
              <DSButton
                variant="ghost"
                size="sm"
                icon={<ArrowLeft className="w-4 h-4" />}
                onClick={() => {
                  if (isDetailsStep) {
                    handleBackToSchedule();
                  } else if (directDoctorSlug && !selectedSpecSlug) {
                    navigate(`/${hospitalSlug}`);
                  } else {
                    handleBackStep('doctors');
                  }
                }}
                className="-ml-3"
              >
                {isDetailsStep
                  ? 'Back to Date & Time'
                  : directDoctorSlug && !selectedSpecSlug
                  ? `All Specialities at ${hospital?.name || 'Hospital'}`
                  : 'Back to Doctors List'}
              </DSButton>
            </div>

            {/* HERO DOCTOR PROFILE CARD (Doctor Profile & Slot Step) */}
            {!isDetailsStep && (isLoadingDoctorProfile && !activeDoctor ? (
              <DSSkeletonCard lines={4} />
            ) : doctorProfileError && !activeDoctor ? (
              <DSEmptyState
                icon={<AlertCircle className="w-8 h-8" />}
                title="Unable to Load Clinician Profile"
                description={doctorProfileError}
                actionLabel="Try Again"
                onAction={() => setRetryCount((c) => c + 1)}
              />
            ) : (
              <DSCard surface="white" padding="md" className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start gap-4 sm:gap-5">
                  {/* Left: Compact Portrait Tile or Soft Mint Initials */}
                  <div className="w-20 h-20 sm:w-28 sm:h-28 rounded-2xl overflow-hidden border border-ink-divider bg-gradient-to-br from-accent-soft via-white to-accent-soft shrink-0">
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
                        <span className="font-semibold text-2xl sm:text-3xl tracking-tight">
                          {getInitials(activeDoctor?.name) || 'DR'}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Right: Identity, Verified Badge, Action Pill & Bio */}
                  <div className="flex-1 min-w-0 space-y-2.5 w-full">
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2
                            id="booking-step-heading"
                            className="font-semibold text-ds-h1 text-ink break-words"
                          >
                            {activeDoctor?.name}
                          </h2>
                          {activeDoctor?.is_verified !== false && (
                            <DSBadge variant="mint" size="sm">
                              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                              Verified Clinician
                            </DSBadge>
                          )}
                        </div>

                        {(activeDoctor?.designation || activeDoctor?.speciality_name || activeSpeciality?.name) && (
                          <p className="text-sm font-semibold text-accent">
                            {[
                              activeDoctor?.designation,
                              activeDoctor?.speciality_name || activeSpeciality?.name,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}

                        {activeDoctor?.qualification && (
                          <p className="text-[13px] text-ink-muted">
                            {activeDoctor.qualification}
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          bookingSectionRef.current?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'start',
                          })
                        }
                        className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-[13px] font-semibold transition-colors shrink-0 self-start"
                      >
                        <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {activeDoctor?.next_available?.label
                            ? `Next: ${activeDoctor.next_available.label}`
                            : 'Select date & time'}
                        </span>
                      </button>
                    </div>

                    {activeDoctor?.bio && (
                      <p className="text-sm text-ink-body leading-relaxed max-w-2xl">
                        {activeDoctor.bio}
                      </p>
                    )}

                    <DoctorSocialIconLinks doctor={activeDoctor as any} />

                    {/* Accolades & Memberships (only if present in DB) */}
                    {((activeDoctor?.awards && activeDoctor.awards.length > 0) ||
                      (activeDoctor?.memberships && activeDoctor.memberships.length > 0)) && (
                      <div className="flex flex-wrap gap-2 pt-0.5">
                        {[
                          ...(activeDoctor?.awards || []),
                          ...(activeDoctor?.memberships || []),
                        ].map((item, idx) => (
                          <span
                            key={idx}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-ink-divider bg-white text-[13px] font-medium text-ink"
                          >
                            <Award className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
                            <span>{item}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Clean Hairline Spec Metadata Bar */}
                {(() => {
                  const branchCount =
                    directDoctorData?.branches?.length || (activeBranch ? 1 : 0);
                  const statBoxes: Array<{ label: string; value: string }> = [];
                  if (activeDoctor?.experience_years && activeDoctor.experience_years > 0) {
                    statBoxes.push({
                      label: 'Experience',
                      value: `${activeDoctor.experience_years}+ Years`,
                    });
                  }
                  if (activeDoctor?.consultation_fee !== undefined && activeDoctor?.consultation_fee !== null) {
                    statBoxes.push({
                      label: 'Consultation Fee',
                      value: `₹${activeDoctor.consultation_fee}`,
                    });
                  }
                  if (branchCount > 0) {
                    statBoxes.push({
                      label: branchCount === 1 ? 'Branch' : 'Branches',
                      value:
                        branchCount === 1
                          ? activeBranch?.name || activeDoctor?.branch_name || '1 Branch'
                          : `${branchCount} Branches`,
                    });
                  }
                  if (activeDoctor?.medical_license_number) {
                    statBoxes.push({
                      label: 'Registration',
                      value: activeDoctor.registration_council
                        ? `${activeDoctor.registration_council} · ${activeDoctor.medical_license_number}`
                        : activeDoctor.medical_license_number,
                    });
                  }

                  if (statBoxes.length === 0) return null;
                  const gridColsClass =
                    statBoxes.length === 4
                      ? 'grid-cols-2 sm:grid-cols-4'
                      : statBoxes.length === 3
                      ? 'grid-cols-2 sm:grid-cols-3'
                      : 'grid-cols-2';
                  return (
                    <div
                      className={`rounded-xl border border-ink-divider/80 bg-ink-divider/60 grid ${gridColsClass} gap-px overflow-hidden`}
                    >
                      {statBoxes.map((box) => (
                        <div key={box.label} className="px-4 py-3 min-w-0 bg-white">
                          <DSSectionLabel as="span" className="block">
                            {box.label}
                          </DSSectionLabel>
                          <span className="text-sm font-semibold text-ink block mt-1 leading-snug break-words">
                            {box.value}
                          </span>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </DSCard>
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
                  ? 'grid grid-cols-1 lg:grid-cols-[1fr_310px] gap-5 items-start scroll-mt-36'
                  : 'scroll-mt-36'
              }
            >
              {/* LEFT COLUMN: SCHEDULE STEP OR PATIENT DETAILS STEP */}
              <div className="space-y-5 min-w-0">
                {!isDetailsStep && (
                <DSCard surface="white" padding="md" className="space-y-5">
                  <div className="space-y-3 border-b border-ink-divider/70 pb-4">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div>
                        <h3 className="font-semibold text-ds-h2 text-ink">
                          Schedule an Appointment
                        </h3>
                        {activeBranch ? (
                          <div className="text-[13px] text-ink-muted mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="inline-flex items-center gap-1.5">
                              <MapPin className="w-3.5 h-3.5 shrink-0 text-accent" aria-hidden="true" />
                              <span>
                                <span className="font-semibold text-ink">{activeBranch.name}</span>
                                {(() => {
                                  const deduped = formatDeduplicatedAddress([activeBranch.address_line1, activeBranch.city]);
                                  return deduped ? ` · ${deduped}` : '';
                                })()}
                              </span>
                            </span>
                            {activeBranch.map_url && (
                              <a
                                href={activeBranch.map_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-semibold text-accent hover:underline"
                              >
                                View on Map ↗
                              </a>
                            )}
                          </div>
                        ) : null}
                      </div>
                      <DSBadge variant="mint" size="sm" className="self-start sm:self-center">
                        In-Person Consultation
                      </DSBadge>
                    </div>

                    {/* Branch selector cards (multi-branch only) */}
                    {directDoctorData?.branches && directDoctorData.branches.length > 1 && (
                      <div className="pt-1 space-y-1.5">
                        <span className="text-[13px] font-semibold text-ink block">
                          Choose Hospital Branch:
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {directDoctorData.branches.map((bInfo: any) => {
                            const isCurrent = selectedBranchSlug === bInfo.branch_slug;
                            return (
                              <button
                                key={bInfo.branch_id}
                                type="button"
                                onClick={() => handleSelectBranch(bInfo.branch_slug)}
                                className={`text-left px-3.5 py-2.5 rounded-xl border transition-colors ${
                                  isCurrent
                                    ? 'bg-accent-soft/40 border-accent text-ink ring-1 ring-accent'
                                    : 'bg-white border-ink-divider text-ink hover:border-accent-vivid'
                                }`}
                              >
                                <span className="text-sm font-semibold block">
                                  {bInfo.branch_name}
                                </span>
                                {(bInfo.full_address || bInfo.address) && (
                                  <span className="text-[13px] text-ink-muted block truncate mt-0.5">
                                    {bInfo.full_address || bInfo.address}
                                  </span>
                                )}
                                {bInfo.map_url && (
                                  <a
                                    href={bInfo.map_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline mt-1"
                                  >
                                    <span>View on Map ↗</span>
                                  </a>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Compact Availability Strip */}
                    <div className="rounded-xl bg-accent-soft/50 border border-accent-border/35 px-3.5 py-2 flex items-center gap-2 text-[13px] text-accent">
                      <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>
                        {knownWorkingDays && knownWorkingDays.length > 0
                          ? `Consults on ${knownWorkingDays.join(', ')}. Unavailable days are disabled.`
                          : 'Consultation schedule has not been published for this branch yet.'}
                      </span>
                    </div>
                  </div>

                  {/* 1. Date Picker (7-day balanced grid with week stepper) */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold text-ds-h2 text-ink">
                        1. Select Date
                      </h3>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13px] font-medium text-ink-muted mr-1">
                          {dateWeekPage === 0 ? 'Next 7 days' : 'Following 7 days'}
                        </span>
                        <button
                          type="button"
                          aria-label="Previous 7 days"
                          disabled={dateWeekPage === 0}
                          onClick={() => setDateWeekPage(0)}
                          className="w-8 h-8 rounded-lg border border-ink-divider bg-white flex items-center justify-center text-ink disabled:opacity-40 disabled:cursor-not-allowed hover:border-accent"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          aria-label="Next 7 days"
                          disabled={dateWeekPage === 1}
                          onClick={() => setDateWeekPage(1)}
                          className="w-8 h-8 rounded-lg border border-ink-divider bg-white flex items-center justify-center text-ink disabled:opacity-40 disabled:cursor-not-allowed hover:border-accent"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div
                      className="grid grid-cols-4 sm:grid-cols-7 gap-2"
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
                            aria-label={`${item.weekday} ${item.dayNum} ${item.month}${isDisabled ? ' — no clinic schedule' : ''}`}
                            onClick={() => {
                              if (!isDisabled) setSelectedDate(item.iso);
                            }}
                            className={`h-[72px] py-2 px-1.5 rounded-xl flex flex-col items-center justify-center border transition-all duration-150 ${
                              isDisabled
                                ? 'bg-canvas-subtle text-ink-muted/50 border-ink-divider/60 opacity-60 cursor-not-allowed'
                                : isSelected
                                ? 'bg-accent text-white border-accent shadow-subtle'
                                : 'bg-white text-ink border-ink-divider hover:border-accent-vivid hover:bg-accent-soft/40'
                            }`}
                          >
                            <span className="text-[11px] uppercase font-semibold tracking-wider leading-none">
                              {item.isToday ? 'Today' : item.weekday}
                            </span>
                            <span className="font-semibold text-lg leading-tight my-1">
                              {item.dayNum}
                            </span>
                            <span className="text-[12px] font-medium leading-none">{item.month}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 2. Slot Picker */}
                  <div className="pt-5 border-t border-ink-divider/70 space-y-3.5">
                    {(() => {
                      const bookableSlots = slots.filter((s) => s.status !== 'booked');
                      const appointmentDuration =
                        bookableSlots[0]?.duration_minutes ??
                        activeDoctor?.slot_duration_minutes ??
                        null;
                      const groupedSlots = SLOT_PERIOD_GROUPS.map((grp) => ({
                        ...grp,
                        items: bookableSlots.filter((s) => getSlotPeriod(s.start_time) === grp.key),
                      })).filter((grp) => grp.items.length > 0);

                      return (
                        <>
                          <div className="flex items-baseline justify-between gap-2">
                            <h3 className="font-semibold text-ds-h2 text-ink">
                              2. Select Time Slot
                            </h3>
                            {appointmentDuration && (
                              <span className="text-[13px] text-ink-muted">
                                {appointmentDuration} min appointments
                              </span>
                            )}
                          </div>

                          {isLoadingSlots ? (
                            <DSSkeletonSlotGrid count={12} />
                          ) : slotsError ? (
                            <div className="rounded-[20px] bg-status-dangerBg border border-status-dangerBorder px-4 py-4 text-center max-w-md mx-auto space-y-2.5">
                              <div className="w-8 h-8 rounded-full bg-white border border-status-dangerBorder text-status-dangerInk flex items-center justify-center mx-auto">
                                <AlertCircle className="w-4 h-4" aria-hidden="true" />
                              </div>
                              <p className="font-sans text-sm font-semibold text-status-dangerInk">
                                Unable to Load Time Slots
                              </p>
                              <p className="text-[13px] text-status-dangerInk leading-relaxed">
                                {slotsError}
                              </p>
                              <DSButton
                                type="button"
                                variant="secondary"
                                size="sm"
                                icon={<RefreshCw className="w-3.5 h-3.5" />}
                                onClick={() => setRetryCount((c) => c + 1)}
                              >
                                Retry
                              </DSButton>
                            </div>
                          ) : groupedSlots.length === 0 ? (
                            <div className="rounded-[20px] bg-white border border-ink-divider/80 px-4 py-4 text-center max-w-md mx-auto">
                              <div className="w-8 h-8 rounded-full bg-white border border-ink-divider text-ink-muted flex items-center justify-center mx-auto mb-2">
                                <Clock className="w-4 h-4" aria-hidden="true" />
                              </div>
                              <p className="font-sans text-sm font-semibold text-ink">
                                {knownWorkingDays && knownWorkingDays.length === 0
                                  ? 'No Clinic Schedule Published'
                                  : 'No Slots Available on This Date'}
                              </p>
                              <p className="text-[13px] text-ink-muted mt-1 leading-relaxed">
                                {knownWorkingDays && knownWorkingDays.length === 0
                                  ? 'Clinic hours have not been configured for this branch yet.'
                                  : slotEmptyReason ||
                                    'The doctor is off-duty or fully booked on this date. Choose another available date above.'}
                              </p>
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
                                  <div key={group.key} className="space-y-2">
                                    <div className="flex items-center gap-1.5">
                                      <DSSectionLabel as="span">{group.label}</DSSectionLabel>
                                      <span className="text-xs text-ink-muted font-medium">({group.items.length})</span>
                                    </div>

                                    <div
                                      className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-2"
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
                                            className={`h-[40px] px-1.5 rounded-[10px] border font-sans text-[14px] font-medium tabular-nums whitespace-nowrap flex items-center justify-center transition-colors ${
                                              isChosen
                                                ? 'bg-accent text-white border-accent'
                                                : 'bg-white text-ink border-ink-divider hover:border-accent hover:bg-accent-soft/40'
                                            }`}
                                          >
                                            {formatTime12Hour(slot.start_time)}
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
                                        className="text-[13px] font-semibold text-accent hover:text-accent-hover hover:underline pt-0.5"
                                      >
                                        {isExpanded
                                          ? 'Show less'
                                          : `Show more (${remainingCount} more)`}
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

                  {/* Proceed to Book CTA Bar below Slots */}
                  <div
                    ref={proceedSectionRef}
                    className="rounded-xl bg-white border border-ink-divider px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 scroll-mt-36"
                  >
                    <div className="text-sm text-ink-body">
                      {effectiveSlot ? (
                        <>
                          Selected slot:{' '}
                          <span className="font-semibold text-ink tabular-nums">
                            {effectiveDate} · {formatTime12Hour(effectiveSlot.start_time)}
                          </span>
                        </>
                      ) : (
                        <span className="text-ink-muted">
                          Select a time slot above to continue to patient details.
                        </span>
                      )}
                    </div>

                    <DSButton
                      type="button"
                      variant="primary"
                      size="md"
                      icon={effectiveSlot ? <ChevronRight className="w-4 h-4" /> : undefined}
                      iconPosition="right"
                      disabled={!effectiveSlot}
                      onClick={handleProceedToDetails}
                      className="w-full sm:w-auto shrink-0"
                    >
                      {effectiveSlot ? 'Proceed to Book' : 'Select a time to continue'}
                    </DSButton>
                  </div>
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

      {selectedDoctorSlug && activeDoctor && !isDetailsStep && !confirmedReceipt && (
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
