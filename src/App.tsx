import React, { useState, useEffect } from 'react';
import { cantoDB, subscribeToDatabase } from './lib/supabaseClient';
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
import { HospitalPatientFlow } from './components/patient-flow/HospitalPatientFlow';
import { HospitalPublicLanding } from './components/patient-flow/HospitalPublicLanding';
import { PatientNotFound404 } from './components/patient-flow/PatientNotFound404';
import { ErrorBoundary } from './components/common/ErrorBoundary';
// TEMPORARY DEV PREVIEW — REMOVE BEFORE PRODUCTION
import { DesignSystemShowcase } from './components/design-system';

export const AppContent: React.FC = () => {
  const { pathname, route, params, navigate } = useRouter();

  const [hospitals, setHospitals] = useState(cantoDB.getHospitals());
  const [branches, setBranches] = useState(cantoDB.getBranches());
  const [doctors, setDoctors] = useState(cantoDB.getDoctors());
  const [appointments, setAppointments] = useState(cantoDB.getAppointments());
  const [notifications, setNotifications] = useState(cantoDB.getWhatsAppNotifications());

  useEffect(() => {
    const unsubscribe = subscribeToDatabase(() => {
      setHospitals([...cantoDB.getHospitals()]);
      setBranches([...cantoDB.getBranches()]);
      setDoctors([...cantoDB.getDoctors()]);
      setAppointments([...cantoDB.getAppointments()]);
      setNotifications([...cantoDB.getWhatsAppNotifications()]);
    });
    return unsubscribe;
  }, []);

  if (route === 'design-system') {
    return <DesignSystemShowcase />;
  }

  if (route === 'privacy') {
    return <PrivacyPolicyPage />;
  }

  if (route === 'login') {
    return <CommonLoginPage />;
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
        hospital={hospitals[0] ?? null}
        branches={branches}
        doctors={doctors}
        appointments={appointments}
        notifications={notifications}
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
