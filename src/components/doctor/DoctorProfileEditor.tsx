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
import { apiUrl } from '../../lib/apiConfig';
import { useToast } from '../common/Toast';
import { Modal } from '../common/Modal';
import { ImageFileUpload } from '../common/ImageFileUpload';
import { HospitalAdminSession } from '../../types/database';

export type EditorTab = 
  | 'personal'
  | 'qualifications'
  | 'specialities'
  | 'clinical'
  | 'affiliations'
  | 'schedule'
  | 'consultation'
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
  consultation_fee: number;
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
  const [primarySpecId, setPrimarySpecId] = useState<number | null>(null);
  const [primarySpecName, setPrimarySpecName] = useState('');
  const [additionalSpecs, setAdditionalSpecs] = useState<Array<{ speciality_id: number; name: string }>>([]);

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
  const [baseFee, setBaseFee] = useState(900);
  const [followUpEligible, setFollowUpEligible] = useState(true);
  const [followUpDays, setFollowUpDays] = useState(14);
  const [followUpFeeType, setFollowUpFeeType] = useState('free');
  const [followUpFeeAmount, setFollowUpFeeAmount] = useState(0);
  const [followUpPolicyNotes, setFollowUpPolicyNotes] = useState('');

  // Section H: Public Presence & Media
  const [website, setWebsite] = useState('');
  const [instagram, setInstagram] = useState('');
  const [instagramPost, setInstagramPost] = useState('');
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
  const [newBranchFee, setNewBranchFee] = useState(900);
  const [newBranchDesignation, setNewBranchDesignation] = useState('');
  const [newBranchDays, setNewBranchDays] = useState<string[]>(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);

  // Doctor slug for public view link
  const doctorSlug = useMemo(() => {
    const raw = personalName.replace(/Dr\.?/gi, '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
    return raw || `doc-${doctorId}`;
  }, [personalName, doctorId]);

  // Load complete doctor profile
  const fetchCompleteProfile = async () => {
    setIsLoading(true);
    setLoadError('');
    try {
      const headers: Record<string, string> = {};
      if (adminSession?.token) {
        headers['Authorization'] = `Bearer ${adminSession.token}`;
      } else {
        const stored = sessionStorage.getItem('canto_hospital_admin_session') || localStorage.getItem('canto_hospital_admin_session');
        if (stored) {
          try {
            const parsed = JSON.parse(stored);
            if (parsed.token) headers['Authorization'] = `Bearer ${parsed.token}`;
          } catch (e) {}
        }
      }

      const res = await fetch(apiUrl(`/api/catalyst/doctor-editor/${doctorId}`), { headers });
      if (!res.ok) {
        throw new Error(`Failed to load doctor profile (HTTP ${res.status})`);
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
      setPrimarySpecName(s.primary_speciality_name || 'General Medicine');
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
          setBaseFee(firstBranch.consultation_fee || 900);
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
      setWebsite(sl.website || pub.website || '');
      setInstagram(sl.instagram || '');
      setInstagramPost(sl.instagram_post || '');
      setYoutube(sl.youtube || '');
      setYoutubeVideo(sl.youtube_video || '');
      setLinkedin(sl.linkedin || '');
      setLinkedinEmbed(sl.linkedin_embed || '');
      setTwitterX(sl.x || '');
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
      consultation_fee: Number(newBranchFee) || 900,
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
    setIsSaving(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (adminSession?.token) {
        headers['Authorization'] = `Bearer ${adminSession.token}`;
      } else {
        const stored = sessionStorage.getItem('canto_hospital_admin_session') || localStorage.getItem('canto_hospital_admin_session');
        if (stored) {
          try {
            const parsed = JSON.parse(stored);
            if (parsed.token) headers['Authorization'] = `Bearer ${parsed.token}`;
          } catch (e) {}
        }
      }

      // Format updated sessions for current selected branch
      const currentSessions: any[] = [];
      if (hasMorningSession) {
        currentSessions.push({
          session: 'morning',
          start_time: morningStart,
          end_time: morningEnd,
          slot_duration: Number(slotDuration)
        });
      }
      if (hasEveningSession) {
        currentSessions.push({
          session: 'evening',
          start_time: eveningStart,
          end_time: eveningEnd,
          slot_duration: Number(slotDuration)
        });
      }

      // Sync current branch schedule state back into affiliations before save only if in schedule tab
      let finalAffiliations = affiliations;
      if (activeTab === 'schedule' && selectedBranchId) {
        finalAffiliations = affiliations.map(h => ({
          ...h,
          branches: h.branches.map(b => {
            if (String(b.branch_id) === String(selectedBranchId)) {
              return {
                ...b,
                working_days: activeWorkingDays,
                slot_duration: Number(slotDuration),
                break_start_time: breakStart,
                break_end_time: breakEnd,
                sessions: currentSessions
              };
            }
            return b;
          })
        }));
      }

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
          social_links: {
            website: website,
            instagram: instagram,
            instagram_post: instagramPost,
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
    { id: 'specialities', label: 'Specialities & Clinical Focus', icon: Heart },
    { id: 'clinical', label: 'Clinical Biography & Expertise', icon: FileText },
    { id: 'affiliations', label: 'Hospital & Branch Affiliations', icon: Building2 },
    { id: 'schedule', label: 'Branch Schedule & Timings', icon: Calendar },
    { id: 'consultation', label: 'Consultation & Follow-up Rules', icon: Clock },
    { id: 'public_profile', label: 'Public Profile & Media Embeds', icon: Globe },
  ];

  if (isLoading) {
    return (
      <div className="min-h-[500px] flex flex-col items-center justify-center p-8 text-center bg-white rounded-2xl border border-[#E2E8F0]">
        <RefreshCw className="w-8 h-8 text-[#0D817C] animate-spin mb-3" />
        <h3 className="text-sm font-bold text-[#193638]">Loading Complete Doctor Practice Profile...</h3>
        <p className="text-xs text-[#667A7B] mt-1 max-w-sm">
          Retrieving authoritative credentials, multi-branch schedules, and clinical tags from Catalyst Data Store.
        </p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-[400px] flex flex-col items-center justify-center p-8 text-center bg-white rounded-2xl border border-red-200">
        <AlertCircle className="w-10 h-10 text-red-500 mb-3" />
        <h3 className="text-base font-bold text-[#193638]">Failed to Load Doctor Profile</h3>
        <p className="text-xs text-red-600 mt-1 max-w-md">{loadError}</p>
        <button
          type="button"
          onClick={fetchCompleteProfile}
          className="mt-4 px-4 py-2 bg-[#0D817C] text-white text-xs font-semibold rounded-lg hover:bg-[#193638] transition-colors"
        >
          Retry Connection
        </button>
      </div>
    );
  }

  return (
    <div className="bg-[#F8FAFA] min-h-screen pb-16">
      {/* Sticky Top Header Bar */}
      <div className="sticky top-0 z-30 bg-white border-b border-[#E2E8F0] px-4 sm:px-8 py-3.5 shadow-2xs">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          {/* Left: Avatar, Name, Designation & Mode */}
          <div className="flex items-center gap-3.5">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="p-2 hover:bg-[#F8FAFA] border border-[#CCDCDA] text-[#193638] rounded-lg transition-colors"
                title="Back to Roster"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}

            <div className="relative">
              {personalAvatar ? (
                <img
                  src={personalAvatar}
                  alt={personalName}
                  className="w-11 h-11 rounded-xl object-cover border border-[#CCDCDA]"
                />
              ) : (
                <div className="w-11 h-11 rounded-xl bg-[#E6F3F2] border border-[#CCDCDA] flex items-center justify-center font-bold text-[#0D817C] text-sm">
                  {personalName.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase() || 'DR'}
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold text-[#193638] leading-tight">
                  {personalTitle} {personalName}
                </h1>

                {/* Mode Badge */}
                {permissions.viewer_role === 'primary_admin' || permissions.viewer_role === 'branch_admin' || permissions.viewer_role === 'super_admin' ? (
                  <span className="px-2 py-0.5 bg-[#E6F3F2] text-[#0D817C] text-[10px] font-bold rounded-md border border-[#CCDCDA] inline-flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3 text-[#0D817C]" />
                    <span>Hospital Admin Mode</span>
                  </span>
                ) : (
                  <span className="px-2 py-0.5 bg-blue-50 text-blue-700 text-[10px] font-bold rounded-md border border-blue-200 inline-flex items-center gap-1">
                    <UserCheck className="w-3 h-3 text-blue-600" />
                    <span>Doctor Self-Management</span>
                  </span>
                )}

                {hasUnsavedChanges && (
                  <span className="px-2 py-0.5 bg-amber-50 text-amber-700 text-[10px] font-bold rounded-full border border-amber-200 animate-pulse">
                    Unsaved Changes
                  </span>
                )}
              </div>

              <p className="text-xs text-[#667A7B] mt-0.5">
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
              className="px-3 py-2 bg-white hover:bg-[#F8FAFA] border border-[#CCDCDA] text-xs font-semibold text-[#193638] rounded-lg inline-flex items-center gap-1.5 transition-colors"
            >
              <span>View Public Profile</span>
              <ExternalLink className="w-3.5 h-3.5 text-[#0D817C]" />
            </a>

            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="px-3 py-2 bg-white hover:bg-[#F8FAFA] border border-[#CCDCDA] text-xs font-semibold text-[#667A7B] rounded-lg transition-colors"
              >
                Cancel
              </button>
            )}

            <button
              type="button"
              onClick={handleSaveAll}
              disabled={isSaving}
              className="px-4 py-2 bg-[#193638] hover:bg-[#0D817C] disabled:bg-gray-400 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors shadow-xs"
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
          <div className="bg-white border border-[#E2E8F0] rounded-2xl p-2.5 shadow-2xs sticky top-24 space-y-1">
            <div className="px-3 py-2 text-[10px] font-bold text-[#667A7B] uppercase tracking-wider">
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
                      ? 'bg-[#193638] text-white shadow-xs'
                      : 'text-[#526667] hover:bg-[#F8FAFA] hover:text-[#193638]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-[#0D817C]'}`} />
                    <span className="truncate">{item.label}</span>
                  </div>
                  {isActive && <ChevronDown className="w-3.5 h-3.5 -rotate-90 text-white shrink-0" />}
                </button>
              );
            })}

            {/* Credential Status Box in Sidebar */}
            <div className="pt-3 mt-3 border-t border-[#E2E8F0] px-3 pb-1">
              <div className="text-[10px] font-bold text-[#667A7B] uppercase tracking-wider mb-2">
                Credential Status
              </div>
              <div className={`p-2.5 rounded-xl border text-xs flex items-start gap-2 ${
                qualRegVerified
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-amber-50 border-amber-200 text-amber-800'
              }`}>
                {qualRegVerified ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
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
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 shadow-2xs space-y-6">
              <div>
                <h2 className="text-lg font-bold text-[#193638]">Personal &amp; Identity Profile</h2>
                <p className="text-xs text-[#667A7B] mt-0.5">
                  Core clinician identification, profile photograph, official designations, and active booking availability.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#193638] mb-1">Title</label>
                  <input
                    type="text"
                    value={personalTitle}
                    onChange={e => { setPersonalTitle(e.target.value); markDirty(); }}
                    placeholder="e.g. Dr. / Prof. Dr."
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] outline-none"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-bold text-[#193638] mb-1">Public Display Name</label>
                  <input
                    type="text"
                    value={personalName}
                    onChange={e => { setPersonalName(e.target.value); markDirty(); }}
                    placeholder="Full Doctor Name"
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#193638] mb-1">Clinical Designation</label>
                <input
                  type="text"
                  value={personalDesignation}
                  onChange={e => { setPersonalDesignation(e.target.value); markDirty(); }}
                  placeholder="e.g. Director of Clinical Dermatology & Laser Surgery"
                  className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] outline-none"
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
                authToken={adminSession?.token}
                aspect="avatar"
                placeholderTitle="Upload doctor photo"
                helperText="Upload a PNG or JPG headshot (max 2 MB, square 400x400px recommended)."
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#193638] mb-1">Official Doctor Email</label>
                  <input
                    type="email"
                    value={personalEmail}
                    onChange={e => { setPersonalEmail(e.target.value); markDirty(); }}
                    placeholder="dr.specialist@cantohealth.io"
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#193638] mb-1">Direct Contact Phone</label>
                  <input
                    type="tel"
                    value={personalPhone}
                    onChange={e => { setPersonalPhone(e.target.value); markDirty(); }}
                    placeholder="+91 98450 11223"
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] outline-none"
                  />
                </div>
              </div>

              {/* Status & Availability Controls */}
              <div className="p-4 bg-[#F8FAFA] border border-[#E2E8F0] rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold text-[#193638]">Active Patient Booking Status</div>
                    <div className="text-[11px] text-[#667A7B]">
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
                    <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#0D817C]"></div>
                  </label>
                </div>

                <div className="pt-2 border-t border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-[#193638]">Planned Leave / Time-Off Until</div>
                    <div className="text-[11px] text-[#667A7B]">Doctor will be marked on leave until this date.</div>
                  </div>
                  <input
                    type="date"
                    value={personalTimeOffUntil}
                    onChange={e => { setPersonalTimeOffUntil(e.target.value); markDirty(); }}
                    className="px-3 py-1.5 bg-white border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* SECTION B: Professional Qualifications & Credentialing */}
          {activeTab === 'qualifications' && (
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 shadow-2xs space-y-6">
              <div>
                <h2 className="text-lg font-bold text-[#193638]">Professional Qualifications &amp; Credentialing</h2>
                <p className="text-xs text-[#667A7B] mt-0.5">
                  Degrees, institutions, medical registration council licenses, and verified clinical credentials.
                </p>
              </div>

              {/* Credential Verification Notice */}
              <div className={`p-4 rounded-xl border flex items-start gap-3 ${
                qualRegVerified
                  ? 'bg-emerald-50/70 border-emerald-200'
                  : 'bg-amber-50/70 border-amber-200'
              }`}>
                {qualRegVerified ? (
                  <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                )}
                <div className="flex-1">
                  <div className="text-xs font-bold text-[#193638] flex items-center justify-between">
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
                            ? 'bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                            : 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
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
                  <p className="text-[11px] text-[#526667] mt-1 leading-relaxed">
                    {permissions.can_verify_credentials
                      ? 'As an authorized Hospital Administrator, you have permission to verify medical council licenses and credential records.'
                      : 'Doctors can submit changes to their medical license information. If you modify your registration number, credential status will reset to Pending Verification until reviewed by your Hospital Administrator.'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#193638] mb-1">Summary Headline</label>
                  <input
                    type="text"
                    value={qualHeadline}
                    onChange={e => { setQualHeadline(e.target.value); markDirty(); }}
                    placeholder="e.g. MBBS, MD (Dermatology), DNB, FAAD"
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] outline-none"
                  />
                  <p className="text-[10px] text-[#667A7B] mt-1">Displayed directly under the doctor name on booking cards.</p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#193638] mb-1">Total Experience (Years)</label>
                  <input
                    type="number"
                    min="0"
                    max="60"
                    value={qualExperience}
                    onChange={e => { setQualExperience(Number(e.target.value)); markDirty(); }}
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] outline-none"
                  />
                </div>
              </div>

              {/* Medical Council License Inputs */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 bg-[#F8FAFA] border border-[#E2E8F0] rounded-xl">
                <div>
                  <label className="block text-xs font-bold text-[#193638] mb-1">Registration Number</label>
                  <input
                    type="text"
                    value={qualRegNumber}
                    onChange={e => { 
                      setQualRegNumber(e.target.value); 
                      markDirty(); 
                    }}
                    placeholder="KMC-78412-2017"
                    className="w-full px-3 py-2 bg-white border border-[#CCDCDA] rounded-lg text-xs font-mono text-[#193638] focus:ring-1 focus:ring-[#0D817C] outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#193638] mb-1">Medical Council</label>
                  <input
                    type="text"
                    value={qualRegCouncil}
                    onChange={e => { setQualRegCouncil(e.target.value); markDirty(); }}
                    placeholder="Karnataka Medical Council"
                    className="w-full px-3 py-2 bg-white border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#193638] mb-1">Registration Year</label>
                  <input
                    type="number"
                    value={qualRegYear}
                    onChange={e => { setQualRegYear(Number(e.target.value)); markDirty(); }}
                    className="w-full px-3 py-2 bg-white border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] outline-none"
                  />
                </div>
              </div>

              {/* Detailed Qualifications Table */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-bold text-[#193638] flex items-center gap-2">
                    <Award className="w-4 h-4 text-[#0D817C]" />
                    <span>Academic Degrees &amp; Post-Graduation Details</span>
                  </h3>
                  <button
                    type="button"
                    onClick={handleAddQualification}
                    className="px-3 py-1.5 bg-[#E6F3F2] text-[#0D817C] hover:bg-[#0D817C] hover:text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Degree</span>
                  </button>
                </div>

                {qualItems.length === 0 ? (
                  <div className="p-6 bg-[#F8FAFA] border border-dashed border-[#CCDCDA] rounded-xl text-center text-xs text-[#667A7B]">
                    No qualification items added. Click "Add Degree" to add MBBS, MD, DM, or Fellowships.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {qualItems.map((q, idx) => (
                      <div
                        key={q.id || idx}
                        className="p-3.5 bg-[#F8FAFA] border border-[#CCDCDA] rounded-xl grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
                      >
                        <div className="md:col-span-3">
                          <label className="block text-[10px] font-bold text-[#667A7B] mb-0.5">Degree / Diploma</label>
                          <input
                            type="text"
                            value={q.degree}
                            onChange={e => handleUpdateQualification(idx, 'degree', e.target.value)}
                            placeholder="MBBS"
                            className="w-full px-2.5 py-1.5 bg-white border border-[#CCDCDA] rounded-md text-xs font-bold text-[#193638]"
                          />
                        </div>

                        <div className="md:col-span-4">
                          <label className="block text-[10px] font-bold text-[#667A7B] mb-0.5">Institution / University</label>
                          <input
                            type="text"
                            value={q.institution}
                            onChange={e => handleUpdateQualification(idx, 'institution', e.target.value)}
                            placeholder="AIIMS, New Delhi"
                            className="w-full px-2.5 py-1.5 bg-white border border-[#CCDCDA] rounded-md text-xs text-[#193638]"
                          />
                        </div>

                        <div className="md:col-span-3">
                          <label className="block text-[10px] font-bold text-[#667A7B] mb-0.5">Field / Specialisation</label>
                          <input
                            type="text"
                            value={q.field}
                            onChange={e => handleUpdateQualification(idx, 'field', e.target.value)}
                            placeholder="Dermatology"
                            className="w-full px-2.5 py-1.5 bg-white border border-[#CCDCDA] rounded-md text-xs text-[#193638]"
                          />
                        </div>

                        <div className="md:col-span-1">
                          <label className="block text-[10px] font-bold text-[#667A7B] mb-0.5">Year</label>
                          <input
                            type="number"
                            value={q.year}
                            onChange={e => handleUpdateQualification(idx, 'year', Number(e.target.value))}
                            className="w-full px-2 py-1.5 bg-white border border-[#CCDCDA] rounded-md text-xs text-[#193638]"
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
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-[#E2E8F0]">
                {/* Awards */}
                <div>
                  <label className="block text-xs font-bold text-[#193638] mb-1">Awards &amp; Recognitions</label>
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
                      className="flex-1 px-3 py-1.5 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddTag(awards, setAwards, newAwardInput, setNewAwardInput)}
                      className="px-3 py-1.5 bg-[#193638] text-white text-xs font-semibold rounded-lg"
                    >
                      Add
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {awards.map((a, idx) => (
                      <span key={idx} className="px-2.5 py-1 bg-[#E6F3F2] text-[#0D817C] text-xs font-medium rounded-md inline-flex items-center gap-1.5">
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
                  <label className="block text-xs font-bold text-[#193638] mb-1">Memberships &amp; Fellowships</label>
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
                      className="flex-1 px-3 py-1.5 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddTag(memberships, setMemberships, newMembershipInput, setNewMembershipInput)}
                      className="px-3 py-1.5 bg-[#193638] text-white text-xs font-semibold rounded-lg"
                    >
                      Add
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {memberships.map((m, idx) => (
                      <span key={idx} className="px-2.5 py-1 bg-[#F8FAFA] border border-[#CCDCDA] text-[#193638] text-xs font-medium rounded-md inline-flex items-center gap-1.5">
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

          {/* SECTION C: Specialities & Clinical Focus */}
          {activeTab === 'specialities' && (
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 shadow-2xs space-y-6">
              <div>
                <h2 className="text-lg font-bold text-[#193638]">Specialities &amp; Clinical Focus</h2>
                <p className="text-xs text-[#667A7B] mt-0.5">
                  Designate the primary speciality for directory listings, plus secondary clinical disciplines.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#193638] mb-1">Primary Speciality</label>
                <select
                  value={primarySpecId || ''}
                  onChange={e => {
                    const sid = Number(e.target.value);
                    setPrimarySpecId(sid);
                    const match = availableSpecialities.find(s => s.speciality_id === sid);
                    if (match) setPrimarySpecName(match.name);
                    markDirty();
                  }}
                  className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs font-semibold text-[#193638] focus:ring-1 focus:ring-[#0D817C] outline-none"
                >
                  <option value="">Select Primary Speciality...</option>
                  {availableSpecialities.map(sp => (
                    <option key={sp.speciality_id} value={sp.speciality_id}>
                      {sp.name}
                    </option>
                  ))}
                </select>
                <p className="text-[10px] text-[#667A7B] mt-1">
                  The doctor will be primarily listed under this department across patient search filters.
                </p>
              </div>

              {/* Additional Specialities Checklist */}
              <div>
                <label className="block text-xs font-bold text-[#193638] mb-2">Additional Specialities &amp; Cross-Disciplines</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                  {availableSpecialities
                    .filter(sp => sp.speciality_id !== primarySpecId)
                    .map(sp => {
                      const isSelected = additionalSpecs.some(s => s.speciality_id === sp.speciality_id);
                      return (
                        <div
                          key={sp.speciality_id}
                          onClick={() => {
                            if (isSelected) {
                              setAdditionalSpecs(additionalSpecs.filter(s => s.speciality_id !== sp.speciality_id));
                            } else {
                              setAdditionalSpecs([...additionalSpecs, { speciality_id: sp.speciality_id, name: sp.name }]);
                            }
                            markDirty();
                          }}
                          className={`p-3 rounded-xl border text-xs font-semibold cursor-pointer flex items-center justify-between transition-colors ${
                            isSelected
                              ? 'bg-[#E6F3F2] border-[#0D817C] text-[#0D817C]'
                              : 'bg-white border-[#E2E8F0] text-[#526667] hover:border-[#CCDCDA]'
                          }`}
                        >
                          <span>{sp.name}</span>
                          {isSelected && <Check className="w-4 h-4 text-[#0D817C]" />}
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>
          )}

          {/* SECTION D: Clinical Biography & Expertise */}
          {activeTab === 'clinical' && (
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 shadow-2xs space-y-6">
              <div>
                <h2 className="text-lg font-bold text-[#193638]">Clinical Biography &amp; Practice Details</h2>
                <p className="text-xs text-[#667A7B] mt-0.5">
                  Patient-facing introductory bio, clinical training background, languages spoken, and diagnostic tags.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#193638] mb-1">Short Clinical Biography</label>
                <textarea
                  rows={3}
                  value={bio}
                  onChange={e => { setBio(e.target.value); markDirty(); }}
                  placeholder="Lead Consultant in Clinical and Aesthetic Dermatology with 11+ years of experience..."
                  className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#193638] mb-1">Clinical Background &amp; Fellowships</label>
                <textarea
                  rows={3}
                  value={clinicalBackground}
                  onChange={e => { setClinicalBackground(e.target.value); markDirty(); }}
                  placeholder="Completed specialized fellowship in procedural laser therapeutics and pediatric dermatology..."
                  className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] outline-none"
                />
              </div>

              {/* Tag Managers: Expertise, Conditions, Procedures */}
              <div className="space-y-4 pt-2">
                {/* Areas of Expertise */}
                <div>
                  <label className="block text-xs font-bold text-[#193638] mb-1">Areas of Clinical Expertise</label>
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
                      className="flex-1 px-3 py-1.5 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddTag(areasOfExpertise, setAreasOfExpertise, newExpertiseInput, setNewExpertiseInput)}
                      className="px-3 py-1.5 bg-[#193638] text-white text-xs font-semibold rounded-lg"
                    >
                      Add Tag
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {areasOfExpertise.map((tag, idx) => (
                      <span key={idx} className="px-2.5 py-1 bg-[#E6F3F2] text-[#0D817C] text-xs font-medium rounded-md inline-flex items-center gap-1.5">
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
                  <label className="block text-xs font-bold text-[#193638] mb-1">Conditions Treated</label>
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
                      className="flex-1 px-3 py-1.5 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddTag(conditionsTreated, setConditionsTreated, newConditionInput, setNewConditionInput)}
                      className="px-3 py-1.5 bg-[#193638] text-white text-xs font-semibold rounded-lg"
                    >
                      Add Tag
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {conditionsTreated.map((tag, idx) => (
                      <span key={idx} className="px-2.5 py-1 bg-[#F8FAFA] border border-[#CCDCDA] text-[#193638] text-xs font-medium rounded-md inline-flex items-center gap-1.5">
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
                  <label className="block text-xs font-bold text-[#193638] mb-1">Procedures &amp; Surgeries Offered</label>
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
                      className="flex-1 px-3 py-1.5 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddTag(proceduresOffered, setProceduresOffered, newProcedureInput, setNewProcedureInput)}
                      className="px-3 py-1.5 bg-[#193638] text-white text-xs font-semibold rounded-lg"
                    >
                      Add Tag
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {proceduresOffered.map((tag, idx) => (
                      <span key={idx} className="px-2.5 py-1 bg-white border border-[#0D817C] text-[#0D817C] text-xs font-medium rounded-md inline-flex items-center gap-1.5">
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
                  <label className="block text-xs font-bold text-[#193638] mb-1.5">Languages Spoken for Patient Consultation</label>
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
                              ? 'bg-[#193638] text-white border-[#193638]'
                              : 'bg-white text-[#526667] border-[#CCDCDA] hover:bg-[#F8FAFA]'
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
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 shadow-2xs space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-[#193638]">Hospital &amp; Branch Affiliations</h2>
                  <p className="text-xs text-[#667A7B] mt-0.5">
                    Manage multi-hospital assignments, branch postings, and independent consultation fees and schedules per branch.
                  </p>
                </div>
              </div>

              {/* Exact Scoped Hospital Banner */}
              {(permissions.scoped_hospital_id || permissions.scoped_hospital_name || mode === 'hospital_admin') && (
                <div className="p-4 bg-[#E6F3F2] border border-[#A2D2CE] rounded-xl text-xs text-[#0D5B58] flex items-start gap-3 shadow-2xs">
                  <Building2 className="w-4 h-4 text-[#0D817C] shrink-0 mt-0.5" />
                  <span className="leading-relaxed">
                    You are managing this doctor's assignments at{' '}
                    <strong className="text-[#193638]">
                      {permissions.scoped_hospital_name ||
                        affiliations.find(h => String(h.hospital_id) === String(permissions.scoped_hospital_id))?.hospital_name ||
                        'CANTO Central Health'}
                    </strong>
                    .
                  </span>
                </div>
              )}

              {affiliations.length === 0 ? (
                <div className="p-8 text-center bg-[#F8FAFA] border border-[#CCDCDA] rounded-2xl text-xs text-[#667A7B]">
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
                        className="border rounded-2xl p-5 space-y-5 transition-colors bg-[#F8FAFA] border-[#CCDCDA]"
                      >
                        {/* Hospital Header with Branch Count & Role Access Badge */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E2E8F0]">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-xl bg-white border border-[#CCDCDA] text-[#0D817C] flex items-center justify-center shadow-2xs">
                              <Building2 className="w-5 h-5" />
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                <h3 className="text-sm font-bold text-[#193638]">{h.hospital_name}</h3>
                                <span className="text-[10px] font-mono text-[#667A7B] px-1.5 py-0.5 bg-white border border-[#CCDCDA] rounded">
                                  {h.hospital_code}
                                </span>
                              </div>
                              <p className="text-[11px] text-[#667A7B] mt-0.5">
                                Healthcare facility branch network
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2.5 flex-wrap">
                            {/* Accurate branch count indicator */}
                            <span className="px-3 py-1 bg-white border border-[#CCDCDA] text-xs font-bold text-[#193638] rounded-full shadow-2xs">
                              {h.branches.length} {h.branches.length === 1 ? 'Branch' : 'Branches'} Assigned
                            </span>

                            {isHospitalEditable && (
                              <span className="px-3 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold rounded-full flex items-center gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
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
                                className="px-3 py-1 bg-[#0D817C] hover:bg-[#0B6E6A] text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors shadow-2xs"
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
                                  isEditable ? 'bg-white border-[#CCDCDA]' : 'bg-[#FAFAFA] border-[#E2E8F0]'
                                } space-y-4`}
                              >
                                {/* Branch Top: Name, City, Status Toggle */}
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#F0F4F4]">
                                  <div className="flex items-center gap-2.5">
                                    <div className="w-8 h-8 rounded-lg bg-[#E6F3F2] text-[#0D817C] flex items-center justify-center font-bold text-xs">
                                      <Building2 className="w-4 h-4" />
                                    </div>
                                    <div>
                                      <div className="flex items-center gap-2">
                                        <h4 className="text-sm font-bold text-[#193638]">{b.branch_name}</h4>
                                        <span className="text-[10px] font-mono px-2 py-0.5 bg-[#F0F4F4] text-[#526667] rounded font-semibold">
                                          {b.code}
                                        </span>
                                      </div>
                                      <p className="text-[11px] text-[#667A7B] flex items-center gap-1 mt-0.5">
                                        <MapPin className="w-3 h-3 text-[#0D817C]" />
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
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100'
                                            : 'bg-gray-100 text-gray-600 border-gray-300 hover:bg-gray-200'
                                        }`}
                                      >
                                        <span className={`w-2 h-2 rounded-full ${isActive ? 'bg-emerald-500' : 'bg-gray-400'}`} />
                                        {isActive ? 'Accepting Bookings' : 'Inactive (No Bookings)'}
                                      </button>
                                    ) : (
                                      <span
                                        className={`px-3 py-1 rounded-full text-xs font-semibold border flex items-center gap-1.5 ${
                                          isActive
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                            : 'bg-gray-50 text-gray-500 border-gray-200'
                                        }`}
                                      >
                                        <span className={`w-2 h-2 rounded-full ${isActive ? 'bg-emerald-500' : 'bg-gray-400'}`} />
                                        {isActive ? 'Active' : 'Inactive'}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                {/* Read-only Notice if not editable */}
                                {!isEditable && (
                                  <div className="p-2.5 bg-amber-50/80 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-center gap-2">
                                    <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                    <span>
                                      Branch assignment and practice schedule are managed by <strong>{h.hospital_name}</strong> administrators.
                                    </span>
                                  </div>
                                )}

                                {/* Row 1: Designation, Consultation Fee, Slot Duration */}
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                  <div>
                                    <label className="block text-[11px] font-bold text-[#667A7B] mb-1">Branch Designation</label>
                                    <input
                                      type="text"
                                      value={b.designation || personalDesignation}
                                      onChange={e => handleUpdateBranch(b.branch_id, { designation: e.target.value })}
                                      disabled={!isEditable}
                                      placeholder={personalDesignation || 'e.g. Senior Consultant'}
                                      className="w-full px-3 py-2 bg-white border border-[#CCDCDA] disabled:bg-gray-50 disabled:text-gray-600 rounded-lg text-xs text-[#193638] focus:border-[#0D817C] focus:outline-none"
                                    />
                                  </div>

                                  <div>
                                    <label className="block text-[11px] font-bold text-[#667A7B] mb-1">Consultation Fee (₹)</label>
                                    <input
                                      type="number"
                                      step="50"
                                      min="0"
                                      value={b.consultation_fee}
                                      onChange={e => handleUpdateBranch(b.branch_id, { consultation_fee: Number(e.target.value) })}
                                      disabled={!isEditable}
                                      className="w-full px-3 py-2 bg-white border border-[#CCDCDA] disabled:bg-gray-50 disabled:text-gray-600 rounded-lg text-xs font-bold text-[#193638] focus:border-[#0D817C] focus:outline-none"
                                    />
                                  </div>

                                  <div>
                                    <label className="block text-[11px] font-bold text-[#667A7B] mb-1">Slot Duration</label>
                                    <select
                                      value={slotDur}
                                      onChange={e => handleUpdateBranch(b.branch_id, { slot_duration: Number(e.target.value) })}
                                      disabled={!isEditable}
                                      className="w-full px-3 py-2 bg-white border border-[#CCDCDA] disabled:bg-gray-50 disabled:text-gray-600 rounded-lg text-xs text-[#193638] focus:border-[#0D817C] focus:outline-none"
                                    >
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
                                  <label className="block text-[11px] font-bold text-[#667A7B] mb-1.5">OPD Working Days</label>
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
                                              ? 'bg-[#0D817C] text-white border-[#0D817C]'
                                              : isEditable
                                              ? 'bg-white text-[#526667] border-[#CCDCDA] hover:border-[#193638]'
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
                                  <div className={`p-3 rounded-lg border ${hasMorning ? 'bg-white border-[#CCDCDA]' : 'bg-gray-50 border-gray-200 opacity-60'}`}>
                                    <div className="flex items-center justify-between mb-2">
                                      <span className="text-xs font-bold text-[#193638] flex items-center gap-1.5">
                                        <Clock className="w-3.5 h-3.5 text-[#0D817C]" />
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
                                          className="rounded text-[#0D817C] focus:ring-[#0D817C]"
                                        />
                                      )}
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                      <div>
                                        <span className="text-[10px] text-[#667A7B] block font-semibold">Start</span>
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
                                          className="w-full px-2 py-1 bg-white border border-[#CCDCDA] disabled:bg-gray-50 rounded text-xs text-[#193638]"
                                        />
                                      </div>
                                      <div>
                                        <span className="text-[10px] text-[#667A7B] block font-semibold">End</span>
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
                                          className="w-full px-2 py-1 bg-white border border-[#CCDCDA] disabled:bg-gray-50 rounded text-xs text-[#193638]"
                                        />
                                      </div>
                                    </div>
                                  </div>

                                  {/* Evening Session */}
                                  <div className={`p-3 rounded-lg border ${hasEvening ? 'bg-white border-[#CCDCDA]' : 'bg-gray-50 border-gray-200 opacity-60'}`}>
                                    <div className="flex items-center justify-between mb-2">
                                      <span className="text-xs font-bold text-[#193638] flex items-center gap-1.5">
                                        <Clock className="w-3.5 h-3.5 text-[#0D817C]" />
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
                                          className="rounded text-[#0D817C] focus:ring-[#0D817C]"
                                        />
                                      )}
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                      <div>
                                        <span className="text-[10px] text-[#667A7B] block font-semibold">Start</span>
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
                                          className="w-full px-2 py-1 bg-white border border-[#CCDCDA] disabled:bg-gray-50 rounded text-xs text-[#193638]"
                                        />
                                      </div>
                                      <div>
                                        <span className="text-[10px] text-[#667A7B] block font-semibold">End</span>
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
                                          className="w-full px-2 py-1 bg-white border border-[#CCDCDA] disabled:bg-gray-50 rounded text-xs text-[#193638]"
                                        />
                                      </div>
                                    </div>
                                  </div>

                                  {/* Break Timings */}
                                  <div className="p-3 rounded-lg border bg-white border-[#CCDCDA]">
                                    <div className="flex items-center justify-between mb-2">
                                      <span className="text-xs font-bold text-[#193638] flex items-center gap-1.5">
                                        <Clock className="w-3.5 h-3.5 text-amber-600" />
                                        <span>Break Timings</span>
                                      </span>
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                      <div>
                                        <span className="text-[10px] text-[#667A7B] block font-semibold">Start</span>
                                        <input
                                          type="time"
                                          value={breakStartVal}
                                          disabled={!isEditable}
                                          onChange={e => handleUpdateBranch(b.branch_id, { break_start_time: e.target.value })}
                                          className="w-full px-2 py-1 bg-white border border-[#CCDCDA] disabled:bg-gray-50 rounded text-xs text-[#193638]"
                                        />
                                      </div>
                                      <div>
                                        <span className="text-[10px] text-[#667A7B] block font-semibold">End</span>
                                        <input
                                          type="time"
                                          value={breakEndVal}
                                          disabled={!isEditable}
                                          onChange={e => handleUpdateBranch(b.branch_id, { break_end_time: e.target.value })}
                                          className="w-full px-2 py-1 bg-white border border-[#CCDCDA] disabled:bg-gray-50 rounded text-xs text-[#193638]"
                                        />
                                      </div>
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

          {/* SECTION F: Branch Practice Schedule & Timings */}
          {activeTab === 'schedule' && (
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 shadow-2xs space-y-6">
              <div>
                <h2 className="text-lg font-bold text-[#193638]">Branch Practice Schedule &amp; Timings</h2>
                <p className="text-xs text-[#667A7B] mt-0.5">
                  Configure independent OPD practice days, morning and evening sessions, break windows, and slot durations.
                </p>
              </div>

              {/* Exact Scoped Hospital Banner */}
              {(permissions.scoped_hospital_id || permissions.scoped_hospital_name || mode === 'hospital_admin') && (
                <div className="p-4 bg-[#E6F3F2] border border-[#A2D2CE] rounded-xl text-xs text-[#0D5B58] flex items-start gap-3 shadow-2xs">
                  <Building2 className="w-4 h-4 text-[#0D817C] shrink-0 mt-0.5" />
                  <span className="leading-relaxed">
                    You are managing this doctor's assignments at{' '}
                    <strong className="text-[#193638]">
                      {permissions.scoped_hospital_name ||
                        affiliations.find(h => String(h.hospital_id) === String(permissions.scoped_hospital_id))?.hospital_name ||
                        'CANTO Central Health'}
                    </strong>
                    .
                  </span>
                </div>
              )}

              {(() => {
                const selectedHospital = affiliations.find(h =>
                  h.branches.some(b => String(b.branch_id) === String(selectedBranchId))
                );
                const isSelectedBranchEditable =
                  permissions.can_manage_all_hospitals ||
                  (permissions.scoped_hospital_id && selectedHospital
                    ? String(permissions.scoped_hospital_id) === String(selectedHospital.hospital_id)
                    : true);
                const currentSelectedBranch = selectedHospital?.branches.find(
                  b => String(b.branch_id) === String(selectedBranchId)
                );

                return (
                  <>
                    {/* Hospital Grouped Branch Selector */}
                    <div className="space-y-3">
                      <label className="block text-xs font-bold text-[#193638]">Select Branch to View &amp; Configure Practice Schedule</label>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {affiliations.map(h => {
                          const isHospManaged =
                            permissions.can_manage_all_hospitals ||
                            (permissions.scoped_hospital_id
                              ? String(permissions.scoped_hospital_id) === String(h.hospital_id)
                              : true);

                          return (
                            <div
                              key={h.hospital_id}
                              className="p-3.5 rounded-xl border bg-[#F8FAFA] border-[#CCDCDA] space-y-2.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 truncate">
                                  <Building2 className="w-4 h-4 text-[#0D817C] shrink-0" />
                                  <span className="text-xs font-bold text-[#193638] truncate">{h.hospital_name}</span>
                                </div>
                                {isHospManaged && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    Managing &bull; Active Access
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap gap-1.5 pt-1">
                                {h.branches.map(b => {
                                  const isCurrent = String(selectedBranchId) === String(b.branch_id);
                                  return (
                                    <button
                                      key={b.branch_id}
                                      type="button"
                                      onClick={() => handleSelectBranchForSchedule(b.branch_id)}
                                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all flex items-center gap-1.5 ${
                                        isCurrent
                                          ? 'bg-[#193638] text-white border-[#193638] shadow-xs ring-2 ring-[#0D817C]/20'
                                          : 'bg-white text-[#526667] border-[#CCDCDA] hover:bg-gray-50 hover:border-[#193638]'
                                      }`}
                                    >
                                      <span>{b.branch_name}</span>
                                      <span className={`text-[10px] px-1.5 py-0.2 rounded font-mono ${
                                        isCurrent ? 'bg-white/20 text-white' : 'bg-gray-100 text-[#667A7B]'
                                      }`}>
                                        ₹{b.consultation_fee}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Working Days Pills */}
                    <div>
                      <label className="block text-xs font-bold text-[#193638] mb-2">
                        OPD Working Days {currentSelectedBranch ? `(${currentSelectedBranch.branch_name})` : ''}
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => {
                          const isSelected = activeWorkingDays.includes(day);
                          return (
                            <button
                              key={day}
                              type="button"
                              disabled={!isSelectedBranchEditable}
                              onClick={() => {
                                if (!isSelectedBranchEditable) return;
                                if (isSelected) {
                                  setActiveWorkingDays(activeWorkingDays.filter(d => d !== day));
                                } else {
                                  setActiveWorkingDays([...activeWorkingDays, day]);
                                }
                                markDirty();
                              }}
                              className={`px-4 py-2 rounded-xl text-xs font-bold border transition-colors ${
                                isSelected
                                  ? 'bg-[#0D817C] text-white border-[#0D817C] shadow-xs'
                                  : isSelectedBranchEditable
                                  ? 'bg-white text-[#667A7B] border-[#CCDCDA] hover:border-[#193638]'
                                  : 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed'
                              }`}
                            >
                              {day}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Multi-Session Timing Controls */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      {/* Morning Session */}
                      <div className={`p-4 rounded-xl border ${hasMorningSession ? 'bg-[#F8FAFA] border-[#CCDCDA]' : 'bg-gray-50 border-gray-200 opacity-60'}`}>
                        <div className="flex items-center justify-between mb-3">
                          <span className="text-xs font-bold text-[#193638] flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-[#0D817C]" />
                            <span>Morning OPD Session</span>
                          </span>
                          <label className={`relative inline-flex items-center ${isSelectedBranchEditable ? 'cursor-pointer' : 'cursor-not-allowed'}`}>
                            <input
                              type="checkbox"
                              checked={hasMorningSession}
                              disabled={!isSelectedBranchEditable}
                              onChange={e => { setHasMorningSession(e.target.checked); markDirty(); }}
                              className="sr-only peer"
                            />
                            <div className="w-9 h-5 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#0D817C]"></div>
                          </label>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[10px] font-bold text-[#667A7B] mb-1">Start Time</label>
                            <input
                              type="time"
                              value={morningStart}
                              onChange={e => { setMorningStart(e.target.value); markDirty(); }}
                              disabled={!isSelectedBranchEditable || !hasMorningSession}
                              className="w-full px-2.5 py-1.5 bg-white border border-[#CCDCDA] disabled:bg-gray-100 disabled:text-gray-500 rounded-lg text-xs font-bold text-[#193638]"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-[#667A7B] mb-1">End Time</label>
                            <input
                              type="time"
                              value={morningEnd}
                              onChange={e => { setMorningEnd(e.target.value); markDirty(); }}
                              disabled={!isSelectedBranchEditable || !hasMorningSession}
                              className="w-full px-2.5 py-1.5 bg-white border border-[#CCDCDA] disabled:bg-gray-100 disabled:text-gray-500 rounded-lg text-xs font-bold text-[#193638]"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Evening Session */}
                      <div className={`p-4 rounded-xl border ${hasEveningSession ? 'bg-[#F8FAFA] border-[#CCDCDA]' : 'bg-gray-50 border-gray-200 opacity-60'}`}>
                        <div className="flex items-center justify-between mb-3">
                          <span className="text-xs font-bold text-[#193638] flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-[#0D817C]" />
                            <span>Evening OPD Session</span>
                          </span>
                          <label className={`relative inline-flex items-center ${isSelectedBranchEditable ? 'cursor-pointer' : 'cursor-not-allowed'}`}>
                            <input
                              type="checkbox"
                              checked={hasEveningSession}
                              disabled={!isSelectedBranchEditable}
                              onChange={e => { setHasEveningSession(e.target.checked); markDirty(); }}
                              className="sr-only peer"
                            />
                            <div className="w-9 h-5 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#0D817C]"></div>
                          </label>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[10px] font-bold text-[#667A7B] mb-1">Start Time</label>
                            <input
                              type="time"
                              value={eveningStart}
                              onChange={e => { setEveningStart(e.target.value); markDirty(); }}
                              disabled={!isSelectedBranchEditable || !hasEveningSession}
                              className="w-full px-2.5 py-1.5 bg-white border border-[#CCDCDA] disabled:bg-gray-100 disabled:text-gray-500 rounded-lg text-xs font-bold text-[#193638]"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-[#667A7B] mb-1">End Time</label>
                            <input
                              type="time"
                              value={eveningEnd}
                              onChange={e => { setEveningEnd(e.target.value); markDirty(); }}
                              disabled={!isSelectedBranchEditable || !hasEveningSession}
                              className="w-full px-2.5 py-1.5 bg-white border border-[#CCDCDA] disabled:bg-gray-100 disabled:text-gray-500 rounded-lg text-xs font-bold text-[#193638]"
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Slot Duration & Lunch Break */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5 p-4 bg-[#F8FAFA] border border-[#CCDCDA] rounded-xl">
                      <div>
                        <label className="block text-xs font-bold text-[#193638] mb-1">Appointment Slot Duration</label>
                        <select
                          value={slotDuration}
                          disabled={!isSelectedBranchEditable}
                          onChange={e => { setSlotDuration(Number(e.target.value)); markDirty(); }}
                          className="w-full px-3 py-2 bg-white border border-[#CCDCDA] disabled:bg-gray-100 disabled:text-gray-500 rounded-lg text-xs font-bold text-[#193638] focus:ring-1 focus:ring-[#0D817C] outline-none"
                        >
                          <option value={15}>15 Minutes per patient</option>
                          <option value={20}>20 Minutes per patient</option>
                          <option value={30}>30 Minutes per patient</option>
                          <option value={45}>45 Minutes per patient</option>
                          <option value={60}>60 Minutes per patient</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-[#193638] mb-1">OPD Lunch / Break Window</label>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="time"
                            value={breakStart}
                            disabled={!isSelectedBranchEditable}
                            onChange={e => { setBreakStart(e.target.value); markDirty(); }}
                            className="px-2.5 py-1.5 bg-white border border-[#CCDCDA] disabled:bg-gray-100 disabled:text-gray-500 rounded-lg text-xs font-bold text-[#193638]"
                          />
                          <input
                            type="time"
                            value={breakEnd}
                            disabled={!isSelectedBranchEditable}
                            onChange={e => { setBreakEnd(e.target.value); markDirty(); }}
                            className="px-2.5 py-1.5 bg-white border border-[#CCDCDA] disabled:bg-gray-100 disabled:text-gray-500 rounded-lg text-xs font-bold text-[#193638]"
                          />
                        </div>
                      </div>
                    </div>
                  </>
                );
              })()}

              {/* Confirmed Appointment Protection Callout */}
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-bold text-emerald-900">Confirmed Appointment Protection Active</div>
                  <p className="text-[11px] text-emerald-800 mt-0.5 leading-relaxed">
                    Schedule updates apply to future slot generations. Existing confirmed patient appointments will remain intact and will never be deleted or altered.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* SECTION G: Consultation & Follow-up Rules */}
          {activeTab === 'consultation' && (
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 shadow-2xs space-y-6">
              <div>
                <h2 className="text-lg font-bold text-[#193638]">Consultation &amp; Follow-up Rules</h2>
                <p className="text-xs text-[#667A7B] mt-0.5">
                  Define base consultation fees, post-consultation complimentary review validity, and clinical visit instructions.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#193638] mb-1">Standard In-Person Consultation Fee (₹)</label>
                  <input
                    type="number"
                    min="0"
                    step="50"
                    value={baseFee}
                    onChange={e => { setBaseFee(Number(e.target.value)); markDirty(); }}
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs font-bold text-[#193638]"
                  />
                  <p className="text-[10px] text-[#667A7B] mt-1">Default fee when not overridden at branch level.</p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#193638] mb-1">Follow-up Eligibility Window (Days)</label>
                  <input
                    type="number"
                    min="1"
                    max="60"
                    value={followUpDays}
                    onChange={e => { setFollowUpDays(Number(e.target.value)); markDirty(); }}
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638]"
                  />
                  <p className="text-[10px] text-[#667A7B] mt-1">Number of calendar days a review consultation is eligible.</p>
                </div>
              </div>

              <div className="p-4 bg-[#F8FAFA] border border-[#E2E8F0] rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold text-[#193638]">Enable Complimentary Follow-up Review</div>
                    <div className="text-[11px] text-[#667A7B]">
                      Allows patients to book a free review within the validity window following an in-person visit.
                    </div>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={followUpEligible}
                      onChange={e => { setFollowUpEligible(e.target.checked); markDirty(); }}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#0D817C]"></div>
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#193638] mb-1">Patient Consultation Policy Notes</label>
                <textarea
                  rows={3}
                  value={followUpPolicyNotes}
                  onChange={e => { setFollowUpPolicyNotes(e.target.value); markDirty(); }}
                  placeholder="Complimentary review within 14 days of initial in-person visit. Please carry previous prescriptions and diagnostic reports."
                  className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] outline-none"
                />
              </div>
            </div>
          )}

          {/* SECTION H: Public Profile Presence & Media Embeds */}
          {activeTab === 'public_profile' && (
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 shadow-2xs space-y-6">
              <div>
                <h2 className="text-lg font-bold text-[#193638]">Public Profile Presence &amp; Media Embeds</h2>
                <p className="text-xs text-[#667A7B] mt-0.5">
                  Verified social handles, clinical educational embeds (YouTube, Instagram reels), and public inquiries.
                </p>
              </div>

              <div className="p-4 bg-[#F8FAFA] border border-[#E2E8F0] rounded-xl flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-[#193638]">Display Social Media &amp; Media Embeds Publicly</div>
                  <div className="text-[11px] text-[#667A7B]">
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
                  <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#0D817C]"></div>
                </label>
              </div>

              {/* Website & Social URLs */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#193638] mb-1">Doctor Website</label>
                  <input
                    type="url"
                    value={website}
                    onChange={e => { setWebsite(e.target.value); markDirty(); }}
                    placeholder="https://drananyasharma.in"
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#193638] mb-1">LinkedIn Profile</label>
                  <input
                    type="url"
                    value={linkedin}
                    onChange={e => { setLinkedin(e.target.value); markDirty(); }}
                    placeholder="https://www.linkedin.com/in/drananya"
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#193638] mb-1">Instagram Profile</label>
                  <input
                    type="url"
                    value={instagram}
                    onChange={e => { setInstagram(e.target.value); markDirty(); }}
                    placeholder="https://www.instagram.com/drananyasharma"
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#193638] mb-1">YouTube Channel</label>
                  <input
                    type="url"
                    value={youtube}
                    onChange={e => { setYoutube(e.target.value); markDirty(); }}
                    placeholder="https://www.youtube.com/@drananya"
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                  />
                </div>
              </div>

              {/* Media Embeds: Instagram Reel & YouTube Video */}
              <div className="pt-4 border-t border-[#E2E8F0] space-y-4">
                <h3 className="text-sm font-bold text-[#193638]">Featured Educational Video &amp; Post Embeds</h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#193638] mb-1">YouTube Video / Lecture URL</label>
                    <input
                      type="url"
                      value={youtubeVideo}
                      onChange={e => { setYoutubeVideo(e.target.value); markDirty(); }}
                      placeholder="https://www.youtube.com/watch?v=..."
                      className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                    />
                    <p className="text-[10px] text-[#667A7B] mt-1">Renders embedded player on doctor's public page.</p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#193638] mb-1">Instagram Post / Reel URL</label>
                    <input
                      type="url"
                      value={instagramPost}
                      onChange={e => { setInstagramPost(e.target.value); markDirty(); }}
                      placeholder="https://www.instagram.com/reel/..."
                      className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                    />
                    <p className="text-[10px] text-[#667A7B] mt-1">Embeds clinical patient education reels.</p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#193638] mb-1">LinkedIn Post Embed Code or URL</label>
                  <input
                    type="text"
                    value={linkedinEmbed}
                    onChange={e => { setLinkedinEmbed(e.target.value); markDirty(); }}
                    placeholder="https://www.linkedin.com/embed/feed/update/..."
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs font-mono"
                  />
                </div>
              </div>

              {/* Public Contact Inquiries */}
              <div className="pt-4 border-t border-[#E2E8F0] space-y-4">
                <h3 className="text-sm font-bold text-[#193638]">Public Clinical Inquiries &amp; Appointment Helpline</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#193638] mb-1">Public Helpline Phone</label>
                    <input
                      type="tel"
                      value={publicContactPhone}
                      onChange={e => { setPublicContactPhone(e.target.value); markDirty(); }}
                      placeholder="+91 80 4912 0101"
                      className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#193638] mb-1">Public Inquiry Email</label>
                    <input
                      type="email"
                      value={publicContactEmail}
                      onChange={e => { setPublicContactEmail(e.target.value); markDirty(); }}
                      placeholder="dr.ananya.sharma@cantohealth.io"
                      className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Assign to Another Branch Modal */}
        {isAssignBranchModalOpen && (
          <Modal
            isOpen={isAssignBranchModalOpen}
            onClose={() => setIsAssignBranchModalOpen(false)}
            title="Assign Doctor to Branch"
            subtitle={`Assign ${personalName} to an additional branch location at ${
              affiliations.find(h => h.hospital_id === targetHospitalForNewBranch)?.hospital_name || 'your hospital'
            }`}
            maxWidth="md"
          >
            <div className="space-y-4 text-xs">
              <div>
                <label className="font-bold text-[#667A7B] block mb-1">Select Branch *</label>
                <select
                  value={newBranchToAssignId}
                  onChange={e => setNewBranchToAssignId(e.target.value)}
                  className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs font-semibold text-[#193638]"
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
                <label className="font-bold text-[#667A7B] block mb-1">Branch Designation</label>
                <input
                  type="text"
                  value={newBranchDesignation}
                  onChange={e => setNewBranchDesignation(e.target.value)}
                  placeholder={personalDesignation || "e.g. Senior Visiting Consultant"}
                  className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638]"
                />
              </div>

              <div>
                <label className="font-bold text-[#667A7B] block mb-1">Consultation Fee (₹) *</label>
                <input
                  type="number"
                  step="50"
                  min="0"
                  value={newBranchFee}
                  onChange={e => setNewBranchFee(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs font-bold text-[#193638]"
                />
              </div>

              <div>
                <label className="font-bold text-[#667A7B] block mb-1">Working Days</label>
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
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        newBranchDays.includes(day)
                          ? 'bg-[#0D817C] text-white border-[#0D817C]'
                          : 'bg-white text-[#526667] border-[#CCDCDA]'
                      }`}
                    >
                      {day}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-4 flex justify-end gap-2 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setIsAssignBranchModalOpen(false)}
                  className="px-4 py-2 border border-[#CCDCDA] text-xs font-semibold rounded-lg text-[#667A7B] hover:bg-[#F8FAFA]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmAssignBranch}
                  disabled={!newBranchToAssignId}
                  className="px-4 py-2 bg-[#0D817C] hover:bg-[#0B6E6A] disabled:opacity-50 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  <span>Confirm Assignment</span>
                </button>
              </div>
            </div>
          </Modal>
        )}
      </div>
    </div>
  );
};
export default DoctorProfileEditor;
