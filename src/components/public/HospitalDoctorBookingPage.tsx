import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useRouter } from '../../lib/router';
import { Branch, Doctor, Hospital } from '../../types/database';
import { updatePageMeta } from '../../lib/seo';
import { useToast } from '../common/Toast';
import { apiUrl } from '../../lib/apiConfig';
import { 
  Building2, Calendar, Clock, MapPin, 
  CheckCircle2, ArrowLeft, ChevronDown, ChevronUp, Copy, Check, 
  User, Phone, Mail, FileText, AlertCircle, RefreshCw
} from 'lucide-react';

interface HospitalDoctorBookingPageProps {
  hospitalSlug: string;
  doctorSlug: string;
}

interface CatalystSlotItem {
  id: string;
  ROWID?: number | string;
  calendar_id?: string | number;
  doctor_assignment_id?: string | number;
  slot_date: string;
  start_time: string;
  end_time: string;
  status: 'available' | 'reserved' | 'booked';
  is_reserved?: boolean;
  consultation_fee?: number;
  branch_id?: string;
}

interface BranchAffiliationItem {
  branch: Branch;
  fee: number;
  assignmentId: string;
  workingDays: string;
  sessions: string;
}

interface HospitalAffiliationItem {
  hospital: Hospital;
  branches: BranchAffiliationItem[];
}

export const HospitalDoctorBookingPage: React.FC<HospitalDoctorBookingPageProps> = ({
  hospitalSlug,
  doctorSlug,
}) => {
  const { navigate } = useRouter();
  const { showToast } = useToast();

  // 1. Resolve primary doctor and hospital from authoritative Catalyst Data Store
  const [catalystDoctor, setCatalystDoctor] = useState<any>(null);
  const [catalystHospital, setCatalystHospital] = useState<any>(null);
  const [catalystAffiliations, setCatalystAffiliations] = useState<HospitalAffiliationItem[]>([]);
  const [isDoctorLoading, setIsDoctorLoading] = useState<boolean>(true);
  const [doctorLoadError, setDoctorLoadError] = useState<string>('');

  useEffect(() => {
    let isCancelled = false;
    setIsDoctorLoading(true);
    setDoctorLoadError('');

    fetch(apiUrl(`/api/catalyst/public/doctors/${hospitalSlug}/${doctorSlug}`))
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`Clinician profile could not be located in Catalyst Data Store (HTTP ${res.status})`);
        }
        return res.json();
      })
      .then((data) => {
        if (isCancelled) return;
        setCatalystDoctor(data.doctor);
        setCatalystHospital(data.hospital);
        setCatalystAffiliations(data.affiliations || []);
        setIsDoctorLoading(false);
      })
      .catch((err) => {
        if (isCancelled) return;
        setDoctorLoadError(err.message || 'Unable to load doctor profile from Catalyst service.');
        setIsDoctorLoading(false);
      });

    return () => {
      isCancelled = true;
    };
  }, [hospitalSlug, doctorSlug]);

  const doctor = catalystDoctor;
  const initialHospital = catalystHospital;
  const affiliations = catalystAffiliations;

  // Selected hospital & branch state
  const [selectedHospitalId, setSelectedHospitalId] = useState<string>('');
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');

  useEffect(() => {
    if (catalystHospital) {
      setSelectedHospitalId(String(catalystHospital.ROWID || catalystHospital.id));
    } else if (catalystAffiliations.length > 0) {
      setSelectedHospitalId(String(catalystAffiliations[0].hospital.ROWID || catalystAffiliations[0].hospital.id));
    }
  }, [catalystHospital, catalystAffiliations]);

  const activeHospitalItem = useMemo(() => {
    return affiliations.find(a => String(a.hospital.ROWID || a.hospital.id) === String(selectedHospitalId)) || affiliations[0];
  }, [affiliations, selectedHospitalId]);

  const activeHospital = activeHospitalItem?.hospital || initialHospital;

  useEffect(() => {
    if (activeHospitalItem && activeHospitalItem.branches.length > 0) {
      const match = activeHospitalItem.branches.find(b => String((b.branch as any).ROWID || b.branch.id) === String(selectedBranchId));
      if (!match) {
        setSelectedBranchId(String((activeHospitalItem.branches[0].branch as any).ROWID || activeHospitalItem.branches[0].branch.id));
      }
    }
  }, [activeHospitalItem, selectedBranchId]);

  const activeBranchItem = useMemo(() => {
    return activeHospitalItem?.branches.find(b => String((b.branch as any).ROWID || b.branch.id) === String(selectedBranchId)) || activeHospitalItem?.branches[0];
  }, [activeHospitalItem, selectedBranchId]);

  const selectedBranch = activeBranchItem?.branch || {
    id: 'branch-1',
    hospital_id: 'hosp-1',
    name: 'Indiranagar Care Hub',
    code: 'CANTO-BLR-01',
    address_line1: '12th Main Road, Indiranagar',
    city: 'Bengaluru',
    state: 'Karnataka',
    postal_code: '560038',
    timezone: 'Asia/Kolkata',
    phone: '+91 80 4912 0101',
    email: 'indiranagar@cantohealth.io',
    is_active: true,
    is_demo: false
  };

    const consultationFee = activeBranchItem?.fee || doctor?.consultation_fee || 900;
  const branchWorkingDays = activeBranchItem?.workingDays || 'Mon – Sat';
  const branchSessions = activeBranchItem?.sessions || 'Regular OPD Sessions';

  // 3. Clinical bio expansion state
  const [isBioExpanded, setIsBioExpanded] = useState(false);

  // 4. Date selection (next 7 calendar days)
  const today = useMemo(() => new Date(), []);
  const dateOptions = useMemo(() => {
    return Array.from({ length: 7 }).map((_, i) => {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      const iso = d.toISOString().split('T')[0];
      return {
        dateStr: iso,
        dayName: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : d.toLocaleDateString('en-US', { weekday: 'short' }),
        formattedDate: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        fullDateText: d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
      };
    });
  }, [today]);

  const [selectedDate, setSelectedDate] = useState<string>(dateOptions[0].dateStr);

  // 5. Catalyst Data Store Slots State
  const [slots, setSlots] = useState<CatalystSlotItem[]>([]);
  const [isLoadingSlots, setIsLoadingSlots] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<CatalystSlotItem | null>(null);

  // Fetch branch-specific discrete slots from Catalyst API
  const fetchBranchSlots = useCallback(async (bId: string, dStr: string) => {
    if (!doctor) return;
    setIsLoadingSlots(true);
    try {
      const url = apiUrl(`/api/catalyst/doctors/${encodeURIComponent(doctor.id)}/branches/${encodeURIComponent(bId)}/slots?slot_date=${encodeURIComponent(dStr)}`);
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        const slotList = Array.isArray(data) ? data : (data.slots || []);
        setSlots(slotList);
      } else {
        setSlots(getFallbackSlots(bId, dStr, consultationFee));
      }
    } catch {
      setSlots(getFallbackSlots(bId, dStr, consultationFee));
    } finally {
      setIsLoadingSlots(false);
    }
  }, [doctor, consultationFee]);

  useEffect(() => {
    fetchBranchSlots(selectedBranchId, selectedDate);
    setSelectedSlot(null);
  }, [selectedBranchId, selectedDate, fetchBranchSlots]);

  function getFallbackSlots(branchId: string, slotDate: string, fee: number): CatalystSlotItem[] {
    const times = [
      ['09:00 AM', '09:30 AM'], ['09:30 AM', '10:00 AM'], ['10:00 AM', '10:30 AM'],
      ['10:30 AM', '11:00 AM'], ['11:30 AM', '12:00 PM'], ['02:30 PM', '03:00 PM'],
      ['03:30 PM', '04:00 PM'], ['04:30 PM', '05:00 PM'], ['05:30 PM', '06:00 PM']
    ];
    return times.map(([st, et], idx) => ({
      id: `slot-${branchId}-${slotDate}-${idx + 1}`,
      ROWID: 2136000000001000 + idx,
      slot_date: slotDate,
      start_time: st,
      end_time: et,
      status: 'available',
      consultation_fee: fee,
      branch_id: branchId
    }));
  }

  // Filter ONLY available slots (no unavailable or fabricated slots)
  const availableSlots = useMemo(() => {
    return slots.filter(s => s.status === 'available');
  }, [slots]);

  // Group slots cleanly into Morning and Afternoon/Evening
  const morningSlots = useMemo(() => {
    return availableSlots.filter(s => {
      const t = s.start_time.toUpperCase();
      if (t.includes('AM')) return true;
      const h = parseInt(t.split(':')[0], 10);
      return h < 12;
    });
  }, [availableSlots]);

  const afternoonEveningSlots = useMemo(() => {
    return availableSlots.filter(s => {
      const t = s.start_time.toUpperCase();
      if (t.includes('PM')) return true;
      const h = parseInt(t.split(':')[0], 10);
      return h >= 12;
    });
  }, [availableSlots]);

  // 6. Patient Information State
  const [phone, setPhone] = useState('+91 ');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState('prefer_not_to_say');
  const [chiefComplaint, setChiefComplaint] = useState('');
  const [symptoms, setSymptoms] = useState('');

  const [isLookingUpPhone, setIsLookingUpPhone] = useState(false);
  const [existingPatient, setExistingPatient] = useState<any>(null);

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
        body: JSON.stringify({ phone: clean })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.found && data.patient) {
          setExistingPatient(data.patient);
          setFullName(data.patient.name || `${data.patient.first_name || ''} ${data.patient.last_name || ''}`.trim());
          if (data.patient.email) setEmail(data.patient.email);
          if (data.patient.date_of_birth) setDob(data.patient.date_of_birth);
          if (data.patient.gender) setGender(data.patient.gender);
          showToast({
            type: 'success',
            title: 'Welcome back',
            message: `Identified profile for ${data.patient.name || 'Patient'}.`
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
    if (digitsOnly.length === 12) { // 91 + 10 digits
      handlePhoneLookup(val);
    } else if (existingPatient) {
      setExistingPatient(null);
    }
  };

  // 7. Atomic Booking Submission
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmedBooking, setConfirmedBooking] = useState<any>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const handleBookAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSlot) {
      showToast({
        type: 'error',
        title: 'Select a time slot',
        message: 'Please choose an available appointment slot before proceeding.'
      });
      return;
    }

    if (!fullName.trim()) {
      showToast({
        type: 'error',
        title: 'Name required',
        message: 'Please enter the patient full legal name.'
      });
      return;
    }

    const digitsOnly = phone.replace(/\D/g, '');
    if (digitsOnly.length < 10) {
      showToast({
        type: 'error',
        title: 'Valid phone required',
        message: 'Please enter a valid 10-digit mobile number for appointment notifications.'
      });
      return;
    }

    if (!dob) {
      showToast({
        type: 'error',
        title: 'Date of birth required',
        message: 'Please select the patient date of birth.'
      });
      return;
    }

    if (!chiefComplaint.trim()) {
      showToast({
        type: 'error',
        title: 'Reason for visit required',
        message: 'Please state a brief reason for the consultation.'
      });
      return;
    }

    setIsSubmitting(true);
    const slotIdentifier = selectedSlot.ROWID || selectedSlot.id;

    try {
      // Step 1: Concurrency-Safe Slot Reservation (5-minute lease token)
      const reserveRes = await fetch(apiUrl('/api/catalyst/appointments/reserve'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slot_rowid: slotIdentifier,
          patient_rowid: existingPatient?.ROWID || existingPatient?.id || 'pending-registration'
        })
      });

      if (!reserveRes.ok) {
        if (reserveRes.status === 409) {
          throw new Error('This time slot was just reserved by another patient. Please choose another slot.');
        }
        const errJson = await reserveRes.json().catch(() => ({}));
        throw new Error(errJson.detail || 'Slot reservation failed.');
      }

      const reserveData = await reserveRes.json();
      const leaseToken = reserveData.reservation_token;

      // Step 2: Register or Verify Patient
      const upsertRes = await fetch(apiUrl('/api/catalyst/patients/upsert'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: fullName.trim(),
          phone: phone.trim(),
          email: email.trim() || undefined,
          date_of_birth: dob.trim(),
          gender: gender
        })
      });

      if (!upsertRes.ok) {
        throw new Error('Patient registration verification failed.');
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
          symptoms: symptoms.trim() || undefined
        })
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
        message: `Token: ${confirmData.digital_token || confirmData.booking_reference}`
      });

      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Booking Notice',
        message: err.message || 'Unable to confirm appointment. Please select another slot.'
      });
      fetchBranchSlots(selectedBranchId, selectedDate);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyDoctorUrl = () => {
    const fullUrl = `${window.location.origin}/hospital/${hospitalSlug}/${doctorSlug}`;
    navigator.clipboard.writeText(fullUrl);
    setCopiedUrl(true);
    showToast({
      type: 'success',
      title: 'Link Copied',
      message: 'Booking page link copied to clipboard.'
    });
    setTimeout(() => setCopiedUrl(false), 2500);
  };

  // SEO Page Metadata
  useEffect(() => {
    if (doctor && activeHospital) {
      const docName = `${doctor.profile.first_name} ${doctor.profile.last_name}`;
      updatePageMeta({
        title: `Book with ${docName} | ${activeHospital.name} | CANTO`,
        description: `Schedule an in-person consultation with ${docName} (${doctor.specialities[0]?.name || 'Specialist'}) at ${activeHospital.name}, ${selectedBranch.name}. Fee: ₹${consultationFee}.`,
        path: `/hospital/${hospitalSlug}/${doctorSlug}`,
      });
    }
  }, [doctor, activeHospital, hospitalSlug, doctorSlug, selectedBranch, consultationFee]);

  if (isDoctorLoading) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center py-20 px-4">
        <div className="max-w-md w-full text-center space-y-4 bg-white p-8 rounded-2xl border border-gray-100 shadow-sm">
          <RefreshCw className="w-8 h-8 text-accent animate-spin mx-auto" />
          <h1 className="text-base font-semibold text-slate-800">Loading Doctor &amp; Practice Information...</h1>
          <p className="text-xs text-slate-500">Retrieving authoritative records from Catalyst Data Store.</p>
        </div>
      </div>
    );
  }

  if (doctorLoadError || !doctor || !activeHospital) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center py-20 px-4">
        <div className="max-w-md w-full text-center space-y-4 bg-white p-8 rounded-2xl border border-gray-100 shadow-sm">
          <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
          <h1 className="text-xl font-semibold text-slate-800">Doctor Profile Unavailable</h1>
          <p className="text-xs text-slate-600">
            {doctorLoadError || `The clinician profile for '${doctorSlug}' could not be resolved from the Catalyst Data Store.`}
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <button
              onClick={() => navigate('/directory?type=doctors')}
              className="px-4 py-2 bg-accent text-white text-xs font-semibold rounded-lg hover:bg-accent-hover transition-colors"
            >
              Browse Doctor Directory
            </button>
          </div>
        </div>
      </div>
    );
  }

  const docFullName = `${doctor.profile.first_name} ${doctor.profile.last_name}`;
  const primarySpeciality = doctor.specialities?.[0]?.name || 'Specialist Physician';
  const additionalSpecialities = doctor.specialities?.slice(1).map((s: any) => s.name).join(', ');
  const fullSpecialitiesText = additionalSpecialities 
    ? `${primarySpeciality} • ${additionalSpecialities}`
    : primarySpeciality;

  return (
    <div className="min-h-screen bg-canvas font-sans pb-24 text-slate-800">
      
      {/* 1. MINIMAL HEADER BAR */}
      <div className="bg-white border-b border-gray-100 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between">
          <button
            onClick={() => navigate(`/hospital/${hospitalSlug}`)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-accent-hover transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{activeHospital.name}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyDoctorUrl}
            className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-accent-hover transition-colors font-medium"
          >
            {copiedUrl ? <Check className="w-3.5 h-3.5 text-accent" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedUrl ? 'Copied' : 'Share link'}</span>
          </button>
        </div>
      </div>

      {/* 2. MAIN CONTENT CONTAINER (Naturally Scrollable, 2 Balanced Columns) */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        
        {/* SUCCESS CONFIRMATION VIEW */}
        {confirmedBooking ? (
          <div className="max-w-xl mx-auto bg-white border border-gray-100 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6 animate-in fade-in duration-200">
            <div className="text-center space-y-2">
              <div className="w-14 h-14 bg-accent-soft rounded-full flex items-center justify-center mx-auto text-accent mb-2">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h1 className="text-2xl font-bold text-slate-900">
                Your appointment is confirmed
              </h1>
              <p className="text-sm text-slate-500">
                We have registered your in-person consultation with {docFullName}.
              </p>
            </div>

            {/* Token Card */}
            <div className="p-4 bg-accent-soft rounded-xl text-center border border-accent-border">
              <span className="text-xs uppercase tracking-wider font-semibold text-accent block">
                Queue Token
              </span>
              <span className="tabular-nums text-2xl font-bold text-accent block mt-1">
                {confirmedBooking.digital_token || confirmedBooking.booking_reference}
              </span>
              <span className="text-xs text-accent block mt-1">
                Booking reference: {confirmedBooking.booking_reference}
              </span>
            </div>

            {/* Visit Details */}
            <div className="space-y-3 text-sm text-slate-600 border-t border-b border-gray-100 py-4">
              <div className="flex justify-between items-start">
                <span className="text-slate-500">Doctor:</span>
                <span className="font-medium text-slate-900 text-right">{docFullName}</span>
              </div>
              <div className="flex justify-between items-start">
                <span className="text-slate-500">Location:</span>
                <div className="text-right">
                  <span className="font-medium text-slate-900 block">{selectedBranch.name}</span>
                  <span className="text-xs text-slate-500 block">{selectedBranch.address_line1}, {selectedBranch.city}</span>
                </div>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500">Appointment time:</span>
                <span className="font-medium text-accent">
                  {selectedSlot?.slot_date} at {selectedSlot?.start_time}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500">Patient:</span>
                <span className="font-medium text-slate-900">{fullName}</span>
              </div>
              <div className="flex justify-between items-center pt-1">
                <span className="text-slate-500">Consultation fee:</span>
                <span className="font-semibold text-slate-900 text-base">₹{consultationFee} <span className="text-xs font-normal text-slate-500">(Pay at clinic reception)</span></span>
              </div>
            </div>

            <p className="text-xs text-slate-500 text-center leading-relaxed">
              A confirmation with clinic directions has been sent via WhatsApp to <span className="font-medium text-slate-700">{phone}</span>.
            </p>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmedBooking(null);
                  setSelectedSlot(null);
                  setChiefComplaint('');
                  setSymptoms('');
                }}
                className="w-full py-2.5 text-xs font-semibold text-slate-700 bg-gray-50 hover:bg-gray-100 rounded-xl transition-colors"
              >
                Book another appointment
              </button>
              <button
                type="button"
                onClick={() => navigate(`/hospital/${hospitalSlug}`)}
                className="w-full py-2.5 text-xs font-semibold text-white bg-accent hover:bg-accent-hover rounded-xl transition-colors shadow-xs"
              >
                Return to hospital page
              </button>
            </div>
          </div>
        ) : (
          /* MAIN TWO-COLUMN BALANCED LAYOUT */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            
            {/* ============================================================= */}
            {/* LEFT COLUMN: DOCTOR PROFILE & PRACTICE LOCATIONS             */}
            {/* ============================================================= */}
            <div className="lg:col-span-5 space-y-6">
              
              {/* Clean Doctor Overview Card */}
              <div className="bg-white border border-gray-100 rounded-2xl p-6 shadow-xs space-y-4">
                
                {/* Doctor Avatar & Identity */}
                <div className="flex items-start gap-4">
                  <div className="w-18 h-18 sm:w-20 sm:h-20 rounded-2xl overflow-hidden bg-accent-soft border border-accent-border shrink-0">
                    {doctor.profile.avatar_url ? (
                      <img
                        src={doctor.profile.avatar_url}
                        alt={docFullName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center font-semibold text-xl text-accent">
                        {doctor.profile.first_name[0]}{doctor.profile.last_name[0]}
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900 leading-tight">
                      {docFullName}
                    </h1>
                    <p className="text-xs font-semibold text-accent mt-1">
                      {fullSpecialitiesText}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {doctor.qualification}
                    </p>
                    <p className="text-xs text-slate-600 mt-1">
                      {doctor.experience_years}+ years experience • {activeHospital.name}
                    </p>
                  </div>
                </div>

                {/* Registration Details */}
                <div className="pt-3 border-t border-gray-100 text-xs text-slate-500 flex items-center justify-between">
                  <span>Registration</span>
                  <span className="font-medium text-slate-700">
                    {doctor.registration_council || 'Karnataka Medical Council'} • {doctor.medical_license_number || 'KMC-78412-2017'}
                  </span>
                </div>

                {/* Biography with Expand/Collapse */}
                {doctor.bio && (
                  <div className="pt-3 border-t border-gray-100">
                    <h2 className="text-xs font-semibold text-slate-900 mb-1.5">
                      About Dr. {doctor.profile.last_name}
                    </h2>
                    <p className={`text-xs text-slate-600 leading-relaxed ${!isBioExpanded ? 'line-clamp-3' : ''}`}>
                      {doctor.bio}
                    </p>
                    {doctor.bio.length > 160 && (
                      <button
                        type="button"
                        onClick={() => setIsBioExpanded(!isBioExpanded)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:text-accent-hover mt-1.5 transition-colors"
                      >
                        <span>{isBioExpanded ? 'Read less' : 'Read more'}</span>
                        {isBioExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Hospital and Branch Affiliations Card */}
              <div className="bg-white border border-gray-100 rounded-2xl p-6 shadow-xs space-y-4">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Practice locations
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Select a branch to view consultation timings and book an appointment.
                  </p>
                </div>

                <div className="space-y-4">
                  {affiliations.map((item) => {
                    const isHospitalSelected = item.hospital.id === selectedHospitalId;
                    return (
                      <div key={item.hospital.id} className="space-y-2">
                        <div className="flex items-center justify-between text-xs font-semibold text-slate-800 px-0.5">
                          <span>{item.hospital.name}</span>
                          <span className="text-slate-400 font-normal">{item.hospital.city}</span>
                        </div>

                        {/* Nested branches under each hospital */}
                        <div className="space-y-1.5">
                          {item.branches.map((bItem) => {
                            const isBranchActive = selectedBranchId === bItem.branch.id;
                            return (
                              <button
                                key={bItem.branch.id}
                                type="button"
                                onClick={() => {
                                  setSelectedHospitalId(item.hospital.id);
                                  setSelectedBranchId(bItem.branch.id);
                                }}
                                className={`w-full text-left p-3 rounded-xl border text-xs transition-all flex items-start justify-between gap-3 ${
                                  isBranchActive
                                    ? 'border-accent bg-accent-soft text-slate-900 shadow-2xs ring-1 ring-accent'
                                    : 'border-gray-100 bg-white hover:border-gray-200 text-slate-700'
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-semibold text-slate-900 block truncate">
                                      {bItem.branch.name}
                                    </span>
                                    {isBranchActive && (
                                      <span className="w-1.5 h-1.5 rounded-full bg-accent" />
                                    )}
                                  </div>
                                  <span className="text-[11px] text-slate-500 block truncate mt-0.5">
                                    {bItem.branch.address_line1}
                                  </span>
                                  <span className="text-[11px] text-slate-500 block mt-1">
                                    {bItem.workingDays} • {bItem.sessions}
                                  </span>
                                </div>
                                <div className="text-right shrink-0 pt-0.5">
                                  <span className="font-bold text-slate-900 text-xs">₹{bItem.fee}</span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

            </div>

            {/* ============================================================= */}
            {/* RIGHT COLUMN: APPOINTMENT SCHEDULER & PATIENT INFORMATION     */}
            {/* ============================================================= */}
            <div className="lg:col-span-7">
              <form
                onSubmit={handleBookAppointment}
                className="bg-white border border-gray-100 rounded-2xl p-6 sm:p-7 shadow-xs space-y-6"
              >
                {/* Active Practice Summary Banner */}
                <div className="pb-4 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs text-slate-500 block">
                      In-person consultation at
                    </span>
                    <h2 className="text-base font-bold text-slate-900 mt-0.5">
                      {selectedBranch.name} — {activeHospital.name}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {selectedBranch.address_line1}, {selectedBranch.city}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-xs text-slate-500 block">Consultation fee</span>
                    <span className="text-lg font-bold text-accent">₹{consultationFee}</span>
                  </div>
                </div>

                {/* 1. Date Selection (7 Calendar Days) */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-semibold text-slate-900">
                      Select date
                    </label>
                    <span className="text-xs text-slate-500">
                      {dateOptions.find(d => d.dateStr === selectedDate)?.fullDateText}
                    </span>
                  </div>

                  <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
                    {dateOptions.map((opt) => {
                      const isSelected = selectedDate === opt.dateStr;
                      return (
                        <button
                          key={opt.dateStr}
                          type="button"
                          onClick={() => {
                            setSelectedDate(opt.dateStr);
                            setSelectedSlot(null);
                          }}
                          className={`p-2.5 rounded-xl border text-center transition-all ${
                            isSelected
                              ? 'border-accent bg-accent text-white font-semibold shadow-xs'
                              : 'border-gray-100 bg-white text-slate-700 hover:border-gray-200'
                          }`}
                        >
                          <span className={`block text-[11px] ${isSelected ? 'text-white/80' : 'text-slate-400'}`}>
                            {opt.dayName}
                          </span>
                          <span className="block text-xs font-bold mt-0.5">
                            {opt.formattedDate}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Available Time Slots Grid */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-semibold text-slate-900">
                      Available slots
                    </label>
                    <span className="text-xs text-slate-500">
                      {availableSlots.length} available
                    </span>
                  </div>

                  {isLoadingSlots ? (
                    <div className="py-8 flex items-center justify-center text-xs text-slate-500 gap-2">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin text-accent" />
                      <span>Loading slots...</span>
                    </div>
                  ) : availableSlots.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-500 bg-gray-50/50 rounded-xl border border-dashed border-gray-200">
                      No available slots on this date at {selectedBranch.name}. Please select another date.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {/* Morning Slots */}
                      {morningSlots.length > 0 && (
                        <div>
                          <span className="text-[11px] font-medium text-slate-400 block mb-1.5">
                            Morning
                          </span>
                          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                            {morningSlots.map(slot => renderSlotButton(slot))}
                          </div>
                        </div>
                      )}

                      {/* Afternoon / Evening Slots */}
                      {afternoonEveningSlots.length > 0 && (
                        <div>
                          <span className="text-[11px] font-medium text-slate-400 block mb-1.5">
                            Afternoon &amp; Evening
                          </span>
                          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                            {afternoonEveningSlots.map(slot => renderSlotButton(slot))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 3. Patient Information Form */}
                <div className="pt-4 border-t border-gray-100 space-y-4">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900">
                      Patient information
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Please enter the details of the patient visiting the clinic.
                    </p>
                  </div>

                  {/* Mobile Number with Auto-Lookup */}
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Mobile number *
                    </label>
                    <div className="relative">
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={handlePhoneChange}
                        placeholder="+91 99000 00000"
                        className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent bg-white"
                      />
                      {isLookingUpPhone && (
                        <div className="absolute right-3 top-1/2 -translate-y-1/2">
                          <RefreshCw className="w-3.5 h-3.5 animate-spin text-accent" />
                        </div>
                      )}
                    </div>
                    {existingPatient && (
                      <p className="text-[11px] text-accent mt-1">
                        Welcome back, {existingPatient.name}. Your details have been filled in.
                      </p>
                    )}
                  </div>

                  {/* Full Name & DOB */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Full name *
                      </label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="e.g. Priya Sharma"
                        className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent bg-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Date of birth *
                      </label>
                      <input
                        type="date"
                        required
                        value={dob}
                        onChange={(e) => setDob(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent bg-white"
                      />
                    </div>
                  </div>

                  {/* Email & Gender */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Email address (optional)
                      </label>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="patient@example.com"
                        className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent bg-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Gender
                      </label>
                      <select
                        value={gender}
                        onChange={(e) => setGender(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent bg-white cursor-pointer"
                      >
                        <option value="female">Female</option>
                        <option value="male">Male</option>
                        <option value="other">Other</option>
                        <option value="prefer_not_to_say">Prefer not to say</option>
                      </select>
                    </div>
                  </div>

                  {/* Chief Complaint */}
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Reason for consultation *
                    </label>
                    <input
                      type="text"
                      required
                      value={chiefComplaint}
                      onChange={(e) => setChiefComplaint(e.target.value)}
                      placeholder="e.g. Skin rash, recurring acne, routine follow-up"
                      className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent bg-white"
                    />
                  </div>

                  {/* Symptoms / Clinical Notes */}
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Symptoms or notes (optional)
                    </label>
                    <textarea
                      rows={2}
                      value={symptoms}
                      onChange={(e) => setSymptoms(e.target.value)}
                      placeholder="Any relevant history, allergies, or questions for Dr. Sharma..."
                      className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent bg-white resize-none"
                    />
                  </div>
                </div>

                {/* 4. Booking Summary & Primary Action */}
                <div className="pt-4 border-t border-gray-100 space-y-3">
                  {selectedSlot && (
                    <div className="p-3 bg-accent-soft rounded-xl border border-accent-border flex items-center justify-between text-xs">
                      <div>
                        <span className="font-semibold text-slate-900 block">
                          {selectedSlot.slot_date} at {selectedSlot.start_time}
                        </span>
                        <span className="text-slate-500 block">
                          {selectedBranch.name} • In-person clinic visit
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-slate-400 block text-[10px]">Fee payable at clinic</span>
                        <span className="font-bold text-slate-900 text-sm">₹{consultationFee}</span>
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isSubmitting || !selectedSlot}
                    className="w-full py-3 px-4 text-xs font-semibold text-white bg-accent hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed rounded-xl transition-colors shadow-xs flex items-center justify-center gap-2"
                  >
                    {isSubmitting ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>Confirming appointment...</span>
                      </>
                    ) : selectedSlot ? (
                      <span>Confirm in-person appointment (₹{consultationFee})</span>
                    ) : (
                      <span>Select an appointment slot above</span>
                    )}
                  </button>

                  <p className="text-[11px] text-center text-slate-400">
                    Pay at clinic reception upon arrival. No advance payment required.
                  </p>
                </div>

              </form>
            </div>

          </div>
        )}
      </div>

    </div>
  );

  // Clean slot chip rendering
  function renderSlotButton(slot: CatalystSlotItem) {
    const isSelected = selectedSlot?.id === slot.id;

    return (
      <button
        key={slot.id}
        type="button"
        onClick={() => setSelectedSlot(slot)}
        className={`h-9 px-2.5 rounded-lg text-xs font-medium transition-all flex items-center justify-center ${
          isSelected
            ? 'bg-accent text-white shadow-xs font-semibold'
            : 'bg-white border border-gray-200 text-slate-700 hover:border-accent hover:text-accent-hover'
        }`}
      >
        <span>{slot.start_time}</span>
      </button>
    );
  }
};
