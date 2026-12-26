import React, { useEffect } from 'react';
import { ToastProvider } from './components/common/Toast';
import { RouterProvider, useRouter } from './lib/router';
import { PrivacyPolicyPage } from './components/public/PrivacyPolicyPage';
import { HospitalRequirementsQuestionnaire } from './components/public/HospitalRequirementsQuestionnaire';
import { DoctorWorkspace } from './components/doctor/DoctorWorkspace';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { HospitalAdminSetupPassword } from './components/hospital-admin/HospitalAdminSetupPassword';
import { HospitalAdminDashboard } from './components/hospital-admin/HospitalAdminDashboard';
import { CommonLoginPage } from './components/auth/CommonLoginPage';
import { ResetPasswordPage } from './components/auth/ResetPasswordPage';
import { HospitalPatientFlow } from './components/patient-flow/HospitalPatientFlow';
import { HospitalPublicLanding } from './components/patient-flow/HospitalPublicLanding';
import { PatientNotFound404 } from './components/patient-flow/PatientNotFound404';
import { NoAccessPage } from './components/common/NoAccessPage';
import { ErrorBoundary } from './components/common/ErrorBoundary';
// TEMPORARY DEV PREVIEW — REMOVE BEFORE PRODUCTION
import { DesignSystemShowcase } from './components/design-system';

const RedirectToLogin: React.FC = () => {
  const { navigate } = useRouter();
  useEffect(() => {
    navigate('/login', { replace: true });
  }, [navigate]);
  return <CommonLoginPage />;
};

function getActivePortalRole(): 'super_admin' | 'hospital_admin' | 'doctor' | 'other' | null {
  if (typeof window === 'undefined') return null;
  try {
    const devRaw = sessionStorage.getItem('canto_developer_session');
    if (devRaw) {
      const d = JSON.parse(devRaw);
      if (d?.token) return 'super_admin';
    }
    const haRaw =
      sessionStorage.getItem('canto_hospital_admin_session') ||
      localStorage.getItem('canto_hospital_admin_session');
    if (haRaw) {
      const ha = JSON.parse(haRaw);
      if (ha?.token) return 'hospital_admin';
    }
    const docRaw = sessionStorage.getItem('canto_doctor_session');
    if (docRaw) {
      const doc = JSON.parse(docRaw);
      if (doc?.token && doc?.user?.id) return 'doctor';
    }
    const patRaw = sessionStorage.getItem('canto_patient_session');
    if (patRaw) {
      const pat = JSON.parse(patRaw);
      if (pat?.token) return 'other';
    }
  } catch {
    return null;
  }
  return null;
}

export const AppContent: React.FC = () => {
  const { pathname, route, params, navigate } = useRouter();

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const isPrivateOrAuth =
      route === 'login' ||
      route === 'developer-login' ||
      route === 'hospital-admin-login' ||
      route === 'forgot-password' ||
      route === 'reset-password' ||
      route === 'hospital-admin-setup' ||
      route === 'admin-root' ||
      route === 'admin-hospital' ||
      route === 'admin-hospital-branch' ||
      route === 'admin-hospital-doctor' ||
      route === 'developer-admin' ||
      route === 'hospital-admin-dashboard' ||
      route === 'doctor-dashboard';
    let meta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    if (isPrivateOrAuth) {
      if (!meta) {
        meta = document.createElement('meta');
        meta.name = 'robots';
        document.head.appendChild(meta);
      }
      meta.content = 'noindex, nofollow';
    } else if (meta) {
      meta.content = 'index, follow';
    }
  }, [route]);

  if (route === 'design-system') {
    return <DesignSystemShowcase />;
  }

  if (route === 'privacy') {
    return <PrivacyPolicyPage />;
  }

  if (route === 'requirements') {
    return <HospitalRequirementsQuestionnaire />;
  }

  if (route === 'login' || route === 'developer-login' || route === 'hospital-admin-login') {
    return <CommonLoginPage />;
  }

  if (route === 'forgot-password') {
    return <CommonLoginPage initialForgotView />;
  }

  if (route === 'reset-password') {
    return <ResetPasswordPage />;
  }

  if (route === 'hospital-admin-setup') {
    return <HospitalAdminSetupPassword />;
  }

  if (
    route === 'admin-root' ||
    route === 'admin-hospital' ||
    route === 'admin-hospital-branch' ||
    route === 'admin-hospital-doctor' ||
    route === 'developer-admin' ||
    route === 'hospital-admin-dashboard' ||
    route === 'doctor-dashboard'
  ) {
    const role = getActivePortalRole();
    if (!role) {
      return <RedirectToLogin />;
    }
    if (role === 'other') {
      return <NoAccessPage />;
    }
    if (role === 'doctor') {
      if (route === 'admin-hospital' || route === 'admin-hospital-branch') {
        return <NoAccessPage />;
      }
      return (
        <DoctorWorkspace
          expectedHospitalSlug={params.hospitalSlug}
          expectedDoctorSlug={params.doctorSlug}
        />
      );
    }
    if (role === 'hospital_admin') {
      return (
        <HospitalAdminDashboard
          hospitalSlugProp={params.hospitalSlug}
          branchSlugProp={params.branchSlug}
          doctorSlugProp={params.doctorSlug}
        />
      );
    }
    // super_admin
    if (route === 'admin-hospital' || route === 'admin-hospital-branch' || route === 'admin-hospital-doctor') {
      return (
        <HospitalAdminDashboard
          hospitalSlugProp={params.hospitalSlug}
          branchSlugProp={params.branchSlug}
          doctorSlugProp={params.doctorSlug}
        />
      );
    }
    return (
      <AdminDashboard
        activeSubTab="overview"
        onExitToPublic={() => navigate('/login')}
      />
    );
  }

  if (route === 'patient-hospital-landing') {
    return <HospitalPublicLanding hospitalSlug={params.hospitalSlug || ''} />;
  }

  if (route === 'patient-hospital-flow') {
    return <HospitalPatientFlow hospitalSlug={params.hospitalSlug || ''} />;
  }

  if (route === 'patient-doctor-direct') {
    return (
      <HospitalPatientFlow
        hospitalSlug={params.hospitalSlug || ''}
        directDoctorSlug={params.doctorSlug || ''}
        directBookMode={params.bookMode === '1'}
      />
    );
  }

  return <PatientNotFound404 missingPath={pathname} />;
};

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <RouterProvider>
          <AppContent />
        </RouterProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
