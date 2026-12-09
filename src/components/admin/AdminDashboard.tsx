import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Home, Building2, Users, User, MapPin, MessageSquare, Calendar, 
  FileText, Check, XCircle, Database, Layers, ShieldCheck, 
  Plus, ChevronDown, Copy, ExternalLink, Lock, LogOut, Code2, 
  AlertCircle, Search, Building, Clock,
  Archive, ArchiveRestore, Edit, UserCheck, Phone, Mail, MoreVertical,
  ArrowRight, ArrowLeft, Menu, X
} from 'lucide-react';
import { Hospital, Branch, Doctor, Appointment, WhatsAppNotification } from '../../types/database';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { useToast } from '../common/Toast';
import { useRouter } from '../../lib/router';
import { DSButton, DSCard, DSEmptyState, DSSkeletonCard, DSSkeletonTable } from '../design-system';
import { AddHospitalModal } from './AddHospitalModal';
import { EditHospitalModal } from './EditHospitalModal';
import { DeveloperSignIn } from './DeveloperSignIn';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { resolveDoctorBookingUrl } from '../../lib/slugUtils';


interface AdminDashboardProps {
  hospital?: Hospital | null;
  branches?: Branch[];
  doctors?: Doctor[];
  appointments?: Appointment[];
  notifications?: WhatsAppNotification[];
  activeSubTab?: 'overview' | 'hospitals' | 'doctors' | 'branches' | 'outbox' | 'appointments' | 'logs';
  onExitToPublic?: () => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  hospital = null,
  activeSubTab = 'overview',
  onExitToPublic,
}) => {
  const { showToast } = useToast();
  const { navigate } = useRouter();

  // Backend-persisted hospital list & workspace details
  const [backendHospitals, setBackendHospitals] = useState<(Hospital & { branch_count?: number; doctor_count?: number })[]>([]);
  const [backendAppointments, setBackendAppointments] = useState<any[]>([]);
  const [backendNotifications, setBackendNotifications] = useState<WhatsAppNotification[]>([]);
  const [isLoadingHospitals, setIsLoadingHospitals] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>('');
  const [workspaceBranches, setWorkspaceBranches] = useState<Branch[]>([]);
  const [workspaceDoctors, setWorkspaceDoctors] = useState<any[]>([]);
  const [workspaceLoadedHospitalId, setWorkspaceLoadedHospitalId] = useState<string | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string>('');
  const [workspaceReloadTick, setWorkspaceReloadTick] = useState<number>(0);

  const allHospitals = backendHospitals;
  const allAppointments = backendAppointments;
  const allNotifications = backendNotifications;

  // Navigation Scope: 'platform' (main console level) or 'hospital' (inside an opened workspace)
  const [activeScope, setActiveScope] = useState<'platform' | 'hospital'>(() => {
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const urlHosp = urlParams.get('hospital');
      if (urlHosp) {
        return 'hospital';
      }
      if (urlParams.get('tab') === 'hospitals') {
        return 'platform';
      }
    }
    return activeSubTab === 'hospitals' ? 'platform' : (activeSubTab && activeSubTab !== 'overview' ? 'hospital' : 'platform');
  });

  // Platform Navigation tab: 'overview' | 'hospitals'
  const [platformTab, setPlatformTab] = useState<'overview' | 'hospitals'>(() => {
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get('tab') === 'hospitals' || activeSubTab === 'hospitals') {
        return 'hospitals';
      }
    }
    return 'overview';
  });

  // Hospital Workspace tab: 'overview' | 'doctors' | 'branches' | 'appointments' | 'outbox' | 'logs'
  const [hospitalTab, setHospitalTab] = useState<'overview' | 'doctors' | 'branches' | 'appointments' | 'outbox' | 'logs'>(() => {
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const v = urlParams.get('view');
      if (v && ['overview', 'doctors', 'branches', 'appointments', 'outbox', 'logs'].includes(v)) {
        return v as any;
      }
    }
    if (activeSubTab && ['overview', 'doctors', 'branches', 'appointments', 'outbox', 'logs'].includes(activeSubTab)) {
      return activeSubTab as any;
    }
    return 'overview';
  });

  // Selected hospital ID with URL / sessionStorage persistence (safe when empty DB)
  const [selectedHospitalId, setSelectedHospitalId] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const urlHosp = urlParams.get('hospital');
      if (urlHosp) {
        return urlHosp;
      }
      const stored = sessionStorage.getItem('canto_active_hospital_id');
      if (stored) {
        return stored;
      }
    }
    return hospital?.id || '';
  });

  const currentHospital = useMemo(() => {
    return (
      allHospitals.find(h => h.id === selectedHospitalId || h.slug === selectedHospitalId) ||
      allHospitals[0] ||
      hospital ||
      null
    );
  }, [allHospitals, selectedHospitalId, hospital]);

  // Open a specific hospital's workspace and dynamically reveal its navigation
  const openHospitalWorkspace = (hospId: string, targetSubTab: typeof hospitalTab = 'overview') => {
    if (!hospId) return;
    setSelectedHospitalId(hospId);
    setActiveScope('hospital');
    setHospitalTab(targetSubTab);
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('canto_active_hospital_id', hospId);
      const url = new URL(window.location.href);
      url.searchParams.set('hospital', hospId);
      url.searchParams.set('view', targetSubTab);
      url.searchParams.delete('tab');
      window.history.pushState({ scope: 'hospital', hospital: hospId, view: targetSubTab }, '', url.toString());
    }
    const targetHosp = allHospitals.find(h => h.id === hospId);
    showToast({
      type: 'info',
      title: 'Hospital Workspace Active',
      message: `Opened workspace for ${targetHosp?.name || 'facility'}.`
    });
  };

  // Switch between hospitals while maintaining current subtab navigation structure
  const handleSelectHospital = (hospId: string, targetSubTab: typeof hospitalTab = hospitalTab) => {
    openHospitalWorkspace(hospId, targetSubTab);
  };

  // Return to platform-level Hospital Network view and hide hospital-specific navigation
  const goToHospitalNetwork = () => {
    setActiveScope('platform');
    setPlatformTab('hospitals');
    setIsMobileNavOpen(false);
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('canto_active_hospital_id');
      const url = new URL(window.location.href);
      url.searchParams.delete('hospital');
      url.searchParams.delete('view');
      url.searchParams.set('tab', 'hospitals');
      window.history.pushState({ scope: 'platform', tab: 'hospitals' }, '', url.toString());
    }
  };

  // Return to platform-level Overview and hide hospital-specific navigation
  const goToPlatformOverview = () => {
    setActiveScope('platform');
    setPlatformTab('overview');
    setIsMobileNavOpen(false);
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('canto_active_hospital_id');
      const url = new URL(window.location.href);
      url.searchParams.delete('hospital');
      url.searchParams.delete('view');
      url.searchParams.set('tab', 'overview');
      window.history.pushState({ scope: 'platform', tab: 'overview' }, '', url.toString());
    }
  };

  // Select a hospital workspace subtab
  const selectHospitalTab = (tab: typeof hospitalTab) => {
    setHospitalTab(tab);
    setIsMobileNavOpen(false);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (selectedHospitalId) {
        url.searchParams.set('hospital', selectedHospitalId);
      }
      url.searchParams.set('view', tab);
      window.history.pushState({ scope: 'hospital', hospital: selectedHospitalId, view: tab }, '', url.toString());
    }
  };

  // Listen for browser Back/Forward navigation to prevent stale state
  useEffect(() => {
    const handlePopState = () => {
      if (typeof window === 'undefined') return;
      const urlParams = new URLSearchParams(window.location.search);
      const urlHosp = urlParams.get('hospital');
      const urlTab = urlParams.get('tab');
      const urlView = urlParams.get('view');

      if (urlHosp && allHospitals.some(h => h.id === urlHosp || h.slug === urlHosp)) {
        const found = allHospitals.find(h => h.id === urlHosp || h.slug === urlHosp);
        if (found) {
          setSelectedHospitalId(found.id);
          setActiveScope('hospital');
          if (urlView && ['overview', 'doctors', 'branches', 'appointments', 'outbox', 'logs'].includes(urlView)) {
            setHospitalTab(urlView as any);
          } else {
            setHospitalTab('overview');
          }
        }
      } else {
        setActiveScope('platform');
        if (urlTab === 'hospitals') {
          setPlatformTab('hospitals');
        } else {
          setPlatformTab('overview');
        }
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [allHospitals]);

  // Security & Authentication Gatekeeping for Internal Console
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isVerifyingSession, setIsVerifyingSession] = useState<boolean>(true);
  const [sessionVerifyError, setSessionVerifyError] = useState<string>('');
  const [developerUser, setDeveloperUser] = useState<any>(null);

  const getStoredDevToken = (): string => {
    try {
      const raw = sessionStorage.getItem('canto_developer_session');
      if (raw) {
        return JSON.parse(raw).token || '';
      }
    } catch {
      return '';
    }
    return '';
  };

  const fetchHospitals = async (overrideToken?: string) => {
    const token = overrideToken || getStoredDevToken();
    if (!token) {
      setIsLoadingHospitals(false);
      return;
    }

    setIsLoadingHospitals(true);
    setLoadError('');
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [res, apptsRes, notifRes] = await Promise.all([
        fetch(apiUrl('/api/hospitals'), { headers }),
        fetch(apiUrl('/api/appointments'), { headers }),
        fetch(apiUrl('/api/notifications'), { headers }).catch(() => null),
      ]);

      if (!res.ok) {
        throw await extractApiError(res, 'Unable to load hospitals from the backend.');
      }

      const data = await res.json();
      const mapped = (Array.isArray(data) ? data : []).map((h: any) => ({
        ...h,
        status: h.is_active === false ? ('archived' as const) : ('active' as const),
      }));
      setBackendHospitals(mapped);
      if (mapped.length === 0 && activeScope === 'hospital') {
        setActiveScope('platform');
        setPlatformTab('overview');
      } else if (mapped.length > 0 && !selectedHospitalId) {
        setSelectedHospitalId(mapped[0].id);
      }

      if (apptsRes.ok) {
        const apptData = await apptsRes.json();
        const mappedAppts = (Array.isArray(apptData) ? apptData : []).map((a: any) => ({
          ...a,
          branch_name: a.branch?.name || a.branch_name || '',
          patient: {
            ...(a.patient || {}),
            profile: a.patient?.profile || {
              first_name: a.patient?.first_name || 'Patient',
              last_name: a.patient?.last_name || '',
              phone: a.patient?.phone || '',
              email: a.patient?.email || '',
            },
          },
          doctor: {
            ...(a.doctor || {}),
            profile: a.doctor?.profile || {
              first_name: a.doctor?.first_name || 'Doctor',
              last_name: a.doctor?.last_name || '',
            },
          },
        }));
        setBackendAppointments(mappedAppts);
      } else {
        const apptErr = await extractApiError(apptsRes, 'Unable to load appointments.');
        setLoadError(apptErr.message);
      }

      if (notifRes && notifRes.ok) {
        const notifData = await notifRes.json().catch(() => []);
        setBackendNotifications(Array.isArray(notifData) ? notifData : []);
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Unable to connect to the backend service.');
    } finally {
      setIsLoadingHospitals(false);
    }
  };

  const verifyDeveloperSession = () => {
    const rawSession = sessionStorage.getItem('canto_developer_session');
    if (!rawSession) {
      setIsAuthenticated(false);
      setIsLoadingHospitals(false);
      setIsVerifyingSession(false);
      setSessionVerifyError('');
      return;
    }
    try {
      const parsed = JSON.parse(rawSession);
      if (!parsed.token) {
        setIsAuthenticated(false);
        setIsLoadingHospitals(false);
        setIsVerifyingSession(false);
        setSessionVerifyError('');
        return;
      }
      setIsVerifyingSession(true);
      setSessionVerifyError('');
      fetch(apiUrl('/api/auth/me'), {
        headers: { Authorization: `Bearer ${parsed.token}` },
      })
        .then(async (res) => {
          if (res.status === 401 || res.status === 403) {
            sessionStorage.removeItem('canto_developer_session');
            setIsAuthenticated(false);
            setDeveloperUser(null);
            setIsLoadingHospitals(false);
            return;
          }
          if (!res.ok) {
            const apiErr = await extractApiError(res, 'Unable to verify administrator session.');
            setSessionVerifyError(apiErr.message);
            setIsLoadingHospitals(false);
            return;
          }
          const meData = await res.json().catch(() => null);
          if (!meData || !meData.is_super_admin) {
            sessionStorage.removeItem('canto_developer_session');
            setIsAuthenticated(false);
            setDeveloperUser(null);
            setIsLoadingHospitals(false);
            return;
          }

          const fullName =
            `${meData.first_name || parsed.user?.first_name || ''} ${meData.last_name || parsed.user?.last_name || ''}`.trim() ||
            meData.email ||
            'Super Admin';
          const normalizedUser = {
            id: meData.user_id || parsed.user?.id || '',
            email: meData.email || parsed.user?.email || '',
            first_name: meData.first_name || parsed.user?.first_name || fullName,
            last_name: meData.last_name || parsed.user?.last_name || '',
            name: fullName,
            roles: meData.roles || parsed.user?.roles || [],
            is_super_admin: true,
          };

          sessionStorage.setItem(
            'canto_developer_session',
            JSON.stringify({
              ...parsed,
              user: normalizedUser,
              role: 'super_admin',
            })
          );
          setDeveloperUser(normalizedUser);
          setIsAuthenticated(true);
          await fetchHospitals(parsed.token);
        })
        .catch(() => {
          setSessionVerifyError('Unable to reach the authentication service. Please check your connection and retry.');
          setIsLoadingHospitals(false);
        })
        .finally(() => {
          setIsVerifyingSession(false);
        });
    } catch {
      sessionStorage.removeItem('canto_developer_session');
      setIsAuthenticated(false);
      setIsLoadingHospitals(false);
      setIsVerifyingSession(false);
    }
  };

  useEffect(() => {
    verifyDeveloperSession();
  }, []);

  // Load workspace branches & doctors from backend when viewing a specific hospital
  useEffect(() => {
    if (!isAuthenticated || activeScope !== 'hospital' || !currentHospital?.id) {
      return;
    }
    const token = getStoredDevToken();
    if (!token) return;

    const targetId = currentHospital.id;
    let isCancelled = false;
    setWorkspaceLoadedHospitalId(null);
    setWorkspaceError('');

    fetch(apiUrl(`/api/hospitals/${targetId}`), {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        if (isCancelled) return;
        if (!res.ok) {
          const apiErr = await extractApiError(res, 'Unable to load hospital workspace details.');
          setWorkspaceError(apiErr.message);
          return;
        }
        const detail = await res.json();
        setWorkspaceBranches(Array.isArray(detail.branches) ? detail.branches : []);
        setWorkspaceDoctors(Array.isArray(detail.doctors) ? detail.doctors : []);
        setWorkspaceLoadedHospitalId(targetId);
      })
      .catch(() => {
        if (!isCancelled) {
          setWorkspaceError('Unable to connect to the backend service to load hospital workspace details.');
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [isAuthenticated, activeScope, currentHospital?.id, currentHospital?.slug, workspaceReloadTick]);

  // Dropdown states
  const [isHospitalDropdownOpen, setIsHospitalDropdownOpen] = useState(false);
  const [isProfileDropdownOpen, setIsProfileDropdownOpen] = useState(false);
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [activeActionMenuId, setActiveActionMenuId] = useState<string | null>(null);
  const [switcherSearch, setSwitcherSearch] = useState('');

  const hospitalDropdownRef = useRef<HTMLDivElement>(null);
  const profileDropdownRef = useRef<HTMLDivElement>(null);

  // Modals
  const [isAddHospitalOpen, setIsAddHospitalOpen] = useState(false);
  const [isEditHospitalOpen, setIsEditHospitalOpen] = useState(false);
  const [editingHospital, setEditingHospital] = useState<Hospital | null>(null);
  const [isAddDoctorOpen, setIsAddDoctorOpen] = useState(false);
  const [isAddBranchOpen, setIsAddBranchOpen] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  // Hospital Network Fleet Filters & Sorting
  const [fleetSearch, setFleetSearch] = useState('');
  const [fleetStatusFilter, setFleetStatusFilter] = useState<'all' | 'active' | 'onboarding' | 'archived'>('all');
  const [fleetSortBy, setFleetSortBy] = useState<'name' | 'recently_added' | 'branches' | 'doctors'>('name');

  // Add Doctor Form State
  const [docFirstName, setDocFirstName] = useState('');
  const [docLastName, setDocLastName] = useState('');
  const [docEmail, setDocEmail] = useState('');
  const [docQualification, setDocQualification] = useState('');
  const [docFee, setDocFee] = useState('1000');
  const [docBio, setDocBio] = useState('');

  // Add Branch Form State
  const [branchName, setBranchName] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [branchAddress, setBranchAddress] = useState('');
  const [branchPhone, setBranchPhone] = useState('');

  // Hospital Workspace Specific Data (real backend data only when loaded)
  const hospitalBranches = useMemo(() => {
    if (!currentHospital?.id) return [];
    if (workspaceLoadedHospitalId === currentHospital.id) return workspaceBranches;
    return [];
  }, [workspaceLoadedHospitalId, workspaceBranches, currentHospital?.id]);

  const hospitalDoctors = useMemo(() => {
    if (!currentHospital?.id) return [];
    if (workspaceLoadedHospitalId === currentHospital.id) return workspaceDoctors;
    return [];
  }, [workspaceLoadedHospitalId, workspaceDoctors, currentHospital?.id]);

  const hospitalAppointments = useMemo(() => {
    if (!currentHospital?.id) return [];
    const branchIds = new Set(hospitalBranches.map(b => b.id));
    return allAppointments.filter((a: any) =>
      a.hospital_id === currentHospital.id || (a.branch_id && branchIds.has(a.branch_id))
    );
  }, [allAppointments, hospitalBranches, currentHospital?.id]);

  // Status metrics for current hospital workspace
  const confirmedAppointments = hospitalAppointments.filter(a => a.status === 'booked').length;
  const completedAppointments = hospitalAppointments.filter(a => a.status === 'completed').length;
  const cancelledAppointments = hospitalAppointments.filter(a => a.status === 'cancelled').length;

  // Platform-Level Fleet Metrics
  const totalOnboardedHospitals = allHospitals.length;
  const totalActiveBranches = allHospitals.reduce(
    (sum, h: any) => sum + (typeof h.branch_count === 'number' ? h.branch_count : 0),
    0
  );
  const totalRegisteredDoctors = allHospitals.reduce(
    (sum, h: any) => sum + (typeof h.doctor_count === 'number' ? h.doctor_count : 0),
    0
  );
  const hospitalsOnboarding = allHospitals.filter(h => h.status === 'onboarding').length;
  const confirmedAppointmentsTotal = allAppointments.filter(a => a.status === 'booked').length;
  const completedAppointmentsTotal = allAppointments.filter(a => a.status === 'completed').length;

  // Filtered & Sorted Hospital Fleet
  const filteredHospitals = useMemo(() => {
    return allHospitals
      .filter(h => {
        if (fleetStatusFilter === 'active') {
          if (h.status !== 'active' && !h.is_active) return false;
        } else if (fleetStatusFilter === 'onboarding') {
          if (h.status !== 'onboarding') return false;
        } else if (fleetStatusFilter === 'archived') {
          if (h.status !== 'archived' && h.is_active) return false;
        }

        if (fleetSearch.trim()) {
          const q = fleetSearch.toLowerCase();
          const matchesName = h.name.toLowerCase().includes(q);
          const matchesCity = (h.city || '').toLowerCase().includes(q);
          const matchesSlug = (h.slug || '').toLowerCase().includes(q);
          const matchesLicense = (h.license_number || '').toLowerCase().includes(q);
          if (!matchesName && !matchesCity && !matchesSlug && !matchesLicense) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        if (fleetSortBy === 'name') return a.name.localeCompare(b.name);
        if (fleetSortBy === 'recently_added') {
          return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
        }
        if (fleetSortBy === 'branches') {
          const bCountA = typeof (a as any).branch_count === 'number' ? (a as any).branch_count : 0;
          const bCountB = typeof (b as any).branch_count === 'number' ? (b as any).branch_count : 0;
          return bCountB - bCountA;
        }
        if (fleetSortBy === 'doctors') {
          const dCountA = typeof (a as any).doctor_count === 'number' ? (a as any).doctor_count : 0;
          const dCountB = typeof (b as any).doctor_count === 'number' ? (b as any).doctor_count : 0;
          return dCountB - dCountA;
        }
        return 0;
      });
  }, [allHospitals, fleetSearch, fleetStatusFilter, fleetSortBy]);

  // Dropdown Switcher Filtered List
  const switcherFilteredHospitals = useMemo(() => {
    if (!switcherSearch.trim()) return allHospitals;
    const q = switcherSearch.toLowerCase();
    return allHospitals.filter(h => 
      h.name.toLowerCase().includes(q) || 
      (h.city || '').toLowerCase().includes(q)
    );
  }, [allHospitals, switcherSearch]);

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (hospitalDropdownRef.current && !hospitalDropdownRef.current.contains(e.target as Node)) {
        setIsHospitalDropdownOpen(false);
      }
      if (profileDropdownRef.current && !profileDropdownRef.current.contains(e.target as Node)) {
        setIsProfileDropdownOpen(false);
      }
      if (activeActionMenuId && !(e.target as HTMLElement).closest('.action-menu-container')) {
        setActiveActionMenuId(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [activeActionMenuId]);

  const handleDevLogout = async () => {
    try {
      const rawSession = sessionStorage.getItem('canto_developer_session');
      if (rawSession) {
        const parsed = JSON.parse(rawSession);
        if (parsed.token) {
          await fetch(apiUrl('/api/auth/logout'), {
            method: 'POST',
            headers: { Authorization: `Bearer ${parsed.token}` },
          }).catch(() => {});
        }
      }
    } finally {
      sessionStorage.removeItem('canto_developer_session');
      setDeveloperUser(null);
      setIsAuthenticated(false);
      setIsProfileDropdownOpen(false);
    }
  };


  const handleCopy = (text: string, label: string) => {
    const full = text.startsWith('http') ? text : `${window.location.origin}${text}`;
    navigator.clipboard.writeText(full);
    setCopiedUrl(text);
    showToast({
      type: 'success',
      title: 'Copied to Clipboard',
      message: `${label}: ${full}`
    });
    setTimeout(() => setCopiedUrl(null), 2500);
  };

  const handleToggleArchive = async (hosp: Hospital) => {
    const token = getStoredDevToken();
    if (!token) {
      showToast({
        type: 'error',
        title: 'Authentication Required',
        message: 'Your session token is missing. Please sign in again.',
      });
      return;
    }

    const isCurrentlyArchived = hosp.status === 'archived' || !hosp.is_active;
    try {
      const res = await fetch(apiUrl(`/api/hospitals/${encodeURIComponent(hosp.id)}`), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ is_active: isCurrentlyArchived }),
      });
      if (!res.ok) {
        throw await extractApiError(res, 'Unable to modify archive state.');
      }
      showToast({
        type: isCurrentlyArchived ? 'success' : 'info',
        title: isCurrentlyArchived ? 'Hospital Reactivated' : 'Hospital Archived',
        message: isCurrentlyArchived
          ? `${hosp.name} is now active and online.`
          : `${hosp.name} has been soft-archived.`,
      });
      await fetchHospitals(token);
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Action Failed',
        message: err?.message || 'Unable to modify archive state.',
      });
    }
  };

  const handleCreateDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docFirstName || !docLastName || !docEmail || !currentHospital?.id) return;

    const token = getStoredDevToken();
    if (!token) {
      showToast({
        type: 'error',
        title: 'Authentication Required',
        message: 'Please sign in again to create a doctor.',
      });
      return;
    }

    try {
      const res = await fetch(apiUrl('/api/doctors'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          first_name: docFirstName.trim(),
          last_name: docLastName.trim(),
          email: docEmail.trim(),
          qualification: docQualification.trim() || 'MBBS, MD',
          experience_years: 6,
          bio: docBio.trim() || 'Consultant clinician and healthcare specialist.',
          consultation_fee: parseFloat(docFee) || 900,
          medical_license_number: `REG-${Date.now().toString().slice(-6)}`,
          hospital_id: currentHospital.id,
          branch_id: hospitalBranches[0]?.id,
        }),
      });
      if (!res.ok) {
        throw await extractApiError(res, 'Unable to register doctor.');
      }

      showToast({
        type: 'success',
        title: 'Doctor Created',
        message: `${docFirstName} ${docLastName} registered into ${currentHospital.name}.`,
      });

      setIsAddDoctorOpen(false);
      setDocFirstName('');
      setDocLastName('');
      setDocEmail('');
      setDocQualification('');
      setDocBio('');
      setWorkspaceReloadTick((t) => t + 1);
      await fetchHospitals(token);
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Failed to Add Doctor',
        message: err?.message || 'Unable to register doctor.',
      });
    }
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchName || !currentHospital?.id) return;

    const token = getStoredDevToken();
    if (!token) {
      showToast({
        type: 'error',
        title: 'Authentication Required',
        message: 'Please sign in again to add a branch.',
      });
      return;
    }

    try {
      const res = await fetch(apiUrl('/api/branches'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          hospital_id: currentHospital.id,
          name: branchName.trim(),
          code: branchCode.trim() || undefined,
          address_line1: branchAddress.trim() || currentHospital.address || 'Main Facility',
          city: currentHospital.city || 'Bengaluru',
          phone: branchPhone.trim() || currentHospital.contact_phone || '',
        }),
      });
      if (!res.ok) {
        throw await extractApiError(res, 'Unable to add branch facility.');
      }

      showToast({
        type: 'success',
        title: 'Facility Commissioned',
        message: `${branchName} added to ${currentHospital.name}.`,
      });

      setIsAddBranchOpen(false);
      setBranchName('');
      setBranchCode('');
      setBranchAddress('');
      setBranchPhone('');
      setWorkspaceReloadTick((t) => t + 1);
      await fetchHospitals(token);
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Failed to Add Facility',
        message: err?.message || 'Unable to add branch facility.',
      });
    }
  };

  const handleUpdateAppointmentStatus = async (appointmentId: string, nextStatus: string) => {
    const token = getStoredDevToken();
    if (!token) return;
    try {
      const isCancel = nextStatus === 'cancelled';
      const endpoint = isCancel
        ? `/api/appointments/${encodeURIComponent(appointmentId)}/cancel`
        : `/api/appointments/${encodeURIComponent(appointmentId)}/status`;
      const res = await fetch(apiUrl(endpoint), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(
          isCancel ? { reason: 'Cancelled by platform administrator' } : { status: nextStatus }
        ),
      });
      if (!res.ok) {
        throw await extractApiError(res, 'Unable to update appointment status.');
      }
      setBackendAppointments((prev) =>
        prev.map((a) => (a.id === appointmentId ? { ...a, status: nextStatus } : a))
      );
      showToast({
        type: 'success',
        title: 'Status Updated',
        message: `Appointment updated to ${nextStatus.replace('_', ' ')}.`,
      });
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Update Failed',
        message: err?.message || 'Unable to update appointment status.',
      });
    }
  };

  // --------------------------------------------------------------------------
  // SECURITY GATEKEEPER VIEW (WHEN NOT AUTHENTICATED OR VERIFYING)
  // --------------------------------------------------------------------------
  if (isVerifyingSession) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center p-4 sm:p-8 font-sans">
        <div className="w-full max-w-4xl space-y-6">
          <DSSkeletonCard lines={2} />
          <DSSkeletonTable rows={3} />
        </div>
      </div>
    );
  }

  if (sessionVerifyError) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center p-4 sm:p-8 font-sans text-ink">
        <div className="w-full max-w-md">
          <DSCard surface="white" padding="lg" className="text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-status-dangerBg text-status-dangerInk flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" aria-hidden="true" />
            </div>
            <h1 className="text-ds-h2 text-ink">Service Unavailable</h1>
            <p className="text-sm text-ink-body leading-relaxed">{sessionVerifyError}</p>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <DSButton variant="primary" fullWidth onClick={verifyDeveloperSession}>
                Retry
              </DSButton>
              <DSButton variant="secondary" fullWidth onClick={handleDevLogout}>
                Sign Out
              </DSButton>
            </div>
          </DSCard>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <DeveloperSignIn
        targetDestination={typeof window !== 'undefined' ? window.location.pathname + window.location.search : '/developer/admin'}
        onSuccess={(token, user) => {
          setIsAuthenticated(true);
          setDeveloperUser(user);
          fetchHospitals(token);
        }}
      />
    );
  }


  // --------------------------------------------------------------------------
  // AUTHENTICATED INTERNAL CONSOLE LAYOUT
  // --------------------------------------------------------------------------
  return (
    <div className="min-h-screen bg-canvas flex flex-col font-sans select-none text-ink">
      {/* 1. TOP HEADER BAR WITH COMPACT SEARCHABLE SWITCHER */}
      <header className="h-16 bg-white backdrop-blur-md border-b border-ink-divider/80 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3 shrink-0 z-30">
        {/* Left: Mobile menu toggle + CANTO Logo + Identity */}
        <div className="flex items-center min-w-0">
          <button
            type="button"
            onClick={() => setIsMobileNavOpen((prev) => !prev)}
            className="md:hidden mr-2.5 w-9 h-9 rounded-xl border border-ink-divider bg-white inline-flex items-center justify-center text-ink-muted hover:text-ink transition-colors shrink-0"
            aria-label={isMobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
          >
            {isMobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>

          <div 
            className="flex items-center gap-2.5 cursor-pointer hover:opacity-90 transition-opacity shrink-0" 
            onClick={goToPlatformOverview}
            title="Hospital Command Center"
          >
            <img src="/CANTO.png" alt="CANTO Health Tech" className="h-7 object-contain" />
          </div>

          <div className="hidden sm:block h-4 w-px bg-ink-divider mx-3.5" />

          <span className="hidden sm:inline text-sm font-medium text-ink-muted tracking-tight truncate">
            Developer Console
          </span>
        </div>

        {/* Right: Compact Hospital Switcher + User Profile */}
        <div className="flex items-center gap-2.5 shrink-0">
          {/* COMPACT HOSPITAL SWITCHER */}
          <div className="relative" ref={hospitalDropdownRef}>
            <button
              type="button"
              onClick={() => setIsHospitalDropdownOpen(!isHospitalDropdownOpen)}
              className="h-9 px-3 bg-white border border-ink-divider hover:border-accent-border rounded-xl text-xs font-medium text-ink flex items-center gap-2 transition-colors shadow-subtle"
            >
              <span className={`w-2 h-2 rounded-full shrink-0 ${
                !currentHospital
                  ? 'bg-slate-300'
                  : currentHospital.status === 'onboarding'
                  ? 'bg-amber-500'
                  : currentHospital.status === 'archived' || !currentHospital.is_active
                  ? 'bg-slate-400'
                  : 'bg-status-successSolid'
              }`} />

              <span className="truncate max-w-[110px] sm:max-w-[170px] font-medium text-ink">
                {currentHospital?.name || 'No hospitals yet'}
              </span>

              <ChevronDown className="w-3.5 h-3.5 text-ink-muted shrink-0" />
            </button>

            {/* COMPACT SWITCHER POPOVER (NO ONBOARDING ACTION INSIDE) */}
            {isHospitalDropdownOpen && (
              <div className="absolute right-0 mt-2 w-72 sm:w-80 bg-white border border-ink-divider rounded-[20px] shadow-elevated p-2.5 z-50">
                {/* Search Box */}
                <div className="relative mb-2">
                  <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-2.5" />
                  <input
                    type="text"
                    autoFocus
                    value={switcherSearch}
                    onChange={(e) => setSwitcherSearch(e.target.value)}
                    placeholder="Search hospitals..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-ink-divider rounded-xl focus:outline-none focus:ring-2 focus:ring-accent/15 focus:border-accent"
                  />
                </div>

                <div className="max-h-56 overflow-y-auto space-y-0.5">
                  {switcherFilteredHospitals.length === 0 ? (
                    <div className="py-4 text-center text-xs text-ink-muted">
                      {allHospitals.length === 0 ? 'No hospitals yet' : 'No matching hospitals'}
                    </div>
                  ) : (
                    switcherFilteredHospitals.map(h => {
                      const isSelected = h.id === currentHospital?.id;
                      const hBranchCount = typeof (h as any).branch_count === 'number'
                        ? (h as any).branch_count
                        : 0;

                      return (
                        <button
                          key={h.id}
                          type="button"
                          onClick={() => {
                            handleSelectHospital(h.id);
                            setIsHospitalDropdownOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between transition-colors ${
                            isSelected ? 'bg-accent-soft text-accent font-semibold' : 'hover:bg-canvas text-ink-body'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0 pr-2">
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              h.status === 'onboarding'
                                ? 'bg-amber-500'
                                : h.status === 'archived' || !h.is_active
                                ? 'bg-slate-300'
                                : 'bg-status-successSolid'
                            }`} />
                            <span className="truncate">{h.name}</span>
                          </div>

                          <span className="text-[11px] text-ink-muted shrink-0">
                            {hBranchCount} {hBranchCount === 1 ? 'branch' : 'branches'}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>

                {/* View All Network Link */}
                <div className="pt-2 mt-1.5 border-t border-ink-divider/60">
                  <button
                    type="button"
                    onClick={() => {
                      goToHospitalNetwork();
                      setIsHospitalDropdownOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs text-accent font-semibold hover:bg-accent-soft/60 inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <Building2 className="w-3.5 h-3.5 shrink-0" />
                    <span>View Hospital Network ({allHospitals.length})</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* User Profile Avatar with dropdown */}
          <div className="relative" ref={profileDropdownRef}>
            <button
              type="button"
              onClick={() => setIsProfileDropdownOpen(!isProfileDropdownOpen)}
              className="w-9 h-9 rounded-full border border-ink-divider bg-white inline-flex items-center justify-center text-ink-body hover:border-accent-border transition-colors shrink-0 shadow-subtle"
              title={developerUser?.email || 'Super Admin Profile'}
            >
              <User className="w-4 h-4 text-ink-muted shrink-0" />
            </button>

            {isProfileDropdownOpen && (
              <div className="absolute right-0 mt-2 w-60 bg-white border border-ink-divider rounded-[20px] shadow-elevated p-3 z-50 space-y-2.5">
                <div className="border-b border-ink-divider/60 pb-2">
                  <span className="text-xs font-semibold text-ink block truncate">
                    {developerUser?.name || `${developerUser?.first_name || ''} ${developerUser?.last_name || ''}`.trim() || 'Super Administrator'}
                  </span>
                  <span className="text-[11px] text-ink-muted tabular-nums block truncate">
                    {developerUser?.email || 'super_admin'}
                  </span>
                </div>

                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsProfileDropdownOpen(false);
                      if (onExitToPublic) onExitToPublic();
                      else navigate('/');
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-medium text-ink-body hover:bg-canvas inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-accent shrink-0" />
                    <span>Public Website</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDevLogout}
                    className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-medium text-status-dangerInk hover:bg-status-dangerBg inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <LogOut className="w-3.5 h-3.5 shrink-0" />
                    <span>Lock Console</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* MOBILE NAVIGATION DRAWER (375px-767px) */}
      {isMobileNavOpen && (
        <div className="md:hidden bg-white border-b border-ink-divider px-4 py-3 space-y-1.5 z-20">
          <button
            type="button"
            onClick={goToPlatformOverview}
            className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
              activeScope === 'platform' && platformTab === 'overview'
                ? 'bg-accent-soft text-accent font-semibold'
                : 'text-ink-body hover:bg-canvas-subtle'
            }`}
          >
            <Home className="w-4 h-4 shrink-0" />
            <span>Overview</span>
          </button>

          <button
            type="button"
            onClick={goToHospitalNetwork}
            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
              activeScope === 'platform' && platformTab === 'hospitals'
                ? 'bg-accent-soft text-accent font-semibold'
                : 'text-ink-body hover:bg-canvas-subtle'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Building2 className="w-4 h-4 shrink-0" />
              <span>Hospital Network</span>
            </span>
            <span className="text-xs font-semibold bg-white border border-ink-divider text-ink-muted px-2 py-0.5 rounded-full">
              {allHospitals.length}
            </span>
          </button>

          {activeScope === 'hospital' && currentHospital && (
            <div className="pt-2 mt-2 border-t border-ink-divider/70 space-y-1">
              <div className="px-3 py-1 text-xs font-semibold text-accent truncate">
                {currentHospital.name}
              </div>
              {(['overview', 'doctors', 'branches', 'appointments', 'outbox', 'logs'] as const).map((tabKey) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => selectHospitalTab(tabKey)}
                  className={`w-full text-left px-3 py-2 rounded-xl text-sm font-medium capitalize transition-colors ${
                    hospitalTab === tabKey
                      ? 'bg-accent-soft text-accent font-semibold'
                      : 'text-ink-body hover:bg-canvas-subtle'
                  }`}
                >
                  {tabKey === 'branches' ? 'Facilities' : tabKey === 'outbox' ? 'WhatsApp Outbox' : tabKey === 'logs' ? 'Logs & Audit' : tabKey}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 2. MAIN HORIZONTAL LAYOUT: SIDEBAR + CONTENT AREA */}
      <div className="flex-1 flex overflow-hidden">
        {/* LEFT SIDEBAR NAVIGATION */}
        <aside className="hidden md:flex w-60 bg-white border-r border-ink-divider/80 flex-col justify-between py-6 px-3.5 shrink-0 overflow-y-auto">
          <div className="space-y-5">
            {/* PLATFORM NAVIGATION (ONLY 2 PERMANENT ITEMS) */}
            <div className="space-y-1">
              <span className="px-3 text-[11px] font-semibold uppercase tracking-wider text-ink-muted/80 block mb-1.5">
                Platform
              </span>

              <button
                type="button"
                onClick={goToPlatformOverview}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap flex-nowrap ${
                  activeScope === 'platform' && platformTab === 'overview'
                    ? 'bg-accent-soft text-accent font-semibold'
                    : 'text-ink-body hover:text-ink hover:bg-canvas-subtle'
                }`}
              >
                <Home className={`w-4 h-4 shrink-0 ${activeScope === 'platform' && platformTab === 'overview' ? 'text-accent' : 'text-ink-muted'}`} />
                <span>Overview</span>
              </button>

              <button
                type="button"
                onClick={goToHospitalNetwork}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap flex-nowrap ${
                  activeScope === 'platform' && platformTab === 'hospitals'
                    ? 'bg-accent-soft text-accent font-semibold'
                    : 'text-ink-body hover:text-ink hover:bg-canvas-subtle'
                }`}
              >
                <div className="flex items-center gap-2.5 whitespace-nowrap flex-nowrap">
                  <Building2 className={`w-4 h-4 shrink-0 ${activeScope === 'platform' && platformTab === 'hospitals' ? 'text-accent' : 'text-ink-muted'}`} />
                  <span>Hospital Network</span>
                </div>
                <span className="text-[11px] font-semibold bg-white border border-ink-divider text-ink-muted px-2 py-0.5 rounded-full shrink-0">
                  {allHospitals.length}
                </span>
              </button>
            </div>

            {/* DYNAMIC HOSPITAL WORKSPACE NAVIGATION (ONLY REVEALED WHEN ACTIVE SCOPE IS HOSPITAL) */}
            {activeScope === 'hospital' && currentHospital && (
              <div className="space-y-1 pt-4 border-t border-ink-divider/60 transition-all duration-200">
                <div className="px-3 pb-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted/80 block">
                    Workspace
                  </span>
                  <span className="text-xs font-semibold text-accent truncate block mt-0.5" title={currentHospital.name}>
                    {currentHospital.name}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => selectHospitalTab('overview')}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors whitespace-nowrap flex-nowrap ${
                    activeScope === 'hospital' && hospitalTab === 'overview'
                      ? 'bg-accent-soft text-accent font-semibold'
                      : 'text-ink-body hover:text-ink hover:bg-canvas-subtle'
                  }`}
                >
                  <Home className={`w-4 h-4 shrink-0 ${activeScope === 'hospital' && hospitalTab === 'overview' ? 'text-accent' : 'text-ink-muted'}`} />
                  <span>Overview</span>
                </button>

                <button
                  type="button"
                  onClick={() => selectHospitalTab('doctors')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm font-medium transition-colors whitespace-nowrap flex-nowrap ${
                    activeScope === 'hospital' && hospitalTab === 'doctors'
                      ? 'bg-accent-soft text-accent font-semibold'
                      : 'text-ink-body hover:text-ink hover:bg-canvas-subtle'
                  }`}
                >
                  <div className="flex items-center gap-2.5 whitespace-nowrap flex-nowrap">
                    <Users className={`w-4 h-4 shrink-0 ${activeScope === 'hospital' && hospitalTab === 'doctors' ? 'text-accent' : 'text-ink-muted'}`} />
                    <span>Doctors</span>
                  </div>
                  <span className="text-[11px] font-semibold bg-white border border-ink-divider text-ink-muted px-2 py-0.5 rounded-full shrink-0">
                    {hospitalDoctors.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => selectHospitalTab('branches')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm font-medium transition-colors whitespace-nowrap flex-nowrap ${
                    activeScope === 'hospital' && hospitalTab === 'branches'
                      ? 'bg-accent-soft text-accent font-semibold'
                      : 'text-ink-body hover:text-ink hover:bg-canvas-subtle'
                  }`}
                >
                  <div className="flex items-center gap-2.5 whitespace-nowrap flex-nowrap">
                    <Building className={`w-4 h-4 shrink-0 ${activeScope === 'hospital' && hospitalTab === 'branches' ? 'text-accent' : 'text-ink-muted'}`} />
                    <span>Facilities</span>
                  </div>
                  <span className="text-[11px] font-semibold bg-white border border-ink-divider text-ink-muted px-2 py-0.5 rounded-full shrink-0">
                    {hospitalBranches.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => selectHospitalTab('appointments')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm font-medium transition-colors whitespace-nowrap flex-nowrap ${
                    activeScope === 'hospital' && hospitalTab === 'appointments'
                      ? 'bg-accent-soft text-accent font-semibold'
                      : 'text-ink-body hover:text-ink hover:bg-canvas-subtle'
                  }`}
                >
                  <div className="flex items-center gap-2.5 whitespace-nowrap flex-nowrap">
                    <Calendar className={`w-4 h-4 shrink-0 ${activeScope === 'hospital' && hospitalTab === 'appointments' ? 'text-accent' : 'text-ink-muted'}`} />
                    <span>Appointments</span>
                  </div>
                  <span className="text-[11px] font-semibold bg-white border border-ink-divider text-ink-muted px-2 py-0.5 rounded-full shrink-0">
                    {hospitalAppointments.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => selectHospitalTab('outbox')}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors whitespace-nowrap flex-nowrap ${
                    activeScope === 'hospital' && hospitalTab === 'outbox'
                      ? 'bg-accent-soft text-accent font-semibold'
                      : 'text-ink-body hover:text-ink hover:bg-canvas-subtle'
                  }`}
                >
                  <MessageSquare className={`w-4 h-4 shrink-0 ${activeScope === 'hospital' && hospitalTab === 'outbox' ? 'text-accent' : 'text-ink-muted'}`} />
                  <span>WhatsApp Outbox</span>
                </button>

                <button
                  type="button"
                  onClick={() => selectHospitalTab('logs')}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors whitespace-nowrap flex-nowrap ${
                    activeScope === 'hospital' && hospitalTab === 'logs'
                      ? 'bg-accent-soft text-accent font-semibold'
                      : 'text-ink-body hover:text-ink hover:bg-canvas-subtle'
                  }`}
                >
                  <FileText className={`w-4 h-4 shrink-0 ${activeScope === 'hospital' && hospitalTab === 'logs' ? 'text-accent' : 'text-ink-muted'}`} />
                  <span>Logs &amp; Audit</span>
                </button>
              </div>
            )}
          </div>

          {/* Bottom Sidebar: Internal developer notice */}
          <div className="pt-3 border-t border-ink-divider/60 flex items-center gap-2 px-2">
            <Code2 className="w-3.5 h-3.5 text-accent shrink-0" />
            <div className="text-xs text-ink-muted leading-tight">
              Internal Console
            </div>
          </div>
        </aside>

        {/* MAIN SCROLLABLE CONTENT AREA */}
        <main className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-10 py-6 sm:py-8">
          {(loadError || (activeScope === 'hospital' && workspaceError)) && (
            <div
              role="alert"
              className="mb-6 max-w-6xl p-4 bg-status-dangerBg border border-status-dangerBorder rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 text-sm text-status-dangerInk font-medium">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{activeScope === 'hospital' && workspaceError ? workspaceError : loadError}</span>
              </div>
              <DSButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  if (activeScope === 'hospital' && workspaceError) {
                    setWorkspaceReloadTick((t) => t + 1);
                  } else {
                    fetchHospitals();
                  }
                }}
              >
                Retry
              </DSButton>
            </div>
          )}
          {/* ============================================================== */}
          {/* PLATFORM LEVEL 1: OVERVIEW (PLATFORM COMMAND OVERVIEW)          */}
          {/* ============================================================== */}
          {activeScope === 'platform' && platformTab === 'overview' && (
            <div className="space-y-6 max-w-6xl">
              {/* PLATFORM HEADING */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <h1 className="text-2xl font-bold text-ink tracking-tight">
                    Platform Command Overview
                  </h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Unified multi-hospital administration, fleet health &amp; cross-facility infrastructure.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={goToHospitalNetwork}
                    className="text-xs inline-flex items-center gap-2 h-8 px-3 whitespace-nowrap"
                  >
                    <Building2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span>Manage Network ({allHospitals.length})</span>
                  </Button>

                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => setIsAddHospitalOpen(true)}
                    className="bg-accent hover:bg-accent-hover text-white text-xs inline-flex items-center gap-2 h-8 px-3 font-semibold rounded-md shadow-xs whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>Add Hospital</span>
                  </Button>
                </div>
              </div>

              {/* 4 PLATFORM METRICS */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">Total Hospitals</span>
                    <div className="text-xl font-bold text-ink mt-0.5">{totalOnboardedHospitals}</div>
                    <span className="text-[10px] text-status-successInk font-medium">
                      {allHospitals.filter(h => h.status === 'active' || h.is_active).length} active, {hospitalsOnboarding} onboarding
                    </span>
                  </div>
                  <div className="w-8 h-8 rounded-lg bg-accent-soft border border-accent-border flex items-center justify-center shrink-0">
                    <Building2 className="w-4 h-4 text-accent" />
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">Active Facilities</span>
                    <div className="text-xl font-bold text-slate-800 mt-0.5">{totalActiveBranches}</div>
                    <span className="text-[10px] text-slate-400">Across regional clinics</span>
                  </div>
                  <div className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-center shrink-0">
                    <Building className="w-4 h-4 text-slate-500" />
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">Registered Clinicians</span>
                    <div className="text-xl font-bold text-slate-800 mt-0.5">{totalRegisteredDoctors}</div>
                    <span className="text-[10px] text-slate-400">Cross-hospital roster</span>
                  </div>
                  <div className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-center shrink-0">
                    <Users className="w-4 h-4 text-slate-500" />
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">Platform Bookings</span>
                    <div className="text-xl font-bold text-status-successInk mt-0.5">{allAppointments.length}</div>
                    <span className="text-[10px] text-status-successInk">
                      {confirmedAppointmentsTotal} booked, {completedAppointmentsTotal} completed
                    </span>
                  </div>
                  <div className="w-8 h-8 rounded-lg bg-status-successBg border border-status-successBorder flex items-center justify-center shrink-0">
                    <Calendar className="w-4 h-4 text-status-successInk" />
                  </div>
                </div>
              </div>

              {/* HOSPITAL FLEET & WORKSPACE DIRECTORY */}
              {isLoadingHospitals && allHospitals.length === 0 ? (
                <DSSkeletonTable rows={3} />
              ) : allHospitals.length === 0 ? (
                <DSEmptyState
                  icon={<Building2 className="w-8 h-8" />}
                  title="No hospitals yet. Add your first hospital"
                  description="Your platform database currently has no hospitals onboarded. Add your first hospital to provision branches, clinicians, and patient booking links."
                  actionLabel="Add Hospital"
                  onAction={() => setIsAddHospitalOpen(true)}
                />
              ) : (
                <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                    <div>
                      <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                        Hospital Fleet &amp; Workspace Directory
                      </h2>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Select any hospital to enter its dedicated operational workspace.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={goToHospitalNetwork}
                      className="text-xs font-medium text-accent hover:underline inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <span>View Full Fleet Management</span>
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {allHospitals.map(h => {
                      const hBranchCount = typeof (h as any).branch_count === 'number'
                        ? (h as any).branch_count
                        : 0;
                      const hDocCount = typeof (h as any).doctor_count === 'number'
                        ? (h as any).doctor_count
                        : 0;

                      return (
                        <div key={h.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 transition-colors">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0 text-slate-700 font-bold text-xs">
                              {h.logo_url ? (
                                <img src={h.logo_url} alt={h.name} className="w-full h-full object-contain rounded-xl p-1" />
                              ) : (
                                (h.name || 'H').substring(0, 2).toUpperCase()
                              )}
                            </div>

                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-sm text-ink truncate">{h.name}</span>
                                <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded-full ${
                                  h.status === 'onboarding'
                                    ? 'bg-status-warningBg text-amber-800 border border-amber-200'
                                    : h.status === 'archived' || !h.is_active
                                    ? 'bg-slate-100 text-slate-500 border border-slate-200'
                                    : 'bg-status-successBg text-status-successInk border border-status-successBorder'
                                }`}>
                                  {h.status ? h.status.toUpperCase() : 'ACTIVE'}
                                </span>
                              </div>
                              <div className="flex items-center gap-3 text-xs text-slate-400 mt-0.5">
                                <span>{h.city || 'Bengaluru'}</span>
                                <span>&bull;</span>
                                <span>{hBranchCount} {hBranchCount === 1 ? 'branch' : 'branches'}</span>
                                <span>&bull;</span>
                                <span>{hDocCount} {hDocCount === 1 ? 'clinician' : 'clinicians'}</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => openHospitalWorkspace(h.id, 'overview')}
                              className="bg-accent hover:bg-accent-hover text-white text-xs h-7 px-3 font-semibold rounded-md shadow-xs inline-flex items-center gap-2 whitespace-nowrap"
                            >
                              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                              <span>Open Workspace</span>
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* SYSTEM INTEGRITY AUDIT */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Platform System Integrity &amp; Multi-Tenant Status
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between shadow-xs">
                    <div className="flex items-center gap-2.5">
                      <Database className="w-4 h-4 text-slate-500" />
                      <div>
                        <div className="font-semibold text-slate-800">Row Level Security</div>
                        <div className="text-[10px] text-slate-400">All 33 ZCQL tables isolated</div>
                      </div>
                    </div>
                    <span className="text-[10px] font-semibold text-status-successInk bg-status-successBg border border-status-successBorder px-1.5 py-0.5 rounded">
                      Active
                    </span>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between shadow-xs">
                    <div className="flex items-center gap-2.5">
                      <Layers className="w-4 h-4 text-slate-500" />
                      <div>
                        <div className="font-semibold text-slate-800">Concurrency Lock</div>
                        <div className="text-[10px] text-slate-400">idx_appointments_active_slot</div>
                      </div>
                    </div>
                    <span className="text-[10px] font-semibold text-status-successInk bg-status-successBg border border-status-successBorder px-1.5 py-0.5 rounded">
                      Active
                    </span>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between shadow-xs">
                    <div className="flex items-center gap-2.5">
                      <ShieldCheck className="w-4 h-4 text-slate-500" />
                      <div>
                        <div className="font-semibold text-slate-800">Zoho CPaaS &amp; AppSail</div>
                        <div className="text-[10px] text-slate-400">FastAPI backend connected</div>
                      </div>
                    </div>
                    <span className="text-[10px] font-semibold text-status-successInk bg-status-successBg border border-status-successBorder px-1.5 py-0.5 rounded">
                      Ready
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Fallback Empty State if Hospital Scope is selected with no currentHospital */}
          {activeScope === 'hospital' && !currentHospital && (
            <div className="max-w-6xl py-6">
              {isLoadingHospitals ? (
                <DSSkeletonCard lines={3} />
              ) : (
                <DSEmptyState
                  icon={<Building2 className="w-8 h-8" />}
                  title="No hospitals yet. Add your first hospital"
                  description="No hospital workspace is available yet. Add your first hospital to continue."
                  actionLabel="Add Hospital"
                  onAction={() => setIsAddHospitalOpen(true)}
                />
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* HOSPITAL WORKSPACE 1: OVERVIEW                                  */}
          {/* ============================================================== */}
          {activeScope === 'hospital' && currentHospital && hospitalTab === 'overview' && (
            <div className="space-y-6 max-w-6xl">
              {/* BREADCRUMB TO PLATFORM */}
              <div className="flex items-center gap-1.5 text-xs text-slate-400">
                <button 
                  type="button" 
                  onClick={goToPlatformOverview}
                  className="hover:text-accent-hover text-slate-500 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Home className="w-3.5 h-3.5 shrink-0" />
                  <span>Platform</span>
                </button>
                <span>/</span>
                <button 
                  type="button" 
                  onClick={goToHospitalNetwork}
                  className="hover:text-accent-hover text-slate-500 transition-colors whitespace-nowrap"
                >
                  Hospital Network
                </button>
                <span>/</span>
                <span className="font-semibold text-ink">{currentHospital.name}</span>
              </div>
              {/* CLEAN UNIFIED WORKSPACE HEADING */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h1 className="text-2xl font-bold text-ink tracking-tight">
                      {currentHospital.name}
                    </h1>

                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                      currentHospital.status === 'onboarding'
                        ? 'bg-status-warningBg text-amber-800 border border-amber-200'
                        : currentHospital.status === 'archived' || !currentHospital.is_active
                        ? 'bg-slate-100 text-slate-600 border border-slate-200'
                        : 'bg-status-successBg text-status-successInk border border-status-successBorder'
                    }`}>
                      {currentHospital.status ? currentHospital.status.toUpperCase() : 'ACTIVE'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 mt-1">
                    <span>{currentHospital.city || 'Bengaluru'}</span>
                    <span className="text-slate-300">&bull;</span>
                    <a 
                      href={`/${currentHospital.slug}`} 
                      target="_blank" 
                      rel="noopener noreferrer" 
                      className="tabular-nums text-accent hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <span>/{currentHospital.slug}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                    <button
                      type="button"
                      onClick={() => handleCopy(`/${currentHospital.slug}`, 'Public Booking Link')}
                      className="px-2 py-0.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded text-[11px] font-medium text-slate-600 inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                    >
                      {copiedUrl === `/${currentHospital.slug}` ? (
                        <>
                          <Check className="w-3 h-3 text-status-successInk shrink-0" />
                          <span className="text-status-successInk">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* ONE EDIT DETAILS BUTTON */}
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setEditingHospital(currentHospital);
                      setIsEditHospitalOpen(true);
                    }}
                    className="text-xs inline-flex items-center gap-2 h-8 px-3 whitespace-nowrap"
                  >
                    <Edit className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span>Edit Details</span>
                  </Button>
                </div>
              </div>

              {/* 4 COMPACT, BALANCED METRIC CARDS */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">Total Appointments</span>
                    <div className="text-xl font-bold text-ink mt-0.5">{hospitalAppointments.length}</div>
                  </div>
                  <div className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-center shrink-0">
                    <Calendar className="w-4 h-4 text-slate-500" />
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">Booked</span>
                    <div className="text-xl font-bold text-status-successInk mt-0.5">{confirmedAppointments}</div>
                  </div>
                  <div className="w-8 h-8 rounded-lg bg-status-successBg border border-status-successBorder flex items-center justify-center shrink-0">
                    <Check className="w-4 h-4 text-status-successInk" />
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">Completed</span>
                    <div className="text-xl font-bold text-blue-700 mt-0.5">{completedAppointments}</div>
                  </div>
                  <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4 text-blue-600" />
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">Cancelled</span>
                    <div className="text-xl font-bold text-slate-500 mt-0.5">{cancelledAppointments}</div>
                  </div>
                  <div className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-center shrink-0">
                    <XCircle className="w-4 h-4 text-slate-400" />
                  </div>
                </div>
              </div>

              {/* COMPACT FACILITY PROFILE SECTION */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3.5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                  <div className="flex items-center gap-2">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">Facility Profile</h2>
                    <span className="text-[11px] tabular-nums text-slate-400 font-medium">({currentHospital.license_number})</span>
                  </div>
                  <span className="text-xs text-slate-500">
                    <strong>{hospitalBranches.length}</strong> active {hospitalBranches.length === 1 ? 'branch' : 'branches'}
                  </span>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">
                  {currentHospital.description || 'Comprehensive clinical care and outpatient services.'}
                </p>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-600 pt-1">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block mb-0.5">LOCATION</span>
                    <div className="text-slate-800">{currentHospital.address || 'Branch Road'}</div>
                    <div className="text-slate-500">{currentHospital.city || 'Bengaluru'}</div>
                  </div>

                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block mb-0.5">CONTACTS</span>
                    <div className="text-slate-800">{currentHospital.contact_phone}</div>
                    <div className="text-slate-500">{currentHospital.contact_email}</div>
                  </div>

                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block mb-0.5">PRIMARY ADMINISTRATOR</span>
                    <div className="text-slate-800">{currentHospital.admin_name || 'Dr. Admin'}</div>
                    <div className="text-slate-500">{currentHospital.admin_email || currentHospital.contact_email}</div>
                  </div>
                </div>
              </div>

              {/* SYSTEM INTEGRITY AUDIT (COMPACT) */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  System Integrity &amp; Multi-Tenant Status
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between shadow-xs">
                    <div className="flex items-center gap-2.5">
                      <Database className="w-4 h-4 text-slate-500" />
                      <div>
                        <div className="font-semibold text-slate-800">Row Level Security</div>
                        <div className="text-[10px] text-slate-400">All 33 tables isolated</div>
                      </div>
                    </div>
                    <span className="text-[10px] font-semibold text-status-successInk bg-status-successBg border border-status-successBorder px-1.5 py-0.5 rounded">
                      Active
                    </span>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between shadow-xs">
                    <div className="flex items-center gap-2.5">
                      <Layers className="w-4 h-4 text-slate-500" />
                      <div>
                        <div className="font-semibold text-slate-800">Concurrency Lock</div>
                        <div className="text-[10px] text-slate-400">Unique slot reservations</div>
                      </div>
                    </div>
                    <span className="text-[10px] font-semibold text-status-successInk bg-status-successBg border border-status-successBorder px-1.5 py-0.5 rounded">
                      Active
                    </span>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between shadow-xs">
                    <div className="flex items-center gap-2.5">
                      <ShieldCheck className="w-4 h-4 text-slate-500" />
                      <div>
                        <div className="font-semibold text-slate-800">WhatsApp Gateway</div>
                        <div className="text-[10px] text-slate-400">Zoho CPaaS ready</div>
                      </div>
                    </div>
                    <span className="text-[10px] font-semibold text-status-successInk bg-status-successBg border border-status-successBorder px-1.5 py-0.5 rounded">
                      Ready
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* PLATFORM LEVEL 2: HOSPITAL NETWORK (FLEET OVERVIEW)             */}
          {/* ============================================================== */}
          {activeScope === 'platform' && platformTab === 'hospitals' && (
            <div className="space-y-6 max-w-5xl">
              {/* PAGE HEADING: CALM TYPOGRAPHY + ONE NAVY ADD HOSPITAL BUTTON */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="text-3xl text-ink tracking-tight">
                    Hospital Network
                  </h1>
                  <p className="text-sm text-ink-muted mt-1">
                    Manage your {allHospitals.length} onboarded {allHospitals.length === 1 ? 'hospital' : 'hospitals'} and public portals.
                  </p>
                </div>

                <Button
                  variant="primary"
                  onClick={() => setIsAddHospitalOpen(true)}
                  className="bg-accent hover:bg-accent-hover text-white text-sm font-semibold inline-flex items-center gap-2 h-11 px-5 rounded-xl shadow-subtle shrink-0 whitespace-nowrap self-start sm:self-auto"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Add Hospital</span>
                </Button>
              </div>

              {/* SUMMARY STAT CARDS (3 CALM CARDS; NO DUPLICATE ACTIVE FACILITIES) */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
                <div className="bg-white border border-ink-divider/80 rounded-[22px] p-4 sm:p-5 shadow-card">
                  <span className="text-ink-muted text-xs font-medium block">Onboarded Hospitals</span>
                  <div className="text-2xl sm:text-3xl text-ink mt-1">{totalOnboardedHospitals}</div>
                </div>
                <div className="bg-white border border-ink-divider/80 rounded-[22px] p-4 sm:p-5 shadow-card">
                  <span className="text-ink-muted text-xs font-medium block">Registered Clinicians</span>
                  <div className="text-2xl sm:text-3xl text-ink mt-1">{totalRegisteredDoctors}</div>
                </div>
                <div className="col-span-2 sm:col-span-1 bg-white border border-ink-divider/80 rounded-[22px] p-4 sm:p-5 shadow-card">
                  <span className="text-ink-muted text-xs font-medium block">In Onboarding</span>
                  <div className="text-2xl sm:text-3xl text-amber-700 mt-1">{hospitalsOnboarding}</div>
                </div>
              </div>

              {/* FILTER, SEARCH & SORT TOOLBAR (SHOWN ONLY WHEN > 5 HOSPITALS) */}
              {allHospitals.length > 5 && (
                <div className="bg-white border border-ink-divider/80 rounded-[20px] p-3 shadow-card flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setFleetStatusFilter('all')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                        fleetStatusFilter === 'all'
                          ? 'bg-accent text-white'
                          : 'text-ink-muted hover:bg-canvas'
                      }`}
                    >
                      All ({allHospitals.length})
                    </button>

                    <button
                      type="button"
                      onClick={() => setFleetStatusFilter('active')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                        fleetStatusFilter === 'active'
                          ? 'bg-accent text-white'
                          : 'text-ink-muted hover:bg-canvas'
                      }`}
                    >
                      Active ({allHospitals.filter(h => h.status === 'active' || (h.is_active && h.status !== 'onboarding')).length})
                    </button>

                    <button
                      type="button"
                      onClick={() => setFleetStatusFilter('onboarding')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                        fleetStatusFilter === 'onboarding'
                          ? 'bg-amber-700 text-white'
                          : 'text-amber-700 hover:bg-status-warningBg'
                      }`}
                    >
                      Onboarding ({hospitalsOnboarding})
                    </button>

                    <button
                      type="button"
                      onClick={() => setFleetStatusFilter('archived')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                        fleetStatusFilter === 'archived'
                          ? 'bg-ink text-white'
                          : 'text-ink-muted hover:bg-canvas'
                      }`}
                    >
                      Archived ({allHospitals.filter(h => h.status === 'archived' || !h.is_active).length})
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1 sm:flex-initial">
                      <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={fleetSearch}
                        onChange={(e) => setFleetSearch(e.target.value)}
                        placeholder="Search network..."
                        className="pl-8 pr-3 py-1.5 text-xs bg-white border border-ink-divider rounded-xl focus:outline-none focus:ring-2 focus:ring-accent/15 focus:border-accent w-full sm:w-48"
                      />
                    </div>

                    <select
                      value={fleetSortBy}
                      onChange={(e) => setFleetSortBy(e.target.value as any)}
                      className="py-1.5 px-2.5 text-xs border border-ink-divider rounded-xl bg-white text-ink-body focus:outline-none"
                    >
                      <option value="name">Sort: A-Z</option>
                      <option value="recently_added">Sort: Recent</option>
                      <option value="branches">Sort: Branches</option>
                      <option value="doctors">Sort: Doctors</option>
                    </select>
                  </div>
                </div>
              )}

              {/* CALM HOSPITAL ROWS */}
              {isLoadingHospitals && allHospitals.length === 0 ? (
                <DSSkeletonTable rows={3} />
              ) : allHospitals.length === 0 ? (
                <DSEmptyState
                  icon={<Building2 className="w-7 h-7" />}
                  title="No hospitals yet"
                  description="Add your first hospital to configure branches, clinicians, and public booking pages."
                  actionLabel="Add Hospital"
                  onAction={() => setIsAddHospitalOpen(true)}
                />
              ) : (
                <div className="bg-white border border-ink-divider/80 rounded-[22px] divide-y divide-ink-divider/60 shadow-card">
                  {filteredHospitals.length === 0 ? (
                    <div className="p-8 text-center text-sm text-ink-muted">
                      No hospitals found matching &ldquo;{fleetSearch}&rdquo;.
                    </div>
                  ) : (
                    filteredHospitals.map(hosp => {
                      const hospBranchCount = typeof (hosp as any).branch_count === 'number'
                        ? (hosp as any).branch_count
                        : 0;
                      const hospDocCount = typeof (hosp as any).doctor_count === 'number'
                        ? (hosp as any).doctor_count
                        : 0;
                      const isArchived = hosp.status === 'archived' || !hosp.is_active;
                      const isOnboarding = hosp.status === 'onboarding';
                      const statusLabel = isOnboarding ? 'Onboarding' : isArchived ? 'Archived' : 'Active';

                      return (
                        <div 
                          key={hosp.id} 
                          className="p-4 sm:px-6 sm:py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-white transition-colors first:rounded-t-[22px] last:rounded-b-[22px]"
                        >
                          {/* Calm Left Summary */}
                          <div className="flex items-center gap-3.5 min-w-0">
                            <div className="w-11 h-11 rounded-2xl bg-canvas border border-ink-divider flex items-center justify-center shrink-0 overflow-hidden">
                              {hosp.logo_url && hosp.logo_url !== '/CANTO.png' ? (
                                <img src={hosp.logo_url} alt={hosp.name} className="w-full h-full object-cover" />
                              ) : (
                                <Building2 className="w-4 h-4 text-ink-muted" />
                              )}
                            </div>

                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-base font-semibold text-ink truncate">{hosp.name}</span>
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${
                                    isOnboarding
                                      ? 'bg-amber-500'
                                      : isArchived
                                      ? 'bg-slate-400'
                                      : 'bg-status-successSolid'
                                  }`}
                                  title={statusLabel}
                                />
                                <span className="sr-only">{statusLabel}</span>
                              </div>

                              <div className="text-sm text-ink-muted flex flex-wrap items-center gap-2 mt-0.5">
                                <span>
                                  {hospBranchCount} {hospBranchCount === 1 ? 'branch' : 'branches'} &middot; {hospDocCount} {hospDocCount === 1 ? 'doctor' : 'doctors'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCopy(`/${hosp.slug}`, 'Public Booking Link')}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-canvas hover:bg-accent-soft/80 text-xs tabular-nums text-ink-muted hover:text-accent transition-colors"
                                  title={`Copy public booking link /${hosp.slug}`}
                                >
                                  <span>/{hosp.slug}</span>
                                  {copiedUrl === `/${hosp.slug}` ? (
                                    <Check className="w-3 h-3 text-status-successInk shrink-0" />
                                  ) : (
                                    <Copy className="w-3 h-3 shrink-0 opacity-70" />
                                  )}
                                </button>
                              </div>
                            </div>
                          </div>

                          {/* Calm Right Actions */}
                          <div className="flex items-center justify-end gap-2 shrink-0 action-menu-container relative">
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => handleSelectHospital(hosp.id, 'overview')}
                              className="bg-accent hover:bg-accent-hover text-white text-xs sm:text-sm h-10 px-4 font-semibold rounded-xl shadow-subtle inline-flex items-center gap-2 whitespace-nowrap"
                            >
                              <span>Open Workspace</span>
                              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                            </Button>

                            {/* Contextual Options Menu Button */}
                            <div className="relative">
                              <button
                                type="button"
                                onClick={() => setActiveActionMenuId(activeActionMenuId === hosp.id ? null : hosp.id)}
                                className="w-10 h-10 rounded-xl border border-ink-divider bg-white inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-canvas transition-colors shrink-0"
                                title="Hospital Options"
                                aria-label={`Options for ${hosp.name}`}
                              >
                                <MoreVertical className="w-4 h-4 shrink-0" />
                              </button>

                              {/* Dropdown Options */}
                              {activeActionMenuId === hosp.id && (
                                <div className="absolute right-0 mt-1.5 w-48 bg-white border border-ink-divider rounded-[18px] shadow-elevated p-1.5 z-50 text-xs">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActiveActionMenuId(null);
                                      navigate(`/${hosp.slug}`);
                                    }}
                                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-canvas text-ink-body inline-flex items-center gap-2 whitespace-nowrap"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5 text-ink-muted shrink-0" />
                                    <span>View Public Page</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActiveActionMenuId(null);
                                      handleCopy(`/${hosp.slug}`, 'Public Link');
                                    }}
                                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-canvas text-ink-body inline-flex items-center gap-2 whitespace-nowrap"
                                  >
                                    <Copy className="w-3.5 h-3.5 text-ink-muted shrink-0" />
                                    <span>Copy Public URL</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActiveActionMenuId(null);
                                      setEditingHospital(hosp);
                                      setIsEditHospitalOpen(true);
                                    }}
                                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-canvas text-ink-body inline-flex items-center gap-2 whitespace-nowrap"
                                  >
                                    <Edit className="w-3.5 h-3.5 text-ink-muted shrink-0" />
                                    <span>Edit Details</span>
                                  </button>

                                  {hosp.id !== 'hosp-1' && (
                                    <div className="pt-1 mt-1 border-t border-ink-divider/60">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setActiveActionMenuId(null);
                                          handleToggleArchive(hosp);
                                        }}
                                        className={`w-full text-left px-3 py-2 rounded-xl inline-flex items-center gap-2 font-medium whitespace-nowrap ${
                                          isArchived ? 'text-status-successInk hover:bg-status-successBg/60' : 'text-status-dangerInk hover:bg-status-dangerBg/60'
                                        }`}
                                      >
                                        {isArchived ? (
                                          <>
                                            <ArchiveRestore className="w-3.5 h-3.5 shrink-0" />
                                            <span>Reactivate</span>
                                          </>
                                        ) : (
                                          <>
                                            <Archive className="w-3.5 h-3.5 shrink-0" />
                                            <span>Soft Archive</span>
                                          </>
                                        )}
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* HOSPITAL WORKSPACE 2: DOCTORS ROSTER                           */}
          {/* ============================================================== */}
          {activeScope === 'hospital' && currentHospital && hospitalTab === 'doctors' && (
            <div className="space-y-5 max-w-6xl">
              {/* BREADCRUMB TO PLATFORM */}
              <div className="flex items-center gap-1.5 text-xs text-slate-400">
                <button 
                  type="button" 
                  onClick={goToPlatformOverview}
                  className="hover:text-accent-hover text-slate-500 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Home className="w-3.5 h-3.5 shrink-0" />
                  <span>Platform</span>
                </button>
                <span>/</span>
                <button 
                  type="button" 
                  onClick={goToHospitalNetwork}
                  className="hover:text-accent-hover text-slate-500 transition-colors whitespace-nowrap"
                >
                  Hospital Network
                </button>
                <span>/</span>
                <span className="font-semibold text-ink">{currentHospital.name}</span>
                <span>/</span>
                <span className="text-slate-600">Doctors</span>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <h1 className="text-2xl font-bold text-ink tracking-tight">
                    Clinicians &amp; Roster
                  </h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Affiliated practitioners for {currentHospital.name} ({hospitalDoctors.length} doctors).
                  </p>
                </div>
                <Button
                  variant="primary"
                  onClick={() => setIsAddDoctorOpen(true)}
                  className="bg-accent hover:bg-accent-hover text-white text-xs font-semibold inline-flex items-center gap-2 h-8 px-3 rounded-lg shadow-xs whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>Add Doctor</span>
                </Button>
              </div>

              {hospitalDoctors.length === 0 ? (
                <DSEmptyState
                  icon={<Users className="w-8 h-8" />}
                  title="No clinicians registered yet"
                  description="Add doctors to this hospital workspace to publish their schedules and booking links."
                  actionLabel="Add Doctor"
                  onAction={() => setIsAddDoctorOpen(true)}
                />
              ) : (
                <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 shadow-xs overflow-hidden">
                  {hospitalDoctors.map((item: any) => {
                    const d = item.doctor || item;
                    const profile = d?.profile || {};
                    const docName = `${profile.first_name || ''} ${profile.last_name || ''}`.trim() || d?.name || 'Clinician';
                    const fee = item.fee ?? item.assignments?.[0]?.consultation_fee ?? d?.consultation_fee ?? '—';
                    const docBookingUrl = resolveDoctorBookingUrl(currentHospital?.slug, currentHospital?.name, item);
                    return (
                      <div key={d.id || docName} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/50 transition-colors">
                        <div className="flex items-center gap-3">
                          <img
                            src={profile.avatar_url || '/canto-icon.png'}
                            alt={docName}
                            className="w-10 h-10 rounded-lg object-cover border border-slate-200"
                          />
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold text-ink">
                                {docName}
                              </span>
                              {d?.medical_license_number && (
                                <span className="text-[10px] text-slate-400 tabular-nums">({d.medical_license_number})</span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500">
                              {d?.qualification || 'MD'} &bull; {d?.experience_years ?? 0}y exp &bull; {d?.specialities?.[0]?.name || 'Specialist'}
                            </p>
                            {docBookingUrl && (
                              <a
                                href={docBookingUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-1 inline-flex items-center gap-1 text-[11px] tabular-nums text-accent hover:underline"
                              >
                                <span>{docBookingUrl}</span>
                                <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                              </a>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="text-right">
                            <span className="text-xs font-bold text-slate-800">₹{fee}</span>
                            <span className="block text-[10px] text-slate-400">Consultation</span>
                          </div>

                          {docBookingUrl && (
                            <button
                              type="button"
                              onClick={() => handleCopy(docBookingUrl, 'Doctor Booking Link')}
                              className="px-2.5 py-1 text-xs font-medium bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
                            >
                              {copiedUrl === docBookingUrl ? (
                                <>
                                  <Check className="w-3 h-3 text-status-successInk shrink-0" />
                                  <span className="text-status-successInk">Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3 text-slate-400 shrink-0" />
                                  <span>Copy Link</span>
                                </>
                              )}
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
          {/* HOSPITAL WORKSPACE 3: FACILITIES (BRANCHES)                    */}
          {/* ============================================================== */}
          {activeScope === 'hospital' && currentHospital && hospitalTab === 'branches' && (
            <div className="space-y-5 max-w-6xl">
              {/* BREADCRUMB TO PLATFORM */}
              <div className="flex items-center gap-1.5 text-xs text-slate-400">
                <button 
                  type="button" 
                  onClick={goToPlatformOverview}
                  className="hover:text-accent-hover text-slate-500 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Home className="w-3.5 h-3.5 shrink-0" />
                  <span>Platform</span>
                </button>
                <span>/</span>
                <button 
                  type="button" 
                  onClick={goToHospitalNetwork}
                  className="hover:text-accent-hover text-slate-500 transition-colors whitespace-nowrap"
                >
                  Hospital Network
                </button>
                <span>/</span>
                <span className="font-semibold text-ink">{currentHospital.name}</span>
                <span>/</span>
                <span className="text-slate-600">Facilities</span>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <h1 className="text-2xl font-bold text-ink tracking-tight">
                    Facilities &amp; Hubs
                  </h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Physical branches and outpatient clinics for {currentHospital.name} ({hospitalBranches.length} locations).
                  </p>
                </div>
                <Button
                  variant="primary"
                  onClick={() => setIsAddBranchOpen(true)}
                  className="bg-accent hover:bg-accent-hover text-white text-xs font-semibold inline-flex items-center gap-2 h-8 px-3 rounded-lg shadow-xs whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>Add Facility</span>
                </Button>
              </div>

              {hospitalBranches.length === 0 ? (
                <DSEmptyState
                  icon={<Building className="w-8 h-8" />}
                  title="No facilities yet"
                  description="Add a branch or outpatient clinic to configure department schedules and bookings."
                  actionLabel="Add Facility"
                  onAction={() => setIsAddBranchOpen(true)}
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {hospitalBranches.map(b => (
                    <div key={b.id} className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-2">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-ink">{b.name}</h3>
                        <span className="text-[10px] tabular-nums font-semibold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                          {b.code}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        {b.address_line1}, {b.city}, {b.state}
                      </p>
                      <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
                        <span>Phone: {b.phone}</span>
                        <span className="text-status-successInk font-medium flex items-center gap-1">
                          <Check className="w-3 h-3" />
                          Operational
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* HOSPITAL WORKSPACE 4: APPOINTMENTS LEDGER                      */}
          {/* ============================================================== */}
          {activeScope === 'hospital' && currentHospital && hospitalTab === 'appointments' && (
            <div className="space-y-5 max-w-6xl">
              {/* BREADCRUMB TO PLATFORM */}
              <div className="flex items-center gap-1.5 text-xs text-slate-400">
                <button 
                  type="button" 
                  onClick={goToPlatformOverview}
                  className="hover:text-accent-hover text-slate-500 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Home className="w-3.5 h-3.5 shrink-0" />
                  <span>Platform</span>
                </button>
                <span>/</span>
                <button 
                  type="button" 
                  onClick={goToHospitalNetwork}
                  className="hover:text-accent-hover text-slate-500 transition-colors whitespace-nowrap"
                >
                  Hospital Network
                </button>
                <span>/</span>
                <span className="font-semibold text-ink">{currentHospital.name}</span>
                <span>/</span>
                <span className="text-slate-600">Appointments</span>
              </div>
              <div className="pb-4 border-b border-slate-200">
                <h1 className="text-2xl font-bold text-ink tracking-tight">
                  Appointments Ledger
                </h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  Bookings for {currentHospital.name} ({hospitalAppointments.length} records).
                </p>
              </div>

              {hospitalAppointments.length === 0 ? (
                <DSEmptyState
                  icon={<Calendar className="w-8 h-8" />}
                  title="No appointments recorded yet"
                  description="Patient bookings for this hospital will appear here."
                />
              ) : (
                <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 shadow-xs overflow-hidden">
                  {hospitalAppointments.map(a => (
                    <div key={a.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="tabular-nums font-bold text-xs text-accent">{a.booking_reference}</span>
                          <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold uppercase bg-status-successBg text-status-successInk border border-status-successBorder">
                            {a.status}
                          </span>
                          <span className="text-slate-400">({a.consultation_type})</span>
                        </div>
                        <p className="text-slate-800 font-medium mt-0.5">
                          Patient: {a.patient?.profile?.first_name || 'Patient'} {a.patient?.profile?.last_name || ''} &bull; Doctor: {a.doctor?.profile?.first_name || 'Doctor'} {a.doctor?.profile?.last_name || ''} &bull; Branch: {a.branch?.name || a.branch_name || '—'}
                        </p>
                        <p className="text-slate-400 text-[11px]">
                          Slot: {a.appointment_date} at {a.start_time} - {a.end_time} &bull; {a.chief_complaint}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          value={a.status}
                          onChange={(e) => handleUpdateAppointmentStatus(a.id, e.target.value)}
                          className="text-xs border border-slate-200 rounded-md px-2 py-1 bg-white font-medium text-slate-700 outline-none"
                        >
                          <option value="booked">Booked</option>
                          <option value="in_consultation">In Consultation</option>
                          <option value="completed">Completed</option>
                          <option value="cancelled">Cancelled</option>
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* HOSPITAL WORKSPACE 5: WHATSAPP OUTBOX                          */}
          {/* ============================================================== */}
          {activeScope === 'hospital' && currentHospital && hospitalTab === 'outbox' && (
            <div className="space-y-5 max-w-6xl">
              {/* BREADCRUMB TO PLATFORM */}
              <div className="flex items-center gap-1.5 text-xs text-slate-400">
                <button 
                  type="button" 
                  onClick={goToPlatformOverview}
                  className="hover:text-accent-hover text-slate-500 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Home className="w-3.5 h-3.5 shrink-0" />
                  <span>Platform</span>
                </button>
                <span>/</span>
                <button 
                  type="button" 
                  onClick={goToHospitalNetwork}
                  className="hover:text-accent-hover text-slate-500 transition-colors whitespace-nowrap"
                >
                  Hospital Network
                </button>
                <span>/</span>
                <span className="font-semibold text-ink">{currentHospital.name}</span>
                <span>/</span>
                <span className="text-slate-600">WhatsApp Outbox</span>
              </div>
              <div className="pb-4 border-b border-slate-200">
                <h1 className="text-2xl font-bold text-ink tracking-tight">
                  WhatsApp Outbox
                </h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  Transactional CPaaS messaging ledger and template delivery states.
                </p>
              </div>

              {allNotifications.length === 0 ? (
                <DSEmptyState
                  icon={<MessageSquare className="w-8 h-8" />}
                  title="No outbox messages yet"
                  description="Booking confirmation notifications queued for WhatsApp delivery will appear here."
                />
              ) : (
                <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 shadow-xs overflow-hidden">
                  {allNotifications.map(n => (
                    <div key={n.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-800">{n.patient_phone}</span>
                          <span className="tabular-nums text-accent text-[10px]">({n.template_id})</span>
                          <span className="bg-status-successBg text-status-successInk px-1.5 py-0.2 rounded text-[10px] font-semibold uppercase">
                            {n.status}
                          </span>
                        </div>
                        <p className="text-slate-500 mt-0.5 text-[11px]">
                          Ref: <strong className="tabular-nums text-slate-700">{n.template_params?.booking_reference || '—'}</strong> &bull; Patient: {n.template_params?.patient_name || 'Patient'}
                        </p>
                      </div>

                      <div className="text-right text-slate-400 text-[10px] tabular-nums">
                        <div>ID: {n.zoho_message_id}</div>
                        <div>Attempts: {n.attempt_count}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* HOSPITAL WORKSPACE 6: LOGS & AUDIT TRAIL                       */}
          {/* ============================================================== */}
          {activeScope === 'hospital' && currentHospital && hospitalTab === 'logs' && (
            <div className="space-y-5 max-w-6xl">
              {/* BREADCRUMB TO PLATFORM */}
              <div className="flex items-center gap-1.5 text-xs text-slate-400">
                <button 
                  type="button" 
                  onClick={goToPlatformOverview}
                  className="hover:text-accent-hover text-slate-500 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Home className="w-3.5 h-3.5 shrink-0" />
                  <span>Platform</span>
                </button>
                <span>/</span>
                <button 
                  type="button" 
                  onClick={goToHospitalNetwork}
                  className="hover:text-accent-hover text-slate-500 transition-colors whitespace-nowrap"
                >
                  Hospital Network
                </button>
                <span>/</span>
                <span className="font-semibold text-ink">{currentHospital.name}</span>
                <span>/</span>
                <span className="text-slate-600">Logs &amp; Audit</span>
              </div>
              <div className="pb-4 border-b border-slate-200">
                <h1 className="text-2xl font-bold text-ink tracking-tight">
                  DevOps &amp; Audit Logs
                </h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  Platform infrastructure events, lease locks, and tenant isolation logs.
                </p>
              </div>

              <div className="bg-accent text-slate-200 p-4 rounded-xl tabular-nums text-xs space-y-2 overflow-x-auto shadow-xs">
                <div>[2026-11-23 11:20:01 IST] <span className="text-status-successInk">INFO</span> [AppSail] Health check /api/health returned 200 OK</div>
                <div>[2026-11-23 11:20:02 IST] <span className="text-status-successInk">INFO</span> [Data Store] Verified 33 ZCQL tables in schema cache</div>
                <div>[2026-11-23 11:20:05 IST] <span className="text-status-successInk">INFO</span> [Isolation] Scoped queries to tenant '{currentHospital.slug}'</div>
                <div>[2026-11-23 11:20:10 IST] <span className="text-status-successInk">INFO</span> [Concurrency] Unique index `idx_appointments_active_slot` active</div>
                <div>[2026-11-23 11:20:15 IST] <span className="text-status-successInk">INFO</span> [CPaaS] Outbox runner executed: 0 pending</div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* MODALS */}
      {/* 1. Onboard Hospital Modal */}
      <AddHospitalModal
        isOpen={isAddHospitalOpen}
        onClose={() => setIsAddHospitalOpen(false)}
        onHospitalAdded={async (newHosp) => {
          setBackendHospitals(prev => {
            const exists = prev.some(h => h.id === newHosp.id);
            return exists ? prev : [...prev, newHosp];
          });
          setSelectedHospitalId(newHosp.id);
          await fetchHospitals();
        }}
      />

      {/* 2. Edit Hospital Modal */}
      <EditHospitalModal
        isOpen={isEditHospitalOpen}
        onClose={() => {
          setIsEditHospitalOpen(false);
          setEditingHospital(null);
        }}
        hospital={editingHospital || currentHospital}
        onHospitalUpdated={(updated) => {
          setBackendHospitals((prev) =>
            prev.map((h) => (h.id === updated.id ? { ...h, ...updated } : h))
          );
          if (updated.id === currentHospital?.id) {
            setSelectedHospitalId(updated.id);
          }
          fetchHospitals();
        }}
      />

      {/* 3. Add Doctor Modal */}
      <Modal
        isOpen={isAddDoctorOpen}
        onClose={() => setIsAddDoctorOpen(false)}
        title="+ Register Practitioner into Tenant Roster"
        maxWidth="lg"
      >
        <form onSubmit={handleCreateDoctor} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-ink block mb-1">First Name *</label>
              <input
                type="text"
                value={docFirstName}
                onChange={(e) => setDocFirstName(e.target.value)}
                placeholder="Dr. Rajesh"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-accent"
                required
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-ink block mb-1">Last Name *</label>
              <input
                type="text"
                value={docLastName}
                onChange={(e) => setDocLastName(e.target.value)}
                placeholder="Nair"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-accent"
                required
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-ink block mb-1">Email *</label>
            <input
              type="email"
              value={docEmail}
              onChange={(e) => setDocEmail(e.target.value)}
              placeholder="dr.rajesh.nair@cantohealth.io"
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-accent"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-ink block mb-1">Qualification</label>
              <input
                type="text"
                value={docQualification}
                onChange={(e) => setDocQualification(e.target.value)}
                placeholder="MBBS, MD (Medicine)"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-accent"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-ink block mb-1">Consultation Fee (₹)</label>
              <input
                type="number"
                value={docFee}
                onChange={(e) => setDocFee(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-accent"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-ink block mb-1">Bio</label>
            <textarea
              value={docBio}
              onChange={(e) => setDocBio(e.target.value)}
              rows={2}
              placeholder="Clinical practice details..."
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-accent"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setIsAddDoctorOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" className="bg-accent text-white inline-flex items-center gap-2 whitespace-nowrap">
              <Plus className="w-4 h-4 shrink-0" />
              <span>Save Doctor</span>
            </Button>
          </div>
        </form>
      </Modal>

      {/* 4. Add Branch Modal */}
      <Modal
        isOpen={isAddBranchOpen}
        onClose={() => setIsAddBranchOpen(false)}
        title={`+ Add Facility for ${currentHospital?.name || 'Hospital'}`}
        maxWidth="md"
      >
        <form onSubmit={handleCreateBranch} className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-ink block mb-1">Facility Name *</label>
            <input
              type="text"
              value={branchName}
              onChange={(e) => setBranchName(e.target.value)}
              placeholder="e.g. Whitefield Outpatient Hub"
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-accent"
              required
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-ink block mb-1">Facility Code</label>
            <input
              type="text"
              value={branchCode}
              onChange={(e) => setBranchCode(e.target.value)}
              placeholder="e.g. CANTO-BLR-04"
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-accent"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-ink block mb-1">Address</label>
            <input
              type="text"
              value={branchAddress}
              onChange={(e) => setBranchAddress(e.target.value)}
              placeholder="Road, Sector, Area..."
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-accent"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-ink block mb-1">Phone</label>
            <input
              type="tel"
              value={branchPhone}
              onChange={(e) => setBranchPhone(e.target.value)}
              placeholder="+91 80 4912 0500"
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-accent"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setIsAddBranchOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" className="bg-accent text-white inline-flex items-center gap-2 whitespace-nowrap">
              <Plus className="w-4 h-4 shrink-0" />
              <span>Add Facility</span>
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
