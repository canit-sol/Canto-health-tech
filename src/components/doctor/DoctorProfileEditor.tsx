import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Building2, Users, Calendar, MapPin, Phone, Mail, 
  ExternalLink, CheckCircle2, Clock, AlertCircle, 
  FileText, ShieldCheck, Stethoscope, Activity, ArrowRight, 
  Sparkles, Filter, RefreshCw, Lock, Plus, Search, 
  Download, Edit, Trash2, Eye, Send, MessageSquare, 
  Heart, ChevronDown, Check, X, Award, Shield, UserCheck, 
  Layers, CalendarCheck, ArrowLeft, Globe, Share2, 
  AlertTriangle, Save, Upload, Info
} from 'lucide-react';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { useRouter } from '../../lib/router';
import { useToast } from '../common/Toast';
import { Drawer } from '../common/Drawer';
import { MultiSelectPicker } from '../common/MultiSelectPicker';
import { SpecialityChipsField } from '../common/SpecialityChipsField';
import { ImageFileUpload } from '../common/ImageFileUpload';
import { SocialLinkPills } from '../ui/SocialLinkPills';
import {
  DoctorSocialLinks as DoctorSocialIconLinks,
  validateHttpsSocialUrl,
} from '../common/DoctorSocialLinks';
import { HospitalAdminSession } from '../../types/database';

export type EditorTab = 
  | 'personal'
  | 'qualifications'
  | 'clinical'
  | 'affiliations'
  | 'public_profile';

export interface DoctorProfileEditorProps {
  doctorId: string | number;
  initialHospitalSlug?: string;
  adminSession?: HospitalAdminSession | null;
  mode?: 'hospital_admin' | 'doctor';
  onBack?: () => void;
  onSaved?: () => void;
  initialTab?: EditorTab;
}


interface QualificationItem {
  id?: string;
  degree: string;
  institution: string;
  year: number;
  field: string;
}

interface BranchAffiliation {
  branch_id: number | string;
  branch_name: string;
  code: string;
  address?: string;
  city?: string;
  phone?: string;
  consultation_fee: number | null;
  designation: string;
  is_active: boolean;
  working_days: string[];
  slot_duration: number;
  sessions: Array<{
    session: string;
    start_time: string;
    end_time: string;
    slot_duration?: number;
  }>;
  break_start_time?: string;
  break_end_time?: string;
  exceptions?: Array<{
    date: string;
    reason: string;
    action: string;
  }>;
}

interface HospitalAffiliationGroup {
  hospital_id: number;
  hospital_name: string;
  hospital_code: string;
  hospital_slug: string;
  branches: BranchAffiliation[];
}

export const DoctorProfileEditor: React.FC<DoctorProfileEditorProps> = ({
  doctorId,
  initialHospitalSlug,
  adminSession,
  mode = 'hospital_admin',
  onBack,
  onSaved,
  initialTab
}) => {
  const { showToast } = useToast();
  const { navigate } = useRouter();

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  // Active section tab defaults to affiliations if managing as hospital admin
  const [activeTab, setActiveTab] = useState<EditorTab>(
    initialTab || (mode === 'hospital_admin' ? 'affiliations' : 'personal')
  );

  // Form State
  // Section A: Personal
  const [personalName, setPersonalName] = useState('');
  const [personalTitle, setPersonalTitle] = useState('Dr.');
  const [personalDesignation, setPersonalDesignation] = useState('');
  const [personalAvatar, setPersonalAvatar] = useState('');
  const [personalEmail, setPersonalEmail] = useState('');
  const [personalPhone, setPersonalPhone] = useState('');
  const [personalIsActive, setPersonalIsActive] = useState(true);
  const [personalTimeOffUntil, setPersonalTimeOffUntil] = useState('');

  // Section B: Qualifications
  const [qualHeadline, setQualHeadline] = useState('');
  const [qualExperience, setQualExperience] = useState(10);
  const [qualRegNumber, setQualRegNumber] = useState('');
  const [qualRegCouncil, setQualRegCouncil] = useState('');
  const [qualRegYear, setQualRegYear] = useState(2015);
  const [qualRegVerified, setQualRegVerified] = useState(false);
  const [qualItems, setQualItems] = useState<QualificationItem[]>([]);
  const [awards, setAwards] = useState<string[]>([]);
  const [memberships, setMemberships] = useState<string[]>([]);
  const [newAwardInput, setNewAwardInput] = useState('');
  const [newMembershipInput, setNewMembershipInput] = useState('');
  const [originalRegNumber, setOriginalRegNumber] = useState('');

  // Section C: Specialities
  const [primarySpecId, setPrimarySpecId] = useState<number | string | null>(null);
  const [primarySpecName, setPrimarySpecName] = useState('');
  const [additionalSpecs, setAdditionalSpecs] = useState<Array<{ speciality_id: any; name: string }>>([]);
  const [isPickingSpecialities, setIsPickingSpecialities] = useState(false);

  // Section D: Clinical Profile
  const [bio, setBio] = useState('');
  const [clinicalBackground, setClinicalBackground] = useState('');
  const [areasOfExpertise, setAreasOfExpertise] = useState<string[]>([]);
  const [conditionsTreated, setConditionsTreated] = useState<string[]>([]);
  const [proceduresOffered, setProceduresOffered] = useState<string[]>([]);
  const [languages, setLanguages] = useState<string[]>(['English', 'Hindi']);
  const [newExpertiseInput, setNewExpertiseInput] = useState('');
  const [newConditionInput, setNewConditionInput] = useState('');
  const [newProcedureInput, setNewProcedureInput] = useState('');

  // Section E & F: Affiliations & Schedules
  const [affiliations, setAffiliations] = useState<HospitalAffiliationGroup[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string | number>('');

  // Schedule editing state for selected branch
  const [activeWorkingDays, setActiveWorkingDays] = useState<string[]>(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
  const [morningStart, setMorningStart] = useState('09:30');
  const [morningEnd, setMorningEnd] = useState('13:00');
  const [hasMorningSession, setHasMorningSession] = useState(true);
  const [eveningStart, setEveningStart] = useState('16:00');
  const [eveningEnd, setEveningEnd] = useState('19:30');
  const [hasEveningSession, setHasEveningSession] = useState(true);
  const [slotDuration, setSlotDuration] = useState(20);
  const [breakStart, setBreakStart] = useState('13:30');
  const [breakEnd, setBreakEnd] = useState('14:30');

  // Section G: Consultation & Follow-up
  const [baseFee, setBaseFee] = useState<number | null>(null);
  const [followUpEligible, setFollowUpEligible] = useState(true);
  const [followUpDays, setFollowUpDays] = useState(14);
  const [followUpFeeType, setFollowUpFeeType] = useState('free');
  const [followUpFeeAmount, setFollowUpFeeAmount] = useState(0);
  const [followUpPolicyNotes, setFollowUpPolicyNotes] = useState('');

  // Section H: Public Presence & Media
  const [website, setWebsite] = useState('');
  const [instagram, setInstagram] = useState('');
  const [instagramUsername, setInstagramUsername] = useState('');
  const [instagramDisplayName, setInstagramDisplayName] = useState('');
  const [instagramFollowersCount, setInstagramFollowersCount] = useState('');
  const [instagramFollowingCount, setInstagramFollowingCount] = useState('');
  const [instagramBio, setInstagramBio] = useState('');
  const [instagramPost, setInstagramPost] = useState('');
  const [facebook, setFacebook] = useState('');
  const [youtube, setYoutube] = useState('');
  const [youtubeVideo, setYoutubeVideo] = useState('');
  const [linkedin, setLinkedin] = useState('');
  const [linkedinEmbed, setLinkedinEmbed] = useState('');
  const [twitterX, setTwitterX] = useState('');
  const [showSocialPublic, setShowSocialPublic] = useState(true);
  const [publicContactEmail, setPublicContactEmail] = useState('');
  const [publicContactPhone, setPublicContactPhone] = useState('');

  // Options from server
  const [availableHospitals, setAvailableHospitals] = useState<any[]>([]);
  const [availableBranches, setAvailableBranches] = useState<any[]>([]);
  const [availableSpecialities, setAvailableSpecialities] = useState<any[]>([]);
  const [permissions, setPermissions] = useState<any>({
    can_edit_personal: true,
    can_edit_qualifications: true,
    can_edit_clinical: true,
    can_verify_credentials: false,
    can_manage_all_hospitals: false,
    scoped_hospital_id: null,
    scoped_hospital_name: '',
    viewer_role: mode
  });

  // Modal state for assigning doctor to another branch within authorized hospital
  const [isAssignBranchModalOpen, setIsAssignBranchModalOpen] = useState(false);
  const [targetHospitalForNewBranch, setTargetHospitalForNewBranch] = useState<number | null>(null);
  const [newBranchToAssignId, setNewBranchToAssignId] = useState<string | number>('');
  const [newBranchFee, setNewBranchFee] = useState<string>('');
  const [newBranchDesignation, setNewBranchDesignation] = useState('');
  const [newBranchDays, setNewBranchDays] = useState<string[]>(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);

  // Doctor slug for public view link
  const doctorSlug = useMemo(() => {
    const raw = personalName.replace(/Dr\.?/gi, '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
    return raw || `doc-${doctorId}`;
  }, [personalName, doctorId]);

  const isDoctorSessionMode =
    mode === 'doctor' ||
    (adminSession as any)?.role === 'doctor' ||
    (!adminSession?.token &&
      typeof window !== 'undefined' &&
      Boolean(sessionStorage.getItem('canto_doctor_session') || localStorage.getItem('canto_doctor_session')));

  const getAuthToken = (): string | undefined => {
    if (isDoctorSessionMode) {
      if (typeof window !== 'undefined') {
        const docStored = sessionStorage.getItem('canto_doctor_session') || localStorage.getItem('canto_doctor_session');
        if (docStored) {
          try {
            const parsed = JSON.parse(docStored);
            if (parsed?.token) return parsed.token;
          } catch {
            // ignore
          }
        }
      }
      if ((adminSession as any)?.role === 'doctor' && adminSession?.token) return adminSession.token;
      return undefined;
    }
    if (adminSession?.token) return adminSession.token;
    if (typeof window === 'undefined') return undefined;
    const keys = ['canto_hospital_admin_session', 'canto_developer_session', 'canto_doctor_session'];
    for (const key of keys) {
      const stored = sessionStorage.getItem(key) || localStorage.getItem(key);
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (parsed?.token) return parsed.token;
        } catch {
          // ignore malformed storage
        }
      }
    }
    return undefined;
  };

  const redirectExpiredDoctorSession = () => {
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('canto_doctor_session');
      localStorage.removeItem('canto_doctor_session');
    }
    showToast({
      type: 'error',
      title: 'Session Expired',
      message: 'Your doctor session has expired. Please sign in again.',
    });
    navigate('/login', { replace: true });
  };

  // Load complete doctor profile
  const fetchCompleteProfile = async () => {
    setIsLoading(true);
    setLoadError('');
    try {
      const headers: Record<string, string> = {};
      const token = getAuthToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      } else if (isDoctorSessionMode) {
        redirectExpiredDoctorSession();
        return;
      }

      if (isDoctorSessionMode) {
        const [res, optsRes] = await Promise.all([
          fetch(apiUrl(`/api/doctors/${encodeURIComponent(String(doctorId))}`), { headers }),
          fetch(apiUrl(`/api/doctors/${encodeURIComponent(String(doctorId))}/hospital-options`), { headers }),
        ]);
        if (res.status === 401 || optsRes.status === 401) {
          redirectExpiredDoctorSession();
          return;
        }
        if (!res.ok) {
          throw await extractApiError(res, `Failed to load doctor profile (HTTP ${res.status})`);
        }
        const doc = await res.json();
        const opts = optsRes.ok ? await optsRes.json().catch(() => ({})) : {};
        const hospSpecs = Array.isArray(opts.specialities) ? opts.specialities : [];
        const hospBranches = Array.isArray(opts.branches) ? opts.branches : [];
        setAvailableSpecialities(hospSpecs.map((s: any) => ({ speciality_id: s.id, id: s.id, name: s.name })));
        setAvailableBranches(hospBranches);

        const prof = doc.profile || {};
        const fullName = `${prof.first_name || ''} ${prof.last_name || ''}`.trim() || prof.email || '';
        setPersonalName(fullName);
        setPersonalTitle('Dr.');
        setPersonalDesignation('Consultant Specialist');
        setPersonalAvatar(prof.avatar_url || '');
        setPersonalEmail(prof.email || '');
        setPersonalPhone(prof.phone || '');
        setPersonalIsActive(doc.login_active !== false);
        setQualHeadline(doc.qualification || '');
        setQualExperience(doc.experience_years ?? 5);
        setQualRegNumber(doc.medical_license_number || '');
        setOriginalRegNumber(doc.medical_license_number || '');
        setBio(doc.bio || '');
        const specs: any[] = Array.isArray(doc.specialities) ? doc.specialities : [];
        const primary = specs[0];
        setPrimarySpecId(primary?.id || null);
        setPrimarySpecName(primary?.name || '');
        setAdditionalSpecs(
          specs.slice(1).map((s: any) => ({ speciality_id: s.id, name: s.name }))
        );
        const assigns: any[] = Array.isArray(doc.assignments) ? doc.assignments : [];
        if (opts.hospital_id) {
          setAffiliations([
            {
              hospital_id: opts.hospital_id,
              hospital_name: opts.hospital_name || 'Hospital',
              hospital_code: opts.hospital_code || '',
              hospital_slug: opts.hospital_slug || '',
              branches: assigns.map((a: any) => ({
                assignment_id: a.id,
                branch_id: a.branch_id,
                branch_name: a.branch_name || 'Branch',
                code: a.code || '',
                designation: a.designation || '',
                department_name: a.department_name || '',
                consultation_fee: a.consultation_fee ?? doc.consultation_fee ?? null,
                consultation_mode: a.consultation_mode || 'both',
                is_active: a.is_active !== false,
                working_days: Array.isArray(a.working_days) ? a.working_days : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
                slot_duration: a.slot_duration || 20,
                sessions: Array.isArray(a.sessions) ? a.sessions : [],
                schedule_rules: [],
              })),
            },
          ]);
        }
        setLinkedin(doc.linkedin_url || '');
        setInstagram(doc.instagram_url || '');
        setInstagramUsername(doc.instagram_username || doc.instagram_handle || '');
        setInstagramDisplayName(doc.instagram_display_name || '');
        setInstagramFollowersCount(
          doc.instagram_followers_count !== null && doc.instagram_followers_count !== undefined
            ? String(doc.instagram_followers_count)
            : ''
        );
        setInstagramFollowingCount(
          doc.instagram_following_count !== null && doc.instagram_following_count !== undefined
            ? String(doc.instagram_following_count)
            : ''
        );
        setInstagramBio(doc.instagram_bio || '');
        setFacebook(doc.facebook_url || '');
        setTwitterX(doc.x_url || '');
        setYoutube(doc.youtube_url || '');
        setWebsite(doc.website_url || '');
        setLanguages(Array.isArray(doc.languages) ? doc.languages : []);
        setAreasOfExpertise(
          Array.isArray(doc.expertise_areas)
            ? doc.expertise_areas
            : Array.isArray(doc.areas_of_expertise)
            ? doc.areas_of_expertise
            : []
        );
        setFollowUpDays(doc.follow_up_days ?? 7);
        setFollowUpFeeAmount(doc.follow_up_fee ?? 0);
        setIsLoading(false);
        return;
      }

      if (isDoctorSessionMode) {
        const nameParts = personalName.trim().replace(/^Dr\.?\s+/i, '').split(/\s+/).filter(Boolean);
        const specIds = Array.from(
          new Set(
            [primarySpecId, ...additionalSpecs.map((s) => s.speciality_id)]
              .filter(Boolean)
              .map((v) => String(v))
          )
        );
        const branchIds = Array.from(
          new Set(
            affiliations
              .flatMap((h) => h.branches || [])
              .filter((b) => b.is_active !== false && b.branch_id)
              .map((b) => String(b.branch_id))
          )
        );
        const firstFee = affiliations
          .flatMap((h) => h.branches || [])
          .find((b) => b.consultation_fee !== undefined && b.consultation_fee !== null)?.consultation_fee;
        const docRes = await fetch(apiUrl(`/api/doctors/${encodeURIComponent(String(doctorId))}`), {
          method: 'PUT',
          headers,
          body: JSON.stringify({
            first_name: nameParts[0] || undefined,
            last_name: nameParts.slice(1).join(' ') || undefined,
            phone: personalPhone.trim() || undefined,
            avatar_url: personalAvatar || undefined,
            qualification: qualHeadline.trim() || undefined,
            experience_years: Number(qualExperience) || 0,
            bio: bio.trim() || undefined,
            medical_license_number: qualRegNumber.trim() || undefined,
            primary_speciality_id: primarySpecId ? String(primarySpecId) : undefined,
            speciality_ids: specIds.length > 0 ? specIds : undefined,
            branch_ids: branchIds,
            consultation_fee: firstFee !== undefined && firstFee !== null ? Number(firstFee) : undefined,
            follow_up_days: Number(followUpDays) || undefined,
            follow_up_fee: Number(followUpFeeAmount) || undefined,
            linkedin_url: linkedin.trim() || null,
            instagram_url: instagram.trim() || null,
            instagram_username: instagramUsername.trim().replace(/^@+/, '') || null,
            instagram_display_name: instagramDisplayName.trim() || null,
            instagram_followers_count: instagramFollowersCount.trim() === '' ? null : Number(instagramFollowersCount),
            instagram_following_count: instagramFollowingCount.trim() === '' ? null : Number(instagramFollowingCount),
            instagram_bio: instagramBio.trim() || null,
            facebook_url: facebook.trim() || null,
            x_url: twitterX.trim() || null,
            youtube_url: youtube.trim() || null,
            website_url: website.trim() || null,
            languages,
            expertise_areas: areasOfExpertise,
          }),
        });
        if (docRes.status === 401) {
          redirectExpiredDoctorSession();
          setIsSaving(false);
          return;
        }
        if (!docRes.ok) {
          const errJson = await docRes.json().catch(() => ({}));
          throw new Error(errJson.detail || `Failed to update profile (HTTP ${docRes.status})`);
        }
        await fetchCompleteProfile();
        showToast({ type: 'success', title: 'Saved', message: 'Your clinical profile has been saved.' });
        setIsSaving(false);
        return;
      }

      const res = await fetch(apiUrl(`/api/catalyst/doctor-editor/${doctorId}`), { headers });
      if (!res.ok) {
        throw await extractApiError(res, `Failed to load doctor profile (HTTP ${res.status})`);
      }
      const data = await res.json();

      // Populate personal
      const p = data.personal || {};
      setPersonalName(p.name || '');
      setPersonalTitle(p.title || 'Dr.');
      setPersonalDesignation(p.designation || 'Consultant Specialist');
      setPersonalAvatar(p.avatar_url || '');
      setPersonalEmail(p.email || '');
      setPersonalPhone(p.phone || '');
      setPersonalIsActive(p.is_active !== false);
      setPersonalTimeOffUntil(p.time_off_until || '');

      // Populate qualifications
      const q = data.qualifications || {};
      setQualHeadline(q.headline || '');
      setQualExperience(q.experience || 10);
      setQualRegNumber(q.registration_number || '');
      setOriginalRegNumber(q.registration_number || '');
      setQualRegCouncil(q.registration_council || 'Karnataka Medical Council');
      setQualRegYear(q.registration_year || 2017);
      setQualRegVerified(Boolean(q.registration_verified));
      setQualItems(q.items || []);
      setAwards(q.awards || []);
      setMemberships(q.memberships || []);

      // Populate specialities
      const s = data.specialities || {};
      setPrimarySpecId(s.primary_speciality_id || null);
      setPrimarySpecName(s.primary_speciality_name || '');
      setAdditionalSpecs(s.additional_specialities || []);

      // Populate clinical
      const c = data.clinical || {};
      setBio(c.bio || '');
      setClinicalBackground(c.clinical_background || '');
      setAreasOfExpertise(c.areas_of_expertise || []);
      setConditionsTreated(c.conditions_treated || []);
      setProceduresOffered(c.procedures_offered || []);
      setLanguages(c.languages || ['English', 'Hindi']);

      // Populate affiliations (defense-in-depth client scoping for non-superadmin viewers)
      const perms = data.permissions || {};
      const rawAffs: HospitalAffiliationGroup[] = data.affiliations || [];
      const affs: HospitalAffiliationGroup[] =
        !perms.can_manage_all_hospitals && perms.scoped_hospital_id
          ? rawAffs.filter(h => String(h.hospital_id) === String(perms.scoped_hospital_id))
          : rawAffs;
      setAffiliations(affs);

      // Select first branch for schedule manager (preferring current admin's hospital)
      if (affs.length > 0) {
        const scopedHosp = perms.scoped_hospital_id
          ? affs.find(h => String(h.hospital_id) === String(perms.scoped_hospital_id))
          : null;
        const targetHosp = (scopedHosp && scopedHosp.branches.length > 0) 
          ? scopedHosp 
          : affs.find(h => h.branches.length > 0);

        if (targetHosp && targetHosp.branches.length > 0) {
          const firstBranch = targetHosp.branches[0];
          setSelectedBranchId(firstBranch.branch_id);
          setBaseFee(firstBranch.consultation_fee ?? null);
          setActiveWorkingDays(firstBranch.working_days || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
          setSlotDuration(firstBranch.slot_duration || 20);
          setBreakStart(firstBranch.break_start_time || '13:30');
          setBreakEnd(firstBranch.break_end_time || '14:30');

          const mSess = (firstBranch.sessions || []).find(s => s.session === 'morning');
          const eSess = (firstBranch.sessions || []).find(s => s.session === 'evening');
          if (mSess) {
            setHasMorningSession(true);
            setMorningStart(mSess.start_time || '09:30');
            setMorningEnd(mSess.end_time || '13:00');
          } else {
            setHasMorningSession(false);
          }
          if (eSess) {
            setHasEveningSession(true);
            setEveningStart(eSess.start_time || '16:00');
            setEveningEnd(eSess.end_time || '19:30');
          } else {
            setHasEveningSession(false);
          }
        }
      }

      // Populate follow-up
      const f = data.follow_up || {};
      setFollowUpEligible(f.eligible !== false);
      setFollowUpDays(f.duration_days || 14);
      setFollowUpFeeType(f.fee_type || 'free');
      setFollowUpFeeAmount(f.fee_amount || 0);
      setFollowUpPolicyNotes(f.policy_notes || '');

      // Populate public profile
      const pub = data.public_profile || {};
      const sl = pub.social_links || {};
      setWebsite(pub.website_url || sl.website || pub.website || '');
      setInstagram(pub.instagram_url || sl.instagram || '');
      setInstagramUsername(pub.instagram_username || pub.instagram_handle || '');
      setInstagramDisplayName(pub.instagram_display_name || '');
      setInstagramFollowersCount(
        pub.instagram_followers_count !== null && pub.instagram_followers_count !== undefined
          ? String(pub.instagram_followers_count)
          : ''
      );
      setInstagramFollowingCount(
        pub.instagram_following_count !== null && pub.instagram_following_count !== undefined
          ? String(pub.instagram_following_count)
          : ''
      );
      setInstagramBio(pub.instagram_bio || '');
      setInstagramPost(sl.instagram_post || '');
      setFacebook(pub.facebook_url || sl.facebook || '');
      setYoutube(pub.youtube_url || sl.youtube || '');
      setYoutubeVideo(sl.youtube_video || '');
      setLinkedin(pub.linkedin_url || sl.linkedin || '');
      setLinkedinEmbed(sl.linkedin_embed || '');
      setTwitterX(pub.x_url || sl.x || '');
      setShowSocialPublic(pub.show_social_public !== false);
      setPublicContactEmail(pub.contact?.email || p.email || '');
      setPublicContactPhone(pub.contact?.phone || p.phone || '');

      // Options & Permissions
      setAvailableHospitals(data.options?.hospitals || []);
      setAvailableBranches(data.options?.branches || []);
      setAvailableSpecialities(data.options?.specialities || []);
      if (data.permissions) {
        setPermissions(data.permissions);
      }

      setHasUnsavedChanges(false);
    } catch (err: any) {
      setLoadError(err.message || 'Failed to connect to Catalyst service.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchCompleteProfile();
  }, [doctorId]);

  // When selected branch changes, load its schedule data into schedule manager
  const handleSelectBranchForSchedule = (branchId: string | number) => {
    setSelectedBranchId(branchId);
    let targetBranch: BranchAffiliation | null = null;
    for (const h of affiliations) {
      const b = h.branches.find(br => String(br.branch_id) === String(branchId));
      if (b) {
        targetBranch = b;
        break;
      }
    }
    if (targetBranch) {
      setActiveWorkingDays(targetBranch.working_days || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
      setSlotDuration(targetBranch.slot_duration || 20);
      setBreakStart(targetBranch.break_start_time || '13:30');
      setBreakEnd(targetBranch.break_end_time || '14:30');
      const mSess = (targetBranch.sessions || []).find(s => s.session === 'morning');
      const eSess = (targetBranch.sessions || []).find(s => s.session === 'evening');
      if (mSess) {
        setHasMorningSession(true);
        setMorningStart(mSess.start_time || '09:30');
        setMorningEnd(mSess.end_time || '13:00');
      } else {
        setHasMorningSession(false);
      }
      if (eSess) {
        setHasEveningSession(true);
        setEveningStart(eSess.start_time || '16:00');
        setEveningEnd(eSess.end_time || '19:30');
      } else {
        setHasEveningSession(false);
      }
    }
  };

  // Mark changes dirty
  const markDirty = () => {
    if (!hasUnsavedChanges) setHasUnsavedChanges(true);
  };

  // Add / Remove Qualifications
  const handleAddQualification = () => {
    setQualItems([
      ...qualItems,
      {
        id: `q-${Date.now()}`,
        degree: 'Fellowship',
        institution: 'Medical Institute',
        year: new Date().getFullYear(),
        field: primarySpecName || 'Medicine'
      }
    ]);
    markDirty();
  };

  const handleUpdateQualification = (index: number, field: keyof QualificationItem, val: any) => {
    const updated = [...qualItems];
    updated[index] = { ...updated[index], [field]: val };
    setQualItems(updated);
    markDirty();
  };

  const handleRemoveQualification = (index: number) => {
    setQualItems(qualItems.filter((_, i) => i !== index));
    markDirty();
  };

  // Tag helper
  const handleAddTag = (list: string[], setList: (l: string[]) => void, input: string, setInput: (v: string) => void) => {
    const trimmed = input.trim();
    if (trimmed && !list.includes(trimmed)) {
      setList([...list, trimmed]);
      setInput('');
      markDirty();
    }
  };

  const handleRemoveTag = (list: string[], setList: (l: string[]) => void, tag: string) => {
    setList(list.filter(t => t !== tag));
    markDirty();
  };

  // Comprehensive branch update in affiliation
  const handleUpdateBranch = (branchId: string | number, patch: Partial<BranchAffiliation>) => {
    setAffiliations(prev => prev.map(h => ({
      ...h,
      branches: h.branches.map(b => 
        String(b.branch_id) === String(branchId) ? { ...b, ...patch } : b
      )
    })));
    // If this is the currently selected branch in schedule view, also sync local schedule manager state
    if (String(branchId) === String(selectedBranchId)) {
      if (patch.working_days !== undefined) setActiveWorkingDays(patch.working_days);
      if (patch.slot_duration !== undefined) setSlotDuration(patch.slot_duration);
      if (patch.break_start_time !== undefined) setBreakStart(patch.break_start_time);
      if (patch.break_end_time !== undefined) setBreakEnd(patch.break_end_time);
    }
    markDirty();
  };

  const handleUpdateBranchFee = (branchId: string | number, feeVal: number) => {
    handleUpdateBranch(branchId, { consultation_fee: feeVal });
  };

  const handleUpdateBranchDesignation = (branchId: string | number, desigVal: string) => {
    handleUpdateBranch(branchId, { designation: desigVal });
  };

  // Add branch assignment to doctor
  const handleConfirmAssignBranch = () => {
    if (!newBranchToAssignId || !targetHospitalForNewBranch) return;
    const branchMeta = availableBranches.find(b => String(b.branch_id) === String(newBranchToAssignId));
    if (!branchMeta) return;

    const newBranchObj: BranchAffiliation = {
      branch_id: branchMeta.branch_id,
      branch_name: branchMeta.name || branchMeta.branch_name || 'Branch',
      code: branchMeta.code || 'BR',
      city: 'Bengaluru',
      consultation_fee: newBranchFee.trim() === '' ? null : Number(newBranchFee),
      designation: newBranchDesignation || personalDesignation || 'Consultant Specialist',
      is_active: true,
      working_days: newBranchDays,
      slot_duration: 20,
      break_start_time: '13:00',
      break_end_time: '14:00',
      sessions: [
        { session: 'morning', start_time: '09:30', end_time: '13:00', slot_duration: 20 },
        { session: 'evening', start_time: '16:00', end_time: '19:30', slot_duration: 20 }
      ]
    };

    setAffiliations(prev => prev.map(h => {
      if (h.hospital_id === targetHospitalForNewBranch) {
        return {
          ...h,
          branches: [...h.branches, newBranchObj]
        };
      }
      return h;
    }));
    setIsAssignBranchModalOpen(false);
    setNewBranchToAssignId('');
    markDirty();
    showToast({
      type: 'info',
      title: 'Branch Assignment Added',
      message: `${branchMeta.name || 'Branch'} assigned to ${personalName}. Remember to save changes.`
    });
  };

  // Save All Changes to Catalyst API
  const handleSaveAll = async () => {
    const urlChecks: Array<[string, string]> = [
      ['LinkedIn', linkedin],
      ['Instagram', instagram],
      ['Facebook', facebook],
      ['X (Twitter)', twitterX],
      ['YouTube', youtube],
      ['Website', website],
    ];
    for (const [label, val] of urlChecks) {
      const err = validateHttpsSocialUrl(val);
      if (err) {
        showToast({
          type: 'error',
          title: 'Invalid URL',
          message: `${label}: ${err}`,
        });
        return;
      }
    }

    setIsSaving(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const token = getAuthToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      // Sync affiliations directly (per-branch schedules live inside Affiliations)
      const finalAffiliations = affiliations;

      // Filter affiliations for scoped hospital if Hospital Admin
      const targetAffiliations = permissions.scoped_hospital_id
        ? finalAffiliations.filter(h => String(h.hospital_id) === String(permissions.scoped_hospital_id))
        : finalAffiliations;

      const payload = {
        personal: {
          name: personalName,
          title: personalTitle,
          designation: personalDesignation,
          avatar_url: personalAvatar,
          email: personalEmail,
          phone: personalPhone,
          is_active: personalIsActive,
          time_off_until: personalTimeOffUntil || null
        },
        qualifications: {
          headline: qualHeadline,
          experience: Number(qualExperience),
          registration_number: qualRegNumber,
          medical_license_number: qualRegNumber,
          registration_council: qualRegCouncil,
          registration_year: Number(qualRegYear),
          registration_verified: permissions.can_verify_credentials ? qualRegVerified : undefined,
          items: qualItems,
          awards: awards,
          memberships: memberships
        },
        specialities: {
          primary_speciality_id: primarySpecId,
          additional_speciality_ids: additionalSpecs.map(s => s.speciality_id)
        },
        clinical: {
          bio: bio,
          clinical_background: clinicalBackground,
          areas_of_expertise: areasOfExpertise,
          conditions_treated: conditionsTreated,
          procedures_offered: proceduresOffered,
          languages: languages
        },
        affiliations: targetAffiliations,
        follow_up: {
          eligible: followUpEligible,
          duration_days: Number(followUpDays),
          fee_type: followUpFeeType,
          fee_amount: Number(followUpFeeAmount),
          policy_notes: followUpPolicyNotes
        },
        public_profile: {
          website: website,
          linkedin_url: linkedin.trim() || null,
          instagram_url: instagram.trim() || null,
          instagram_username: instagramUsername.trim().replace(/^@+/, '') || null,
          instagram_display_name: instagramDisplayName.trim() || null,
          instagram_followers_count: instagramFollowersCount.trim() === '' ? null : Number(instagramFollowersCount),
          instagram_following_count: instagramFollowingCount.trim() === '' ? null : Number(instagramFollowingCount),
          instagram_bio: instagramBio.trim() || null,
          facebook_url: facebook.trim() || null,
          x_url: twitterX.trim() || null,
          youtube_url: youtube.trim() || null,
          website_url: website.trim() || null,
          social_links: {
            website: website,
            instagram: instagram,
            instagram_post: instagramPost,
            facebook: facebook,
            youtube: youtube,
            youtube_video: youtubeVideo,
            linkedin: linkedin,
            linkedin_embed: linkedinEmbed,
            x: twitterX
          },
          show_social_public: showSocialPublic,
          contact: {
            email: publicContactEmail,
            phone: publicContactPhone
          }
        }
      };

      if (isDoctorSessionMode) {
        const nameParts = personalName.trim().replace(/^Dr\.?\s+/i, '').split(/\s+/).filter(Boolean);
        const specIds = Array.from(
          new Set(
            [primarySpecId, ...additionalSpecs.map((s) => s.speciality_id)]
              .filter(Boolean)
              .map((v) => String(v))
          )
        );
        const branchIds = Array.from(
          new Set(
            affiliations
              .flatMap((h) => h.branches || [])
              .filter((b) => b.is_active !== false && b.branch_id)
              .map((b) => String(b.branch_id))
          )
        );
        const firstFee = affiliations
          .flatMap((h) => h.branches || [])
          .find((b) => b.consultation_fee !== undefined && b.consultation_fee !== null)?.consultation_fee;
        const docRes = await fetch(apiUrl(`/api/doctors/${encodeURIComponent(String(doctorId))}`), {
          method: 'PUT',
          headers,
          body: JSON.stringify({
            first_name: nameParts[0] || undefined,
            last_name: nameParts.slice(1).join(' ') || undefined,
            phone: personalPhone.trim() || undefined,
            avatar_url: personalAvatar || undefined,
            qualification: qualHeadline.trim() || undefined,
            experience_years: Number(qualExperience) || 0,
            bio: bio.trim() || undefined,
            medical_license_number: qualRegNumber.trim() || undefined,
            primary_speciality_id: primarySpecId ? String(primarySpecId) : undefined,
            speciality_ids: specIds.length > 0 ? specIds : undefined,
            branch_ids: branchIds,
            consultation_fee: firstFee !== undefined && firstFee !== null ? Number(firstFee) : undefined,
            follow_up_days: Number(followUpDays) || undefined,
            follow_up_fee: Number(followUpFeeAmount) || undefined,
            linkedin_url: linkedin.trim() || null,
            instagram_url: instagram.trim() || null,
            instagram_username: instagramUsername.trim().replace(/^@+/, '') || null,
            instagram_display_name: instagramDisplayName.trim() || null,
            instagram_followers_count: instagramFollowersCount.trim() === '' ? null : Number(instagramFollowersCount),
            instagram_following_count: instagramFollowingCount.trim() === '' ? null : Number(instagramFollowingCount),
            instagram_bio: instagramBio.trim() || null,
            facebook_url: facebook.trim() || null,
            x_url: twitterX.trim() || null,
            youtube_url: youtube.trim() || null,
            website_url: website.trim() || null,
            languages,
            expertise_areas: areasOfExpertise,
          }),
        });
        if (docRes.status === 401) {
          redirectExpiredDoctorSession();
          setIsSaving(false);
          return;
        }
        if (!docRes.ok) {
          const errJson = await docRes.json().catch(() => ({}));
          throw new Error(errJson.detail || `Failed to update profile (HTTP ${docRes.status})`);
        }
        await fetchCompleteProfile();
        showToast({ type: 'success', title: 'Saved', message: 'Your clinical profile has been saved.' });
        setIsSaving(false);
        return;
      }

      const res = await fetch(apiUrl(`/api/catalyst/doctor-editor/${doctorId}`), {
        method: 'PUT',
        headers,
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.detail || `Failed to update profile (HTTP ${res.status})`);
      }

      const resData = await res.json();
      showToast({
        type: 'success',
        title: 'Profile & Practice Updated',
        message: resData.message || 'All changes saved to authoritative Catalyst Data Store.'
      });

      setHasUnsavedChanges(false);
      if (onSaved) onSaved();
      // Reload profile to refresh verification states
      fetchCompleteProfile();
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Update Failed',
        message: err.message || 'An error occurred while saving doctor profile.'
      });
    } finally {
      setIsSaving(false);
    }
  };

  const navItems = [
    { id: 'personal', label: 'Personal Profile', icon: Stethoscope },
    { id: 'qualifications', label: 'Qualifications & Credentialing', icon: Award },
    { id: 'clinical', label: 'Clinical Biography & Specialities', icon: FileText },
    { id: 'affiliations', label: 'Hospital & Branch Affiliations', icon: Building2 },
    { id: 'public_profile', label: 'Public Profile & Media Embeds', icon: Globe },
  ];

  if (isLoading) {
    return (
      <div className="min-h-[500px] flex flex-col items-center justify-center p-8 text-center bg-white rounded-2xl border border-ink-divider">
        <RefreshCw className="w-8 h-8 text-accent animate-spin mb-3" />
        <h3 className="text-sm font-bold text-ink">Loading Complete Doctor Practice Profile...</h3>
        <p className="text-xs text-ink-muted mt-1 max-w-sm">
          Retrieving authoritative credentials, multi-branch schedules, and clinical tags from Catalyst Data Store.
        </p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-[400px] flex flex-col items-center justify-center p-8 text-center bg-white rounded-2xl border border-red-200">
        <AlertCircle className="w-10 h-10 text-red-500 mb-3" />
        <h3 className="text-base font-bold text-ink">Failed to Load Doctor Profile</h3>
        <p className="text-xs text-red-600 mt-1 max-w-md">{loadError}</p>
        <button
          type="button"
          onClick={fetchCompleteProfile}
          className="mt-4 px-4 py-2 bg-accent text-white text-xs font-semibold rounded-lg hover:bg-accent-hover transition-colors"
        >
          Retry Connection
        </button>
      </div>
    );
  }

  return (
    <div className="bg-canvas min-h-screen pb-16">
      {/* Sticky Top Header Bar */}
      <div className="sticky top-0 z-30 bg-white border-b border-ink-divider px-4 sm:px-8 py-3.5 shadow-2xs">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          {/* Left: Avatar, Name, Designation & Mode */}
          <div className="flex items-center gap-3.5">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="p-2 hover:bg-canvas border border-ink-border text-ink rounded-lg transition-colors"
                title="Back to Roster"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}

            <div className="relative">
              {personalAvatar ? (
                <img
                  src={apiUrl(personalAvatar)}
                  alt={personalName}
                  className="w-11 h-11 rounded-xl object-cover border border-ink-border"
                />
              ) : (
                <div className="w-11 h-11 rounded-xl bg-accent-soft border border-ink-border flex items-center justify-center font-bold text-accent text-sm">
                  {personalName.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase() || 'DR'}
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold text-ink leading-tight">
                  {personalTitle} {personalName}
                </h1>

                {/* Mode Badge */}
                {permissions.viewer_role === 'primary_admin' || permissions.viewer_role === 'branch_admin' || permissions.viewer_role === 'super_admin' ? (
                  <span className="px-2 py-0.5 bg-accent-soft text-accent text-[10px] font-bold rounded-md border border-ink-border inline-flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3 text-accent" />
                    <span>Hospital Admin Mode</span>
                  </span>
                ) : (
                  <span className="px-2 py-0.5 bg-blue-50 text-blue-700 text-[10px] font-bold rounded-md border border-blue-200 inline-flex items-center gap-1">
                    <UserCheck className="w-3 h-3 text-blue-600" />
                    <span>Doctor Self-Management</span>
                  </span>
                )}

                {hasUnsavedChanges && (
                  <span className="px-2 py-0.5 bg-status-warningBg text-amber-700 text-[10px] font-bold rounded-full border border-amber-200 animate-pulse">
                    Unsaved Changes
                  </span>
                )}
              </div>

              <p className="text-xs text-ink-muted mt-0.5">
                {personalDesignation || 'Consultant Specialist'} &bull; {primarySpecName}
              </p>
            </div>
          </div>

          {/* Right: Actions */}
          <div className="flex items-center gap-2.5 shrink-0">
            <a
              href={`/${affiliations[0]?.hospital_slug || initialHospitalSlug || 'apollo-bangalore'}/${doctorSlug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-2 bg-white hover:bg-canvas border border-ink-border text-xs font-semibold text-ink rounded-lg inline-flex items-center gap-1.5 transition-colors"
            >
              <span>View Public Profile</span>
              <ExternalLink className="w-3.5 h-3.5 text-accent" />
            </a>

            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="px-3 py-2 bg-white hover:bg-canvas border border-ink-border text-xs font-semibold text-ink-muted rounded-lg transition-colors"
              >
                Cancel
              </button>
            )}

            <button
              type="button"
              onClick={handleSaveAll}
              disabled={isSaving}
              className="px-4 py-2 bg-accent hover:bg-accent-hover disabled:bg-gray-400 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors shadow-xs"
            >
              {isSaving ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Saving to Catalyst...</span>
                </>
              ) : (
                <>
                  <Save className="w-3.5 h-3.5" />
                  <span>Save All Changes</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Main Workspace Layout */}
      <div className="max-w-7xl mx-auto px-4 sm:px-8 mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Sidebar Navigation (3 cols) */}
        <div className="lg:col-span-3">
          <div className="bg-white border border-ink-divider rounded-2xl p-2.5 shadow-2xs sticky top-24 space-y-1">
            <div className="px-3 py-2 text-[10px] font-bold text-ink-muted uppercase tracking-wider">
              Profile Sections
            </div>
            {navItems.map(item => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id as EditorTab)}
                  className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors ${
                    isActive
                      ? 'bg-accent text-white shadow-xs'
                      : 'text-ink-body hover:bg-canvas hover:text-ink'
                  }`}
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-accent'}`} />
                    <span className="truncate">{item.label}</span>
                  </div>
                  {isActive && <ChevronDown className="w-3.5 h-3.5 -rotate-90 text-white shrink-0" />}
                </button>
              );
            })}

            {/* Credential Status Box in Sidebar */}
            <div className="pt-3 mt-3 border-t border-ink-divider px-3 pb-1">
              <div className="text-[10px] font-bold text-ink-muted uppercase tracking-wider mb-2">
                Credential Status
              </div>
              <div className={`p-2.5 rounded-xl border text-xs flex items-start gap-2 ${
                qualRegVerified
                  ? 'bg-status-successBg border-status-successBorder text-status-successInk'
                  : 'bg-status-warningBg border-amber-200 text-amber-800'
              }`}>
                {qualRegVerified ? (
                  <ShieldCheck className="w-4 h-4 text-status-successInk shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="font-bold text-[11px]">
                    {qualRegVerified ? 'Verified Credentials' : 'Pending Verification'}
                  </div>
                  <div className="text-[10px] opacity-80 mt-0.5 leading-snug">
                    {qualRegVerified 
                      ? 'Approved by Medical Credentialing Committee.'
                      : 'Requires review by Hospital Administrator.'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Content Area (9 cols) */}
        <div className="lg:col-span-9 space-y-6">
          {/* SECTION A: Personal Profile */}
          {activeTab === 'personal' && (
            <div className="bg-white border border-ink-divider rounded-2xl p-6 shadow-2xs space-y-6">
              <div>
                <h2 className="text-lg font-bold text-ink">Personal &amp; Identity Profile</h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Core clinician identification, profile photograph, official designations, and active booking availability.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-ink mb-1">Title</label>
                  <input
                    type="text"
                    value={personalTitle}
                    onChange={e => { setPersonalTitle(e.target.value); markDirty(); }}
                    placeholder="e.g. Dr. / Prof. Dr."
                    className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-xs text-ink focus:ring-1 focus:ring-accent outline-none"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-bold text-ink mb-1">Public Display Name</label>
                  <input
                    type="text"
                    value={personalName}
                    onChange={e => { setPersonalName(e.target.value); markDirty(); }}
                    placeholder="Full Doctor Name"
                    className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-xs text-ink focus:ring-1 focus:ring-accent outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-ink mb-1">Clinical Designation</label>
                <input
                  type="text"
                  value={personalDesignation}
                  onChange={e => { setPersonalDesignation(e.target.value); markDirty(); }}
                  placeholder="e.g. Director of Clinical Dermatology & Laser Surgery"
                  className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-xs text-ink focus:ring-1 focus:ring-accent outline-none"
                />
              </div>

              {/* Doctor Profile Photo File Upload */}
              <ImageFileUpload
                label="Profile Photo (PNG or JPG)"
                value={personalAvatar}
                onChange={(uploadedUrl) => {
                  setPersonalAvatar(uploadedUrl);
                  markDirty();
                }}
                authToken={getAuthToken()}
                aspect="avatar"
                placeholderTitle="Upload doctor photo"
                helperText="Upload a PNG or JPG headshot (max 2 MB, square 400x400px recommended)."
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-ink mb-1">Official Doctor Email</label>
                  <input
                    type="email"
                    value={personalEmail}
                    onChange={e => { setPersonalEmail(e.target.value); markDirty(); }}
                    placeholder="dr.specialist@cantohealth.io"
                    className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-xs text-ink focus:ring-1 focus:ring-accent outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-ink mb-1">Direct Contact Phone</label>
                  <input
                    type="tel"
                    value={personalPhone}
                    onChange={e => { setPersonalPhone(e.target.value); markDirty(); }}
                    placeholder="+91 98450 11223"
                    className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-xs text-ink focus:ring-1 focus:ring-accent outline-none"
                  />
                </div>
              </div>

              {/* Status & Availability Controls */}
              <div className="p-4 bg-canvas border border-ink-divider rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold text-ink">Active Patient Booking Status</div>
                    <div className="text-[11px] text-ink-muted">
                      When disabled, patient booking slots are temporarily unavailable on all public pages.
                    </div>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={personalIsActive}
                      onChange={e => { setPersonalIsActive(e.target.checked); markDirty(); }}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-accent"></div>
                  </label>
                </div>

                <div className="pt-2 border-t border-ink-divider flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-ink">Planned Leave / Time-Off Until</div>
                    <div className="text-[11px] text-ink-muted">Doctor will be marked on leave until this date.</div>
                  </div>
                  <input
                    type="date"
                    value={personalTimeOffUntil}
                    onChange={e => { setPersonalTimeOffUntil(e.target.value); markDirty(); }}
                    className="px-3 py-1.5 bg-white border border-ink-border rounded-lg text-xs text-ink focus:ring-1 focus:ring-accent outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* SECTION B: Professional Qualifications & Credentialing */}
          {activeTab === 'qualifications' && (
            <div className="bg-white border border-ink-divider rounded-2xl p-6 shadow-2xs space-y-6">
              <div>
                <h2 className="text-lg font-bold text-ink">Professional Qualifications &amp; Credentialing</h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Degrees, institutions, medical registration council licenses, and verified clinical credentials.
                </p>
              </div>

              {/* Credential Verification Notice */}
              <div className={`p-4 rounded-xl border flex items-start gap-3 ${
                qualRegVerified
                  ? 'bg-status-successBg border-status-successBorder'
                  : 'bg-status-warningBg border-amber-200'
              }`}>
                {qualRegVerified ? (
                  <ShieldCheck className="w-5 h-5 text-status-successInk shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                )}
                <div className="flex-1">
                  <div className="text-xs font-bold text-ink flex items-center justify-between">
                    <span>Medical Credential Status: {qualRegVerified ? 'Verified & Authorized' : 'Pending Verification'}</span>
                    {permissions.can_verify_credentials ? (
                      <button
                        type="button"
                        onClick={() => {
                          setQualRegVerified(!qualRegVerified);
                          markDirty();
                        }}
                        className={`px-3 py-1 rounded text-[11px] font-bold border transition-colors ${
                          qualRegVerified
                            ? 'bg-white text-status-successInk border-status-successBorder hover:bg-status-successBg'
                            : 'bg-status-successSolid text-white border-status-successSolid hover:bg-status-successInk'
                        }`}
                      >
                        {qualRegVerified ? 'Revoke Verification' : 'Mark as Verified'}
                      </button>
                    ) : (
                      <span className="text-[10px] font-semibold text-gray-500">
                        Admin Only Verification
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-ink-body mt-1 leading-relaxed">
                    {permissions.can_verify_credentials
                      ? 'As an authorized Hospital Administrator, you have permission to verify medical council licenses and credential records.'
                      : 'Doctors can submit changes to their medical license information. If you modify your registration number, credential status will reset to Pending Verification until reviewed by your Hospital Administrator.'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-ink mb-1">Summary Headline</label>
                  <input
                    type="text"
                    value={qualHeadline}
                    onChange={e => { setQualHeadline(e.target.value); markDirty(); }}
                    placeholder="e.g. MBBS, MD (Dermatology), DNB, FAAD"
                    className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-xs text-ink focus:ring-1 focus:ring-accent outline-none"
                  />
                  <p className="text-[10px] text-ink-muted mt-1">Displayed directly under the doctor name on booking cards.</p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-ink mb-1">Total Experience (Years)</label>
                  <input
                    type="number"
                    min="0"
                    max="60"
                    value={qualExperience}
                    onChange={e => { setQualExperience(Number(e.target.value)); markDirty(); }}
                    className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-xs text-ink focus:ring-1 focus:ring-accent outline-none"
                  />
                </div>
              </div>

              {/* Medical Council License Inputs */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 bg-canvas border border-ink-divider rounded-xl">
                <div>
                  <label className="block text-xs font-bold text-ink mb-1">Registration Number</label>
                  <input
                    type="text"
                    value={qualRegNumber}
                    onChange={e => { 
                      setQualRegNumber(e.target.value); 
                      markDirty(); 
                    }}
                    placeholder="KMC-78412-2017"
                    className="w-full px-3 py-2 bg-white border border-ink-border rounded-lg text-xs tabular-nums text-ink focus:ring-1 focus:ring-accent outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-ink mb-1">Medical Council</label>
                  <input
                    type="text"
                    value={qualRegCouncil}
                    onChange={e => { setQualRegCouncil(e.target.value); markDirty(); }}
                    placeholder="Karnataka Medical Council"
                    className="w-full px-3 py-2 bg-white border border-ink-border rounded-lg text-xs text-ink focus:ring-1 focus:ring-accent outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-ink mb-1">Registration Year</label>
                  <input
                    type="number"
                    value={qualRegYear}
                    onChange={e => { setQualRegYear(Number(e.target.value)); markDirty(); }}
                    className="w-full px-3 py-2 bg-white border border-ink-border rounded-lg text-xs text-ink focus:ring-1 focus:ring-accent outline-none"
                  />
                </div>
              </div>

              {/* Detailed Qualifications Table */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-bold text-ink flex items-center gap-2">
                    <Award className="w-4 h-4 text-accent" />
                    <span>Academic Degrees &amp; Post-Graduation Details</span>
                  </h3>
                  <button
                    type="button"
                    onClick={handleAddQualification}
                    className="px-3 py-1.5 bg-accent-soft text-accent hover:bg-accent-hover hover:text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Degree</span>
                  </button>
                </div>

                {qualItems.length === 0 ? (
                  <div className="p-6 bg-canvas border border-dashed border-ink-border rounded-xl text-center text-xs text-ink-muted">
                    No qualification items added. Click "Add Degree" to add MBBS, MD, DM, or Fellowships.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {qualItems.map((q, idx) => (
                      <div
                        key={q.id || idx}
                        className="p-3.5 bg-canvas border border-ink-border rounded-xl grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
                      >
                        <div className="md:col-span-3">
                          <label className="block text-[10px] font-bold text-ink-muted mb-0.5">Degree / Diploma</label>
                          <input
                            type="text"
                            value={q.degree}
                            onChange={e => handleUpdateQualification(idx, 'degree', e.target.value)}
                            placeholder="MBBS"
                            className="w-full px-2.5 py-1.5 bg-white border border-ink-border rounded-md text-xs font-bold text-ink"
                          />
                        </div>

                        <div className="md:col-span-4">
                          <label className="block text-[10px] font-bold text-ink-muted mb-0.5">Institution / University</label>
                          <input
                            type="text"
                            value={q.institution}
                            onChange={e => handleUpdateQualification(idx, 'institution', e.target.value)}
                            placeholder="AIIMS, New Delhi"
                            className="w-full px-2.5 py-1.5 bg-white border border-ink-border rounded-md text-xs text-ink"
                          />
                        </div>

                        <div className="md:col-span-3">
                          <label className="block text-[10px] font-bold text-ink-muted mb-0.5">Field / Specialisation</label>
                          <input
                            type="text"
                            value={q.field}
                            onChange={e => handleUpdateQualification(idx, 'field', e.target.value)}
                            placeholder="Dermatology"
                            className="w-full px-2.5 py-1.5 bg-white border border-ink-border rounded-md text-xs text-ink"
                          />
                        </div>

                        <div className="md:col-span-1">
                          <label className="block text-[10px] font-bold text-ink-muted mb-0.5">Year</label>
                          <input
                            type="number"
                            value={q.year}
                            onChange={e => handleUpdateQualification(idx, 'year', Number(e.target.value))}
                            className="w-full px-2 py-1.5 bg-white border border-ink-border rounded-md text-xs text-ink"
                          />
                        </div>

                        <div className="md:col-span-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => handleRemoveQualification(idx)}
                            className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                            title="Delete qualification"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Awards & Memberships */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-ink-divider">
                {/* Awards */}
                <div>
                  <label className="block text-xs font-bold text-ink mb-1">Awards &amp; Recognitions</label>
                  <div className="flex items-center gap-2 mb-2">
                    <input
                      type="text"
                      value={newAwardInput}
                      onChange={e => setNewAwardInput(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddTag(awards, setAwards, newAwardInput, setNewAwardInput);
                        }
                      }}
                      placeholder="e.g. IADVL National Gold Medal"
                      className="flex-1 px-3 py-1.5 bg-canvas border border-ink-border rounded-lg text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddTag(awards, setAwards, newAwardInput, setNewAwardInput)}
                      className="px-3 py-1.5 bg-accent text-white text-xs font-semibold rounded-lg"
                    >
                      Add
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {awards.map((a, idx) => (
                      <span key={idx} className="px-2.5 py-1 bg-accent-soft text-accent text-xs font-medium rounded-md inline-flex items-center gap-1.5">
                        <span>{a}</span>
                        <X
                          className="w-3 h-3 cursor-pointer hover:text-red-500"
                          onClick={() => handleRemoveTag(awards, setAwards, a)}
                        />
                      </span>
                    ))}
                  </div>
                </div>

                {/* Memberships */}
                <div>
                  <label className="block text-xs font-bold text-ink mb-1">Memberships &amp; Fellowships</label>
                  <div className="flex items-center gap-2 mb-2">
                    <input
                      type="text"
                      value={newMembershipInput}
                      onChange={e => setNewMembershipInput(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddTag(memberships, setMemberships, newMembershipInput, setNewMembershipInput);
                        }
                      }}
                      placeholder="e.g. Fellow, American Academy of Dermatology"
                      className="flex-1 px-3 py-1.5 bg-canvas border border-ink-border rounded-lg text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddTag(memberships, setMemberships, newMembershipInput, setNewMembershipInput)}
                      className="px-3 py-1.5 bg-accent text-white text-xs font-semibold rounded-lg"
                    >
                      Add
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {memberships.map((m, idx) => (
                      <span key={idx} className="px-2.5 py-1 bg-canvas border border-ink-border text-ink text-xs font-medium rounded-md inline-flex items-center gap-1.5">
                        <span>{m}</span>
                        <X
                          className="w-3 h-3 cursor-pointer hover:text-red-500"
                          onClick={() => handleRemoveTag(memberships, setMemberships, m)}
                        />
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SECTION C+D: Clinical Biography, Specialities & Expertise */}
          {activeTab === 'clinical' && (
            <div className="bg-white border border-ink-divider rounded-2xl p-6 shadow-2xs space-y-6">
              <div>
                <h2 className="text-lg font-bold text-ink">Clinical Biography, Specialities &amp; Practice Details</h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Primary and secondary clinical disciplines, patient-facing bio, clinical training background, and diagnostic tags.
                </p>
              </div>

              <div className="p-4 bg-canvas border border-ink-border rounded-xl space-y-4">
                {(() => {
                  const primaryIdStr = primarySpecId != null && primarySpecId !== '' ? String(primarySpecId) : '';
                  const assignedSpecIds = Array.from(
                    new Set([primaryIdStr, ...additionalSpecs.map((s) => String(s.speciality_id))].filter(Boolean))
                  );
                  const assignedSet = new Set(assignedSpecIds);
                  const assignedSpecOptions = availableSpecialities.filter((sp) =>
                    assignedSet.has(String(sp.speciality_id))
                  );

                  if (isPickingSpecialities) {
                    return (
                      <MultiSelectPicker
                        title="Hospital Specialities"
                        subtitle="Select clinical specialities for this doctor. Primary speciality remains selected."
                        items={availableSpecialities.map((sp) => {
                          const sid = String(sp.speciality_id);
                          return {
                            id: sid,
                            label: sp.name,
                            badge: sid === primaryIdStr ? 'Primary' : undefined,
                          };
                        })}
                        selectedIds={assignedSpecIds}
                        lockedIds={primaryIdStr ? [primaryIdStr] : []}
                        searchPlaceholder="Search specialities..."
                        emptyMessage="No specialities configured for this hospital yet."
                        onBack={() => setIsPickingSpecialities(false)}
                        onDone={(nextIds) => {
                          const nextAdditional = nextIds
                            .filter((id) => id !== primaryIdStr)
                            .map((id) => {
                              const match = availableSpecialities.find(
                                (sp) => String(sp.speciality_id) === id
                              );
                              return {
                                speciality_id: match ? match.speciality_id : id,
                                name: match?.name || '',
                              };
                            });
                          setAdditionalSpecs(nextAdditional);
                          markDirty();
                          setIsPickingSpecialities(false);
                        }}
                      />
                    );
                  }

                  return (
                    <>
                      <div>
                        <label className="block text-sm font-semibold text-ink mb-1.5">Primary Speciality</label>
                        <select
                          value={primaryIdStr}
                          disabled={!permissions.can_edit_clinical}
                          onChange={(e) => {
                            const nextIdStr = e.target.value;
                            if (!nextIdStr || nextIdStr === primaryIdStr) return;
                            const prevMatch = availableSpecialities.find(
                              (sp) => String(sp.speciality_id) === primaryIdStr
                            );
                            const nextMatch = availableSpecialities.find(
                              (sp) => String(sp.speciality_id) === nextIdStr
                            );
                            setPrimarySpecId(nextMatch ? nextMatch.speciality_id : nextIdStr);
                            setPrimarySpecName(nextMatch?.name || '');
                            setAdditionalSpecs((prev) => {
                              const withoutNext = prev.filter(
                                (s) => String(s.speciality_id) !== nextIdStr
                              );
                              if (
                                prevMatch &&
                                !withoutNext.some((s) => String(s.speciality_id) === primaryIdStr)
                              ) {
                                return [
                                  ...withoutNext,
                                  {
                                    speciality_id: prevMatch.speciality_id,
                                    name: prevMatch.name,
                                  },
                                ];
                              }
                              return withoutNext;
                            });
                            markDirty();
                          }}
                          className="w-full px-3 py-2 bg-white border border-ink-border rounded-lg text-sm font-semibold text-ink focus:ring-1 focus:ring-accent outline-none"
                        >
                          {assignedSpecOptions.length === 0 ? (
                            <option value="">Select Primary Speciality...</option>
                          ) : (
                            assignedSpecOptions.map((sp) => (
                              <option key={sp.speciality_id} value={String(sp.speciality_id)}>
                                {sp.name}
                              </option>
                            ))
                          )}
                        </select>
                        <p className="text-[13px] text-ink-muted mt-1.5">
                          The doctor will be primarily listed under this speciality across patient search filters.
                        </p>
                      </div>

                      <SpecialityChipsField
                        label="Hospital Specialities"
                        options={availableSpecialities.map((sp) => ({
                          id: String(sp.speciality_id),
                          label: sp.name,
                        }))}
                        selectedIds={assignedSpecIds}
                        primaryId={primaryIdStr}
                        disabled={!permissions.can_edit_clinical}
                        onRemove={(idStr) => {
                          setAdditionalSpecs((prev) =>
                            prev.filter((s) => String(s.speciality_id) !== idStr)
                          );
                          markDirty();
                        }}
                        onOpenPicker={() => setIsPickingSpecialities(true)}
                        helperText="Only specialities configured for this hospital are listed here."
                      />
                    </>
                  );
                })()}
              </div>

              <div>
                <label className="block text-sm font-semibold text-ink mb-1.5">Short Clinical Biography</label>
                <textarea
                  rows={3}
                  value={bio}
                  onChange={e => { setBio(e.target.value); markDirty(); }}
                  placeholder="Lead Consultant in Clinical and Aesthetic Dermatology with 11+ years of experience..."
                  className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink focus:ring-1 focus:ring-accent outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-ink mb-1.5">Clinical Background &amp; Fellowships</label>
                <textarea
                  rows={3}
                  value={clinicalBackground}
                  onChange={e => { setClinicalBackground(e.target.value); markDirty(); }}
                  placeholder="Completed specialized fellowship in procedural laser therapeutics and pediatric dermatology..."
                  className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink focus:ring-1 focus:ring-accent outline-none"
                />
              </div>

              {/* Tag Managers: Expertise, Conditions, Procedures */}
              <div className="space-y-4 pt-2">
                {/* Areas of Expertise */}
                <div>
                  <label className="block text-xs font-bold text-ink mb-1">Areas of Clinical Expertise</label>
                  <div className="flex items-center gap-2 mb-2">
                    <input
                      type="text"
                      value={newExpertiseInput}
                      onChange={e => setNewExpertiseInput(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddTag(areasOfExpertise, setAreasOfExpertise, newExpertiseInput, setNewExpertiseInput);
                        }
                      }}
                      placeholder="e.g. Dermatosurgery, Laser Therapeutics"
                      className="flex-1 px-3 py-1.5 bg-canvas border border-ink-border rounded-lg text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddTag(areasOfExpertise, setAreasOfExpertise, newExpertiseInput, setNewExpertiseInput)}
                      className="px-3 py-1.5 bg-accent text-white text-xs font-semibold rounded-lg"
                    >
                      Add Tag
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {areasOfExpertise.map((tag, idx) => (
                      <span key={idx} className="px-2.5 py-1 bg-accent-soft text-accent text-xs font-medium rounded-md inline-flex items-center gap-1.5">
                        <span>{tag}</span>
                        <X
                          className="w-3 h-3 cursor-pointer hover:text-red-500"
                          onClick={() => handleRemoveTag(areasOfExpertise, setAreasOfExpertise, tag)}
                        />
                      </span>
                    ))}
                  </div>
                </div>

                {/* Conditions Treated */}
                <div>
                  <label className="block text-xs font-bold text-ink mb-1">Conditions Treated</label>
                  <div className="flex items-center gap-2 mb-2">
                    <input
                      type="text"
                      value={newConditionInput}
                      onChange={e => setNewConditionInput(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddTag(conditionsTreated, setConditionsTreated, newConditionInput, setNewConditionInput);
                        }
                      }}
                      placeholder="e.g. Severe Acne, Psoriasis, Alopecia"
                      className="flex-1 px-3 py-1.5 bg-canvas border border-ink-border rounded-lg text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddTag(conditionsTreated, setConditionsTreated, newConditionInput, setNewConditionInput)}
                      className="px-3 py-1.5 bg-accent text-white text-xs font-semibold rounded-lg"
                    >
                      Add Tag
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {conditionsTreated.map((tag, idx) => (
                      <span key={idx} className="px-2.5 py-1 bg-canvas border border-ink-border text-ink text-xs font-medium rounded-md inline-flex items-center gap-1.5">
                        <span>{tag}</span>
                        <X
                          className="w-3 h-3 cursor-pointer hover:text-red-500"
                          onClick={() => handleRemoveTag(conditionsTreated, setConditionsTreated, tag)}
                        />
                      </span>
                    ))}
                  </div>
                </div>

                {/* Procedures Offered */}
                <div>
                  <label className="block text-xs font-bold text-ink mb-1">Procedures &amp; Surgeries Offered</label>
                  <div className="flex items-center gap-2 mb-2">
                    <input
                      type="text"
                      value={newProcedureInput}
                      onChange={e => setNewProcedureInput(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddTag(proceduresOffered, setProceduresOffered, newProcedureInput, setNewProcedureInput);
                        }
                      }}
                      placeholder="e.g. Fractional CO2 Laser, Punch Biopsy"
                      className="flex-1 px-3 py-1.5 bg-canvas border border-ink-border rounded-lg text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddTag(proceduresOffered, setProceduresOffered, newProcedureInput, setNewProcedureInput)}
                      className="px-3 py-1.5 bg-accent text-white text-xs font-semibold rounded-lg"
                    >
                      Add Tag
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {proceduresOffered.map((tag, idx) => (
                      <span key={idx} className="px-2.5 py-1 bg-white border border-accent text-accent text-xs font-medium rounded-md inline-flex items-center gap-1.5">
                        <span>{tag}</span>
                        <X
                          className="w-3 h-3 cursor-pointer hover:text-red-500"
                          onClick={() => handleRemoveTag(proceduresOffered, setProceduresOffered, tag)}
                        />
                      </span>
                    ))}
                  </div>
                </div>

                {/* Languages Spoken */}
                <div>
                  <label className="block text-xs font-bold text-ink mb-1.5">Languages Spoken for Patient Consultation</label>
                  <div className="flex flex-wrap gap-2">
                    {['English', 'Hindi', 'Kannada', 'Tamil', 'Telugu', 'Malayalam', 'Marathi', 'Bengali'].map(lang => {
                      const isSelected = languages.includes(lang);
                      return (
                        <button
                          key={lang}
                          type="button"
                          onClick={() => {
                            if (isSelected) {
                              setLanguages(languages.filter(l => l !== lang));
                            } else {
                              setLanguages([...languages, lang]);
                            }
                            markDirty();
                          }}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                            isSelected
                              ? 'bg-accent text-white border-accent'
                              : 'bg-white text-ink-body border-ink-border hover:bg-canvas'
                          }`}
                        >
                          {lang}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SECTION E: Hospital & Branch Affiliations */}
          {activeTab === 'affiliations' && (
            <div className="bg-white border border-ink-divider rounded-2xl p-6 shadow-2xs space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-ink">Hospital &amp; Branch Affiliations</h2>
                  <p className="text-xs text-ink-muted mt-0.5">
                    Manage branch postings, consultation fees, and independent practice schedules within this hospital.
                  </p>
                </div>
              </div>

              {/* Exact Scoped Hospital Banner */}
              {(permissions.scoped_hospital_id || permissions.scoped_hospital_name || mode === 'hospital_admin') && (
                <div className="p-4 bg-accent-soft border border-accent-border rounded-xl text-xs text-accent flex items-start gap-3 shadow-2xs">
                  <Building2 className="w-4 h-4 text-accent shrink-0 mt-0.5" />
                  <span className="leading-relaxed">
                    You are managing this doctor's assignments at{' '}
                    <strong className="text-ink">
                      {permissions.scoped_hospital_name ||
                        affiliations.find(h => String(h.hospital_id) === String(permissions.scoped_hospital_id))?.hospital_name ||
                        'CANTO Central Health'}
                    </strong>
                    .
                  </span>
                </div>
              )}

              {affiliations.length === 0 ? (
                <div className="p-8 text-center bg-canvas border border-ink-border rounded-2xl text-xs text-ink-muted">
                  No hospital affiliations assigned yet.
                </div>
              ) : (
                <div className="space-y-6">
                  {affiliations.map(h => {
                    const isHospitalEditable =
                      permissions.can_manage_all_hospitals ||
                      (permissions.scoped_hospital_id
                        ? String(permissions.scoped_hospital_id) === String(h.hospital_id)
                        : true);

                    return (
                      <div
                        key={h.hospital_id}
                        className="border rounded-2xl p-5 space-y-5 transition-colors bg-canvas border-ink-border"
                      >
                        {/* Hospital Header with Branch Count & Role Access Badge */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-ink-divider">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-xl bg-white border border-ink-border text-accent flex items-center justify-center shadow-2xs">
                              <Building2 className="w-5 h-5" />
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                <h3 className="text-sm font-bold text-ink">{h.hospital_name}</h3>
                                <span className="text-[10px] tabular-nums text-ink-muted px-1.5 py-0.5 bg-white border border-ink-border rounded">
                                  {h.hospital_code}
                                </span>
                              </div>
                              <p className="text-[11px] text-ink-muted mt-0.5">
                                Healthcare facility branch network
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2.5 flex-wrap">
                            {/* Accurate branch count indicator */}
                            <span className="px-3 py-1 bg-white border border-ink-border text-xs font-bold text-ink rounded-full shadow-2xs">
                              {h.branches.length} {h.branches.length === 1 ? 'Branch' : 'Branches'} Assigned
                            </span>

                            {isHospitalEditable && (
                              <span className="px-3 py-1 bg-status-successBg text-status-successInk border border-status-successBorder text-xs font-bold rounded-full flex items-center gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 text-status-successInk" />
                                Managing &bull; Active Access
                              </span>
                            )}

                            {/* Assign to another branch button (if authorized) */}
                            {isHospitalEditable && (
                              <button
                                type="button"
                                onClick={() => {
                                  setTargetHospitalForNewBranch(h.hospital_id);
                                  setIsAssignBranchModalOpen(true);
                                }}
                                className="px-3 py-1 bg-accent hover:bg-accent-hover text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors shadow-2xs"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Assign Branch</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {/* List of Branches within this Hospital */}
                        <div className="space-y-4">
                          {h.branches.map(b => {
                            const isEditable = isHospitalEditable;
                            const morningSession = (b.sessions || []).find(s => s.session === 'morning');
                            const eveningSession = (b.sessions || []).find(s => s.session === 'evening');
                            const hasMorning = Boolean(morningSession);
                            const hasEvening = Boolean(eveningSession);
                            const morningStartVal = morningSession?.start_time || '09:00';
                            const morningEndVal = morningSession?.end_time || '13:00';
                            const eveningStartVal = eveningSession?.start_time || '16:00';
                            const eveningEndVal = eveningSession?.end_time || '20:00';
                            const breakStartVal = b.break_start_time || '13:00';
                            const breakEndVal = b.break_end_time || '14:00';
                            const slotDur = b.slot_duration || 20;
                            const workingDays = b.working_days || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
                            const isActive = b.is_active !== false;

                            return (
                              <div
                                key={b.branch_id}
                                className={`border rounded-xl p-4.5 transition-colors ${
                                  isEditable ? 'bg-white border-ink-border' : 'bg-canvas border-ink-divider'
                                } space-y-4`}
                              >
                                {/* Branch Top: Name, City, Status Toggle */}
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-ink-divider">
                                  <div className="flex items-center gap-2.5">
                                    <div className="w-8 h-8 rounded-lg bg-accent-soft text-accent flex items-center justify-center font-bold text-xs">
                                      <Building2 className="w-4 h-4" />
                                    </div>
                                    <div>
                                      <div className="flex items-center gap-2">
                                        <h4 className="text-sm font-bold text-ink">{b.branch_name}</h4>
                                        <span className="text-[10px] tabular-nums px-2 py-0.5 bg-canvas-subtle text-ink-body rounded font-semibold">
                                          {b.code}
                                        </span>
                                      </div>
                                      <p className="text-[11px] text-ink-muted flex items-center gap-1 mt-0.5">
                                        <MapPin className="w-3 h-3 text-accent" />
                                        {b.city || 'Bengaluru'} {b.address ? `• ${b.address}` : ''}
                                      </p>
                                    </div>
                                  </div>

                                  {/* Active/Inactive Assignment Status Toggle */}
                                  <div className="flex items-center gap-2">
                                    {isEditable ? (
                                      <button
                                        type="button"
                                        onClick={() => handleUpdateBranch(b.branch_id, { is_active: !isActive })}
                                        className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors flex items-center gap-1.5 ${
                                          isActive
                                            ? 'bg-status-successBg text-status-successInk border-status-successBorder hover:bg-status-successBg'
                                            : 'bg-gray-100 text-gray-600 border-gray-300 hover:bg-gray-200'
                                        }`}
                                      >
                                        <span className={`w-2 h-2 rounded-full ${isActive ? 'bg-status-successSolid' : 'bg-gray-400'}`} />
                                        {isActive ? 'Accepting Bookings' : 'Inactive (No Bookings)'}
                                      </button>
                                    ) : (
                                      <span
                                        className={`px-3 py-1 rounded-full text-xs font-semibold border flex items-center gap-1.5 ${
                                          isActive
                                            ? 'bg-status-successBg text-status-successInk border-status-successBorder'
                                            : 'bg-gray-50 text-gray-500 border-gray-200'
                                        }`}
                                      >
                                        <span className={`w-2 h-2 rounded-full ${isActive ? 'bg-status-successSolid' : 'bg-gray-400'}`} />
                                        {isActive ? 'Active' : 'Inactive'}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                {/* Read-only Notice if not editable */}
                                {!isEditable && (
                                  <div className="p-2.5 bg-status-warningBg border border-amber-200 rounded-lg text-xs text-amber-900 flex items-center gap-2">
                                    <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                    <span>
                                      Branch assignment and practice schedule are managed by <strong>{h.hospital_name}</strong> administrators.
                                    </span>
                                  </div>
                                )}

                                {/* Row 1: Designation, Consultation Fee, Slot Duration */}
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                  <div>
                                    <label className="block text-[11px] font-bold text-ink-muted mb-1">Branch Designation</label>
                                    <input
                                      type="text"
                                      value={b.designation || personalDesignation}
                                      onChange={e => handleUpdateBranch(b.branch_id, { designation: e.target.value })}
                                      disabled={!isEditable}
                                      placeholder={personalDesignation || 'e.g. Senior Consultant'}
                                      className="w-full px-3 py-2 bg-white border border-ink-border disabled:bg-gray-50 disabled:text-gray-600 rounded-lg text-xs text-ink focus:border-accent focus:outline-none"
                                    />
                                  </div>

                                  <div>
                                    <label className="block text-sm font-semibold text-ink-muted mb-1">Consultation Fee (₹) <span className="font-normal">(Optional)</span></label>
                                    <input
                                      type="number"
                                      step="50"
                                      min="0"
                                      placeholder="Optional"
                                      value={b.consultation_fee ?? ''}
                                      onChange={e => handleUpdateBranch(b.branch_id, { consultation_fee: e.target.value.trim() === '' ? null : Number(e.target.value) })}
                                      disabled={!isEditable}
                                      className="w-full px-3 py-2 bg-white border border-ink-border disabled:bg-gray-50 disabled:text-gray-600 rounded-lg text-sm font-bold text-ink focus:border-accent focus:outline-none"
                                    />
                                  </div>

                                  <div>
                                    <label className="block text-[11px] font-bold text-ink-muted mb-1">Slot Duration</label>
                                    <select
                                      value={slotDur}
                                      onChange={e => handleUpdateBranch(b.branch_id, { slot_duration: Number(e.target.value) })}
                                      disabled={!isEditable}
                                      className="w-full px-3 py-2 bg-white border border-ink-border disabled:bg-gray-50 disabled:text-gray-600 rounded-lg text-xs text-ink focus:border-accent focus:outline-none"
                                    >
                                      <option value={5}>5 Minutes</option>
                                      <option value={10}>10 Minutes</option>
                                      <option value={15}>15 Minutes</option>
                                      <option value={20}>20 Minutes</option>
                                      <option value={30}>30 Minutes</option>
                                      <option value={45}>45 Minutes</option>
                                      <option value={60}>60 Minutes</option>
                                    </select>
                                  </div>
                                </div>

                                {/* Row 2: Working Days */}
                                <div>
                                  <label className="block text-[11px] font-bold text-ink-muted mb-1.5">OPD Working Days</label>
                                  <div className="flex flex-wrap gap-1.5">
                                    {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => {
                                      const isDaySelected = workingDays.includes(day);
                                      return (
                                        <button
                                          key={day}
                                          type="button"
                                          disabled={!isEditable}
                                          onClick={() => {
                                            if (!isEditable) return;
                                            const updated = isDaySelected
                                              ? workingDays.filter(d => d !== day)
                                              : [...workingDays, day];
                                            handleUpdateBranch(b.branch_id, { working_days: updated });
                                          }}
                                          className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                                            isDaySelected
                                              ? 'bg-accent text-white border-accent'
                                              : isEditable
                                              ? 'bg-white text-ink-body border-ink-border hover:border-accent'
                                              : 'bg-gray-100 text-gray-400 border-gray-200'
                                          }`}
                                        >
                                          {day}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>

                                {/* Row 3: Multiple Time Sessions & Break Timings */}
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                                  {/* Morning Session */}
                                  <div className={`p-3 rounded-lg border ${hasMorning ? 'bg-white border-ink-border' : 'bg-gray-50 border-gray-200 opacity-60'}`}>
                                    <div className="flex items-center justify-between mb-2">
                                      <span className="text-xs font-bold text-ink flex items-center gap-1.5">
                                        <Clock className="w-3.5 h-3.5 text-accent" />
                                        <span>Morning Session</span>
                                      </span>
                                      {isEditable && (
                                        <input
                                          type="checkbox"
                                          checked={hasMorning}
                                          onChange={e => {
                                            const currentSessions = (b.sessions || []).filter(s => s.session !== 'morning');
                                            if (e.target.checked) {
                                              currentSessions.push({
                                                session: 'morning',
                                                start_time: morningStartVal,
                                                end_time: morningEndVal,
                                                slot_duration: slotDur
                                              });
                                            }
                                            handleUpdateBranch(b.branch_id, { sessions: currentSessions });
                                          }}
                                          className="rounded text-accent focus:ring-accent"
                                        />
                                      )}
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                      <div>
                                        <span className="text-[10px] text-ink-muted block font-semibold">Start</span>
                                        <input
                                          type="time"
                                          value={morningStartVal}
                                          disabled={!isEditable || !hasMorning}
                                          onChange={e => {
                                            const currentSessions = (b.sessions || []).filter(s => s.session !== 'morning');
                                            currentSessions.push({
                                              session: 'morning',
                                              start_time: e.target.value,
                                              end_time: morningEndVal,
                                              slot_duration: slotDur
                                            });
                                            handleUpdateBranch(b.branch_id, { sessions: currentSessions });
                                          }}
                                          className="w-full px-2 py-1 bg-white border border-ink-border disabled:bg-gray-50 rounded text-xs text-ink"
                                        />
                                      </div>
                                      <div>
                                        <span className="text-[10px] text-ink-muted block font-semibold">End</span>
                                        <input
                                          type="time"
                                          value={morningEndVal}
                                          disabled={!isEditable || !hasMorning}
                                          onChange={e => {
                                            const currentSessions = (b.sessions || []).filter(s => s.session !== 'morning');
                                            currentSessions.push({
                                              session: 'morning',
                                              start_time: morningStartVal,
                                              end_time: e.target.value,
                                              slot_duration: slotDur
                                            });
                                            handleUpdateBranch(b.branch_id, { sessions: currentSessions });
                                          }}
                                          className="w-full px-2 py-1 bg-white border border-ink-border disabled:bg-gray-50 rounded text-xs text-ink"
                                        />
                                      </div>
                                    </div>
                                  </div>

                                  {/* Evening Session */}
                                  <div className={`p-3 rounded-lg border ${hasEvening ? 'bg-white border-ink-border' : 'bg-gray-50 border-gray-200 opacity-60'}`}>
                                    <div className="flex items-center justify-between mb-2">
                                      <span className="text-xs font-bold text-ink flex items-center gap-1.5">
                                        <Clock className="w-3.5 h-3.5 text-accent" />
                                        <span>Evening Session</span>
                                      </span>
                                      {isEditable && (
                                        <input
                                          type="checkbox"
                                          checked={hasEvening}
                                          onChange={e => {
                                            const currentSessions = (b.sessions || []).filter(s => s.session !== 'evening');
                                            if (e.target.checked) {
                                              currentSessions.push({
                                                session: 'evening',
                                                start_time: eveningStartVal,
                                                end_time: eveningEndVal,
                                                slot_duration: slotDur
                                              });
                                            }
                                            handleUpdateBranch(b.branch_id, { sessions: currentSessions });
                                          }}
                                          className="rounded text-accent focus:ring-accent"
                                        />
                                      )}
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                      <div>
                                        <span className="text-[10px] text-ink-muted block font-semibold">Start</span>
                                        <input
                                          type="time"
                                          value={eveningStartVal}
                                          disabled={!isEditable || !hasEvening}
                                          onChange={e => {
                                            const currentSessions = (b.sessions || []).filter(s => s.session !== 'evening');
                                            currentSessions.push({
                                              session: 'evening',
                                              start_time: e.target.value,
                                              end_time: eveningEndVal,
                                              slot_duration: slotDur
                                            });
                                            handleUpdateBranch(b.branch_id, { sessions: currentSessions });
                                          }}
                                          className="w-full px-2 py-1 bg-white border border-ink-border disabled:bg-gray-50 rounded text-xs text-ink"
                                        />
                                      </div>
                                      <div>
                                        <span className="text-[10px] text-ink-muted block font-semibold">End</span>
                                        <input
                                          type="time"
                                          value={eveningEndVal}
                                          disabled={!isEditable || !hasEvening}
                                          onChange={e => {
                                            const currentSessions = (b.sessions || []).filter(s => s.session !== 'evening');
                                            currentSessions.push({
                                              session: 'evening',
                                              start_time: eveningStartVal,
                                              end_time: e.target.value,
                                              slot_duration: slotDur
                                            });
                                            handleUpdateBranch(b.branch_id, { sessions: currentSessions });
                                          }}
                                          className="w-full px-2 py-1 bg-white border border-ink-border disabled:bg-gray-50 rounded text-xs text-ink"
                                        />
                                      </div>
                                    </div>
                                  </div>

                                  {/* Break Timings */}
                                  <div className="p-3 rounded-lg border bg-white border-ink-border">
                                    <div className="flex items-center justify-between mb-2">
                                      <span className="text-xs font-bold text-ink flex items-center gap-1.5">
                                        <Clock className="w-3.5 h-3.5 text-amber-600" />
                                        <span>Break Timings</span>
                                      </span>
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                      <div>
                                        <span className="text-[10px] text-ink-muted block font-semibold">Start</span>
                                        <input
                                          type="time"
                                          value={breakStartVal}
                                          disabled={!isEditable}
                                          onChange={e => handleUpdateBranch(b.branch_id, { break_start_time: e.target.value })}
                                          className="w-full px-2 py-1 bg-white border border-ink-border disabled:bg-gray-50 rounded text-xs text-ink"
                                        />
                                      </div>
                                      <div>
                                        <span className="text-[10px] text-ink-muted block font-semibold">End</span>
                                        <input
                                          type="time"
                                          value={breakEndVal}
                                          disabled={!isEditable}
                                          onChange={e => handleUpdateBranch(b.branch_id, { break_end_time: e.target.value })}
                                          className="w-full px-2 py-1 bg-white border border-ink-border disabled:bg-gray-50 rounded text-xs text-ink"
                                        />
                                      </div>
                                    </div>
                                  </div>
                                </div>

                                {/* Row 4: Consultation & Follow-up Rules (inside each branch card) */}
                                <div className="p-3.5 rounded-lg border bg-canvas border-ink-divider space-y-3">
                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                    <div>
                                      <span className="text-xs font-bold text-ink">Follow-up &amp; Consultation Rules</span>
                                      <p className="text-[11px] text-ink-muted">
                                        Post-consultation complimentary review window and patient policy notes.
                                      </p>
                                    </div>
                                    <label className="relative inline-flex items-center gap-2 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={followUpEligible}
                                        disabled={!isEditable}
                                        onChange={e => { setFollowUpEligible(e.target.checked); markDirty(); }}
                                        className="rounded text-accent focus:ring-accent"
                                      />
                                      <span className="text-xs font-semibold text-ink">Complimentary Follow-up Review</span>
                                    </label>
                                  </div>

                                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                    <div>
                                      <label className="block text-[11px] font-bold text-ink-muted mb-1">Base Fee (₹) <span className="font-normal">(Optional)</span></label>
                                      <input
                                        type="number"
                                        min="0"
                                        step="50"
                                        value={baseFee ?? ''}
                                        placeholder="Optional"
                                        disabled={!isEditable}
                                        onChange={e => { setBaseFee(e.target.value === '' ? null : Number(e.target.value)); markDirty(); }}
                                        className="w-full px-2.5 py-1.5 bg-white border border-ink-border disabled:bg-gray-50 rounded text-xs font-bold text-ink"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[11px] font-bold text-ink-muted mb-1">Follow-up Validity (Days)</label>
                                      <input
                                        type="number"
                                        min="1"
                                        max="60"
                                        value={followUpDays}
                                        disabled={!isEditable}
                                        onChange={e => { setFollowUpDays(Number(e.target.value)); markDirty(); }}
                                        className="w-full px-2.5 py-1.5 bg-white border border-ink-border disabled:bg-gray-50 rounded text-xs text-ink"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[11px] font-bold text-ink-muted mb-1">Policy Notes</label>
                                      <input
                                        type="text"
                                        value={followUpPolicyNotes}
                                        disabled={!isEditable}
                                        onChange={e => { setFollowUpPolicyNotes(e.target.value); markDirty(); }}
                                        placeholder="e.g. Free review within 14 days"
                                        className="w-full px-2.5 py-1.5 bg-white border border-ink-border disabled:bg-gray-50 rounded text-xs text-ink"
                                      />
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* SECTION H: Public Profile Presence & Media Embeds */}
          {activeTab === 'public_profile' && (
            <div className="bg-white border border-ink-divider rounded-2xl p-6 shadow-2xs space-y-6">
              <div>
                <h2 className="text-lg font-bold text-ink">Public Profile Presence &amp; Media Embeds</h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Verified social handles, clinical educational embeds (YouTube, Instagram reels), and public inquiries.
                </p>
              </div>

              <div className="p-4 bg-canvas border border-ink-divider rounded-xl flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-ink">Display Social Media &amp; Media Embeds Publicly</div>
                  <div className="text-[11px] text-ink-muted">
                    Controls whether verified social profiles and educational reels appear on the patient-facing doctor profile page.
                  </div>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showSocialPublic}
                    onChange={e => { setShowSocialPublic(e.target.checked); markDirty(); }}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-accent"></div>
                </label>
              </div>

              {/* Social & Web Links */}
              <div className="space-y-3">
                <h3 className="text-sm font-bold text-ink">Social &amp; Web Links</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {[
                    { label: 'LinkedIn', val: linkedin, set: setLinkedin, placeholder: 'https://www.linkedin.com/in/dr-ananya-sharma' },
                    { label: 'Instagram', val: instagram, set: setInstagram, placeholder: 'https://www.instagram.com/drananyasharma' },
                    { label: 'Facebook', val: facebook, set: setFacebook, placeholder: 'https://www.facebook.com/drananyasharma' },
                    { label: 'X (Twitter)', val: twitterX, set: setTwitterX, placeholder: 'https://x.com/drananyasharma' },
                    { label: 'YouTube', val: youtube, set: setYoutube, placeholder: 'https://www.youtube.com/@drananyasharma' },
                    { label: 'Website', val: website, set: setWebsite, placeholder: 'https://drananyasharma.in' },
                  ].map((field) => {
                    const urlErr = validateHttpsSocialUrl(field.val);
                    return (
                      <div key={field.label}>
                        <label className="block text-sm font-semibold text-ink mb-1.5">{field.label}</label>
                        <input
                          type="url"
                          value={field.val}
                          onChange={e => { field.set(e.target.value); markDirty(); }}
                          placeholder={field.placeholder}
                          className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                        />
                        {urlErr && (
                          <p className="text-sm text-status-dangerInk mt-1">{urlErr}</p>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-ink-divider">
                  <div>
                    <label className="block text-sm font-semibold text-ink mb-1.5">Instagram Username (Optional)</label>
                    <input
                      type="text"
                      maxLength={32}
                      value={instagramUsername}
                      onChange={e => { setInstagramUsername(e.target.value.replace(/^@+/, '')); markDirty(); }}
                      placeholder="e.g. drananyasharma"
                      className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-ink mb-1.5">Instagram Display Name (Optional)</label>
                    <input
                      type="text"
                      maxLength={80}
                      value={instagramDisplayName}
                      onChange={e => { setInstagramDisplayName(e.target.value.slice(0, 80)); markDirty(); }}
                      placeholder="e.g. Dr. Ananya Sharma"
                      className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-ink mb-1.5">Followers Count (Optional)</label>
                    <input
                      type="number"
                      min={0}
                      value={instagramFollowersCount}
                      onChange={e => { setInstagramFollowersCount(e.target.value); markDirty(); }}
                      placeholder="e.g. 1188"
                      className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-ink mb-1.5">Following Count (Optional)</label>
                    <input
                      type="number"
                      min={0}
                      value={instagramFollowingCount}
                      onChange={e => { setInstagramFollowingCount(e.target.value); markDirty(); }}
                      placeholder="e.g. 47"
                      className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                    />
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-sm font-semibold text-ink">Instagram Bio (Optional)</label>
                    <span className="text-sm text-ink-muted tabular-nums">
                      {instagramBio.length} / 150
                    </span>
                  </div>
                  <input
                    type="text"
                    maxLength={150}
                    value={instagramBio}
                    onChange={e => { setInstagramBio(e.target.value.slice(0, 150)); markDirty(); }}
                    placeholder="e.g. Sharing heart-health tips and clinic updates."
                    className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                  />
                </div>
              </div>

              {(website || linkedin || instagram || facebook || twitterX || youtube) && (
                <div className="p-3.5 rounded-xl bg-canvas border border-ink-divider space-y-2">
                  <p className="text-sm font-semibold text-ink-muted">
                    Public Social Links Preview
                  </p>
                  <DoctorSocialIconLinks
                    doctor={{
                      linkedin_url: linkedin,
                      instagram_url: instagram,
                      facebook_url: facebook,
                      x_url: twitterX,
                      youtube_url: youtube,
                      website_url: website,
                    }}
                  />
                </div>
              )}

              {/* Media Embeds: Instagram Reel & YouTube Video */}
              <div className="pt-4 border-t border-ink-divider space-y-4">
                <h3 className="text-sm font-bold text-ink">Featured Educational Video &amp; Post Embeds</h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-ink mb-1">YouTube Video / Lecture URL</label>
                    <input
                      type="url"
                      value={youtubeVideo}
                      onChange={e => { setYoutubeVideo(e.target.value); markDirty(); }}
                      placeholder="https://www.youtube.com/watch?v=..."
                      className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-xs"
                    />
                    <p className="text-[10px] text-ink-muted mt-1">Renders embedded player on doctor's public page.</p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-ink mb-1">Instagram Post / Reel URL</label>
                    <input
                      type="url"
                      value={instagramPost}
                      onChange={e => { setInstagramPost(e.target.value); markDirty(); }}
                      placeholder="https://www.instagram.com/reel/..."
                      className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-xs"
                    />
                    <p className="text-[10px] text-ink-muted mt-1">Embeds clinical patient education reels.</p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-ink mb-1">LinkedIn Post Embed Code or URL</label>
                  <input
                    type="text"
                    value={linkedinEmbed}
                    onChange={e => { setLinkedinEmbed(e.target.value); markDirty(); }}
                    placeholder="https://www.linkedin.com/embed/feed/update/..."
                    className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-xs tabular-nums"
                  />
                </div>
              </div>

              {/* Public Contact Inquiries */}
              <div className="pt-4 border-t border-ink-divider space-y-4">
                <h3 className="text-sm font-bold text-ink">Public Clinical Inquiries &amp; Appointment Helpline</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-ink mb-1">Public Helpline Phone</label>
                    <input
                      type="tel"
                      value={publicContactPhone}
                      onChange={e => { setPublicContactPhone(e.target.value); markDirty(); }}
                      placeholder="+91 80 4912 0101"
                      className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-ink mb-1">Public Inquiry Email</label>
                    <input
                      type="email"
                      value={publicContactEmail}
                      onChange={e => { setPublicContactEmail(e.target.value); markDirty(); }}
                      placeholder="dr.ananya.sharma@cantohealth.io"
                      className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-xs"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Assign to Another Branch Drawer */}
        {isAssignBranchModalOpen && (
          <Drawer
            isOpen={isAssignBranchModalOpen}
            onClose={() => setIsAssignBranchModalOpen(false)}
            title="Assign Doctor to Branch"
            subtitle={`Assign ${personalName} to an additional branch location at ${
              affiliations.find(h => h.hospital_id === targetHospitalForNewBranch)?.hospital_name || 'your hospital'
            }`}
            size="md"
            footer={
              <>
                <button
                  type="button"
                  onClick={() => setIsAssignBranchModalOpen(false)}
                  className="px-4 py-2 border border-ink-border text-sm font-semibold rounded-lg text-ink-muted hover:bg-canvas"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmAssignBranch}
                  disabled={!newBranchToAssignId}
                  className="px-4 py-2 bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-sm font-semibold rounded-lg inline-flex items-center gap-2 transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  <span>Confirm Assignment</span>
                </button>
              </>
            }
          >
            <div className="space-y-5 text-sm">
              <div>
                <label className="font-semibold text-ink block mb-1.5">Select Branch *</label>
                <select
                  value={newBranchToAssignId}
                  onChange={e => setNewBranchToAssignId(e.target.value)}
                  className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm font-semibold text-ink"
                >
                  <option value="">-- Choose Branch Location --</option>
                  {availableBranches
                    .filter(b => {
                      if (targetHospitalForNewBranch && b.hospital_id && String(b.hospital_id) !== String(targetHospitalForNewBranch)) {
                        return false;
                      }
                      const targetGroup = affiliations.find(h => h.hospital_id === targetHospitalForNewBranch);
                      if (targetGroup?.branches.some(existing => String(existing.branch_id) === String(b.branch_id || b.ROWID || b.id))) {
                        return false;
                      }
                      return true;
                    })
                    .map(b => (
                      <option key={b.branch_id || b.ROWID || b.id} value={b.branch_id || b.ROWID || b.id}>
                        {b.name || b.branch_name} ({b.code || 'BR'}) - {b.city || 'Bengaluru'}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="font-semibold text-ink block mb-1.5">Branch Designation</label>
                <input
                  type="text"
                  value={newBranchDesignation}
                  onChange={e => setNewBranchDesignation(e.target.value)}
                  placeholder={personalDesignation || "e.g. Senior Visiting Consultant"}
                  className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                />
              </div>

              <div>
                <label className="font-semibold text-ink block mb-1.5">Consultation Fee (₹) <span className="font-normal text-ink-muted">(Optional)</span></label>
                <input
                  type="number"
                  step="50"
                  min="0"
                  placeholder="Optional"
                  value={newBranchFee}
                  onChange={e => setNewBranchFee(e.target.value)}
                  className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm font-semibold text-ink"
                />
              </div>

              <div>
                <label className="font-semibold text-ink block mb-1.5">Working Days</label>
                <div className="flex flex-wrap gap-2 pt-1">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => (
                    <button
                      key={day}
                      type="button"
                      onClick={() => {
                        if (newBranchDays.includes(day)) {
                          setNewBranchDays(newBranchDays.filter(d => d !== day));
                        } else {
                          setNewBranchDays([...newBranchDays, day]);
                        }
                      }}
                      className={`px-3 py-1.5 rounded-lg text-sm font-semibold border transition-colors ${
                        newBranchDays.includes(day)
                          ? 'bg-accent text-white border-accent'
                          : 'bg-white text-ink-body border-ink-border'
                      }`}
                    >
                      {day}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </Drawer>
        )}
      </div>
    </div>
  );
};
export default DoctorProfileEditor;
