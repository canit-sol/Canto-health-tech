import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ShieldCheck,
} from 'lucide-react';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { useRouter } from '../../lib/router';
import { DSButton, DSInput, DSSelect, DSTextarea } from '../design-system';

const COMMON_SPECIALITIES = [
  'General Medicine',
  'Cardiology',
  'Orthopaedics',
  'Pediatrics',
  'Obstetrics & Gynaecology',
  'Neurology',
  'Dermatology',
  'ENT',
  'Ophthalmology',
  'Gastroenterology',
  'General Surgery',
  'Dental Care',
  'Pulmonology',
  'Urology',
  'Psychiatry',
  'Radiology',
];

const BRANCH_OPTIONS = [
  { value: '', label: 'Select number of branches (optional)' },
  { value: '1', label: '1 branch' },
  { value: '2-3', label: '2–3 branches' },
  { value: '4-10', label: '4–10 branches' },
  { value: '10+', label: 'More than 10 branches' },
];

const DOCTOR_COUNT_OPTIONS = [
  { value: '', label: 'Select approximate count (optional)' },
  { value: '1-5', label: '1–5 doctors' },
  { value: '6-15', label: '6–15 doctors' },
  { value: '16-50', label: '16–50 doctors' },
  { value: '50+', label: 'More than 50 doctors' },
];

const MANAGEMENT_OPTIONS = [
  { value: 'phone_calls', label: 'Phone calls' },
  { value: 'walk_ins', label: 'Walk-ins' },
  { value: 'existing_software', label: 'Existing software' },
  { value: 'website', label: 'Website' },
  { value: 'other', label: 'Other' },
];

const REMINDER_OPTIONS = [
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'sms', label: 'SMS' },
  { value: 'email', label: 'Email' },
];

const STEPS = [
  { title: 'Hospital Details', subtitle: 'Who should our team reach out to?' },
  { title: 'Hospital Setup', subtitle: 'A quick snapshot of your branches and doctors.' },
  { title: 'Appointment Management', subtitle: 'How patients book and get reminded.' },
  { title: 'Doctor Management', subtitle: 'How your clinicians prefer to work.' },
  { title: 'Additional Requirements', subtitle: 'Existing systems and anything specific.' },
  { title: 'Final Step', subtitle: 'Review anything else and submit.' },
];

function generateKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const YesNoToggle: React.FC<{
  label: string;
  helper?: string;
  value: boolean;
  onChange: (val: boolean) => void;
}> = ({ label, helper, value, onChange }) => (
  <div className="space-y-2">
    <div>
      <p className="text-sm font-medium text-ink">{label}</p>
      {helper && <p className="text-xs text-ink-muted mt-0.5">{helper}</p>}
    </div>
    <div className="grid grid-cols-2 gap-2.5 max-w-[260px]" role="radiogroup" aria-label={label}>
      {[
        { val: true, text: 'Yes' },
        { val: false, text: 'No' },
      ].map((opt) => {
        const active = value === opt.val;
        return (
          <button
            key={opt.text}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.val)}
            className={`px-4 py-2.5 rounded-xl border text-sm font-medium transition-all ${
              active
                ? 'bg-accent text-white border-accent shadow-subtle'
                : 'bg-white text-ink-body border-ink-divider hover:border-accent/40'
            }`}
          >
            {opt.text}
          </button>
        );
      })}
    </div>
  </div>
);

export const HospitalRequirementsQuestionnaire: React.FC = () => {
  const { queryParams } = useRouter();
  const linkedHospitalSlug = (queryParams.get('hospital') || '').trim().toLowerCase();

  const [step, setStep] = useState(0);
  const [submissionKey] = useState(() => generateKey());

  // 1. Hospital Details
  const [hospitalName, setHospitalName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [designation, setDesignation] = useState('');
  const [officialEmail, setOfficialEmail] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');

  // 2. Hospital Setup
  const [branchCount, setBranchCount] = useState('');
  const [specialities, setSpecialities] = useState<string[]>([]);
  const [otherSpeciality, setOtherSpeciality] = useState('');
  const [doctorCount, setDoctorCount] = useState('');
  const [doctorsAcrossBranches, setDoctorsAcrossBranches] = useState(false);

  // 3. Appointment Management
  const [currentManagement, setCurrentManagement] = useState<string[]>([]);
  const [wantsOnlineBooking, setWantsOnlineBooking] = useState(true);
  const [wantsRescheduleCancel, setWantsRescheduleCancel] = useState(true);
  const [reminderChannels, setReminderChannels] = useState<string[]>(['whatsapp']);

  // 4. Doctor Management
  const [doctorsManageSchedules, setDoctorsManageSchedules] = useState(true);
  const [wantsDoctorProfiles, setWantsDoctorProfiles] = useState(true);
  const [doctorsAccessAppointments, setDoctorsAccessAppointments] = useState(true);

  // 5. Additional Requirements
  const [usesHis, setUsesHis] = useState(false);
  const [wantsHisIntegration, setWantsHisIntegration] = useState<'yes' | 'no' | 'not_sure' | ''>('');
  const [specificRequirements, setSpecificRequirements] = useState('');

  // 6. Final Step
  const [additionalNotes, setAdditionalNotes] = useState('');

  // UX state
  const [errorMsg, setErrorMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedRefId, setSubmittedRefId] = useState<string | null>(null);

  const progressPct = useMemo(
    () => Math.round(((step + 1) / STEPS.length) * 100),
    [step]
  );

  const toggleItem = (list: string[], item: string, setter: (next: string[]) => void) => {
    setter(list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  };

  const addOtherSpeciality = () => {
    const cleaned = otherSpeciality.trim();
    if (!cleaned) return;
    if (!specialities.some((s) => s.toLowerCase() === cleaned.toLowerCase())) {
      setSpecialities((prev) => [...prev, cleaned]);
    }
    setOtherSpeciality('');
  };

  const validateStep1 = (): string | null => {
    if (hospitalName.trim().length < 2) return 'Please enter your hospital name.';
    if (contactPerson.trim().length < 2) return 'Please enter the primary contact person.';
    const email = officialEmail.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return 'Please enter a valid official email address.';
    const digits = contactNumber.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
    if (!/^[6-9]\d{9}$/.test(digits)) return 'Please enter a valid 10-digit Indian mobile number.';
    if (city.trim().length < 2) return 'Please enter your city.';
    if (stateName.trim().length < 2) return 'Please enter your state.';
    return null;
  };

  const handleNext = () => {
    setErrorMsg('');
    if (step === 0) {
      const err = validateStep1();
      if (err) {
        setErrorMsg(err);
        return;
      }
    }
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBack = () => {
    setErrorMsg('');
    setStep((s) => Math.max(0, s - 1));
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const err = validateStep1();
    if (err) {
      setStep(0);
      setErrorMsg(err);
      return;
    }

    const pendingSpec = otherSpeciality.trim();
    const finalSpecialities =
      pendingSpec && !specialities.some((s) => s.toLowerCase() === pendingSpec.toLowerCase())
        ? [...specialities, pendingSpec]
        : specialities;

    setIsSubmitting(true);
    try {
      const res = await fetch(apiUrl('/api/requirements/submit'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hospital_slug: linkedHospitalSlug || undefined,
          submission_key: submissionKey,
          hospital_name: hospitalName.trim(),
          contact_person: contactPerson.trim(),
          designation: designation.trim() || undefined,
          official_email: officialEmail.trim().toLowerCase(),
          contact_number: contactNumber.trim(),
          city: city.trim(),
          state: stateName.trim(),
          branch_count: branchCount || undefined,
          specialities: finalSpecialities,
          doctor_count: doctorCount || undefined,
          doctors_across_branches: doctorsAcrossBranches,
          current_management: currentManagement,
          wants_online_booking: wantsOnlineBooking,
          wants_reschedule_cancel: wantsRescheduleCancel,
          reminder_channels: reminderChannels,
          doctors_manage_schedules: doctorsManageSchedules,
          wants_doctor_profiles: wantsDoctorProfiles,
          doctors_access_appointments: doctorsAccessAppointments,
          uses_his: usesHis,
          wants_his_integration: usesHis && wantsHisIntegration ? wantsHisIntegration : undefined,
          specific_requirements: specificRequirements.trim() || undefined,
          additional_notes: additionalNotes.trim() || undefined,
        }),
      });
      if (!res.ok) {
        const apiErr = await extractApiError(
          res,
          'Could not submit your questionnaire right now. Please try again.'
        );
        setErrorMsg(apiErr.message);
        return;
      }
      const data = await res.json();
      setSubmittedRefId(data.reference_id || 'SUBMITTED');
    } catch {
      setErrorMsg('Unable to connect to CANTO right now. Please check your internet and try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (submittedRefId) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center px-4 py-12 font-sans text-ink">
        <main className="w-full max-w-[540px] bg-white border border-ink-divider rounded-[20px] shadow-card p-8 sm:p-10 text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-status-successBg border border-status-successBorder text-status-successInk flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-7 h-7" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl sm:text-[28px] font-semibold tracking-[-0.02em] text-ink">
              Thank you, {contactPerson.trim() || 'team'}!
            </h1>
            <p className="text-sm sm:text-[15px] text-ink-muted leading-relaxed">
              We&apos;ve received the requirements for <strong className="text-ink font-semibold">{hospitalName.trim()}</strong>. Our onboarding team will review your answers and reach out shortly to tailor CANTO for your hospital.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-canvas border border-ink-divider text-xs font-medium text-ink-muted">
            <span>Reference ID:</span>
            <span className="font-semibold text-ink tabular-nums">{submittedRefId}</span>
          </div>
          <p className="text-xs text-ink-muted pt-2">
            This form only collects your requirements — no account or hospital profile has been created yet.
          </p>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas font-sans text-ink flex flex-col">
      {/* Minimal Header */}
      <header className="bg-white border-b border-ink-divider/80">
        <div className="max-w-[760px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/canto-logo.png"
              alt="CANTO Health Tech"
              className="h-8 w-auto object-contain"
            />
          </div>
          <div className="flex items-center gap-1.5 text-xs font-medium text-ink-muted shrink-0">
            <Clock className="w-3.5 h-3.5 text-clinical" aria-hidden="true" />
            <span>3–5 mins</span>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 w-full max-w-[760px] mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="mb-6 sm:mb-8 space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-clinical-soft border border-clinical/20 text-xs font-semibold text-clinical">
            <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Hospital Requirements Questionnaire</span>
          </div>
          <h1 className="text-2xl sm:text-[32px] font-semibold tracking-[-0.02em] leading-tight text-ink">
            Help us tailor CANTO for your hospital
          </h1>
          <p className="text-sm sm:text-[15px] text-ink-muted">
            A few quick questions so we can understand your workflow before onboarding.
          </p>
        </div>

        {/* Progress Bar */}
        <div className="mb-6 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium">
            <span className="text-ink">
              Step {step + 1} of {STEPS.length} — <span className="text-ink-muted">{STEPS[step].title}</span>
            </span>
            <span className="text-clinical font-semibold tabular-nums">{progressPct}%</span>
          </div>
          <div className="h-2 w-full bg-ink-divider/70 rounded-full overflow-hidden">
            <div
              className="h-full bg-accent rounded-full transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Form Card */}
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-ink-divider rounded-[20px] shadow-card p-6 sm:p-8 space-y-6"
        >
          <div className="space-y-1 pb-4 border-b border-ink-divider/80">
            <h2 className="text-lg sm:text-xl font-semibold text-ink">{STEPS[step].title}</h2>
            <p className="text-sm text-ink-muted">{STEPS[step].subtitle}</p>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3.5 rounded-xl bg-status-dangerBg border border-status-dangerBorder text-sm text-status-dangerInk"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* STEP 1: Hospital Details */}
          {step === 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <DSInput
                  id="req-hospital-name"
                  label="Hospital name"
                  required
                  value={hospitalName}
                  onChange={(e) => setHospitalName(e.target.value)}
                  placeholder="e.g. City Care Hospital"
                />
              </div>
              <DSInput
                id="req-contact-person"
                label="Primary contact person"
                required
                value={contactPerson}
                onChange={(e) => setContactPerson(e.target.value)}
                placeholder="Full name"
                autoComplete="name"
              />
              <DSInput
                id="req-designation"
                label="Designation"
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                placeholder="e.g. Hospital Administrator (optional)"
              />
              <DSInput
                id="req-email"
                label="Official email"
                type="email"
                required
                value={officialEmail}
                onChange={(e) => setOfficialEmail(e.target.value)}
                placeholder="admin@hospital.com"
                autoComplete="email"
              />
              <DSInput
                id="req-phone"
                label="Contact number"
                type="tel"
                inputMode="numeric"
                required
                maxLength={14}
                value={contactNumber}
                onChange={(e) => setContactNumber(e.target.value.replace(/[^\d+\s-]/g, ''))}
                placeholder="10-digit mobile number"
                autoComplete="tel"
              />
              <DSInput
                id="req-city"
                label="City"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. Chennai"
              />
              <DSInput
                id="req-state"
                label="State"
                required
                value={stateName}
                onChange={(e) => setStateName(e.target.value)}
                placeholder="e.g. Tamil Nadu"
              />
            </div>
          )}

          {/* STEP 2: Hospital Setup */}
          {step === 1 && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <DSSelect
                  id="req-branches"
                  label="How many branches do you operate?"
                  value={branchCount}
                  onChange={(e) => setBranchCount(e.target.value)}
                >
                  {BRANCH_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </DSSelect>
                <DSSelect
                  id="req-doctors"
                  label="Approximately how many doctors work with your hospital?"
                  value={doctorCount}
                  onChange={(e) => setDoctorCount(e.target.value)}
                >
                  {DOCTOR_COUNT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </DSSelect>
              </div>

              <div className="space-y-2.5">
                <p className="text-sm font-medium text-ink">
                  Which specialities do you offer? <span className="text-xs font-normal text-ink-muted">(optional)</span>
                </p>
                <div className="flex flex-wrap gap-2">
                  {COMMON_SPECIALITIES.map((spec) => {
                    const selected = specialities.includes(spec);
                    return (
                      <button
                        key={spec}
                        type="button"
                        onClick={() => toggleItem(specialities, spec, setSpecialities)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs sm:text-sm font-medium border transition-colors ${
                          selected
                            ? 'bg-accent text-white border-accent'
                            : 'bg-white text-ink-body border-ink-divider hover:border-clinical/50'
                        }`}
                      >
                        {selected && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                        <span>{spec}</span>
                      </button>
                    );
                  })}
                  {specialities
                    .filter((s) => !COMMON_SPECIALITIES.includes(s))
                    .map((custom) => (
                      <button
                        key={custom}
                        type="button"
                        onClick={() => toggleItem(specialities, custom, setSpecialities)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs sm:text-sm font-medium border bg-accent text-white border-accent"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{custom}</span>
                      </button>
                    ))}
                </div>
                <div className="flex gap-2 max-w-sm pt-1">
                  <DSInput
                    id="req-other-spec"
                    label=""
                    value={otherSpeciality}
                    onChange={(e) => setOtherSpeciality(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addOtherSpeciality();
                      }
                    }}
                    placeholder="Add another speciality..."
                  />
                  <DSButton type="button" variant="secondary" size="md" onClick={addOtherSpeciality}>
                    Add
                  </DSButton>
                </div>
              </div>

              <YesNoToggle
                label="Do doctors work across multiple branches?"
                value={doctorsAcrossBranches}
                onChange={setDoctorsAcrossBranches}
              />
            </div>
          )}

          {/* STEP 3: Appointment Management */}
          {step === 2 && (
            <div className="space-y-6">
              <div className="space-y-2.5">
                <p className="text-sm font-medium text-ink">
                  How are appointments currently managed? <span className="text-xs font-normal text-ink-muted">(select all that apply)</span>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {MANAGEMENT_OPTIONS.map((opt) => {
                    const checked = currentManagement.includes(opt.value);
                    return (
                      <label
                        key={opt.value}
                        className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border text-sm font-medium cursor-pointer transition-colors ${
                          checked
                            ? 'bg-accent-soft border-accent/40 text-accent'
                            : 'bg-white border-ink-divider text-ink-body hover:bg-canvas'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            toggleItem(currentManagement, opt.value, setCurrentManagement)
                          }
                          className="w-4 h-4 rounded accent-accent"
                        />
                        <span>{opt.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <YesNoToggle
                label="Do you want patients to book appointments online?"
                value={wantsOnlineBooking}
                onChange={setWantsOnlineBooking}
              />

              <YesNoToggle
                label="Do you require appointment cancellation and rescheduling?"
                value={wantsRescheduleCancel}
                onChange={setWantsRescheduleCancel}
              />

              <div className="space-y-2.5">
                <p className="text-sm font-medium text-ink">
                  Do you need appointment reminders? <span className="text-xs font-normal text-ink-muted">(optional)</span>
                </p>
                <div className="flex flex-wrap gap-2.5">
                  {REMINDER_OPTIONS.map((opt) => {
                    const checked = reminderChannels.includes(opt.value);
                    return (
                      <label
                        key={opt.value}
                        className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-sm font-medium cursor-pointer transition-colors ${
                          checked
                            ? 'bg-clinical-soft border-clinical/40 text-clinical'
                            : 'bg-white border-ink-divider text-ink-body hover:bg-canvas'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            toggleItem(reminderChannels, opt.value, setReminderChannels)
                          }
                          className="w-4 h-4 rounded accent-accent"
                        />
                        <span>{opt.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: Doctor Management */}
          {step === 3 && (
            <div className="space-y-6">
              <YesNoToggle
                label="Do you want doctors to manage their own schedules?"
                helper="Doctors can update their timings, breaks, and consultation fees directly."
                value={doctorsManageSchedules}
                onChange={setDoctorsManageSchedules}
              />
              <YesNoToggle
                label="Do you require individual doctor profiles?"
                helper="Public pages with photo, qualifications, specialities, and direct booking."
                value={wantsDoctorProfiles}
                onChange={setWantsDoctorProfiles}
              />
              <YesNoToggle
                label="Do doctors need access to patient appointment information?"
                helper="Lets doctors view their daily queue and upcoming appointments."
                value={doctorsAccessAppointments}
                onChange={setDoctorsAccessAppointments}
              />
            </div>
          )}

          {/* STEP 5: Additional Requirements */}
          {step === 4 && (
            <div className="space-y-6">
              <YesNoToggle
                label="Do you currently use a Hospital Information System (HIS)?"
                value={usesHis}
                onChange={(val) => {
                  setUsesHis(val);
                  if (!val) setWantsHisIntegration('');
                }}
              />

              {usesHis && (
                <div className="space-y-2 p-4 rounded-xl bg-canvas border border-ink-divider">
                  <p className="text-sm font-medium text-ink">
                    Would you like to integrate CANTO with your existing system?
                  </p>
                  <div className="flex flex-wrap gap-2.5">
                    {[
                      { value: 'yes' as const, label: 'Yes' },
                      { value: 'no' as const, label: 'No' },
                      { value: 'not_sure' as const, label: 'Not sure' },
                    ].map((opt) => {
                      const active = wantsHisIntegration === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setWantsHisIntegration(opt.value)}
                          className={`px-4 py-2 rounded-xl border text-sm font-medium transition-colors ${
                            active
                              ? 'bg-accent text-white border-accent'
                              : 'bg-white text-ink-body border-ink-divider hover:border-accent/40'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <DSTextarea
                  id="req-specific"
                  label="Any specific requirements or challenges you would like us to know about? (optional)"
                  rows={4}
                  maxLength={1000}
                  value={specificRequirements}
                  onChange={(e) => setSpecificRequirements(e.target.value)}
                  placeholder="For example: peak-hour queue delays, multi-location doctors, custom reporting..."
                />
                <p className="text-xs text-ink-muted text-right mt-1">
                  {specificRequirements.length}/1000
                </p>
              </div>
            </div>
          )}

          {/* STEP 6: Final Step */}
          {step === 5 && (
            <div className="space-y-5">
              <div className="p-4 rounded-xl bg-canvas border border-ink-divider space-y-2 text-sm">
                <p className="font-semibold text-ink">Quick Summary</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 text-ink-muted">
                  <p>
                    <span className="text-ink font-medium">Hospital:</span> {hospitalName || '—'}
                  </p>
                  <p>
                    <span className="text-ink font-medium">Contact:</span> {contactPerson || '—'}
                  </p>
                  <p>
                    <span className="text-ink font-medium">Email:</span> {officialEmail || '—'}
                  </p>
                  <p>
                    <span className="text-ink font-medium">Location:</span>{' '}
                    {[city, stateName].filter(Boolean).join(', ') || '—'}
                  </p>
                  {branchCount && (
                    <p>
                      <span className="text-ink font-medium">Branches:</span> {branchCount}
                    </p>
                  )}
                  {doctorCount && (
                    <p>
                      <span className="text-ink font-medium">Doctors:</span> {doctorCount}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <DSTextarea
                  id="req-notes"
                  label="Anything else you'd like to share? (optional)"
                  rows={4}
                  maxLength={1000}
                  value={additionalNotes}
                  onChange={(e) => setAdditionalNotes(e.target.value)}
                  placeholder="Preferred go-live timeline, special workflows, or questions for our team..."
                />
                <p className="text-xs text-ink-muted text-right mt-1">
                  {additionalNotes.length}/1000
                </p>
              </div>

              <div className="flex items-start gap-2.5 text-xs text-ink-muted">
                <ShieldCheck className="w-4 h-4 text-clinical shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Your details are shared only with the CANTO onboarding team. Submitting does not automatically create an account.
                </span>
              </div>
            </div>
          )}

          {/* Footer Navigation */}
          <div className="pt-4 border-t border-ink-divider/80 flex items-center justify-between gap-3">
            {step > 0 ? (
              <DSButton
                type="button"
                variant="secondary"
                size="md"
                onClick={handleBack}
                disabled={isSubmitting}
                icon={<ArrowLeft className="w-4 h-4" />}
              >
                Back
              </DSButton>
            ) : (
              <span />
            )}

            {step < STEPS.length - 1 ? (
              <DSButton
                type="button"
                variant="primary"
                size="md"
                onClick={handleNext}
                icon={<ArrowRight className="w-4 h-4" />}
              >
                Continue
              </DSButton>
            ) : (
              <DSButton
                type="submit"
                variant="primary"
                size="md"
                isLoading={isSubmitting}
                icon={<CheckCircle2 className="w-4 h-4" />}
              >
                {isSubmitting ? 'Submitting...' : 'Submit Questionnaire'}
              </DSButton>
            )}
          </div>
        </form>
      </main>
    </div>
  );
};
