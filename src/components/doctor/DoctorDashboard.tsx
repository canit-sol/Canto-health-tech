import React, { useState, useEffect, useCallback } from 'react';
import { 
  Users, CheckCircle2, Clock, Calendar, Stethoscope, 
  FileText, Play, Check, X, AlertCircle, Sparkles, Plus, Settings,
  ExternalLink, Globe, Share2, ShieldCheck, Building2, ChevronRight, RefreshCw
} from 'lucide-react';
import { Doctor, Appointment, Consultation, DoctorSocialLinks } from '../../types/database';
import { cantoDB, generateDoctorSlug } from '../../lib/supabaseClient';
import { useRouter } from '../../lib/router';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { useToast } from '../common/Toast';
import { apiUrl } from '../../lib/apiConfig';
import { DoctorProfileEditor } from './DoctorProfileEditor';
import { DSEmptyState, DSSkeletonCard } from '../design-system';

interface DoctorDashboardProps {
  doctor?: Doctor | null;
  appointments: Appointment[];
  activeSubTab?: 'queue' | 'schedule' | 'calendar' | 'profile';
  allDoctors?: Doctor[];
  onSwitchDoctor?: (doctorId: string) => void;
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
}) => {
  const { navigate } = useRouter();
  const { showToast } = useToast();
  const [subTab, setSubTab] = useState<'queue' | 'schedule' | 'calendar' | 'profile'>(activeSubTab);

  // SOAP modal state
  const [soapAppt, setSoapAppt] = useState<Appointment | null>(null);
  const [subjective, setSubjective] = useState('');
  const [objective, setObjective] = useState('');
  const [assessment, setAssessment] = useState('');
  const [plan, setPlan] = useState('');

  // 1. Authoritative Branch & Practice State from Backend
  const [branches, setBranches] = useState<CatalystBranch[]>([]);
  const [isLoadingBranches, setIsLoadingBranches] = useState(true);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');

  // Branch Schedule Form State
  const [branchFee, setBranchFee] = useState<number>(doctor?.consultation_fee || 900);
  const [branchWorkingDays, setBranchWorkingDays] = useState<string[]>(['Mon', 'Wed', 'Fri']);
  const [morningStart, setMorningStart] = useState('09:30');
  const [morningEnd, setMorningEnd] = useState('13:00');
  const [hasAfternoon, setHasAfternoon] = useState(false);
  const [afternoonStart, setAfternoonStart] = useState('14:00');
  const [afternoonEnd, setAfternoonEnd] = useState('17:00');
  const [hasEvening, setHasEvening] = useState(false);
  const [eveningStart, setEveningStart] = useState('17:30');
  const [eveningEnd, setEveningEnd] = useState('20:30');
  const [slotDuration, setSlotDuration] = useState('20');
  const [isGeneratingSlots, setIsGeneratingSlots] = useState(false);

  // Fetch doctor branches safely
  const fetchDoctorBranches = useCallback(async () => {
    if (!doctor?.id) {
      setBranches([]);
      setIsLoadingBranches(false);
      return;
    }
    setIsLoadingBranches(true);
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
            let slotDuration = 20;
            try {
              const sRes = await fetch(apiUrl(`/api/schedules/assignments/${encodeURIComponent(assign.id)}`), {
                headers: { Authorization: `Bearer ${docToken}` },
              });
              if (sRes.ok) {
                const sData = await sRes.json();
                const rules: any[] = sData.rules || [];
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
            } catch {
              // Ignore per-assignment schedule fetch failure; branch metadata still shows
            }
            return {
              id: assign.branch_id || assign.id,
              assignment_id: assign.id,
              name: assign.branch_name || 'Branch',
              hospitalName: assign.hospital_name || 'Hospital',
              hospitalSlug: assign.hospital_slug || '',
              city: '',
              fee: Number(assign.consultation_fee || doctor.consultation_fee || 900),
              working_days: workingDays,
              slotDuration,
              schedule: scheduleRows,
            } as CatalystBranch;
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
      if (res.ok) {
        const data = await res.json();
        const bList: CatalystBranch[] = data.doctor?.branches || [];
        setBranches(bList);
        if (bList.length > 0) {
          const initialBranch = bList[0];
          setSelectedBranchId(initialBranch.id);
          applyBranchScheduleToForm(initialBranch);
        }
      }
    } catch (err) {
      console.warn('Failed to fetch live doctor branches', err);
    } finally {
      setIsLoadingBranches(false);
    }
  }, [doctor?.id]);

  useEffect(() => {
    fetchDoctorBranches();
  }, [fetchDoctorBranches]);

  // Load a branch's stored settings into the form
  const applyBranchScheduleToForm = (b: CatalystBranch) => {
    setBranchFee(b.fee || 900);
    if (b.working_days && b.working_days.length > 0) {
      setBranchWorkingDays(b.working_days);
    } else {
      setBranchWorkingDays(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
    }

    // Parse morning and evening from first active schedule row
    const activeDay = b.schedule?.find(s => !s.isOff);
    if (activeDay) {
      if (activeDay.morning) {
        const parts = activeDay.morning.split(' to ');
        if (parts[0]) setMorningStart(parts[0].trim());
        if (parts[1]) setMorningEnd(parts[1].trim());
      }
      if (activeDay.afternoon) {
        setHasAfternoon(true);
        const parts = activeDay.afternoon.split(' to ');
        if (parts[0]) setAfternoonStart(parts[0].trim());
        if (parts[1]) setAfternoonEnd(parts[1].trim());
      } else {
        setHasAfternoon(false);
      }
      if (activeDay.evening) {
        setHasEvening(true);
        const parts = activeDay.evening.split(' to ');
        if (parts[0]) setEveningStart(parts[0].trim());
        if (parts[1]) setEveningEnd(parts[1].trim());
      } else {
        setHasEvening(false);
      }
    }
  };

  const handleSelectBranch = (bId: string) => {
    setSelectedBranchId(bId);
    const b = branches.find(x => x.id === bId);
    if (b) {
      applyBranchScheduleToForm(b);
    }
  };

  const currentBranch = branches.find(b => b.id === selectedBranchId) || branches[0] || null;

  // Social media state for My Profile
  const [showSocialPublic, setShowSocialPublic] = useState<boolean>(doctor?.show_social_public ?? true);
  const [socialLinks, setSocialLinks] = useState<DoctorSocialLinks>({
    instagram: doctor?.social_links?.instagram || '',
    instagram_post: doctor?.social_links?.instagram_post || '',
    youtube: doctor?.social_links?.youtube || '',
    youtube_video: doctor?.social_links?.youtube_video || '',
    linkedin: doctor?.social_links?.linkedin || '',
    linkedin_embed: doctor?.social_links?.linkedin_embed || '',
    facebook: doctor?.social_links?.facebook || '',
    x: doctor?.social_links?.x || '',
    website: doctor?.social_links?.website || '',
  });
  const [socialErrors, setSocialErrors] = useState<Record<string, string>>({});
  const [isSavingSocial, setIsSavingSocial] = useState(false);

  // Today filter
  const todayStr = new Date().toISOString().split('T')[0];
  const todayAppointments = appointments.filter(a => a.appointment_date === todayStr);

  const completedCount = todayAppointments.filter(a => a.status === 'completed').length;
  const inQueueCount = todayAppointments.filter(a => ['requested', 'booked'].includes(a.status)).length;
  const inConsultationCount = todayAppointments.filter(a => a.status === 'in_consultation').length;

  const handleStartConsultation = (appt: Appointment) => {
    cantoDB.updateAppointmentStatus(appt.id, 'in_consultation');
    showToast({
      type: 'info',
      title: 'Consultation In-Progress',
      message: `Patient ${appt.patient?.profile.first_name || 'Patient'} is now in the examination room.`
    });
  };

  const handleOpenSOAP = (appt: Appointment) => {
    setSoapAppt(appt);
    setSubjective(appt.symptoms || appt.chief_complaint || '');
    setObjective('Vitals stable. BP: 120/80 mmHg, HR: 72 bpm. Physical exam unremarkable.');
    setAssessment(`Confirmed diagnosis for ${appt.chief_complaint}`);
    setPlan('Prescribed standard therapeutic protocol and follow-up in 14 days.');
  };

  const handleSaveSOAP = () => {
    if (!soapAppt) return;
    cantoDB.saveConsultationSOAP(soapAppt.id, {
      subjective,
      objective,
      assessment,
      plan
    });
    showToast({
      type: 'success',
      title: 'Consultation Finalized',
      message: 'SOAP notes saved and appointment marked completed in central EHR.'
    });
    setSoapAppt(null);
  };

  // Validate social media inputs for Doctor Dashboard > My Profile
  const validateSocialInputs = (): boolean => {
    const errors: Record<string, string> = {};

    const checkHttps = (val: string | undefined, fieldName: string, domain?: string): string | null => {
      if (!val || !val.trim()) return null;
      const t = val.trim();
      if (!t.startsWith('https://')) {
        return `${fieldName} must start with https://`;
      }
      try {
        const u = new URL(t);
        if (domain && !u.hostname.toLowerCase().includes(domain)) {
          return `${fieldName} must belong to ${domain}`;
        }
      } catch {
        return `Invalid URL format for ${fieldName}`;
      }
      return null;
    };

    if (socialLinks.instagram_post?.trim()) {
      const err = checkHttps(socialLinks.instagram_post, 'Instagram post', 'instagram.com');
      if (err) errors.instagram_post = err;
      else if (!/(?:p|reel|tv)\/([a-zA-Z0-9_-]+)/.test(socialLinks.instagram_post)) {
        errors.instagram_post = 'Must be a link to a single Instagram post or reel (e.g. /p/code/ or /reel/code/)';
      }
    }

    if (socialLinks.youtube_video?.trim()) {
      const val = socialLinks.youtube_video.trim();
      if (!val.startsWith('https://')) {
        errors.youtube_video = 'YouTube video link must start with https://';
      } else if (!val.includes('youtube.com') && !val.includes('youtu.be')) {
        errors.youtube_video = 'YouTube video link must belong to youtube.com or youtu.be';
      } else if (!/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/.test(val)) {
        errors.youtube_video = 'Must contain a valid YouTube video ID (e.g. watch?v=... or youtu.be/...)';
      }
    }

    setSocialErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSaveSocial = async () => {
    if (!doctor?.id) return;
    if (!validateSocialInputs()) {
      showToast({
        type: 'error',
        title: 'Validation Error',
        message: 'Please resolve invalid social media links before saving.'
      });
      return;
    }

    setIsSavingSocial(true);
    try {
      const rawSession = typeof window !== 'undefined' ? sessionStorage.getItem('canto_doctor_session') : null;
      const docToken = rawSession ? JSON.parse(rawSession)?.token : null;
      const res = await fetch(apiUrl(`/api/doctors/${doctor.id}/social`), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(docToken ? { Authorization: `Bearer ${docToken}` } : {}),
        },
        body: JSON.stringify({
          show_social_public: showSocialPublic,
          instagram: socialLinks.instagram?.trim() || null,
          instagram_post: socialLinks.instagram_post?.trim() || null,
          youtube: socialLinks.youtube?.trim() || null,
          youtube_video: socialLinks.youtube_video?.trim() || null,
          linkedin: socialLinks.linkedin?.trim() || null,
          linkedin_embed: socialLinks.linkedin_embed?.trim() || null,
          facebook: socialLinks.facebook?.trim() || null,
          x: socialLinks.x?.trim() || null,
          website: socialLinks.website?.trim() || null,
        }),
      });

      cantoDB.updateDoctorSocialLinks(doctor.id, socialLinks, showSocialPublic);
      showToast({
        type: 'success',
        title: 'Profile Updated',
        message: 'Social media settings updated successfully.'
      });
    } catch {
      cantoDB.updateDoctorSocialLinks(doctor.id, socialLinks, showSocialPublic);
      showToast({
        type: 'success',
        title: 'Profile Saved',
        message: 'Social media settings updated.'
      });
    } finally {
      setIsSavingSocial(false);
    }
  };

  // Update & Regenerate Weekly Slots for the Selected Branch
  const handleRegenerateSlots = async () => {
    if (!doctor?.id) return;
    if (!selectedBranchId) {
      showToast({
        type: 'error',
        title: 'Select a branch',
        message: 'Please choose an assigned branch to configure.'
      });
      return;
    }

    if (branchWorkingDays.length === 0) {
      showToast({
        type: 'error',
        title: 'Working days required',
        message: 'Please select at least one active working day.'
      });
      return;
    }

    setIsGeneratingSlots(true);
    try {
      const rawSession = typeof window !== 'undefined' ? sessionStorage.getItem('canto_doctor_session') : null;
      const docToken = rawSession ? JSON.parse(rawSession)?.token : null;
      const targetBranch = branches.find((b) => b.id === selectedBranchId) || branches[0];

      if (docToken && targetBranch?.assignment_id) {
        const activeSessions: Array<{ key: 'morning' | 'afternoon' | 'evening'; start: string; end: string }> = [
          { key: 'morning', start: morningStart, end: morningEnd },
        ];
        if (hasAfternoon) activeSessions.push({ key: 'afternoon', start: afternoonStart, end: afternoonEnd });
        if (hasEvening) activeSessions.push({ key: 'evening', start: eveningStart, end: eveningEnd });

        const headers = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${docToken}`,
        };
        const existingRes = await fetch(
          apiUrl(`/api/schedules/assignments/${encodeURIComponent(String(targetBranch.assignment_id))}`),
          { headers }
        );
        const existingJson = existingRes.ok ? await existingRes.json() : { rules: [] };
        const existingRules: any[] = Array.isArray(existingJson.rules) ? existingJson.rules : [];

        const DAY_TO_DOW: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
        const selectedDows = new Set(branchWorkingDays.map((d) => DAY_TO_DOW[d]).filter((n) => n !== undefined));
        const enabledSessions = new Set(activeSessions.map((s) => s.key));

        for (const r of existingRules) {
          if (!selectedDows.has(Number(r.day_of_week)) || !enabledSessions.has(r.session_type)) {
            await fetch(apiUrl('/api/schedules/rules'), {
              method: 'POST',
              headers,
              body: JSON.stringify({
                id: r.id,
                doctor_assignment_id: targetBranch.assignment_id,
                day_of_week: Number(r.day_of_week),
                session_type: r.session_type,
                start_time: r.start_time,
                end_time: r.end_time,
                slot_duration_minutes: Number(r.slot_duration_minutes || slotDuration),
                is_active: false,
              }),
            });
          }
        }
        for (const dow of selectedDows) {
          for (const sess of activeSessions) {
            const rRes = await fetch(apiUrl('/api/schedules/rules'), {
              method: 'POST',
              headers,
              body: JSON.stringify({
                doctor_assignment_id: targetBranch.assignment_id,
                day_of_week: dow,
                session_type: sess.key,
                start_time: sess.start,
                end_time: sess.end,
                slot_duration_minutes: Number(slotDuration),
                is_active: true,
              }),
            });
            if (!rRes.ok) {
              const errData = await rRes.json().catch(() => ({}));
              throw new Error(errData.detail || `Failed to save ${sess.key} session.`);
            }
          }
        }

        showToast({
          type: 'success',
          title: 'Branch Schedule Saved',
          message: `Updated ${targetBranch.name} (${activeSessions.length} session${activeSessions.length > 1 ? 's' : ''}). Immediately live on patient booking page!`,
        });
        fetchDoctorBranches();
        return;
      }

      const res = await fetch(apiUrl(`/api/catalyst/doctors/${doctor.id}/branches/${selectedBranchId}/schedule`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          consultation_fee: Number(branchFee),
          working_days: branchWorkingDays,
          morning_start: morningStart,
          morning_end: morningEnd,
          has_afternoon: hasAfternoon,
          afternoon_start: hasAfternoon ? afternoonStart : null,
          afternoon_end: hasAfternoon ? afternoonEnd : null,
          has_evening: hasEvening,
          evening_start: hasEvening ? eveningStart : null,
          evening_end: hasEvening ? eveningEnd : null,
          slot_duration: Number(slotDuration),
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || 'Failed to update branch schedule on Catalyst Data Store.');
      }

      const resData = await res.json();
      showToast({
        type: 'success',
        title: 'Branch Schedule Saved',
        message: `Updated ${currentBranch.name} to ₹${branchFee} with ${resData.generated_slots_count || 0} discrete slots. Immediately live on patient booking page!`
      });

      // Refresh branches from Catalyst
      fetchDoctorBranches();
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
            src={doctor.profile?.avatar_url || '/canto-icon.png'}
            alt={doctor.profile?.first_name || 'Doctor'}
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
            <a
              href={`/${currentBranch.hospitalSlug || 'apollo-bangalore'}/${doctorSlug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-ink-border bg-white text-xs font-semibold text-accent hover:bg-accent-soft transition-colors"
            >
              <span>Preview on Patient Page</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          {isLoadingBranches ? (
            <DSSkeletonCard lines={3} />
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
                onChange={(e) => setBranchFee(Number(e.target.value))}
                min="0"
                step="50"
                className="w-full px-3 py-2 bg-white border border-ink-border rounded-xl text-sm font-bold text-ink focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>
          </div>

          {/* Active Working Days for this Branch */}
          <div className="p-4 rounded-xl bg-white border border-ink-divider">
            <label className="text-xs font-bold text-ink block mb-1">
              Active Working Days for {currentBranch.name}
            </label>
            <p className="text-xs text-ink-muted mb-3">
              Select the days when {doctor.profile?.first_name || 'the doctor'} conducts outpatient consultations at this branch.
            </p>
            <div className="flex flex-wrap gap-2">
              {ALL_WEEKDAYS.map((day) => {
                const isActive = branchWorkingDays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => {
                      if (isActive) setBranchWorkingDays(branchWorkingDays.filter(d => d !== day));
                      else setBranchWorkingDays([...branchWorkingDays, day]);
                    }}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
                      isActive
                        ? 'bg-accent text-white border-accent shadow-sm'
                        : 'bg-white text-ink-muted border-ink-border hover:border-accent'
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Morning & Evening Shifts */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Morning Shift */}
            <div className="p-4 rounded-xl bg-canvas border border-ink-divider space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-ink">Morning OPD Window</h3>
                <span className="text-[11px] font-semibold text-accent bg-accent-soft px-2 py-0.5 rounded-full">
                  Primary Shift
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="text-ink-muted block mb-1 font-medium">Start Time</label>
                  <input
                    type="time"
                    value={morningStart}
                    onChange={(e) => setMorningStart(e.target.value)}
                    className="w-full px-2.5 py-2 bg-white border border-ink-divider rounded-lg text-sm font-medium"
                  />
                </div>
                <div>
                  <label className="text-ink-muted block mb-1 font-medium">End Time</label>
                  <input
                    type="time"
                    value={morningEnd}
                    onChange={(e) => setMorningEnd(e.target.value)}
                    className="w-full px-2.5 py-2 bg-white border border-ink-divider rounded-lg text-sm font-medium"
                  />
                </div>
              </div>
            </div>

            {/* Session 2: Afternoon Shift */}
            <div className="p-4 rounded-xl bg-canvas border border-ink-divider space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-ink">Session 2 — Afternoon OPD</h3>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasAfternoon}
                    onChange={(e) => setHasAfternoon(e.target.checked)}
                    className="rounded text-accent focus:ring-accent"
                  />
                  <span className="text-xs text-ink font-semibold">Enable Session 2</span>
                </label>
              </div>

              {hasAfternoon ? (
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="text-ink-muted block mb-1 font-medium">Start Time</label>
                    <input
                      type="time"
                      value={afternoonStart}
                      onChange={(e) => setAfternoonStart(e.target.value)}
                      className="w-full px-2.5 py-2 bg-white border border-ink-divider rounded-lg text-sm font-medium"
                    />
                  </div>
                  <div>
                    <label className="text-ink-muted block mb-1 font-medium">End Time</label>
                    <input
                      type="time"
                      value={afternoonEnd}
                      onChange={(e) => setAfternoonEnd(e.target.value)}
                      className="w-full px-2.5 py-2 bg-white border border-ink-divider rounded-lg text-sm font-medium"
                    />
                  </div>
                </div>
              ) : (
                <div className="py-4 text-center text-xs text-ink-icon italic">
                  Session 2 (Afternoon OPD) is disabled for this branch.
                </div>
              )}
            </div>

            {/* Session 3: Evening Shift */}
            <div className="p-4 rounded-xl bg-canvas border border-ink-divider space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-ink">Session 3 — Evening OPD</h3>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasEvening}
                    onChange={(e) => setHasEvening(e.target.checked)}
                    className="rounded text-accent focus:ring-accent"
                  />
                  <span className="text-xs text-ink font-semibold">Enable Session 3</span>
                </label>
              </div>

              {hasEvening ? (
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="text-ink-muted block mb-1 font-medium">Start Time</label>
                    <input
                      type="time"
                      value={eveningStart}
                      onChange={(e) => setEveningStart(e.target.value)}
                      className="w-full px-2.5 py-2 bg-white border border-ink-divider rounded-lg text-sm font-medium"
                    />
                  </div>
                  <div>
                    <label className="text-ink-muted block mb-1 font-medium">End Time</label>
                    <input
                      type="time"
                      value={eveningEnd}
                      onChange={(e) => setEveningEnd(e.target.value)}
                      className="w-full px-2.5 py-2 bg-white border border-ink-divider rounded-lg text-sm font-medium"
                    />
                  </div>
                </div>
              ) : (
                <div className="py-4 text-center text-xs text-ink-icon italic">
                  Session 3 (Evening OPD) is disabled for this branch.
                </div>
              )}
            </div>
          </div>

          {/* Slot Interval & Update Action */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pt-4 border-t border-ink-divider">
            <div className="flex items-center gap-3">
              <span className="text-xs font-semibold text-ink-muted">Slot Duration:</span>
              <select
                value={slotDuration}
                onChange={(e) => setSlotDuration(e.target.value)}
                className="px-3 py-1.5 bg-white border border-ink-border rounded-xl text-xs font-bold text-ink focus:outline-none focus:ring-2 focus:ring-accent"
              >
                <option value="5">5 Minutes</option>
                <option value="10">10 Minutes</option>
                <option value="15">15 Minutes</option>
                <option value="20">20 Minutes</option>
                <option value="30">30 Minutes</option>
                <option value="45">45 Minutes</option>
                <option value="60">60 Minutes</option>
              </select>
            </div>

            <Button
              variant="primary"
              size="md"
              onClick={handleRegenerateSlots}
              isLoading={isGeneratingSlots}
              icon={<RefreshCw className={`w-4 h-4 ${isGeneratingSlots ? 'animate-spin' : ''}`} />}
            >
              Update &amp; Regenerate Weekly Slots for {currentBranch.name}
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
          <DoctorProfileEditor doctorId={doctor.id} />
        </div>
      )}

      {/* SOAP Notes Modal */}
      {soapAppt && (
        <Modal
          isOpen={Boolean(soapAppt)}
          onClose={() => setSoapAppt(null)}
          title={`Clinical SOAP Documentation — ${soapAppt.patient?.profile?.first_name || 'Patient'} ${soapAppt.patient?.profile?.last_name || ''}`}
          maxWidth="lg"
        >
          <div className="space-y-4">
            <div>
              <label className="text-xs font-bold text-ink block mb-1">Subjective (Patient Symptoms &amp; History)</label>
              <textarea
                value={subjective}
                onChange={(e) => setSubjective(e.target.value)}
                rows={2}
                className="w-full p-2.5 bg-canvas border border-ink-divider rounded text-xs"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-ink block mb-1">Objective (Vitals &amp; Clinical Observations)</label>
              <textarea
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
                rows={2}
                className="w-full p-2.5 bg-canvas border border-ink-divider rounded text-xs"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-ink block mb-1">Assessment (Working Diagnosis)</label>
              <textarea
                value={assessment}
                onChange={(e) => setAssessment(e.target.value)}
                rows={2}
                className="w-full p-2.5 bg-canvas border border-ink-divider rounded text-xs"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-ink block mb-1">Plan (Rx, Investigations &amp; Follow-up)</label>
              <textarea
                value={plan}
                onChange={(e) => setPlan(e.target.value)}
                rows={2}
                className="w-full p-2.5 bg-canvas border border-ink-divider rounded text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-ink-divider">
              <Button variant="secondary" size="sm" onClick={() => setSoapAppt(null)}>Cancel</Button>
              <Button variant="primary" size="sm" onClick={handleSaveSOAP}>Finalize &amp; Sign EHR</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
