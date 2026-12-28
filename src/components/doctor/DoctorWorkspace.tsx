import React, { useEffect, useState, useCallback } from 'react';
import { ShieldAlert, LogOut, RefreshCw } from 'lucide-react';
import { useRouter } from '../../lib/router';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { PortalHeader } from '../common/PortalHeader';
import { NoAccessPage } from '../common/NoAccessPage';
import { DoctorDashboard } from './DoctorDashboard';
import { DSButton, DSCard, DSSkeletonCard } from '../design-system';
import type { Doctor, Appointment } from '../../types/database';

interface DoctorSession {
  token: string;
  user: {
    id: string;
    email: string;
    first_name?: string;
    last_name?: string;
    name?: string;
  };
}

interface DoctorWorkspaceProps {
  expectedHospitalSlug?: string;
  expectedDoctorSlug?: string;
}

/**
 * Authenticated Doctor Workspace wrapper for /admin and /admin/hospital/<slug>/doctor/<slug>.
 * Loads strictly the signed-in doctor's own profile, assignments, and appointments from the backend.
 */
export const DoctorWorkspace: React.FC<DoctorWorkspaceProps> = ({
  expectedHospitalSlug,
  expectedDoctorSlug,
}) => {
  const { navigate } = useRouter();
  const [activeTab, setActiveTab] = useState<string>('doctor-queue');
  const [isLoading, setIsLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [doctor, setDoctor] = useState<(Doctor & { assignments?: any[] }) | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [reloadTick, setReloadTick] = useState(0);

  const handleSignOut = useCallback(() => {
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('canto_doctor_session');
      localStorage.removeItem('canto_doctor_session');
    }
    navigate('/login', { replace: true });
  }, [navigate]);

  const handleRefresh = useCallback(() => {
    setReloadTick((t) => t + 1);
  }, []);

  // Re-validate doctor session when returning to a long-idle background browser tab
  useEffect(() => {
    if (typeof document === 'undefined') return;
    let lastCheckedAt = Date.now();
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheckedAt > 5 * 60 * 1000) {
        lastCheckedAt = Date.now();
        setReloadTick((t) => t + 1);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const rawSession = typeof window !== 'undefined' ? sessionStorage.getItem('canto_doctor_session') : null;
    if (!rawSession) {
      navigate('/login', { replace: true });
      return;
    }

    let parsed: DoctorSession | null = null;
    try {
      parsed = JSON.parse(rawSession);
    } catch {
      parsed = null;
    }

    if (!parsed?.token || !parsed?.user?.id) {
      handleSignOut();
      return;
    }

    setIsLoading(true);
    setAuthError(null);
    setIsForbidden(false);

    const headers = { Authorization: `Bearer ${parsed.token}` };
    Promise.all([
      fetch(apiUrl(`/api/doctors/${encodeURIComponent(parsed.user.id)}`), { headers }),
      fetch(apiUrl('/api/appointments'), { headers }),
    ])
      .then(async ([docRes, apptRes]) => {
        if (cancelled) return;
        if (docRes.status === 401 || apptRes.status === 401) {
          handleSignOut();
          return;
        }
        if (docRes.status === 403 || apptRes.status === 403) {
          setIsForbidden(true);
          setAuthError('You do not have clinician permissions to view this workspace.');
          setIsLoading(false);
          return;
        }
        if (!docRes.ok) {
          throw await extractApiError(docRes, 'Failed to load clinician profile.');
        }
        if (!apptRes.ok) {
          throw await extractApiError(apptRes, 'Failed to load clinician appointments.');
        }

        const docData = await docRes.json();
        const apptData = await apptRes.json();

        const actualHospitalSlug = String(docData.hospital?.slug || docData.hospital_slug || '').toLowerCase();
        const actualDoctorSlug = String(docData.slug || docData.doctor_slug || '').toLowerCase();
        if (
          (expectedHospitalSlug && actualHospitalSlug && actualHospitalSlug !== expectedHospitalSlug.toLowerCase()) ||
          (expectedDoctorSlug && actualDoctorSlug && actualDoctorSlug !== expectedDoctorSlug.toLowerCase())
        ) {
          setIsForbidden(true);
          setAuthError('You do not have permissions to access this page');
          setIsLoading(false);
          return;
        }
        if (
          typeof window !== 'undefined' &&
          window.location.pathname === '/admin' &&
          actualHospitalSlug &&
          actualDoctorSlug
        ) {
          window.history.replaceState({}, '', `/admin/hospital/${encodeURIComponent(actualHospitalSlug)}/doctor/${encodeURIComponent(actualDoctorSlug)}`);
        }

        const mappedDoctor: Doctor & { assignments?: any[] } = {
          id: docData.id,
          profile: {
            id: docData.profile?.id || docData.id,
            first_name: docData.profile?.first_name || '',
            last_name: docData.profile?.last_name || '',
            email: docData.profile?.email || '',
            phone: docData.profile?.phone || '',
            avatar_url: docData.profile?.avatar_url || '',
            created_at: docData.profile?.created_at || '',
          },
          medical_license_number: docData.medical_license_number || '',
          qualification: docData.qualification || '',
          experience_years: Number(docData.experience_years || 0),
          bio: docData.bio || '',
          consultation_fee: docData.consultation_fee ?? null,
          is_verified: Boolean(docData.is_verified),
          is_demo: false,
          specialities: docData.specialities || [],
          assignments: docData.assignments || [],
        };

        const mappedAppointments: Appointment[] = (Array.isArray(apptData) ? apptData : []).map((a: any) => ({
          id: a.id,
          booking_reference: a.booking_reference,
          digital_token: a.digital_token || '',
          patient_id: a.patient_id || '',
          doctor_id: a.doctor_id,
          hospital_id: a.hospital_id,
          branch_id: a.branch_id,
          doctor_assignment_id: a.doctor_assignment_id || '',
          slot_id: a.slot_id || '',
          appointment_date: a.appointment_date,
          start_time: a.start_time,
          end_time: a.end_time,
          consultation_type: a.consultation_type || 'in_person',
          consultation_fee: Number(a.consultation_fee || 0),
          status: a.status || 'booked',
          chief_complaint: a.chief_complaint || '',
          symptoms: a.symptoms || '',
          payment_status: a.payment_status || 'pending',
          is_demo: Boolean(a.is_demo || false),
          created_at: a.created_at || '',
          patient: {
            id: a.patient?.id || a.patient_id || '',
            date_of_birth: '',
            gender: 'prefer_not_to_say',
            is_demo: false,
            profile: {
              id: a.patient?.id || a.patient_id || '',
              first_name: a.patient?.first_name || 'Patient',
              last_name: a.patient?.last_name || '',
              email: a.patient?.email || '',
              phone: a.patient?.phone || '',
              created_at: '',
            },
          },
          branch: a.branch
            ? ({
                id: a.branch.id,
                name: a.branch.name,
                code: a.branch.code,
              } as Appointment['branch'])
            : undefined,
        }));

        setDoctor(mappedDoctor);
        setAppointments(mappedAppointments);
        setIsLoading(false);
      })
      .catch((err: any) => {
        if (!cancelled) {
          setAuthError(
            err?.message || 'Unable to load your clinician workspace right now. Please try again.'
          );
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [navigate, handleSignOut, reloadTick, expectedHospitalSlug, expectedDoctorSlug]);

  if (isForbidden) {
    return <NoAccessPage onSignOut={handleSignOut} />;
  }

  const doctorDisplayName = doctor?.profile
    ? `${doctor.profile.first_name || ''} ${doctor.profile.last_name || ''}`.trim() || 'Doctor Workspace'
    : 'Doctor Workspace';

  return (
    <div className="min-h-screen bg-canvas flex flex-col font-sans text-ink">
      <PortalHeader
        currentRole="doctor"
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onBackToOverview={handleSignOut}
        appointmentCount={appointments.length}
        doctorName={doctorDisplayName}
      />

      <main className="flex-1 bg-canvas">
        {isLoading ? (
          <div className="max-w-4xl mx-auto px-4 py-10 space-y-4">
            <DSSkeletonCard lines={3} />
            <DSSkeletonCard lines={4} />
          </div>
        ) : authError || !doctor ? (
          <div className="max-w-lg mx-auto px-4 py-16">
            <DSCard surface="white" padding="lg" className="text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-status-dangerBg text-status-dangerInk flex items-center justify-center mx-auto">
                <ShieldAlert className="w-6 h-6" aria-hidden="true" />
              </div>
              <h1 className="text-ds-h2 text-ink">
                {isForbidden ? 'Access Restricted' : 'Unable to Load Workspace'}
              </h1>
              <p className="text-sm text-ink-body leading-relaxed">
                {authError || 'Please sign in with a valid doctor account.'}
              </p>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
                {!isForbidden && (
                  <DSButton
                    variant="primary"
                    icon={<RefreshCw className="w-4 h-4" />}
                    onClick={handleRefresh}
                  >
                    Retry
                  </DSButton>
                )}
                <DSButton
                  variant={isForbidden ? 'primary' : 'secondary'}
                  icon={<LogOut className="w-4 h-4" />}
                  onClick={handleSignOut}
                >
                  Return to Sign In
                </DSButton>
              </div>
            </DSCard>
          </div>
        ) : (
          <DoctorDashboard
            doctor={doctor}
            appointments={appointments}
            activeSubTab={
              activeTab === 'doctor-schedule'
                ? 'schedule'
                : activeTab === 'doctor-calendar'
                ? 'calendar'
                : activeTab === 'doctor-profile'
                ? 'profile'
                : 'queue'
            }
            allDoctors={[doctor]}
            onAppointmentsUpdated={handleRefresh}
          />
        )}
      </main>
    </div>
  );
};
