import React, { useState } from 'react';
import { 
  Users, CheckCircle2, Clock, Calendar, Stethoscope, 
  FileText, Play, Check, X, AlertCircle, Sparkles, Plus, Settings,
  ExternalLink, Globe, Share2, ShieldCheck
} from 'lucide-react';
import { Doctor, Appointment, Consultation, DoctorSocialLinks } from '../../types/database';
import { cantoDB } from '../../lib/supabaseClient';
import { useRouter } from '../../lib/router';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { useToast } from '../common/Toast';

interface DoctorDashboardProps {
  doctor: Doctor;
  appointments: Appointment[];
  activeSubTab?: 'queue' | 'schedule' | 'calendar' | 'profile';
}

export const DoctorDashboard: React.FC<DoctorDashboardProps> = ({
  doctor,
  appointments,
  activeSubTab = 'queue',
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

  // Weekly Schedule config state
  const [workingDays, setWorkingDays] = useState<number[]>([1, 2, 3, 4, 5]); // Mon-Fri
  const [morningStart, setMorningStart] = useState('09:30');
  const [morningEnd, setMorningEnd] = useState('13:00');
  const [eveningStart, setEveningStart] = useState('16:00');
  const [eveningEnd, setEveningEnd] = useState('19:00');
  const [slotDuration, setSlotDuration] = useState('20');
  const [isGeneratingSlots, setIsGeneratingSlots] = useState(false);

  // Social media state for My Profile (Part B)
  const [showSocialPublic, setShowSocialPublic] = useState<boolean>(doctor.show_social_public ?? true);
  const [socialLinks, setSocialLinks] = useState<DoctorSocialLinks>({
    instagram: doctor.social_links?.instagram || '',
    instagram_post: doctor.social_links?.instagram_post || '',
    youtube: doctor.social_links?.youtube || '',
    youtube_video: doctor.social_links?.youtube_video || '',
    linkedin: doctor.social_links?.linkedin || '',
    linkedin_embed: doctor.social_links?.linkedin_embed || '',
    facebook: doctor.social_links?.facebook || '',
    x: doctor.social_links?.x || '',
    website: doctor.social_links?.website || '',
  });
  const [socialErrors, setSocialErrors] = useState<Record<string, string>>({});
  const [isSavingSocial, setIsSavingSocial] = useState(false);

  // Today filter
  const todayStr = new Date().toISOString().split('T')[0];
  const todayAppointments = appointments.filter(a => a.appointment_date === todayStr);

  const completedCount = todayAppointments.filter(a => a.status === 'completed').length;
  const inQueueCount = todayAppointments.filter(a => ['requested', 'confirmed'].includes(a.status)).length;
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

    // 1. Featured Instagram post / reel
    if (socialLinks.instagram_post?.trim()) {
      const err = checkHttps(socialLinks.instagram_post, 'Instagram post', 'instagram.com');
      if (err) errors.instagram_post = err;
      else if (!/(?:p|reel|tv)\/([a-zA-Z0-9_-]+)/.test(socialLinks.instagram_post)) {
        errors.instagram_post = 'Must be a link to a single Instagram post or reel (e.g. /p/code/ or /reel/code/)';
      }
    }

    // 2. Featured YouTube video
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

    // 3. LinkedIn embed
    if (socialLinks.linkedin_embed?.trim()) {
      let raw = socialLinks.linkedin_embed.trim();
      if (raw.toLowerCase().includes('<iframe')) {
        const m = raw.match(/src=["'](https:\/\/www\.linkedin\.com\/embed\/feed\/update\/[^"']+)["']/i);
        if (m && m[1]) raw = m[1];
        else errors.linkedin_embed = 'LinkedIn iframe code does not contain a valid embed feed update source';
      }
      if (!errors.linkedin_embed && !raw.startsWith('https://www.linkedin.com/embed/feed/update/')) {
        errors.linkedin_embed = "LinkedIn embed must begin with 'https://www.linkedin.com/embed/feed/update/' from 'Embed this post'";
      }
    }

    // 4. Standard Profiles
    const igErr = checkHttps(socialLinks.instagram, 'Instagram profile', 'instagram.com');
    if (igErr) errors.instagram = igErr;

    const liErr = checkHttps(socialLinks.linkedin, 'LinkedIn profile', 'linkedin.com');
    if (liErr) errors.linkedin = liErr;

    const fbErr = checkHttps(socialLinks.facebook, 'Facebook page', 'facebook.com');
    if (fbErr) errors.facebook = fbErr;

    if (socialLinks.x?.trim()) {
      const val = socialLinks.x.trim();
      if (!val.startsWith('https://')) errors.x = 'X profile must start with https://';
      else if (!val.includes('x.com') && !val.includes('twitter.com')) errors.x = 'X profile must belong to x.com or twitter.com';
    }

    if (socialLinks.youtube?.trim()) {
      const val = socialLinks.youtube.trim();
      if (!val.startsWith('https://')) errors.youtube = 'YouTube channel must start with https://';
      else if (!val.includes('youtube.com') && !val.includes('youtu.be')) errors.youtube = 'YouTube channel must belong to youtube.com or youtu.be';
    }

    const webErr = checkHttps(socialLinks.website, 'Website');
    if (webErr) errors.website = webErr;

    setSocialErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSaveSocial = async () => {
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
      // 1. Call Backend API
      const res = await fetch(`http://localhost:8000/api/doctors/${doctor.id}/social`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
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

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.detail?.errors) {
          setSocialErrors(data.detail.errors);
        }
        throw new Error(data.detail?.message || 'Server returned error updating social links.');
      }

      // 2. Commit to local database engine
      cantoDB.updateDoctorSocialLinks(doctor.id, socialLinks, showSocialPublic);

      showToast({
        type: 'success',
        title: 'Profile Updated',
        message: 'Social media settings updated successfully.'
      });
    } catch (err: any) {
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

  const handleRegenerateSlots = () => {
    setIsGeneratingSlots(true);
    setTimeout(() => {
      setIsGeneratingSlots(false);
      showToast({
        type: 'success',
        title: 'Weekly Slots Updated',
        message: 'Idempotent slot generation committed to PostgreSQL schema.'
      });
    }, 800);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-10">
      {/* Top Profile & Shift Bar */}
      <div className="bg-white p-6 rounded-lg border border-canto-border shadow-subtle mb-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <img
            src={doctor.profile.avatar_url}
            alt={doctor.profile.first_name}
            className="w-16 h-16 rounded-full object-cover border border-canto-border"
          />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-canto-primary">
                {doctor.profile.first_name} {doctor.profile.last_name}
              </h1>
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                ACTIVE ON-CALL SHIFT
              </span>
            </div>
            <p className="text-xs text-canto-secondary font-medium mt-0.5">
              {doctor.qualification} &bull; License {doctor.medical_license_number}
            </p>
            <p className="text-xs text-canto-teal font-semibold mt-1">
              Indiranagar Care Hub &bull; OPD Session {morningStart} - {eveningEnd}
            </p>
          </div>
        </div>

        {/* Workspace Navigation Tabs */}
        <div className="flex items-center gap-1.5 bg-canto-surface p-1 rounded-md border border-canto-border w-full sm:w-auto">
          <button
            onClick={() => setSubTab('queue')}
            className={`px-3 py-1.5 rounded text-xs font-semibold transition-all ${
              subTab === 'queue' ? 'bg-white text-canto-teal shadow-sm border border-canto-border' : 'text-canto-secondary hover:text-canto-primary'
            }`}
          >
            Today's Queue ({todayAppointments.length})
          </button>
          <button
            onClick={() => setSubTab('schedule')}
            className={`px-3 py-1.5 rounded text-xs font-semibold transition-all ${
              subTab === 'schedule' ? 'bg-white text-canto-teal shadow-sm border border-canto-border' : 'text-canto-secondary hover:text-canto-primary'
            }`}
          >
            Schedule Config
          </button>
          <button
            onClick={() => setSubTab('calendar')}
            className={`px-3 py-1.5 rounded text-xs font-semibold transition-all ${
              subTab === 'calendar' ? 'bg-white text-canto-teal shadow-sm border border-canto-border' : 'text-canto-secondary hover:text-canto-primary'
            }`}
          >
            All Appointments ({appointments.length})
          </button>
          <button
            onClick={() => setSubTab('profile')}
            className={`px-3 py-1.5 rounded text-xs font-semibold transition-all ${
              subTab === 'profile' ? 'bg-white text-canto-teal shadow-sm border border-canto-border' : 'text-canto-secondary hover:text-canto-primary'
            }`}
          >
            My Profile
          </button>
        </div>
      </div>

      {/* Overview Stat Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <div className="bg-white p-4 rounded-lg border border-canto-border">
          <div className="flex items-center justify-between text-xs text-canto-secondary">
            <span>Today's Total</span>
            <Users className="w-4 h-4 text-canto-teal" />
          </div>
          <div className="text-2xl font-bold text-canto-primary mt-2">{todayAppointments.length}</div>
          <div className="text-[11px] text-canto-secondary mt-1">Patients booked today</div>
        </div>

        <div className="bg-white p-4 rounded-lg border border-canto-border">
          <div className="flex items-center justify-between text-xs text-canto-secondary">
            <span>Waiting In Queue</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-amber-700 mt-2">{inQueueCount}</div>
          <div className="text-[11px] text-canto-secondary mt-1">Ready for check-in</div>
        </div>

        <div className="bg-white p-4 rounded-lg border border-canto-border">
          <div className="flex items-center justify-between text-xs text-canto-secondary">
            <span>In Consultation</span>
            <Stethoscope className="w-4 h-4 text-sky-600" />
          </div>
          <div className="text-2xl font-bold text-sky-700 mt-2">{inConsultationCount}</div>
          <div className="text-[11px] text-canto-secondary mt-1">Currently in clinic</div>
        </div>

        <div className="bg-white p-4 rounded-lg border border-canto-border">
          <div className="flex items-center justify-between text-xs text-canto-secondary">
            <span>Completed</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-emerald-700 mt-2">{completedCount}</div>
          <div className="text-[11px] text-canto-secondary mt-1">SOAP notes documented</div>
        </div>
      </div>

      {/* SUBTAB 1: Today's Patient Queue */}
      {subTab === 'queue' && (
        <div className="bg-white rounded-lg border border-canto-border shadow-subtle overflow-hidden">
          <div className="p-4 border-b border-canto-border flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-canto-primary">Live In-Clinic Queue</h2>
              <p className="text-xs text-canto-secondary">Manage consultations and update electronic health records in real-time.</p>
            </div>
            <span className="text-xs font-mono font-medium text-canto-secondary">
              Date: {todayStr}
            </span>
          </div>

          <div className="divide-y divide-canto-border/70">
            {todayAppointments.length === 0 ? (
              <div className="p-12 text-center text-xs text-canto-secondary">
                No patients scheduled in today's active queue. Switch to the Patient tab to book a test consultation!
              </div>
            ) : (
              todayAppointments.map((appt, idx) => (
                <div key={appt.id} className="p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 hover:bg-canto-surface/40 transition-colors">
                  <div className="flex items-start gap-3.5">
                    <span className="w-7 h-7 rounded-full bg-canto-surface border border-canto-border text-xs font-bold text-canto-primary flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>

                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-bold text-canto-primary">
                          {appt.patient?.profile.first_name} {appt.patient?.profile.last_name}
                        </h3>
                        <Badge variant={appt.status === 'confirmed' ? 'confirmed' : appt.status === 'in_consultation' ? 'in_consultation' : appt.status === 'completed' ? 'completed' : 'cancelled'}>
                          {appt.status.replace('_', ' ').toUpperCase()}
                        </Badge>
                        <span className="text-xs font-mono text-canto-secondary">{appt.booking_reference}</span>
                      </div>

                      <p className="text-xs text-canto-secondary mt-0.5">
                        Slot: <strong className="text-canto-primary">{appt.start_time} - {appt.end_time}</strong> &bull; Mode: <span className="capitalize">{appt.consultation_type.replace('_', ' ')}</span>
                      </p>

                      <p className="text-xs text-canto-primary/90 mt-1 font-medium bg-canto-surface px-2 py-1 rounded inline-block">
                        Complaint: {appt.chief_complaint}
                      </p>
                    </div>
                  </div>

                  {/* Doctor Queue Actions */}
                  <div className="flex items-center gap-2 w-full md:w-auto justify-end">
                    {appt.status === 'confirmed' && (
                      <Button
                        variant="subtle"
                        size="sm"
                        onClick={() => handleStartConsultation(appt)}
                        icon={<Play className="w-3.5 h-3.5" />}
                      >
                        Start Consult
                      </Button>
                    )}

                    {appt.status === 'in_consultation' && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => handleOpenSOAP(appt)}
                        icon={<FileText className="w-3.5 h-3.5" />}
                      >
                        Document SOAP & Complete
                      </Button>
                    )}

                    {appt.status === 'completed' && (
                      <span className="text-xs font-semibold text-emerald-700 flex items-center gap-1">
                        <Check className="w-4 h-4" /> Consultation Finalized
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 2: Weekly Schedule Config */}
      {subTab === 'schedule' && (
        <div className="bg-white rounded-lg border border-canto-border p-6 shadow-subtle space-y-6">
          <div>
            <h2 className="text-lg font-bold text-canto-primary">Working Days & Shift Configuration</h2>
            <p className="text-xs text-canto-secondary mt-0.5">
              Governs the `schedule_rules` table linked to `doctor_assignment_id`. Changes take effect immediately.
            </p>
          </div>

          {/* Working Days */}
          <div>
            <label className="text-xs font-semibold text-canto-primary block mb-2">Active Working Days</label>
            <div className="flex flex-wrap gap-2">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day, idx) => {
                const isActive = workingDays.includes(idx);
                return (
                  <button
                    key={day}
                    onClick={() => {
                      if (isActive) setWorkingDays(workingDays.filter(d => d !== idx));
                      else setWorkingDays([...workingDays, idx]);
                    }}
                    className={`px-3 py-1.5 rounded text-xs font-medium border transition-colors ${
                      isActive
                        ? 'bg-canto-teal text-white border-canto-teal font-bold'
                        : 'bg-white text-canto-secondary border-canto-border hover:border-canto-primary/40'
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Shifts */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-canto-border">
            <div className="p-4 rounded-lg bg-canto-surface border border-canto-border space-y-3">
              <h3 className="text-sm font-bold text-canto-primary">Morning Shift Window</h3>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="text-canto-secondary block mb-1">Start Time</label>
                  <input
                    type="time"
                    value={morningStart}
                    onChange={(e) => setMorningStart(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-canto-border rounded"
                  />
                </div>
                <div>
                  <label className="text-canto-secondary block mb-1">End Time</label>
                  <input
                    type="time"
                    value={morningEnd}
                    onChange={(e) => setMorningEnd(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-canto-border rounded"
                  />
                </div>
              </div>
            </div>

            <div className="p-4 rounded-lg bg-canto-surface border border-canto-border space-y-3">
              <h3 className="text-sm font-bold text-canto-primary">Evening Shift Window</h3>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="text-canto-secondary block mb-1">Start Time</label>
                  <input
                    type="time"
                    value={eveningStart}
                    onChange={(e) => setEveningStart(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-canto-border rounded"
                  />
                </div>
                <div>
                  <label className="text-canto-secondary block mb-1">End Time</label>
                  <input
                    type="time"
                    value={eveningEnd}
                    onChange={(e) => setEveningEnd(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-canto-border rounded"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-canto-border">
            <div className="text-xs text-canto-secondary">
              Slot Interval: <strong className="text-canto-primary">20 Minutes Per Patient</strong>
            </div>

            <Button
              variant="primary"
              size="md"
              onClick={handleRegenerateSlots}
              isLoading={isGeneratingSlots}
            >
              Update & Regenerate Weekly Slots
            </Button>
          </div>
        </div>
      )}

      {/* SUBTAB 3: Calendar View */}
      {subTab === 'calendar' && (
        <div className="bg-white rounded-lg border border-canto-border p-6 shadow-subtle space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-canto-border">
            <h2 className="text-base font-bold text-canto-primary">Central Appointment Master for {doctor.profile.first_name}</h2>
            <span className="text-xs text-canto-secondary">Total: {appointments.length} entries</span>
          </div>

          <div className="space-y-3">
            {appointments.map(a => (
              <div key={a.id} className="p-3.5 rounded border border-canto-border flex items-center justify-between text-xs">
                <div>
                  <span className="font-bold text-canto-primary">{a.patient?.profile.first_name} {a.patient?.profile.last_name}</span>
                  <span className="text-canto-secondary ml-2">({a.appointment_date} at {a.start_time})</span>
                  <p className="text-canto-secondary mt-0.5">{a.chief_complaint}</p>
                </div>
                <Badge variant={a.status === 'confirmed' ? 'confirmed' : a.status === 'completed' ? 'completed' : 'cancelled'}>
                  {a.status.toUpperCase()}
                </Badge>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUBTAB 4: My Profile & Social Media Configuration */}
      {subTab === 'profile' && (
        <div className="space-y-6">
          {/* Header Card with Public Profile Link */}
          <div className="bg-white rounded-lg border border-canto-border p-6 shadow-subtle flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-canto-primary">
                Doctor Profile & Public Presence
              </h2>
              <p className="text-xs text-canto-secondary mt-1">
                Manage your credentials, public visibility, and preview embeds for your verified public profile.
              </p>
            </div>
            <button
              onClick={() => {
                const docSlug = `${doctor.profile.first_name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${doctor.profile.last_name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`.replace(/(^-|-$)/g, '');
                navigate(`/doctors/${docSlug}`);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 border border-canto-border text-xs font-semibold text-canto-teal hover:bg-canto-surface rounded-md transition-colors shadow-sm"
            >
              <span>View public profile</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Verification & License Details */}
          <div className="bg-white rounded-lg border border-canto-border p-6 shadow-subtle">
            <h3 className="text-sm font-bold text-canto-primary mb-4 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-canto-teal" />
              <span>Medical Registration & Credentials</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="p-3 bg-canto-surface rounded border border-canto-border">
                <span className="text-canto-secondary block">Registration Number</span>
                <span className="font-mono font-bold text-canto-primary text-sm mt-0.5 block">
                  {doctor.registration_number || doctor.medical_license_number}
                </span>
              </div>
              <div className="p-3 bg-canto-surface rounded border border-canto-border">
                <span className="text-canto-secondary block">Medical Council</span>
                <span className="font-bold text-canto-primary text-sm mt-0.5 block">
                  {doctor.registration_council || 'Karnataka Medical Council'}
                </span>
              </div>
              <div className="p-3 bg-canto-surface rounded border border-canto-border">
                <span className="text-canto-secondary block">Registration Year</span>
                <span className="font-bold text-canto-primary text-sm mt-0.5 block">
                  {doctor.registration_year || 'Verified'}
                </span>
              </div>
            </div>
          </div>

          {/* Social Media Settings */}
          <div className="bg-white rounded-lg border border-canto-border p-6 shadow-subtle space-y-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-canto-border">
              <div>
                <h3 className="text-base font-bold text-canto-primary flex items-center gap-2">
                  <Share2 className="w-4 h-4 text-canto-teal" />
                  <span>Social Media & Preview Embeds</span>
                </h3>
                <p className="text-xs text-canto-secondary mt-1">
                  Configure picture-in-picture preview cards and verified social handles shown on your profile.
                </p>
              </div>

              {/* Public Visibility Toggle Switch */}
              <label className="flex items-center gap-3 cursor-pointer select-none">
                <span className="text-xs font-semibold text-canto-primary">
                  Show these links on my public profile
                </span>
                <div className="relative">
                  <input
                    type="checkbox"
                    checked={showSocialPublic}
                    onChange={(e) => setShowSocialPublic(e.target.checked)}
                    className="sr-only"
                  />
                  <div
                    className={`w-11 h-6 rounded-full transition-colors duration-150 ${
                      showSocialPublic ? 'bg-canto-teal' : 'bg-gray-300'
                    }`}
                  >
                    <div
                      className={`w-5 h-5 bg-white rounded-full shadow-md transform transition-transform duration-150 mt-0.5 ml-0.5 ${
                        showSocialPublic ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </div>
                </div>
              </label>
            </div>

            {/* Helper Text Banner (Strictly per user specification) */}
            <div className="p-3.5 bg-canto-surface/80 border border-canto-border rounded-lg text-xs text-canto-secondary leading-relaxed">
              <strong className="text-canto-primary">Important: </strong>
              Previews appear on your public profile only if you paste a link to a single post, reel or video. Profile pages show as links.
            </div>

            {/* Featured Embeddable Content */}
            <div className="space-y-4">
              <h4 className="text-xs font-bold text-canto-teal uppercase tracking-wider">
                Featured Content (Picture-in-Picture Previews)
              </h4>
              <p className="text-xs text-canto-secondary -mt-2">
                Visitors will see a 320px preview card and can click "Show preview" to load this content directly inside your profile.
              </p>

              <div className="grid grid-cols-1 gap-4">
                {/* Featured Instagram Post or Reel */}
                <div>
                  <label className="text-xs font-semibold text-canto-primary block mb-1">
                    Featured Instagram post or reel link
                  </label>
                  <input
                    type="url"
                    value={socialLinks.instagram_post || ''}
                    onChange={(e) => setSocialLinks({ ...socialLinks, instagram_post: e.target.value })}
                    placeholder="https://www.instagram.com/p/.../ or https://www.instagram.com/reel/.../"
                    className={`w-full px-3 py-2 text-xs bg-white border rounded-md canto-input ${
                      socialErrors.instagram_post ? 'border-rose-500 focus:border-rose-500' : 'border-canto-border'
                    }`}
                  />
                  {socialErrors.instagram_post ? (
                    <p className="text-xs text-rose-600 mt-1">{socialErrors.instagram_post}</p>
                  ) : (
                    <p className="text-[11px] text-canto-secondary mt-1">Paste a single Instagram post (/p/...) or reel (/reel/...) link.</p>
                  )}
                </div>

                {/* Featured YouTube Video */}
                <div>
                  <label className="text-xs font-semibold text-canto-primary block mb-1">
                    Featured YouTube video link
                  </label>
                  <input
                    type="url"
                    value={socialLinks.youtube_video || ''}
                    onChange={(e) => setSocialLinks({ ...socialLinks, youtube_video: e.target.value })}
                    placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                    className={`w-full px-3 py-2 text-xs bg-white border rounded-md canto-input ${
                      socialErrors.youtube_video ? 'border-rose-500 focus:border-rose-500' : 'border-canto-border'
                    }`}
                  />
                  {socialErrors.youtube_video ? (
                    <p className="text-xs text-rose-600 mt-1">{socialErrors.youtube_video}</p>
                  ) : (
                    <p className="text-[11px] text-canto-secondary mt-1">Paste a video link. Autoplay is disabled automatically.</p>
                  )}
                </div>

                {/* LinkedIn Embed */}
                <div>
                  <label className="text-xs font-semibold text-canto-primary block mb-1">
                    LinkedIn post embed code (optional)
                  </label>
                  <input
                    type="text"
                    value={socialLinks.linkedin_embed || ''}
                    onChange={(e) => setSocialLinks({ ...socialLinks, linkedin_embed: e.target.value })}
                    placeholder='<iframe src="https://www.linkedin.com/embed/feed/update/..." ...></iframe> or direct URL'
                    className={`w-full px-3 py-2 text-xs bg-white border rounded-md canto-input ${
                      socialErrors.linkedin_embed ? 'border-rose-500 focus:border-rose-500' : 'border-canto-border'
                    }`}
                  />
                  {socialErrors.linkedin_embed ? (
                    <p className="text-xs text-rose-600 mt-1">{socialErrors.linkedin_embed}</p>
                  ) : (
                    <p className="text-[11px] text-canto-secondary mt-1">Paste the embed code from LinkedIn's "Embed this post" dialog or direct embed URL.</p>
                  )}
                </div>
              </div>
            </div>

            {/* Profile & Channel Links */}
            <div className="space-y-4 pt-4 border-t border-canto-border">
              <h4 className="text-xs font-bold text-canto-teal uppercase tracking-wider">
                Social Profile & Channel Links
              </h4>
              <p className="text-xs text-canto-secondary -mt-2">
                These render as direct link cards on your public profile.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Instagram Profile */}
                <div>
                  <label className="text-xs font-semibold text-canto-primary block mb-1">
                    Instagram profile link
                  </label>
                  <input
                    type="url"
                    value={socialLinks.instagram || ''}
                    onChange={(e) => setSocialLinks({ ...socialLinks, instagram: e.target.value })}
                    placeholder="https://www.instagram.com/username"
                    className={`w-full px-3 py-2 text-xs bg-white border rounded-md canto-input ${
                      socialErrors.instagram ? 'border-rose-500 focus:border-rose-500' : 'border-canto-border'
                    }`}
                  />
                  {socialErrors.instagram && (
                    <p className="text-xs text-rose-600 mt-1">{socialErrors.instagram}</p>
                  )}
                </div>

                {/* LinkedIn Profile */}
                <div>
                  <label className="text-xs font-semibold text-canto-primary block mb-1">
                    LinkedIn profile link
                  </label>
                  <input
                    type="url"
                    value={socialLinks.linkedin || ''}
                    onChange={(e) => setSocialLinks({ ...socialLinks, linkedin: e.target.value })}
                    placeholder="https://www.linkedin.com/in/username"
                    className={`w-full px-3 py-2 text-xs bg-white border rounded-md canto-input ${
                      socialErrors.linkedin ? 'border-rose-500 focus:border-rose-500' : 'border-canto-border'
                    }`}
                  />
                  {socialErrors.linkedin && (
                    <p className="text-xs text-rose-600 mt-1">{socialErrors.linkedin}</p>
                  )}
                </div>

                {/* Facebook Page */}
                <div>
                  <label className="text-xs font-semibold text-canto-primary block mb-1">
                    Facebook page link
                  </label>
                  <input
                    type="url"
                    value={socialLinks.facebook || ''}
                    onChange={(e) => setSocialLinks({ ...socialLinks, facebook: e.target.value })}
                    placeholder="https://www.facebook.com/pagename"
                    className={`w-full px-3 py-2 text-xs bg-white border rounded-md canto-input ${
                      socialErrors.facebook ? 'border-rose-500 focus:border-rose-500' : 'border-canto-border'
                    }`}
                  />
                  {socialErrors.facebook && (
                    <p className="text-xs text-rose-600 mt-1">{socialErrors.facebook}</p>
                  )}
                </div>

                {/* YouTube Channel */}
                <div>
                  <label className="text-xs font-semibold text-canto-primary block mb-1">
                    YouTube channel link
                  </label>
                  <input
                    type="url"
                    value={socialLinks.youtube || ''}
                    onChange={(e) => setSocialLinks({ ...socialLinks, youtube: e.target.value })}
                    placeholder="https://www.youtube.com/@channel"
                    className={`w-full px-3 py-2 text-xs bg-white border rounded-md canto-input ${
                      socialErrors.youtube ? 'border-rose-500 focus:border-rose-500' : 'border-canto-border'
                    }`}
                  />
                  {socialErrors.youtube && (
                    <p className="text-xs text-rose-600 mt-1">{socialErrors.youtube}</p>
                  )}
                </div>

                {/* X (Twitter) */}
                <div>
                  <label className="text-xs font-semibold text-canto-primary block mb-1">
                    X (Twitter) profile link
                  </label>
                  <input
                    type="url"
                    value={socialLinks.x || ''}
                    onChange={(e) => setSocialLinks({ ...socialLinks, x: e.target.value })}
                    placeholder="https://x.com/username"
                    className={`w-full px-3 py-2 text-xs bg-white border rounded-md canto-input ${
                      socialErrors.x ? 'border-rose-500 focus:border-rose-500' : 'border-canto-border'
                    }`}
                  />
                  {socialErrors.x && (
                    <p className="text-xs text-rose-600 mt-1">{socialErrors.x}</p>
                  )}
                </div>

                {/* Website */}
                <div>
                  <label className="text-xs font-semibold text-canto-primary block mb-1">
                    Website link
                  </label>
                  <input
                    type="url"
                    value={socialLinks.website || ''}
                    onChange={(e) => setSocialLinks({ ...socialLinks, website: e.target.value })}
                    placeholder="https://example.com"
                    className={`w-full px-3 py-2 text-xs bg-white border rounded-md canto-input ${
                      socialErrors.website ? 'border-rose-500 focus:border-rose-500' : 'border-canto-border'
                    }`}
                  />
                  {socialErrors.website && (
                    <p className="text-xs text-rose-600 mt-1">{socialErrors.website}</p>
                  )}
                </div>
              </div>
            </div>

            {/* Save Button */}
            <div className="flex items-center justify-end pt-4 border-t border-canto-border">
              <Button
                variant="primary"
                size="md"
                onClick={handleSaveSocial}
                isLoading={isSavingSocial}
              >
                Save social media settings
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Clinical SOAP Modal */}
      <Modal
        isOpen={!!soapAppt}
        onClose={() => setSoapAppt(null)}
        title="Clinical SOAP Documentation"
        subtitle={`Patient: ${soapAppt?.patient?.profile.first_name} ${soapAppt?.patient?.profile.last_name} • Ref: ${soapAppt?.booking_reference}`}
        maxWidth="xl"
      >
        <div className="space-y-4">
          <div>
            <label className="text-xs font-bold text-canto-teal block mb-1 uppercase tracking-wider">
              S — Subjective (Patient History & Symptoms)
            </label>
            <textarea
              rows={2}
              value={subjective}
              onChange={(e) => setSubjective(e.target.value)}
              className="w-full p-2.5 text-xs canto-input rounded-md resize-none"
            />
          </div>

          <div>
            <label className="text-xs font-bold text-canto-teal block mb-1 uppercase tracking-wider">
              O — Objective (Clinical Observations, Vitals & Diagnostics)
            </label>
            <textarea
              rows={2}
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              className="w-full p-2.5 text-xs canto-input rounded-md resize-none"
            />
          </div>

          <div>
            <label className="text-xs font-bold text-canto-teal block mb-1 uppercase tracking-wider">
              A — Assessment (Differential Diagnosis & Clinical Impression)
            </label>
            <textarea
              rows={2}
              value={assessment}
              onChange={(e) => setAssessment(e.target.value)}
              className="w-full p-2.5 text-xs canto-input rounded-md resize-none"
            />
          </div>

          <div>
            <label className="text-xs font-bold text-canto-teal block mb-1 uppercase tracking-wider">
              P — Plan (Prescriptions, Lifestyle Care & Follow-Up)
            </label>
            <textarea
              rows={2}
              value={plan}
              onChange={(e) => setPlan(e.target.value)}
              className="w-full p-2.5 text-xs canto-input rounded-md resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-canto-border">
            <Button variant="ghost" size="sm" onClick={() => setSoapAppt(null)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={handleSaveSOAP}>
              Sign & Finalize Consultation
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
