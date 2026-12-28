import React, { useState, useEffect, useCallback } from 'react';
import { 
  Users, CheckCircle2, Clock, Calendar, Stethoscope, 
  FileText, Play, Check, X, AlertCircle, Sparkles, Plus, Settings, Lock,
  ExternalLink, Globe, Share2, ShieldCheck, Building2, ChevronRight, RefreshCw
} from 'lucide-react';
import { Doctor, Appointment } from '../../types/database';
import { generateDoctorSlug } from '../../lib/supabaseClient';
import { useRouter } from '../../lib/router';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Drawer } from '../common/Drawer';
import { useToast } from '../common/Toast';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { DoctorProfileEditor } from './DoctorProfileEditor';
import { DSEmptyState, DSSkeletonCard } from '../design-system';
import { DayWiseScheduleEditor } from '../schedule/DayWiseScheduleEditor';
import {
  buildDayWiseScheduleFromRules,
  DayScheduleConfig,
  validateDayWiseSchedule,
} from '../../lib/scheduleUtils';

interface DoctorDashboardProps {
  doctor?: Doctor | null;
  appointments: Appointment[];
  activeSubTab?: 'queue' | 'schedule' | 'calendar' | 'profile';
  allDoctors?: Doctor[];
  onSwitchDoctor?: (doctorId: string) => void;
  onAppointmentsUpdated?: () => void;
}

interface CatalystBranch {
  id: string;
  assignment_id?: string;
  name: string;
  fee: number;
  hospitalName: string;
  hospitalSlug?: string;
  city?: string;
  address?: string;
  designation?: string;
  working_days?: string[];
  schedule?: { day: string; morning?: string; afternoon?: string; evening?: string; isOff?: boolean }[];
}

const ALL_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const DoctorDashboard: React.FC<DoctorDashboardProps> = ({
  doctor = null,
  appointments = [],
  activeSubTab = 'queue',
  allDoctors = [],
  onSwitchDoctor,
  onAppointmentsUpdated,
}) => {
  const { queryParams, navigate } = useRouter();
  const { showToast } = useToast();
  const [subTab, setSubTab] = useState<'queue' | 'schedule' | 'calendar' | 'profile'>(activeSubTab);
  const [showWelcomeBanner, setShowWelcomeBanner] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      new URLSearchParams(window.location.search).get('welcome') === '1' ||
      sessionStorage.getItem('canto_first_login_welcome') === '1'
    );
  });

  useEffect(() => {
    if (queryParams.get('welcome') === '1') {
      setShowWelcomeBanner(true);
    }
  }, [queryParams]);

  useEffect(() => {
    setSubTab(activeSubTab);
  }, [activeSubTab]);

  // SOAP modal state
  const [soapAppt, setSoapAppt] = useState<Appointment | null>(null);
  const [subjective, setSubjective] = useState('');
  const [objective, setObjective] = useState('');
  const [assessment, setAssessment] = useState('');
  const [plan, setPlan] = useState('');
  const [isSavingSoap, setIsSavingSoap] = useState(false);

  // 1. Authoritative Branch & Practice State from Backend
  const [branches, setBranches] = useState<CatalystBranch[]>([]);
  const [isLoadingBranches, setIsLoadingBranches] = useState(true);
  const [branchesError, setBranchesError] = useState<string>('');
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');

  // Branch Schedule Form State
  const [branchFee, setBranchFee] = useState<string>(
    doctor?.consultation_fee != null ? String(doctor.consultation_fee) : ''
  );
  const [dayWiseDays, setDayWiseDays] = useState<DayScheduleConfig[]>(() =>
    buildDayWiseScheduleFromRules([], 20)
  );
  const [slotDuration, setSlotDuration] = useState<number>(20);
  const [scheduleConflictWarning, setScheduleConflictWarning] = useState<{
    message: string;
    conflicts: any[];
  } | null>(null);
  const [isGeneratingSlots, setIsGeneratingSlots] = useState(false);

  // Fetch doctor branches safely
  const fetchDoctorBranches = useCallback(async () => {
    if (!doctor?.id) {
      setBranches([]);
      setIsLoadingBranches(false);
      return;
    }
    setIsLoadingBranches(true);
    setBranchesError('');
    try {
      const rawSession = typeof window !== 'undefined' ? sessionStorage.getItem('canto_doctor_session') : null;
      const docToken = rawSession ? JSON.parse(rawSession)?.token : null;
      const sqlAssignments: any[] = Array.isArray((doctor as any).assignments) ? (doctor as any).assignments : [];

      if (docToken && sqlAssignments.length > 0) {
        const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const mappedBranches: CatalystBranch[] = await Promise.all(
          sqlAssignments.map(async (assign: any) => {
            let workingDays: string[] = [];
            let scheduleRows: any[] = [];
            let fetchedRules: any[] = [];
            let slotDuration = 20;
            const sRes = await fetch(apiUrl(`/api/schedules/assignments/${encodeURIComponent(assign.id)}`), {
              headers: { Authorization: `Bearer ${docToken}` },
            });
            if (!sRes.ok && sRes.status !== 404) {
              throw await extractApiError(sRes, 'Unable to load schedule rules for assigned branch.');
            }
            if (sRes.ok) {
              const sData = await sRes.json();
              const rules: any[] = sData.rules || [];
              fetchedRules = rules;
              const activeDayIndices = Array.from(new Set(rules.map((r: any) => Number(r.day_of_week))));
              workingDays = activeDayIndices.map((idx) => dayNames[idx]).filter(Boolean);
              if (rules[0]?.slot_duration_minutes) {
                slotDuration = Number(rules[0].slot_duration_minutes);
              }
              const morningRule = rules.find((r: any) => r.session_type === 'morning') || rules[0];
              const afternoonRule = rules.find((r: any) => r.session_type === 'afternoon');
              const eveningRule = rules.find((r: any) => r.session_type === 'evening');
              scheduleRows = rules.map((r: any) => ({
                day: dayNames[Number(r.day_of_week)] || 'Mon',
                morning: morningRule ? `${morningRule.start_time} to ${morningRule.end_time}` : undefined,
                afternoon: afternoonRule ? `${afternoonRule.start_time} to ${afternoonRule.end_time}` : undefined,
                evening: eveningRule ? `${eveningRule.start_time} to ${eveningRule.end_time}` : undefined,
                isOff: false,
              }));
            }
            return {
              id: assign.branch_id || assign.id,
              assignment_id: assign.id,
              name: assign.branch_name || 'Branch',
              hospitalName: assign.hospital_name || 'Hospital',
              hospitalSlug: assign.hospital_slug || '',
              city: '',
              fee: assign.consultation_fee ?? doctor.consultation_fee ?? null,
              working_days: workingDays,
              slotDuration,
              schedule: scheduleRows,
              rawRules: fetchedRules,
            } as any;
          })
        );
        setBranches(mappedBranches);
        if (mappedBranches.length > 0) {
          setSelectedBranchId(mappedBranches[0].id);
          applyBranchScheduleToForm(mappedBranches[0]);
        }
        return;
      }

      const slugOrId = generateDoctorSlug(doctor) || doctor.id;
      const res = await fetch(apiUrl(`/api/catalyst/public/doctors/${slugOrId}`));
      if (!res.ok) {
        if (res.status === 404) {
          setBranches([]);
          return;
        }
        throw await extractApiError(res, 'Unable to load assigned branch schedules.');
      }
      const data = await res.json();
      const bList: CatalystBranch[] = data.doctor?.branches || [];
      setBranches(bList);
      if (bList.length > 0) {
        const initialBranch = bList[0];
        setSelectedBranchId(initialBranch.id);
        applyBranchScheduleToForm(initialBranch);
      }
    } catch (err: any) {
      setBranchesError(err?.message || 'Unable to load branch schedules right now.');
      setBranches([]);
    } finally {
      setIsLoadingBranches(false);
    }
  }, [doctor?.id]);

  useEffect(() => {
    fetchDoctorBranches();
  }, [fetchDoctorBranches]);

  // Load a branch's stored settings into the form
  const applyBranchScheduleToForm = (b: any) => {
    setBranchFee(b.fee != null ? String(b.fee) : '');
    setScheduleConflictWarning(null);
    const dur = Number(b.slotDuration || 20);
    setSlotDuration(dur);
    if (Array.isArray(b.rawRules)) {
      setDayWiseDays(buildDayWiseScheduleFromRules(b.rawRules, dur));
      return;
    }
    const dayToDow: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    const syntheticRules: any[] = [];
    for (const dLabel of b.working_days || ['Mon', 'Wed', 'Fri']) {
      const dow = dayToDow[dLabel];
      if (dow === undefined) continue;
      syntheticRules.push({
        day_of_week: dow,
        session_type: 'morning',
        start_time: '09:00',
        end_time: '13:00',
        slot_duration_minutes: dur,
        is_active: true,
      });
    }
    setDayWiseDays(buildDayWiseScheduleFromRules(syntheticRules, dur));
  };

  const handleSelectBranch = (bId: string) => {
    setSelectedBranchId(bId);
    const b = branches.find(x => x.id === bId);
    if (b) {
      applyBranchScheduleToForm(b);
    }
  };

  const currentBranch = branches.find(b => b.id === selectedBranchId) || branches[0] || null;

  // Today filter
  const todayStr = new Date().toISOString().split('T')[0];
  const todayAppointments = appointments.filter(a => a.appointment_date === todayStr);

  const completedCount = todayAppointments.filter(a => a.status === 'completed').length;
  const inQueueCount = todayAppointments.filter(a => ['requested', 'booked'].includes(a.status)).length;
  const inConsultationCount = todayAppointments.filter(a => a.status === 'in_consultation').length;

  const getDoctorAuthHeaders = (): Record<string, string> => {
    const rawSession = typeof window !== 'undefined' ? sessionStorage.getItem('canto_doctor_session') : null;
    const docToken = rawSession ? JSON.parse(rawSession)?.token : null;
    return {
      'Content-Type': 'application/json',
      ...(docToken ? { Authorization: `Bearer ${docToken}` } : {}),
    };
  };

  const handleStartConsultation = async (appt: Appointment) => {
    try {
      const res = await fetch(apiUrl(`/api/appointments/${encodeURIComponent(appt.id)}/status`), {
        method: 'POST',
        headers: getDoctorAuthHeaders(),
        body: JSON.stringify({ status: 'in_consultation' }),
      });
      if (!res.ok) {
        throw await extractApiError(res, 'Unable to start consultation.');
      }
      showToast({
        type: 'info',
        title: 'Consultation In-Progress',
        message: `Patient ${appt.patient?.profile.first_name || 'Patient'} is now in the examination room.`,
      });
      onAppointmentsUpdated?.();
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Status Update Failed',
        message: err?.message || 'Unable to update appointment status.',
      });
    }
  };

  const handleOpenSOAP = (appt: Appointment) => {
    setSoapAppt(appt);
    setSubjective(appt.symptoms || appt.chief_complaint || '');
    setObjective('');
    setAssessment('');
    setPlan('');
  };

  const handleSaveSOAP = async () => {
    if (!soapAppt) return;
    setIsSavingSoap(true);
    try {
      const res = await fetch(apiUrl('/api/consultations/soap'), {
        method: 'POST',
        headers: getDoctorAuthHeaders(),
        body: JSON.stringify({
          appointment_id: soapAppt.id,
          subjective,
          objective,
          assessment,
          plan,
        }),
      });
      if (!res.ok) {
        throw await extractApiError(res, 'Unable to save clinical SOAP notes.');
      }
      showToast({
        type: 'success',
        title: 'Consultation Finalized',
        message: 'SOAP notes saved and appointment marked completed.',
      });
      setSoapAppt(null);
      onAppointmentsUpdated?.();
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Failed to Save SOAP Notes',
        message: err?.message || 'Unable to save clinical documentation.',
      });
    } finally {
      setIsSavingSoap(false);
    }
  };

  // Update & Regenerate Weekly Slots for the Selected Branch (Day-wise, unified with Manage Schedule)
  const handleRegenerateSlots = async (confirmOverride = false) => {
    if (!doctor?.id) return;
    if (!selectedBranchId) {
      showToast({
        type: 'error',
        title: 'Select a branch',
        message: 'Please choose an assigned branch to configure.'
      });
      return;
    }

    const validationErr = validateDayWiseSchedule(dayWiseDays);
    if (validationErr) {
      showToast({
        type: 'error',
        title: 'Invalid Schedule',
        message: validationErr,
      });
      return;
    }

    setIsGeneratingSlots(true);
    if (!confirmOverride) setScheduleConflictWarning(null);
    try {
      const rawSession = typeof window !== 'undefined' ? sessionStorage.getItem('canto_doctor_session') : null;
      const docToken = rawSession ? JSON.parse(rawSession)?.token : null;
      const targetBranch = branches.find((b) => b.id === selectedBranchId) || branches[0];

      if (docToken && targetBranch?.assignment_id) {
        const headers = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${docToken}`,
        };
        const res = await fetch(
          apiUrl(`/api/schedules/assignments/${encodeURIComponent(String(targetBranch.assignment_id))}/day-wise`),
          {
            method: 'PUT',
            headers,
            body: JSON.stringify({
              days: dayWiseDays.map((d) => ({
                day_of_week: d.day_of_week,
                is_active: d.is_active,
                slot_duration_minutes: Number(slotDuration),
                sessions: d.sessions,
              })),
              confirm_override: confirmOverride,
            }),
          }
        );

        if (res.status === 409) {
          const errBody = await res.json().catch(() => ({}));
          const detail = errBody.detail;
          if (detail && typeof detail === 'object' && detail.code === 'FUTURE_BOOKINGS_OUTSIDE_HOURS') {
            setScheduleConflictWarning({
              message: detail.message || 'Future booked appointments fall outside the updated hours.',
              conflicts: Array.isArray(detail.conflicts) ? detail.conflicts : [],
            });
            setIsGeneratingSlots(false);
            return;
          }
          throw new Error(typeof detail === 'string' ? detail : detail?.message || 'Schedule conflict.');
        }

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(typeof errData.detail === 'string' ? errData.detail : 'Failed to save schedule.');
        }

        showToast({
          type: 'success',
          title: 'Branch Schedule Saved',
          message: `Updated ${targetBranch.name} per-day schedule. Existing booked appointments remain untouched.`,
        });
        setScheduleConflictWarning(null);
        fetchDoctorBranches();
        return;
      }

      throw new Error('No active branch assignment found for this doctor.');
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Update Notice',
        message: err.message || 'Unable to update branch schedule.'
      });
    } finally {
      setIsGeneratingSlots(false);
    }
  };

  if (!doctor || !doctor.profile) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <DSEmptyState
          icon={<Stethoscope className="w-8 h-8" />}
          title="No doctor profile loaded"
          description="No active clinician profile is currently available in this workspace."
          actionLabel="Go to Sign In"
          onAction={() => navigate('/login')}
        />
      </div>
    );
  }

  const doctorSlug = generateDoctorSlug(doctor) || doctor.id;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-8">
      {showWelcomeBanner && (
        <div className="mb-6 p-4 sm:p-5 bg-accent-soft border border-accent-border rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-bold text-accent">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>Welcome to CANTO Health Tech, Dr. {doctor.profile?.first_name || 'Clinician'}!</span>
            </div>
            <p className="text-xs sm:text-sm text-ink-body">
              Quick start: complete your <strong>Clinical Profile</strong>, set your consultation <strong>Practice Schedule</strong>, and view upcoming patient bookings in <strong>Today&apos;s Queue</strong>.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSubTab('profile')}
              className="px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-semibold whitespace-nowrap"
            >
              Complete Profile
            </button>
            <button
              type="button"
              onClick={() => {
                setShowWelcomeBanner(false);
                sessionStorage.removeItem('canto_first_login_welcome');
              }}
              aria-label="Dismiss welcome guide"
              className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* PRACTICE SWITCHER (ONLY SHOWN WHEN MULTIPLE DOCTORS EXIST) */}
      {allDoctors.length > 1 && onSwitchDoctor && (
        <div className="mb-6 p-4 rounded-2xl bg-canvas border border-ink-border flex flex-col md:flex-row items-start md:items-center justify-between gap-3 shadow-sm">
          <div className="text-xs font-bold text-ink">
            Switch Clinician Workspace:
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            {allDoctors.map((doc) => (
              <button
                key={doc.id}
                type="button"
                onClick={() => onSwitchDoctor(doc.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border ${
                  doctor.id === doc.id
                    ? 'bg-accent text-white border-accent shadow-sm ring-2 ring-accent'
                    : 'bg-white text-ink-icon border-ink-border hover:border-accent'
                }`}
              >
                {doc.profile?.first_name || 'Dr.'} {doc.profile?.last_name || ''}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Top Profile & Shift Bar */}
      <div className="bg-white p-6 rounded-2xl border border-ink-divider shadow-subtle mb-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <img
            src={doctor.profile?.avatar_url ? apiUrl(doctor.profile.avatar_url) : '/canto-icon.png'}
            alt={doctor.profile?.first_name || 'Doctor'}
            onError={(e) => {
              const target = e.currentTarget;
              if (target.src !== window.location.origin + '/canto-icon.png') {
                target.src = '/canto-icon.png';
              }
            }}
            className="w-16 h-16 rounded-2xl object-cover border border-ink-divider shadow-sm"
          />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-ink">
                {doctor.profile?.first_name || 'Doctor'} {doctor.profile?.last_name || ''}
              </h1>
              <span className="w-2 h-2 rounded-full bg-status-successSolid animate-pulse"></span>
              <span className="text-xs font-semibold text-status-successInk bg-status-successBg px-2 py-0.5 rounded-full border border-status-successBorder">
                ACTIVE ON-CALL SHIFT
              </span>
            </div>
            <p className="text-xs text-ink-muted font-medium mt-0.5">
              {doctor.qualification || 'Clinician'} &bull; License {doctor.medical_license_number || 'Pending'}
            </p>
            <p className="text-xs text-accent font-semibold mt-1">
              {branches.length > 1
                ? `${branches.length} Branches Assigned • ${branches.map(b => b.name).join(' & ')}`
                : currentBranch
                ? `${currentBranch.name} • Active In-Person Clinic`
                : 'No branch assignments configured yet'}
            </p>
          </div>
        </div>

        {/* Workspace Navigation Tabs */}
        <div className="flex items-center gap-1.5 bg-canvas p-1 rounded-xl border border-ink-divider w-full sm:w-auto">
          <button
            onClick={() => setSubTab('queue')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              subTab === 'queue' ? 'bg-white text-accent shadow-sm border border-ink-divider' : 'text-ink-muted hover:text-ink'
            }`}
          >
            Today's Queue ({todayAppointments.length})
          </button>
          <button
            onClick={() => setSubTab('schedule')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              subTab === 'schedule' ? 'bg-white text-accent shadow-sm border border-ink-divider' : 'text-ink-muted hover:text-ink'
            }`}
          >
            Schedule Config
          </button>
          <button
            onClick={() => setSubTab('calendar')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              subTab === 'calendar' ? 'bg-white text-accent shadow-sm border border-ink-divider' : 'text-ink-muted hover:text-ink'
            }`}
          >
            All Appointments ({appointments.length})
          </button>
          <button
            onClick={() => setSubTab('profile')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              subTab === 'profile' ? 'bg-white text-accent shadow-sm border border-ink-divider' : 'text-ink-muted hover:text-ink'
            }`}
          >
            My Profile
          </button>
        </div>
      </div>

      {/* Overview Stat Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <div className="bg-white p-4 rounded-xl border border-ink-divider">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>Today's Total</span>
            <Users className="w-4 h-4 text-accent" />
          </div>
          <div className="text-2xl font-bold text-ink mt-2">{todayAppointments.length}</div>
          <div className="text-[11px] text-ink-muted mt-1">Patients booked today</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-ink-divider">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>Waiting In Queue</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-amber-700 mt-2">{inQueueCount}</div>
          <div className="text-[11px] text-ink-muted mt-1">Ready for check-in</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-ink-divider">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>In Consultation</span>
            <Stethoscope className="w-4 h-4 text-sky-600" />
          </div>
          <div className="text-2xl font-bold text-sky-700 mt-2">{inConsultationCount}</div>
          <div className="text-[11px] text-ink-muted mt-1">Currently in clinic</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-ink-divider">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>Completed</span>
            <CheckCircle2 className="w-4 h-4 text-status-successInk" />
          </div>
          <div className="text-2xl font-bold text-status-successInk mt-2">{completedCount}</div>
          <div className="text-[11px] text-ink-muted mt-1">SOAP notes documented</div>
        </div>
      </div>

      {/* SUBTAB 1: Today's Patient Queue */}
      {subTab === 'queue' && (
        <div className="bg-white rounded-2xl border border-ink-divider shadow-subtle overflow-hidden">
          <div className="p-4 border-b border-ink-divider flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-ink">Live In-Clinic Queue</h2>
              <p className="text-xs text-ink-muted">Manage consultations and update electronic health records in real-time.</p>
            </div>
            <span className="text-xs tabular-nums font-medium text-ink-muted">
              Date: {todayStr}
            </span>
          </div>

          <div className="divide-y divide-ink-divider">
            {todayAppointments.length === 0 ? (
              <div className="p-6">
                <DSEmptyState
                  icon={<Calendar className="w-7 h-7" />}
                  title="No patients in today's queue"
                  description="Patients who book consultations for today will appear here automatically."
                />
              </div>
            ) : (
              todayAppointments.map((appt) => (
                <div key={appt.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-canvas transition-colors">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-accent-soft flex items-center justify-center font-bold text-accent text-sm">
                      {appt.patient?.profile?.first_name?.[0] || 'P'}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-ink">
                          {appt.patient?.profile?.first_name || 'Patient'} {appt.patient?.profile?.last_name || ''}
                        </span>
                        <Badge
                          variant={
                            appt.status === 'completed' ? 'completed' :
                            appt.status === 'in_consultation' ? 'in_consultation' :
                            appt.status === 'booked' ? 'booked' : 'neutral'
                          }
                          size="sm"
                        >
                          {appt.status.replace('_', ' ')}
                        </Badge>
                      </div>
                      <div className="text-xs text-ink-muted mt-0.5">
                        Token: #{(appt as any).queue_number || 1} &bull; Time: {(appt as any).appointment_time || (appt as any).start_time || appt.appointment_date}
                        {appt.branch?.name ? <> &bull; {appt.branch.name}</> : null} &bull; Reason: {appt.chief_complaint || 'General Checkup'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {appt.status === 'booked' && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => handleStartConsultation(appt)}
                        icon={<Play className="w-3.5 h-3.5" />}
                      >
                        Call Patient
                      </Button>
                    )}

                    {appt.status === 'in_consultation' && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleOpenSOAP(appt)}
                        icon={<FileText className="w-3.5 h-3.5" />}
                      >
                        Enter SOAP Notes
                      </Button>
                    )}

                    {appt.status === 'completed' && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleOpenSOAP(appt)}
                        icon={<Check className="w-3.5 h-3.5 text-status-successInk" />}
                      >
                        View Summary
                      </Button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 2: Working Days & Shift Configuration (WITH MULTI-BRANCH INDEPENDENCE) */}
      {subTab === 'schedule' && (
        <div className="bg-white rounded-2xl border border-ink-divider p-6 shadow-subtle space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-ink-divider pb-4">
            <div>
              <h2 className="text-lg font-bold text-ink">Branch Schedule &amp; Fee Management</h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Configure independent working days, shifts, and consultation fees per branch. Changes save to Catalyst Data Store and reflect live on the patient booking page.
              </p>
            </div>
            {currentBranch?.hospitalSlug && (
              <a
                href={`/${currentBranch.hospitalSlug}/${doctorSlug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-ink-border bg-white text-xs font-semibold text-accent hover:bg-accent-soft transition-colors"
              >
                <span>Preview on Patient Page</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>

          {isLoadingBranches ? (
            <DSSkeletonCard lines={3} />
          ) : branchesError ? (
            <DSEmptyState
              icon={<AlertCircle className="w-8 h-8" />}
              title="Unable to load branch schedules"
              description={branchesError}
              actionLabel="Retry"
              onAction={fetchDoctorBranches}
            />
          ) : !currentBranch ? (
            <DSEmptyState
              icon={<Building2 className="w-8 h-8" />}
              title="No branch assignments yet"
              description="Ask your hospital administrator to assign you to a hospital branch before configuring weekly slots."
            />
          ) : (
          <>
          {/* MULTI-BRANCH SELECTOR PILLS */}
          {branches.length > 1 ? (
            <div className="p-4 rounded-xl bg-canvas border border-ink-border">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold uppercase tracking-wider text-ink">
                  Select Branch to Configure:
                </span>
                <span className="text-xs font-semibold text-accent bg-accent-soft px-2.5 py-0.5 rounded-full">
                  {branches.length} Branches Assigned to {doctor.profile?.first_name || 'Doctor'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {branches.map((b) => {
                  const isSelected = selectedBranchId === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => handleSelectBranch(b.id)}
                      className={`p-3.5 rounded-xl border text-left transition-all flex flex-col justify-between ${
                        isSelected
                          ? 'bg-white border-accent ring-2 ring-accent shadow-sm'
                          : 'bg-white border-ink-divider hover:border-ink-border'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-sm font-bold text-ink">{b.name}</span>
                          {isSelected ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-accent bg-accent-soft px-2 py-0.5 rounded-full">
                              <CheckCircle2 className="w-3 h-3" />
                              Active Branch
                            </span>
                          ) : (
                            <span className="text-[11px] font-medium text-ink-muted bg-canvas-subtle px-2 py-0.5 rounded-full">
                              Configure
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-ink-muted mb-1">
                          {b.hospitalName} &bull; {b.city || 'Bengaluru'}
                        </div>
                      </div>
                      <div className="pt-2 border-t border-ink-divider flex items-center justify-between text-xs">
                        <span className="text-ink-muted">Branch Fee:</span>
                        <strong className="text-ink">₹{b.fee}</strong>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-canvas border border-ink-border flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-accent" />
                <span className="font-semibold text-ink">{currentBranch.name}</span>
                <span className="text-ink-muted">({currentBranch.hospitalName})</span>
              </div>
              <span className="text-accent font-semibold">Single-Branch Practice Assignment</span>
            </div>
          )}

          {/* Branch Fee Input */}
          <div className="p-4 rounded-xl bg-white border border-ink-divider">
            <label className="text-xs font-bold text-ink block mb-1">
              Consultation Fee for {currentBranch.name} (₹)
            </label>
            <p className="text-xs text-ink-muted mb-2">
              Patients booking at this specific branch will be charged this consultation fee.
            </p>
            <div className="flex items-center gap-2 max-w-xs">
              <span className="text-sm font-bold text-ink">₹</span>
              <input
                type="number"
                value={branchFee}
                onChange={(e) => setBranchFee(e.target.value)}
                min="0"
                step="50"
                placeholder="Optional"
                className="w-full px-3 py-2 bg-white border border-ink-border rounded-xl text-sm font-bold text-ink focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>
          </div>

          {/* Per-Day Practice Schedule (Shared Day-Wise Editor) */}
          <div className="p-4 rounded-xl bg-white border border-ink-divider space-y-4">
            <DayWiseScheduleEditor
              days={dayWiseDays}
              onChange={setDayWiseDays}
              globalSlotDuration={slotDuration}
              onGlobalSlotDurationChange={setSlotDuration}
            />

            {scheduleConflictWarning && (
              <div className="p-3 bg-warning-bg border border-warning-border rounded-xl space-y-2 text-xs text-warning">
                <p className="font-bold">{scheduleConflictWarning.message}</p>
                <ul className="space-y-1 text-[11px]">
                  {scheduleConflictWarning.conflicts.slice(0, 5).map((c: any) => (
                    <li key={c.id || c.booking_reference}>
                      • {c.appointment_date} {c.start_time}–{c.end_time} — {c.patient_name} ({c.booking_reference || c.id})
                    </li>
                  ))}
                </ul>
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setScheduleConflictWarning(null)}
                    className="px-3 py-1.5 rounded-lg border border-warning-border bg-white text-ink text-xs font-semibold"
                  >
                    Adjust Hours
                  </button>
                  <button
                    type="button"
                    disabled={isGeneratingSlots}
                    onClick={() => handleRegenerateSlots(true)}
                    className="px-3 py-1.5 rounded-lg bg-warning text-white text-xs font-semibold"
                  >
                    Confirm &amp; Save Anyway
                  </button>
                </div>
              </div>
            )}

            <Button
              variant="primary"
              size="md"
              onClick={() => handleRegenerateSlots(false)}
              isLoading={isGeneratingSlots}
              icon={<RefreshCw className={`w-4 h-4 ${isGeneratingSlots ? 'animate-spin' : ''}`} />}
            >
              Save Weekly Schedule for {currentBranch.name}
            </Button>
          </div>
          </>
          )}
        </div>
      )}

      {/* SUBTAB 3: Calendar View */}
      {subTab === 'calendar' && (
        <div className="bg-white rounded-2xl border border-ink-divider p-6 shadow-subtle space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-ink-divider">
            <h2 className="text-base font-bold text-ink">Central Appointment Master for {doctor.profile?.first_name || 'Doctor'}</h2>
            <span className="text-xs text-ink-muted">Total: {appointments.length} entries</span>
          </div>

          <div className="space-y-3">
            {appointments.length === 0 ? (
              <DSEmptyState
                icon={<Calendar className="w-7 h-7" />}
                title="No appointments recorded yet"
                description="Past and upcoming consultations for this practitioner will appear here."
              />
            ) : (
              appointments.map((a) => (
                <div key={a.id} className="p-3 rounded-lg border border-ink-divider flex items-center justify-between text-xs">
                  <div>
                    <span className="font-semibold text-ink">
                      {a.patient?.profile?.first_name || 'Patient'} {a.patient?.profile?.last_name || ''}
                    </span>
                    <span className="text-ink-muted ml-2">
                      &bull; {a.appointment_date} at {(a as any).appointment_time || (a as any).start_time || 'OPD Slot'}
                      {a.branch?.name ? ` • ${a.branch.name}` : ''}
                    </span>
                  </div>
                  <Badge variant={a.status === 'completed' ? 'completed' : 'neutral'} size="sm">
                    {a.status}
                  </Badge>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 4: My Profile */}
      {subTab === 'profile' && (
        <div className="space-y-6">
          <DoctorProfileEditor doctorId={doctor.id} mode="doctor" />
          <DoctorAccountSecurityCard email={doctor.profile?.email || ''} />
        </div>
      )}

      {/* SOAP Notes Drawer */}
      {soapAppt && (
        <Drawer
          isOpen={Boolean(soapAppt)}
          onClose={() => setSoapAppt(null)}
          title={`Clinical SOAP Documentation — ${soapAppt.patient?.profile?.first_name || 'Patient'} ${soapAppt.patient?.profile?.last_name || ''}`}
          size="lg"
          footer={
            <>
              <Button variant="secondary" size="sm" onClick={() => setSoapAppt(null)}>Cancel</Button>
              <Button variant="primary" size="sm" onClick={handleSaveSOAP} isLoading={isSavingSoap}>Finalize &amp; Sign EHR</Button>
            </>
          }
        >
          <div className="space-y-5 text-sm">
            <div>
              <label className="text-sm font-semibold text-ink block mb-1.5">Subjective (Patient Symptoms &amp; History)</label>
              <textarea
                value={subjective}
                onChange={(e) => setSubjective(e.target.value)}
                rows={3}
                className="w-full p-3 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
              />
            </div>
            <div>
              <label className="text-sm font-semibold text-ink block mb-1.5">Objective (Vitals &amp; Clinical Observations)</label>
              <textarea
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
                rows={3}
                className="w-full p-3 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
              />
            </div>
            <div>
              <label className="text-sm font-semibold text-ink block mb-1.5">Assessment (Working Diagnosis)</label>
              <textarea
                value={assessment}
                onChange={(e) => setAssessment(e.target.value)}
                rows={3}
                className="w-full p-3 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
              />
            </div>
            <div>
              <label className="text-sm font-semibold text-ink block mb-1.5">Plan (Rx, Investigations &amp; Follow-up)</label>
              <textarea
                value={plan}
                onChange={(e) => setPlan(e.target.value)}
                rows={3}
                className="w-full p-3 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
              />
            </div>
          </div>
        </Drawer>
      )}
    </div>
  );
};

const DoctorAccountSecurityCard: React.FC<{ email: string }> = ({ email }) => {
  const { showToast } = useToast();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isSendingReset, setIsSendingReset] = useState(false);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      showToast({ type: 'error', title: 'Password Too Short', message: 'Minimum 8 characters required.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast({ type: 'error', title: 'Mismatch', message: 'New passwords do not match.' });
      return;
    }
    const token =
      sessionStorage.getItem('canto_auth_token') ||
      localStorage.getItem('canto_auth_token') ||
      (() => {
        try {
          const raw =
            sessionStorage.getItem('canto_doctor_session') ||
            localStorage.getItem('canto_doctor_session');
          return raw ? JSON.parse(raw)?.token : '';
        } catch {
          return '';
        }
      })();
    setIsSaving(true);
    try {
      const res = await fetch(apiUrl('/api/auth/account'), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      if (!res.ok) throw new Error((await extractApiError(res, 'Failed to change password.')).message);
      showToast({ type: 'success', title: 'Password Updated', message: 'Your password has been changed.' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      showToast({ type: 'error', title: 'Update Failed', message: err.message });
    } finally {
      setIsSaving(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!email) return;
    setIsSendingReset(true);
    try {
      const res = await fetch(apiUrl('/api/auth/forgot-password'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (!res.ok) throw new Error((await extractApiError(res, 'Failed to send reset link.')).message);
      showToast({ type: 'success', title: 'Reset Link Sent', message: `If ${email} is registered, a reset email has been sent.` });
    } catch (err: any) {
      showToast({ type: 'error', title: 'Error', message: err.message });
    } finally {
      setIsSendingReset(false);
    }
  };

  return (
    <div className="bg-white border border-ink-divider rounded-2xl p-6 shadow-card space-y-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-ink-divider">
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-accent" />
          <h3 className="text-base font-semibold text-ink">Account Security &amp; Password</h3>
        </div>
        {email && (
          <button
            type="button"
            disabled={isSendingReset}
            onClick={handleForgotPassword}
            className="text-sm font-semibold text-accent hover:underline disabled:opacity-50"
          >
            {isSendingReset ? 'Sending reset link...' : 'Forgot password? Email reset link'}
          </button>
        )}
      </div>

      <form onSubmit={handleChangePassword} className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
        <div>
          <label className="block text-sm font-semibold text-ink mb-1.5">Current Password *</label>
          <input
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current password"
            className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
          />
        </div>
        <div>
          <label className="block text-sm font-semibold text-ink mb-1.5">New Password *</label>
          <input
            type="password"
            required
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Min 8 characters"
            className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
          />
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="flex-1">
            <label className="block text-sm font-semibold text-ink mb-1.5">Confirm *</label>
            <input
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm password"
              className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
            />
          </div>
          <Button type="submit" variant="primary" size="md" isLoading={isSaving} className="shrink-0">
            Update Password
          </Button>
        </div>
      </form>
    </div>
  );
};
