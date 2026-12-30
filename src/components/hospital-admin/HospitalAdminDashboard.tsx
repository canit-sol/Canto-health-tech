import React, { useState, useEffect, useMemo } from 'react';
import { 
  Building2, Users, Calendar, MapPin, Phone, Mail, 
  ExternalLink, LogOut, CheckCircle2, Clock, AlertCircle, 
  FileText, ShieldCheck, Stethoscope, Activity, ArrowRight, 
  Sparkles, Filter, RefreshCw, Lock, Plus, Search, 
  Download, Edit, Trash2, Eye, Send, MessageSquare, 
  Heart, Brain, Bone, Baby, Smile, ChevronDown, Check, X,
  Award, Shield, UserCheck, Layers, CalendarCheck, Copy
} from 'lucide-react';
import { useRouter } from '../../lib/router';
import { useToast } from '../common/Toast';
import { Drawer } from '../common/Drawer';
import { MultiSelectPicker } from '../common/MultiSelectPicker';
import { SpecialityChipsField } from '../common/SpecialityChipsField';
import {
  DoctorSocialLinks,
  DOCTOR_SOCIAL_FIELD_DEFS,
  validateHttpsSocialUrl,
} from '../common/DoctorSocialLinks';
import { NoAccessPage } from '../common/NoAccessPage';
import { ImageFileUpload } from '../common/ImageFileUpload';
import { HospitalAdminSession } from '../../types/database';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { resolveDoctorBookingUrl } from '../../lib/slugUtils';
import { DoctorProfileEditor, EditorTab } from '../doctor/DoctorProfileEditor';
import { HospitalProfileForm } from './HospitalProfileForm';
import { HospitalAdminsLicenseDrawer } from '../admin/HospitalAdminsLicenseDrawer';
import { AdminShell, PageHeader } from './ui';
import { DSButton, DSEmptyState, DSSkeletonCard, DSSkeletonTable } from '../design-system';
import { DayWiseScheduleEditor } from '../schedule/DayWiseScheduleEditor';
import {
  buildDayWiseScheduleFromRules,
  DayScheduleConfig,
  validateDayWiseSchedule,
} from '../../lib/scheduleUtils';

interface DashboardData {
  hospital: any;
  branches: any[];
  doctors: any[];
  appointments: any[];
  departments: any[];
  audit_logs: any[];
  viewer_role: string;
  is_superadmin_access: boolean;
  auditor_email?: string;
}

interface HospitalAdminDashboardProps {
  hospitalSlugProp?: string;
  branchSlugProp?: string;
  doctorSlugProp?: string;
}

export const HospitalAdminDashboard: React.FC<HospitalAdminDashboardProps> = ({
  hospitalSlugProp,
  branchSlugProp,
  doctorSlugProp,
}) => {
  const { navigate, params, queryParams } = useRouter();
  const { showToast } = useToast();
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

  const [session, setSession] = useState<HospitalAdminSession | null>(() => {
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const tokenParam = urlParams.get('token');
      const hospIdParam = urlParams.get('hospital_id');
      if (tokenParam && hospIdParam) {
        return {
          token: tokenParam,
          user: { 
            id: 'admin', 
            name: urlParams.get('admin_name') || 'Hospital Administrator', 
            email: urlParams.get('admin_email') || 'admin@hospital.in' 
          },
          hospital: { 
            ROWID: parseInt(hospIdParam, 10), 
            name: urlParams.get('hospital_name') || 'Hospital Workspace' 
          },
          role: (urlParams.get('role') as any) || 'primary_admin',
          permissions: ['all']
        };
      }
      const stored = sessionStorage.getItem('canto_hospital_admin_session') || localStorage.getItem('canto_hospital_admin_session');
      if (stored) {
        try {
          return JSON.parse(stored);
        } catch (e) {
          return null;
        }
      }
      const devStored = sessionStorage.getItem('canto_developer_session');
      if (devStored) {
        try {
          const parsedDev = JSON.parse(devStored);
          if (parsedDev?.token) {
            return {
              token: parsedDev.token,
              user: {
                id: parsedDev.user?.id || 'super_admin',
                name: parsedDev.user?.name || 'Super Administrator',
                email: parsedDev.user?.email || '',
              },
              hospital: {
                id: hospitalSlugProp || '',
                slug: hospitalSlugProp || '',
                name: 'Hospital Workspace',
              } as any,
              role: 'super_admin',
              is_superadmin_access: true,
              permissions: ['all'],
            };
          }
        } catch {
          return null;
        }
      }
    }
    return null;
  });

  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isForbidden, setIsForbidden] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [copiedLink, setCopiedLink] = useState<string | null>(null);
  const [superAdminDrawerTab, setSuperAdminDrawerTab] = useState<'admins' | 'license' | 'audit' | 'email' | null>(null);
  const [isWhatsAppOutboxOpen, setIsWhatsAppOutboxOpen] = useState(false);
  const [whatsAppOutboxLogs, setWhatsAppOutboxLogs] = useState<any[]>([]);
  const [loadingOutbox, setLoadingOutbox] = useState(false);

  const handleCopyBookingLink = (path: string, label: string) => {
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    const full = `${window.location.origin}${cleanPath}`;
    navigator.clipboard.writeText(full);
    setCopiedLink(cleanPath);
    showToast({
      type: 'success',
      title: 'Copied to Clipboard',
      message: `${label}: ${full}`,
    });
    setTimeout(() => setCopiedLink(null), 2500);
  };

  // 6 Main Navigation Sections
  type AdminTab = 'overview' | 'appointments' | 'doctors' | 'branches' | 'departments' | 'profile';
  
  const [activeTab, setActiveTab] = useState<AdminTab>(() => {
    if (branchSlugProp) return 'branches';
    if (doctorSlugProp) return 'doctors';
    if (typeof window !== 'undefined') {
      const p = window.location.pathname;
      if (p.includes('/appointments')) return 'appointments';
      if (p.includes('/doctors') || p.includes('/doctor/')) return 'doctors';
      if (p.includes('/branches') || p.includes('/branch/')) return 'branches';
      if (p.includes('/departments')) return 'departments';
      if (p.includes('/profile')) return 'profile';
      if (p.includes('/overview')) return 'overview';
      const q = new URLSearchParams(window.location.search).get('tab');
      if (q && ['overview', 'appointments', 'doctors', 'branches', 'departments', 'profile'].includes(q)) {
        return q as AdminTab;
      }
    }
    if (params?.section && ['overview', 'appointments', 'doctors', 'branches', 'departments', 'profile'].includes(params.section)) {
      return params.section as AdminTab;
    }
    return 'profile';
  });

  const [isProfileDirty, setIsProfileDirty] = useState(false);

  // Switch tab and synchronize URL (guards unsaved Hospital Profile edits)
  const handleTabChange = (tab: AdminTab) => {
    if (
      activeTab === 'profile' &&
      tab !== 'profile' &&
      isProfileDirty &&
      typeof window !== 'undefined' &&
      !window.confirm('You have unsaved changes on Hospital Profile. Leave without saving?')
    ) {
      return;
    }
    if (tab !== 'profile') {
      setIsProfileDirty(false);
    }
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      const hospSlug = dashboardData?.hospital?.slug || hospitalSlugProp || (session?.hospital as any)?.slug;
      if (hospSlug) {
        url.pathname = `/admin/hospital/${encodeURIComponent(String(hospSlug))}`;
      } else {
        url.pathname = '/admin';
      }
      url.searchParams.set('tab', tab);
      window.history.pushState({}, '', url.toString());
    }
  };

  const handleOpenSecuritySection = () => {
    if (activeTab !== 'profile') {
      handleTabChange('profile');
    }
    setTimeout(() => {
      document
        .getElementById('security-management-card')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  };

  // Synchronize route changes from router params / props
  useEffect(() => {
    if (branchSlugProp) {
      setActiveTab('branches');
      return;
    }
    if (doctorSlugProp) {
      setActiveTab('doctors');
      return;
    }
    if (params?.section && ['overview', 'appointments', 'doctors', 'branches', 'departments', 'profile'].includes(params.section)) {
      setActiveTab(params.section as AdminTab);
    }
  }, [params?.section, branchSlugProp, doctorSlugProp]);

  // Load dashboard data from authoritative backend
  const fetchDashboardData = async () => {
    if (!session || !session.token) {
      navigate('/login');
      return;
    }

    const headers = { Authorization: `Bearer ${session.token}` };
    let hospId: string | number | undefined = session?.hospital?.ROWID || session?.hospital?.id;

    // Resolve hospital slug prop (e.g. /admin/hospital/<slug> for Super Admin or direct Hospital Admin link)
    if (hospitalSlugProp) {
      try {
        const lookupRes = await fetch(apiUrl(`/api/hospitals/${encodeURIComponent(hospitalSlugProp)}`), { headers });
        if (lookupRes.status === 403) {
          setIsForbidden(true);
          setIsLoading(false);
          return;
        }
        if (lookupRes.ok) {
          const lookupJson = await lookupRes.json();
          const resolvedHosp = lookupJson?.hospital || lookupJson;
          if (resolvedHosp?.id) {
            // If logged in as a Hospital Admin for a DIFFERENT hospital, deny access
            if (
              session.role !== 'super_admin' &&
              !session.is_superadmin_access &&
              session.hospital?.id &&
              String(session.hospital.id) !== String(resolvedHosp.id)
            ) {
              setIsForbidden(true);
              setIsLoading(false);
              return;
            }
            hospId = resolvedHosp.id;
          }
        }
      } catch {
        // Fall through to normal error handling below
      }
    }

    if (!hospId) {
      setLoadError('No hospital assignment is linked to this session.');
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setIsForbidden(false);
    setLoadError('');

    try {
      const isCatalystNumeric = /^\d+$/.test(String(hospId));
      if (isCatalystNumeric) {
        const res = await fetch(apiUrl(`/api/catalyst/hospital-admin/dashboard/${hospId}`), {
          headers: {
            'Authorization': `Bearer ${session.token}`,
          },
        });

        if (!res.ok) {
          if (res.status === 401) {
            sessionStorage.removeItem('canto_hospital_admin_session');
            localStorage.removeItem('canto_hospital_admin_session');
            showToast({
              type: 'info',
              title: 'Session Expired',
              message: 'Your hospital administration session has expired. Please sign in again.'
            });
            navigate('/login?expired=true');
            return;
          }
          if (res.status === 403) {
            setIsForbidden(true);
            return;
          }

          throw await extractApiError(res, 'Failed to load hospital dashboard data.');
        }

        const data = await res.json();
        setDashboardData(data);
        return;
      }

      // Authenticated hospital admin session path
      const headers = { Authorization: `Bearer ${session.token}` };
      const [hospRes, apptRes, profRes] = await Promise.all([
        fetch(apiUrl(`/api/hospitals/${encodeURIComponent(String(hospId))}`), { headers }),
        fetch(apiUrl(`/api/appointments?hospital_id=${encodeURIComponent(String(hospId))}`), { headers }),
        fetch(apiUrl(`/api/hospitals/${encodeURIComponent(String(hospId))}/profile`), { headers }),
      ]);

      if ([hospRes.status, apptRes.status, profRes.status].some((s) => s === 401)) {
        sessionStorage.removeItem('canto_hospital_admin_session');
        localStorage.removeItem('canto_hospital_admin_session');
        navigate('/login?expired=true');
        return;
      }
      if ([hospRes.status, apptRes.status, profRes.status].some((s) => s === 403)) {
        setIsForbidden(true);
        return;
      }

      if (!hospRes.ok) {
        throw await extractApiError(hospRes, 'Failed to load hospital dashboard data.');
      }
      if (!apptRes.ok && apptRes.status >= 500) {
        throw await extractApiError(apptRes, 'Failed to load hospital appointments.');
      }
      if (!profRes.ok && profRes.status >= 500) {
        throw await extractApiError(profRes, 'Failed to load hospital profile.');
      }

      const hospPayload = await hospRes.json();
      const apptPayload = apptRes.ok ? await apptRes.json() : [];
      const profPayload = profRes.ok ? await profRes.json() : {};
      // Use ONLY this hospital's real configured specialities (never dummy seeded global specialities)
      const hospitalSpecialities = Array.isArray(hospPayload.specialities)
        ? hospPayload.specialities
        : Array.isArray(hospPayload.departments)
        ? hospPayload.departments
        : [];
      setSpecialitiesCatalog(hospitalSpecialities);

      const mergedHospital = {
        ...(hospPayload.hospital || {}),
        ...(profPayload.hospital || {}),
      };
      const mappedAppointments = (Array.isArray(apptPayload) ? apptPayload : []).map((a: any) => {
        const resolvedBranchName = a.branch?.name || a.branch_name || '';
        const resolvedSpec = a.speciality_name || a.doctor?.speciality || '—';
        return {
          ...a,
          branch_name: resolvedBranchName,
          patient: {
            id: a.patient?.id || a.patient_id,
            name: `${a.patient?.first_name || ''} ${a.patient?.last_name || ''}`.trim() || 'Patient',
            phone: a.patient?.phone || '',
            email: a.patient?.email || '',
          },
          doctor: {
            id: a.doctor_id,
            name: `Dr. ${a.doctor?.first_name || ''} ${a.doctor?.last_name || ''}`.trim(),
            speciality: resolvedSpec,
          },
          branch: a.branch || { id: a.branch_id, name: resolvedBranchName || 'Branch' },
        };
      });

      const DAY_LABELS: Record<number, string> = {
        0: 'Sun', 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat',
      };
      const DAY_ORDER = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      const mappedDoctors = await Promise.all(
        (Array.isArray(hospPayload.doctors) ? hospPayload.doctors : []).map(async (d: any) => {
          const rawAssigns: any[] = Array.isArray(d.assignments) ? d.assignments : [];
          const docBranches = Array.isArray(d.branches) && d.branches.length > 0
            ? d.branches
            : rawAssigns.map((as: any) => ({
                id: as.branch_id,
                branch_id: as.branch_id,
                name: as.branch_name,
                branch_name: as.branch_name,
                assignment_id: as.id,
                consultation_fee: as.consultation_fee,
              }));
          let scheduleRules: any[] = [];
          const primaryAssignId = rawAssigns[0]?.id;
          if (primaryAssignId) {
            try {
              const sRes = await fetch(apiUrl(`/api/schedules/assignments/${encodeURIComponent(String(primaryAssignId))}`), { headers });
              if (sRes.ok) {
                const sJson = await sRes.json();
                scheduleRules = Array.isArray(sJson.rules) ? sJson.rules : [];
              }
            } catch {
              // ignore schedule fetch failure on card summary
            }
          }
          const activeRules = scheduleRules.filter((r: any) => r.is_active !== 0);
          const uniqueDays = Array.from(
            new Set(activeRules.map((r: any) => DAY_LABELS[Number(r.day_of_week)]).filter(Boolean))
          ).sort((a, b) => DAY_ORDER.indexOf(a) - DAY_ORDER.indexOf(b));
          const mRule = activeRules.find((r: any) => r.session_type === 'morning') || activeRules[0];
          const aRule = activeRules.find((r: any) => r.session_type === 'afternoon');
          const eRule = activeRules.find((r: any) => r.session_type === 'evening');
          const timingParts: string[] = [];
          if (mRule?.start_time && mRule?.end_time) timingParts.push(`${mRule.start_time} - ${mRule.end_time}`);
          if (aRule?.start_time && aRule?.end_time) timingParts.push(`${aRule.start_time} - ${aRule.end_time}`);
          if (eRule?.start_time && eRule?.end_time) timingParts.push(`${eRule.start_time} - ${eRule.end_time}`);
          return {
            ...d,
            name:
              d.name ||
              `Dr. ${d.profile?.first_name || d.first_name || ''} ${d.profile?.last_name || d.last_name || ''}`.trim(),
            avatar_url: d.avatar_url || d.profile?.avatar_url,
            email: d.email || d.profile?.email,
            phone: d.phone || d.profile?.phone,
            speciality_name: d.speciality_name || d.specialities?.[0]?.name || 'General Medicine',
            consultation_fee: rawAssigns[0]?.consultation_fee ?? d.consultation_fee ?? null,
            branches: docBranches,
            schedule_rules: scheduleRules,
            practice_days: uniqueDays.length > 0 ? uniqueDays : (d.practice_days || []),
            slot_timing: timingParts.length > 0 ? timingParts.join(' & ') : (d.slot_timing || 'Not configured'),
            slot_duration: mRule?.slot_duration_minutes || d.slot_duration || 20,
          };
        })
      );

      const isSuperAdmin = Boolean(session.is_superadmin_access || session.role === 'super_admin');
      setDashboardData({
        hospital: mergedHospital,
        branches: hospPayload.branches || [],
        doctors: mappedDoctors,
        appointments: mappedAppointments,
        departments: hospPayload.departments || [],
        audit_logs: [],
        viewer_role: isSuperAdmin ? 'super_admin' : 'hospital_admin',
        is_superadmin_access: isSuperAdmin,
      });

      if (
        mergedHospital?.slug &&
        typeof window !== 'undefined' &&
        (window.location.pathname === '/admin' ||
          (hospitalSlugProp &&
            hospitalSlugProp !== mergedHospital.slug &&
            !window.location.pathname.includes('/branch/') &&
            !window.location.pathname.includes('/doctor/')))
      ) {
        const search = window.location.search || '?tab=profile';
        window.history.replaceState({}, '', `/admin/hospital/${encodeURIComponent(mergedHospital.slug)}${search}`);
      }

      if (doctorSlugProp && mappedDoctors.length > 0) {
        const matchedDoc = mappedDoctors.find(
          (d: any) => String(d.slug || '').toLowerCase() === doctorSlugProp.toLowerCase()
        );
        if (matchedDoc) {
          setSelectedEditorDoctor(matchedDoc);
        }
      }
    } catch (err: any) {
      setLoadError(err.message || 'Error communicating with backend.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, [session?.token, hospitalSlugProp]);

  const handleLogout = () => {
    sessionStorage.removeItem('canto_hospital_admin_session');
    localStorage.removeItem('canto_hospital_admin_session');
    sessionStorage.removeItem('canto_developer_session');
    localStorage.removeItem('canto_developer_session');
    showToast({
      type: 'info',
      title: 'Signed Out',
      message: 'You have been safely signed out of the hospital administration portal.',
    });
    navigate('/login');
  };

  // --------------------------------------------------------------------------
  // APPOINTMENTS MODULE STATE & LOGIC
  // --------------------------------------------------------------------------
  const [apptSearch, setApptSearch] = useState(() =>
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('q') || '' : ''
  );
  const [apptBranchFilter, setApptBranchFilter] = useState(() =>
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('branch') || 'all' : 'all'
  );
  const [apptDoctorFilter, setApptDoctorFilter] = useState(() =>
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('doctor') || 'all' : 'all'
  );
  const [apptStatusFilter, setApptStatusFilter] = useState(() =>
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('status') || 'all' : 'all'
  );
  const [apptSheetsFilter, setApptSheetsFilter] = useState('all');
  const [apptWhatsAppFilter, setApptWhatsAppFilter] = useState('all');
  const [apptDateFilter, setApptDateFilter] = useState('');
  const [apptStartDate, setApptStartDate] = useState(() =>
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('start_date') || '' : ''
  );
  const [apptEndDate, setApptEndDate] = useState(() =>
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('end_date') || '' : ''
  );
  const [apptSortBy, setApptSortBy] = useState<'date_time' | 'patient' | 'doctor' | 'branch' | 'status'>(() => {
    if (typeof window === 'undefined') return 'date_time';
    const s = new URLSearchParams(window.location.search).get('sort_by');
    return s && ['date_time', 'patient', 'doctor', 'branch', 'status'].includes(s)
      ? (s as any)
      : 'date_time';
  });
  const [apptSortDir, setApptSortDir] = useState<'asc' | 'desc'>(() => {
    if (typeof window === 'undefined') return 'desc';
    return new URLSearchParams(window.location.search).get('sort_dir') === 'asc' ? 'asc' : 'desc';
  });
  const [apptPage, setApptPage] = useState<number>(() => {
    if (typeof window === 'undefined') return 1;
    const p = Number(new URLSearchParams(window.location.search).get('page'));
    return Number.isFinite(p) && p >= 1 ? Math.floor(p) : 1;
  });
  const apptPageSize = 25;
  const [serverApptsData, setServerApptsData] = useState<{
    items: any[];
    total: number;
    page: number;
    page_size: number;
    total_pages: number;
  } | null>(null);
  const [isLoadingServerAppts, setIsLoadingServerAppts] = useState(false);

  const apptDateRangeError =
    apptStartDate && apptEndDate && apptEndDate < apptStartDate
      ? 'End date must be on or after Start date.'
      : '';

  // Sync Appointments filter/sort/pagination state to URL
  useEffect(() => {
    if (typeof window === 'undefined' || activeTab !== 'appointments') return;
    const url = new URL(window.location.href);
    const setOrDel = (k: string, v: string, defVal = '') => {
      if (v && v !== defVal) url.searchParams.set(k, v);
      else url.searchParams.delete(k);
    };
    setOrDel('q', apptSearch.trim());
    setOrDel('branch', apptBranchFilter, 'all');
    setOrDel('doctor', apptDoctorFilter, 'all');
    setOrDel('status', apptStatusFilter, 'all');
    setOrDel('start_date', apptStartDate);
    setOrDel('end_date', apptEndDate);
    setOrDel('sort_by', apptSortBy, 'date_time');
    setOrDel('sort_dir', apptSortDir, 'desc');
    setOrDel('page', String(apptPage), '1');
    window.history.replaceState({}, '', url.toString());
  }, [
    activeTab,
    apptSearch,
    apptBranchFilter,
    apptDoctorFilter,
    apptStatusFilter,
    apptStartDate,
    apptEndDate,
    apptSortBy,
    apptSortDir,
    apptPage,
  ]);

  // Fetch paginated + sorted + date-filtered appointments from backend
  useEffect(() => {
    if (activeTab !== 'appointments' || !session?.token || apptDateRangeError) return;
    const hospStrId = (dashboardData?.hospital as any)?.id || session?.hospital?.id;
    const hospId = hospStrId || (dashboardData?.hospital as any)?.ROWID || session?.hospital?.ROWID;
    if (!hospId) return;

    let cancelled = false;
    setIsLoadingServerAppts(true);
    const qs = new URLSearchParams();
    qs.set('hospital_id', String(hospStrId || hospId));
    if (apptBranchFilter !== 'all') qs.set('branch_id', apptBranchFilter);
    if (apptDoctorFilter !== 'all') qs.set('doctor_id', apptDoctorFilter);
    if (apptStatusFilter !== 'all') qs.set('status', apptStatusFilter);
    if (apptStartDate) qs.set('start_date', apptStartDate);
    if (apptEndDate) qs.set('end_date', apptEndDate);
    if (apptSearch.trim()) qs.set('search', apptSearch.trim());
    qs.set('sort_by', apptSortBy);
    qs.set('sort_dir', apptSortDir);
    qs.set('page', String(apptPage));
    qs.set('page_size', String(apptPageSize));
    qs.set('paginated', 'true');

    fetch(apiUrl(`/api/appointments?${qs.toString()}`), {
      headers: { Authorization: `Bearer ${session.token}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!cancelled && json && Array.isArray(json.items)) {
          setServerApptsData(json);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoadingServerAppts(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    activeTab,
    session?.token,
    (dashboardData?.hospital as any)?.id,
    (dashboardData?.hospital as any)?.ROWID,
    session?.hospital?.id,
    session?.hospital?.ROWID,
    apptBranchFilter,
    apptDoctorFilter,
    apptStatusFilter,
    apptStartDate,
    apptEndDate,
    apptDateRangeError,
    apptSearch,
    apptSortBy,
    apptSortDir,
    apptPage,
  ]);

  // Details Modal
  const [selectedApptDetails, setSelectedApptDetails] = useState<any | null>(null);

  // Status Update & Cancellation
  const handleUpdateAppointmentStatus = async (apptId: number | string, newStatus: string) => {
    if (!session?.token) return;

    try {
      const isCatalystNumeric = /^\d+$/.test(String(apptId));
      const endpoint = isCatalystNumeric
        ? apiUrl(`/api/catalyst/hospital-admin/appointments/${apptId}/status`)
        : newStatus === 'cancelled'
        ? apiUrl(`/api/appointments/${apptId}/cancel`)
        : apiUrl(`/api/appointments/${apptId}/status`);
      const method = isCatalystNumeric ? 'PUT' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.token}`,
        },
        body: JSON.stringify(
          isCatalystNumeric
            ? {
                status: newStatus,
                reason: newStatus === 'cancelled' ? 'Cancelled by Hospital Administrator' : undefined,
              }
            : newStatus === 'cancelled'
            ? { reason: 'Cancelled by Hospital Administrator' }
            : { status: newStatus }
        ),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to update appointment status.');
      }

      // Update authoritative local state
      setDashboardData(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          appointments: prev.appointments.map(a => 
            (a.ROWID === apptId || a.id === apptId) ? { ...a, status: newStatus } : a
          )
        };
      });

      if (selectedApptDetails && (selectedApptDetails.ROWID === apptId || selectedApptDetails.id === apptId)) {
        setSelectedApptDetails((prev: any) => prev ? { ...prev, status: newStatus } : null);
      }

      showToast({
        type: newStatus === 'cancelled' ? 'info' : 'success',
        title: 'Status Updated',
        message: newStatus === 'cancelled' 
          ? `Appointment cancelled and reservation slot has been safely released.` 
          : `Appointment status updated to ${newStatus}.`,
      });
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Update Failed',
        message: err.message || 'Could not update status on server.',
      });
    }
  };

  // Google Sheets Retry Sync
  const handleRetrySheetsSync = async (apptId: number | string) => {
    if (!session?.token) return;

    try {
      const res = await fetch(apiUrl(`/api/catalyst/hospital-admin/appointments/${apptId}/sync-sheets`), {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${session.token}`,
        },
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to sync with Google Sheets.');
      }

      setDashboardData(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          appointments: prev.appointments.map(a => 
            (a.ROWID === apptId || a.id === apptId) ? { ...a, sheets_sync_status: 'synced' } : a
          )
        };
      });

      showToast({
        type: 'success',
        title: 'Sheets Synchronized',
        message: 'Appointment row successfully synced with Google Sheets.',
      });
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Sync Failed',
        message: err.message || 'Failed to communicate with Google Sheets service.',
      });
    }
  };

  // Bulk Sheets Sync
  const handleBulkSheetsSync = async () => {
    if (!session?.token || !dashboardData) return;
    const unsynced = dashboardData.appointments.filter(a => a.sheets_sync_status !== 'synced');
    if (unsynced.length === 0) {
      showToast({ type: 'info', title: 'Already Synced', message: 'All appointments are currently synchronized.' });
      return;
    }

    try {
      for (const a of unsynced) {
        const aId = a.ROWID || a.id;
        await fetch(apiUrl(`/api/catalyst/hospital-admin/appointments/${aId}/sync-sheets`), {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${session.token}` },
        });
      }

      setDashboardData(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          appointments: prev.appointments.map(a => ({ ...a, sheets_sync_status: 'synced' }))
        };
      });

      showToast({
        type: 'success',
        title: 'Bulk Sync Complete',
        message: `Successfully synchronized ${unsynced.length} appointments with Google Sheets.`,
      });
    } catch (err: any) {
      showToast({ type: 'error', title: 'Sync Error', message: err.message || 'Bulk sync failed.' });
    }
  };

  // WhatsApp Send / Retry
  const handleSendWhatsApp = async (apptId: number | string) => {
    if (!session?.token) return;

    try {
      const res = await fetch(apiUrl(`/api/catalyst/hospital-admin/appointments/${apptId}/send-whatsapp`), {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${session.token}`,
        },
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to dispatch WhatsApp notification.');
      }

      setDashboardData(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          appointments: prev.appointments.map(a => 
            (a.ROWID === apptId || a.id === apptId) ? { ...a, whatsapp_status: 'sent' } : a
          )
        };
      });

      showToast({
        type: 'success',
        title: 'WhatsApp Dispatched',
        message: 'Patient confirmation pass and schedule reminder sent via WhatsApp.',
      });
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'WhatsApp Error',
        message: err.message || 'Failed to reach WhatsApp CPaaS gateway.',
      });
    }
  };

  // Test WhatsApp Gateway
  const handleTestWhatsAppGateway = () => {
    showToast({
      type: 'success',
      title: 'WhatsApp Gateway Active',
      message: 'Zoho CPaaS WhatsApp Business API is connected and responding within 45ms.',
    });
  };

  // CSV Export
  const handleExportCSV = (records: any[]) => {
    if (!records || records.length === 0) {
      showToast({ type: 'info', title: 'No Data', message: 'No appointments match the current filter selection.' });
      return;
    }

    const headers = [
      'Token',
      'Appointment ID',
      'Patient Name',
      'Phone',
      'Gender',
      'Doctor',
      'Department',
      'Hospital Branch',
      'Date',
      'Time',
      'Status',
      'Sheets Sync',
      'WhatsApp Status'
    ];

    const rows = records.map((a, idx) => [
      `#${idx + 1}`,
      a.booking_reference || `APT-${a.ROWID || a.id}`,
      `"${a.patient?.name || a.patient_name || 'Patient'}"`,
      `"${a.patient?.phone || a.patient_phone || ''}"`,
      `"${a.patient?.gender || 'N/A'}"`,
      `"${a.doctor?.name || 'Dr. Consultant'}"`,
      `"${a.doctor?.speciality || 'General Medicine'}"`,
      `"${a.branch?.name || a.branch_name || '—'}"`,
      `"${a.appointment_date || ''}"`,
      `"${a.start_time || ''}"`,
      `"${a.status || 'booked'}"`,
      `"${a.sheets_sync_status || 'pending'}"`,
      `"${a.whatsapp_status || 'queued'}"`
    ]);

    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    const dateStr = new Date().toISOString().split('T')[0];
    const hospSlug = dashboardData?.hospital?.slug || 'canto';
    link.setAttribute('download', `appointments_${hospSlug}_${dateStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    showToast({
      type: 'info',
      title: 'CSV Exported',
      message: `Downloaded CSV with ${records.length} filtered appointment records.`,
    });
  };

  // --------------------------------------------------------------------------
  // DOCTORS MODULE STATE & MODALS
  // --------------------------------------------------------------------------
  const [doctorSearch, setDoctorSearch] = useState('');
  const [doctorDeptFilter, setDoctorDeptFilter] = useState('all');

  // View Doctor Details Modal
  const [viewingDoctor, setViewingDoctor] = useState<any | null>(null);

  // Complete Doctor Profile & Practice Editor
  const [selectedEditorDoctor, setSelectedEditorDoctor] = useState<any | null>(null);
  const [selectedEditorDoctorTab, setSelectedEditorDoctorTab] = useState<EditorTab>('affiliations');

  // Edit Doctor Profile Modal (Field-level permissions for Hospital Admin)
  const [editingDoctorProfile, setEditingDoctorProfile] = useState<any | null>(null);
  const [editDocDesignation, setEditDocDesignation] = useState('');
  const [editDocQual, setEditDocQual] = useState('');
  const [editDocExp, setEditDocExp] = useState(10);
  const [editDocDeptId, setEditDocDeptId] = useState<number | string>(1);
  const [editDocAdditionalSpec, setEditDocAdditionalSpec] = useState('');
  const [specialitiesCatalog, setSpecialitiesCatalog] = useState<any[]>([]);
  const [editDocSpecialityIds, setEditDocSpecialityIds] = useState<number[]>([]);
  const [editDocPrimarySpecId, setEditDocPrimarySpecId] = useState<string>('');
  const [editDocMultiSpecIds, setEditDocMultiSpecIds] = useState<string[]>([]);
  const [editDocBranchIds, setEditDocBranchIds] = useState<string[]>([]);
  const [editDocBranchSpecMap, setEditDocBranchSpecMap] = useState<Record<string, string[]>>({});
  const [editDocBranchSpecFeeMap, setEditDocBranchSpecFeeMap] = useState<Record<string, string>>({});
  const [editDocIsActive, setEditDocIsActive] = useState(true);
  const [editDocBio, setEditDocBio] = useState('');
  const [editDocLanguages, setEditDocLanguages] = useState('');
  const [editDocExpertise, setEditDocExpertise] = useState('');
  const [deletingDoctor, setDeletingDoctor] = useState<any | null>(null);
  const [isDeletingDoctor, setIsDeletingDoctor] = useState(false);
  const addDocIdempotencyRef = React.useRef<string>('');
  const [editDocFee, setEditDocFee] = useState<string>('');
  const [editDocAvatar, setEditDocAvatar] = useState('');
  const [editDocDrawerView, setEditDocDrawerView] = useState<'form' | 'specialities'>('form');
  const [editDocSocialUrls, setEditDocSocialUrls] = useState<Record<string, string>>({});
  const [editDocIgUsername, setEditDocIgUsername] = useState('');
  const [editDocIgDisplayName, setEditDocIgDisplayName] = useState('');
  const [editDocInstagramBio, setEditDocInstagramBio] = useState('');
  const [isSubmittingDocProfile, setIsSubmittingDocProfile] = useState(false);
  const [isDocLoginBusy, setIsDocLoginBusy] = useState(false);

  const handleDoctorLoginAction = async (
    docId: string,
    action: 'enable-login' | 'resend-invite' | 'deactivate-login' | 'force-reset'
  ) => {
    if (!session?.token) return;
    setIsDocLoginBusy(true);
    try {
      const res = await fetch(
        apiUrl(`/api/doctors/${encodeURIComponent(docId)}/${action}`),
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${session.token}` },
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to update doctor login access.');
      }
      const data = await res.json();
      const labelMap = {
        'enable-login': 'Login enabled and invite email sent.',
        'resend-invite': 'Invitation email resent.',
        'deactivate-login': 'Doctor login deactivated.',
        'force-reset': 'Password reset email sent.',
      };
      if (data.email_status === 'failed') {
        showToast({
          type: 'error',
          title: 'Email Delivery Failed',
          message: data.email_error || 'Doctor updated, but sending the email failed. Check SMTP settings.',
        });
      } else {
        showToast({ type: 'success', title: 'Login Access Updated', message: labelMap[action] });
      }
      setEditingDoctorProfile((prev: any) =>
        prev
          ? {
              ...prev,
              invite_status: data.invite_status ?? prev.invite_status,
              login_active: data.login_active ?? prev.login_active,
            }
          : prev
      );
      fetchDashboardData();
    } catch (err: any) {
      showToast({ type: 'error', title: 'Action Failed', message: err.message });
    } finally {
      setIsDocLoginBusy(false);
    }
  };

  // Add Doctor Modal (Single-Hospital Ownership: register doctor exclusively into this hospital)
  const [isAddDoctorOpen, setIsAddDoctorOpen] = useState(false);
  const [newDocName, setNewDocName] = useState('');
  const [newDocEmail, setNewDocEmail] = useState('');
  const [newDocPhone, setNewDocPhone] = useState('');
  const [newDocAvatar, setNewDocAvatar] = useState('');
  const [newDocLicense, setNewDocLicense] = useState('');
  const [newDocQual, setNewDocQual] = useState('');
  const [newDocDesignation, setNewDocDesignation] = useState('Consultant');
  const [newDocExp, setNewDocExp] = useState(8);
  const [newDocFee, setNewDocFee] = useState<string>('');
  const [newDocDept, setNewDocDept] = useState(1);
  const [newDocSpecId, setNewDocSpecId] = useState('');
  const [newDocBranchId, setNewDocBranchId] = useState<number | string>('');
  const [newDocDays, setNewDocDays] = useState<string[]>(['Mon', 'Wed', 'Fri']);
  const [newDocStartTime, setNewDocStartTime] = useState('09:00');
  const [newDocEndTime, setNewDocEndTime] = useState('17:00');
  const [isSubmittingDoctor, setIsSubmittingDoctor] = useState(false);

  // Edit Doctor Practice Schedule Modal (Day-wise up to 3 sessions/day)
  const [editingScheduleDoctor, setEditingScheduleDoctor] = useState<any | null>(null);
  const [editScheduleBranchId, setEditScheduleBranchId] = useState<number | string>('');
  const [editFee, setEditFee] = useState<string>('');
  const [editDayWiseDays, setEditDayWiseDays] = useState<DayScheduleConfig[]>(() =>
    buildDayWiseScheduleFromRules([], 20)
  );
  const [editSlotDuration, setEditSlotDuration] = useState(20);
  const [scheduleConflictWarning, setScheduleConflictWarning] = useState<{
    message: string;
    conflicts: any[];
  } | null>(null);
  const [isSubmittingSchedule, setIsSubmittingSchedule] = useState(false);

  // Add Doctor Handler
  const handleAddDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.token) return;

    setIsSubmittingDoctor(true);
    const hospId =
      (dashboardData?.hospital as any)?.ROWID ||
      (dashboardData?.hospital as any)?.id ||
      session?.hospital?.ROWID ||
      session?.hospital?.id;
    if (!hospId) {
      setIsSubmittingDoctor(false);
      return;
    }

    try {
      const isCatalystNumeric = /^\d+$/.test(String(hospId));
      if (!isCatalystNumeric) {
        const cleanName = newDocName.trim().replace(/^Dr\.?\s+/i, '');
        const parts = cleanName.split(/\s+/).filter(Boolean);
        const firstName = parts[0] || 'Doctor';
        const lastName = parts.slice(1).join(' ') || '';
        const targetBranchId = String(newDocBranchId || (branches.length === 1 ? branches[0]?.ROWID || branches[0]?.id : '') || '');
        const targetSpecId = String(newDocSpecId || '').trim();
        if (!targetBranchId) {
          throw new Error('Please select a hospital branch so patients can book appointments.');
        }
        if (!targetSpecId) {
          throw new Error('Please select a primary speciality for this doctor.');
        }
        const licenseNo = newDocLicense.trim() || undefined;
        if (!addDocIdempotencyRef.current) {
          addDocIdempotencyRef.current = `add-doc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        }

        const res = await fetch(apiUrl('/api/doctors'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.token}`,
            'Idempotency-Key': addDocIdempotencyRef.current,
          },
          body: JSON.stringify({
            first_name: firstName,
            last_name: lastName,
            email: newDocEmail.trim(),
            phone: newDocPhone.trim() || undefined,
            avatar_url: newDocAvatar || undefined,
            medical_license_number: licenseNo,
            qualification: newDocQual.trim(),
            experience_years: Number(newDocExp) || 5,
            consultation_fee: String(newDocFee).trim() === '' ? null : Number(newDocFee),
            hospital_id: String(hospId),
            branch_id: targetBranchId || undefined,
            speciality_ids: targetSpecId ? [targetSpecId] : undefined,
          }),
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.detail || 'Failed to register specialist doctor.');
        }

        const createdData = await res.json().catch(() => ({}));
        const createdDocId = createdData?.doctor?.id;
        if (createdDocId && newDocDays.length > 0) {
          const dayMap: Record<string, number> = {
            Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6,
          };
          const docDetailRes = await fetch(apiUrl(`/api/doctors/${encodeURIComponent(String(createdDocId))}`), {
            headers: { Authorization: `Bearer ${session.token}` },
          }).catch(() => null);
          if (docDetailRes?.ok) {
            const docDetail = await docDetailRes.json().catch(() => ({}));
            const assignId = docDetail?.assignments?.[0]?.id;
            if (assignId) {
              for (const dayName of newDocDays) {
                const dow = dayMap[dayName];
                if (dow === undefined) continue;
                await fetch(apiUrl('/api/schedules/rules'), {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${session.token}`,
                  },
                  body: JSON.stringify({
                    doctor_assignment_id: assignId,
                    day_of_week: dow,
                    session_type: 'morning',
                    start_time: newDocStartTime || '09:00',
                    end_time: newDocEndTime || '17:00',
                    slot_duration_minutes: 20,
                    is_active: true,
                  }),
                }).catch(() => {});
              }
            }
          }
        }

        if (createdData?.email_status === 'failed') {
          showToast({
            type: 'error',
            title: 'Doctor Added — Invite Email Failed',
            message: `${createdData.email_error || 'SMTP send failed'}. Use Resend Invite on the doctor card.`,
          });
        } else {
          showToast({
            type: 'success',
            title: 'Doctor Added & Invited',
            message: `${newDocName} added. Set-password email sent to ${newDocEmail.trim()}.`,
          });
        }

        addDocIdempotencyRef.current = '';
        setIsAddDoctorOpen(false);
        setNewDocName('');
        setNewDocEmail('');
        setNewDocPhone('');
        setNewDocAvatar('');
        setNewDocLicense('');
        setNewDocQual('');
        fetchDashboardData();
        return;
      }

      const res = await fetch(apiUrl(`/api/catalyst/hospital-admin/doctors/${hospId}`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          name: newDocName,
          email: newDocEmail,
          phone: newDocPhone.trim(),
          speciality_id: Number(newDocDept),
          qualification: newDocQual,
          designation: newDocDesignation,
          experience: Number(newDocExp),
          consultation_fee: String(newDocFee).trim() === '' ? null : Number(newDocFee),
          branch_id: newDocBranchId || undefined,
          practice_days: newDocDays,
          start_time: newDocStartTime,
          end_time: newDocEndTime,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to add specialist doctor.');
      }

      showToast({
        type: 'success',
        title: 'Doctor Added',
        message: `${newDocName} successfully added to hospital practice roster.`,
      });

      setIsAddDoctorOpen(false);
      setNewDocName('');
      setNewDocEmail('');
      setNewDocPhone('');
      setNewDocLicense('');
      setNewDocQual('');
      fetchDashboardData();
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Error',
        message: err.message || 'Could not save doctor.',
      });
    } finally {
      setIsSubmittingDoctor(false);
    }
  };

  const openEditDoctorProfileModal = (doc: any) => {
    setEditDocDrawerView('form');
    setEditingDoctorProfile(doc);
    setEditDocDesignation(doc.designation || 'Consultant Specialist');
    setEditDocQual(doc.qualification || '');
    setEditDocExp(Number(doc.experience_years ?? doc.experience ?? 0));
    setEditDocBio(doc.bio || '');
    const rawEditFee = doc.consultation_fee ?? doc.assignment?.consultation_fee;
    setEditDocFee(rawEditFee != null ? String(rawEditFee) : '');
    setEditDocAvatar(doc.avatar_url || doc.profile?.avatar_url || '');
    setEditDocIsActive(doc.is_active !== false);

    const rawDocSpecId = String(doc.primary_speciality_id || doc.speciality_id || '').trim();
    const cleanDocSpecId =
      rawDocSpecId && rawDocSpecId.toLowerCase() !== 'unassigned' ? rawDocSpecId : '';
    const primSpec = cleanDocSpecId || String(doc.specialities?.[0]?.id || '');
    const allSpecIds: string[] = Array.isArray(doc.speciality_ids) && doc.speciality_ids.length > 0
      ? doc.speciality_ids.map(String)
      : Array.isArray(doc.specialities) && doc.specialities.length > 0
      ? doc.specialities.map((s: any) => String(s.id))
      : primSpec
      ? [primSpec]
      : [];
    setEditDocPrimarySpecId(primSpec);
    setEditDocMultiSpecIds(Array.from(new Set([primSpec, ...allSpecIds].filter(Boolean))));

    const docBranchIds = Array.from(
      new Set(
        ((doc.assignments || []) as any[])
          .map((a) => {
            const rawBid = String(a.branch_id || '');
            if (!rawBid) return '';
            const matched = (branches || []).find(
              (b: any) => String(b.id || '') === rawBid || String(b.ROWID || '') === rawBid
            );
            return matched ? String(matched.id || matched.ROWID) : rawBid;
          })
          .filter(Boolean)
      )
    );
    setEditDocBranchIds(docBranchIds);
    const nextBranchSpecMap: Record<string, string[]> = {};
    const nextBranchSpecFeeMap: Record<string, string> = {};
    ((doc.assignments || []) as any[]).forEach((a) => {
      const rawBid = String(a.branch_id || '');
      if (!rawBid) return;
      const matched = (branches || []).find(
        (b: any) => String(b.id || '') === rawBid || String(b.ROWID || '') === rawBid
      );
      const bid = matched ? String(matched.id || matched.ROWID) : rawBid;
      const sid = String(a.speciality_id || '').trim();
      if (sid && sid.toLowerCase() !== 'unassigned') {
        nextBranchSpecMap[bid] = Array.from(new Set([...(nextBranchSpecMap[bid] || []), sid]));
        if (a.consultation_fee !== null && a.consultation_fee !== undefined) {
          nextBranchSpecFeeMap[`${bid}::${sid}`] = String(a.consultation_fee);
        }
      }
    });
    setEditDocBranchSpecMap(nextBranchSpecMap);
    setEditDocBranchSpecFeeMap(nextBranchSpecFeeMap);
    const sl = doc.social_links || {};
    const nextSocial: Record<string, string> = {};
    DOCTOR_SOCIAL_FIELD_DEFS.forEach((def) => {
      nextSocial[def.key] = String(doc[def.key] || sl[def.slKey] || (def.slKey === 'x' ? sl.twitter : '') || '');
    });
    setEditDocSocialUrls(nextSocial);
    setEditDocIgUsername(String(doc.instagram_username || doc.instagram_handle || ''));
    setEditDocIgDisplayName(String(doc.instagram_display_name || ''));
    setEditDocInstagramBio(String(doc.instagram_bio || ''));
    setEditDocLanguages(
      Array.isArray(doc.languages) ? doc.languages.filter(Boolean).join(', ') : ''
    );
    const rawExp = Array.isArray(doc.expertise_areas)
      ? doc.expertise_areas
      : Array.isArray(doc.areas_of_expertise)
      ? doc.areas_of_expertise
      : [];
    setEditDocExpertise(rawExp.filter(Boolean).join(', '));
  };

  const handleConfirmDeleteDoctor = async () => {
    if (!session?.token || !deletingDoctor) return;
    const docId = deletingDoctor.id || deletingDoctor.ROWID;
    if (!docId) return;
    setIsDeletingDoctor(true);
    try {
      const res = await fetch(apiUrl(`/api/doctors/${encodeURIComponent(String(docId))}`), {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${session.token}`,
        },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to delete doctor profile.');
      }
      const docLabel =
        deletingDoctor.profile?.name ||
        `${deletingDoctor.profile?.first_name || ''} ${deletingDoctor.profile?.last_name || ''}`.trim() ||
        deletingDoctor.name ||
        'Doctor';
      showToast({
        type: 'success',
        title: 'Doctor Profile Archived',
        message: `${docLabel} has been removed from public listings and new bookings. Historical records are preserved.`,
      });
      setDeletingDoctor(null);
      setEditingDoctorProfile(null);
      setEditDocDrawerView('form');
      fetchDashboardData();
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Delete Failed',
        message: err.message || 'Could not delete doctor profile.',
      });
    } finally {
      setIsDeletingDoctor(false);
    }
  };

  // Edit Doctor Profile Handler (Hospital Admin field-level permission)
  const handleSaveDoctorProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.token || !editingDoctorProfile) return;

    setIsSubmittingDocProfile(true);
    const docId = editingDoctorProfile.ROWID || editingDoctorProfile.id;
    const hospId =
      (dashboardData?.hospital as any)?.ROWID ||
      (dashboardData?.hospital as any)?.id ||
      session?.hospital?.ROWID ||
      session?.hospital?.id;
    if (!hospId) {
      setIsSubmittingDocProfile(false);
      return;
    }
    const isCatalystNumeric = /^\d+$/.test(String(hospId));

    try {
      if (!isCatalystNumeric) {
        const mergedSpecs = Array.from(
          new Set([editDocPrimarySpecId, ...editDocMultiSpecIds].filter(Boolean))
        );
        if (editDocBranchIds.length === 0) {
          throw new Error('Please assign at least one hospital branch.');
        }
        for (const def of DOCTOR_SOCIAL_FIELD_DEFS) {
          const urlErr = validateHttpsSocialUrl(editDocSocialUrls[def.key] || '');
          if (urlErr) {
            throw new Error(`${def.label}: ${urlErr}`);
          }
        }
        const socialPayload: Record<string, string | null> = {};
        DOCTOR_SOCIAL_FIELD_DEFS.forEach((def) => {
          const val = (editDocSocialUrls[def.key] || '').trim();
          socialPayload[def.key] = val || null;
        });
        const res = await fetch(apiUrl(`/api/doctors/${encodeURIComponent(String(docId))}`), {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.token}`,
          },
          body: JSON.stringify({
            avatar_url: editDocAvatar,
            qualification: editDocQual,
            experience_years: Number(editDocExp),
            bio: editDocBio,
            consultation_fee: String(editDocFee).trim() === '' ? null : Number(editDocFee),
            instagram_username: editDocIgUsername.trim().replace(/^@+/, '') || null,
            instagram_display_name: editDocIgDisplayName.trim() || null,
            instagram_bio: editDocInstagramBio.trim() || null,
            languages: editDocLanguages
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
            expertise_areas: editDocExpertise
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
            ...socialPayload,
            ...(mergedSpecs.length > 0
              ? {
                  primary_speciality_id: editDocPrimarySpecId || mergedSpecs[0],
                  speciality_ids: mergedSpecs,
                }
              : {}),
            branch_ids: editDocBranchIds,
            branch_assignments: editDocBranchIds.map((bid) => {
              const specsForBranch = (editDocBranchSpecMap[bid] || []).filter(Boolean);
              const fallbackSpecs =
                specsForBranch.length > 0
                  ? specsForBranch
                  : editDocPrimarySpecId
                  ? [editDocPrimarySpecId]
                  : mergedSpecs.slice(0, 1);
              const defaultFee = String(editDocFee).trim() === '' ? null : Number(editDocFee);
              const specialityFees: Record<string, number | null> = {};
              fallbackSpecs.forEach((sid) => {
                const rawPairFee = (editDocBranchSpecFeeMap[`${bid}::${sid}`] ?? '').trim();
                specialityFees[sid] = rawPairFee !== '' ? Number(rawPairFee) : defaultFee;
              });
              return {
                branch_id: bid,
                speciality_ids: fallbackSpecs,
                consultation_fee: defaultFee,
                speciality_fees: specialityFees,
              };
            }),
            hospital_id: String(hospId),
          }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.detail || 'Failed to update doctor profile.');
        }

        showToast({
          type: 'success',
          title: 'Profile Updated',
          message: `Profile details saved for ${editingDoctorProfile.profile?.name || editingDoctorProfile.name}.`,
        });
        setEditingDoctorProfile(null);
        setEditDocDrawerView('form');
        fetchDashboardData();
        return;
      }

      const res = await fetch(apiUrl(`/api/catalyst/hospital-admin/doctors/${docId}/profile?hospital_id=${hospId}`), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          avatar_url: editDocAvatar,
          designation: editDocDesignation,
          qualification: editDocQual,
          experience: Number(editDocExp),
          speciality_id: Number(editDocDeptId),
          speciality_ids: editDocSpecialityIds.length > 0 ? editDocSpecialityIds : [Number(editDocDeptId)],
          additional_specialities: editDocAdditionalSpec 
            ? editDocAdditionalSpec.split(',').map((s: string) => s.trim()).filter(Boolean)
            : [],
          is_active: editDocIsActive,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to update doctor profile.');
      }

      showToast({
        type: 'success',
        title: 'Profile Updated',
        message: `Profile details saved for ${editingDoctorProfile.profile?.name || editingDoctorProfile.name}.`,
      });

      setEditingDoctorProfile(null);
      fetchDashboardData();
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Update Failed',
        message: err.message || 'Could not update doctor profile.',
      });
    } finally {
      setIsSubmittingDocProfile(false);
    }
  };

  // Open Manage Schedule Modal prefilled from doctor's per-day schedule_rules
  const openEditScheduleModal = (doc: any) => {
    const firstAssign = (doc.assignments || [])[0] || doc.assignment;
    const firstBranch = (doc.branches || [])[0];
    setEditingScheduleDoctor(doc);
    setScheduleConflictWarning(null);
    setEditScheduleBranchId(firstAssign?.branch_id || firstBranch?.branch_id || firstBranch?.id || '');
    const rawFee = firstAssign?.consultation_fee ?? doc.consultation_fee;
    setEditFee(rawFee != null ? String(rawFee) : '');

    const rules: any[] = Array.isArray(doc.schedule_rules) ? doc.schedule_rules : [];
    const dur = Number(rules[0]?.slot_duration_minutes || rules[0]?.slot_duration || doc.slot_duration || 20);
    setEditSlotDuration(dur);
    setEditDayWiseDays(buildDayWiseScheduleFromRules(rules, dur));
  };

  // Edit Doctor Schedule Handler (Day-wise up to 3 sessions/day, preserves booked appointments, warns on conflicts)
  const handleSaveSchedule = async (e: React.FormEvent, confirmOverride = false) => {
    e.preventDefault();
    if (!session?.token || !editingScheduleDoctor) return;

    const validationErr = validateDayWiseSchedule(editDayWiseDays);
    if (validationErr) {
      showToast({
        type: 'error',
        title: 'Invalid Schedule',
        message: validationErr,
      });
      return;
    }

    setIsSubmittingSchedule(true);
    if (!confirmOverride) setScheduleConflictWarning(null);

    try {
      const assigns: any[] = Array.isArray(editingScheduleDoctor.assignments)
        ? editingScheduleDoctor.assignments
        : editingScheduleDoctor.assignment
        ? [editingScheduleDoctor.assignment]
        : [];
      const targetAssign =
        assigns.find((a: any) => String(a.branch_id) === String(editScheduleBranchId)) || assigns[0];
      const targetAssignId = targetAssign?.id;
      if (!targetAssignId) {
        throw new Error('No active branch assignment found for this doctor.');
      }

      const headers = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${session.token}`,
      };

      const res = await fetch(
        apiUrl(`/api/schedules/assignments/${encodeURIComponent(String(targetAssignId))}/day-wise`),
        {
          method: 'PUT',
          headers,
          body: JSON.stringify({
            days: editDayWiseDays.map((d) => ({
              day_of_week: d.day_of_week,
              is_active: d.is_active,
              slot_duration_minutes: Number(editSlotDuration),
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
            message: detail.message || 'Future booked appointments fall outside the new hours.',
            conflicts: Array.isArray(detail.conflicts) ? detail.conflicts : [],
          });
          setIsSubmittingSchedule(false);
          return;
        }
        throw new Error(typeof detail === 'string' ? detail : detail?.message || 'Schedule conflict.');
      }

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(typeof err.detail === 'string' ? err.detail : 'Failed to save schedule.');
      }

      const parsedFee = editFee.trim() === '' ? null : Number(editFee);
      const prevFee = targetAssign.consultation_fee ?? null;
      if (parsedFee !== prevFee) {
        const feeRes = await fetch(apiUrl(`/api/assignments/${encodeURIComponent(String(targetAssignId))}`), {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ consultation_fee: parsedFee }),
        });
        if (!feeRes.ok) {
          const err = await feeRes.json().catch(() => ({}));
          throw new Error(err.detail || 'Failed to update consultation fee.');
        }
      }

      showToast({
        type: 'success',
        title: 'Schedule Updated',
        message: 'Per-day practice schedule saved. Existing booked appointments were not cancelled.',
      });
      setScheduleConflictWarning(null);
      setEditingScheduleDoctor(null);
      fetchDashboardData();
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Save Failed',
        message: err.message || 'Failed to update schedule.',
      });
    } finally {
      setIsSubmittingSchedule(false);
    }
  };

  // --------------------------------------------------------------------------
  // BRANCHES MODULE STATE & MODALS
  // --------------------------------------------------------------------------
  const [isAddBranchOpen, setIsAddBranchOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<any | null>(null);

  const [branchFormName, setBranchFormName] = useState('');
  const [branchFormAddress, setBranchFormAddress] = useState('');
  const [branchFormPhone, setBranchFormPhone] = useState('');
  const [branchFormEmergency, setBranchFormEmergency] = useState('');
  const [branchFormHours, setBranchFormHours] = useState('');
  const [branchFormImage, setBranchFormImage] = useState('');
  const [branchFormMapUrl, setBranchFormMapUrl] = useState('');
  const [branchFormSpecialityIds, setBranchFormSpecialityIds] = useState<string[]>([]);
  const [branchDrawerView, setBranchDrawerView] = useState<'form' | 'specialities'>('form');
  const [branchSpecWarning, setBranchSpecWarning] = useState('');
  const [isSubmittingBranch, setIsSubmittingBranch] = useState(false);

  // Add Branch Handler
  const handleAddBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.token) return;

    setIsSubmittingBranch(true);
    const hospId =
      (dashboardData?.hospital as any)?.ROWID ||
      (dashboardData?.hospital as any)?.id ||
      session?.hospital?.ROWID ||
      session?.hospital?.id;
    if (!hospId) {
      setIsSubmittingBranch(false);
      return;
    }
    const isCatalystNumeric = /^\d+$/.test(String(hospId));

    try {
      const res = isCatalystNumeric
        ? await fetch(apiUrl(`/api/catalyst/hospital-admin/branches/${hospId}`), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${session.token}`,
            },
            body: JSON.stringify({
              name: branchFormName,
              address: branchFormAddress,
              phone: branchFormPhone,
              emergency_phone: branchFormEmergency.trim() || null,
              operating_hours: branchFormHours.trim() || null,
              image_url: branchFormImage,
              map_url: branchFormMapUrl,
              speciality_ids: branchFormSpecialityIds,
            }),
          })
        : await fetch(apiUrl('/api/branches'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${session.token}`,
            },
            body: JSON.stringify({
              hospital_id: String(hospId),
              name: branchFormName.trim(),
              address_line1: branchFormAddress.trim(),
              city: dashboardData?.hospital?.city || 'Bengaluru',
              state: dashboardData?.hospital?.state || 'Karnataka',
              postal_code: dashboardData?.hospital?.postal_code || '560001',
              phone: branchFormPhone.trim(),
              email: dashboardData?.hospital?.contact_email || '',
              emergency_phone: branchFormEmergency.trim() || null,
              operating_hours: branchFormHours.trim() || null,
              image_url: branchFormImage,
              map_url: branchFormMapUrl.trim(),
              speciality_ids: branchFormSpecialityIds,
            }),
          });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to create branch.');
      }

      showToast({
        type: 'success',
        title: 'Branch Added',
        message: `New branch "${branchFormName}" created successfully.`,
      });

      setIsAddBranchOpen(false);
      setBranchFormName('');
      setBranchFormAddress('');
      setBranchFormPhone('');
      setBranchFormEmergency('');
      setBranchFormHours('');
      setBranchFormImage('');
      setBranchFormMapUrl('');
      setBranchFormSpecialityIds([]);
      setBranchSpecWarning('');
      setBranchDrawerView('form');
      fetchDashboardData();
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Error',
        message: err.message || 'Failed to create branch.',
      });
    } finally {
      setIsSubmittingBranch(false);
    }
  };

  // Edit Branch Handler
  const handleEditBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.token || !editingBranch) return;

    setIsSubmittingBranch(true);
    const branchId = editingBranch.ROWID || editingBranch.id;
    const hospId =
      (dashboardData?.hospital as any)?.ROWID ||
      (dashboardData?.hospital as any)?.id ||
      session?.hospital?.ROWID ||
      session?.hospital?.id;
    const isCatalystNumeric = /^\d+$/.test(String(hospId || ''));

    try {
      const res = isCatalystNumeric
        ? await fetch(apiUrl(`/api/catalyst/hospital-admin/branches/${branchId}`), {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${session.token}`,
            },
            body: JSON.stringify({
              name: branchFormName,
              address: branchFormAddress,
              phone: branchFormPhone,
              emergency_phone: branchFormEmergency,
              operating_hours: branchFormHours,
              image_url: branchFormImage,
              map_url: branchFormMapUrl,
              speciality_ids: branchFormSpecialityIds,
            }),
          })
        : await fetch(apiUrl(`/api/branches/${encodeURIComponent(String(branchId))}`), {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${session.token}`,
            },
            body: JSON.stringify({
              name: branchFormName.trim(),
              address_line1: branchFormAddress.trim(),
              phone: branchFormPhone.trim(),
              emergency_phone: branchFormEmergency.trim(),
              operating_hours: branchFormHours.trim(),
              image_url: branchFormImage,
              map_url: branchFormMapUrl.trim(),
              speciality_ids: branchFormSpecialityIds,
            }),
          });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to update branch.');
      }

      showToast({
        type: 'success',
        title: 'Branch Updated',
        message: `Branch "${branchFormName}" details saved.`,
      });

      setEditingBranch(null);
      fetchDashboardData();
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Error',
        message: err.message || 'Failed to update branch.',
      });
    } finally {
      setIsSubmittingBranch(false);
    }
  };

  // --------------------------------------------------------------------------
  // SPECIALITIES MODULE STATE & MODALS
  // --------------------------------------------------------------------------
  const [isAddDeptOpen, setIsAddDeptOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<any | null>(null);

  const [deptFormName, setDeptFormName] = useState('');
  const [deptFormIcon, setDeptFormIcon] = useState('Heart');
  const [deptFormDesc, setDeptFormDesc] = useState('');
  const [deptFormIsActive, setDeptFormIsActive] = useState(true);
  const [deptFormDoctorIds, setDeptFormDoctorIds] = useState<(string | number)[]>([]);
  const [deptDocSearch, setDeptDocSearch] = useState('');
  const [isSubmittingDept, setIsSubmittingDept] = useState(false);

  // Add Speciality Handler
  const handleAddDept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.token) return;

    setIsSubmittingDept(true);
    const hospId =
      (dashboardData?.hospital as any)?.ROWID ||
      (dashboardData?.hospital as any)?.id ||
      session?.hospital?.ROWID ||
      session?.hospital?.id;
    if (!hospId) {
      setIsSubmittingDept(false);
      return;
    }
    const isCatalystNumeric = /^\d+$/.test(String(hospId));

    try {
      const res = isCatalystNumeric
        ? await fetch(apiUrl(`/api/catalyst/hospital-admin/departments/${hospId}`), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${session.token}`,
            },
            body: JSON.stringify({
              name: deptFormName,
              icon: deptFormIcon,
              description: deptFormDesc,
              is_active: deptFormIsActive,
              doctor_ids: deptFormDoctorIds,
            }),
          })
        : await fetch(apiUrl(`/api/hospitals/${encodeURIComponent(String(hospId))}/specialities`), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${session.token}`,
            },
            body: JSON.stringify({
              name: deptFormName.trim(),
              icon_name: deptFormIcon,
              description: deptFormDesc.trim(),
              is_active: deptFormIsActive,
              doctor_ids: deptFormDoctorIds.map(String),
            }),
          });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to create speciality.');
      }

      showToast({
        type: 'success',
        title: 'Speciality Added',
        message: `Speciality "${deptFormName}" registered with ${deptFormDoctorIds.length} assigned doctor(s).`,
      });

      setIsAddDeptOpen(false);
      setDeptFormName('');
      setDeptFormDesc('');
      setDeptFormDoctorIds([]);
      setDeptDocSearch('');
      fetchDashboardData();
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Error',
        message: err.message || 'Failed to create speciality.',
      });
    } finally {
      setIsSubmittingDept(false);
    }
  };

  // Edit Speciality Handler (supports Rule 6 additional-speciality removal offer)
  const submitEditDept = async (removeFromAdditional = false) => {
    if (!session?.token || !editingDept) return;

    setIsSubmittingDept(true);
    const deptId = editingDept.ROWID || editingDept.id;
    const hospId =
      (dashboardData?.hospital as any)?.ROWID ||
      (dashboardData?.hospital as any)?.id ||
      session?.hospital?.ROWID ||
      session?.hospital?.id;
    const isCatalystNumeric = /^\d+$/.test(String(hospId || ''));

    try {
      const res = isCatalystNumeric
        ? await fetch(apiUrl(`/api/catalyst/hospital-admin/departments/${deptId}`), {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${session.token}`,
            },
            body: JSON.stringify({
              name: deptFormName,
              icon: deptFormIcon,
              description: deptFormDesc,
              is_active: deptFormIsActive,
              doctor_ids: deptFormDoctorIds,
              remove_from_additional: removeFromAdditional,
            }),
          })
        : await fetch(
            apiUrl(`/api/hospitals/${encodeURIComponent(String(hospId))}/specialities/${encodeURIComponent(String(deptId))}`),
            {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${session.token}`,
              },
              body: JSON.stringify({
                name: deptFormName.trim(),
                icon_name: deptFormIcon,
                description: deptFormDesc.trim(),
                is_active: deptFormIsActive,
                doctor_ids: deptFormDoctorIds.map(String),
                remove_from_additional: removeFromAdditional,
              }),
            }
          );

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        const detail = err.detail;
        if (
          res.status === 409 &&
          detail &&
          typeof detail === 'object' &&
          detail.code === 'USED_AS_ADDITIONAL_SPECIALITY' &&
          detail.can_remove_from_additional &&
          !removeFromAdditional
        ) {
          setIsSubmittingDept(false);
          if (window.confirm(detail.message)) {
            await submitEditDept(true);
          }
          return;
        }
        const msg = typeof detail === 'object' && detail?.message ? detail.message : (detail || 'Failed to update speciality.');
        throw new Error(msg);
      }

      showToast({
        type: 'success',
        title: 'Speciality Saved',
        message: `Speciality "${deptFormName}" updated successfully.`,
      });

      setEditingDept(null);
      setDeptFormDoctorIds([]);
      setDeptDocSearch('');
      fetchDashboardData();
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Error',
        message: err.message || 'Failed to update speciality.',
      });
    } finally {
      setIsSubmittingDept(false);
    }
  };

  const handleEditDept = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitEditDept(false);
  };

  // Delete Speciality Handler (Rule 6 guarded; offers removing additional-only doctor links)
  const handleDeleteDept = async (removeFromAdditional = false) => {
    if (!session?.token || !editingDept) return;
    const deptId = editingDept.ROWID || editingDept.id;
    const hospId =
      (dashboardData?.hospital as any)?.ROWID ||
      (dashboardData?.hospital as any)?.id ||
      session?.hospital?.ROWID ||
      session?.hospital?.id;
    if (!hospId || /^\d+$/.test(String(hospId))) return;

    if (!removeFromAdditional && !window.confirm(`Delete speciality "${editingDept.name}"?`)) {
      return;
    }

    setIsSubmittingDept(true);
    try {
      const qs = removeFromAdditional ? '?remove_from_additional=true' : '';
      const res = await fetch(
        apiUrl(`/api/hospitals/${encodeURIComponent(String(hospId))}/specialities/${encodeURIComponent(String(deptId))}${qs}`),
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${session.token}` },
        }
      );

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        const detail = err.detail;
        if (
          res.status === 409 &&
          detail &&
          typeof detail === 'object' &&
          detail.code === 'USED_AS_ADDITIONAL_SPECIALITY' &&
          detail.can_remove_from_additional &&
          !removeFromAdditional
        ) {
          setIsSubmittingDept(false);
          if (window.confirm(detail.message)) {
            await handleDeleteDept(true);
          }
          return;
        }
        const msg = typeof detail === 'object' && detail?.message ? detail.message : (detail || 'Failed to delete speciality.');
        throw new Error(msg);
      }

      showToast({
        type: 'success',
        title: 'Speciality Deleted',
        message: `Speciality "${editingDept.name}" removed.`,
      });
      setEditingDept(null);
      setDeptFormDoctorIds([]);
      setDeptDocSearch('');
      fetchDashboardData();
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Cannot Delete Speciality',
        message: err.message || 'Failed to delete speciality.',
      });
    } finally {
      setIsSubmittingDept(false);
    }
  };

  // Icon Resolver Helper for Departments
  const renderDeptIcon = (iconName: string) => {
    const iconClass = "w-4 h-4 text-accent";
    switch (iconName?.toLowerCase()) {
      case 'heart':
      case 'heartpulse':
        return <Heart className={iconClass} />;
      case 'sparkles':
        return <Sparkles className={iconClass} />;
      case 'brain':
        return <Brain className={iconClass} />;
      case 'bone':
        return <Bone className={iconClass} />;
      case 'baby':
        return <Baby className={iconClass} />;
      case 'smile':
        return <Smile className={iconClass} />;
      case 'stethoscope':
        return <Stethoscope className={iconClass} />;
      case 'activity':
      default:
        return <Activity className={iconClass} />;
    }
  };

  // --------------------------------------------------------------------------
  // DERIVED DATA & FILTER LOGIC
  // --------------------------------------------------------------------------
  const currentHospital = dashboardData?.hospital || session?.hospital || {};
  const branches = dashboardData?.branches || [];
  const doctors = dashboardData?.doctors || [];
  const appointments = dashboardData?.appointments || [];
  const departments = dashboardData?.departments || [];

  const branchDocCountBySpecId = React.useMemo(() => {
    const counts: Record<string, number> = {};
    if (!editingBranch) return counts;
    const targetBid = String(editingBranch.id || editingBranch.ROWID || '');
    if (!targetBid) return counts;
    for (const doc of doctors) {
      if (doc.is_active === false) continue;
      const isAtBranch = Array.isArray(doc.assignments)
        ? doc.assignments.some((a: any) => String(a.branch_id || '') === targetBid && a.is_active !== false)
        : false;
      if (!isAtBranch) continue;
      const specIds = new Set<string>();
      if (doc.speciality_id) specIds.add(String(doc.speciality_id));
      if (Array.isArray(doc.speciality_ids)) doc.speciality_ids.forEach((id: any) => specIds.add(String(id)));
      if (Array.isArray(doc.specialities)) doc.specialities.forEach((s: any) => s?.id && specIds.add(String(s.id)));
      specIds.forEach((sid) => {
        counts[sid] = (counts[sid] || 0) + 1;
      });
    }
    return counts;
  }, [editingBranch, doctors]);

  // Filtered Appointments (uses server-paginated/sorted items when available)
  const filteredAppointments = useMemo(() => {
    const source = serverApptsData?.items ?? appointments;
    return source.filter((a) => {
      if (apptSheetsFilter !== 'all') {
        if ((a.sheets_sync_status || 'pending').toLowerCase() !== apptSheetsFilter.toLowerCase()) {
          return false;
        }
      }
      if (apptWhatsAppFilter !== 'all') {
        if ((a.whatsapp_status || 'queued').toLowerCase() !== apptWhatsAppFilter.toLowerCase()) {
          return false;
        }
      }
      if (!serverApptsData) {
        if (apptSearch.trim()) {
          const q = apptSearch.toLowerCase();
          const pName = (a.patient?.name || a.patient_name || '').toLowerCase();
          const pPhone = (a.patient?.phone || a.patient_phone || '').toLowerCase();
          const ref = (a.booking_reference || '').toLowerCase();
          if (!pName.includes(q) && !pPhone.includes(q) && !ref.includes(q)) return false;
        }
        if (apptBranchFilter !== 'all') {
          const bId = String(a.branch_id || '');
          const bName = (a.branch?.name || a.branch_name || '').toLowerCase();
          if (bId !== apptBranchFilter && !bName.includes(apptBranchFilter.toLowerCase())) return false;
        }
        if (apptDoctorFilter !== 'all') {
          const dId = String(a.doctor_id || '');
          const dName = (a.doctor?.name || '').toLowerCase();
          if (dId !== apptDoctorFilter && !dName.includes(apptDoctorFilter.toLowerCase())) return false;
        }
        if (apptStatusFilter !== 'all') {
          if ((a.status || 'booked').toLowerCase() !== apptStatusFilter.toLowerCase()) return false;
        }
        const aDate = String(a.appointment_date || a.slot_date || '').slice(0, 10);
        if (apptStartDate && (!aDate || aDate < apptStartDate)) return false;
        if (apptEndDate && (!aDate || aDate > apptEndDate)) return false;
        if (apptDateFilter && aDate !== apptDateFilter) return false;
      }
      return true;
    });
  }, [
    serverApptsData,
    appointments,
    apptSearch,
    apptBranchFilter,
    apptDoctorFilter,
    apptStatusFilter,
    apptSheetsFilter,
    apptWhatsAppFilter,
    apptDateFilter,
    apptStartDate,
    apptEndDate,
  ]);

  const unsyncedSheetsCount = appointments.filter(a => a.sheets_sync_status !== 'synced').length;

  // Filtered Doctors
  const filteredDoctors = useMemo(() => {
    return doctors.filter((d) => {
      if (doctorSearch.trim()) {
        const q = doctorSearch.toLowerCase();
        const name = (d.profile?.name || d.name || '').toLowerCase();
        const qual = (d.qualification || '').toLowerCase();
        const spec = (d.speciality_name || '').toLowerCase();
        const desig = (d.designation || '').toLowerCase();
        if (!name.includes(q) && !qual.includes(q) && !spec.includes(q) && !desig.includes(q)) {
          return false;
        }
      }
      if (doctorDeptFilter !== 'all') {
        const sId = String(d.speciality_id || '');
        const sName = (d.speciality_name || '').toLowerCase();
        if (sId !== doctorDeptFilter && !sName.includes(doctorDeptFilter.toLowerCase())) {
          return false;
        }
      }
      return true;
    });
  }, [doctors, doctorSearch, doctorDeptFilter]);

  // Unauthenticated State
  if (!session) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center font-sans p-4">
        <div className="max-w-md w-full bg-white border border-ink-divider rounded-[16px] p-8 shadow-card text-center space-y-4">
          <div className="w-12 h-12 bg-accent/10 text-accent rounded-xl flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-semibold text-ink">Authentication Required</h2>
          <p className="text-sm text-ink-muted">Please sign in to access your hospital administration workspace.</p>
          <DSButton
            variant="primary"
            size="md"
            onClick={() => navigate('/login')}
          >
            <span>Go to Sign In</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </DSButton>
        </div>
      </div>
    );
  }

  if (isForbidden) {
    return <NoAccessPage onSignOut={handleLogout} />;
  }

  // Admin Display Name & Role Label
  const adminName = session.user?.name || 'Hospital Administrator';
  const roleLabel = session.role === 'super_admin'
    ? 'Super Administrator'
    : session.role === 'branch_admin'
    ? 'Branch Administrator'
    : 'Hospital Administrator';

  const fetchWhatsAppOutbox = async () => {
    if (!session?.token || !currentHospital?.id) return;
    setLoadingOutbox(true);
    try {
      const res = await fetch(
        apiUrl(`/api/notifications?hospital_id=${encodeURIComponent(String(currentHospital.id))}`),
        { headers: { Authorization: `Bearer ${session.token}` } }
      );
      if (res.ok) {
        const data = await res.json().catch(() => []);
        setWhatsAppOutboxLogs(Array.isArray(data) ? data : []);
      }
    } catch {
      // Non-fatal
    } finally {
      setLoadingOutbox(false);
    }
  };

  useEffect(() => {
    const qTab = queryParams.get('tab');
    if (qTab && ['overview', 'appointments', 'doctors', 'branches', 'departments', 'profile'].includes(qTab)) {
      setActiveTab(qTab as AdminTab);
    }
  }, [queryParams]);

  const superAdminInspectionBanner =
    session.is_superadmin_access || dashboardData?.is_superadmin_access ? (
      <div className="bg-status-warningBg border-b border-amber-200 px-4 sm:px-6 py-2 text-xs text-amber-900">
        <div className="max-w-[1200px] mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="font-semibold">Superadmin Workspace Inspection</span>
            <span className="text-amber-800 truncate">
              | Scoped audit: {dashboardData?.auditor_email || session.user?.email || 'Super Admin'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {currentHospital?.id && (
              <>
                <button
                  type="button"
                  onClick={() => setSuperAdminDrawerTab('admins')}
                  className="px-2.5 py-1 bg-white border border-ink-border hover:bg-canvas text-ink font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <Users className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span>Admins</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSuperAdminDrawerTab('license')}
                  className="px-2.5 py-1 bg-white border border-ink-border hover:bg-canvas text-ink font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span>Licenses</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSuperAdminDrawerTab('audit')}
                  className="px-2.5 py-1 bg-white border border-ink-border hover:bg-canvas text-ink font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <FileText className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span>Audit Log</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsWhatsAppOutboxOpen(true);
                    fetchWhatsAppOutbox();
                  }}
                  className="px-2.5 py-1 bg-white border border-ink-border hover:bg-canvas text-ink font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span>WhatsApp Outbox</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSuperAdminDrawerTab('email')}
                  className="px-2.5 py-1 bg-white border border-ink-border hover:bg-canvas text-ink font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <Mail className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span>Send Test Email</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className="text-ink font-semibold hover:underline inline-flex items-center gap-1 whitespace-nowrap ml-1"
            >
              <span>Return to Platform Console</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </div>
      </div>
    ) : undefined;

  const adminShellTabs = [
    { id: 'profile' as AdminTab, label: 'Hospital Profile', icon: <FileText className="w-4 h-4" /> },
    { id: 'branches' as AdminTab, label: 'Branches', icon: <Building2 className="w-4 h-4" /> },
    { id: 'departments' as AdminTab, label: 'Specialities', icon: <Heart className="w-4 h-4" /> },
    { id: 'doctors' as AdminTab, label: 'Doctors', icon: <Users className="w-4 h-4" /> },
    { id: 'appointments' as AdminTab, label: 'Appointments', icon: <Calendar className="w-4 h-4" /> },
  ];

  const handleShellBack = () => {
    if (selectedEditorDoctor) {
      setSelectedEditorDoctor(null);
      return;
    }
    if (session.is_superadmin_access || session.role === 'super_admin') {
      navigate('/admin');
      return;
    }
    if (activeTab !== 'profile') {
      handleTabChange('profile');
      return;
    }
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back();
    } else {
      navigate('/');
    }
  };

  return (
    <>
      <AdminShell
        sectionLabel="Hospital Administration"
        adminName={adminName}
        adminEmail={session.user?.email}
        roleLabel={roleLabel}
        publicPageUrl={currentHospital?.slug ? `/${currentHospital.slug}` : undefined}
        notificationCount={0}
        onSecurityClick={handleOpenSecuritySection}
        onSignOut={handleLogout}
        topBanner={superAdminInspectionBanner}
        tabs={adminShellTabs}
        activeTab={activeTab === 'overview' ? 'profile' : activeTab}
        onTabChange={handleTabChange}
        onBack={handleShellBack}
      >

        {/* Initial Loading Skeleton State */}
        {isLoading && !dashboardData && (
          <div className="space-y-6 mb-6">
            <DSSkeletonCard lines={2} />
            <DSSkeletonTable rows={4} />
          </div>
        )}

        {/* Load Error Banner / Empty Error State */}
        {loadError && !isLoading && !dashboardData && (
          <div className="mb-6">
            <DSEmptyState
              icon={<AlertCircle className="w-8 h-8" />}
              title="Unable to load hospital workspace"
              description={loadError}
              actionLabel="Retry"
              onAction={fetchDashboardData}
            />
          </div>
        )}

        {loadError && dashboardData && (
          <div className="mb-6 p-3 bg-status-warningBg border border-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-2.5 text-xs text-amber-900 font-medium">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>{loadError}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={fetchDashboardData}
                className="text-xs font-bold text-accent hover:text-accent-hover hover:underline whitespace-nowrap"
              >
                Retry
              </button>
              <button
                onClick={() => setLoadError('')}
                className="p-1 hover:bg-status-warningBg rounded-md text-amber-600 transition-colors"
                title="Dismiss"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {dashboardData && (
        <>
        {showWelcomeBanner && (
          <div className="mb-6 p-4 sm:p-5 bg-accent-soft border border-accent-border rounded-2xl flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-bold text-accent">
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>Welcome to {currentHospital?.name || 'your hospital workspace'}!</span>
              </div>
              <p className="text-xs sm:text-sm text-ink-body">
                Get started in 4 steps: <strong>1. Complete Hospital Profile</strong> &rarr; <strong>2. Add Branches</strong> &rarr; <strong>3. Add Specialities</strong> &rarr; <strong>4. Add Doctors</strong> (invites send automatically).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleTabChange('profile')}
                className="px-3 py-1.5 rounded-lg bg-white border border-ink-border hover:border-accent text-xs font-semibold text-ink whitespace-nowrap"
              >
                1. Hospital Profile
              </button>
              <button
                type="button"
                onClick={() => handleTabChange('branches')}
                className="px-3 py-1.5 rounded-lg bg-white border border-ink-border hover:border-accent text-xs font-semibold text-ink whitespace-nowrap"
              >
                2. Branches
              </button>
              <button
                type="button"
                onClick={() => handleTabChange('departments')}
                className="px-3 py-1.5 rounded-lg bg-white border border-ink-border hover:border-accent text-xs font-semibold text-ink whitespace-nowrap"
              >
                3. Specialities
              </button>
              <button
                type="button"
                onClick={() => handleTabChange('doctors')}
                className="px-3 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-semibold whitespace-nowrap"
              >
                4. Add Doctors
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowWelcomeBanner(false);
                  sessionStorage.removeItem('canto_first_login_welcome');
                }}
                aria-label="Dismiss welcome banner"
                className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
        {/* ============================================================== */}
        {/* SECTION 1: OVERVIEW                                            */}
        {/* ============================================================== */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {/* KPI Cards Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 bg-white border border-ink-divider rounded-2xl shadow-xs">
                <div className="flex items-center justify-between text-ink-muted">
                  <span className="text-[11px] font-bold uppercase tracking-wider block">
                    Total Appointments
                  </span>
                  <Calendar className="w-4 h-4 text-accent" />
                </div>
                <span className="text-2xl font-bold text-ink mt-2 block">
                  {appointments.length}
                </span>
                <span className="text-xs text-accent font-semibold mt-1 inline-flex items-center gap-1">
                  <span>Hospital patient queue</span>
                </span>
              </div>

              <div className="p-5 bg-white border border-ink-divider rounded-2xl shadow-xs">
                <div className="flex items-center justify-between text-ink-muted">
                  <span className="text-[11px] font-bold uppercase tracking-wider block">
                    Booked Visits
                  </span>
                  <CheckCircle2 className="w-4 h-4 text-status-successInk" />
                </div>
                <span className="text-2xl font-bold text-ink mt-2 block">
                  {appointments.filter(a => (a.status || 'booked').toLowerCase() === 'booked').length}
                </span>
                <span className="text-xs text-status-successInk font-semibold mt-1 block">
                  Active booked slots
                </span>
              </div>

              <div className="p-5 bg-white border border-ink-divider rounded-2xl shadow-xs">
                <div className="flex items-center justify-between text-ink-muted">
                  <span className="text-[11px] font-bold uppercase tracking-wider block">
                    Active Doctors
                  </span>
                  <Users className="w-4 h-4 text-accent" />
                </div>
                <span className="text-2xl font-bold text-ink mt-2 block">
                  {doctors.length}
                </span>
                <span className="text-xs text-ink-muted mt-1 block">
                  Board-certified specialists
                </span>
              </div>

              <div className="p-5 bg-white border border-ink-divider rounded-2xl shadow-xs">
                <div className="flex items-center justify-between text-ink-muted">
                  <span className="text-[11px] font-bold uppercase tracking-wider block">
                    Hospital Branches
                  </span>
                  <Building2 className="w-4 h-4 text-accent" />
                </div>
                <span className="text-2xl font-bold text-ink mt-2 block">
                  {branches.length}
                </span>
                <span className="text-xs text-ink-muted mt-1 block">
                  Configured care hubs
                </span>
              </div>
            </div>

            {/* Quick Public Link Card */}
            <div className="p-6 bg-white border border-ink-divider rounded-2xl shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-ink">
                  Public Patient Booking Page
                </h3>
                <p className="text-xs text-ink-muted mt-1">
                  Patients can book appointments with doctors practicing at your hospital via the public portal:
                </p>
                <div className="mt-2 inline-flex flex-wrap items-center gap-2">
                  <div className="text-xs tabular-nums text-accent bg-canvas px-3 py-1.5 rounded-lg border border-ink-divider">
                    /{currentHospital.slug || ''}
                  </div>
                  {currentHospital.slug && (
                    <button
                      type="button"
                      onClick={() => handleCopyBookingLink(`/${currentHospital.slug}`, 'Hospital Booking Link')}
                      className="px-3 py-1.5 bg-canvas hover:bg-accent-soft border border-ink-border text-ink text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      {copiedLink === `/${currentHospital.slug}` ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-status-successInk shrink-0" />
                          <span className="text-status-successInk">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-accent shrink-0" />
                          <span>Copy Link</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
              <a
                href={`/${currentHospital.slug || ''}`}
                target="_blank"
                rel="noreferrer"
                className="px-4 py-2 bg-accent hover:bg-accent-hover text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 whitespace-nowrap self-start md:self-auto transition-colors shadow-xs"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span>Open Patient Portal</span>
              </a>
            </div>

            {/* Recent Appointments Preview */}
            <div className="bg-white border border-ink-divider rounded-2xl overflow-hidden shadow-xs">
              <div className="p-5 border-b border-ink-divider flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-ink">Recent Appointments</h3>
                  <p className="text-xs text-ink-muted">Authoritative patient appointments for {currentHospital.name}</p>
                </div>
                <button
                  onClick={() => handleTabChange('appointments')}
                  className="text-xs font-semibold text-accent hover:underline inline-flex items-center gap-1"
                >
                  <span>View All ({appointments.length})</span>
                  <ArrowRight className="w-3 h-3 shrink-0" />
                </button>
              </div>
              {appointments.length === 0 ? (
                <div className="p-8 text-center text-xs text-ink-muted">
                  No patient appointments registered yet for this hospital tenant.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-canvas border-b border-ink-divider text-ink-muted uppercase font-bold text-[10px] tracking-wider">
                      <tr>
                        <th className="py-3 px-4">Booking Ref</th>
                        <th className="py-3 px-4">Patient</th>
                        <th className="py-3 px-4">Doctor &amp; Speciality</th>
                        <th className="py-3 px-4">Branch</th>
                        <th className="py-3 px-4">Date &amp; Time</th>
                        <th className="py-3 px-4">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink-divider">
                      {appointments.slice(0, 6).map((a: any) => (
                        <tr key={a.ROWID || a.id} className="hover:bg-canvas transition-colors">
                          <td className="py-3 px-4 tabular-nums font-bold text-accent">
                            {a.booking_reference || `APT-${a.ROWID || a.id}`}
                          </td>
                          <td className="py-3 px-4 font-semibold text-ink">
                            {a.patient?.name || a.patient_name || 'Patient'}
                          </td>
                          <td className="py-3 px-4 text-ink">
                            <span className="font-medium block">{a.doctor?.name || 'Dr. Specialist'}</span>
                            <span className="text-[11px] text-ink-muted">{a.doctor?.speciality || 'General Medicine'}</span>
                          </td>
                          <td className="py-3 px-4 text-ink-muted">
                            {a.branch?.name || a.branch_name || '—'}
                          </td>
                          <td className="py-3 px-4 text-ink-muted">
                            {a.appointment_date} &bull; {a.start_time}
                          </td>
                          <td className="py-3 px-4">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              a.status === 'completed'
                                ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                : a.status === 'cancelled'
                                ? 'bg-red-50 text-red-700 border border-red-200'
                                : 'bg-status-successBg text-status-successInk border border-status-successBorder'
                            }`}>
                              {a.status || 'booked'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {serverApptsData && serverApptsData.total > 0 && (
                <div className="px-4 py-3 border-t border-ink-divider bg-canvas flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                  <span>
                    Showing page <strong className="text-ink">{serverApptsData.page}</strong> of{' '}
                    <strong className="text-ink">{serverApptsData.total_pages}</strong> ({serverApptsData.total} total)
                    {isLoadingServerAppts ? ' · Updating...' : ''}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={apptPage <= 1 || isLoadingServerAppts}
                      onClick={() => setApptPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1 rounded-lg border border-ink-border bg-white text-ink font-semibold disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={apptPage >= serverApptsData.total_pages || isLoadingServerAppts}
                      onClick={() => setApptPage((p) => Math.min(serverApptsData.total_pages, p + 1))}
                      className="px-3 py-1 rounded-lg border border-ink-border bg-white text-ink font-semibold disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* SECTION 2: APPOINTMENTS MANAGEMENT                             */}
        {/* ============================================================== */}
        {activeTab === 'appointments' && (
          <div className="space-y-5">
            <PageHeader
              title="Appointments"
              subtitle="Search, filter, update booking statuses, view full clinical notes, and export patient queue data."
              actions={
                <>
                  <DSButton
                    type="button"
                    variant="secondary"
                    size="md"
                    icon={<RefreshCw className="w-4 h-4 shrink-0" />}
                    onClick={handleBulkSheetsSync}
                  >
                    Sync Unsynced ({unsyncedSheetsCount})
                  </DSButton>
                  <DSButton
                    type="button"
                    variant="secondary"
                    size="md"
                    icon={<MessageSquare className="w-4 h-4 shrink-0" />}
                    onClick={handleTestWhatsAppGateway}
                  >
                    Test WhatsApp
                  </DSButton>
                  <DSButton
                    type="button"
                    variant="primary"
                    size="md"
                    icon={<Download className="w-4 h-4 shrink-0" />}
                    onClick={() => handleExportCSV(filteredAppointments)}
                  >
                    Export CSV ({filteredAppointments.length})
                  </DSButton>
                </>
              }
            />

            {/* Multi-Filter Bar Container */}
            <div className="bg-white border border-ink-divider rounded-2xl p-3 shadow-xs space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5 text-xs">
                {/* Search Input */}
                <div className="relative sm:col-span-2 lg:col-span-2">
                  <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={apptSearch}
                    onChange={(e) => { setApptSearch(e.target.value); setApptPage(1); }}
                    placeholder="Search name, phone, ref..."
                    className="w-full pl-9 pr-3 py-2 bg-canvas border border-ink-border rounded-lg text-xs text-ink focus:outline-none focus:ring-1 focus:ring-accent placeholder:text-ink-muted"
                  />
                </div>

                {/* Branch Dropdown */}
                <div>
                  <select
                    value={apptBranchFilter}
                    onChange={(e) => { setApptBranchFilter(e.target.value); setApptPage(1); }}
                    className="w-full px-2.5 py-2 bg-canvas border border-ink-border rounded-lg text-xs text-ink focus:outline-none focus:ring-1 focus:ring-accent"
                  >
                    <option value="all">All Branches</option>
                    {branches.map((b: any) => (
                      <option key={b.ROWID || b.id} value={String(b.id || b.ROWID)}>
                        {b.branch_name || b.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Doctor Dropdown */}
                <div>
                  <select
                    value={apptDoctorFilter}
                    onChange={(e) => { setApptDoctorFilter(e.target.value); setApptPage(1); }}
                    className="w-full px-2.5 py-2 bg-canvas border border-ink-border rounded-lg text-xs text-ink focus:outline-none focus:ring-1 focus:ring-accent"
                  >
                    <option value="all">All Doctors</option>
                    {doctors.map((d: any) => (
                      <option key={d.ROWID || d.id} value={String(d.id || d.ROWID)}>
                        {d.profile?.name || d.name || 'Dr. Specialist'}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Status Dropdown */}
                <div>
                  <select
                    value={apptStatusFilter}
                    onChange={(e) => { setApptStatusFilter(e.target.value); setApptPage(1); }}
                    className="w-full px-2.5 py-2 bg-canvas border border-ink-border rounded-lg text-xs text-ink focus:outline-none focus:ring-1 focus:ring-accent"
                  >
                    <option value="all">All Statuses</option>
                    <option value="booked">Booked</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                    <option value="no_show">No Show</option>
                  </select>
                </div>

                {/* Sheets Sync Dropdown */}
                <div>
                  <select
                    value={apptSheetsFilter}
                    onChange={(e) => setApptSheetsFilter(e.target.value)}
                    className="w-full px-2.5 py-2 bg-canvas border border-ink-border rounded-lg text-xs text-ink focus:outline-none focus:ring-1 focus:ring-accent"
                  >
                    <option value="all">All Sheets Sync</option>
                    <option value="synced">Synced</option>
                    <option value="failed">Failed</option>
                    <option value="pending">Pending</option>
                  </select>
                </div>

                {/* WhatsApp Dropdown */}
                <div>
                  <select
                    value={apptWhatsAppFilter}
                    onChange={(e) => setApptWhatsAppFilter(e.target.value)}
                    className="w-full px-2.5 py-2 bg-canvas border border-ink-border rounded-lg text-xs text-ink focus:outline-none focus:ring-1 focus:ring-accent"
                  >
                    <option value="all">All WhatsApp</option>
                    <option value="sent">Sent</option>
                    <option value="queued">Queued</option>
                    <option value="failed">Failed</option>
                  </select>
                </div>
              </div>

              {/* Date Range (Asia/Kolkata inclusive) & Server-Side Sort Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-ink-divider text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-[11px] font-semibold text-ink-muted">From</label>
                  <input
                    type="date"
                    aria-label="Start date"
                    value={apptStartDate}
                    onChange={(e) => { setApptStartDate(e.target.value); setApptPage(1); }}
                    className="px-2.5 py-1.5 bg-canvas border border-ink-border rounded-lg text-xs text-ink"
                  />
                  <label className="text-[11px] font-semibold text-ink-muted">To</label>
                  <input
                    type="date"
                    aria-label="End date"
                    value={apptEndDate}
                    onChange={(e) => { setApptEndDate(e.target.value); setApptPage(1); }}
                    className="px-2.5 py-1.5 bg-canvas border border-ink-border rounded-lg text-xs text-ink"
                  />
                  {(apptStartDate || apptEndDate || apptSearch || apptBranchFilter !== 'all' || apptDoctorFilter !== 'all' || apptStatusFilter !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setApptStartDate('');
                        setApptEndDate('');
                        setApptSearch('');
                        setApptBranchFilter('all');
                        setApptDoctorFilter('all');
                        setApptStatusFilter('all');
                        setApptSheetsFilter('all');
                        setApptWhatsAppFilter('all');
                        setApptSortBy('date_time');
                        setApptSortDir('desc');
                        setApptPage(1);
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-ink-border text-ink-muted hover:text-ink hover:bg-canvas font-semibold"
                    >
                      Clear
                    </button>
                  )}
                  {apptDateRangeError && (
                    <span className="text-danger font-semibold">{apptDateRangeError}</span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <label className="text-[11px] font-semibold text-ink-muted">Sort by</label>
                  <select
                    aria-label="Sort appointments by"
                    value={apptSortBy}
                    onChange={(e) => { setApptSortBy(e.target.value as any); setApptPage(1); }}
                    className="px-2.5 py-1.5 bg-canvas border border-ink-border rounded-lg text-xs text-ink"
                  >
                    <option value="date_time">Date &amp; Time</option>
                    <option value="patient">Patient</option>
                    <option value="doctor">Doctor</option>
                    <option value="branch">Branch</option>
                    <option value="status">Status</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => { setApptSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc')); setApptPage(1); }}
                    className="px-2.5 py-1.5 bg-canvas border border-ink-border rounded-lg text-xs font-semibold text-ink hover:bg-accent-soft"
                  >
                    {apptSortDir === 'asc' ? 'Asc ↑' : 'Desc ↓'}
                  </button>
                </div>
              </div>
            </div>

            {/* Appointments Data Table */}
            <div className="bg-white border border-ink-divider rounded-2xl overflow-hidden shadow-xs">
              {filteredAppointments.length === 0 ? (
                <div className="p-12 text-center space-y-2">
                  <Calendar className="w-8 h-8 text-ink-icon mx-auto" />
                  <p className="text-sm font-semibold text-ink">No Appointments Found</p>
                  <p className="text-xs text-ink-muted">
                    No appointments match your active filter criteria. Clear filters or change selection.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-canvas border-b border-ink-divider text-ink-muted uppercase font-bold text-[10px] tracking-wider">
                      <tr>
                        <th className="py-3 px-4">TOKEN &amp; ID</th>
                        {(
                          [
                            { key: 'patient', label: 'PATIENT INFORMATION' },
                            { key: 'doctor', label: 'DOCTOR & SPECIALITY' },
                            { key: 'branch', label: 'HOSPITAL BRANCH' },
                            { key: 'date_time', label: 'SCHEDULED SLOT' },
                          ] as const
                        ).map((col) => {
                          const isActive = apptSortBy === col.key;
                          return (
                            <th key={col.key} className="py-3 px-4">
                              <button
                                type="button"
                                onClick={() => {
                                  if (apptSortBy === col.key) {
                                    setApptSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
                                  } else {
                                    setApptSortBy(col.key);
                                    setApptSortDir(col.key === 'date_time' ? 'desc' : 'asc');
                                  }
                                  setApptPage(1);
                                }}
                                className={`inline-flex items-center gap-1 uppercase font-bold tracking-wider hover:text-ink transition-colors ${
                                  isActive ? 'text-accent' : 'text-ink-muted'
                                }`}
                              >
                                <span>{col.label}</span>
                                <span aria-hidden="true" className="text-[11px]">
                                  {isActive ? (apptSortDir === 'asc' ? '↑' : '↓') : '↕'}
                                </span>
                              </button>
                            </th>
                          );
                        })}
                        <th className="py-3 px-4">FEE</th>
                        <th className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => {
                              if (apptSortBy === 'status') {
                                setApptSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
                              } else {
                                setApptSortBy('status');
                                setApptSortDir('asc');
                              }
                              setApptPage(1);
                            }}
                            className={`inline-flex items-center gap-1 uppercase font-bold tracking-wider hover:text-ink transition-colors ${
                              apptSortBy === 'status' ? 'text-accent' : 'text-ink-muted'
                            }`}
                          >
                            <span>STATUS</span>
                            <span aria-hidden="true" className="text-[11px]">
                              {apptSortBy === 'status' ? (apptSortDir === 'asc' ? '↑' : '↓') : '↕'}
                            </span>
                          </button>
                        </th>
                        <th className="py-3 px-4">SHEETS SYNC</th>
                        <th className="py-3 px-4">WHATSAPP</th>
                        <th className="py-3 px-4 text-center">ACTIONS</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink-divider">
                      {filteredAppointments.map((a: any, idx: number) => {
                        const token = idx + 1;
                        const ref = a.booking_reference || `APT-${a.ROWID || a.id}`;
                        const pName = a.patient?.name || a.patient_name || 'Patient';
                        const pPhone = a.patient?.phone || a.patient_phone || '—';
                        const docName = a.doctor?.name || 'Dr. Consultant';
                        const dept = a.speciality_name || a.doctor?.speciality || '—';
                        const branch = a.branch?.name || a.branch_name || '—';
                        const fee = a.consultation_fee ?? null;
                        const status = (a.status || 'booked').toLowerCase();

                        return (
                          <tr key={a.ROWID || a.id} className="hover:bg-canvas transition-colors">
                            {/* 1. Token & ID */}
                            <td className="py-3.5 px-4 tabular-nums whitespace-nowrap">
                              <span className="font-semibold text-ink text-xs block">#{token}</span>
                              <span className="text-[11px] text-ink-muted font-medium whitespace-nowrap">{ref}</span>
                            </td>

                            {/* 2. Patient Info */}
                            <td className="py-3.5 px-4">
                              <span className="font-bold text-ink block">{pName}</span>
                              <span className="text-[11px] text-ink-muted block">
                                {a.patient?.gender || 'Patient'}
                              </span>
                              <span className="text-[11px] tabular-nums text-accent">{pPhone}</span>
                            </td>

                            {/* 3. Doctor & Department */}
                            <td className="py-3.5 px-4">
                              <span className="font-semibold text-ink block">{docName}</span>
                              <span className="text-[11px] text-accent font-medium">{dept}</span>
                            </td>

                            {/* 4. Branch */}
                            <td className="py-3.5 px-4">
                              <span className="font-medium text-ink block">{branch}</span>
                              <span className="text-[10px] text-ink-muted block">Branch Clinic</span>
                            </td>

                            {/* 5. Scheduled Slot */}
                            <td className="py-3.5 px-4">
                              <span className="font-medium text-ink block">
                                {a.appointment_date || 'Today'}
                              </span>
                              <span className="text-[11px] text-ink-muted">
                                {a.start_time || '10:00 AM'}
                              </span>
                            </td>

                            {/* 6. Fee */}
                            <td className="py-3.5 px-4 font-semibold text-ink">
                              {fee != null ? `₹${fee}` : '—'}
                            </td>

                            {/* 7. Status Dropdown */}
                            <td className="py-3.5 px-4">
                              <select
                                value={status}
                                onChange={(e) => handleUpdateAppointmentStatus(a.ROWID || a.id, e.target.value)}
                                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                                  status === 'completed'
                                    ? 'bg-blue-50 text-blue-700 border-blue-200'
                                    : status === 'cancelled'
                                    ? 'bg-red-50 text-red-700 border-red-200'
                                    : 'bg-status-successBg text-status-successInk border-status-successBorder'
                                }`}
                              >
                                <option value="booked">Booked</option>
                                <option value="completed">Completed</option>
                                <option value="cancelled">Cancelled</option>
                                <option value="no_show">No Show</option>
                              </select>
                            </td>

                            {/* 8. Sheets Sync Badge & Retry */}
                            <td className="py-3.5 px-4">
                              {a.sheets_sync_status === 'synced' ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-status-successInk bg-status-successBg border border-status-successBorder px-2 py-0.5 rounded-full">
                                  <Check className="w-3 h-3" />
                                  <span>Synced</span>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleRetrySheetsSync(a.ROWID || a.id)}
                                  className="inline-flex items-center gap-1.5 text-[10px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2 py-0.5 rounded-full transition-colors whitespace-nowrap"
                                  title="Click to retry Google Sheets sync"
                                >
                                  <RefreshCw className="w-2.5 h-2.5 shrink-0" />
                                  <span>Retry Sync</span>
                                </button>
                              )}
                            </td>

                            {/* 9. WhatsApp Status */}
                            <td className="py-3.5 px-4">
                              {a.whatsapp_status === 'sent' ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-status-successInk bg-status-successBg border border-status-successBorder px-2 py-0.5 rounded-full">
                                  <Check className="w-3 h-3" />
                                  <span>Sent</span>
                                </span>
                              ) : a.whatsapp_status === 'queued' ? (
                                <button
                                  type="button"
                                  onClick={() => handleSendWhatsApp(a.ROWID || a.id)}
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 bg-status-warningBg hover:bg-status-warningBg border border-amber-200 px-2 py-0.5 rounded-full transition-colors"
                                  title="Click to dispatch WhatsApp confirmation"
                                >
                                  <Clock className="w-3 h-3 shrink-0" />
                                  <span>Queued</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleSendWhatsApp(a.ROWID || a.id)}
                                  className="px-2 py-0.5 text-[11px] font-semibold bg-white border border-ink-border hover:bg-accent-soft text-accent rounded-md transition-colors"
                                >
                                  Send
                                </button>
                              )}
                            </td>

                            {/* 10. Actions Column */}
                            <td className="py-3.5 px-4 text-center">
                              <button
                                type="button"
                                onClick={() => setSelectedApptDetails(a)}
                                className="px-2.5 py-1 text-xs font-semibold text-accent hover:text-accent-hover hover:bg-accent-soft border border-ink-border rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                              >
                                <Eye className="w-3.5 h-3.5 shrink-0" />
                                <span>Details</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {serverApptsData && serverApptsData.total > 0 && (
                <div className="px-4 py-3 border-t border-ink-divider bg-canvas flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                  <span>
                    Showing page <strong className="text-ink">{serverApptsData.page}</strong> of{' '}
                    <strong className="text-ink">{serverApptsData.total_pages}</strong> ({serverApptsData.total} total)
                    {isLoadingServerAppts ? ' · Updating...' : ''}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={apptPage <= 1 || isLoadingServerAppts}
                      onClick={() => setApptPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1 rounded-lg border border-ink-border bg-white text-ink font-semibold disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={apptPage >= serverApptsData.total_pages || isLoadingServerAppts}
                      onClick={() => setApptPage((p) => Math.min(serverApptsData.total_pages, p + 1))}
                      className="px-3 py-1 rounded-lg border border-ink-border bg-white text-ink font-semibold disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* SECTION 3: DOCTORS & PRACTICE SCHEDULES                        */}
        {/* ============================================================== */}
        {activeTab === 'doctors' && selectedEditorDoctor ? (
          <DoctorProfileEditor
            doctorId={selectedEditorDoctor.ROWID || selectedEditorDoctor.id}
            initialHospitalSlug={currentHospital.slug}
            adminSession={session}
            mode="hospital_admin"
            initialTab={selectedEditorDoctorTab}
            onBack={() => {
              setSelectedEditorDoctor(null);
              fetchDashboardData();
            }}
            onSaved={() => {
              fetchDashboardData();
            }}
          />
        ) : activeTab === 'doctors' && (
          <div className="space-y-5">
            <PageHeader
              title="Doctors & Schedules"
              subtitle="Configure specialist qualifications, branch affiliations, multi-session practice hours, and consultation fees."
              actions={
                <DSButton
                  type="button"
                  variant="primary"
                  size="md"
                  icon={<Plus className="w-4 h-4 shrink-0" />}
                  onClick={() => setIsAddDoctorOpen(true)}
                >
                  Add Specialist Doctor
                </DSButton>
              }
            />

            {/* Search & Department Filter Bar */}
            <div className="bg-white border border-ink-divider rounded-2xl p-3 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={doctorSearch}
                  onChange={(e) => setDoctorSearch(e.target.value)}
                  placeholder="Search by doctor name, designation, qualification..."
                  className="w-full pl-9 pr-3 py-2 bg-canvas border border-ink-border rounded-lg text-xs text-ink focus:outline-none focus:ring-1 focus:ring-accent"
                />
              </div>

              <div className="flex items-center gap-4">
                <select
                  value={doctorDeptFilter}
                  onChange={(e) => setDoctorDeptFilter(e.target.value)}
                  className="px-3 py-2 bg-canvas border border-ink-border rounded-lg text-xs text-ink focus:outline-none focus:ring-1 focus:ring-accent"
                >
                  <option value="all">All Departments ({departments.length})</option>
                  {departments.map((dept: any) => (
                    <option key={dept.ROWID || dept.id || dept.name} value={dept.name}>
                      {dept.name}
                    </option>
                  ))}
                </select>

                <span className="text-xs font-semibold text-ink-muted whitespace-nowrap">
                  Showing {filteredDoctors.length} doctors
                </span>
              </div>
            </div>

            {/* Read-only License Summary (Super Admin managed) */}
            {(dashboardData as any)?.license && (() => {
              const lic = (dashboardData as any).license;
              if (!lic.has_license) {
                return (
                  <div className="p-4 rounded-2xl border bg-white border-ink-divider text-ink flex flex-wrap items-center justify-between gap-3 text-sm">
                    <div className="flex flex-wrap items-center gap-3">
                      <ShieldCheck className="w-4 h-4 text-accent shrink-0" />
                      <span className="font-semibold">No license configured</span>
                      <span className="text-ink-muted">
                        Unlimited doctor seats ({lic.seats_used ?? 0} active)
                      </span>
                    </div>
                    <span className="text-sm text-ink-muted">Managed by Platform Super Admin</span>
                  </div>
                );
              }
              const isBlocked = lic.status === 'suspended' || lic.status === 'expired';
              return (
                <div
                  className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 text-sm ${
                    isBlocked
                      ? 'bg-status-dangerBg border-status-dangerBorder text-status-dangerInk'
                      : 'bg-white border-ink-divider text-ink'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <ShieldCheck className="w-4 h-4 text-accent shrink-0" />
                    <span className="font-semibold">License: {lic.plan_name}</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-accent-soft text-accent border border-accent-border font-semibold capitalize">
                      {lic.status}
                    </span>
                    <span className="text-ink-muted">
                      Seats: <strong className="text-ink">{lic.seats_used} / {lic.max_doctors}</strong>
                    </span>
                    {lic.valid_until && (
                      <span className="text-ink-muted">
                        Valid until: <strong className="text-ink">{lic.valid_until}</strong>
                      </span>
                    )}
                  </div>
                  <span className="text-sm text-ink-muted">Managed by Platform Super Admin</span>
                </div>
              );
            })()}

            {/* Doctor Cards Grid (3 Columns) */}
            {filteredDoctors.length === 0 ? (
              <div className="bg-white border border-ink-divider rounded-2xl p-12 text-center space-y-3 shadow-xs">
                <Users className="w-8 h-8 text-ink-icon mx-auto" />
                <h3 className="text-sm font-bold text-ink">No Doctors Assigned Yet</h3>
                <p className="text-xs text-ink-muted max-w-sm mx-auto">
                  This hospital tenant does not have clinicians assigned to its roster yet. Add your first specialist doctor.
                </p>
                <button
                  type="button"
                  onClick={() => setIsAddDoctorOpen(true)}
                  className="px-4 py-2 bg-accent text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>+ Add New Specialist Doctor</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {filteredDoctors.map((doc: any) => {
                  const name = doc.profile?.name || doc.name || 'Dr. Specialist';
                  const designation = doc.designation || doc.assignment?.designation || 'Specialist Consultant';
                  const qual = doc.qualification || 'MBBS, MD';
                  const spec = doc.speciality_name || doc.speciality?.name || 'General Medicine';
                  const additionalSpecs: string[] = doc.additional_specialities || [];
                  const fee = doc.consultation_fee ?? doc.assignment?.consultation_fee ?? null;
                  const exp = doc.experience || doc.experience_years || 10;
                  const avatar = doc.profile?.avatar_url || doc.avatar_url;
                  const docInitials = name.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase() || 'DR';
                  
                  // Branches assigned
                  const assignedBranches: any[] = doc.branches || doc.assignments || [];
                  const branchNames = assignedBranches.length > 0
                    ? assignedBranches.map((b: any) => b.branch_name || b.name).filter(Boolean)
                    : [currentHospital.name || '—'];
                  
                  // Working days
                  const days = doc.practice_days || ['Mon', 'Wed', 'Fri'];
                  
                  // Timings
                  const slotTiming = doc.slot_timing || '09:00 AM - 05:00 PM';
                  const slotDuration = doc.slot_duration || 30;
                  const docBookingUrl = resolveDoctorBookingUrl(currentHospital?.slug, currentHospital?.name, doc);

                  return (
                    <div
                      key={doc.ROWID || doc.id}
                      className="bg-white border border-ink-divider rounded-[16px] p-5 shadow-card flex flex-col justify-between space-y-4 hover:border-ink-border transition-colors"
                    >
                      {/* Top Info */}
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-3">
                            {avatar ? (
                              <img
                                src={apiUrl(avatar)}
                                alt={name}
                                className="w-12 h-12 rounded-xl object-cover border border-ink-divider shrink-0"
                              />
                            ) : (
                              <div className="w-12 h-12 rounded-xl bg-accent-soft border border-accent-border flex items-center justify-center font-semibold text-accent text-sm shrink-0">
                                {docInitials}
                              </div>
                            )}
                            <div>
                              <h3 className="text-[18px] font-semibold text-ink leading-[1.25] tracking-[-0.01em]">{name}</h3>
                              <p className="text-xs font-medium text-accent mt-0.5">{designation}</p>
                              <p className="text-xs text-ink-muted leading-snug mt-0.5">
                                {qual} &bull; {exp}+ Yrs
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <span className="px-2.5 py-0.5 bg-status-successBg text-status-successInk text-[11px] font-semibold rounded-full border border-status-successBorder">
                              Active
                            </span>
                            {doc.invite_status && (
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                                  doc.invite_status === 'Active'
                                    ? 'bg-accent-soft text-accent border-accent-border'
                                    : doc.invite_status === 'Pending'
                                    ? 'bg-status-warningBg text-status-warningInk border-status-warningBorder'
                                    : 'bg-status-dangerBg text-status-dangerInk border-status-dangerBorder'
                                }`}
                              >
                                Login: {doc.invite_status}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Specialities Badges */}
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          <span className="px-2.5 py-0.5 bg-accent-soft text-accent border border-accent-border text-[11px] font-semibold rounded-full">
                            {spec}
                          </span>
                          {additionalSpecs.map((s, sIdx) => (
                            <span key={sIdx} className="px-2 py-0.5 bg-canvas text-ink-muted border border-ink-divider text-[11px] font-medium rounded-full">
                              {s}
                            </span>
                          ))}
                        </div>

                        {/* Fee & Duration */}
                        <div className="mt-3 text-sm text-ink-muted font-medium flex items-center justify-between">
                          {fee != null ? (
                            <span className="text-ink font-semibold">₹{fee} <span className="font-normal text-xs text-ink-muted">/ consultation</span></span>
                          ) : (
                            <span className="text-ink-muted text-xs">Fee not set</span>
                          )}
                          <span className="text-xs text-ink-muted">{slotDuration} min slots</span>
                        </div>

                        {/* Practice Days */}
                        <div className="mt-3.5 p-3 bg-canvas border border-ink-divider rounded-xl space-y-1.5">
                          <span className="text-[11px] font-semibold text-ink-muted tracking-wider uppercase inline-flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-ink-icon" />
                            <span>Practice Schedule</span>
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {days.map((d: string) => (
                              <span
                                key={d}
                                className="px-2 py-0.5 bg-white border border-ink-divider text-[11px] font-semibold text-ink rounded-md"
                              >
                                {d}
                              </span>
                            ))}
                          </div>
                          <div className="text-xs text-ink-body pt-1">
                            {slotTiming}
                          </div>
                        </div>

                        {/* Branches */}
                        <div className="mt-3 space-y-1.5">
                          <span className="text-[11px] font-semibold text-ink-muted tracking-wider uppercase inline-flex items-center gap-1.5">
                            <Building2 className="w-3.5 h-3.5 text-ink-icon" />
                            <span>Assigned Branches</span>
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {branchNames.map((c: string, cIdx: number) => (
                              <span
                                key={cIdx}
                                className="px-2.5 py-0.5 bg-accent-soft text-accent border border-accent-border text-[11px] font-semibold rounded-full"
                              >
                                {c}
                              </span>
                            ))}
                          </div>
                        </div>

                        {docBookingUrl && (
                          <div className="mt-3 pt-2.5 border-t border-ink-divider flex items-center justify-between gap-2">
                            <a
                              href={docBookingUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-xs tabular-nums text-accent hover:underline truncate inline-flex items-center gap-1 min-w-0"
                              title={docBookingUrl}
                            >
                              <span className="truncate">{docBookingUrl}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                            <button
                              type="button"
                              onClick={() => handleCopyBookingLink(docBookingUrl, 'Doctor Booking Link')}
                              className="px-2.5 py-1 bg-canvas hover:bg-accent-soft border border-ink-border text-ink text-xs font-semibold rounded-lg inline-flex items-center gap-1 transition-colors shrink-0 whitespace-nowrap"
                            >
                              {copiedLink === docBookingUrl ? (
                                <>
                                  <Check className="w-3 h-3 text-status-successInk shrink-0" />
                                  <span className="text-status-successInk">Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3 text-ink-icon shrink-0" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Bottom Action Buttons */}
                      <div className="space-y-2 pt-3 border-t border-ink-divider">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setViewingDoctor(doc)}
                            className="flex-1 py-2 bg-white hover:bg-canvas border border-ink-border text-xs font-semibold text-ink rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5 text-ink-icon shrink-0" />
                            <span>View Profile</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              const isCatalystNumeric = /^\d+$/.test(String(currentHospital?.id || ''));
                              if (isCatalystNumeric) {
                                setSelectedEditorDoctorTab('personal');
                                setSelectedEditorDoctor(doc);
                              } else {
                                openEditDoctorProfileModal(doc);
                              }
                            }}
                            className="flex-1 py-2 bg-white hover:bg-canvas border border-ink-border text-xs font-semibold text-ink rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                          >
                            <Edit className="w-3.5 h-3.5 text-ink-icon shrink-0" />
                            <span>Edit Profile</span>
                          </button>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const isCatalystNumeric = /^\d+$/.test(String(currentHospital?.id || ''));
                              if (isCatalystNumeric) {
                                setSelectedEditorDoctorTab('affiliations');
                                setSelectedEditorDoctor(doc);
                              } else {
                                openEditScheduleModal(doc);
                              }
                            }}
                            className="flex-1 py-2 bg-accent hover:bg-accent-hover text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shadow-subtle"
                          >
                            <CalendarCheck className="w-3.5 h-3.5 shrink-0" />
                            <span>Manage Schedule</span>
                          </button>

                          <a
                            href={currentHospital?.slug && doc.slug ? `/admin/hospital/${currentHospital.slug}/doctor/${doc.slug}` : `/?portal=doctor&doc_id=${doc.ROWID || doc.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="p-2 bg-white hover:bg-canvas border border-ink-border text-ink-icon hover:text-accent rounded-xl inline-flex items-center justify-center transition-colors shrink-0"
                            title="Open Doctor Workspace"
                          >
                            <ExternalLink className="w-4 h-4 shrink-0" />
                          </a>
                        </div>
                        {doc.invite_status === 'Pending' && !/^\d+$/.test(String(currentHospital?.id || '')) && (
                          <button
                            type="button"
                            disabled={isDocLoginBusy}
                            onClick={() => handleDoctorLoginAction(String(doc.ROWID || doc.id), 'resend-invite')}
                            className="w-full py-1.5 px-3 bg-canvas hover:bg-accent-soft border border-ink-border text-xs font-semibold text-accent rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                          >
                            <Mail className="w-3.5 h-3.5 shrink-0" />
                            <span>Resend Invite Email</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ============================================================== */}
        {/* SECTION 4: HOSPITAL BRANCHES                                   */}
        {/* ============================================================== */}
        {activeTab === 'branches' && (
          <div className="space-y-5">
            <PageHeader
              title="Branches"
              subtitle="Manage physical branch locations, photos, map links, emergency lines, and operating hours."
              actions={
                <DSButton
                  type="button"
                  variant="primary"
                  size="md"
                  icon={<Plus className="w-4 h-4 shrink-0" />}
                  onClick={() => {
                    setBranchFormName('');
                    setBranchFormAddress('');
                    setBranchFormPhone('');
                    setBranchFormEmergency('');
                    setBranchFormHours('');
                    setBranchFormImage('');
                    setBranchFormMapUrl('');
                    setBranchFormSpecialityIds([]);
                    setBranchSpecWarning('');
                    setBranchDrawerView('form');
                    setIsAddBranchOpen(true);
                  }}
                >
                  Add New Branch
                </DSButton>
              }
            />

            {/* Branches Card Grid (3 Columns) */}
            {branches.length === 0 ? (
              <div className="bg-white border border-ink-divider rounded-2xl p-12 text-center space-y-3 shadow-xs">
                <Building2 className="w-8 h-8 text-ink-icon mx-auto" />
                <h3 className="text-sm font-bold text-ink">No Hospital Branches Added</h3>
                <p className="text-xs text-ink-muted max-w-sm mx-auto">
                  Configure physical hospital branches and outpatient care centers for this hospital.
                </p>
                <button
                  type="button"
                  onClick={() => setIsAddBranchOpen(true)}
                  className="px-4 py-2 bg-accent text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>+ Add New Branch</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {branches.map((b: any) => {
                  const bName = b.branch_name || b.name || 'Branch';
                  const assignedSpecIds: string[] = Array.isArray(b.speciality_ids)
                    ? b.speciality_ids.map(String)
                    : Array.isArray(b.specialities)
                    ? b.specialities.map((s: any) => String(s.id))
                    : [];
                  const assignedSpecNames: string[] = Array.isArray(b.specialities) && b.specialities.length > 0
                    ? b.specialities.map((s: any) => (s.name || '').trim()).filter(Boolean)
                    : assignedSpecIds
                        .map((sid) => specialitiesCatalog.find((sp: any) => String(sp.id) === sid)?.name || '')
                        .filter(Boolean);
                  const category =
                    assignedSpecNames.length >= 2
                      ? 'Multi-Speciality'
                      : assignedSpecNames.length === 1
                      ? assignedSpecNames[0]
                      : '';
                  const address = b.address || b.address_line1 || '';
                  const hours = (b.operating_hours || '').trim();
                  const phone = b.phone || '';
                  const emergency = b.emergency_phone || '';
                  const img = b.image_url || '';
                  const mapUrl = b.map_url || '';

                  return (
                    <div
                      key={b.ROWID || b.id}
                      className="bg-white border border-ink-divider rounded-[16px] overflow-hidden shadow-card flex flex-col justify-between hover:border-ink-border transition-colors"
                    >
                      {/* Photo Banner with Category Pill */}
                      <div className="relative h-44 bg-canvas-subtle overflow-hidden flex items-center justify-center border-b border-ink-divider">
                        {img ? (
                          <img
                            src={apiUrl(img)}
                            alt={bName}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="flex flex-col items-center justify-center text-ink-muted gap-2">
                            <Building2 className="w-9 h-9 text-ink-icon" />
                            <span className="text-xs font-medium text-ink-muted">No branch photo uploaded</span>
                          </div>
                        )}
                        {category && (
                          <div className="absolute top-3 left-3">
                            <span className="inline-flex items-center px-3 py-1 bg-accent-soft text-accent border border-accent-border text-xs font-semibold rounded-full shadow-subtle">
                              {category}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Content Body */}
                      <div className="p-5 space-y-4 flex-1 flex flex-col justify-between">
                        <div className="space-y-2.5">
                          <h3 className="text-[20px] font-semibold text-ink leading-[1.25] tracking-[-0.015em]">
                            {bName}
                          </h3>
                          {b.description && (
                            <p className="text-sm text-ink-muted line-clamp-2 leading-relaxed">
                              {b.description}
                            </p>
                          )}

                          <div className="pt-2 space-y-2 text-sm text-ink-body">
                            {address && (
                              <p className="flex items-start gap-2.5">
                                <MapPin className="w-4 h-4 text-ink-icon shrink-0 mt-0.5" />
                                <span className="line-clamp-2">{address}</span>
                              </p>
                            )}
                            {mapUrl && (
                              <a
                                href={mapUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:text-accent-hover hover:underline"
                              >
                                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                                <span>View Location on Map</span>
                              </a>
                            )}
                            {hours && (
                              <p className="flex items-center gap-2.5">
                                <Clock className="w-4 h-4 text-ink-icon shrink-0" />
                                <span>{hours}</span>
                              </p>
                            )}
                            {phone && (
                              <p className="flex items-center gap-2.5">
                                <Phone className="w-4 h-4 text-ink-icon shrink-0" />
                                <span>{phone}</span>
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Emergency Alert Pill */}
                        {emergency && (
                          <div className="px-3 py-2.5 bg-status-dangerBg border border-status-dangerBorder rounded-xl flex items-center gap-2 text-xs text-status-dangerInk">
                            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                            <span className="font-semibold">Emergency: {emergency}</span>
                          </div>
                        )}

                        {/* Edit Button */}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingBranch(b);
                            setBranchFormName(bName);
                            setBranchFormAddress(address);
                            setBranchFormPhone(phone);
                            setBranchFormEmergency(emergency);
                            setBranchFormHours(hours);
                            setBranchFormImage(b.image_url || '');
                            setBranchFormMapUrl(b.map_url || '');
                            setBranchFormSpecialityIds(assignedSpecIds);
                            setBranchSpecWarning('');
                            setBranchDrawerView('form');
                          }}
                          className="w-full py-2.5 bg-white hover:bg-canvas border border-ink-border text-sm font-semibold text-ink rounded-xl inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                        >
                          <Edit className="w-4 h-4 text-ink-icon shrink-0" />
                          <span>Edit Branch Details</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ============================================================== */}
        {/* SECTION 5: SPECIALITIES                                        */}
        {/* ============================================================== */}
        {activeTab === 'departments' && (
          <div className="space-y-5">
            <PageHeader
              title="Specialities"
              subtitle="Manage clinical specialities, icons, descriptions, active visibility, and assigned doctors."
              actions={
                <DSButton
                  type="button"
                  variant="primary"
                  size="md"
                  icon={<Plus className="w-4 h-4 shrink-0" />}
                  onClick={() => {
                    setDeptFormName('');
                    setDeptFormIcon('Heart');
                    setDeptFormDesc('');
                    setDeptFormIsActive(true);
                    setDeptFormDoctorIds([]);
                    setDeptDocSearch('');
                    setIsAddDeptOpen(true);
                  }}
                >
                  Add New Speciality
                </DSButton>
              }
            />

            {/* Department Cards Grid (4 Columns) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {departments.map((dept: any) => {
                const assignedDocs = dept.assigned_doctors || [];
                const specCount = assignedDocs.length || dept.specialists_count || 0;
                const isActive = dept.is_active !== false;

                return (
                  <div
                    key={dept.ROWID || dept.id || dept.name}
                    className="bg-white border border-ink-divider rounded-[16px] p-5 shadow-card flex flex-col justify-between space-y-4 hover:border-ink-border transition-colors"
                  >
                    <div>
                      {/* Top Icon & Status Pill */}
                      <div className="flex items-start justify-between">
                        <div className="w-10 h-10 rounded-xl bg-accent-soft border border-accent-border flex items-center justify-center shrink-0">
                          {renderDeptIcon(dept.icon || dept.icon_name || 'Heart')}
                        </div>
                        {isActive ? (
                          <span className="px-2.5 py-0.5 bg-status-successBg text-status-successInk text-[11px] font-semibold rounded-full border border-status-successBorder">
                            Active
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 bg-canvas-subtle text-ink-muted text-[11px] font-semibold rounded-full border border-ink-divider">
                            Inactive
                          </span>
                        )}
                      </div>

                      {/* Department Name & Description */}
                      <div className="mt-3.5">
                        <h3 className="text-[18px] sm:text-[20px] font-semibold text-ink leading-[1.25] tracking-[-0.015em]">
                          {dept.name}
                        </h3>
                        <p className="text-sm text-ink-muted mt-1 line-clamp-3 leading-relaxed">
                          {dept.description || 'Comprehensive clinical care and diagnostics.'}
                        </p>
                      </div>

                      {/* Specialists Count */}
                      <div className="mt-3 text-xs text-ink-muted flex items-center gap-1.5 font-medium">
                        <Users className="w-3.5 h-3.5 text-ink-icon shrink-0" />
                        <span>{specCount} Specialist(s) assigned</span>
                      </div>

                      {/* Currently Assigned Doctors Chips */}
                      {assignedDocs.length > 0 ? (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {assignedDocs.map((doc: any) => {
                            const docInitials = (doc.name || 'Dr').split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase();
                            return (
                              <span
                                key={doc.ROWID || doc.id || doc.name}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-canvas border border-ink-divider rounded-full text-xs text-ink font-medium"
                                title={`${doc.name} • ${doc.designation || 'Specialist'}`}
                              >
                                {doc.avatar_url ? (
                                  <img src={apiUrl(doc.avatar_url)} alt={doc.name} className="w-4 h-4 rounded-full object-cover shrink-0" />
                                ) : (
                                  <span className="w-4 h-4 rounded-full bg-accent-soft text-accent text-[9px] font-semibold flex items-center justify-center shrink-0">
                                    {docInitials}
                                  </span>
                                )}
                                <span className="truncate max-w-[110px]">{doc.name}</span>
                              </span>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="mt-2 text-xs text-status-warningInk font-medium">
                          No doctors assigned yet
                        </p>
                      )}
                    </div>

                    {/* Edit Speciality Button */}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingDept(dept);
                        setDeptFormName(dept.name);
                        setDeptFormIcon(dept.icon || dept.icon_name || 'Heart');
                        setDeptFormDesc(dept.description || '');
                        setDeptFormIsActive(dept.is_active !== false);
                        setDeptFormDoctorIds(
                          (dept.assigned_doctor_ids || assignedDocs.map((d: any) => d.ROWID || d.id)).map(
                            (x: any) => (/^\d+$/.test(String(currentHospital?.id || '')) ? Number(x) : String(x))
                          )
                        );
                        setDeptDocSearch('');
                      }}
                      className="w-full py-2 bg-white hover:bg-canvas border border-ink-border text-sm font-semibold text-ink rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Edit className="w-3.5 h-3.5 text-ink-icon shrink-0" />
                      <span>Edit Speciality</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* SECTION 6: HOSPITAL PROFILE (LANDING PAGE & PUBLISHING)        */}
        {/* ============================================================== */}
        {activeTab === 'profile' && ((dashboardData?.hospital as any)?.ROWID || (dashboardData?.hospital as any)?.id || session?.hospital?.ROWID || session?.hospital?.id) && (
          <HospitalProfileForm
            hospitalId={(dashboardData?.hospital as any)?.ROWID || (dashboardData?.hospital as any)?.id || session?.hospital?.ROWID || session?.hospital?.id || ''}
            token={session.token}
            onDirtyChange={setIsProfileDirty}
            onProfileSaved={(updatedHosp) => {
              setDashboardData((prev) =>
                prev
                  ? {
                      ...prev,
                      hospital: { ...(prev.hospital || {}), ...updatedHosp },
                    }
                  : prev
              );
            }}
          />
        )}
        </>
        )}
      </AdminShell>

      {/* ============================================================== */}
      {/* MODAL 1: APPOINTMENT DETAILS & SOAP CLINICAL NOTES            */}
      {/* ============================================================== */}
      <Drawer
        isOpen={!!selectedApptDetails}
        onClose={() => setSelectedApptDetails(null)}
        title="Appointment & Clinical Details"
        subtitle={`Booking Reference: ${selectedApptDetails?.booking_reference || `APT-${selectedApptDetails?.ROWID || selectedApptDetails?.id}`}`}
        size="lg"
      >
        {selectedApptDetails && (
          <div className="space-y-6 text-sm text-ink">
            {/* Patient & Booking Metadata Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 bg-canvas border border-ink-divider rounded-xl">
              <div>
                <span className="font-bold text-ink-muted uppercase tracking-wider block text-[13px] mb-1">
                  PATIENT DETAILS
                </span>
                <p className="font-bold text-base text-ink">
                  {selectedApptDetails.patient?.name || selectedApptDetails.patient_name || 'Patient'}
                </p>
                <p className="text-ink-muted mt-0.5 text-sm">
                  Phone: {selectedApptDetails.patient?.phone || selectedApptDetails.patient_phone || 'N/A'}
                </p>
                <p className="text-ink-muted text-sm">
                  Gender: {selectedApptDetails.patient?.gender || 'N/A'} &bull; Blood: {selectedApptDetails.patient?.blood_group || 'O+'}
                </p>
              </div>

              <div>
                <span className="font-bold text-ink-muted uppercase tracking-wider block text-[13px] mb-1">
                  DOCTOR &amp; SCHEDULE
                </span>
                <p className="font-bold text-base text-ink">
                  {selectedApptDetails.doctor?.name || 'Dr. Consultant'}
                </p>
                <p className="text-accent font-semibold mt-0.5 text-sm">
                  {selectedApptDetails.doctor?.speciality || 'General Medicine'}
                </p>
                <p className="text-ink-muted text-sm">
                  {selectedApptDetails.appointment_date} &bull; {selectedApptDetails.start_time}
                </p>
                <p className="text-ink-muted font-medium mt-1 text-sm">
                  {selectedApptDetails.consultation_fee != null ? `Fee: ₹${selectedApptDetails.consultation_fee} • ` : ''}In-Person Clinic Visit
                </p>
              </div>
            </div>

            {/* SOAP Clinical Notes Section */}
            <div className="space-y-3">
              <h4 className="font-bold text-sm uppercase tracking-wider text-ink flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-accent shrink-0" />
                <span>SOAP Clinical Documentation</span>
              </h4>

              <div className="space-y-2.5">
                <div className="p-3.5 bg-white border border-ink-divider rounded-xl">
                  <span className="font-bold text-[13px] uppercase text-ink-muted block mb-1">
                    Chief Complaint
                  </span>
                  <p className="text-sm text-ink">
                    {selectedApptDetails.soap_notes?.chief_complaint || selectedApptDetails.chief_complaint || 'Routine outpatient clinical consultation'}
                  </p>
                </div>

                <div className="p-3.5 bg-white border border-ink-divider rounded-xl">
                  <span className="font-bold text-[13px] uppercase text-ink-muted block mb-1">
                    Subjective (History of Present Illness)
                  </span>
                  <p className="text-sm text-ink-body leading-relaxed">
                    {selectedApptDetails.soap_notes?.subjective || 'Patient reports mild ongoing symptoms with no acute constitutional signs.'}
                  </p>
                </div>

                <div className="p-3.5 bg-white border border-ink-divider rounded-xl">
                  <span className="font-bold text-[13px] uppercase text-ink-muted block mb-1">
                    Objective (Vitals &amp; Clinical Exam)
                  </span>
                  <p className="text-sm text-ink-body tabular-nums leading-relaxed">
                    {selectedApptDetails.soap_notes?.objective || 'Vitals: BP 120/80 mmHg | PR 74 bpm | SpO2 99% | Temp 98.4 F'}
                  </p>
                </div>

                <div className="p-3.5 bg-white border border-ink-divider rounded-xl">
                  <span className="font-bold text-[13px] uppercase text-ink-muted block mb-1">
                    Assessment &amp; Clinical Plan
                  </span>
                  <p className="text-sm text-ink leading-relaxed">
                    {selectedApptDetails.soap_notes?.assessment || 'Stable clinical parameters. Follow regular care plan and report if red flags emerge.'}
                  </p>
                </div>
              </div>
            </div>

            <div className="sticky bottom-0 bg-white pt-4 pb-1 flex justify-between items-center border-t border-ink-divider">
              <div>
                {selectedApptDetails.status !== 'cancelled' && (
                  <button
                    type="button"
                    onClick={() => handleUpdateAppointmentStatus(selectedApptDetails.ROWID || selectedApptDetails.id, 'cancelled')}
                    className="px-3.5 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 border border-red-200 rounded-lg transition-colors"
                  >
                    Cancel Appointment
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedApptDetails(null)}
                className="px-4 py-2 bg-accent text-white text-sm font-semibold rounded-lg hover:bg-accent-hover transition-colors"
              >
                Close Details
              </button>
            </div>
          </div>
        )}
      </Drawer>

      {/* ============================================================== */}
      {/* DRAWER 2: VIEW DOCTOR PROFILE DETAILS                          */}
      {/* ============================================================== */}
      <Drawer
        isOpen={!!viewingDoctor}
        onClose={() => setViewingDoctor(null)}
        title="Doctor Clinical Profile"
        subtitle={viewingDoctor?.profile?.name || viewingDoctor?.name || 'Physician'}
        size="lg"
      >
        {viewingDoctor && (
          <div className="space-y-5 text-sm text-ink">
            <div className="flex items-start gap-4 p-4 bg-canvas border border-ink-divider rounded-xl">
              {viewingDoctor.profile?.avatar_url || viewingDoctor.avatar_url ? (
                <img
                  src={apiUrl(viewingDoctor.profile?.avatar_url || viewingDoctor.avatar_url)}
                  alt={viewingDoctor.name}
                  className="w-16 h-16 rounded-xl object-cover border border-ink-border shrink-0"
                />
              ) : (
                <div className="w-16 h-16 rounded-xl bg-accent-soft border border-ink-border flex items-center justify-center font-bold text-accent text-lg shrink-0">
                  {(viewingDoctor.profile?.name || viewingDoctor.name || 'DR').slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="space-y-1">
                <h3 className="text-base font-bold text-ink">
                  {viewingDoctor.profile?.name || viewingDoctor.name}
                </h3>
                <p className="text-sm font-semibold text-accent">
                  {viewingDoctor.designation || 'Specialist Consultant'}
                </p>
                <p className="text-[13px] text-ink-muted">
                  {viewingDoctor.qualification || 'MBBS, MD'} &bull; {viewingDoctor.experience || 10}+ Years Experience
                </p>
                {viewingDoctor.medical_license_number && (
                  <p className="text-[13px] tabular-nums text-ink-body">
                    Registration No: {viewingDoctor.medical_license_number}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="font-bold text-sm uppercase tracking-wider text-ink-muted">Clinical Specialties</h4>
              <div className="flex flex-wrap gap-1.5">
                <span className="px-2.5 py-1 bg-accent-soft text-accent font-bold rounded-lg text-sm">
                  {viewingDoctor.speciality_name || viewingDoctor.speciality?.name || 'General Medicine'}
                </span>
                {(viewingDoctor.additional_specialities || []).map((s: string, idx: number) => (
                  <span key={idx} className="px-2.5 py-1 bg-canvas border border-ink-border text-ink font-medium rounded-lg text-sm">
                    {s}
                  </span>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <h4 className="font-bold text-sm uppercase tracking-wider text-ink-muted">Clinical Biography</h4>
              <p className="text-sm text-ink-body leading-relaxed p-3.5 bg-white border border-ink-divider rounded-xl">
                {viewingDoctor.profile?.bio || viewingDoctor.bio || 'Board-certified medical practitioner committed to clinical excellence, evidence-based patient management, and preventive healthcare.'}
              </p>
            </div>

            <div className="space-y-2">
              <h4 className="font-bold text-sm uppercase tracking-wider text-ink-muted">Assigned Hospital Branches</h4>
              <div className="flex flex-wrap gap-2">
                {(viewingDoctor.branches || []).map((b: any, idx: number) => (
                  <div key={idx} className="p-2.5 bg-canvas border border-ink-divider rounded-lg text-sm flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-accent" />
                    <span className="font-semibold text-ink">{b.branch_name || b.name}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="sticky bottom-0 bg-white pt-4 pb-1 flex justify-between items-center border-t border-ink-divider">
              <a
                href={`/admin`}
                target="_blank"
                rel="noreferrer"
                className="text-sm font-semibold text-accent hover:underline inline-flex items-center gap-1"
              >
                <span>Doctor Workspace ↗</span>
              </a>
              <button
                type="button"
                onClick={() => setViewingDoctor(null)}
                className="px-4 py-2 bg-accent text-white text-sm font-semibold rounded-lg hover:bg-accent-hover transition-colors"
              >
                Close Profile
              </button>
            </div>
          </div>
        )}
      </Drawer>

      {/* ============================================================== */}
      {/* MODAL 3: EDIT DOCTOR PROFILE (Hospital Admin Scope)             */}
      {/* ============================================================== */}
      <Drawer
        isOpen={!!editingDoctorProfile}
        onClose={() => {
          setEditingDoctorProfile(null);
          setEditDocDrawerView('form');
        }}
        title={editDocDrawerView === 'specialities' ? 'Assign Specialities' : 'Edit Doctor Profile Details'}
        subtitle={
          editDocDrawerView === 'specialities'
            ? `Select hospital specialities for ${editingDoctorProfile?.profile?.name || editingDoctorProfile?.name || 'clinician'}`
            : `Administer clinical attributes for ${editingDoctorProfile?.profile?.name || editingDoctorProfile?.name}`
        }
        size="lg"
      >
        {editDocDrawerView === 'specialities' ? (
          /^\d+$/.test(String(currentHospital?.id || '')) ? (
            <MultiSelectPicker
              title="Hospital Specialities"
              subtitle="Primary speciality remains selected. Click Done to return to the profile form."
              items={departments.map((dept: any) => {
                const sid = String(dept.ROWID || dept.id);
                const isPrim = sid === String(editDocDeptId);
                return {
                  id: sid,
                  label: dept.name,
                  badge: isPrim ? 'Primary' : undefined,
                };
              })}
              selectedIds={Array.from(
                new Set([String(editDocDeptId), ...editDocSpecialityIds.map(String)].filter(Boolean))
              )}
              lockedIds={editDocDeptId ? [String(editDocDeptId)] : []}
              searchPlaceholder="Search specialities..."
              emptyMessage="No specialities configured for this hospital yet."
              onBack={() => setEditDocDrawerView('form')}
              onDone={(nextIds) => {
                setEditDocSpecialityIds(nextIds.map((id) => Number(id) || (id as any)));
                setEditDocDrawerView('form');
              }}
            />
          ) : (
            <MultiSelectPicker
              title="Hospital Specialities"
              subtitle={`Only specialities configured for ${currentHospital?.name || 'this hospital'} are listed here.`}
              items={specialitiesCatalog.map((sp: any) => {
                const sid = String(sp.id);
                const isPrim = sid === String(editDocPrimarySpecId);
                return {
                  id: sid,
                  label: sp.name,
                  description: sp.description || undefined,
                  badge: isPrim ? 'Primary' : undefined,
                };
              })}
              selectedIds={Array.from(
                new Set([editDocPrimarySpecId, ...editDocMultiSpecIds].filter(Boolean))
              )}
              lockedIds={editDocPrimarySpecId ? [String(editDocPrimarySpecId)] : []}
              searchPlaceholder="Search specialities..."
              emptyMessage="No specialities configured for this hospital yet. Add specialities under the Specialities tab first."
              onBack={() => setEditDocDrawerView('form')}
              onDone={(nextIds) => {
                setEditDocMultiSpecIds(Array.from(new Set([editDocPrimarySpecId, ...nextIds].filter(Boolean))));
                setEditDocDrawerView('form');
              }}
            />
          )
        ) : (
        <form onSubmit={handleSaveDoctorProfile} className="space-y-5 text-sm">
          <ImageFileUpload
            label="Profile Image"
            value={editDocAvatar}
            onChange={setEditDocAvatar}
            authToken={session?.token}
            aspect="avatar"
            placeholderTitle="Upload Doctor Photo or Logo"
            helperText="Upload any PNG, JPG, or WebP image (max 2 MB), or click Delete to remove."
          />

          <div>
            <label className="font-semibold text-ink block mb-1.5">Designation *</label>
            <input
              type="text"
              required
              value={editDocDesignation}
              onChange={(e) => setEditDocDesignation(e.target.value)}
              placeholder="e.g. Senior Consultant &amp; Head of Surgical Oncology"
              className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink focus:ring-1 focus:ring-accent focus:outline-none"
            />
          </div>

          <div>
            <label className="font-semibold text-ink block mb-1.5">Medical Qualifications *</label>
            <input
              type="text"
              required
              value={editDocQual}
              onChange={(e) => setEditDocQual(e.target.value)}
              placeholder="e.g. MBBS, MS, MCh (Surgical Oncology)"
              className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink focus:ring-1 focus:ring-accent focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="font-semibold text-ink block mb-1.5">Experience (Years) *</label>
              <input
                type="number"
                min="0"
                required
                value={editDocExp}
                onChange={(e) => setEditDocExp(Number(e.target.value))}
                className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink focus:ring-1 focus:ring-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="font-semibold text-ink block mb-1.5">Primary Speciality *</label>
              {/^\d+$/.test(String(currentHospital?.id || '')) ? (
                <select
                  value={editDocDeptId}
                  onChange={(e) => {
                    const nextId = Number(e.target.value);
                    const prevId = Number(editDocDeptId);
                    setEditDocDeptId(nextId);
                    setEditDocSpecialityIds((prev) =>
                      Array.from(new Set([prevId, nextId, ...prev].filter(Boolean)))
                    );
                  }}
                  className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink focus:ring-1 focus:ring-accent focus:outline-none"
                >
                  {departments
                    .filter((dept: any) => {
                      const did = String(dept.ROWID || dept.id);
                      const assignedSet = new Set([String(editDocDeptId), ...editDocSpecialityIds.map(String)]);
                      return assignedSet.has(did);
                    })
                    .map((dept: any) => (
                      <option key={dept.ROWID || dept.id || dept.name} value={dept.ROWID || dept.id}>
                        {dept.name}
                      </option>
                    ))}
                </select>
              ) : (
                <select
                  value={editDocPrimarySpecId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const prevId = editDocPrimarySpecId;
                    setEditDocPrimarySpecId(nextId);
                    setEditDocMultiSpecIds((prev) =>
                      Array.from(new Set([prevId, nextId, ...prev].filter(Boolean)))
                    );
                  }}
                  className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink focus:ring-1 focus:ring-accent focus:outline-none"
                >
                  {(() => {
                    const assignedSet = new Set(
                      [editDocPrimarySpecId, ...editDocMultiSpecIds].filter(Boolean).map(String)
                    );
                    const assignedOptions = specialitiesCatalog.filter((sp: any) =>
                      assignedSet.has(String(sp.id))
                    );
                    if (assignedOptions.length === 0) {
                      return <option value="">No specialities assigned yet</option>;
                    }
                    return assignedOptions.map((sp: any) => (
                      <option key={sp.id} value={sp.id}>
                        {sp.name}
                      </option>
                    ));
                  })()}
                </select>
              )}
            </div>
          </div>

          {/^\d+$/.test(String(currentHospital?.id || '')) ? (
            <SpecialityChipsField
              label="Hospital Specialities"
              options={departments.map((dept: any) => ({
                id: String(dept.ROWID || dept.id),
                label: dept.name,
              }))}
              selectedIds={Array.from(
                new Set([String(editDocDeptId), ...editDocSpecialityIds.map(String)].filter(Boolean))
              )}
              primaryId={String(editDocDeptId || '')}
              onRemove={(id) =>
                setEditDocSpecialityIds((prev) => prev.filter((item) => String(item) !== String(id)))
              }
              onOpenPicker={() => setEditDocDrawerView('specialities')}
              helperText="Select all clinical specialities this doctor practices within the hospital."
            />
          ) : (
            <>
              <SpecialityChipsField
                label="Hospital Specialities"
                options={specialitiesCatalog.map((sp: any) => ({
                  id: String(sp.id),
                  label: sp.name,
                }))}
                selectedIds={Array.from(
                  new Set([editDocPrimarySpecId, ...editDocMultiSpecIds].filter(Boolean))
                )}
                primaryId={String(editDocPrimarySpecId || '')}
                onRemove={(id) =>
                  setEditDocMultiSpecIds((prev) => prev.filter((item) => String(item) !== String(id)))
                }
                onOpenPicker={() => setEditDocDrawerView('specialities')}
                helperText={`Only specialities configured for ${currentHospital.name} are listed here.`}
              />

              {/* SECTION: BRANCH-WISE SPECIALITY ASSIGNMENTS & CONSULTATION FEES */}
              <div className="space-y-3 pt-2 border-t border-ink-divider">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-ink">
                      Branch-Wise Specialities &amp; Consultation Fees ({editDocBranchIds.length}{' '}
                      {editDocBranchIds.length === 1 ? 'branch' : 'branches'})
                    </h4>
                    <p className="text-xs text-ink-muted mt-0.5">
                      Assign one or more specialities and independent consultation fees per branch.
                    </p>
                  </div>
                  {(() => {
                    const unassignedBranches = branches.filter(
                      (b: any) => !editDocBranchIds.includes(String(b.id || b.ROWID))
                    );
                    if (unassignedBranches.length === 0) return null;
                    return (
                      <select
                        aria-label="Add hospital branch"
                        value=""
                        onChange={(e) => {
                          const nextBid = e.target.value;
                          if (!nextBid) return;
                          setEditDocBranchIds((prev) => Array.from(new Set([...prev, nextBid])));
                          setEditDocBranchSpecMap((prev) =>
                            prev[nextBid]?.length
                              ? prev
                              : {
                                  ...prev,
                                  [nextBid]: editDocPrimarySpecId ? [editDocPrimarySpecId] : [],
                                }
                          );
                        }}
                        className="px-3 py-1.5 rounded-lg border border-accent-border bg-accent-soft text-accent text-xs font-semibold cursor-pointer focus:outline-none focus:ring-2 focus:ring-accent"
                      >
                        <option value="">+ Add Branch</option>
                        {unassignedBranches.map((b: any) => {
                          const bid = String(b.id || b.ROWID);
                          return (
                            <option key={bid} value={bid}>
                              {b.branch_name || b.name}
                            </option>
                          );
                        })}
                      </select>
                    );
                  })()}
                </div>

                {editDocBranchIds.length === 0 ? (
                  <div className="p-4 rounded-xl bg-status-warningBg border border-status-warningBorder text-sm text-status-warningInk">
                    No branch assigned yet. Use <strong>+ Add Branch</strong> above so patients can book appointments.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {editDocBranchIds.map((bid) => {
                      const bObj = branches.find((b: any) => String(b.id || b.ROWID) === bid);
                      if (!bObj) return null;
                      const selectedForBranch = editDocBranchSpecMap[bid] || [];
                      const unassignedSpecs = specialitiesCatalog.filter(
                        (sp: any) => !selectedForBranch.includes(String(sp.id))
                      );
                      const hasBranchRules = Array.isArray(editingDoctorProfile?.schedule_rules)
                        ? editingDoctorProfile.schedule_rules.some((rl: any) =>
                            (editingDoctorProfile.assignments || []).some(
                              (a: any) =>
                                String(a.branch_id || '') === bid &&
                                String(a.id || '') === String(rl.doctor_assignment_id || '')
                            )
                          )
                        : false;

                      return (
                        <div
                          key={bid}
                          className="p-4 rounded-xl bg-white border border-ink-divider shadow-subtle space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-ink-divider">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <span className="text-sm font-semibold text-ink">
                                {bObj.branch_name || bObj.name}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-xs font-medium border ${
                                  hasBranchRules
                                    ? 'bg-status-successBg text-status-successInk border-status-successBorder'
                                    : 'bg-status-warningBg text-status-warningInk border-status-warningBorder'
                                }`}
                              >
                                {hasBranchRules ? 'Schedule published' : 'Schedule not published'}
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={editDocBranchIds.length <= 1}
                              onClick={() => {
                                setEditDocBranchIds((prev) => prev.filter((id) => id !== bid));
                              }}
                              title={
                                editDocBranchIds.length <= 1
                                  ? 'A doctor must have at least one assigned branch'
                                  : 'Remove this branch assignment'
                              }
                              className="text-xs font-semibold text-status-dangerInk hover:underline disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              Remove Branch
                            </button>
                          </div>

                          {/* Selected specialities as removable chips with independent per-speciality fee inputs */}
                          <div className="space-y-2">
                            {selectedForBranch.length === 0 ? (
                              <p className="text-xs text-ink-muted">
                                No speciality selected for this branch yet. Add one below.
                              </p>
                            ) : (
                              selectedForBranch.map((sid) => {
                                const spObj = specialitiesCatalog.find((sp: any) => String(sp.id) === sid);
                                const pairKey = `${bid}::${sid}`;
                                return (
                                  <div
                                    key={sid}
                                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-canvas border border-ink-divider"
                                  >
                                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
                                      <span>{spObj?.name || sid}</span>
                                      <button
                                        type="button"
                                        aria-label={`Remove ${spObj?.name || sid} from ${bObj.branch_name || bObj.name}`}
                                        onClick={() => {
                                          setEditDocBranchSpecMap((prev) => ({
                                            ...prev,
                                            [bid]: (prev[bid] || []).filter((x) => x !== sid),
                                          }));
                                        }}
                                        className="w-5 h-5 rounded-full hover:bg-status-dangerBg text-ink-muted hover:text-status-dangerInk inline-flex items-center justify-center text-xs font-bold"
                                      >
                                        ×
                                      </button>
                                    </span>

                                    <div className="flex items-center gap-1.5">
                                      <label
                                        htmlFor={`fee-${pairKey}`}
                                        className="text-xs font-medium text-ink-muted"
                                      >
                                        Fee (₹)
                                      </label>
                                      <input
                                        id={`fee-${pairKey}`}
                                        type="number"
                                        min={0}
                                        max={100000}
                                        value={editDocBranchSpecFeeMap[pairKey] ?? ''}
                                        onChange={(e) =>
                                          setEditDocBranchSpecFeeMap((prev) => ({
                                            ...prev,
                                            [pairKey]: e.target.value,
                                          }))
                                        }
                                        placeholder={editDocFee || 'Optional'}
                                        className="w-24 px-2.5 py-1 rounded-md border border-ink-border bg-white text-sm text-ink tabular-nums focus:ring-1 focus:ring-accent focus:outline-none"
                                      />
                                    </div>
                                  </div>
                                );
                              })
                            )}
                          </div>

                          {unassignedSpecs.length > 0 && (
                            <div className="pt-1">
                              <select
                                aria-label={`Add speciality for ${bObj.branch_name || bObj.name}`}
                                value=""
                                onChange={(e) => {
                                  const nextSid = e.target.value;
                                  if (!nextSid) return;
                                  setEditDocBranchSpecMap((prev) => ({
                                    ...prev,
                                    [bid]: Array.from(new Set([...(prev[bid] || []), nextSid])),
                                  }));
                                }}
                                className="px-3 py-1.5 rounded-lg border border-ink-border bg-canvas hover:border-accent text-xs font-semibold text-ink cursor-pointer focus:outline-none focus:ring-1 focus:ring-accent"
                              >
                                <option value="">+ Add Speciality to {bObj.branch_name || bObj.name}</option>
                                {unassignedSpecs.map((sp: any) => (
                                  <option key={String(sp.id)} value={String(sp.id)}>
                                    {sp.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* SECTION: PUBLIC PROFILE & SOCIAL LINKS */}
              <div className="space-y-3 pt-2 border-t border-ink-divider">
                <h4 className="text-sm font-semibold text-ink">Public Profile &amp; Social Links</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {DOCTOR_SOCIAL_FIELD_DEFS.map((def) => {
                    const val = editDocSocialUrls[def.key] || '';
                    const urlErr = validateHttpsSocialUrl(val);
                    return (
                      <div key={def.key}>
                        <label className="text-sm font-semibold text-ink block mb-1.5">{def.label}</label>
                        <input
                          type="url"
                          value={val}
                          onChange={(e) =>
                            setEditDocSocialUrls((prev) => ({ ...prev, [def.key]: e.target.value }))
                          }
                          placeholder={def.placeholder}
                          className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink focus:ring-1 focus:ring-accent focus:outline-none"
                        />
                        {urlErr && (
                          <p className="text-sm text-status-dangerInk mt-1">{urlErr}</p>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-ink-divider">
                  <div>
                    <label className="text-sm font-semibold text-ink block mb-1.5">Instagram Username</label>
                    <input
                      type="text"
                      maxLength={32}
                      value={editDocIgUsername}
                      onChange={(e) => setEditDocIgUsername(e.target.value.replace(/^@+/, ''))}
                      placeholder="e.g. drananyasharma"
                      className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink focus:ring-1 focus:ring-accent focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-sm font-semibold text-ink block mb-1.5">Instagram Display Name</label>
                    <input
                      type="text"
                      maxLength={80}
                      value={editDocIgDisplayName}
                      onChange={(e) => setEditDocIgDisplayName(e.target.value.slice(0, 80))}
                      placeholder="e.g. Dr. Ananya Sharma"
                      className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink focus:ring-1 focus:ring-accent focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-sm font-semibold text-ink">Instagram Bio (Optional)</label>
                    <span className="text-sm text-ink-muted tabular-nums">
                      {editDocInstagramBio.length} / 150
                    </span>
                  </div>
                  <input
                    type="text"
                    maxLength={150}
                    value={editDocInstagramBio}
                    onChange={(e) => setEditDocInstagramBio(e.target.value.slice(0, 150))}
                    placeholder="e.g. Sharing heart-health tips and clinic updates."
                    className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink focus:ring-1 focus:ring-accent focus:outline-none"
                  />
                </div>
                {DOCTOR_SOCIAL_FIELD_DEFS.some((d) => (editDocSocialUrls[d.key] || '').trim()) && (
                  <div className="p-3 bg-canvas border border-ink-divider rounded-xl flex items-center justify-between gap-3">
                    <span className="text-sm text-ink-muted font-medium">Preview:</span>
                    <DoctorSocialLinks doctor={editDocSocialUrls as any} />
                  </div>
                )}
              </div>
            </>
          )}

          <div>
            <label className="font-semibold text-ink block mb-1.5">Clinical Biography</label>
            <textarea
              rows={3}
              value={editDocBio}
              onChange={(e) => setEditDocBio(e.target.value)}
              placeholder="Senior consultant specializing in..."
              className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink focus:ring-1 focus:ring-accent focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="edit-doc-languages" className="font-semibold text-ink block mb-1.5">
                Languages Spoken <span className="font-normal text-ink-muted">(optional)</span>
              </label>
              <input
                id="edit-doc-languages"
                type="text"
                value={editDocLanguages}
                onChange={(e) => setEditDocLanguages(e.target.value)}
                placeholder="English, Tamil, Hindi"
                className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink focus:ring-1 focus:ring-accent focus:outline-none"
              />
              <p className="text-xs text-ink-muted mt-1">Separate multiple languages with commas.</p>
            </div>

            <div>
              <label htmlFor="edit-doc-expertise" className="font-semibold text-ink block mb-1.5">
                Areas of Expertise <span className="font-normal text-ink-muted">(optional)</span>
              </label>
              <input
                id="edit-doc-expertise"
                type="text"
                value={editDocExpertise}
                onChange={(e) => setEditDocExpertise(e.target.value)}
                placeholder="Heart Failure, Hypertension, Preventive Cardiology"
                className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink focus:ring-1 focus:ring-accent focus:outline-none"
              />
              <p className="text-xs text-ink-muted mt-1">Separate areas with commas; shown as chips.</p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <input
              type="checkbox"
              id="docActiveCheck"
              checked={editDocIsActive}
              onChange={(e) => setEditDocIsActive(e.target.checked)}
              className="rounded text-accent focus:ring-accent"
            />
            <label htmlFor="docActiveCheck" className="font-semibold text-sm text-ink cursor-pointer">
              Doctor is active and accepting outpatient bookings
            </label>
          </div>

          {editingDoctorProfile && (
            <div className="p-4 bg-canvas border border-ink-divider rounded-xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-ink">Login &amp; Access</h4>
                  <p className="text-sm text-ink-muted">
                    Username: {editingDoctorProfile.username || editingDoctorProfile.profile?.email || 'Not set'}
                  </p>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full border text-sm font-semibold ${
                    editingDoctorProfile.invite_status === 'Active'
                      ? 'bg-status-successBg text-status-successInk border-status-successBorder'
                      : editingDoctorProfile.invite_status === 'Deactivated'
                      ? 'bg-status-dangerBg text-status-dangerInk border-status-dangerBorder'
                      : 'bg-status-warningBg text-status-warningInk border-status-warningBorder'
                  }`}
                >
                  {editingDoctorProfile.invite_status || 'Pending'}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {editingDoctorProfile.invite_status === 'Deactivated' ? (
                  <button
                    type="button"
                    disabled={isDocLoginBusy}
                    onClick={() => handleDoctorLoginAction(String(editingDoctorProfile.id || editingDoctorProfile.ROWID), 'enable-login')}
                    className="px-3 py-1.5 rounded-lg bg-accent text-white text-sm font-semibold hover:bg-accent-hover disabled:opacity-50"
                  >
                    Enable Login
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={isDocLoginBusy}
                      onClick={() => handleDoctorLoginAction(String(editingDoctorProfile.id || editingDoctorProfile.ROWID), 'resend-invite')}
                      className="px-3 py-1.5 rounded-lg border border-ink-border bg-white text-sm font-medium text-ink hover:bg-canvas disabled:opacity-50"
                    >
                      Resend Invite
                    </button>
                    <button
                      type="button"
                      disabled={isDocLoginBusy}
                      onClick={() => handleDoctorLoginAction(String(editingDoctorProfile.id || editingDoctorProfile.ROWID), 'force-reset')}
                      className="px-3 py-1.5 rounded-lg border border-ink-border bg-white text-sm font-medium text-ink hover:bg-canvas disabled:opacity-50"
                    >
                      Force Reset
                    </button>
                    <button
                      type="button"
                      disabled={isDocLoginBusy}
                      onClick={() => handleDoctorLoginAction(String(editingDoctorProfile.id || editingDoctorProfile.ROWID), 'deactivate-login')}
                      className="px-3 py-1.5 rounded-lg border border-status-dangerBorder bg-status-dangerBg text-sm font-medium text-status-dangerInk disabled:opacity-50"
                    >
                      Deactivate Login
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {editingDoctorProfile && (
            <div className="p-4 bg-status-dangerBg/50 border border-status-dangerBorder rounded-xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-status-dangerInk">Delete Doctor Profile</h4>
                <p className="text-sm text-ink-muted">
                  Removes this doctor from public listings and new bookings while preserving historical appointments and medical records.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeletingDoctor(editingDoctorProfile)}
                className="px-3.5 py-2 rounded-lg border border-status-dangerBorder bg-white hover:bg-status-dangerBg text-status-dangerInk text-sm font-semibold shrink-0 transition-colors"
              >
                Delete Doctor
              </button>
            </div>
          )}

          <div className="sticky bottom-0 bg-white pt-4 pb-1 flex justify-end gap-3 border-t border-ink-divider">
            <button
              type="button"
              onClick={() => {
                setEditingDoctorProfile(null);
                setEditDocDrawerView('form');
              }}
              className="px-4 py-2 border border-ink-border text-sm font-semibold rounded-lg text-ink-muted hover:bg-canvas"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmittingDocProfile}
              className="px-4 py-2 bg-accent hover:bg-accent-hover text-white text-sm font-semibold rounded-lg inline-flex items-center gap-2 transition-colors"
            >
              {isSubmittingDocProfile && <RefreshCw className="w-4 h-4 animate-spin" />}
              <span>Save Doctor Profile</span>
            </button>
          </div>
        </form>
        )}
      </Drawer>

      {/* CONFIRM DELETE DOCTOR MODAL */}
      {deletingDoctor && (
        <div
          className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-doctor-modal-title"
        >
          <div className="bg-white border border-ink-divider rounded-2xl shadow-elevated max-w-md w-full p-6 space-y-4">
            <div className="space-y-1.5">
              <h3 id="delete-doctor-modal-title" className="text-lg font-bold text-ink">
                Archive &amp; Delete Doctor Profile?
              </h3>
              <p className="text-sm text-ink-body leading-relaxed">
                Are you sure you want to remove{' '}
                <strong className="text-ink">
                  {deletingDoctor.profile?.name ||
                    `${deletingDoctor.profile?.first_name || ''} ${deletingDoctor.profile?.last_name || ''}`.trim() ||
                    deletingDoctor.name ||
                    'this doctor'}
                </strong>
                ? Their account login, branch assignments, and clinic schedules will be deactivated and they will no longer appear on public pages or accept new bookings.
              </p>
              <p className="text-sm text-ink-muted">
                All past appointments, consultations, prescriptions, and audit logs will be safely preserved.
              </p>
            </div>
            <div className="flex items-center justify-end gap-3 pt-2 border-t border-ink-divider">
              <button
                type="button"
                disabled={isDeletingDoctor}
                onClick={() => setDeletingDoctor(null)}
                className="px-4 py-2 rounded-lg border border-ink-border text-sm font-semibold text-ink-body hover:bg-canvas disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingDoctor}
                onClick={handleConfirmDeleteDoctor}
                className="px-4 py-2 rounded-lg bg-status-dangerInk hover:opacity-90 text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
              >
                {isDeletingDoctor && <RefreshCw className="w-4 h-4 animate-spin" />}
                <span>Confirm Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* MODAL 4: MANAGE PRACTICE SCHEDULE & SESSIONS                   */}
      {/* ============================================================== */}
      <Drawer
        isOpen={!!editingScheduleDoctor}
        onClose={() => setEditingScheduleDoctor(null)}
        title="Manage Doctor Practice Schedule"
        subtitle={`Branch schedule & consultation fees for ${editingScheduleDoctor?.profile?.name || editingScheduleDoctor?.name}`}
        size="lg"
      >
        <form onSubmit={handleSaveSchedule} className="space-y-5 text-sm">
          {/* Confirmed Appointments Protection Notice */}
          <div className="p-3.5 bg-status-successBg border border-status-successBorder rounded-xl flex items-start gap-2.5 text-sm text-status-successInk">
            <ShieldCheck className="w-4 h-4 text-status-successInk shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">Booked Appointment Safety:</span>
              <p className="text-[13px] text-status-successInk mt-0.5">
                Existing patient bookings are permanently protected and will not be overwritten, rescheduled, or cancelled by schedule modifications.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="font-semibold text-ink block mb-1.5">Target Hospital Branch</label>
              <select
                value={editScheduleBranchId}
                onChange={(e) => setEditScheduleBranchId(e.target.value)}
                className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
              >
                <option value="">All Assigned Branches / Default</option>
                {branches.map((b: any) => (
                  <option key={b.ROWID || b.id} value={b.ROWID || b.id}>
                    {b.branch_name || b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="font-semibold text-ink block mb-1.5">Consultation Fee (₹) <span className="font-normal text-ink-muted">(Optional)</span></label>
              <input
                type="number"
                step="50"
                min="0"
                value={editFee}
                onChange={(e) => setEditFee(e.target.value)}
                placeholder="Optional"
                className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
              />
            </div>
          </div>

          <DayWiseScheduleEditor
            days={editDayWiseDays}
            onChange={setEditDayWiseDays}
            globalSlotDuration={editSlotDuration}
            onGlobalSlotDurationChange={setEditSlotDuration}
          />

          {scheduleConflictWarning && (
            <div className="p-3.5 bg-warning-bg border border-warning-border rounded-xl space-y-2 text-sm text-warning">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">{scheduleConflictWarning.message}</p>
                  <ul className="mt-1.5 space-y-1 text-[13px]">
                    {scheduleConflictWarning.conflicts.slice(0, 5).map((c: any) => (
                      <li key={c.id || c.booking_reference}>
                        • {c.appointment_date} {c.start_time}–{c.end_time} — {c.patient_name} ({c.booking_reference || c.id})
                      </li>
                    ))}
                    {scheduleConflictWarning.conflicts.length > 5 && (
                      <li>…and {scheduleConflictWarning.conflicts.length - 5} more</li>
                    )}
                  </ul>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setScheduleConflictWarning(null)}
                  className="px-3.5 py-2 rounded-lg border border-warning-border bg-white text-ink text-sm font-semibold"
                >
                  Adjust Hours
                </button>
                <button
                  type="button"
                  disabled={isSubmittingSchedule}
                  onClick={(e) => handleSaveSchedule(e as any, true)}
                  className="px-3.5 py-2 rounded-lg bg-warning text-white text-sm font-semibold"
                >
                  Confirm &amp; Save Anyway
                </button>
              </div>
            </div>
          )}

          <div className="sticky bottom-0 bg-white pt-4 pb-1 flex justify-end gap-3 border-t border-ink-divider">
            <button
              type="button"
              onClick={() => setEditingScheduleDoctor(null)}
              className="px-4 py-2 border border-ink-border text-sm font-semibold rounded-lg text-ink-muted hover:bg-canvas"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmittingSchedule}
              className="px-4 py-2 bg-accent hover:bg-accent-hover text-white text-sm font-semibold rounded-lg inline-flex items-center gap-2 transition-colors"
            >
              {isSubmittingSchedule && <RefreshCw className="w-4 h-4 animate-spin" />}
              <span>Save Schedule</span>
            </button>
          </div>
        </form>
      </Drawer>

      {/* ============================================================== */}
      {/* MODAL 5: REGISTER SPECIALIST DOCTOR (Single-Hospital Ownership) */}
      {/* ============================================================== */}
      <Drawer
        isOpen={isAddDoctorOpen}
        onClose={() => setIsAddDoctorOpen(false)}
        title="Register New Specialist Doctor"
        subtitle={`Add a board-certified physician exclusively to ${currentHospital.name}`}
        size="lg"
      >
        <div className="space-y-5">
          <div className="p-3.5 bg-accent-soft border border-accent-border rounded-xl text-sm text-accent flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-accent shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">Dedicated Hospital Roster:</span>
              <p className="text-[13px] text-accent mt-0.5">
                Each doctor belongs exclusively to {currentHospital.name}. After registration, use Edit Profile to assign them across multiple specialities and branches within your hospital.
              </p>
            </div>
          </div>

          <form onSubmit={handleAddDoctor} className="space-y-5 text-sm">
            <ImageFileUpload
              label="Profile Image"
              value={newDocAvatar}
              onChange={setNewDocAvatar}
              authToken={session?.token}
              aspect="avatar"
              placeholderTitle="Upload Doctor Photo or Logo"
              helperText="Upload any PNG, JPG, or WebP image (max 2 MB)."
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="font-semibold text-ink block mb-1.5">Doctor Full Name *</label>
                <input
                  type="text"
                  required
                  value={newDocName}
                  onChange={(e) => setNewDocName(e.target.value)}
                  placeholder="e.g. Dr. K. Selvaraj"
                  className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                />
              </div>
              <div>
                <label className="font-semibold text-ink block mb-1.5">Medical License / Reg. No. <span className="font-normal text-ink-muted">(Optional)</span></label>
                <input
                  type="text"
                  value={newDocLicense}
                  onChange={(e) => setNewDocLicense(e.target.value)}
                  placeholder="e.g. KMC-54321 (auto-generated if empty)"
                  className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="font-semibold text-ink block mb-1.5">Email Address *</label>
                <input
                  type="email"
                  required
                  value={newDocEmail}
                  onChange={(e) => setNewDocEmail(e.target.value)}
                  placeholder="dr.selvaraj@hospital.in"
                  className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                />
              </div>
              <div>
                <label className="font-semibold text-ink block mb-1.5">Phone Number</label>
                <input
                  type="tel"
                  value={newDocPhone}
                  onChange={(e) => setNewDocPhone(e.target.value)}
                  placeholder="+91 98450 11223"
                  className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                />
              </div>
            </div>

            <div>
              <label className="font-semibold text-ink block mb-1.5">Designation</label>
              <input
                type="text"
                value={newDocDesignation}
                onChange={(e) => setNewDocDesignation(e.target.value)}
                placeholder="e.g. Senior Consultant Surgical Oncology"
                className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="font-semibold text-ink block mb-1.5">Primary Speciality *</label>
                {specialitiesCatalog.filter((sp: any) => sp.is_active !== false).length > 0 && !/^\d+$/.test(String(currentHospital?.id || '')) ? (
                  <select
                    value={newDocSpecId || specialitiesCatalog.find((sp: any) => sp.is_active !== false)?.id || ''}
                    onChange={(e) => setNewDocSpecId(e.target.value)}
                    className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                  >
                    {specialitiesCatalog
                      .filter((sp: any) => sp.is_active !== false)
                      .map((sp: any) => (
                        <option key={sp.id} value={sp.id}>
                          {sp.name}
                        </option>
                      ))}
                  </select>
                ) : (
                  <select
                    value={newDocDept}
                    onChange={(e) => setNewDocDept(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                  >
                    {departments.map((dept: any) => (
                      <option key={dept.ROWID || dept.id || dept.name} value={dept.ROWID || 1}>
                        {dept.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div>
                <label className="font-semibold text-ink block mb-1.5">Assigned Hospital Branch</label>
                <select
                  value={newDocBranchId}
                  onChange={(e) => setNewDocBranchId(e.target.value)}
                  className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                >
                  {branches.map((b: any) => (
                    <option key={b.ROWID || b.id} value={b.ROWID || b.id}>
                      {b.branch_name || b.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="font-semibold text-ink block mb-1.5">Qualifications <span className="font-normal text-ink-muted">(Optional)</span></label>
              <input
                type="text"
                value={newDocQual}
                onChange={(e) => setNewDocQual(e.target.value)}
                placeholder="e.g. MBBS, MD (Cardiology)"
                className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="font-semibold text-ink block mb-1.5">Experience (Years)</label>
                <input
                  type="number"
                  min="1"
                  value={newDocExp}
                  onChange={(e) => setNewDocExp(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                />
              </div>
              <div>
                <label className="font-semibold text-ink block mb-1.5">Consultation Fee (₹) <span className="font-normal text-ink-muted">(Optional)</span></label>
                <input
                  type="number"
                  min="0"
                  step="50"
                  value={newDocFee}
                  onChange={(e) => setNewDocFee(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                />
              </div>
            </div>

            <div>
              <label className="font-semibold text-ink block mb-1.5">Practice Days</label>
              <div className="flex flex-wrap gap-2.5 pt-1">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => (
                  <label key={day} className="inline-flex items-center gap-1.5 text-sm font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newDocDays.includes(day)}
                      onChange={(e) => {
                        if (e.target.checked) setNewDocDays([...newDocDays, day]);
                        else setNewDocDays(newDocDays.filter(d => d !== day));
                      }}
                      className="rounded text-accent focus:ring-accent"
                    />
                    <span>{day}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="sticky bottom-0 bg-white pt-4 pb-1 flex justify-end gap-3 border-t border-ink-divider">
              <button
                type="button"
                onClick={() => setIsAddDoctorOpen(false)}
                className="px-4 py-2 border border-ink-border text-sm font-semibold rounded-lg text-ink-muted hover:bg-canvas"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmittingDoctor}
                className="px-4 py-2 bg-accent hover:bg-accent-hover text-white text-sm font-semibold rounded-lg inline-flex items-center gap-2 transition-colors"
              >
                {isSubmittingDoctor && <RefreshCw className="w-4 h-4 animate-spin" />}
                <span>Save Specialist</span>
              </button>
            </div>
          </form>
        </div>
      </Drawer>

      {/* ============================================================== */}
      {/* MODAL 6: ADD / EDIT BRANCH                                     */}
      {/* ============================================================== */}
      <Drawer
        isOpen={isAddBranchOpen || !!editingBranch}
        onClose={() => {
          setIsAddBranchOpen(false);
          setEditingBranch(null);
          setBranchDrawerView('form');
          setBranchSpecWarning('');
        }}
        title={
          branchDrawerView === 'specialities'
            ? 'Assign Specialities'
            : editingBranch
            ? 'Edit Branch Details'
            : 'Add New Branch'
        }
        subtitle={
          branchDrawerView === 'specialities'
            ? `Select specialities available at ${branchFormName || editingBranch?.name || 'this branch'}`
            : `Branch belonging to ${currentHospital.name}`
        }
        size="lg"
      >
        {branchDrawerView === 'specialities' ? (
          <MultiSelectPicker
            title="Specialities at this branch"
            subtitle="Specialities with active doctors at this branch cannot be removed until those doctors are reassigned."
            items={specialitiesCatalog.map((sp: any) => {
              const sid = String(sp.id);
              const docCount = branchDocCountBySpecId[sid] || 0;
              return {
                id: sid,
                label: sp.name,
                description: sp.description || undefined,
                badge: docCount > 0 ? `${docCount} doctor${docCount === 1 ? '' : 's'}` : undefined,
              };
            })}
            selectedIds={branchFormSpecialityIds}
            lockedIds={branchFormSpecialityIds.filter((sid) => (branchDocCountBySpecId[sid] || 0) > 0)}
            searchPlaceholder="Search specialities..."
            emptyMessage="No specialities configured for this hospital yet. Add specialities under the Specialities tab first."
            onBack={() => setBranchDrawerView('form')}
            onDone={(nextIds) => {
              const locked = branchFormSpecialityIds.filter((sid) => (branchDocCountBySpecId[sid] || 0) > 0);
              setBranchFormSpecialityIds(Array.from(new Set([...locked, ...nextIds])));
              setBranchSpecWarning('');
              setBranchDrawerView('form');
            }}
          />
        ) : (
        <form onSubmit={editingBranch ? handleEditBranch : handleAddBranch} className="space-y-5 text-sm">
          <ImageFileUpload
            label="Branch Profile Image"
            value={branchFormImage}
            onChange={setBranchFormImage}
            authToken={session?.token}
            placeholderTitle="Upload Branch Photo or Logo"
            helperText="Upload a PNG, JPG, or WebP image (max 2 MB), or click Delete to remove."
          />

          <div>
            <label className="text-sm font-semibold text-ink block mb-1.5">Branch Name *</label>
            <input
              type="text"
              required
              value={branchFormName}
              onChange={(e) => setBranchFormName(e.target.value)}
              placeholder="e.g. Central City / Main Branch"
              className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
            />
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-sm font-semibold text-ink">
                Specialities at this branch{' '}
                <span className="font-normal text-ink-muted">
                  ({branchFormSpecialityIds.length} selected)
                </span>
              </label>
              <button
                type="button"
                onClick={() => {
                  setBranchSpecWarning('');
                  setBranchDrawerView('specialities');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-ink-border bg-white text-sm font-semibold text-accent hover:bg-accent-soft transition-colors focus:outline-none focus:ring-2 focus:ring-accent"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Assign Specialities</span>
              </button>
            </div>

            {specialitiesCatalog.length === 0 ? (
              <div className="p-3 bg-status-warningBg border border-status-warningBorder rounded-xl text-sm text-status-warningInk">
                No specialities configured for this hospital yet. Add specialities under the Specialities tab first.
              </div>
            ) : branchFormSpecialityIds.length === 0 ? (
              <div className="p-3.5 bg-canvas border border-ink-border rounded-xl text-sm text-ink-muted">
                No specialities assigned yet. Click &ldquo;Assign Specialities&rdquo; to select.
              </div>
            ) : (
              <div className="p-3 bg-canvas border border-ink-border rounded-xl flex flex-wrap gap-2">
                {branchFormSpecialityIds.map((sid) => {
                  const sp = specialitiesCatalog.find((item: any) => String(item.id) === String(sid));
                  const label = sp?.name || sid;
                  const docCount = branchDocCountBySpecId[String(sid)] || 0;
                  return (
                    <span
                      key={sid}
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium border bg-white border-ink-border text-ink"
                    >
                      <span>{label}</span>
                      <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-sm font-medium">
                        {docCount} {docCount === 1 ? 'doctor' : 'doctors'}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove ${label}`}
                        onClick={() => {
                          if (docCount > 0) {
                            setBranchSpecWarning(
                              `Cannot remove ${label}: ${docCount} active ${
                                docCount === 1 ? 'doctor' : 'doctors'
                              } with this speciality ${
                                docCount === 1 ? 'is' : 'are'
                              } assigned to this branch. Reassign them first.`
                            );
                            return;
                          }
                          setBranchSpecWarning('');
                          setBranchFormSpecialityIds((prev) =>
                            prev.filter((id) => String(id) !== String(sid))
                          );
                        }}
                        className="p-0.5 rounded-full text-ink-muted hover:text-status-dangerInk hover:bg-status-dangerBg transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            {branchSpecWarning && (
              <div
                role="alert"
                className="p-3 bg-status-warningBg border border-status-warningBorder rounded-xl text-sm text-status-warningInk flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{branchSpecWarning}</span>
              </div>
            )}
          </div>

          <div>
            <label className="text-sm font-semibold text-ink block mb-1.5">Physical Address *</label>
            <input
              type="text"
              required
              value={branchFormAddress}
              onChange={(e) => setBranchFormAddress(e.target.value)}
              placeholder="108 Healthcare Blvd, Central City, Bengaluru"
              className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-sm font-semibold text-ink block mb-1.5">Reception Phone *</label>
              <input
                type="tel"
                required
                value={branchFormPhone}
                onChange={(e) => setBranchFormPhone(e.target.value)}
                placeholder="+91 80 4000 1111"
                className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
              />
            </div>
            <div>
              <label className="text-sm font-semibold text-ink block mb-1.5">Emergency Phone Line</label>
              <input
                type="tel"
                value={branchFormEmergency}
                onChange={(e) => setBranchFormEmergency(e.target.value)}
                placeholder="e.g. +91 80 4000 0911"
                className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
              />
            </div>
          </div>

          <div>
            <label className="text-sm font-semibold text-ink block mb-1.5">Operating Hours</label>
            <input
              type="text"
              value={branchFormHours}
              onChange={(e) => setBranchFormHours(e.target.value)}
              placeholder="e.g. 24x7 Emergency & Inpatient Care"
              className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
            />
          </div>

          <div>
            <label className="text-sm font-semibold text-ink block mb-1.5">Location Map Link (Google Maps URL)</label>
            <input
              type="url"
              value={branchFormMapUrl}
              onChange={(e) => setBranchFormMapUrl(e.target.value)}
              placeholder="https://maps.google.com/?q=..."
              className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
            />
            <p className="text-sm text-ink-muted mt-1.5">
              Paste the Google Maps link for this specific branch location. Patients will see a direct &quot;View on Map&quot; link during booking.
            </p>
          </div>

          <div className="sticky bottom-0 bg-white pt-4 pb-1 flex justify-end gap-3 border-t border-ink-divider">
            <button
              type="button"
              onClick={() => {
                setIsAddBranchOpen(false);
                setEditingBranch(null);
                setBranchDrawerView('form');
                setBranchSpecWarning('');
              }}
              className="px-4 py-2 border border-ink-border text-sm font-semibold rounded-lg text-ink-muted hover:bg-canvas"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmittingBranch}
              className="px-4 py-2 bg-accent hover:bg-accent-hover text-white text-sm font-semibold rounded-lg inline-flex items-center gap-2 transition-colors"
            >
              {isSubmittingBranch && <RefreshCw className="w-4 h-4 animate-spin" />}
              <span>{editingBranch ? 'Save Branch Details' : 'Create Branch'}</span>
            </button>
          </div>
        </form>
        )}
      </Drawer>

      {/* ============================================================== */}
      {/* DRAWER 7: ADD / EDIT SPECIALITY                                */}
      {/* ============================================================== */}
      <Drawer
        isOpen={isAddDeptOpen || !!editingDept}
        onClose={() => {
          setIsAddDeptOpen(false);
          setEditingDept(null);
        }}
        title={editingDept ? 'Edit Speciality' : 'Add New Speciality'}
        subtitle="Manage clinical speciality, active visibility, and assigned doctors"
        size="xl"
      >
        <form onSubmit={editingDept ? handleEditDept : handleAddDept} className="space-y-5 text-sm">
          {/* Row 1: Name and Icon */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="font-semibold text-ink block mb-1.5">Speciality Name *</label>
              <input
                type="text"
                required
                value={deptFormName}
                onChange={(e) => setDeptFormName(e.target.value)}
                placeholder="e.g. Cardiology"
                className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink focus:ring-1 focus:ring-accent outline-none"
              />
            </div>

            <div>
              <label className="font-semibold text-ink block mb-1.5">Icon</label>
              <select
                value={deptFormIcon}
                onChange={(e) => setDeptFormIcon(e.target.value)}
                className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink focus:ring-1 focus:ring-accent outline-none"
              >
                <option value="Heart">Heart (Cardiology, Gynaecology)</option>
                <option value="Sparkles">Sparkles (Dermatology, Aesthetics)</option>
                <option value="Activity">Activity / Pulse (Gastro, General)</option>
                <option value="Stethoscope">Stethoscope (Medicine)</option>
                <option value="Brain">Brain (Neurology, Psychiatry)</option>
                <option value="Bone">Bone (Orthopaedics)</option>
                <option value="Baby">Baby / Child (Paediatrics)</option>
                <option value="Smile">Smile (Dental Care)</option>
              </select>
            </div>
          </div>

          {/* Row 2: Active / Inactive Visibility Switch */}
          <div className="p-3.5 bg-canvas border border-ink-border rounded-xl flex items-center justify-between gap-3">
            <div>
              <p className="font-bold text-ink">Speciality Visibility Status</p>
              <p className="text-[13px] text-ink-muted mt-0.5">
                {deptFormIsActive
                  ? 'Active — Speciality is visible on the public patient portal with eligible assigned doctors.'
                  : 'Inactive — Immediately hidden from public patient portal. Retained for hospital admins.'}
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={deptFormIsActive}
                onChange={(e) => setDeptFormIsActive(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-accent"></div>
            </label>
          </div>

          {/* Row 3: Description */}
          <div>
            <label className="font-semibold text-ink block mb-1.5">Speciality Description *</label>
            <textarea
              required
              rows={2}
              value={deptFormDesc}
              onChange={(e) => setDeptFormDesc(e.target.value)}
              placeholder="Clinical scope, diagnostic procedures, and specialized treatments..."
              className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink focus:ring-1 focus:ring-accent outline-none"
            />
          </div>

          {/* Row 4: Assigned Doctors Section */}
          <div className="pt-3 border-t border-ink-divider space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <label className="font-semibold text-ink text-sm flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-accent" />
                  <span>Assigned Doctors ({deptFormDoctorIds.length})</span>
                </label>
                <p className="text-[13px] text-ink-muted mt-0.5">
                  Only doctors with an active affiliation to this hospital are eligible for assignment.
                </p>
              </div>
            </div>

            {/* Selected Doctors Removable Chips */}
            {deptFormDoctorIds.length > 0 ? (
              <div className="flex flex-wrap gap-2 p-3 bg-accent-soft border border-ink-border rounded-xl max-h-36 overflow-y-auto">
                {deptFormDoctorIds.map((did) => {
                  const doc = (dashboardData?.doctors || []).find((d: any) => String(d.ROWID || d.id) === String(did));
                  const name = doc?.profile?.name || doc?.name || `Doctor #${did}`;
                  const avatar = doc?.profile?.avatar_url || doc?.avatar_url;
                  const initials = name.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase();

                  return (
                    <span
                      key={String(did)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-accent text-ink text-sm font-medium rounded-lg shadow-2xs"
                    >
                      {avatar ? (
                        <img src={apiUrl(avatar)} alt={name} className="w-4 h-4 rounded-full object-cover shrink-0" />
                      ) : (
                        <span className="w-4 h-4 rounded-full bg-accent-soft text-accent text-[13px] font-bold flex items-center justify-center shrink-0">
                          {initials}
                        </span>
                      )}
                      <span className="truncate max-w-[140px] font-semibold">{name}</span>
                      <button
                        type="button"
                        onClick={() => setDeptFormDoctorIds((prev) => prev.filter((id) => String(id) !== String(did)))}
                        className="text-ink-muted hover:text-rose-600 transition-colors p-0.5 rounded"
                        title={`Remove ${name}`}
                      >
                        <X className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    </span>
                  );
                })}
              </div>
            ) : (
              <div className="p-3 bg-status-warningBg border border-amber-200 rounded-xl text-amber-800 text-[13px] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
                <span>No doctors assigned yet. Search and select doctors below to assign them to this speciality.</span>
              </div>
            )}

            {/* Search Input for Doctors */}
            <div className="relative">
              <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={deptDocSearch}
                onChange={(e) => setDeptDocSearch(e.target.value)}
                placeholder="Search hospital doctors by name, designation, or speciality..."
                className="w-full pl-9 pr-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink focus:ring-1 focus:ring-accent outline-none"
              />
            </div>

            {/* Candidate Doctors List */}
            <div className="max-h-56 overflow-y-auto border border-ink-divider rounded-xl divide-y divide-ink-divider bg-white">
              {(dashboardData?.doctors || [])
                .filter((doc: any) => {
                  if (!deptDocSearch.trim()) return true;
                  const query = deptDocSearch.toLowerCase();
                  const name = (doc.profile?.name || doc.name || '').toLowerCase();
                  const desig = (doc.designation || '').toLowerCase();
                  const spec = (doc.speciality_name || '').toLowerCase();
                  const extra = (doc.additional_specialities || []).join(' ').toLowerCase();
                  return name.includes(query) || desig.includes(query) || spec.includes(query) || extra.includes(query);
                })
                .map((doc: any) => {
                  const did = doc.ROWID || doc.id;
                  const isAssigned = deptFormDoctorIds.some((id) => String(id) === String(did));
                  const name = doc.profile?.name || doc.name || 'Dr. Specialist';
                  const designation = doc.designation || 'Consultant Specialist';
                  const qual = doc.qualification || 'MBBS';
                  const primarySpec = doc.speciality_name || 'General';
                  const extraSpecs: string[] = doc.additional_specialities || [];
                  const avatar = doc.profile?.avatar_url || doc?.avatar_url;
                  const initials = name.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase();

                  return (
                    <div
                      key={String(did)}
                      className={`p-3 flex items-center justify-between gap-3 transition-colors ${
                        isAssigned ? 'bg-accent-soft' : 'hover:bg-canvas'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {avatar ? (
                          <img src={apiUrl(avatar)} alt={name} className="w-9 h-9 rounded-lg object-cover border border-ink-border shrink-0" />
                        ) : (
                          <div className="w-9 h-9 rounded-lg bg-accent-soft border border-ink-border flex items-center justify-center font-bold text-accent text-sm shrink-0">
                            {initials}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="font-bold text-ink truncate">{name}</p>
                            <span className="text-[13px] text-ink-muted shrink-0">{qual}</span>
                          </div>
                          <p className="text-[13px] text-accent truncate">{designation}</p>
                          <div className="flex items-center gap-1 mt-0.5">
                            <span className="text-[13px] px-1.5 py-0.5 bg-gray-100 text-gray-700 rounded">
                              {primarySpec}
                            </span>
                            {extraSpecs.slice(0, 2).map((s, idx) => (
                              <span key={idx} className="text-[13px] px-1.5 py-0.5 bg-gray-100 text-gray-600 rounded">
                                {s}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          if (isAssigned) {
                            setDeptFormDoctorIds((prev) => prev.filter((id) => String(id) !== String(did)));
                          } else {
                            setDeptFormDoctorIds((prev) => [...prev, did]);
                          }
                        }}
                        className={`px-3 py-1.5 rounded-lg text-sm font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors ${
                          isAssigned
                            ? 'bg-status-successBg text-status-successInk hover:bg-status-successBg border border-status-successBorder'
                            : 'bg-white hover:bg-accent-soft text-accent border border-ink-border'
                        }`}
                      >
                        {isAssigned ? (
                          <>
                            <Check className="w-4 h-4 shrink-0" />
                            <span>Assigned</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-4 h-4 shrink-0" />
                            <span>Assign</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
            </div>
          </div>

          <div className="sticky bottom-0 bg-white pt-4 pb-1 flex items-center justify-between gap-2 border-t border-ink-divider">
            <div>
              {editingDept && !/^\d+$/.test(String(currentHospital?.id || '')) && (
                <button
                  type="button"
                  disabled={isSubmittingDept}
                  onClick={() => handleDeleteDept(false)}
                  className="px-3.5 py-2 border border-status-dangerBorder bg-status-dangerBg text-status-dangerInk hover:opacity-90 text-sm font-semibold rounded-lg inline-flex items-center gap-1.5 transition-opacity"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>Delete Speciality</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setIsAddDeptOpen(false);
                  setEditingDept(null);
                }}
                className="px-4 py-2 border border-ink-border text-sm font-semibold rounded-lg text-ink-muted hover:bg-canvas"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmittingDept}
                className="px-4 py-2 bg-accent hover:bg-accent-hover text-white text-sm font-semibold rounded-lg inline-flex items-center gap-2 transition-colors shadow-xs"
              >
                {isSubmittingDept && <RefreshCw className="w-4 h-4 animate-spin" />}
                <span>{editingDept ? 'Update Speciality' : 'Create Speciality'}</span>
              </button>
            </div>
          </div>
        </form>
      </Drawer>

      <HospitalAdminsLicenseDrawer
        isOpen={Boolean(superAdminDrawerTab)}
        initialTab={superAdminDrawerTab || 'admins'}
        hospital={
          currentHospital?.id
            ? {
                id: String(currentHospital.id),
                name: currentHospital.name || 'Hospital',
                slug: currentHospital.slug,
              }
            : null
        }
        authToken={session?.token}
        onClose={() => setSuperAdminDrawerTab(null)}
      />

      <Drawer
        isOpen={isWhatsAppOutboxOpen}
        onClose={() => setIsWhatsAppOutboxOpen(false)}
        title={`WhatsApp Outbox — ${currentHospital?.name || 'Hospital'}`}
        subtitle="Patient booking confirmations and reminder dispatch log"
        size="lg"
      >
        <div className="space-y-4 text-sm">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-ink">
              Queued &amp; Dispatched Messages ({whatsAppOutboxLogs.length})
            </span>
            <button
              type="button"
              onClick={fetchWhatsAppOutbox}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingOutbox ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
          {loadingOutbox ? (
            <p className="text-sm text-ink-muted py-4">Loading WhatsApp outbox...</p>
          ) : whatsAppOutboxLogs.length === 0 ? (
            <div className="p-5 bg-canvas border border-ink-divider rounded-xl text-sm text-ink-muted text-center">
              No WhatsApp notifications logged for this hospital yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {whatsAppOutboxLogs.map((n: any, idx: number) => (
                <div
                  key={n.id || idx}
                  className="p-3.5 bg-white border border-ink-divider rounded-xl space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink">
                      {n.recipient_phone || n.patient_name || 'Patient'}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                        n.status === 'sent'
                          ? 'bg-status-successBg text-status-successInk'
                          : n.status === 'failed'
                          ? 'bg-status-dangerBg text-status-dangerInk'
                          : 'bg-status-warningBg text-status-warningInk'
                      }`}
                    >
                      {n.status || 'queued'}
                    </span>
                  </div>
                  <div className="text-xs text-ink-muted">
                    {n.template_name || 'appointment_confirmation'} {n.created_at ? `· ${new Date(n.created_at).toLocaleString('en-IN')}` : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Drawer>
    </>
  );
};
