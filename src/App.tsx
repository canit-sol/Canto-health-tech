import React from 'react';
import { ToastProvider } from './components/common/Toast';
import { RouterProvider, useRouter } from './lib/router';
import { PrivacyPolicyPage } from './components/public/PrivacyPolicyPage';
import { DoctorWorkspace } from './components/doctor/DoctorWorkspace';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { DeveloperSignIn } from './components/admin/DeveloperSignIn';
import { HospitalAdminLogin } from './components/hospital-admin/HospitalAdminLogin';
import { HospitalAdminSetupPassword } from './components/hospital-admin/HospitalAdminSetupPassword';
import { HospitalAdminDashboard } from './components/hospital-admin/HospitalAdminDashboard';
import { CommonLoginPage } from './components/auth/CommonLoginPage';
import { ResetPasswordPage } from './components/auth/ResetPasswordPage';
import { HospitalPatientFlow } from './components/patient-flow/HospitalPatientFlow';
import { HospitalPublicLanding } from './components/patient-flow/HospitalPublicLanding';
import { PatientNotFound404 } from './components/patient-flow/PatientNotFound404';
import { ErrorBoundary } from './components/common/ErrorBoundary';
// TEMPORARY DEV PREVIEW — REMOVE BEFORE PRODUCTION
import { DesignSystemShowcase } from './components/design-system';

export const AppContent: React.FC = () => {
  const { pathname, route, params, navigate } = useRouter();

  if (route === 'design-system') {
    return <DesignSystemShowcase />;
  }

  if (route === 'privacy') {
    return <PrivacyPolicyPage />;
  }

  if (route === 'login') {
    return <CommonLoginPage />;
  }

  if (route === 'forgot-password') {
    return <CommonLoginPage initialForgotView />;
  }

  if (route === 'reset-password') {
    return <ResetPasswordPage />;
  }

  if (route === 'doctor-dashboard') {
    return <DoctorWorkspace />;
  }

  if (route === 'developer-login') {
    return <DeveloperSignIn />;
  }

  if (route === 'developer-admin') {
    return (
      <AdminDashboard
        activeSubTab="overview"
        onExitToPublic={() => navigate('/login')}
      />
    );
  }

  if (route === 'hospital-admin-login') {
    return <HospitalAdminLogin />;
  }

  if (route === 'hospital-admin-setup') {
    return <HospitalAdminSetupPassword />;
  }

  if (route === 'hospital-admin-dashboard') {
    return <HospitalAdminDashboard />;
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
