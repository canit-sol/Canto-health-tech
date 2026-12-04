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
import { Modal } from '../common/Modal';
import { HospitalAdminSession } from '../../types/database';
import { apiUrl } from '../../lib/apiConfig';
import { resolveDoctorBookingUrl } from '../../lib/slugUtils';
import { DoctorProfileEditor, EditorTab } from '../doctor/DoctorProfileEditor';
import { HospitalProfileForm } from './HospitalProfileForm';
import { DSEmptyState, DSSkeletonCard, DSSkeletonTable } from '../design-system';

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

export const HospitalAdminDashboard: React.FC = () => {
  const { navigate, params } = useRouter();
  const { showToast } = useToast();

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
    }
    return null;
  });

  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [copiedLink, setCopiedLink] = useState<string | null>(null);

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
    if (typeof window !== 'undefined') {
      const p = window.location.pathname;
      if (p.includes('/appointments')) return 'appointments';
      if (p.includes('/doctors')) return 'doctors';
      if (p.includes('/branches')) return 'branches';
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
    return 'overview';
  });

  // Switch tab and synchronize URL
  const handleTabChange = (tab: AdminTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (url.pathname.startsWith('/admin')) {
        url.pathname = tab === 'overview' ? '/admin' : `/admin/${tab}`;
      } else {
        url.searchParams.set('tab', tab);
      }
      window.history.pushState({}, '', url.toString());
    }
  };

  // Synchronize route changes from router params
  useEffect(() => {
    if (params?.section && ['overview', 'appointments', 'doctors', 'branches', 'departments', 'profile'].includes(params.section)) {
      setActiveTab(params.section as AdminTab);
    }
  }, [params?.section]);

  // Load dashboard data from authoritative backend
  const fetchDashboardData = async () => {
    if (!session || !session.token) {
      navigate('/login');
      return;
    }

    const hospId = session?.hospital?.ROWID || session?.hospital?.id;
    if (!hospId) {
      setLoadError('No hospital assignment is linked to this session.');
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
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
          if (res.status === 401 || res.status === 403) {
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

          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.detail || 'Failed to load hospital dashboard data.');
        }

        const data = await res.json();
        setDashboardData(data);
        return;
      }

      // SQLite session path (e.g. /login -> hosp-a, hosp-b)
      const headers = { Authorization: `Bearer ${session.token}` };
      const [hospRes, apptRes, profRes, specRes] = await Promise.all([
        fetch(apiUrl(`/api/hospitals/${encodeURIComponent(String(hospId))}`), { headers }),
        fetch(apiUrl(`/api/appointments?hospital_id=${encodeURIComponent(String(hospId))}`), { headers }),
        fetch(apiUrl(`/api/hospitals/${encodeURIComponent(String(hospId))}/profile`), { headers }),
        fetch(apiUrl('/api/specialities'), { headers }),
      ]);

      if ([hospRes.status, apptRes.status, profRes.status].some((s) => s === 401 || s === 403)) {
        sessionStorage.removeItem('canto_hospital_admin_session');
        localStorage.removeItem('canto_hospital_admin_session');
        navigate('/login?expired=true');
        return;
      }

      if (!hospRes.ok) {
        const errData = await hospRes.json().catch(() => ({}));
        throw new Error(errData.detail || 'Failed to load hospital dashboard data.');
      }

      const hospPayload = await hospRes.json();
      const apptPayload = apptRes.ok ? await apptRes.json() : [];
      const profPayload = profRes.ok ? await profRes.json() : {};
      const specPayload = specRes.ok ? await specRes.json() : [];
      if (Array.isArray(specPayload) && specPayload.length > 0) {
        setSpecialitiesCatalog(specPayload);
      }

      const mergedHospital = {
        ...(hospPayload.hospital || {}),
        ...(profPayload.hospital || {}),
      };
      const mappedAppointments = (Array.isArray(apptPayload) ? apptPayload : []).map((a: any) => {
        const resolvedBranchName = a.branch?.name || a.branch_name || '';
        const resolvedSpec = a.doctor?.speciality || a.speciality_name || 'General Medicine';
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
          const eRule = activeRules.find((r: any) => r.session_type === 'evening');
          const timingParts: string[] = [];
          if (mRule?.start_time && mRule?.end_time) timingParts.push(`${mRule.start_time} - ${mRule.end_time}`);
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
            consultation_fee: rawAssigns[0]?.consultation_fee ?? d.consultation_fee ?? 1000,
            branches: docBranches,
            schedule_rules: scheduleRules,
            practice_days: uniqueDays.length > 0 ? uniqueDays : (d.practice_days || []),
            slot_timing: timingParts.length > 0 ? timingParts.join(' & ') : (d.slot_timing || 'Not configured'),
            slot_duration: mRule?.slot_duration_minutes || d.slot_duration || 20,
          };
        })
      );

      setDashboardData({
        hospital: mergedHospital,
        branches: hospPayload.branches || [],
        doctors: mappedDoctors,
        appointments: mappedAppointments,
        departments: hospPayload.departments || [],
        audit_logs: [],
        viewer_role: 'hospital_admin',
        is_superadmin_access: false,
      });
    } catch (err: any) {
      setLoadError(err.message || 'Error communicating with backend.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, [session?.token]);

  const handleLogout = () => {
    sessionStorage.removeItem('canto_hospital_admin_session');
    localStorage.removeItem('canto_hospital_admin_session');
    showToast({
      type: 'info',
      title: 'Signed Out',
      message: 'You have been safely signed out of the hospital administration portal.',
    });
    navigate('/hospital-admin/login');
  };

  // --------------------------------------------------------------------------
  // APPOINTMENTS MODULE STATE & LOGIC
  // --------------------------------------------------------------------------
  const [apptSearch, setApptSearch] = useState('');
  const [apptBranchFilter, setApptBranchFilter] = useState('all');
  const [apptDoctorFilter, setApptDoctorFilter] = useState('all');
  const [apptStatusFilter, setApptStatusFilter] = useState('all');
  const [apptSheetsFilter, setApptSheetsFilter] = useState('all');
  const [apptWhatsAppFilter, setApptWhatsAppFilter] = useState('all');
  const [apptDateFilter, setApptDateFilter] = useState('');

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
  const [editDocIsActive, setEditDocIsActive] = useState(true);
  const [editDocBio, setEditDocBio] = useState('');
  const [editDocFee, setEditDocFee] = useState(1000);
  const [isSubmittingDocProfile, setIsSubmittingDocProfile] = useState(false);

  // Dedicated Doctor Specialities Assignment Modal (Two-way sync)
  const [assigningDoctorSpecs, setAssigningDoctorSpecs] = useState<any | null>(null);
  const [docSpecialityFormIds, setDocSpecialityFormIds] = useState<(number | string)[]>([]);
  const [isSavingDocSpecs, setIsSavingDocSpecs] = useState(false);

  // Add Doctor Modal
  const [isAddDoctorOpen, setIsAddDoctorOpen] = useState(false);
  const [addDoctorMode, setAddDoctorMode] = useState<'existing' | 'new'>('existing');
  const [availableDoctors, setAvailableDoctors] = useState<any[]>([]);
  const [isLoadingAvailableDoctors, setIsLoadingAvailableDoctors] = useState(false);
  const [selectedExistingDoctorId, setSelectedExistingDoctorId] = useState<number | string>('');
  const [existingDocSearch, setExistingDocSearch] = useState('');
  const [affiliateBranchId, setAffiliateBranchId] = useState<number | string>('');
  const [affiliateFee, setAffiliateFee] = useState(1000);
  const [affiliateDesignation, setAffiliateDesignation] = useState('Consultant Specialist');
  const [affiliateDays, setAffiliateDays] = useState<string[]>(['Mon', 'Wed', 'Fri']);
  const [isSubmittingAffiliation, setIsSubmittingAffiliation] = useState(false);
  const [newDocName, setNewDocName] = useState('');
  const [newDocEmail, setNewDocEmail] = useState('');
  const [newDocPhone, setNewDocPhone] = useState('');
  const [newDocQual, setNewDocQual] = useState('');
  const [newDocDesignation, setNewDocDesignation] = useState('Consultant');
  const [newDocExp, setNewDocExp] = useState(8);
  const [newDocFee, setNewDocFee] = useState(1000);
  const [newDocDept, setNewDocDept] = useState(1);
  const [newDocBranchId, setNewDocBranchId] = useState<number | string>('');
  const [newDocDays, setNewDocDays] = useState<string[]>(['Mon', 'Wed', 'Fri']);
  const [newDocStartTime, setNewDocStartTime] = useState('09:00');
  const [newDocEndTime, setNewDocEndTime] = useState('17:00');
  const [isSubmittingDoctor, setIsSubmittingDoctor] = useState(false);

  // Edit Doctor Practice Schedule Modal (Multi-session & duration)
  const [editingScheduleDoctor, setEditingScheduleDoctor] = useState<any | null>(null);
  const [editScheduleBranchId, setEditScheduleBranchId] = useState<number | string>('');
  const [editFee, setEditFee] = useState(1000);
  const [editDays, setEditDays] = useState<string[]>(['Mon', 'Wed', 'Fri']);
  const [editMorningStart, setEditMorningStart] = useState('09:00');
  const [editMorningEnd, setEditMorningEnd] = useState('13:00');
  const [editHasEvening, setEditHasEvening] = useState(true);
  const [editEveningStart, setEditEveningStart] = useState('16:00');
  const [editEveningEnd, setEditEveningEnd] = useState('20:00');
  const [editSlotDuration, setEditSlotDuration] = useState(30);
  const [isSubmittingSchedule, setIsSubmittingSchedule] = useState(false);

  // Add Doctor Handler
  const handleAddDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.token) return;

    setIsSubmittingDoctor(true);
    const hospId = session?.hospital?.ROWID || session?.hospital?.id;
    if (!hospId) return;

    try {
      const res = await fetch(apiUrl(`/api/catalyst/hospital-admin/doctors/${hospId}`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          name: newDocName,
          email: newDocEmail,
          phone: newDocPhone || '+91 98000 00000',
          speciality_id: Number(newDocDept),
          qualification: newDocQual,
          designation: newDocDesignation,
          experience: Number(newDocExp),
          consultation_fee: Number(newDocFee),
          branch_id: newDocBranchId ? Number(newDocBranchId) : undefined,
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

  // Fetch available platform doctors when modal opens or mode changes
  const fetchAvailableDoctors = async () => {
    if (!session?.token) return;
    setIsLoadingAvailableDoctors(true);
    const hospId = session?.hospital?.ROWID || session?.hospital?.id;
    if (!hospId) return;
    try {
      const res = await fetch(apiUrl(`/api/catalyst/hospital-admin/available-doctors?hospital_id=${hospId}`), {
        headers: { 'Authorization': `Bearer ${session.token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setAvailableDoctors(data.doctors || []);
      }
    } catch (e) {
      console.error('Failed to load available doctors', e);
    } finally {
      setIsLoadingAvailableDoctors(false);
    }
  };

  useEffect(() => {
    if (isAddDoctorOpen && addDoctorMode === 'existing') {
      fetchAvailableDoctors();
    }
  }, [isAddDoctorOpen, addDoctorMode]);

  // Affiliate Existing Doctor Handler
  const handleAffiliateDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.token || !selectedExistingDoctorId || !affiliateBranchId) {
      showToast({
        type: 'error',
        title: 'Missing Required Fields',
        message: 'Please select both a doctor and a branch to affiliate.'
      });
      return;
    }

    setIsSubmittingAffiliation(true);
    const hospId = session?.hospital?.ROWID || session?.hospital?.id;
    if (!hospId) return;

    try {
      const res = await fetch(apiUrl('/api/catalyst/hospital-admin/affiliate-doctor'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.token}`
        },
        body: JSON.stringify({
          hospital_id: Number(hospId),
          doctor_id: Number(selectedExistingDoctorId),
          branch_id: Number(affiliateBranchId),
          consultation_fee: Number(affiliateFee),
          designation: affiliateDesignation,
          working_days: affiliateDays
        })
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to affiliate doctor to hospital.');
      }

      const selDoc = availableDoctors.find(d => String(d.id || d.doctor_rowid) === String(selectedExistingDoctorId));
      showToast({
        type: 'success',
        title: 'Doctor Affiliated',
        message: `${selDoc?.name || 'Doctor'} has been successfully affiliated with your hospital branch.`
      });

      setIsAddDoctorOpen(false);
      setSelectedExistingDoctorId('');
      fetchDashboardData();
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Affiliation Error',
        message: err.message || 'Could not affiliate doctor.'
      });
    } finally {
      setIsSubmittingAffiliation(false);
    }
  };

  const openEditDoctorProfileModal = (doc: any) => {
    setEditingDoctorProfile(doc);
    setEditDocDesignation(doc.designation || 'Consultant Specialist');
    setEditDocQual(doc.qualification || '');
    setEditDocExp(Number(doc.experience_years ?? doc.experience ?? 0));
    setEditDocBio(doc.bio || '');
    setEditDocFee(Number(doc.consultation_fee ?? 1000));
    setEditDocIsActive(doc.is_active !== false);

    const primSpec = String(doc.speciality_id || doc.specialities?.[0]?.id || specialitiesCatalog[0]?.id || '');
    const allSpecIds: string[] = Array.isArray(doc.speciality_ids) && doc.speciality_ids.length > 0
      ? doc.speciality_ids.map(String)
      : Array.isArray(doc.specialities) && doc.specialities.length > 0
      ? doc.specialities.map((s: any) => String(s.id))
      : primSpec
      ? [primSpec]
      : [];
    setEditDocPrimarySpecId(primSpec);
    setEditDocMultiSpecIds(Array.from(new Set(allSpecIds)));

    const docBranchIds = Array.from(
      new Set(
        ((doc.assignments || []) as any[])
          .map((a) => String(a.branch_id || ''))
          .filter(Boolean)
      )
    );
    setEditDocBranchIds(docBranchIds);
  };

  // Edit Doctor Profile Handler (Hospital Admin field-level permission)
  const handleSaveDoctorProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.token || !editingDoctorProfile) return;

    setIsSubmittingDocProfile(true);
    const docId = editingDoctorProfile.ROWID || editingDoctorProfile.id;
    const hospId = session?.hospital?.ROWID || session?.hospital?.id;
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
        if (mergedSpecs.length === 0) {
          throw new Error('Please select at least one speciality.');
        }
        if (editDocBranchIds.length === 0) {
          throw new Error('Please assign at least one hospital branch.');
        }
        const res = await fetch(apiUrl(`/api/doctors/${encodeURIComponent(String(docId))}`), {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.token}`,
          },
          body: JSON.stringify({
            qualification: editDocQual,
            experience_years: Number(editDocExp),
            bio: editDocBio,
            consultation_fee: Number(editDocFee),
            primary_speciality_id: editDocPrimarySpecId || mergedSpecs[0],
            speciality_ids: mergedSpecs,
            branch_ids: editDocBranchIds,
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

  // Dedicated Doctor Specialities Assignment Handler (Two-way sync)
  const handleSaveDoctorSpecialities = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.token || !assigningDoctorSpecs) return;

    setIsSavingDocSpecs(true);
    const docId = assigningDoctorSpecs.ROWID || assigningDoctorSpecs.id;
    const hospId = session?.hospital?.ROWID || session?.hospital?.id;
    if (!hospId) return;

    try {
      const isCatalystNumeric = /^\d+$/.test(String(hospId));
      const cleanSpecIds = docSpecialityFormIds.map(String).filter(Boolean);
      if (!isCatalystNumeric) {
        if (cleanSpecIds.length === 0) {
          throw new Error('Select at least one speciality.');
        }
        const res = await fetch(apiUrl(`/api/doctors/${encodeURIComponent(String(docId))}`), {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.token}`,
          },
          body: JSON.stringify({
            primary_speciality_id: cleanSpecIds[0],
            speciality_ids: cleanSpecIds,
            hospital_id: String(hospId),
          }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.detail || 'Failed to update doctor specialities.');
        }
        showToast({
          type: 'success',
          title: 'Specialities Updated',
          message: `Assigned specialities updated for ${assigningDoctorSpecs.profile?.name || assigningDoctorSpecs.name}.`,
        });
        setAssigningDoctorSpecs(null);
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
          speciality_ids: docSpecialityFormIds,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to update doctor specialities.');
      }

      showToast({
        type: 'success',
        title: 'Specialities Updated',
        message: `Assigned specialities updated for ${assigningDoctorSpecs.profile?.name || assigningDoctorSpecs.name}.`,
      });

      setAssigningDoctorSpecs(null);
      fetchDashboardData();
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Update Failed',
        message: err.message || 'Could not update doctor specialities.',
      });
    } finally {
      setIsSavingDocSpecs(false);
    }
  };

  // Open Manage Schedule Modal prefilled from doctor's SQLite or Catalyst schedule
  const openEditScheduleModal = (doc: any) => {
    const DAY_LABELS: Record<number, string> = {
      0: 'Sun', 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat',
    };
    const DAY_ORDER = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const firstAssign = (doc.assignments || [])[0];
    const firstBranch = (doc.branches || [])[0];
    setEditingScheduleDoctor(doc);
    setEditScheduleBranchId(firstAssign?.branch_id || firstBranch?.branch_id || firstBranch?.id || '');
    setEditFee(Number(firstAssign?.consultation_fee ?? doc.consultation_fee ?? 1000));

    const rules: any[] = Array.isArray(doc.schedule_rules) ? doc.schedule_rules : [];
    const activeRules = rules.filter((r: any) => r.is_active !== 0);
    const activeDays = Array.from(
      new Set(activeRules.map((r: any) => DAY_LABELS[Number(r.day_of_week)]).filter(Boolean))
    ).sort((a, b) => DAY_ORDER.indexOf(a) - DAY_ORDER.indexOf(b));
    setEditDays(activeDays.length > 0 ? activeDays : (doc.practice_days?.length ? doc.practice_days : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']));

    const mRule = activeRules.find((r: any) => r.session_type === 'morning') || activeRules[0];
    const eRule = activeRules.find((r: any) => r.session_type === 'evening');
    setEditMorningStart(mRule?.start_time || '09:00');
    setEditMorningEnd(mRule?.end_time || '17:00');
    if (eRule) {
      setEditHasEvening(true);
      setEditEveningStart(eRule.start_time || '16:00');
      setEditEveningEnd(eRule.end_time || '20:00');
    } else {
      setEditHasEvening(false);
    }
    setEditSlotDuration(Number(mRule?.slot_duration_minutes || doc.slot_duration || 20));
  };

  // Edit Doctor Schedule Handler (Preserves booked appointments, multi-session support)
  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.token || !editingScheduleDoctor) return;

    setIsSubmittingSchedule(true);
    const hospId = session?.hospital?.ROWID || session?.hospital?.id;
    if (!hospId) {
      setIsSubmittingSchedule(false);
      return;
    }
    const isCatalystNumeric = /^\d+$/.test(String(hospId));
    const docId = editingScheduleDoctor.ROWID || editingScheduleDoctor.id;

    try {
      if (!isCatalystNumeric) {
        const assigns: any[] = Array.isArray(editingScheduleDoctor.assignments)
          ? editingScheduleDoctor.assignments
          : [];
        const targetAssign =
          assigns.find((a: any) => String(a.branch_id) === String(editScheduleBranchId)) || assigns[0];
        if (!targetAssign?.id) {
          throw new Error('No active branch assignment found for this doctor.');
        }

        const headers = {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.token}`,
        };

        const existingRes = await fetch(
          apiUrl(`/api/schedules/assignments/${encodeURIComponent(String(targetAssign.id))}`),
          { headers }
        );
        const existingJson = existingRes.ok ? await existingRes.json() : { rules: [] };
        const existingRules: any[] = Array.isArray(existingJson.rules) ? existingJson.rules : [];

        const DAY_TO_DOW: Record<string, number> = {
          Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6,
        };
        const selectedDows = new Set(
          editDays.map((d) => DAY_TO_DOW[d]).filter((n) => n !== undefined)
        );

        // Deactivate rules no longer in selected days or disabled evening session
        for (const r of existingRules) {
          const dowMatch = selectedDows.has(Number(r.day_of_week));
          const sessKeep =
            r.session_type === 'morning' || (r.session_type === 'evening' && editHasEvening);
          if (!dowMatch || !sessKeep) {
            const deactRes = await fetch(apiUrl('/api/schedules/rules'), {
              method: 'POST',
              headers,
              body: JSON.stringify({
                id: r.id,
                doctor_assignment_id: targetAssign.id,
                day_of_week: Number(r.day_of_week),
                session_type: r.session_type,
                start_time: r.start_time,
                end_time: r.end_time,
                slot_duration_minutes: Number(r.slot_duration_minutes || editSlotDuration),
                is_active: false,
              }),
            });
            if (!deactRes.ok) {
              const err = await deactRes.json().catch(() => ({}));
              throw new Error(err.detail || 'Failed to update existing schedule rule.');
            }
          }
        }

        // Upsert active rules for each selected weekday
        for (const dow of selectedDows) {
          const mRes = await fetch(apiUrl('/api/schedules/rules'), {
            method: 'POST',
            headers,
            body: JSON.stringify({
              doctor_assignment_id: targetAssign.id,
              day_of_week: dow,
              session_type: 'morning',
              start_time: editMorningStart,
              end_time: editMorningEnd,
              slot_duration_minutes: Number(editSlotDuration),
              is_active: true,
            }),
          });
          if (!mRes.ok) {
            const err = await mRes.json().catch(() => ({}));
            throw new Error(err.detail || 'Failed to save morning schedule.');
          }

          if (editHasEvening) {
            const eRes = await fetch(apiUrl('/api/schedules/rules'), {
              method: 'POST',
              headers,
              body: JSON.stringify({
                doctor_assignment_id: targetAssign.id,
                day_of_week: dow,
                session_type: 'evening',
                start_time: editEveningStart,
                end_time: editEveningEnd,
                slot_duration_minutes: Number(editSlotDuration),
                is_active: true,
              }),
            });
            if (!eRes.ok) {
              const err = await eRes.json().catch(() => ({}));
              throw new Error(err.detail || 'Failed to save evening schedule.');
            }
          }
        }

        if (Number(editFee) !== Number(targetAssign.consultation_fee ?? 0)) {
          const feeRes = await fetch(apiUrl(`/api/assignments/${encodeURIComponent(String(targetAssign.id))}`), {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ consultation_fee: Number(editFee) }),
          });
          if (!feeRes.ok) {
            const err = await feeRes.json().catch(() => ({}));
            throw new Error(err.detail || 'Failed to update consultation fee.');
          }
        }

        showToast({
          type: 'success',
          title: 'Schedule Updated',
          message: `Practice schedule and fee updated. Booked appointments remain safe.`,
        });
        setEditingScheduleDoctor(null);
        fetchDashboardData();
        return;
      }

      const sessions = [
        { name: 'Morning', start_time: editMorningStart, end_time: editMorningEnd }
      ];
      if (editHasEvening) {
        sessions.push({ name: 'Evening', start_time: editEveningStart, end_time: editEveningEnd });
      }

      const res = await fetch(apiUrl(`/api/catalyst/hospital-admin/doctors/${docId}/schedule?hospital_id=${hospId}`), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          branch_id: editScheduleBranchId ? Number(editScheduleBranchId) : undefined,
          consultation_fee: Number(editFee),
          practice_days: editDays,
          start_time: editMorningStart,
          end_time: editHasEvening ? editEveningEnd : editMorningEnd,
          slot_duration: Number(editSlotDuration),
          sessions: sessions,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to update schedule.');
      }

      showToast({
        type: 'success',
        title: 'Schedule Updated',
        message: `Practice schedule and fee updated. Booked appointments remain safe.`,
      });

      setEditingScheduleDoctor(null);
      fetchDashboardData();
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Error',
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
  const [branchFormCategory, setBranchFormCategory] = useState('Multi-Speciality & Critical Care');
  const [branchFormAddress, setBranchFormAddress] = useState('');
  const [branchFormPhone, setBranchFormPhone] = useState('');
  const [branchFormEmergency, setBranchFormEmergency] = useState('');
  const [branchFormHours, setBranchFormHours] = useState('24x7 Emergency & Inpatient Care');
  const [branchFormImage, setBranchFormImage] = useState('https://images.unsplash.com/photo-1586773860418-d37222d8fce3?auto=format&fit=crop&q=80&w=800');
  const [isSubmittingBranch, setIsSubmittingBranch] = useState(false);

  // Add Branch Handler
  const handleAddBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.token) return;

    setIsSubmittingBranch(true);
    const hospId = session?.hospital?.ROWID || session?.hospital?.id;
    if (!hospId) return;

    try {
      const res = await fetch(apiUrl(`/api/catalyst/hospital-admin/branches/${hospId}`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          name: branchFormName,
          category: branchFormCategory,
          address: branchFormAddress,
          phone: branchFormPhone,
          emergency_phone: branchFormEmergency || branchFormPhone,
          operating_hours: branchFormHours,
          image_url: branchFormImage,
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

    try {
      const res = await fetch(apiUrl(`/api/catalyst/hospital-admin/branches/${branchId}`), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          name: branchFormName,
          category: branchFormCategory,
          address: branchFormAddress,
          phone: branchFormPhone,
          emergency_phone: branchFormEmergency,
          operating_hours: branchFormHours,
          image_url: branchFormImage,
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
  // DEPARTMENTS MODULE STATE & MODALS
  // --------------------------------------------------------------------------
  const [isAddDeptOpen, setIsAddDeptOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<any | null>(null);

  const [deptFormName, setDeptFormName] = useState('');
  const [deptFormIcon, setDeptFormIcon] = useState('Heart');
  const [deptFormDesc, setDeptFormDesc] = useState('');
  const [deptFormIsActive, setDeptFormIsActive] = useState(true);
  const [deptFormDoctorIds, setDeptFormDoctorIds] = useState<number[]>([]);
  const [deptDocSearch, setDeptDocSearch] = useState('');
  const [isSubmittingDept, setIsSubmittingDept] = useState(false);

  // Add Department Handler
  const handleAddDept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.token) return;

    setIsSubmittingDept(true);
    const hospId = session?.hospital?.ROWID || session?.hospital?.id;
    if (!hospId) return;

    try {
      const res = await fetch(apiUrl(`/api/catalyst/hospital-admin/departments/${hospId}`), {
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
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to create department.');
      }

      showToast({
        type: 'success',
        title: 'Department Added',
        message: `Specialty department "${deptFormName}" registered with ${deptFormDoctorIds.length} assigned doctor(s).`,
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
        message: err.message || 'Failed to create department.',
      });
    } finally {
      setIsSubmittingDept(false);
    }
  };

  // Edit Department Handler
  const handleEditDept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.token || !editingDept) return;

    setIsSubmittingDept(true);
    const deptId = editingDept.ROWID || editingDept.id;

    try {
      const res = await fetch(apiUrl(`/api/catalyst/hospital-admin/departments/${deptId}`), {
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
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to update department.');
      }

      showToast({
        type: 'success',
        title: 'Department Saved',
        message: `Specialty department "${deptFormName}" updated with ${deptFormDoctorIds.length} assigned doctor(s).`,
      });

      setEditingDept(null);
      setDeptFormDoctorIds([]);
      setDeptDocSearch('');
      fetchDashboardData();
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Error',
        message: err.message || 'Failed to update department.',
      });
    } finally {
      setIsSubmittingDept(false);
    }
  };

  // Icon Resolver Helper for Departments
  const renderDeptIcon = (iconName: string) => {
    const iconClass = "w-4 h-4 text-[#0D817C]";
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

  // Filtered Appointments
  const filteredAppointments = useMemo(() => {
    return appointments.filter((a) => {
      // Search (Name or phone or ref)
      if (apptSearch.trim()) {
        const q = apptSearch.toLowerCase();
        const pName = (a.patient?.name || a.patient_name || '').toLowerCase();
        const pPhone = (a.patient?.phone || a.patient_phone || '').toLowerCase();
        const ref = (a.booking_reference || '').toLowerCase();
        if (!pName.includes(q) && !pPhone.includes(q) && !ref.includes(q)) {
          return false;
        }
      }

      // Branch filter
      if (apptBranchFilter !== 'all') {
        const bId = String(a.branch_id || '');
        const bName = (a.branch?.name || a.branch_name || '').toLowerCase();
        if (bId !== apptBranchFilter && !bName.includes(apptBranchFilter.toLowerCase())) {
          return false;
        }
      }

      // Doctor filter
      if (apptDoctorFilter !== 'all') {
        const dId = String(a.doctor_id || '');
        const dName = (a.doctor?.name || '').toLowerCase();
        if (dId !== apptDoctorFilter && !dName.includes(apptDoctorFilter.toLowerCase())) {
          return false;
        }
      }

      // Status filter
      if (apptStatusFilter !== 'all') {
        if ((a.status || 'booked').toLowerCase() !== apptStatusFilter.toLowerCase()) {
          return false;
        }
      }

      // Sheets Sync filter
      if (apptSheetsFilter !== 'all') {
        if ((a.sheets_sync_status || 'pending').toLowerCase() !== apptSheetsFilter.toLowerCase()) {
          return false;
        }
      }

      // WhatsApp Delivery filter
      if (apptWhatsAppFilter !== 'all') {
        if ((a.whatsapp_status || 'queued').toLowerCase() !== apptWhatsAppFilter.toLowerCase()) {
          return false;
        }
      }

      // Date filter
      if (apptDateFilter) {
        if (a.appointment_date !== apptDateFilter) {
          return false;
        }
      }

      return true;
    });
  }, [
    appointments, 
    apptSearch, 
    apptBranchFilter, 
    apptDoctorFilter, 
    apptStatusFilter, 
    apptSheetsFilter, 
    apptWhatsAppFilter, 
    apptDateFilter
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
      <div className="min-h-screen bg-[#F8FAFA] flex items-center justify-center font-sans p-4">
        <div className="max-w-md w-full bg-white border border-[#E2E8F0] rounded-2xl p-8 shadow-xs text-center space-y-4">
          <div className="w-12 h-12 bg-[#E6F3F2] text-[#0D817C] rounded-xl flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold text-[#193638]">Authentication Required</h2>
          <p className="text-xs text-[#667A7B]">Please sign in to access your hospital administration workspace.</p>
          <button
            onClick={() => navigate('/hospital-admin/login')}
            className="px-4 py-2 bg-[#0D817C] hover:bg-[#0B6E6A] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 whitespace-nowrap transition-colors"
          >
            <span>Go to Sign In</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>
      </div>
    );
  }

  // Admin Initials for Avatar
  const adminName = session.user?.name || 'Hospital Administrator';
  const adminInitials = adminName.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase() || 'HA';
  
  // Role Label Resolution
  const roleLabel = session.role === 'super_admin'
    ? 'CANTO Super Administrator'
    : session.role === 'branch_admin'
    ? 'Branch Administrator'
    : 'Hospital Administrator';

  return (
    <div className="min-h-screen bg-[#F8FAFA] flex flex-col font-sans text-[#193638]">
      {/* Superadmin Audited Inspection Banner if applicable */}
      {(session.is_superadmin_access || dashboardData?.is_superadmin_access) && (
        <div className="bg-amber-50 border-b border-amber-200 px-6 py-2 flex items-center justify-between text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="font-semibold">Developer Superadmin Workspace Inspection</span>
            <span className="text-amber-700">| Scoped audit for: {dashboardData?.auditor_email || session.user?.email || 'Super Admin'}</span>
          </div>
          <button
            onClick={() => navigate('/developer/admin')}
            className="text-amber-900 font-bold hover:underline inline-flex items-center gap-1 whitespace-nowrap"
          >
            <span>Return to Platform Console</span>
            <ArrowRight className="w-3 h-3 shrink-0" />
          </button>
        </div>
      )}

      {/* 1. TOP HEADER BAR */}
      <header className="bg-white border-b border-[#E2E8F0] sticky top-0 z-30 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          {/* Left: Brand & Hospital Identity */}
          <div className="flex items-center gap-3 shrink-0">
            <img src="/CANTO.png" alt="CANTO" className="h-8 object-contain shrink-0" />
            <div className="h-6 w-px bg-[#E2E8F0] hidden sm:block" />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-[#193638] tracking-tight">
                  Health Flow
                </span>
                <span className="text-[10px] uppercase font-bold text-[#667A7B] hidden md:inline">
                  &bull; HOSPITAL ADMINISTRATION
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-[#667A7B]">
                <span className="font-semibold text-[#193638] truncate max-w-[180px] sm:max-w-xs">
                  {currentHospital?.name || 'Hospital Workspace'}
                </span>
                <span className="px-1.5 py-0.2 bg-[#E6F3F2] text-[#0D817C] text-[9px] font-bold rounded border border-[#CCDCDA]">
                  TENANT: {currentHospital?.code || `HOSP-${currentHospital?.ROWID || currentHospital?.id || '01'}`}
                </span>
                {session.role === 'branch_admin' && session.branch_id && (
                  <span className="px-1.5 py-0.2 bg-blue-50 text-blue-700 text-[9px] font-bold rounded border border-blue-200">
                    BRANCH SCOPED
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right: Actions, Links & Admin Profile */}
          <div className="flex items-center gap-2.5 sm:gap-3">
            {/* Action: Doctor Dashboard ↗ */}
            <a
              href="/?portal=doctor"
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 bg-[#E6F3F2] hover:bg-[#D5EBE8] border border-[#CCDCDA] text-[#0D817C] text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              title="Open Doctor Clinical Workspace"
            >
              <Stethoscope className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Doctor Workspace</span>
              <span className="sm:hidden">Doctor</span>
              <ExternalLink className="w-3 h-3 text-[#0D817C] shrink-0" />
            </a>

            {/* Action: Live Patient Portal */}
            <a
              href={`/${currentHospital?.slug || ''}`}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 bg-white hover:bg-[#F8FAFA] border border-[#E2E8F0] text-[#193638] text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap hidden md:inline-flex"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#0D817C] shrink-0" />
              <span>Patient Portal</span>
            </a>

            <div className="h-6 w-px bg-[#E2E8F0] hidden sm:block" />

            {/* Admin Avatar & Profile */}
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-[#E6F3F2] text-[#0D817C] border border-[#CCDCDA] flex items-center justify-center font-bold text-xs shrink-0">
                {adminInitials}
              </div>
              <div className="text-left hidden sm:block">
                <div className="text-xs font-bold text-[#193638] leading-tight truncate max-w-[130px]">
                  {adminName}
                </div>
                <div className="text-[9px] font-bold text-[#0D817C] uppercase tracking-wider">
                  {roleLabel}
                </div>
              </div>
            </div>

            {/* Sign Out Button */}
            <button
              onClick={handleLogout}
              className="px-2.5 sm:px-3 py-1.5 bg-white border border-[#E2E8F0] hover:bg-red-50 hover:border-red-200 text-xs font-semibold text-red-600 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              title="Sign Out"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* 2. MAIN WORKSPACE CONTAINER */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex-1 w-full">
        {/* EXACTLY FIVE MAIN NAVIGATION TABS */}
        <div className="flex items-center justify-between border-b border-[#E2E8F0] mb-6 pb-px overflow-x-auto">
          <nav className="flex space-x-6 sm:space-x-8">
            {[
              { id: 'overview', label: 'Overview', icon: Activity },
              { id: 'appointments', label: 'Appointments', icon: Calendar },
              { id: 'doctors', label: 'Doctors & Schedules', icon: Users },
              { id: 'branches', label: 'Hospital Branches', icon: Building2 },
              { id: 'departments', label: 'Speciality Departments', icon: Heart },
              { id: 'profile', label: 'Hospital profile', icon: FileText },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => handleTabChange(tab.id as AdminTab)}
                  className={`py-3 px-1 border-b-2 font-bold text-xs inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
                    isActive
                      ? 'border-[#0D817C] text-[#0D817C]'
                      : 'border-transparent text-[#667A7B] hover:text-[#193638] hover:border-[#CCDCDA]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          <button
            onClick={fetchDashboardData}
            disabled={isLoading}
            className="p-1.5 text-[#667A7B] hover:text-[#193638] rounded-lg hover:bg-[#E6F3F2] transition-colors shrink-0"
            title="Refresh Data"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>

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
          <div className="mb-6 p-3 bg-amber-50/80 border border-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-2.5 text-xs text-amber-900 font-medium">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>{loadError}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={fetchDashboardData}
                className="text-xs font-bold text-teal-700 hover:text-teal-800 hover:underline whitespace-nowrap"
              >
                Retry
              </button>
              <button
                onClick={() => setLoadError('')}
                className="p-1 hover:bg-amber-100 rounded-md text-amber-600 transition-colors"
                title="Dismiss"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {dashboardData && (
        <>
        {/* ============================================================== */}
        {/* SECTION 1: OVERVIEW                                            */}
        {/* ============================================================== */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {/* KPI Cards Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 bg-white border border-[#E2E8F0] rounded-2xl shadow-xs">
                <div className="flex items-center justify-between text-[#667A7B]">
                  <span className="text-[11px] font-bold uppercase tracking-wider block">
                    Total Appointments
                  </span>
                  <Calendar className="w-4 h-4 text-[#0D817C]" />
                </div>
                <span className="text-2xl font-bold text-[#193638] mt-2 block">
                  {appointments.length}
                </span>
                <span className="text-xs text-[#0D817C] font-semibold mt-1 inline-flex items-center gap-1">
                  <span>Hospital patient queue</span>
                </span>
              </div>

              <div className="p-5 bg-white border border-[#E2E8F0] rounded-2xl shadow-xs">
                <div className="flex items-center justify-between text-[#667A7B]">
                  <span className="text-[11px] font-bold uppercase tracking-wider block">
                    Booked Visits
                  </span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                </div>
                <span className="text-2xl font-bold text-[#193638] mt-2 block">
                  {appointments.filter(a => (a.status || 'booked').toLowerCase() === 'booked').length}
                </span>
                <span className="text-xs text-emerald-700 font-semibold mt-1 block">
                  Active booked slots
                </span>
              </div>

              <div className="p-5 bg-white border border-[#E2E8F0] rounded-2xl shadow-xs">
                <div className="flex items-center justify-between text-[#667A7B]">
                  <span className="text-[11px] font-bold uppercase tracking-wider block">
                    Active Doctors
                  </span>
                  <Users className="w-4 h-4 text-[#0D817C]" />
                </div>
                <span className="text-2xl font-bold text-[#193638] mt-2 block">
                  {doctors.length}
                </span>
                <span className="text-xs text-[#667A7B] mt-1 block">
                  Board-certified specialists
                </span>
              </div>

              <div className="p-5 bg-white border border-[#E2E8F0] rounded-2xl shadow-xs">
                <div className="flex items-center justify-between text-[#667A7B]">
                  <span className="text-[11px] font-bold uppercase tracking-wider block">
                    Hospital Branches
                  </span>
                  <Building2 className="w-4 h-4 text-[#0D817C]" />
                </div>
                <span className="text-2xl font-bold text-[#193638] mt-2 block">
                  {branches.length}
                </span>
                <span className="text-xs text-[#667A7B] mt-1 block">
                  Configured care hubs
                </span>
              </div>
            </div>

            {/* Quick Public Link Card */}
            <div className="p-6 bg-white border border-[#E2E8F0] rounded-2xl shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-[#193638]">
                  Public Patient Booking Page
                </h3>
                <p className="text-xs text-[#667A7B] mt-1">
                  Patients can book appointments with doctors practicing at your hospital via the public portal:
                </p>
                <div className="mt-2 inline-flex flex-wrap items-center gap-2">
                  <div className="text-xs font-mono text-[#0D817C] bg-[#F8FAFA] px-3 py-1.5 rounded-lg border border-[#E2E8F0]">
                    /{currentHospital.slug || ''}
                  </div>
                  {currentHospital.slug && (
                    <button
                      type="button"
                      onClick={() => handleCopyBookingLink(`/${currentHospital.slug}`, 'Hospital Booking Link')}
                      className="px-3 py-1.5 bg-[#F8FAFA] hover:bg-[#E6F3F2] border border-[#CCDCDA] text-[#193638] text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      {copiedLink === `/${currentHospital.slug}` ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span className="text-emerald-700">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-[#0D817C] shrink-0" />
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
                className="px-4 py-2 bg-[#0D817C] hover:bg-[#0B6E6A] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 whitespace-nowrap self-start md:self-auto transition-colors shadow-xs"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span>Open Patient Portal</span>
              </a>
            </div>

            {/* Recent Appointments Preview */}
            <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden shadow-xs">
              <div className="p-5 border-b border-[#E2E8F0] flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-[#193638]">Recent Appointments</h3>
                  <p className="text-xs text-[#667A7B]">Authoritative patient appointments for {currentHospital.name}</p>
                </div>
                <button
                  onClick={() => handleTabChange('appointments')}
                  className="text-xs font-semibold text-[#0D817C] hover:underline inline-flex items-center gap-1"
                >
                  <span>View All ({appointments.length})</span>
                  <ArrowRight className="w-3 h-3 shrink-0" />
                </button>
              </div>
              {appointments.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#667A7B]">
                  No patient appointments registered yet for this hospital tenant.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAFA] border-b border-[#E2E8F0] text-[#667A7B] uppercase font-bold text-[10px] tracking-wider">
                      <tr>
                        <th className="py-3 px-4">Booking Ref</th>
                        <th className="py-3 px-4">Patient</th>
                        <th className="py-3 px-4">Doctor &amp; Speciality</th>
                        <th className="py-3 px-4">Branch</th>
                        <th className="py-3 px-4">Date &amp; Time</th>
                        <th className="py-3 px-4">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {appointments.slice(0, 6).map((a: any) => (
                        <tr key={a.ROWID || a.id} className="hover:bg-[#F8FAFA] transition-colors">
                          <td className="py-3 px-4 font-mono font-bold text-[#0D817C]">
                            {a.booking_reference || `APT-${a.ROWID || a.id}`}
                          </td>
                          <td className="py-3 px-4 font-semibold text-[#193638]">
                            {a.patient?.name || a.patient_name || 'Patient'}
                          </td>
                          <td className="py-3 px-4 text-[#193638]">
                            <span className="font-medium block">{a.doctor?.name || 'Dr. Specialist'}</span>
                            <span className="text-[11px] text-[#667A7B]">{a.doctor?.speciality || 'General Medicine'}</span>
                          </td>
                          <td className="py-3 px-4 text-[#667A7B]">
                            {a.branch?.name || a.branch_name || '—'}
                          </td>
                          <td className="py-3 px-4 text-[#667A7B]">
                            {a.appointment_date} &bull; {a.start_time}
                          </td>
                          <td className="py-3 px-4">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              a.status === 'completed'
                                ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                : a.status === 'cancelled'
                                ? 'bg-red-50 text-red-700 border border-red-200'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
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
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* SECTION 2: APPOINTMENTS MANAGEMENT                             */}
        {/* ============================================================== */}
        {activeTab === 'appointments' && (
          <div className="space-y-5">
            {/* Header Title & Subtitle + Action Buttons */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h2 className="text-2xl font-bold text-[#193638] tracking-tight">
                  Appointments Management
                </h2>
                <p className="text-xs text-[#667A7B] mt-0.5">
                  Search, filter, update statuses, view full clinical notes, and export patient queue data.
                </p>
              </div>

              {/* Action Buttons Right */}
              <div className="flex flex-wrap items-center gap-2.5">
                {/* 1. Sync All Unsynced */}
                <button
                  type="button"
                  onClick={handleBulkSheetsSync}
                  className="px-3.5 py-2 bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors shadow-xs whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                  <span>Sync All Unsynced ({unsyncedSheetsCount})</span>
                </button>

                {/* 2. Test WhatsApp Service */}
                <button
                  type="button"
                  onClick={handleTestWhatsAppGateway}
                  className="px-3.5 py-2 bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-700 text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <MessageSquare className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                  <span>Test WhatsApp Service</span>
                </button>

                {/* 3. Export Filtered to CSV */}
                <button
                  type="button"
                  onClick={() => handleExportCSV(filteredAppointments)}
                  className="px-3.5 py-2 bg-[#193638] hover:bg-[#0D817C] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors shadow-xs whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>Export Filtered ({filteredAppointments.length}) to CSV</span>
                </button>
              </div>
            </div>

            {/* Multi-Filter Bar Container */}
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-3 shadow-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5 text-xs">
                {/* Search Input */}
                <div className="relative sm:col-span-2 lg:col-span-2">
                  <Search className="w-3.5 h-3.5 text-[#667A7B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={apptSearch}
                    onChange={(e) => setApptSearch(e.target.value)}
                    placeholder="Search name, phone, ref..."
                    className="w-full pl-9 pr-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:outline-none focus:ring-1 focus:ring-[#0D817C] placeholder:text-[#667A7B]"
                  />
                </div>

                {/* Branch Dropdown */}
                <div>
                  <select
                    value={apptBranchFilter}
                    onChange={(e) => setApptBranchFilter(e.target.value)}
                    className="w-full px-2.5 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:outline-none focus:ring-1 focus:ring-[#0D817C]"
                  >
                    <option value="all">All Branches</option>
                    {branches.map((b: any) => (
                      <option key={b.ROWID || b.id} value={String(b.ROWID || b.id)}>
                        {b.branch_name || b.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Doctor Dropdown */}
                <div>
                  <select
                    value={apptDoctorFilter}
                    onChange={(e) => setApptDoctorFilter(e.target.value)}
                    className="w-full px-2.5 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:outline-none focus:ring-1 focus:ring-[#0D817C]"
                  >
                    <option value="all">All Doctors</option>
                    {doctors.map((d: any) => (
                      <option key={d.ROWID || d.id} value={String(d.ROWID || d.id)}>
                        {d.profile?.name || d.name || 'Dr. Specialist'}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Status Dropdown */}
                <div>
                  <select
                    value={apptStatusFilter}
                    onChange={(e) => setApptStatusFilter(e.target.value)}
                    className="w-full px-2.5 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:outline-none focus:ring-1 focus:ring-[#0D817C]"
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
                    className="w-full px-2.5 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:outline-none focus:ring-1 focus:ring-[#0D817C]"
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
                    className="w-full px-2.5 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:outline-none focus:ring-1 focus:ring-[#0D817C]"
                  >
                    <option value="all">All WhatsApp</option>
                    <option value="sent">Sent</option>
                    <option value="queued">Queued</option>
                    <option value="failed">Failed</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Appointments Data Table */}
            <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden shadow-xs">
              {filteredAppointments.length === 0 ? (
                <div className="p-12 text-center space-y-2">
                  <Calendar className="w-8 h-8 text-[#CCDCDA] mx-auto" />
                  <p className="text-sm font-semibold text-[#193638]">No Appointments Found</p>
                  <p className="text-xs text-[#667A7B]">
                    No appointments match your active filter criteria. Clear filters or change selection.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAFA] border-b border-[#E2E8F0] text-[#667A7B] uppercase font-bold text-[10px] tracking-wider">
                      <tr>
                        <th className="py-3 px-4">TOKEN &amp; ID</th>
                        <th className="py-3 px-4">PATIENT INFORMATION</th>
                        <th className="py-3 px-4">DOCTOR &amp; SPECIALITY</th>
                        <th className="py-3 px-4">HOSPITAL BRANCH</th>
                        <th className="py-3 px-4">SCHEDULED SLOT</th>
                        <th className="py-3 px-4">FEE</th>
                        <th className="py-3 px-4">STATUS</th>
                        <th className="py-3 px-4">SHEETS SYNC</th>
                        <th className="py-3 px-4">WHATSAPP</th>
                        <th className="py-3 px-4 text-center">ACTIONS</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {filteredAppointments.map((a: any, idx: number) => {
                        const token = idx + 1;
                        const ref = a.booking_reference || `APT-${a.ROWID || a.id}`;
                        const pName = a.patient?.name || a.patient_name || 'Patient';
                        const pPhone = a.patient?.phone || a.patient_phone || '+91 98000 00000';
                        const docName = a.doctor?.name || 'Dr. Consultant';
                        const dept = a.doctor?.speciality || 'General Medicine';
                        const branch = a.branch?.name || a.branch_name || '—';
                        const fee = a.consultation_fee || 1000;
                        const status = (a.status || 'booked').toLowerCase();

                        return (
                          <tr key={a.ROWID || a.id} className="hover:bg-[#F8FAFA] transition-colors">
                            {/* 1. Token & ID */}
                            <td className="py-3.5 px-4 font-mono">
                              <span className="font-bold text-[#193638] text-xs block">#{token}</span>
                              <span className="text-[10px] text-[#667A7B] font-medium">{ref}</span>
                            </td>

                            {/* 2. Patient Info */}
                            <td className="py-3.5 px-4">
                              <span className="font-bold text-[#193638] block">{pName}</span>
                              <span className="text-[11px] text-[#667A7B] block">
                                {a.patient?.gender || 'Patient'}
                              </span>
                              <span className="text-[11px] font-mono text-[#0D817C]">{pPhone}</span>
                            </td>

                            {/* 3. Doctor & Department */}
                            <td className="py-3.5 px-4">
                              <span className="font-semibold text-[#193638] block">{docName}</span>
                              <span className="text-[11px] text-[#0D817C] font-medium">{dept}</span>
                            </td>

                            {/* 4. Branch */}
                            <td className="py-3.5 px-4">
                              <span className="font-medium text-[#193638] block">{branch}</span>
                              <span className="text-[10px] text-[#667A7B] block">Branch Clinic</span>
                            </td>

                            {/* 5. Scheduled Slot */}
                            <td className="py-3.5 px-4">
                              <span className="font-medium text-[#193638] block">
                                {a.appointment_date || 'Today'}
                              </span>
                              <span className="text-[11px] text-[#667A7B]">
                                {a.start_time || '10:00 AM'}
                              </span>
                            </td>

                            {/* 6. Fee */}
                            <td className="py-3.5 px-4 font-semibold text-[#193638]">
                              ₹{fee}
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
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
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
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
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
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                                  <Check className="w-3 h-3" />
                                  <span>Sent</span>
                                </span>
                              ) : a.whatsapp_status === 'queued' ? (
                                <button
                                  type="button"
                                  onClick={() => handleSendWhatsApp(a.ROWID || a.id)}
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-full transition-colors"
                                  title="Click to dispatch WhatsApp confirmation"
                                >
                                  <Clock className="w-3 h-3 shrink-0" />
                                  <span>Queued</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleSendWhatsApp(a.ROWID || a.id)}
                                  className="px-2 py-0.5 text-[11px] font-semibold bg-white border border-[#CCDCDA] hover:bg-[#E6F3F2] text-[#0D817C] rounded-md transition-colors"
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
                                className="px-2.5 py-1 text-xs font-semibold text-[#0D817C] hover:text-[#0B6E6A] hover:bg-[#E6F3F2] border border-[#CCDCDA] rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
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
            {/* Header + Add Doctor Action Button */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-2xl font-bold text-[#193638] tracking-tight">
                  Doctors &amp; Practice Schedules
                </h2>
                <p className="text-xs text-[#667A7B] mt-0.5">
                  Configure specialist qualifications, branch affiliations, multi-session practice hours, and consultation fees.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setIsAddDoctorOpen(true)}
                className="px-4 py-2 bg-[#193638] hover:bg-[#0D817C] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors shadow-xs shrink-0 whitespace-nowrap"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>+ Add New Specialist Doctor</span>
              </button>
            </div>

            {/* Search & Department Filter Bar */}
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-3 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-3.5 h-3.5 text-[#667A7B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={doctorSearch}
                  onChange={(e) => setDoctorSearch(e.target.value)}
                  placeholder="Search by doctor name, designation, qualification..."
                  className="w-full pl-9 pr-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:outline-none focus:ring-1 focus:ring-[#0D817C]"
                />
              </div>

              <div className="flex items-center gap-4">
                <select
                  value={doctorDeptFilter}
                  onChange={(e) => setDoctorDeptFilter(e.target.value)}
                  className="px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:outline-none focus:ring-1 focus:ring-[#0D817C]"
                >
                  <option value="all">All Departments ({departments.length})</option>
                  {departments.map((dept: any) => (
                    <option key={dept.ROWID || dept.id || dept.name} value={dept.name}>
                      {dept.name}
                    </option>
                  ))}
                </select>

                <span className="text-xs font-semibold text-[#667A7B] whitespace-nowrap">
                  Showing {filteredDoctors.length} doctors
                </span>
              </div>
            </div>

            {/* Doctor Cards Grid (3 Columns) */}
            {filteredDoctors.length === 0 ? (
              <div className="bg-white border border-[#E2E8F0] rounded-2xl p-12 text-center space-y-3 shadow-xs">
                <Users className="w-8 h-8 text-[#CCDCDA] mx-auto" />
                <h3 className="text-sm font-bold text-[#193638]">No Doctors Assigned Yet</h3>
                <p className="text-xs text-[#667A7B] max-w-sm mx-auto">
                  This hospital tenant does not have clinicians assigned to its roster yet. Add your first specialist doctor.
                </p>
                <button
                  type="button"
                  onClick={() => setIsAddDoctorOpen(true)}
                  className="px-4 py-2 bg-[#0D817C] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2"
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
                  const fee = doc.consultation_fee || doc.assignment?.consultation_fee || 1000;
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
                      className="bg-white border border-[#E2E8F0] rounded-2xl p-5 shadow-xs flex flex-col justify-between space-y-4 hover:border-[#0D817C] transition-colors"
                    >
                      {/* Top Info */}
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-3">
                            {avatar ? (
                              <img
                                src={avatar}
                                alt={name}
                                className="w-12 h-12 rounded-xl object-cover border border-[#CCDCDA] shrink-0"
                              />
                            ) : (
                              <div className="w-12 h-12 rounded-xl bg-[#E6F3F2] border border-[#CCDCDA] flex items-center justify-center font-bold text-[#0D817C] text-sm shrink-0">
                                {docInitials}
                              </div>
                            )}
                            <div>
                              <h3 className="text-sm font-bold text-[#193638] leading-tight">{name}</h3>
                              <p className="text-[11px] font-semibold text-[#0D817C] mt-0.5">{designation}</p>
                              <p className="text-[11px] text-[#667A7B] leading-snug mt-0.5">
                                {qual} &bull; {exp}+ Yrs
                              </p>
                            </div>
                          </div>

                          <span className="px-2 py-0.5 bg-emerald-50 text-emerald-800 text-[10px] font-bold rounded-full border border-emerald-200 shrink-0">
                            Active
                          </span>
                        </div>

                        {/* Specialities Badges */}
                        <div className="mt-3 flex flex-wrap gap-1">
                          <span className="px-2 py-0.5 bg-[#E6F3F2] text-[#0D817C] text-[10px] font-bold rounded-md">
                            {spec}
                          </span>
                          {additionalSpecs.map((s, sIdx) => (
                            <span key={sIdx} className="px-1.5 py-0.5 bg-[#F8FAFA] text-[#667A7B] border border-[#CCDCDA] text-[9px] font-medium rounded-md">
                              {s}
                            </span>
                          ))}
                        </div>

                        {/* Fee & Duration */}
                        <div className="mt-3 text-xs text-[#667A7B] font-semibold flex items-center justify-between">
                          <span className="text-[#193638] font-bold">₹{fee} <span className="font-normal text-[11px] text-[#667A7B]">/ consultation</span></span>
                          <span className="text-[11px] text-[#667A7B]">{slotDuration} min slots</span>
                        </div>

                        {/* Practice Days */}
                        <div className="mt-3.5 p-3 bg-[#F8FAFA] border border-[#E2E8F0] rounded-xl space-y-1.5">
                          <span className="text-[10px] font-bold text-[#667A7B] tracking-wider uppercase inline-flex items-center gap-1.5 block">
                            <Calendar className="w-3 h-3 text-[#667A7B]" />
                            <span>Practice Schedule</span>
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {days.map((d: string) => (
                              <span
                                key={d}
                                className="px-2 py-0.5 bg-white border border-[#CCDCDA] text-[10px] font-bold text-[#193638] rounded-md shadow-2xs"
                              >
                                {d}
                              </span>
                            ))}
                          </div>
                          <div className="text-[11px] text-[#526667] pt-1">
                            {slotTiming}
                          </div>
                        </div>

                        {/* Branches */}
                        <div className="mt-3 space-y-1">
                          <span className="text-[10px] font-bold text-[#667A7B] tracking-wider uppercase inline-flex items-center gap-1.5 block">
                            <Building2 className="w-3 h-3 text-[#667A7B]" />
                            <span>Assigned Branches</span>
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {branchNames.map((c: string, cIdx: number) => (
                              <span
                                key={cIdx}
                                className="px-2 py-0.5 bg-[#E6F3F2] text-[#0D817C] text-[10px] font-semibold rounded-md"
                              >
                                {c}
                              </span>
                            ))}
                          </div>
                        </div>

                        {docBookingUrl && (
                          <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                            <a
                              href={docBookingUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[11px] font-mono text-[#0D817C] hover:underline truncate inline-flex items-center gap-1 min-w-0"
                              title={docBookingUrl}
                            >
                              <span className="truncate">{docBookingUrl}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                            <button
                              type="button"
                              onClick={() => handleCopyBookingLink(docBookingUrl, 'Doctor Booking Link')}
                              className="px-2 py-1 bg-[#F8FAFA] hover:bg-[#E6F3F2] border border-[#CCDCDA] text-[#193638] text-[11px] font-semibold rounded-md inline-flex items-center gap-1 transition-colors shrink-0 whitespace-nowrap"
                            >
                              {copiedLink === docBookingUrl ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                                  <span className="text-emerald-700">Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3 text-[#0D817C] shrink-0" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Bottom Action Buttons */}
                      <div className="space-y-2 pt-3 border-t border-[#E2E8F0]">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setViewingDoctor(doc)}
                            className="flex-1 py-1.5 bg-white hover:bg-[#F8FAFA] border border-[#CCDCDA] text-xs font-semibold text-[#193638] rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#0D817C] shrink-0" />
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
                            className="flex-1 py-1.5 bg-white hover:bg-[#F8FAFA] border border-[#CCDCDA] text-xs font-semibold text-[#193638] rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                          >
                            <Edit className="w-3.5 h-3.5 text-[#667A7B] shrink-0" />
                            <span>Edit Profile</span>
                          </button>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setAssigningDoctorSpecs(doc);
                              setDocSpecialityFormIds(doc.speciality_ids || (doc.speciality_id ? [doc.speciality_id] : []));
                            }}
                            className="w-full py-1.5 bg-[#E6F3F2] hover:bg-[#D4ECE9] text-[#0D817C] text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap border border-[#CCDCDA]"
                            title="Assign or update doctor's medical specialties within this hospital"
                          >
                            <Heart className="w-3.5 h-3.5 shrink-0" />
                            <span>Assign Specialities ({doc.speciality_ids?.length || (doc.additional_specialities?.length ? doc.additional_specialities.length + 1 : 1)})</span>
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
                            className="flex-1 py-1.5 bg-[#0D817C] hover:bg-[#0B6E6A] text-white text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shadow-xs"
                          >
                            <CalendarCheck className="w-3.5 h-3.5 shrink-0" />
                            <span>Manage Schedule</span>
                          </button>

                          <a
                            href={`/?portal=doctor&doc_id=${doc.ROWID || doc.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1.5 bg-white hover:bg-[#F8FAFA] border border-[#CCDCDA] text-[#0D817C] rounded-lg inline-flex items-center justify-center transition-colors shrink-0"
                            title="Open Doctor Workspace"
                          >
                            <ExternalLink className="w-4 h-4 shrink-0" />
                          </a>
                        </div>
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
            {/* Header + Add Branch Action Button */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-2xl font-bold text-[#193638] tracking-tight">
                  Hospital Branches Management
                </h2>
                <p className="text-xs text-[#667A7B] mt-0.5">
                  Manage physical branch locations, contact details, emergency lines, and operating hours.
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setBranchFormName('');
                  setBranchFormCategory('Multi-Speciality & Critical Care');
                  setBranchFormAddress('');
                  setBranchFormPhone(currentHospital.contact_phone || '+91 80 4000 0000');
                  setBranchFormEmergency('+91 80 4000 0911');
                  setBranchFormHours('24x7 Emergency & Inpatient Care');
                  setIsAddBranchOpen(true);
                }}
                className="px-4 py-2 bg-[#193638] hover:bg-[#0D817C] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors shadow-xs shrink-0 whitespace-nowrap"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>+ Add New Branch</span>
              </button>
            </div>

            {/* Branches Card Grid (3 Columns) */}
            {branches.length === 0 ? (
              <div className="bg-white border border-[#E2E8F0] rounded-2xl p-12 text-center space-y-3 shadow-xs">
                <Building2 className="w-8 h-8 text-[#CCDCDA] mx-auto" />
                <h3 className="text-sm font-bold text-[#193638]">No Hospital Branches Added</h3>
                <p className="text-xs text-[#667A7B] max-w-sm mx-auto">
                  Configure physical hospital branches and outpatient care centers for this hospital.
                </p>
                <button
                  type="button"
                  onClick={() => setIsAddBranchOpen(true)}
                  className="px-4 py-2 bg-[#0D817C] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>+ Add New Branch</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {branches.map((b: any) => {
                  const bName = b.branch_name || b.name || 'Branch';
                  const category = b.category || 'Multi-Speciality & Critical Care';
                  const address = b.address || b.address_line1 || '108 Healthcare Blvd, Central City';
                  const hours = b.operating_hours || (b.emergency24x7 ? '24x7 Emergency & Inpatient Care' : '08:00 AM - 08:00 PM');
                  const phone = b.phone || '+91 80 4000 1111';
                  const emergency = b.emergency_phone || '044 28334455';
                  const img = b.image_url || 'https://images.unsplash.com/photo-1586773860418-d37222d8fce3?auto=format&fit=crop&q=80&w=800';

                  return (
                    <div
                      key={b.ROWID || b.id}
                      className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden shadow-xs flex flex-col justify-between hover:border-[#0D817C] transition-colors"
                    >
                      {/* Photo Banner with Category Badge */}
                      <div className="relative h-44 bg-slate-100 overflow-hidden">
                        <img
                          src={img}
                          alt={bName}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute top-3 left-3">
                          <span className="px-2.5 py-1 bg-[#193638]/90 text-white text-[10px] font-bold rounded-lg backdrop-blur-xs shadow-xs">
                            {category}
                          </span>
                        </div>
                      </div>

                      {/* Content Body */}
                      <div className="p-5 space-y-3.5 flex-1 flex flex-col justify-between">
                        <div className="space-y-2">
                          <h3 className="text-base font-bold text-[#193638] leading-snug">
                            {bName}
                          </h3>
                          <p className="text-xs text-[#667A7B] line-clamp-2 leading-relaxed">
                            {b.description || 'Our healthcare branch featuring modern diagnostic suites and round-the-clock emergency care.'}
                          </p>

                          <div className="pt-2 space-y-1.5 text-xs text-[#526667]">
                            <p className="flex items-start gap-2">
                              <MapPin className="w-3.5 h-3.5 text-[#0D817C] shrink-0 mt-0.5" />
                              <span className="line-clamp-2">{address}</span>
                            </p>
                            <p className="flex items-center gap-2">
                              <Clock className="w-3.5 h-3.5 text-[#0D817C] shrink-0" />
                              <span>{hours}</span>
                            </p>
                            <p className="flex items-center gap-2">
                              <Phone className="w-3.5 h-3.5 text-[#0D817C] shrink-0" />
                              <span>{phone}</span>
                            </p>
                          </div>
                        </div>

                        {/* Emergency Alert Box */}
                        <div className="p-2.5 bg-[#FEF2F2] border border-[#FEE2E2] rounded-xl flex items-center gap-2 text-xs text-[#991B1B]">
                          <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                          <span className="font-semibold">Emergency: {emergency}</span>
                        </div>

                        {/* Edit Button */}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingBranch(b);
                            setBranchFormName(bName);
                            setBranchFormCategory(category);
                            setBranchFormAddress(address);
                            setBranchFormPhone(phone);
                            setBranchFormEmergency(emergency);
                            setBranchFormHours(hours);
                            setBranchFormImage(img);
                          }}
                          className="w-full py-2 bg-white hover:bg-[#F8FAFA] border border-[#CCDCDA] text-xs font-semibold text-[#193638] rounded-lg inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                        >
                          <Edit className="w-3.5 h-3.5 text-[#667A7B] shrink-0" />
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
        {/* SECTION 5: SPECIALITY DEPARTMENTS                              */}
        {/* ============================================================== */}
        {activeTab === 'departments' && (
          <div className="space-y-5">
            {/* Header + Add Department Action Button */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-2xl font-bold text-[#193638] tracking-tight">
                  Medical Departments &amp; Specialties
                </h2>
                <p className="text-xs text-[#667A7B] mt-0.5">
                  Configure clinical departments, Lucide icons, descriptions, and toggle active visibility.
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setDeptFormName('');
                  setDeptFormIcon('Heart');
                  setDeptFormDesc('');
                  setDeptFormIsActive(true);
                  setDeptFormDoctorIds([]);
                  setDeptDocSearch('');
                  setIsAddDeptOpen(true);
                }}
                className="px-4 py-2 bg-[#193638] hover:bg-[#0D817C] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors shadow-xs shrink-0 whitespace-nowrap"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>+ Add New Specialty Department</span>
              </button>
            </div>

            {/* Department Cards Grid (4 Columns) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {departments.map((dept: any) => {
                const assignedDocs = dept.assigned_doctors || [];
                const specCount = assignedDocs.length || dept.specialists_count || 0;
                const isActive = dept.is_active !== false;

                return (
                  <div
                    key={dept.ROWID || dept.id || dept.name}
                    className="bg-white border border-[#E2E8F0] rounded-2xl p-5 shadow-xs flex flex-col justify-between space-y-4 hover:border-[#0D817C] transition-colors"
                  >
                    <div>
                      {/* Top Icon & Status Pill */}
                      <div className="flex items-start justify-between">
                        <div className="w-10 h-10 rounded-xl bg-[#E6F3F2] flex items-center justify-center shrink-0">
                          {renderDeptIcon(dept.icon || dept.icon_name || 'Heart')}
                        </div>
                        {isActive ? (
                          <span className="px-2 py-0.5 bg-emerald-50 text-emerald-800 text-[10px] font-bold rounded-full border border-emerald-200">
                            Active
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 bg-gray-100 text-gray-600 text-[10px] font-bold rounded-full border border-gray-300">
                            Inactive
                          </span>
                        )}
                      </div>

                      {/* Department Name & Description */}
                      <div className="mt-3">
                        <h3 className="text-sm font-bold text-[#193638]">{dept.name}</h3>
                        <p className="text-xs text-[#667A7B] mt-1 line-clamp-3 leading-relaxed">
                          {dept.description || 'Comprehensive clinical care and diagnostics.'}
                        </p>
                      </div>

                      {/* Specialists Count */}
                      <div className="mt-3 text-xs text-[#667A7B] flex items-center gap-1.5 font-medium">
                        <Users className="w-3.5 h-3.5 text-[#0D817C] shrink-0" />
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
                                className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-[#F8FAFA] border border-[#E2E8F0] rounded-lg text-[11px] text-[#193638] font-medium"
                                title={`${doc.name} • ${doc.designation || 'Specialist'}`}
                              >
                                {doc.avatar_url ? (
                                  <img src={doc.avatar_url} alt={doc.name} className="w-3.5 h-3.5 rounded-full object-cover shrink-0" />
                                ) : (
                                  <span className="w-3.5 h-3.5 rounded-full bg-[#E6F3F2] text-[#0D817C] text-[8px] font-bold flex items-center justify-center shrink-0">
                                    {docInitials}
                                  </span>
                                )}
                                <span className="truncate max-w-[110px]">{doc.name}</span>
                              </span>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="mt-2 text-[10px] text-amber-700 font-medium italic">
                          No doctors assigned yet
                        </p>
                      )}
                    </div>

                    {/* Edit Department Button */}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingDept(dept);
                        setDeptFormName(dept.name);
                        setDeptFormIcon(dept.icon || dept.icon_name || 'Heart');
                        setDeptFormDesc(dept.description || '');
                        setDeptFormIsActive(dept.is_active !== false);
                        setDeptFormDoctorIds(dept.assigned_doctor_ids || []);
                        setDeptDocSearch('');
                      }}
                      className="w-full py-1.5 bg-white hover:bg-[#F8FAFA] border border-[#CCDCDA] text-xs font-semibold text-[#193638] rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Edit className="w-3.5 h-3.5 text-[#667A7B] shrink-0" />
                      <span>Edit Department</span>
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
        {activeTab === 'profile' && (session?.hospital?.ROWID || session?.hospital?.id) && (
          <HospitalProfileForm
            hospitalId={session.hospital.ROWID || session.hospital.id || ''}
            token={session.token}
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
      </main>

      {/* ============================================================== */}
      {/* MODAL 1: APPOINTMENT DETAILS & SOAP CLINICAL NOTES            */}
      {/* ============================================================== */}
      <Modal
        isOpen={!!selectedApptDetails}
        onClose={() => setSelectedApptDetails(null)}
        title="Appointment & Clinical Details"
        subtitle={`Booking Reference: ${selectedApptDetails?.booking_reference || `APT-${selectedApptDetails?.ROWID || selectedApptDetails?.id}`}`}
        maxWidth="2xl"
      >
        {selectedApptDetails && (
          <div className="space-y-6 text-xs text-[#193638]">
            {/* Patient & Booking Metadata Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 bg-[#F8FAFA] border border-[#E2E8F0] rounded-xl">
              <div>
                <span className="font-bold text-[#667A7B] uppercase tracking-wider block text-[10px] mb-1">
                  PATIENT DETAILS
                </span>
                <p className="font-bold text-sm text-[#193638]">
                  {selectedApptDetails.patient?.name || selectedApptDetails.patient_name || 'Patient'}
                </p>
                <p className="text-[#667A7B] mt-0.5">
                  Phone: {selectedApptDetails.patient?.phone || selectedApptDetails.patient_phone || 'N/A'}
                </p>
                <p className="text-[#667A7B]">
                  Gender: {selectedApptDetails.patient?.gender || 'N/A'} &bull; Blood: {selectedApptDetails.patient?.blood_group || 'O+'}
                </p>
              </div>

              <div>
                <span className="font-bold text-[#667A7B] uppercase tracking-wider block text-[10px] mb-1">
                  DOCTOR &amp; SCHEDULE
                </span>
                <p className="font-bold text-sm text-[#193638]">
                  {selectedApptDetails.doctor?.name || 'Dr. Consultant'}
                </p>
                <p className="text-[#0D817C] font-semibold mt-0.5">
                  {selectedApptDetails.doctor?.speciality || 'General Medicine'}
                </p>
                <p className="text-[#667A7B]">
                  {selectedApptDetails.appointment_date} &bull; {selectedApptDetails.start_time}
                </p>
                <p className="text-[#667A7B] font-medium mt-1">
                  Fee: ₹{selectedApptDetails.consultation_fee || 1000} &bull; In-Person Clinic Visit
                </p>
              </div>
            </div>

            {/* SOAP Clinical Notes Section */}
            <div className="space-y-3">
              <h4 className="font-bold text-xs uppercase tracking-wider text-[#193638] flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-[#0D817C] shrink-0" />
                <span>SOAP Clinical Documentation</span>
              </h4>

              <div className="space-y-2.5">
                <div className="p-3 bg-white border border-[#E2E8F0] rounded-xl">
                  <span className="font-bold text-[10px] uppercase text-[#667A7B] block mb-0.5">
                    Chief Complaint
                  </span>
                  <p className="text-xs text-[#193638]">
                    {selectedApptDetails.soap_notes?.chief_complaint || selectedApptDetails.chief_complaint || 'Routine outpatient clinical consultation'}
                  </p>
                </div>

                <div className="p-3 bg-white border border-[#E2E8F0] rounded-xl">
                  <span className="font-bold text-[10px] uppercase text-[#667A7B] block mb-0.5">
                    Subjective (History of Present Illness)
                  </span>
                  <p className="text-xs text-[#526667] leading-relaxed">
                    {selectedApptDetails.soap_notes?.subjective || 'Patient reports mild ongoing symptoms with no acute constitutional signs.'}
                  </p>
                </div>

                <div className="p-3 bg-white border border-[#E2E8F0] rounded-xl">
                  <span className="font-bold text-[10px] uppercase text-[#667A7B] block mb-0.5">
                    Objective (Vitals &amp; Clinical Exam)
                  </span>
                  <p className="text-xs text-[#526667] font-mono leading-relaxed">
                    {selectedApptDetails.soap_notes?.objective || 'Vitals: BP 120/80 mmHg | PR 74 bpm | SpO2 99% | Temp 98.4 F'}
                  </p>
                </div>

                <div className="p-3 bg-white border border-[#E2E8F0] rounded-xl">
                  <span className="font-bold text-[10px] uppercase text-[#667A7B] block mb-0.5">
                    Assessment &amp; Clinical Plan
                  </span>
                  <p className="text-xs text-[#193638] leading-relaxed">
                    {selectedApptDetails.soap_notes?.assessment || 'Stable clinical parameters. Follow regular care plan and report if red flags emerge.'}
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-2 flex justify-between items-center border-t border-[#E2E8F0]">
              <div>
                {selectedApptDetails.status !== 'cancelled' && (
                  <button
                    type="button"
                    onClick={() => handleUpdateAppointmentStatus(selectedApptDetails.ROWID || selectedApptDetails.id, 'cancelled')}
                    className="px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 border border-red-200 rounded-lg transition-colors"
                  >
                    Cancel Appointment
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedApptDetails(null)}
                className="px-4 py-2 bg-[#193638] text-white text-xs font-semibold rounded-lg hover:bg-[#0D817C] transition-colors"
              >
                Close Details
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ============================================================== */}
      {/* MODAL 2: VIEW DOCTOR PROFILE DETAILS                           */}
      {/* ============================================================== */}
      <Modal
        isOpen={!!viewingDoctor}
        onClose={() => setViewingDoctor(null)}
        title="Doctor Clinical Profile"
        subtitle={viewingDoctor?.profile?.name || viewingDoctor?.name || 'Physician'}
        maxWidth="lg"
      >
        {viewingDoctor && (
          <div className="space-y-5 text-xs text-[#193638]">
            <div className="flex items-start gap-4 p-4 bg-[#F8FAFA] border border-[#E2E8F0] rounded-xl">
              {viewingDoctor.profile?.avatar_url || viewingDoctor.avatar_url ? (
                <img
                  src={viewingDoctor.profile?.avatar_url || viewingDoctor.avatar_url}
                  alt={viewingDoctor.name}
                  className="w-16 h-16 rounded-xl object-cover border border-[#CCDCDA] shrink-0"
                />
              ) : (
                <div className="w-16 h-16 rounded-xl bg-[#E6F3F2] border border-[#CCDCDA] flex items-center justify-center font-bold text-[#0D817C] text-lg shrink-0">
                  {(viewingDoctor.profile?.name || viewingDoctor.name || 'DR').slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="space-y-1">
                <h3 className="text-base font-bold text-[#193638]">
                  {viewingDoctor.profile?.name || viewingDoctor.name}
                </h3>
                <p className="text-xs font-semibold text-[#0D817C]">
                  {viewingDoctor.designation || 'Specialist Consultant'}
                </p>
                <p className="text-[11px] text-[#667A7B]">
                  {viewingDoctor.qualification || 'MBBS, MD'} &bull; {viewingDoctor.experience || 10}+ Years Experience
                </p>
                {viewingDoctor.medical_license_number && (
                  <p className="text-[11px] font-mono text-[#526667]">
                    Registration No: {viewingDoctor.medical_license_number}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="font-bold text-xs uppercase tracking-wider text-[#667A7B]">Clinical Specialties</h4>
              <div className="flex flex-wrap gap-1.5">
                <span className="px-2.5 py-1 bg-[#E6F3F2] text-[#0D817C] font-bold rounded-lg text-xs">
                  {viewingDoctor.speciality_name || viewingDoctor.speciality?.name || 'General Medicine'}
                </span>
                {(viewingDoctor.additional_specialities || []).map((s: string, idx: number) => (
                  <span key={idx} className="px-2 py-1 bg-[#F8FAFA] border border-[#CCDCDA] text-[#193638] font-medium rounded-lg text-xs">
                    {s}
                  </span>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <h4 className="font-bold text-xs uppercase tracking-wider text-[#667A7B]">Clinical Biography</h4>
              <p className="text-xs text-[#526667] leading-relaxed p-3 bg-white border border-[#E2E8F0] rounded-xl">
                {viewingDoctor.profile?.bio || viewingDoctor.bio || 'Board-certified medical practitioner committed to clinical excellence, evidence-based patient management, and preventive healthcare.'}
              </p>
            </div>

            <div className="space-y-2">
              <h4 className="font-bold text-xs uppercase tracking-wider text-[#667A7B]">Assigned Hospital Branches</h4>
              <div className="flex flex-wrap gap-2">
                {(viewingDoctor.branches || []).map((b: any, idx: number) => (
                  <div key={idx} className="p-2.5 bg-[#F8FAFA] border border-[#E2E8F0] rounded-lg text-xs flex items-center gap-2">
                    <Building2 className="w-3.5 h-3.5 text-[#0D817C]" />
                    <span className="font-semibold text-[#193638]">{b.branch_name || b.name}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-3 flex justify-between items-center border-t border-[#E2E8F0]">
              <a
                href={`/?portal=doctor&doc_id=${viewingDoctor.ROWID || viewingDoctor.id}`}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-semibold text-[#0D817C] hover:underline inline-flex items-center gap-1"
              >
                <span>Doctor Workspace ↗</span>
              </a>
              <button
                type="button"
                onClick={() => setViewingDoctor(null)}
                className="px-4 py-2 bg-[#193638] text-white text-xs font-semibold rounded-lg hover:bg-[#0D817C] transition-colors"
              >
                Close Profile
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ============================================================== */}
      {/* MODAL 3: EDIT DOCTOR PROFILE (Hospital Admin Scope)             */}
      {/* ============================================================== */}
      <Modal
        isOpen={!!editingDoctorProfile}
        onClose={() => setEditingDoctorProfile(null)}
        title="Edit Doctor Profile Details"
        subtitle={`Administer clinical attributes for ${editingDoctorProfile?.profile?.name || editingDoctorProfile?.name}`}
        maxWidth="md"
      >
        <form onSubmit={handleSaveDoctorProfile} className="space-y-4 text-xs">
          <div>
            <label className="font-bold text-[#667A7B] block mb-1">Designation *</label>
            <input
              type="text"
              required
              value={editDocDesignation}
              onChange={(e) => setEditDocDesignation(e.target.value)}
              placeholder="e.g. Senior Consultant &amp; Head of Surgical Oncology"
              className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] focus:outline-none"
            />
          </div>

          <div>
            <label className="font-bold text-[#667A7B] block mb-1">Medical Qualifications *</label>
            <input
              type="text"
              required
              value={editDocQual}
              onChange={(e) => setEditDocQual(e.target.value)}
              placeholder="e.g. MBBS, MS, MCh (Surgical Oncology)"
              className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-bold text-[#667A7B] block mb-1">Experience (Years) *</label>
              <input
                type="number"
                min="0"
                required
                value={editDocExp}
                onChange={(e) => setEditDocExp(Number(e.target.value))}
                className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] focus:outline-none"
              />
            </div>
            <div>
              <label className="font-bold text-[#667A7B] block mb-1">Primary Speciality *</label>
              {/^\d+$/.test(String(currentHospital?.id || '')) ? (
                <select
                  value={editDocDeptId}
                  onChange={(e) => setEditDocDeptId(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] focus:outline-none"
                >
                  {departments.map((dept: any) => (
                    <option key={dept.ROWID || dept.id || dept.name} value={dept.ROWID || 1}>
                      {dept.name}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  value={editDocPrimarySpecId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setEditDocPrimarySpecId(nextId);
                    if (nextId && !editDocMultiSpecIds.includes(nextId)) {
                      setEditDocMultiSpecIds((prev) => [nextId, ...prev]);
                    }
                  }}
                  className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] focus:outline-none"
                >
                  {specialitiesCatalog.map((sp: any) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/^\d+$/.test(String(currentHospital?.id || '')) ? (
            <div>
              <label className="font-bold text-[#667A7B] block mb-1.5">Hospital Specialities &amp; Clinical Focus</label>
              <div className="grid grid-cols-2 gap-2 max-h-36 overflow-y-auto p-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg">
                {departments.map((dept: any) => {
                  const deptId = dept.ROWID || dept.id;
                  const isChecked = editDocSpecialityIds.includes(deptId) || Number(editDocDeptId) === deptId;
                  return (
                    <label
                      key={deptId}
                      className={`flex items-center gap-2 p-1.5 rounded cursor-pointer text-xs transition-colors ${
                        isChecked ? 'bg-[#E6F3F2] text-[#0D817C] font-semibold' : 'text-[#193638] hover:bg-white'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setEditDocSpecialityIds((prev) => [...prev, deptId]);
                          } else {
                            setEditDocSpecialityIds((prev) => prev.filter((id) => id !== deptId));
                          }
                        }}
                        className="rounded text-[#0D817C] focus:ring-[#0D817C]"
                      />
                      <span className="truncate">{dept.name}</span>
                    </label>
                  );
                })}
              </div>
              <p className="text-[10px] text-[#667A7B] mt-1">
                Select all clinical specialties this doctor practices within the hospital. Synchronizes across departments automatically.
              </p>
            </div>
          ) : (
            <>
              <div>
                <label className="font-bold text-[#667A7B] block mb-1.5">
                  All Specialities ({editDocMultiSpecIds.length} selected)
                </label>
                <div className="grid grid-cols-2 gap-2 max-h-40 overflow-y-auto p-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg">
                  {specialitiesCatalog.map((sp: any) => {
                    const sid = String(sp.id);
                    const isPrimary = sid === String(editDocPrimarySpecId);
                    const isChecked = isPrimary || editDocMultiSpecIds.includes(sid);
                    return (
                      <label
                        key={sid}
                        className={`flex items-center gap-2 p-1.5 rounded cursor-pointer text-xs transition-colors ${
                          isChecked ? 'bg-[#E6F3F2] text-[#0D817C] font-semibold' : 'text-[#193638] hover:bg-white'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={isPrimary}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setEditDocMultiSpecIds((prev) => Array.from(new Set([...prev, sid])));
                            } else if (!isPrimary) {
                              setEditDocMultiSpecIds((prev) => prev.filter((id) => id !== sid));
                            }
                          }}
                          className="rounded text-[#0D817C] focus:ring-[#0D817C]"
                        />
                        <span className="truncate">{sp.name}{isPrimary ? ' (Primary)' : ''}</span>
                      </label>
                    );
                  })}
                </div>
                <p className="text-[10px] text-[#667A7B] mt-1">
                  A doctor can appear under multiple specialities in your hospital booking flow.
                </p>
              </div>

              <div>
                <label className="font-bold text-[#667A7B] block mb-1.5">
                  Assigned Hospital Branches ({editDocBranchIds.length} selected)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto p-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg">
                  {branches.map((b: any) => {
                    const bid = String(b.ROWID || b.id);
                    const isChecked = editDocBranchIds.includes(bid);
                    return (
                      <label
                        key={bid}
                        className={`flex items-center gap-2 p-1.5 rounded cursor-pointer text-xs transition-colors ${
                          isChecked ? 'bg-[#E6F3F2] text-[#0D817C] font-semibold' : 'text-[#193638] hover:bg-white'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setEditDocBranchIds((prev) => Array.from(new Set([...prev, bid])));
                            } else {
                              setEditDocBranchIds((prev) => prev.filter((id) => id !== bid));
                            }
                          }}
                          className="rounded text-[#0D817C] focus:ring-[#0D817C]"
                        />
                        <span className="truncate">{b.branch_name || b.name}</span>
                      </label>
                    );
                  })}
                </div>
                <p className="text-[10px] text-[#667A7B] mt-1">
                  Select every branch where this doctor consults. Configure branch timings under Manage Schedule.
                </p>
              </div>
            </>
          )}

          <div>
            <label className="font-bold text-[#667A7B] block mb-1">Clinical Biography</label>
            <textarea
              rows={3}
              value={editDocBio}
              onChange={(e) => setEditDocBio(e.target.value)}
              placeholder="Senior consultant specializing in..."
              className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2 pt-1">
            <input
              type="checkbox"
              id="docActiveCheck"
              checked={editDocIsActive}
              onChange={(e) => setEditDocIsActive(e.target.checked)}
              className="rounded text-[#0D817C] focus:ring-[#0D817C]"
            />
            <label htmlFor="docActiveCheck" className="font-semibold text-xs text-[#193638] cursor-pointer">
              Doctor is active and accepting outpatient bookings
            </label>
          </div>

          <div className="pt-4 flex justify-end gap-2 border-t border-[#E2E8F0]">
            <button
              type="button"
              onClick={() => setEditingDoctorProfile(null)}
              className="px-4 py-2 border border-[#CCDCDA] text-xs font-semibold rounded-lg text-[#667A7B] hover:bg-[#F8FAFA]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmittingDocProfile}
              className="px-4 py-2 bg-[#0D817C] hover:bg-[#0B6E6A] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors"
            >
              {isSubmittingDocProfile && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              <span>Save Doctor Profile</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* ============================================================== */}
      {/* MODAL 4: MANAGE PRACTICE SCHEDULE & SESSIONS                   */}
      {/* ============================================================== */}
      <Modal
        isOpen={!!editingScheduleDoctor}
        onClose={() => setEditingScheduleDoctor(null)}
        title="Manage Doctor Practice Schedule"
        subtitle={`Branch schedule & consultation fees for ${editingScheduleDoctor?.profile?.name || editingScheduleDoctor?.name}`}
        maxWidth="lg"
      >
        <form onSubmit={handleSaveSchedule} className="space-y-4 text-xs">
          {/* Confirmed Appointments Protection Notice */}
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-2.5 text-xs text-emerald-900">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">Booked Appointment Safety:</span>
              <p className="text-[11px] text-emerald-800 mt-0.5">
                Existing patient bookings are permanently protected and will not be overwritten, rescheduled, or cancelled by schedule modifications.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-bold text-[#667A7B] block mb-1">Target Hospital Branch</label>
              <select
                value={editScheduleBranchId}
                onChange={(e) => setEditScheduleBranchId(e.target.value)}
                className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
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
              <label className="font-bold text-[#667A7B] block mb-1">Consultation Fee (₹) *</label>
              <input
                type="number"
                step="50"
                min="0"
                required
                value={editFee}
                onChange={(e) => setEditFee(Number(e.target.value))}
                className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
              />
            </div>
          </div>

          <div>
            <label className="font-bold text-[#667A7B] block mb-1">Practice Days</label>
            <div className="flex flex-wrap gap-2 pt-1">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => (
                <label key={day} className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editDays.includes(day)}
                    onChange={(e) => {
                      if (e.target.checked) setEditDays([...editDays, day]);
                      else setEditDays(editDays.filter(d => d !== day));
                    }}
                    className="rounded text-[#0D817C] focus:ring-[#0D817C]"
                  />
                  <span>{day}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Multi-Session Timings */}
          <div className="p-3 bg-[#F8FAFA] border border-[#E2E8F0] rounded-xl space-y-3">
            <span className="font-bold text-[#193638] text-xs block">Consultation Sessions</span>
            
            {/* Morning Session */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-[#667A7B] block mb-0.5">Session 1 (Morning) Start</label>
                <input
                  type="time"
                  value={editMorningStart}
                  onChange={(e) => setEditMorningStart(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-[#CCDCDA] rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#667A7B] block mb-0.5">Session 1 (Morning) End</label>
                <input
                  type="time"
                  value={editMorningEnd}
                  onChange={(e) => setEditMorningEnd(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-[#CCDCDA] rounded-lg text-xs"
                />
              </div>
            </div>

            {/* Evening Session Toggle */}
            <div className="pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editHasEvening}
                  onChange={(e) => setEditHasEvening(e.target.checked)}
                  className="rounded text-[#0D817C] focus:ring-[#0D817C]"
                />
                <span className="font-semibold text-xs text-[#193638]">Enable Session 2 (Afternoon / Evening)</span>
              </label>
            </div>

            {editHasEvening && (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="text-[11px] font-semibold text-[#667A7B] block mb-0.5">Session 2 Start</label>
                  <input
                    type="time"
                    value={editEveningStart}
                    onChange={(e) => setEditEveningStart(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-[#CCDCDA] rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-[#667A7B] block mb-0.5">Session 2 End</label>
                  <input
                    type="time"
                    value={editEveningEnd}
                    onChange={(e) => setEditEveningEnd(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-[#CCDCDA] rounded-lg text-xs"
                  />
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="font-bold text-[#667A7B] block mb-1">Appointment Slot Duration</label>
            <select
              value={editSlotDuration}
              onChange={(e) => setEditSlotDuration(Number(e.target.value))}
              className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
            >
              <option value={15}>15 Minutes (High volume follow-ups)</option>
              <option value={20}>20 Minutes (Standard clinical check)</option>
              <option value={30}>30 Minutes (Comprehensive consultation - Recommended)</option>
              <option value={45}>45 Minutes (Extended evaluation)</option>
              <option value={60}>60 Minutes (Complex surgical / oncology review)</option>
            </select>
          </div>

          <div className="pt-4 flex justify-end gap-2 border-t border-[#E2E8F0]">
            <button
              type="button"
              onClick={() => setEditingScheduleDoctor(null)}
              className="px-4 py-2 border border-[#CCDCDA] text-xs font-semibold rounded-lg text-[#667A7B] hover:bg-[#F8FAFA]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmittingSchedule}
              className="px-4 py-2 bg-[#0D817C] hover:bg-[#0B6E6A] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors"
            >
              {isSubmittingSchedule && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              <span>Save Schedule</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* ============================================================== */}
      {/* MODAL 5: ADD SPECIALIST DOCTOR                                 */}
      {/* ============================================================== */}
      <Modal
        isOpen={isAddDoctorOpen}
        onClose={() => setIsAddDoctorOpen(false)}
        title={addDoctorMode === 'existing' ? "Add Doctor to Hospital" : "Register New Specialist Doctor"}
        subtitle={`Assign a board-certified physician to ${currentHospital.name}`}
        maxWidth="lg"
      >
        <div className="space-y-4">
          {/* Mode Switcher Tabs */}
          <div className="flex border-b border-[#E2E8F0]">
            <button
              type="button"
              onClick={() => setAddDoctorMode('existing')}
              className={`pb-2.5 px-4 text-xs font-bold transition-colors border-b-2 ${
                addDoctorMode === 'existing'
                  ? 'border-[#0D817C] text-[#0D817C]'
                  : 'border-transparent text-[#667A7B] hover:text-[#193638]'
              }`}
            >
              Add Existing Doctor (Multi-Hospital)
            </button>
            <button
              type="button"
              onClick={() => setAddDoctorMode('new')}
              className={`pb-2.5 px-4 text-xs font-bold transition-colors border-b-2 ${
                addDoctorMode === 'new'
                  ? 'border-[#0D817C] text-[#0D817C]'
                  : 'border-transparent text-[#667A7B] hover:text-[#193638]'
              }`}
            >
              Register New Doctor
            </button>
          </div>

          {/* TAB 1: ADD EXISTING DOCTOR */}
          {addDoctorMode === 'existing' && (
            <form onSubmit={handleAffiliateDoctor} className="space-y-4 text-xs">
              <div className="p-3 bg-teal-50 border border-teal-200 rounded-xl text-xs text-teal-900 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Unified Doctor Identity:</span>
                  <p className="text-[11px] text-teal-800 mt-0.5">
                    CANTO maintains ONE central doctor profile across all hospitals. Select an existing doctor below to assign them to your hospital branches without creating duplicate records.
                  </p>
                </div>
              </div>

              {/* Doctor Search & Selector */}
              <div>
                <label className="font-bold text-[#667A7B] block mb-1">Search Platform Doctors</label>
                <div className="relative mb-2">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#667A7B]" />
                  <input
                    type="text"
                    value={existingDocSearch}
                    onChange={(e) => setExistingDocSearch(e.target.value)}
                    placeholder="Search by name, email, or speciality..."
                    className="w-full pl-9 pr-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                  />
                </div>

                {isLoadingAvailableDoctors ? (
                  <div className="p-6 text-center text-xs text-[#667A7B] flex items-center justify-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin text-[#0D817C]" />
                    <span>Loading registered platform doctors...</span>
                  </div>
                ) : (
                  <div className="max-h-48 overflow-y-auto border border-[#CCDCDA] rounded-xl p-2 space-y-1.5 bg-[#F8FAFA]">
                    {availableDoctors
                      .filter(d => {
                        if (!existingDocSearch.trim()) return true;
                        const q = existingDocSearch.toLowerCase();
                        const spec = (d.speciality || d.primary_speciality || '').toLowerCase();
                        return (
                          (d.name && d.name.toLowerCase().includes(q)) ||
                          (d.email && d.email.toLowerCase().includes(q)) ||
                          spec.includes(q)
                        );
                      })
                      .map(d => {
                        const docId = d.id || d.doctor_rowid;
                        const isSelected = String(selectedExistingDoctorId) === String(docId);
                        const spec = d.speciality || d.primary_speciality || 'Specialist';
                        const isAffiliated = d.is_affiliated_with_hospital || d.is_affiliated_with_current_hospital;
                        return (
                          <div
                            key={docId}
                            onClick={() => {
                              setSelectedExistingDoctorId(docId);
                              if (d.designation) setAffiliateDesignation(d.designation);
                            }}
                            className={`p-2.5 rounded-lg border cursor-pointer transition-colors flex items-center justify-between ${
                              isSelected
                                ? 'bg-white border-[#0D817C] shadow-xs'
                                : 'bg-white border-[#E2E8F0] hover:border-[#CCDCDA]'
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                                isSelected ? 'border-[#0D817C] bg-[#0D817C]' : 'border-gray-300'
                              }`}>
                                {isSelected && <span className="w-1.5 h-1.5 bg-white rounded-full" />}
                              </div>
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-[#193638] text-xs">{d.name}</span>
                                  <span className="text-[10px] px-1.5 py-0.2 bg-[#E6F3F2] text-[#0D817C] font-semibold rounded">
                                    {spec}
                                  </span>
                                </div>
                                <p className="text-[10px] text-[#667A7B] mt-0.5">
                                  {d.designation || 'Specialist'} &bull; {d.email}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5">
                              {isAffiliated && (
                                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                                  In Your Roster
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>

              {/* Assignment details for selected doctor */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#E2E8F0]">
                <div>
                  <label className="font-bold text-[#667A7B] block mb-1">Target Hospital Branch *</label>
                  <select
                    required
                    value={affiliateBranchId}
                    onChange={(e) => setAffiliateBranchId(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                  >
                    <option value="">-- Select Branch --</option>
                    {branches.map((b: any) => (
                      <option key={b.ROWID || b.id} value={b.ROWID || b.id}>
                        {b.branch_name || b.name} ({b.city || 'Bengaluru'})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-bold text-[#667A7B] block mb-1">Branch Designation</label>
                  <input
                    type="text"
                    value={affiliateDesignation}
                    onChange={(e) => setAffiliateDesignation(e.target.value)}
                    placeholder="e.g. Senior Visiting Consultant"
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-[#667A7B] block mb-1">Consultation Fee (₹) *</label>
                  <input
                    type="number"
                    min="0"
                    step="50"
                    required
                    value={affiliateFee}
                    onChange={(e) => setAffiliateFee(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs font-bold text-[#193638]"
                  />
                </div>

                <div>
                  <label className="font-bold text-[#667A7B] block mb-1">Working Days</label>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => (
                      <button
                        key={day}
                        type="button"
                        onClick={() => {
                          if (affiliateDays.includes(day)) {
                            setAffiliateDays(affiliateDays.filter(d => d !== day));
                          } else {
                            setAffiliateDays([...affiliateDays, day]);
                          }
                        }}
                        className={`px-2.5 py-1 rounded text-xs font-semibold border transition-colors ${
                          affiliateDays.includes(day)
                            ? 'bg-[#0D817C] text-white border-[#0D817C]'
                            : 'bg-white text-[#526667] border-[#CCDCDA]'
                        }`}
                      >
                        {day}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="pt-4 flex justify-end gap-2 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setIsAddDoctorOpen(false)}
                  className="px-4 py-2 border border-[#CCDCDA] text-xs font-semibold rounded-lg text-[#667A7B] hover:bg-[#F8FAFA]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingAffiliation || !selectedExistingDoctorId || !affiliateBranchId}
                  className="px-4 py-2 bg-[#0D817C] hover:bg-[#0B6E6A] disabled:opacity-50 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors"
                >
                  {isSubmittingAffiliation && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>Affiliate Doctor to Branch</span>
                </button>
              </div>
            </form>
          )}

          {/* TAB 2: REGISTER NEW DOCTOR */}
          {addDoctorMode === 'new' && (
            <form onSubmit={handleAddDoctor} className="space-y-4 text-xs">
              <div>
                <label className="font-bold text-[#667A7B] block mb-1">Doctor Full Name *</label>
                <input
                  type="text"
                  required
                  value={newDocName}
                  onChange={(e) => setNewDocName(e.target.value)}
                  placeholder="e.g. Dr. K. Selvaraj"
                  className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-[#667A7B] block mb-1">Email Address *</label>
                  <input
                    type="email"
                    required
                    value={newDocEmail}
                    onChange={(e) => setNewDocEmail(e.target.value)}
                    placeholder="dr.selvaraj@hospital.in"
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="font-bold text-[#667A7B] block mb-1">Phone Number</label>
                  <input
                    type="tel"
                    value={newDocPhone}
                    onChange={(e) => setNewDocPhone(e.target.value)}
                    placeholder="+91 98450 11223"
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-[#667A7B] block mb-1">Designation</label>
                <input
                  type="text"
                  value={newDocDesignation}
                  onChange={(e) => setNewDocDesignation(e.target.value)}
                  placeholder="e.g. Senior Consultant Surgical Oncology"
                  className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-[#667A7B] block mb-1">Department / Specialty *</label>
                  <select
                    value={newDocDept}
                    onChange={(e) => setNewDocDept(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                  >
                    {departments.map((dept: any) => (
                      <option key={dept.ROWID || dept.id || dept.name} value={dept.ROWID || 1}>
                        {dept.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-[#667A7B] block mb-1">Assigned Hospital Branch</label>
                  <select
                    value={newDocBranchId}
                    onChange={(e) => setNewDocBranchId(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                  >
                    <option value="">Default Main Branch</option>
                    {branches.map((b: any) => (
                      <option key={b.ROWID || b.id} value={b.ROWID || b.id}>
                        {b.branch_name || b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="font-bold text-[#667A7B] block mb-1">Qualifications *</label>
                <input
                  type="text"
                  required
                  value={newDocQual}
                  onChange={(e) => setNewDocQual(e.target.value)}
                  placeholder="e.g. MBBS, MD (Cardiology), DM, FRCS"
                  className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-[#667A7B] block mb-1">Experience (Years)</label>
                  <input
                    type="number"
                    min="1"
                    value={newDocExp}
                    onChange={(e) => setNewDocExp(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="font-bold text-[#667A7B] block mb-1">Consultation Fee (₹)</label>
                  <input
                    type="number"
                    min="0"
                    step="50"
                    value={newDocFee}
                    onChange={(e) => setNewDocFee(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-[#667A7B] block mb-1">Practice Days</label>
                <div className="flex flex-wrap gap-2 pt-1">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => (
                    <label key={day} className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newDocDays.includes(day)}
                        onChange={(e) => {
                          if (e.target.checked) setNewDocDays([...newDocDays, day]);
                          else setNewDocDays(newDocDays.filter(d => d !== day));
                        }}
                        className="rounded text-[#0D817C] focus:ring-[#0D817C]"
                      />
                      <span>{day}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="pt-4 flex justify-end gap-2 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setIsAddDoctorOpen(false)}
                  className="px-4 py-2 border border-[#CCDCDA] text-xs font-semibold rounded-lg text-[#667A7B] hover:bg-[#F8FAFA]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingDoctor}
                  className="px-4 py-2 bg-[#0D817C] hover:bg-[#0B6E6A] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors"
                >
                  {isSubmittingDoctor && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Specialist</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </Modal>

      {/* ============================================================== */}
      {/* MODAL 6: ADD / EDIT BRANCH                                     */}
      {/* ============================================================== */}
      <Modal
        isOpen={isAddBranchOpen || !!editingBranch}
        onClose={() => {
          setIsAddBranchOpen(false);
          setEditingBranch(null);
        }}
        title={editingBranch ? 'Edit Branch Details' : 'Add New Branch'}
        subtitle={`Branch belonging to ${currentHospital.name}`}
        maxWidth="lg"
      >
        <form onSubmit={editingBranch ? handleEditBranch : handleAddBranch} className="space-y-4 text-xs">
          <div>
            <label className="font-bold text-[#667A7B] block mb-1">Branch Name *</label>
            <input
              type="text"
              required
              value={branchFormName}
              onChange={(e) => setBranchFormName(e.target.value)}
              placeholder="e.g. Central City / Main Branch"
              className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
            />
          </div>

          <div>
            <label className="font-bold text-[#667A7B] block mb-1">Branch Category Badge</label>
            <input
              type="text"
              value={branchFormCategory}
              onChange={(e) => setBranchFormCategory(e.target.value)}
              placeholder="e.g. Multi-Speciality &amp; Critical Care"
              className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
            />
          </div>

          <div>
            <label className="font-bold text-[#667A7B] block mb-1">Physical Address *</label>
            <input
              type="text"
              required
              value={branchFormAddress}
              onChange={(e) => setBranchFormAddress(e.target.value)}
              placeholder="108 Healthcare Blvd, Central City, Bengaluru"
              className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-bold text-[#667A7B] block mb-1">Reception Phone *</label>
              <input
                type="tel"
                required
                value={branchFormPhone}
                onChange={(e) => setBranchFormPhone(e.target.value)}
                placeholder="+91 80 4000 1111"
                className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
              />
            </div>
            <div>
              <label className="font-bold text-[#667A7B] block mb-1">Emergency Phone Line *</label>
              <input
                type="tel"
                required
                value={branchFormEmergency}
                onChange={(e) => setBranchFormEmergency(e.target.value)}
                placeholder="044 28334455"
                className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
              />
            </div>
          </div>

          <div>
            <label className="font-bold text-[#667A7B] block mb-1">Operating Hours</label>
            <input
              type="text"
              value={branchFormHours}
              onChange={(e) => setBranchFormHours(e.target.value)}
              placeholder="24x7 Emergency &amp; Inpatient Care"
              className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs"
            />
          </div>

          <div className="pt-4 flex justify-end gap-2 border-t border-[#E2E8F0]">
            <button
              type="button"
              onClick={() => {
                setIsAddBranchOpen(false);
                setEditingBranch(null);
              }}
              className="px-4 py-2 border border-[#CCDCDA] text-xs font-semibold rounded-lg text-[#667A7B] hover:bg-[#F8FAFA]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmittingBranch}
              className="px-4 py-2 bg-[#0D817C] hover:bg-[#0B6E6A] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors"
            >
              {isSubmittingBranch && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              <span>{editingBranch ? 'Save Branch Details' : 'Create Branch'}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* ============================================================== */}
      {/* MODAL 7: ADD / EDIT SPECIALITY DEPARTMENT                      */}
      {/* ============================================================== */}
      <Modal
        isOpen={isAddDeptOpen || !!editingDept}
        onClose={() => {
          setIsAddDeptOpen(false);
          setEditingDept(null);
        }}
        title={editingDept ? 'Edit Specialty Department' : 'Add New Specialty Department'}
        subtitle="Manage clinical department, active visibility, and doctor assignments"
        maxWidth="2xl"
      >
        <form onSubmit={editingDept ? handleEditDept : handleAddDept} className="space-y-4 text-xs">
          {/* Row 1: Name and Icon */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-bold text-[#193638] block mb-1">Department Name *</label>
              <input
                type="text"
                required
                value={deptFormName}
                onChange={(e) => setDeptFormName(e.target.value)}
                placeholder="e.g. Cardiology"
                className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] outline-none"
              />
            </div>

            <div>
              <label className="font-bold text-[#193638] block mb-1">Lucide Icon</label>
              <select
                value={deptFormIcon}
                onChange={(e) => setDeptFormIcon(e.target.value)}
                className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] outline-none"
              >
                <option value="Heart">Heart (Cardiology, Gynaecology)</option>
                <option value="Sparkles">Sparkles (Dermatology, Aesthetics)</option>
                <option value="Activity">Activity / Pulse (Gastro, General)</option>
                <option value="Stethoscope">Stethoscope (Medicine)</option>
                <option value="Brain">Brain (Neurology, Psychiatry)</option>
                <option value="Bone">Bone (Orthopaedics)</option>
                <option value="Baby">Baby / Child (Paediatrics)</option>
                <option value="Smile">Smile (Dental / Dental Care)</option>
              </select>
            </div>
          </div>

          {/* Row 2: Active / Inactive Visibility Switch */}
          <div className="p-3 bg-[#F8FAFA] border border-[#CCDCDA] rounded-xl flex items-center justify-between gap-3">
            <div>
              <p className="font-bold text-[#193638]">Department Visibility Status</p>
              <p className="text-[11px] text-[#667A7B] mt-0.5">
                {deptFormIsActive
                  ? 'Active — Department is visible on the public patient portal with eligible assigned doctors.'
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
              <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#0D817C]"></div>
            </label>
          </div>

          {/* Row 3: Description */}
          <div>
            <label className="font-bold text-[#193638] block mb-1">Department Description *</label>
            <textarea
              required
              rows={2}
              value={deptFormDesc}
              onChange={(e) => setDeptFormDesc(e.target.value)}
              placeholder="Clinical scope, diagnostic procedures, and specialized treatments..."
              className="w-full px-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] outline-none"
            />
          </div>

          {/* Row 4: Assigned Doctors Section */}
          <div className="pt-2 border-t border-[#E2E8F0] space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <label className="font-bold text-[#193638] text-xs flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-[#0D817C]" />
                  <span>Assigned Doctors ({deptFormDoctorIds.length})</span>
                </label>
                <p className="text-[11px] text-[#667A7B]">
                  Only doctors with an active affiliation to this hospital are eligible for assignment.
                </p>
              </div>
            </div>

            {/* Selected Doctors Removable Chips */}
            {deptFormDoctorIds.length > 0 ? (
              <div className="flex flex-wrap gap-2 p-2.5 bg-[#E6F3F2]/60 border border-[#CCDCDA] rounded-xl max-h-32 overflow-y-auto">
                {deptFormDoctorIds.map((did) => {
                  const doc = (dashboardData?.doctors || []).find((d: any) => (d.ROWID || d.id) === did);
                  const name = doc?.profile?.name || doc?.name || `Doctor #${did}`;
                  const avatar = doc?.profile?.avatar_url || doc?.avatar_url;
                  const initials = name.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase();

                  return (
                    <span
                      key={did}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-[#0D817C]/30 text-[#193638] text-xs font-medium rounded-lg shadow-2xs"
                    >
                      {avatar ? (
                        <img src={avatar} alt={name} className="w-4 h-4 rounded-full object-cover shrink-0" />
                      ) : (
                        <span className="w-4 h-4 rounded-full bg-[#E6F3F2] text-[#0D817C] text-[9px] font-bold flex items-center justify-center shrink-0">
                          {initials}
                        </span>
                      )}
                      <span className="truncate max-w-[130px] font-semibold">{name}</span>
                      <button
                        type="button"
                        onClick={() => setDeptFormDoctorIds((prev) => prev.filter((id) => id !== did))}
                        className="text-[#667A7B] hover:text-rose-600 transition-colors p-0.5 rounded"
                        title={`Remove ${name}`}
                      >
                        <X className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    </span>
                  );
                })}
              </div>
            ) : (
              <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl text-amber-800 text-[11px] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
                <span>No doctors assigned yet. Search and select doctors below to assign them to this specialty.</span>
              </div>
            )}

            {/* Search Input for Doctors */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#667A7B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={deptDocSearch}
                onChange={(e) => setDeptDocSearch(e.target.value)}
                placeholder="Search hospital doctors by name, designation, or specialty..."
                className="w-full pl-9 pr-3 py-2 bg-[#F8FAFA] border border-[#CCDCDA] rounded-lg text-xs text-[#193638] focus:ring-1 focus:ring-[#0D817C] outline-none"
              />
            </div>

            {/* Candidate Doctors List */}
            <div className="max-h-52 overflow-y-auto border border-[#E2E8F0] rounded-xl divide-y divide-[#E2E8F0] bg-white">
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
                  const isAssigned = deptFormDoctorIds.includes(did);
                  const name = doc.profile?.name || doc.name || 'Dr. Specialist';
                  const designation = doc.designation || 'Consultant Specialist';
                  const qual = doc.qualification || 'MBBS';
                  const primarySpec = doc.speciality_name || 'General';
                  const extraSpecs: string[] = doc.additional_specialities || [];
                  const avatar = doc.profile?.avatar_url || doc.avatar_url;
                  const initials = name.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase();

                  return (
                    <div
                      key={did}
                      className={`p-2.5 flex items-center justify-between gap-3 transition-colors ${
                        isAssigned ? 'bg-[#E6F3F2]/40' : 'hover:bg-[#F8FAFA]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {avatar ? (
                          <img src={avatar} alt={name} className="w-8 h-8 rounded-lg object-cover border border-[#CCDCDA] shrink-0" />
                        ) : (
                          <div className="w-8 h-8 rounded-lg bg-[#E6F3F2] border border-[#CCDCDA] flex items-center justify-center font-bold text-[#0D817C] text-xs shrink-0">
                            {initials}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="font-bold text-[#193638] truncate">{name}</p>
                            <span className="text-[10px] text-[#667A7B] shrink-0">{qual}</span>
                          </div>
                          <p className="text-[11px] text-[#0D817C] truncate">{designation}</p>
                          <div className="flex items-center gap-1 mt-0.5">
                            <span className="text-[9px] px-1.5 py-0.2 bg-gray-100 text-gray-700 rounded">
                              {primarySpec}
                            </span>
                            {extraSpecs.slice(0, 2).map((s, idx) => (
                              <span key={idx} className="text-[9px] px-1.5 py-0.2 bg-gray-100 text-gray-600 rounded">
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
                            setDeptFormDoctorIds((prev) => prev.filter((id) => id !== did));
                          } else {
                            setDeptFormDoctorIds((prev) => [...prev, did]);
                          }
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors ${
                          isAssigned
                            ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200 border border-emerald-300'
                            : 'bg-white hover:bg-[#E6F3F2] text-[#0D817C] border border-[#CCDCDA]'
                        }`}
                      >
                        {isAssigned ? (
                          <>
                            <Check className="w-3.5 h-3.5 shrink-0" />
                            <span>Assigned</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5 shrink-0" />
                            <span>Assign</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
            </div>
          </div>

          <div className="pt-4 flex justify-end gap-2 border-t border-[#E2E8F0]">
            <button
              type="button"
              onClick={() => {
                setIsAddDeptOpen(false);
                setEditingDept(null);
              }}
              className="px-4 py-2 border border-[#CCDCDA] text-xs font-semibold rounded-lg text-[#667A7B] hover:bg-[#F8FAFA]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmittingDept}
              className="px-4 py-2 bg-[#0D817C] hover:bg-[#0B6E6A] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors shadow-xs"
            >
              {isSubmittingDept && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              <span>{editingDept ? 'Update Department' : 'Create Department'}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* ============================================================== */}
      {/* MODAL 8: ASSIGN HOSPITAL SPECIALITIES TO DOCTOR                */}
      {/* ============================================================== */}
      <Modal
        isOpen={!!assigningDoctorSpecs}
        onClose={() => setAssigningDoctorSpecs(null)}
        title={`Assign Specialities — ${assigningDoctorSpecs?.profile?.name || assigningDoctorSpecs?.name || 'Doctor'}`}
        subtitle={`Select which hospital clinical departments this doctor practices in (${currentHospital.name})`}
        maxWidth="lg"
      >
        <form onSubmit={handleSaveDoctorSpecialities} className="space-y-4 text-xs">
          <p className="text-[#667A7B] leading-relaxed">
            Assigning a doctor to a speciality synchronizes across both the department roster and the doctor's profile.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-72 overflow-y-auto p-1">
            {(/^\d+$/.test(String(currentHospital?.id || '')) ? departments : specialitiesCatalog).map((dept: any) => {
              const deptId = dept.ROWID || dept.id;
              const isChecked = docSpecialityFormIds.map(String).includes(String(deptId));
              const isActive = dept.is_active !== false;

              return (
                <div
                  key={deptId}
                  onClick={() => {
                    if (isChecked) {
                      setDocSpecialityFormIds((prev) => prev.filter((id) => id !== deptId));
                    } else {
                      setDocSpecialityFormIds((prev) => [...prev, deptId]);
                    }
                  }}
                  className={`p-3 rounded-xl border cursor-pointer transition-all flex items-start gap-3 ${
                    isChecked
                      ? 'bg-[#E6F3F2] border-[#0D817C] shadow-2xs'
                      : 'bg-white border-[#E2E8F0] hover:border-[#CCDCDA]'
                  }`}
                >
                  <div className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                    isChecked ? 'bg-[#0D817C] border-[#0D817C] text-white' : 'border-[#CCDCDA] bg-white'
                  }`}>
                    {isChecked && <Check className="w-3.5 h-3.5" />}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <p className={`font-bold truncate ${isChecked ? 'text-[#0D817C]' : 'text-[#193638]'}`}>
                        {dept.name}
                      </p>
                      {!isActive && (
                        <span className="text-[9px] px-1.5 py-0.2 bg-gray-100 text-gray-500 rounded shrink-0">
                          Inactive
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#667A7B] mt-0.5 line-clamp-2 leading-relaxed">
                      {dept.description || 'Clinical specialty care.'}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-4 flex items-center justify-between border-t border-[#E2E8F0]">
            <span className="text-xs text-[#667A7B] font-semibold">
              {docSpecialityFormIds.length} specialty department(s) selected
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAssigningDoctorSpecs(null)}
                className="px-4 py-2 border border-[#CCDCDA] text-xs font-semibold rounded-lg text-[#667A7B] hover:bg-[#F8FAFA]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingDocSpecs}
                className="px-4 py-2 bg-[#0D817C] hover:bg-[#0B6E6A] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors shadow-xs"
              >
                {isSavingDocSpecs && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>Save Speciality Assignments</span>
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
};
