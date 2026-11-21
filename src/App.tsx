import React, { useState, useEffect } from 'react';
import { RoleType, Doctor, Speciality, Branch, Appointment, WhatsAppNotification } from './types/database';
import { cantoDB, subscribeToDatabase } from './lib/supabaseClient';
import { ToastProvider } from './components/common/Toast';
import { RouterProvider, useRouter } from './lib/router';
import { PublicNavbar } from './components/landing/PublicNavbar';
import { ProductLandingPage } from './components/landing/ProductLandingPage';
import { DirectoryPage } from './components/public/DirectoryPage';
import { HospitalPage } from './components/public/HospitalPage';
import { HospitalDoctorsPage } from './components/public/HospitalDoctorsPage';
import { DoctorProfilePage } from './components/public/DoctorProfilePage';
import { BookingDatePage } from './components/patient/BookingDatePage';
import { PortalHeader } from './components/common/PortalHeader';
import { DoctorDiscovery } from './components/patient/DoctorDiscovery';
import { BookingJourneyModal } from './components/patient/BookingJourneyModal';
import { AppointmentHistory } from './components/patient/AppointmentHistory';
import { BranchDiscovery } from './components/patient/BranchDiscovery';
import { DoctorDashboard } from './components/doctor/DoctorDashboard';
import { AdminDashboard } from './components/admin/AdminDashboard';

type ViewMode = 'public' | 'patient' | 'doctor' | 'admin';

export const AppContent: React.FC = () => {
  const { route, params, navigate } = useRouter();

  // Navigation view mode: default is public site, or ?portal=doctor | patient | admin
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    if (typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search).get('portal');
      if (p === 'doctor' || p === 'patient' || p === 'admin') return p;
    }
    return 'public';
  });
  const [activeTab, setActiveTab] = useState<string>('doctors');

  useEffect(() => {
    const handleCheckPortal = () => {
      const p = new URLSearchParams(window.location.search).get('portal');
      if (p === 'doctor' || p === 'patient' || p === 'admin') {
        setViewMode(p);
      }
    };
    window.addEventListener('popstate', handleCheckPortal);
    return () => window.removeEventListener('popstate', handleCheckPortal);
  }, []);

  // Central relational state (synchronized with PostgreSQL/SQLite schema)
  const [hospitals, setHospitals] = useState(cantoDB.getHospitals());
  const [branches, setBranches] = useState(cantoDB.getBranches());
  const [specialities, setSpecialities] = useState(cantoDB.getSpecialities());
  const [doctors, setDoctors] = useState(cantoDB.getDoctors());
  const [appointments, setAppointments] = useState(cantoDB.getAppointments());
  const [notifications, setNotifications] = useState(cantoDB.getWhatsAppNotifications());
  const [patient, setPatient] = useState(cantoDB.getPatient());

  // Interactive booking state
  const [selectedDoctorForBooking, setSelectedDoctorForBooking] = useState<Doctor | null>(null);
  const [isBookingOpen, setIsBookingOpen] = useState(false);
  const [filterSpecialitySlug, setFilterSpecialitySlug] = useState<string | undefined>(undefined);

  // Subscribe to real-time database mutations
  useEffect(() => {
    const unsubscribe = subscribeToDatabase(() => {
      setHospitals([...cantoDB.getHospitals()]);
      setBranches([...cantoDB.getBranches()]);
      setSpecialities([...cantoDB.getSpecialities()]);
      setDoctors([...cantoDB.getDoctors()]);
      setAppointments([...cantoDB.getAppointments()]);
      setNotifications([...cantoDB.getWhatsAppNotifications()]);
      setPatient({ ...cantoDB.getPatient() });
    });
    return unsubscribe;
  }, []);

  const handleEnterPortal = (portal: 'patient' | 'doctor' | 'admin') => {
    setViewMode(portal);
    if (portal === 'patient') setActiveTab('doctors');
    else if (portal === 'doctor') setActiveTab('doctor-queue');
    else if (portal === 'admin') setActiveTab('admin-overview');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBackToPublic = () => {
    setViewMode('public');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectDoctorForBooking = (doctor: Doctor) => {
    setSelectedDoctorForBooking(doctor);
    setIsBookingOpen(true);
  };

  const handleSelectDoctorForBookingById = (doctorId: string) => {
    const doc = doctors.find((d) => d.id === doctorId);
    if (doc) {
      handleSelectDoctorForBooking(doc);
    }
  };

  const handleExploreSpeciality = (slug: string) => {
    setFilterSpecialitySlug(slug);
    setViewMode('patient');
    setActiveTab('doctors');
  };

  // Active patient appointments count
  const patientAppointments = appointments.filter(
    (a) => a.patient_id === patient.id && ['requested', 'confirmed'].includes(a.status)
  );

  return (
    <div className="min-h-screen bg-white flex flex-col font-sans">
      {/* 1. PUBLIC SITE ROUTES (when viewMode is 'public') */}
      {viewMode === 'public' && (
        <>
          <PublicNavbar
            onNavigateSection={(id) => {
              if (route !== 'home') {
                navigate('/');
              } else {
                const el = document.getElementById(id);
                if (el) el.scrollIntoView({ behavior: 'smooth' });
              }
            }}
            onEnterPlatform={() => handleEnterPortal('admin')}
          />

          <main className="flex-1">
            {route === 'home' && (
              <ProductLandingPage
                onEnterPortal={handleEnterPortal}
                onSelectRealDoctorForBooking={handleSelectDoctorForBookingById}
              />
            )}

            {route === 'directory' && <DirectoryPage />}

            {route === 'hospital' && (
              <HospitalPage
                slug={params.slug || ''}
                onSelectRealDoctorForBooking={handleSelectDoctorForBookingById}
              />
            )}

            {route === 'hospital-doctors' && (
              <HospitalDoctorsPage
                slug={params.slug || ''}
                onSelectRealDoctorForBooking={handleSelectDoctorForBookingById}
              />
            )}

            {route === 'doctor' && (
              <DoctorProfilePage
                slug={params.slug || ''}
                onBookRealDoctor={handleSelectDoctorForBooking}
              />
            )}

            {route === 'book-date' && <BookingDatePage />}

            {route === 'unknown' && <DirectoryPage />}
          </main>
        </>
      )}

      {/* 2. DEDICATED PATIENT PORTAL */}
      {viewMode === 'patient' && (
        <>
          <PortalHeader
            currentRole="patient"
            activeTab={activeTab}
            onTabChange={setActiveTab}
            onBackToOverview={handleBackToPublic}
            appointmentCount={patientAppointments.length}
          />

          <main className="flex-1">
            {activeTab === 'doctors' && (
              <DoctorDiscovery
                doctors={doctors}
                specialities={specialities}
                branches={branches}
                onSelectDoctor={handleSelectDoctorForBooking}
                initialSpecialitySlug={filterSpecialitySlug}
              />
            )}

            {activeTab === 'branches' && (
              <BranchDiscovery branches={branches} />
            )}

            {activeTab === 'specialities' && (
              <div className="max-w-7xl mx-auto px-4 sm:px-8 py-10">
                <h1 className="text-3xl font-bold text-[#193638] tracking-tight mb-2">Clinical Specialties</h1>
                <p className="text-sm text-[#667A7B] mb-8">
                  Click on any specialty to view board-certified practitioners and schedule a consultation.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {specialities.map((spec) => (
                    <div
                      key={spec.id}
                      onClick={() => handleExploreSpeciality(spec.slug)}
                      className="p-5 rounded-2xl border border-[#E2E8F0] bg-white hover:border-[#CCDCDA] cursor-pointer transition-colors duration-150"
                    >
                      <h3 className="text-base font-semibold text-[#193638]">{spec.name}</h3>
                      <p className="text-sm text-[#667A7B] mt-1">{spec.description}</p>
                      <span className="text-sm font-semibold text-[#0D817C] mt-3 inline-block">
                        View Doctors &rarr;
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'my-appointments' && (
              <AppointmentHistory
                appointments={appointments.filter((a) => a.patient_id === patient.id)}
                onBookNew={() => setActiveTab('doctors')}
              />
            )}
          </main>
        </>
      )}

      {/* 3. DEDICATED DOCTOR WORKSPACE */}
      {viewMode === 'doctor' && (
        <>
          <PortalHeader
            currentRole="doctor"
            activeTab={activeTab}
            onTabChange={setActiveTab}
            onBackToOverview={handleBackToPublic}
            appointmentCount={0}
          />

          <main className="flex-1">
            <DoctorDashboard
              doctor={doctors[0]}
              appointments={appointments.filter((a) => a.doctor_id === doctors[0].id)}
              activeSubTab={
                activeTab === 'doctor-schedule'
                  ? 'schedule'
                  : activeTab === 'doctor-calendar'
                  ? 'calendar'
                  : 'queue'
              }
            />
          </main>
        </>
      )}

      {/* 4. DEDICATED HOSPITAL ADMINISTRATION */}
      {viewMode === 'admin' && (
        <>
          <PortalHeader
            currentRole="hospital_admin"
            activeTab={activeTab}
            onTabChange={setActiveTab}
            onBackToOverview={handleBackToPublic}
            appointmentCount={0}
          />

          <main className="flex-1">
            <AdminDashboard
              hospital={hospitals[0]}
              branches={branches}
              doctors={doctors}
              appointments={appointments}
              notifications={notifications}
              activeSubTab={
                activeTab === 'admin-doctors'
                  ? 'doctors'
                  : activeTab === 'admin-branches'
                  ? 'branches'
                  : activeTab === 'admin-outbox'
                  ? 'outbox'
                  : activeTab === 'admin-master-log'
                  ? 'master-log'
                  : 'overview'
              }
            />
          </main>
        </>
      )}

      {/* Booking Journey Modal (Available across all views) */}
      <BookingJourneyModal
        doctor={selectedDoctorForBooking}
        isOpen={isBookingOpen}
        onClose={() => setIsBookingOpen(false)}
        onBookingSuccess={() => {
          // Handled via reactive listener
        }}
      />

      {/* Universal Footer */}
      <footer className="bg-white border-t border-[#E5ECEA] py-10">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          {/* Left: Brand & Tagline */}
          <div>
            <div className="flex items-center gap-2.5">
              <img src="/CANTO.png" alt="CANTO Health Tech" className="h-8 object-contain" />
              <span className="font-display font-bold text-[16px] text-[#0C1F1D] tracking-tight">CANTO Health Tech</span>
            </div>
            <p className="text-sm text-[#5C706D] mt-2">Better Access. Healthier Tomorrow.</p>
          </div>

          {/* Right: Helpline, Quick Links & Copyright */}
          <div className="flex flex-col md:items-end gap-3 text-sm text-[#5C706D]">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <span className="font-medium text-[#0C1F1D]">
                Emergency &amp; OPD Helpline:{' '}
                <a href="tel:04428334455" className="text-[#0F6B5E] hover:underline font-semibold">
                  044-28334455
                </a>
              </span>
              <button type="button" onClick={() => navigate('/directory?type=hospitals')} className="hover:text-[#0C1F1D] transition-colors">
                Hospitals
              </button>
              <button type="button" onClick={() => navigate('/directory?type=clinics')} className="hover:text-[#0C1F1D] transition-colors">
                Clinics
              </button>
              <button type="button" onClick={() => navigate('/directory?type=doctors')} className="hover:text-[#0C1F1D] transition-colors">
                Doctors
              </button>
              <button type="button" onClick={() => navigate('/directory?type=hospitals')} className="hover:text-[#0C1F1D] transition-colors">
                Privacy
              </button>
            </div>
            <p className="text-xs text-[#5C706D]">© 2026 CANTO Health Tech. All rights reserved.</p>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default function App() {
  return (
    <ToastProvider>
      <RouterProvider>
        <AppContent />
      </RouterProvider>
    </ToastProvider>
  );
}
