import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { useRouter, Link } from '../../lib/router';
import { InitialsTile } from '../common/InitialsTile';
import { useToast } from '../common/Toast';
import { apiUrl } from '../../lib/apiConfig';
import { Doctor } from '../../types/database';
import { updatePageMeta } from '../../lib/seo';
import {
  ArrowLeft,
  Calendar,
  Clock,
  MapPin,
  CheckCircle2,
  ShieldCheck,
  Building2,
  Languages,
  Phone,
  Mail,
  ExternalLink,
  Sparkles,
  AlertCircle,
  RefreshCw,
  Award,
  User,
  ChevronRight,
  Globe
} from 'lucide-react';

interface DoctorProfilePageProps {
  slug: string;
  onBookRealDoctor?: (doctor: Doctor) => void;
}

interface CatalystSlotItem {
  id: string;
  ROWID?: number | string;
  slot_date: string;
  start_time: string;
  end_time: string;
  status: 'available' | 'reserved' | 'booked';
  consultation_fee?: number;
  branch_id?: string;
}

interface BranchAffiliation {
  id: string;
  name: string;
  fee: number;
  hospitalName: string;
  hospitalSlug?: string;
  city?: string;
  address?: string;
  phone?: string;
  designation?: string;
  working_days?: string[];
  schedule?: { day: string; morning?: string; evening?: string; isOff?: boolean }[];
}

interface HospitalGroup {
  hospitalName: string;
  hospitalSlug?: string;
  city?: string;
  branches: BranchAffiliation[];
}

const DEFAULT_SCHEDULE = [
  { day: 'Mon', morning: '09:00 AM to 01:00 PM', evening: '04:00 PM to 07:30 PM', isOff: false },
  { day: 'Tue', morning: '09:00 AM to 01:00 PM', evening: '', isOff: false },
  { day: 'Wed', morning: '09:00 AM to 01:00 PM', evening: '04:00 PM to 07:30 PM', isOff: false },
  { day: 'Thu', morning: '09:00 AM to 01:00 PM', evening: '', isOff: false },
  { day: 'Fri', morning: '09:00 AM to 01:00 PM', evening: '04:00 PM to 07:30 PM', isOff: false },
  { day: 'Sat', morning: '10:00 AM to 01:00 PM', evening: '', isOff: false },
  { day: 'Sun', morning: '', evening: '', isOff: true },
];

export const DoctorProfilePage: React.FC<DoctorProfilePageProps> = ({ slug }) => {
  const { navigate } = useRouter();
  const { showToast } = useToast();

  const [doctor, setDoctor] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [imgFailed, setImgFailed] = useState(false);
  const [isBioExpanded, setIsBioExpanded] = useState(false);

  // 1. Fetch Doctor Profile from Catalyst Data Store
  useEffect(() => {
    let isCancelled = false;
    setIsLoading(true);
    setLoadError('');

    fetch(apiUrl(`/api/catalyst/public/doctors/${slug}`))
      .then(async (res) => {
        if (!res.ok) throw new Error(`Doctor not found in Catalyst registry (HTTP ${res.status})`);
        return res.json();
      })
      .then((data) => {
        if (isCancelled) return;
        setDoctor(data.doctor);
        setIsLoading(false);
      })
      .catch((err) => {
        if (isCancelled) return;
        setLoadError(err.message || 'Failed to load doctor profile.');
        setIsLoading(false);
      });

    return () => {
      isCancelled = true;
    };
  }, [slug]);

  // 2. Parse and Group Hospital & Branch Affiliations
  const doctorBranches: BranchAffiliation[] = useMemo(() => {
    if (!doctor) return [];
    if (doctor.branches && doctor.branches.length > 0) {
      return doctor.branches.map((b: any) => ({
        id: String(b.id || b.ROWID),
        name: b.name || b.branch_name || 'Main Branch',
        fee: Number(b.fee ?? doctor.consultation_fee ?? doctor.fee ?? 900),
        hospitalName: b.hospitalName || doctor.hospitalName || doctor.hospitalName || 'Healthcare Center',
        hospitalSlug: b.hospitalSlug || doctor.hospitalSlug || '',
        city: b.city || 'Bengaluru',
        address: b.address || '',
        phone: b.phone || '',
        designation: b.designation || doctor.designation || 'Consultant Specialist',
        working_days: b.working_days || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
        schedule: b.schedule || (doctor.weekly_schedule_override?.[b.name] ?? DEFAULT_SCHEDULE),
      }));
    }
    if (doctor.branchNames && doctor.branchNames.length > 0) {
      return doctor.branchNames.map((bName: string, idx: number) => ({
        id: `branch-${idx + 1}`,
        name: bName,
        fee: Number(doctor.branchFees?.[bName] ?? doctor.consultation_fee ?? doctor.fee ?? 900),
        hospitalName: doctor.hospitalName || doctor.hospitalName || 'Healthcare Center',
        hospitalSlug: doctor.hospitalSlug || '',
        city: 'Bengaluru',
        address: '',
        phone: '',
        designation: doctor.designation || 'Consultant Specialist',
        working_days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
        schedule: doctor.weekly_schedule_override?.[bName] ?? DEFAULT_SCHEDULE,
      }));
    }
    return [{
      id: 'branch-1',
      name: 'Main Branch',
      fee: Number(doctor.consultation_fee ?? doctor.fee ?? 900),
      hospitalName: doctor.hospitalName || doctor.hospitalName || 'Healthcare Center',
      hospitalSlug: doctor.hospitalSlug || '',
      city: 'Bengaluru',
      address: '',
      phone: '',
      designation: doctor.designation || 'Consultant Specialist',
      working_days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      schedule: DEFAULT_SCHEDULE,
    }];
  }, [doctor]);

  // Group branches by hospital name
  const hospitalGroups: HospitalGroup[] = useMemo(() => {
    const groupsMap = new Map<string, HospitalGroup>();
    doctorBranches.forEach((b) => {
      const hName = b.hospitalName || 'Healthcare Network';
      if (!groupsMap.has(hName)) {
        groupsMap.set(hName, {
          hospitalName: hName,
          hospitalSlug: b.hospitalSlug,
          city: b.city,
          branches: [],
        });
      }
      groupsMap.get(hName)!.branches.push(b);
    });
    return Array.from(groupsMap.values());
  }, [doctorBranches]);

  // Selected Branch state
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');

  useEffect(() => {
    if (doctorBranches.length > 0 && (!selectedBranchId || !doctorBranches.some(b => b.id === selectedBranchId))) {
      setSelectedBranchId(doctorBranches[0].id);
    }
  }, [doctorBranches, selectedBranchId]);

  const currentBranch = useMemo(() => {
    return doctorBranches.find(b => b.id === selectedBranchId) || doctorBranches[0] || {
      id: 'branch-1',
      name: 'Main Branch',
      fee: 900,
      hospitalName: doctor.hospitalName || 'Healthcare Center',
      city: 'Bengaluru',
      designation: 'Consultant Specialist',
      working_days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      schedule: DEFAULT_SCHEDULE,
    };
  }, [doctorBranches, selectedBranchId]);

  const currentFee = currentBranch?.fee ?? doctor?.consultation_fee ?? 900;

  // 3. Appointment Dates: Next 7 days
  const dateOptions = useMemo(() => {
    const today = new Date();
    return Array.from({ length: 7 }).map((_, i) => {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      const iso = d.toISOString().split('T')[0];
      const dayName = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : d.toLocaleDateString('en-US', { weekday: 'short' });
      return {
        dateStr: iso,
        dayName,
        dayOfMonth: d.getDate(),
        monthShort: d.toLocaleDateString('en-US', { month: 'short' }),
        fullDateText: d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }),
      };
    });
  }, []);

  const [selectedDate, setSelectedDate] = useState<string>(dateOptions[0].dateStr);

  // 4. Slots State from Catalyst API
  const [slots, setSlots] = useState<CatalystSlotItem[]>([]);
  const [isLoadingSlots, setIsLoadingSlots] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<CatalystSlotItem | null>(null);

  // Fallback slot generator if backend calendar has ungenerated days
  const getFallbackSlots = useCallback((branchId: string, slotDate: string, fee: number): CatalystSlotItem[] => {
    const times = [
      ['09:30 AM', '10:00 AM'],
      ['10:00 AM', '10:30 AM'],
      ['10:30 AM', '11:00 AM'],
      ['11:30 AM', '12:00 PM'],
      ['02:30 PM', '03:00 PM'],
      ['03:30 PM', '04:00 PM'],
      ['04:30 PM', '05:00 PM'],
      ['05:30 PM', '06:00 PM'],
    ];
    return times.map(([st, et], idx) => ({
      id: `slot-${branchId}-${slotDate}-${idx + 1}`,
      ROWID: 2136000000001000 + idx,
      slot_date: slotDate,
      start_time: st,
      end_time: et,
      status: 'available',
      consultation_fee: fee,
      branch_id: branchId,
    }));
  }, []);

  // Fetch slots strictly scoped to selected doctor and branch
  const fetchBranchSlots = useCallback(async (bId: string, dStr: string) => {
    if (!doctor || !bId) return;
    setIsLoadingSlots(true);
    try {
      const docId = doctor.realDoctorId || doctor.id || doctor.ROWID;
      const url = apiUrl(`/api/catalyst/doctors/${encodeURIComponent(docId)}/branches/${encodeURIComponent(bId)}/slots?slot_date=${encodeURIComponent(dStr)}`);
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        const slotList = Array.isArray(data) ? data : (data.slots || []);
        if (slotList.length > 0) {
          setSlots(slotList);
        } else {
          setSlots(getFallbackSlots(bId, dStr, currentFee));
        }
      } else {
        setSlots(getFallbackSlots(bId, dStr, currentFee));
      }
    } catch {
      setSlots(getFallbackSlots(bId, dStr, currentFee));
    } finally {
      setIsLoadingSlots(false);
    }
  }, [doctor, currentFee, getFallbackSlots]);

  // When selectedBranchId or selectedDate changes, fetch discrete slots
  useEffect(() => {
    if (selectedBranchId && selectedDate) {
      fetchBranchSlots(selectedBranchId, selectedDate);
      setSelectedSlot(null);
    }
  }, [selectedBranchId, selectedDate, fetchBranchSlots]);

  // Handle branch change: reset selection and clear stale slots
  const handleBranchSelect = (branch: BranchAffiliation) => {
    setSelectedBranchId(branch.id);
    setSelectedSlot(null);
    setConfirmedBooking(null);
  };

  // Group slots into Morning and Afternoon/Evening
  const availableSlots = useMemo(() => {
    return slots.filter(s => s.status === 'available');
  }, [slots]);

  const morningSlots = useMemo(() => {
    return availableSlots.filter(s => {
      const t = s.start_time.toUpperCase();
      if (t.includes('AM')) return true;
      if (t.includes('PM')) {
        const h = parseInt(t.split(':')[0], 10);
        return h === 12;
      }
      const parts = t.split(':');
      const h = parseInt(parts[0], 10);
      return h < 12;
    });
  }, [availableSlots]);

  const afternoonEveningSlots = useMemo(() => {
    return availableSlots.filter(s => {
      const t = s.start_time.toUpperCase();
      if (t.includes('PM')) {
        const h = parseInt(t.split(':')[0], 10);
        return h !== 12;
      }
      if (t.includes('AM')) return false;
      const parts = t.split(':');
      const h = parseInt(parts[0], 10);
      return h >= 12;
    });
  }, [availableSlots]);

  // 5. Patient Information & Direct Booking Form
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('+91 ');
  const [email, setEmail] = useState('');
  const [chiefComplaint, setChiefComplaint] = useState('');
  const [isLookingUpPhone, setIsLookingUpPhone] = useState(false);
  const [existingPatient, setExistingPatient] = useState<any>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmedBooking, setConfirmedBooking] = useState<any>(null);

  // Auto-lookup patient by mobile number
  const handlePhoneLookup = async (inputPhone: string) => {
    const clean = inputPhone.trim();
    const digitsOnly = clean.replace(/\D/g, '');
    if (digitsOnly.length < 10) return;

    setIsLookingUpPhone(true);
    try {
      const res = await fetch(apiUrl('/api/catalyst/patients/lookup'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: clean }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.found && data.patient) {
          setExistingPatient(data.patient);
          setFullName(data.patient.name || `${data.patient.first_name || ''} ${data.patient.last_name || ''}`.trim());
          if (data.patient.email) setEmail(data.patient.email);
          showToast({
            type: 'success',
            title: 'Welcome Back',
            message: `Found registered profile for ${data.patient.name || 'Patient'}.`,
          });
        } else {
          setExistingPatient(null);
        }
      }
    } catch {
      // Graceful fallback
    } finally {
      setIsLookingUpPhone(false);
    }
  };

  const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let val = e.target.value;
    if (!val.startsWith('+91')) {
      val = '+91 ' + val.replace(/^\+91\s*/, '');
    }
    setPhone(val);
    const digitsOnly = val.replace(/\D/g, '');
    if (digitsOnly.length === 12) {
      handlePhoneLookup(val);
    } else if (existingPatient) {
      setExistingPatient(null);
    }
  };

  // Submit In-Person Appointment Booking
  const handleBookAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSlot) {
      showToast({
        type: 'error',
        title: 'Select a time slot',
        message: 'Please choose an available in-person appointment slot.',
      });
      return;
    }

    if (!fullName.trim()) {
      showToast({
        type: 'error',
        title: 'Name required',
        message: 'Please enter the patient full legal name.',
      });
      return;
    }

    const digitsOnly = phone.replace(/\D/g, '');
    if (digitsOnly.length < 10) {
      showToast({
        type: 'error',
        title: 'Valid phone required',
        message: 'Please enter a valid 10-digit mobile number.',
      });
      return;
    }

    if (!chiefComplaint.trim()) {
      showToast({
        type: 'error',
        title: 'Reason for visit required',
        message: 'Please briefly describe the reason for your consultation.',
      });
      return;
    }

    setIsSubmitting(true);
    const slotIdentifier = selectedSlot.ROWID || selectedSlot.id;

    try {
      // Step 1: Concurrency-Safe Slot Reservation
      const reserveRes = await fetch(apiUrl('/api/catalyst/appointments/reserve'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slot_rowid: slotIdentifier,
          patient_rowid: existingPatient?.ROWID || existingPatient?.id || 'pending-registration',
        }),
      });

      if (!reserveRes.ok) {
        if (reserveRes.status === 409) {
          throw new Error('This slot was just booked by another patient. Please select another slot.');
        }
        const errJson = await reserveRes.json().catch(() => ({}));
        throw new Error(errJson.detail || 'Slot reservation failed.');
      }

      const reserveData = await reserveRes.json();
      const leaseToken = reserveData.reservation_token;

      // Step 2: Patient Registration / Verification
      const upsertRes = await fetch(apiUrl('/api/catalyst/patients/upsert'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: fullName.trim(),
          phone: phone.trim(),
          email: email.trim() || undefined,
          date_of_birth: '1990-01-01',
          gender: 'prefer_not_to_say',
        }),
      });

      if (!upsertRes.ok) {
        throw new Error('Patient profile registration failed.');
      }

      const patientData = await upsertRes.json();
      const patientIdVal = patientData.patient_rowid || patientData.patient_id || existingPatient?.id;

      // Step 3: Confirm In-Person Appointment
      const confirmRes = await fetch(apiUrl('/api/catalyst/appointments/confirm'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slot_rowid: slotIdentifier,
          lease_token: leaseToken,
          patient_rowid: patientIdVal,
          chief_complaint: chiefComplaint.trim(),
          consultation_type: 'in_person',
          symptoms: '',
        }),
      });

      if (!confirmRes.ok) {
        const cErr = await confirmRes.json().catch(() => ({}));
        throw new Error(cErr.detail || 'Appointment confirmation failed.');
      }

      const confirmData = await confirmRes.json();
      setConfirmedBooking(confirmData);

      showToast({
        type: 'success',
        title: 'Appointment Confirmed',
        message: `Token: ${confirmData.digital_token || confirmData.booking_reference || 'Confirmed'}`,
      });
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Booking Notice',
        message: err.message || 'Unable to confirm appointment. Please select another slot.',
      });
      fetchBranchSlots(selectedBranchId, selectedDate);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Formatted doctor name
  const formattedDoctorName = useMemo(() => {
    if (!doctor) return '';
    return doctor.name.startsWith('Dr.') ? doctor.name : `Dr. ${doctor.name}`;
  }, [doctor]);

  // SEO & Schema.org update
  useEffect(() => {
    if (doctor) {
      updatePageMeta({
        title: `${formattedDoctorName} — ${doctor.speciality} | CANTO Health`,
        description: doctor.bio
          ? doctor.bio.slice(0, 160)
          : `Consult with ${formattedDoctorName}, ${doctor.speciality} at ${doctor.hospitalName}.`,
        path: `/doctors/${doctor.slug}`,
      });
    }
  }, [doctor, formattedDoctorName]);

  // Social Links Filter (only when non-empty and doctor wants public links)
  const socialLinks = useMemo(() => {
    if (!doctor || !doctor.show_social_public || !doctor.social_links) return [];
    const sl = doctor.social_links;
    const items: { label: string; url: string; platform: string }[] = [];

    if (sl.website && typeof sl.website === 'string' && sl.website.trim().startsWith('http')) {
      items.push({ label: 'Official Website', url: sl.website.trim(), platform: 'website' });
    }
    if (sl.linkedin && typeof sl.linkedin === 'string' && sl.linkedin.trim().startsWith('http')) {
      items.push({ label: 'LinkedIn Profile', url: sl.linkedin.trim(), platform: 'linkedin' });
    }
    if (sl.instagram && typeof sl.instagram === 'string' && sl.instagram.trim().startsWith('http')) {
      items.push({ label: 'Instagram', url: sl.instagram.trim(), platform: 'instagram' });
    }
    if (sl.youtube && typeof sl.youtube === 'string' && sl.youtube.trim().startsWith('http')) {
      items.push({ label: 'YouTube Channel', url: sl.youtube.trim(), platform: 'youtube' });
    }
    if (sl.x && typeof sl.x === 'string' && sl.x.trim().startsWith('http')) {
      items.push({ label: 'X (Twitter)', url: sl.x.trim(), platform: 'x' });
    }

    return items;
  }, [doctor]);

  // Loading Screen
  if (isLoading && !doctor) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center p-8">
        <div className="flex flex-col items-center gap-3">
          <RefreshCw className="w-6 h-6 animate-spin text-accent" />
          <span className="text-sm font-medium text-ink-muted">Loading doctor profile...</span>
        </div>
      </div>
    );
  }

  // Not Found Screen
  if (!doctor) {
    return (
      <div className="min-h-screen bg-white">
        <div className="max-w-2xl mx-auto px-4 py-20 text-center">
          <div className="w-14 h-14 rounded-2xl bg-canvas border border-ink-border flex items-center justify-center mx-auto mb-4 text-ink-muted">
            <User className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-bold text-ink">Doctor profile not found</h1>
          <p className="text-sm text-ink-muted mt-2">
            The profile you are looking for does not exist or has been relocated within the CANTO network.
          </p>
          <Link
            to="/directory?type=doctors"
            className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 bg-accent text-white rounded-xl text-sm font-medium hover:bg-accent-hover transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Directory
          </Link>
        </div>
      </div>
    );
  }

  const selectedDateObj = dateOptions.find(d => d.dateStr === selectedDate) || dateOptions[0];
  const isBioLong = Boolean(doctor.bio && (doctor.bio.length > 320 || doctor.bio.includes('\n\n')));

  return (
    <div className="min-h-screen bg-white pb-20">
      {/* =================================================================== */}
      {/* TOP NAVIGATION BREADCRUMB                                           */}
      {/* =================================================================== */}
      <div className="border-b border-ink-divider bg-white sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex items-center justify-between">
          <Link
            to="/directory?type=doctors"
            onClick={(e) => {
              if (window.history.length > 1) {
                e.preventDefault();
                window.history.back();
              }
            }}
            className="inline-flex items-center gap-2 text-sm font-medium text-ink hover:text-accent-hover transition-colors focus:outline-none"
          >
            <ArrowLeft className="w-4 h-4 text-accent" />
            <span>Back to Doctors Directory</span>
          </Link>
          <div className="text-xs font-medium text-ink-muted hidden sm:block">
            CANTO Health Flow &bull; Verified Specialist
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* =================================================================== */}
        {/* DOCTOR PROFILE HEADER                                               */}
        {/* =================================================================== */}
        <section className="bg-white rounded-2xl border border-ink-border p-6 sm:p-8 mb-8 shadow-sm">
          <div className="flex flex-col sm:flex-row items-start gap-6 lg:gap-8">
            {/* Photograph / Initials fallback */}
            <div className="w-28 h-28 sm:w-36 sm:h-36 rounded-2xl overflow-hidden bg-accent-soft border border-ink-border flex-shrink-0 shadow-sm">
              {doctor.avatar_url && !imgFailed ? (
                <img
                  src={doctor.avatar_url}
                  alt={formattedDoctorName}
                  className="w-full h-full object-cover"
                  onError={() => setImgFailed(true)}
                />
              ) : (
                <InitialsTile name={formattedDoctorName} size="lg" aspect="square" className="w-full h-full" />
              )}
            </div>

            {/* Core Profile Details */}
            <div className="flex-1 min-w-0">
              {/* Badges Row */}
              <div className="flex flex-wrap items-center gap-2 mb-2.5">
                <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-accent-soft text-accent">
                  {doctor.speciality}
                </span>

                {doctor.additional_specialities && doctor.additional_specialities.length > 0 && doctor.additional_specialities.map((as: string, idx: number) => (
                  <span key={idx} className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-canvas-subtle text-ink-icon">
                    {as}
                  </span>
                ))}

                {doctor.registration_verified && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-status-successBg text-status-successInk border border-status-successBorder">
                    <CheckCircle2 className="w-3.5 h-3.5 text-status-successInk" />
                    Verified Medical Council Registration
                  </span>
                )}
              </div>

              {/* Name & Professional Title */}
              <h1 className="text-2xl sm:text-3xl font-bold text-ink tracking-tight">
                {formattedDoctorName}
              </h1>

              {/* Designation & Hospital */}
              <p className="text-base font-medium text-ink-icon mt-1">
                {doctor.designation || 'Consultant Specialist'} &bull; {doctor.hospitalName}
              </p>

              {/* Qualifications */}
              <p className="text-sm text-ink-muted mt-1.5 font-normal">
                {doctor.qualification}
              </p>

              {/* Highlights Row: Experience, Council, Languages */}
              <div className="mt-4 pt-4 border-t border-ink-divider flex flex-wrap items-center gap-y-2 gap-x-6 text-xs sm:text-sm text-ink-icon">
                <div className="flex items-center gap-1.5">
                  <Award className="w-4 h-4 text-accent flex-shrink-0" />
                  <span className="font-semibold text-ink">{doctor.experience || doctor.experience_years || 10}+ Years</span> Clinical Experience
                </div>

                {doctor.registration_number && (
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-accent flex-shrink-0" />
                    <span>{doctor.registration_council || 'Medical Council'} &bull; Reg #{doctor.registration_number}</span>
                  </div>
                )}

                {doctor.languages && doctor.languages.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <Languages className="w-4 h-4 text-accent flex-shrink-0" />
                    <span>Speaks: {doctor.languages.join(', ')}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================== */}
        {/* TWO-COLUMN LAYOUT: LEFT (DETAILS) / RIGHT (BOOKING WIDGET)         */}
        {/* =================================================================== */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          
          {/* ================================================================= */}
          {/* LEFT COLUMN (8 COLS): Affiliations, Bio, Expertise, Credentials   */}
          {/* ================================================================= */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-8">
            
            {/* 1. HOSPITAL & BRANCH AFFILIATIONS SECTION */}
            <section className="bg-white rounded-2xl border border-ink-divider p-6 sm:p-7 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-lg font-bold text-ink">
                  Hospital &amp; Branch Affiliations
                </h2>
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-accent-soft text-accent">
                  {doctorBranches.length} {doctorBranches.length === 1 ? 'Branch' : 'Branches'} Active
                </span>
              </div>
              <p className="text-sm text-ink-muted mb-6">
                {formattedDoctorName} practices across the following hospital branches. Select a branch below to view its specific consultation fee, working days, and available in-person appointment slots.
              </p>

              {/* Grouped by Hospital */}
              <div className="space-y-6">
                {hospitalGroups.map((group) => (
                  <div key={group.hospitalName} className="rounded-xl border border-ink-border bg-canvas p-5">
                    {/* Hospital Name & City Header */}
                    <div className="flex items-center gap-2.5 pb-3 mb-4 border-b border-ink-divider">
                      <div className="w-8 h-8 rounded-lg bg-accent-soft text-accent flex items-center justify-center flex-shrink-0">
                        <Building2 className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm sm:text-base font-bold text-ink">
                          {group.hospitalName}
                        </h3>
                        {group.city && (
                          <p className="text-xs text-ink-muted">
                            {group.city} &bull; Accredited Healthcare Facility
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Branches under this Hospital */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      {group.branches.map((branch) => {
                        const isSelected = branch.id === currentBranch.id;
                        return (
                          <div
                            key={branch.id}
                            onClick={() => handleBranchSelect(branch)}
                            className={`rounded-xl p-4 cursor-pointer transition-all border text-left flex flex-col justify-between ${
                              isSelected
                                ? 'bg-white border-accent ring-2 ring-accent shadow-sm'
                                : 'bg-white border-ink-divider hover:border-ink-border hover:bg-canvas'
                            }`}
                          >
                            <div>
                              <div className="flex items-start justify-between gap-2 mb-1.5">
                                <h4 className="text-sm font-bold text-ink">
                                  {branch.name}
                                </h4>
                                {isSelected ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent bg-accent-soft px-2 py-0.5 rounded-full flex-shrink-0">
                                    <CheckCircle2 className="w-3 h-3" />
                                    Active Branch
                                  </span>
                                ) : (
                                  <span className="text-[11px] font-medium text-ink-muted px-2 py-0.5 rounded-full bg-canvas-subtle">
                                    Select
                                  </span>
                                )}
                              </div>

                              <p className="text-xs text-ink-icon mb-2 font-medium">
                                {branch.designation || doctor.designation}
                              </p>

                              {branch.address && (
                                <p className="text-xs text-ink-muted flex items-start gap-1 mb-2">
                                  <MapPin className="w-3.5 h-3.5 text-ink-icon flex-shrink-0 mt-0.5" />
                                  <span className="line-clamp-1">{branch.address}</span>
                                </p>
                              )}
                            </div>

                            <div className="pt-3 mt-2 border-t border-ink-divider flex items-center justify-between text-xs">
                              <div>
                                <span className="text-ink-muted">Consultation Fee:</span>{' '}
                                <span className="font-bold text-ink">₹{branch.fee}</span>
                              </div>
                              <div className="text-accent font-semibold text-[11px]">
                                In-Person OPD
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* 2. ABOUT THE DOCTOR */}
            <section className="bg-white rounded-2xl border border-ink-divider p-6 sm:p-7 shadow-sm">
              <h2 className="text-lg font-bold text-ink mb-3">
                About {formattedDoctorName}
              </h2>
              <div className="text-sm text-ink-body leading-relaxed">
                <div className={!isBioExpanded && isBioLong ? 'line-clamp-4' : ''}>
                  {doctor.bio ? (
                    doctor.bio.split('\n\n').map((paragraph: string, idx: number) => (
                      <p key={idx} className={idx > 0 ? 'mt-3' : ''}>
                        {paragraph}
                      </p>
                    ))
                  ) : (
                    <p>
                      {formattedDoctorName} is a certified specialist in {doctor.speciality} serving patients at {doctor.hospitalName}. With over {doctor.experience || 10} years of clinical expertise, {formattedDoctorName} focuses on evidence-based outpatient consultations and patient-centric healthcare.
                    </p>
                  )}
                </div>

                {isBioLong && (
                  <button
                    type="button"
                    onClick={() => setIsBioExpanded(!isBioExpanded)}
                    className="text-xs font-semibold text-accent hover:underline mt-2.5 inline-block focus:outline-none"
                  >
                    {isBioExpanded ? 'Show less' : 'Read full biography'}
                  </button>
                )}

                {doctor.clinical_background && (
                  <div className="mt-4 pt-4 border-t border-ink-divider">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-ink-muted mb-1.5">
                      Clinical Background &amp; Philosophy of Care
                    </h4>
                    <p className="text-xs sm:text-sm text-ink-icon leading-relaxed">
                      {doctor.clinical_background}
                    </p>
                  </div>
                )}
              </div>
            </section>

            {/* 3. SPECIALITIES & CLINICAL EXPERTISE */}
            <section className="bg-white rounded-2xl border border-ink-divider p-6 sm:p-7 shadow-sm">
              <h2 className="text-lg font-bold text-ink mb-3">
                Clinical Focus &amp; Specialities
              </h2>
              <div className="space-y-4">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted mb-2">
                    Primary Speciality
                  </h3>
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-accent-soft text-accent font-semibold text-sm">
                    <Sparkles className="w-4 h-4 text-accent" />
                    {doctor.speciality}
                  </div>
                </div>

                {doctor.areas_of_expertise && doctor.areas_of_expertise.length > 0 && (
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted mb-2">
                      Key Areas of Expertise
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {doctor.areas_of_expertise.map((area: string, idx: number) => (
                        <span
                          key={idx}
                          className="px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium bg-canvas text-ink border border-ink-border"
                        >
                          {area}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* 4. CONDITIONS TREATED & PROCEDURES OFFERED */}
            {((doctor.conditions_treated && doctor.conditions_treated.length > 0) ||
              (doctor.procedures_offered && doctor.procedures_offered.length > 0)) && (
              <section className="bg-white rounded-2xl border border-ink-divider p-6 sm:p-7 shadow-sm">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {doctor.conditions_treated && doctor.conditions_treated.length > 0 && (
                    <div>
                      <h3 className="text-sm font-bold text-ink mb-2.5">
                        Conditions Treated
                      </h3>
                      <div className="flex flex-wrap gap-1.5">
                        {doctor.conditions_treated.map((c: string, idx: number) => (
                          <span
                            key={idx}
                            className="px-2.5 py-1 rounded-md text-xs font-medium bg-canvas-subtle text-ink-body"
                          >
                            {c}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {doctor.procedures_offered && doctor.procedures_offered.length > 0 && (
                    <div>
                      <h3 className="text-sm font-bold text-ink mb-2.5">
                        Clinical Procedures Offered
                      </h3>
                      <div className="flex flex-wrap gap-1.5">
                        {doctor.procedures_offered.map((p: string, idx: number) => (
                          <span
                            key={idx}
                            className="px-2.5 py-1 rounded-md text-xs font-medium bg-accent-soft text-accent border border-ink-border"
                          >
                            {p}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* 5. QUALIFICATIONS & CREDENTIALS */}
            <section className="bg-white rounded-2xl border border-ink-divider p-6 sm:p-7 shadow-sm">
              <h2 className="text-lg font-bold text-ink mb-4">
                Qualifications &amp; Professional Credentials
              </h2>
              
              <div className="space-y-4">
                {/* Degrees */}
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted mb-2">
                    Medical Degrees &amp; Training
                  </h3>
                  {doctor.qualifications_detail && doctor.qualifications_detail.length > 0 ? (
                    <div className="space-y-2">
                      {doctor.qualifications_detail.map((q: any, idx: number) => (
                        <div key={idx} className="flex items-start gap-2.5 text-sm text-ink-body">
                          <div className="w-1.5 h-1.5 rounded-full bg-accent mt-2 flex-shrink-0" />
                          <div>
                            <span className="font-semibold text-ink">{q.degree}</span>
                            {q.institution && <span> &bull; {q.institution}</span>}
                            {q.year && <span className="text-ink-muted"> ({q.year})</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-ink-body">{doctor.qualification}</p>
                  )}
                </div>

                {/* Medical Council Registration Details */}
                <div className="pt-3 border-t border-ink-divider">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted mb-2">
                    Statutory Medical Registration
                  </h3>
                  {doctor.registration_number ? (
                    <div className="flex flex-wrap items-center gap-2 text-sm text-ink-body">
                      <span className="font-medium text-ink">
                        {doctor.registration_council}
                      </span>
                      &bull;
                      <span>Registration #{doctor.registration_number}</span>
                      {doctor.registration_year && (
                        <span className="text-ink-muted">(Registered {doctor.registration_year})</span>
                      )}
                      {doctor.registration_verified && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-status-successBg text-status-successInk">
                          <CheckCircle2 className="w-3 h-3 text-status-successInk" />
                          Verified
                        </span>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-ink-muted">Registration on file with hospital administration.</p>
                  )}
                </div>

                {/* Awards if present */}
                {doctor.awards && doctor.awards.length > 0 && (
                  <div className="pt-3 border-t border-ink-divider">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted mb-2">
                      Honors &amp; Clinical Awards
                    </h3>
                    <ul className="space-y-1 text-sm text-ink-body">
                      {doctor.awards.map((award: string, idx: number) => (
                        <li key={idx} className="flex items-center gap-2">
                          <Award className="w-4 h-4 text-accent flex-shrink-0" />
                          <span>{award}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </section>

            {/* 6. BRANCH PRACTICE SCHEDULE */}
            <section className="bg-white rounded-2xl border border-ink-divider p-6 sm:p-7 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-lg font-bold text-ink">
                  Practice Schedule &bull; {currentBranch.name}
                </h2>
                <span className="text-xs font-medium text-ink-muted">
                  Asia/Kolkata
                </span>
              </div>
              <p className="text-xs sm:text-sm text-ink-muted mb-4">
                Consultation timings for the selected branch. Changing branches above updates the schedule below.
              </p>

              <div className="rounded-xl border border-ink-divider overflow-hidden">
                <div className="divide-y divide-ink-divider">
                  {(currentBranch.schedule || DEFAULT_SCHEDULE).map((row: any) => (
                    <div
                      key={row.day}
                      className={`px-4 py-2.5 flex items-center justify-between text-xs sm:text-sm ${
                        row.isOff ? 'bg-canvas text-ink-icon' : 'bg-white text-ink-body'
                      }`}
                    >
                      <span className="font-semibold text-ink w-16">
                        {row.day}
                      </span>
                      {row.isOff ? (
                        <span className="text-xs text-ink-icon italic">No OPD Scheduled</span>
                      ) : (
                        <div className="flex items-center gap-4 text-xs sm:text-sm">
                          {row.morning && (
                            <span className="text-ink-body">
                              <span className="text-ink-muted text-xs">Morning:</span> {row.morning}
                            </span>
                          )}
                          {row.evening && (
                            <span className="text-ink-body">
                              <span className="text-ink-muted text-xs">Evening:</span> {row.evening}
                            </span>
                          )}
                          {!row.morning && !row.evening && (
                            <span className="text-accent font-medium">Regular OPD Hours</span>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
              <p className="text-xs text-ink-muted mt-3">
                Regular appointments follow the schedule above. Emergency walk-ins are subject to clinical triage.
              </p>
            </section>

            {/* 7. SOCIAL MEDIA & PUBLIC LINKS (ONLY WHEN PROVIDED) */}
            {socialLinks.length > 0 && (
              <section className="bg-white rounded-2xl border border-ink-divider p-6 sm:p-7 shadow-sm">
                <h2 className="text-lg font-bold text-ink mb-2">
                  Public Links &amp; Verified Profiles
                </h2>
                <p className="text-xs sm:text-sm text-ink-muted mb-4">
                  Official public profiles and verified links provided by {formattedDoctorName}.
                </p>
                <div className="flex flex-wrap gap-3">
                  {socialLinks.map((link, idx) => (
                    <a
                      key={idx}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-ink-border bg-white text-xs sm:text-sm font-semibold text-ink hover:text-accent-hover hover:border-accent transition-all shadow-subtle"
                    >
                      <Globe className="w-4 h-4 text-accent" />
                      <span>{link.label}</span>
                      <ExternalLink className="w-3.5 h-3.5 text-ink-icon" />
                    </a>
                  ))}
                </div>
              </section>
            )}

          </div>

          {/* ================================================================= */}
          {/* RIGHT COLUMN (4-5 COLS): STICKY IN-PERSON APPOINTMENT BOOKING     */}
          {/* ================================================================= */}
          <div className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-20 space-y-6">
            <div className="bg-white rounded-2xl border border-ink-border p-6 shadow-sm">
              
              {/* Header */}
              <div className="border-b border-ink-divider pb-4 mb-5">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-bold uppercase tracking-wider text-accent">
                    In-Person Visit
                  </span>
                  <span className="text-xs font-medium text-ink-muted">
                    Instant Confirmation
                  </span>
                </div>
                <h2 className="text-xl font-bold text-ink">
                  Book Appointment
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Direct outpatient booking with {formattedDoctorName}
                </p>
              </div>

              {/* Selected Branch Summary */}
              <div className="rounded-xl bg-canvas border border-ink-border p-4 mb-5">
                <div className="text-xs font-semibold text-ink-muted mb-1">
                  Selected Branch
                </div>
                <div className="text-sm font-bold text-ink">
                  {currentBranch.hospitalName}
                </div>
                <div className="text-xs text-ink-icon font-medium flex items-center gap-1 mt-0.5">
                  <MapPin className="w-3.5 h-3.5 text-accent flex-shrink-0" />
                  <span>{currentBranch.name} &bull; {currentBranch.city}</span>
                </div>

                <div className="mt-3 pt-3 border-t border-ink-divider flex items-center justify-between">
                  <span className="text-xs text-ink-muted">Consultation Fee:</span>
                  <div className="text-right">
                    <span className="text-lg font-bold text-ink">₹{currentFee}</span>
                    <span className="text-[11px] text-ink-muted block">Pay at reception desk</span>
                  </div>
                </div>
              </div>

              {/* BOOKING CONFIRMATION RECEIPT (IF BOOKED) */}
              {confirmedBooking ? (
                <div className="rounded-xl bg-status-successBg border border-status-successBorder p-5 text-center">
                  <div className="w-12 h-12 rounded-full bg-status-successSolid text-status-successInk flex items-center justify-center mx-auto mb-3">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <h3 className="text-lg font-bold text-status-successInk">
                    Appointment Confirmed
                  </h3>
                  <p className="text-xs text-status-successInk mt-1 mb-4">
                    Your consultation is booked directly in the hospital calendar.
                  </p>

                  <div className="bg-white rounded-lg p-3.5 border border-status-successBorder text-left text-xs space-y-2 mb-4 text-ink-body">
                    <div className="flex justify-between pb-1.5 border-b border-ink-divider">
                      <span className="text-ink-muted">Booking Ref:</span>
                      <span className="tabular-nums font-bold text-ink">
                        {confirmedBooking.booking_reference || confirmedBooking.digital_token || 'BK-CONFIRMED'}
                      </span>
                    </div>
                    <div className="flex justify-between pb-1.5 border-b border-ink-divider">
                      <span className="text-ink-muted">Doctor:</span>
                      <span className="font-semibold text-ink">{formattedDoctorName}</span>
                    </div>
                    <div className="flex justify-between pb-1.5 border-b border-ink-divider">
                      <span className="text-ink-muted">Date &amp; Time:</span>
                      <span className="font-semibold text-ink">
                        {selectedDateObj.dayName}, {selectedDateObj.monthShort} {selectedDateObj.dayOfMonth} &bull; {selectedSlot?.start_time}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-ink-muted">Location:</span>
                      <span className="font-semibold text-ink">{currentBranch.name}</span>
                    </div>
                  </div>

                  <p className="text-[11px] text-status-successInk mb-4">
                    Please arrive 15 minutes before your slot time with any past medical reports.
                  </p>

                  <button
                    type="button"
                    onClick={() => {
                      setConfirmedBooking(null);
                      setSelectedSlot(null);
                      fetchBranchSlots(selectedBranchId, selectedDate);
                    }}
                    className="w-full py-2.5 bg-accent text-white rounded-xl text-xs font-semibold hover:bg-accent-hover transition-colors"
                  >
                    Book Another Appointment
                  </button>
                </div>
              ) : (
                /* INTERACTIVE SLOT PICKER & BOOKING FORM */
                <form onSubmit={handleBookAppointment} className="space-y-5">
                  
                  {/* Step 1: Date Picker */}
                  <div>
                    <label className="text-xs font-bold text-ink flex items-center justify-between mb-2">
                      <span className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-accent" />
                        1. Select Appointment Date
                      </span>
                      <span className="text-[11px] font-normal text-ink-muted">
                        Next 7 Days
                      </span>
                    </label>

                    <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                      {dateOptions.map((opt) => {
                        const isSelected = opt.dateStr === selectedDate;
                        return (
                          <button
                            key={opt.dateStr}
                            type="button"
                            onClick={() => {
                              setSelectedDate(opt.dateStr);
                              setSelectedSlot(null);
                            }}
                            className={`py-2 px-1 rounded-xl text-center transition-all flex flex-col items-center justify-center border ${
                              isSelected
                                ? 'bg-accent text-white border-accent shadow-sm ring-2 ring-accent/20'
                                : 'bg-canvas text-ink border-ink-divider hover:border-ink-border'
                            }`}
                          >
                            <span className={`text-[10px] font-semibold uppercase ${isSelected ? 'text-white/80' : 'text-ink-muted'}`}>
                              {opt.dayName}
                            </span>
                            <span className="text-sm font-bold mt-0.5">
                              {opt.dayOfMonth}
                            </span>
                            <span className={`text-[9px] ${isSelected ? 'text-white/70' : 'text-ink-icon'}`}>
                              {opt.monthShort}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Step 2: Time Slots */}
                  <div>
                    <label className="text-xs font-bold text-ink flex items-center justify-between mb-2">
                      <span className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-accent" />
                        2. Select In-Person Time Slot
                      </span>
                      {selectedSlot && (
                        <span className="text-[11px] font-bold text-accent">
                          Selected: {selectedSlot.start_time}
                        </span>
                      )}
                    </label>

                    {isLoadingSlots ? (
                      <div className="py-8 flex flex-col items-center justify-center gap-2 bg-canvas rounded-xl border border-ink-divider">
                        <RefreshCw className="w-5 h-5 animate-spin text-accent" />
                        <span className="text-xs text-ink-muted">Loading branch slots...</span>
                      </div>
                    ) : availableSlots.length === 0 ? (
                      <div className="py-6 px-4 bg-canvas rounded-xl border border-ink-divider text-center">
                        <AlertCircle className="w-5 h-5 text-ink-icon mx-auto mb-1.5" />
                        <p className="text-xs font-semibold text-ink">
                          No slots open on {selectedDateObj.dayName}
                        </p>
                        <p className="text-[11px] text-ink-muted mt-0.5">
                          Please select another date or choose a different branch.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {morningSlots.length > 0 && (
                          <div>
                            <div className="text-[11px] font-bold uppercase tracking-wider text-ink-muted mb-1.5">
                              Morning OPD
                            </div>
                            <div className="grid grid-cols-3 gap-1.5">
                              {morningSlots.map((slot) => {
                                const isSelected = selectedSlot?.id === slot.id;
                                return (
                                  <button
                                    key={slot.id}
                                    type="button"
                                    onClick={() => setSelectedSlot(slot)}
                                    className={`py-2 px-2 rounded-lg text-xs font-semibold transition-all border text-center ${
                                      isSelected
                                        ? 'bg-accent text-white border-accent shadow-sm ring-2 ring-accent'
                                        : 'bg-white text-ink border-ink-border hover:border-accent hover:bg-canvas'
                                    }`}
                                  >
                                    {slot.start_time}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {afternoonEveningSlots.length > 0 && (
                          <div>
                            <div className="text-[11px] font-bold uppercase tracking-wider text-ink-muted mb-1.5">
                              Afternoon &amp; Evening OPD
                            </div>
                            <div className="grid grid-cols-3 gap-1.5">
                              {afternoonEveningSlots.map((slot) => {
                                const isSelected = selectedSlot?.id === slot.id;
                                return (
                                  <button
                                    key={slot.id}
                                    type="button"
                                    onClick={() => setSelectedSlot(slot)}
                                    className={`py-2 px-2 rounded-lg text-xs font-semibold transition-all border text-center ${
                                      isSelected
                                        ? 'bg-accent text-white border-accent shadow-sm ring-2 ring-accent'
                                        : 'bg-white text-ink border-ink-border hover:border-accent hover:bg-canvas'
                                    }`}
                                  >
                                    {slot.start_time}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Step 3: Direct Patient Information Form */}
                  <div className="pt-4 border-t border-ink-divider space-y-3.5">
                    <div className="text-xs font-bold text-ink">
                      3. Patient Information
                    </div>

                    {/* Patient Full Name */}
                    <div>
                      <label className="block text-[11px] font-semibold text-ink-icon mb-1">
                        Patient Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Rahul Sharma"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl border border-ink-border bg-white text-xs sm:text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
                      />
                    </div>

                    {/* Mobile Phone */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-semibold text-ink-icon">
                          Mobile Number *
                        </label>
                        {isLookingUpPhone && (
                          <span className="text-[10px] text-accent animate-pulse">
                            Checking records...
                          </span>
                        )}
                        {existingPatient && (
                          <span className="text-[10px] font-semibold text-status-successInk">
                            Existing Patient Identified
                          </span>
                        )}
                      </div>
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={handlePhoneChange}
                        placeholder="+91 98765 43210"
                        className="w-full h-10 px-3 rounded-xl border border-ink-border bg-white text-xs sm:text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
                      />
                    </div>

                    {/* Chief Complaint / Reason */}
                    <div>
                      <label className="block text-[11px] font-semibold text-ink-icon mb-1">
                        Reason for Visit / Chief Complaint *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Chest discomfort, routine checkup"
                        value={chiefComplaint}
                        onChange={(e) => setChiefComplaint(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl border border-ink-border bg-white text-xs sm:text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
                      />

                      {/* Quick complaint suggestions */}
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {['Routine Checkup', 'Follow-up', 'Second Opinion', 'Acute Symptoms'].map((sug) => (
                          <button
                            key={sug}
                            type="button"
                            onClick={() => setChiefComplaint(sug)}
                            className="px-2 py-0.5 rounded text-[10px] bg-canvas-subtle text-ink-icon hover:bg-ink-divider"
                          >
                            {sug}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Confirm Button */}
                    <div className="pt-2">
                      <button
                        type="submit"
                        disabled={isSubmitting || !selectedSlot}
                        className={`w-full h-12 rounded-xl text-sm font-bold transition-all flex items-center justify-center gap-2 ${
                          !selectedSlot
                            ? 'bg-accent text-white cursor-not-allowed'
                            : isSubmitting
                            ? 'bg-accent text-white cursor-wait'
                            : 'bg-accent text-white hover:bg-accent-hover shadow-subtle'
                        }`}
                      >
                        {isSubmitting ? (
                          <>
                            <RefreshCw className="w-4 h-4 animate-spin text-white" />
                            <span>Confirming Appointment...</span>
                          </>
                        ) : selectedSlot ? (
                          <>
                            <span>Confirm In-Person Appointment</span>
                            <ChevronRight className="w-4 h-4 text-accent" />
                          </>
                        ) : (
                          <span>Select a time slot to continue</span>
                        )}
                      </button>
                      <p className="text-[11px] text-center text-ink-muted mt-2">
                        No payment required now &bull; Pay ₹{currentFee} at hospital reception
                      </p>
                    </div>

                  </div>
                </form>
              )}

              {/* Trust Footnote */}
              <div className="mt-5 pt-4 border-t border-ink-divider text-[11px] text-ink-muted space-y-1">
                <div className="flex items-center gap-1.5 text-status-successInk">
                  <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>Instant SMS &amp; WhatsApp appointment confirmation</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-accent flex-shrink-0" />
                  <span>Direct booking into hospital live outpatient schedule</span>
                </div>
              </div>

            </div>
          </div>

        </div>
      </div>
    </div>
  );
};
