import React from 'react';
import { ArrowLeft, User, Stethoscope, Building2, CalendarCheck, ShieldCheck, Database } from 'lucide-react';
import { RoleType } from '../../types/database';

interface PortalHeaderProps {
  currentRole: RoleType;
  activeTab: string;
  onTabChange: (tab: string) => void;
  onBackToOverview: () => void;
  appointmentCount: number;
  doctorName?: string;
}

export const PortalHeader: React.FC<PortalHeaderProps> = ({
  currentRole,
  activeTab,
  onTabChange,
  onBackToOverview,
  appointmentCount,
  doctorName
}) => {
  const getRoleTitle = () => {
    switch (currentRole) {
      case 'patient': return 'Patient Portal';
      case 'doctor': return 'Doctor Workspace';
      case 'hospital_admin':
      case 'super_admin': return 'Hospital Administration';
    }
  };

  const getRoleIcon = () => {
    switch (currentRole) {
      case 'patient': return <User className="w-3.5 h-3.5 text-accent" />;
      case 'doctor': return <Stethoscope className="w-3.5 h-3.5 text-accent" />;
      case 'hospital_admin':
      case 'super_admin': return <Building2 className="w-3.5 h-3.5 text-accent" />;
    }
  };

  return (
    <header className="sticky top-0 z-40 bg-white backdrop-blur-md border-b border-ink-divider transition-all">
      {/* Sub-header navigation row */}
      <div className="max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between">
        <div className="flex items-center gap-5">
          {/* Back to Overview Link */}
          <button
            onClick={onBackToOverview}
            className="inline-flex items-center gap-2 text-xs font-semibold text-ink-muted hover:text-ink transition-colors py-1.5 px-3 rounded-xl hover:bg-canvas border border-ink-divider whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>CANTO Overview</span>
          </button>

          {/* Logo & Portal Badge */}
          <div className="flex items-center gap-2.5">
            <img src="/CANTO.png" alt="CANTO Health Tech" className="h-8 sm:h-9 object-contain" />
            <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-accent bg-accent-soft rounded-full">
              {getRoleIcon()}
              {getRoleTitle()}
            </span>
          </div>

          {/* Portal Sub-tabs */}
          <nav className="hidden md:flex items-center gap-1">
            {currentRole === 'patient' && (
              <>
                <button
                  onClick={() => onTabChange('doctors')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    activeTab === 'doctors' ? 'text-accent bg-accent-soft' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Find Doctors
                </button>
                <button
                  onClick={() => onTabChange('branches')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    activeTab === 'branches' ? 'text-accent bg-accent-soft' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Care Hubs
                </button>
                <button
                  onClick={() => onTabChange('specialities')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    activeTab === 'specialities' ? 'text-accent bg-accent-soft' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Specialties
                </button>
              </>
            )}

            {currentRole === 'doctor' && (
              <>
                <button
                  onClick={() => onTabChange('doctor-queue')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    activeTab === 'doctor-queue' ? 'text-accent bg-accent-soft' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Today's Queue
                </button>
                <button
                  onClick={() => onTabChange('doctor-schedule')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    activeTab === 'doctor-schedule' ? 'text-accent bg-accent-soft' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Schedule Rules
                </button>
                <button
                  onClick={() => onTabChange('doctor-calendar')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    activeTab === 'doctor-calendar' ? 'text-accent bg-accent-soft' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Upcoming Appointments
                </button>
              </>
            )}

            {(currentRole === 'hospital_admin' || currentRole === 'super_admin') && (
              <>
                <button
                  onClick={() => onTabChange('admin-overview')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    activeTab === 'admin-overview' ? 'text-accent bg-accent-soft' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Metrics
                </button>
                <button
                  onClick={() => onTabChange('admin-doctors')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    activeTab === 'admin-doctors' ? 'text-accent bg-accent-soft' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Doctors
                </button>
                <button
                  onClick={() => onTabChange('admin-branches')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    activeTab === 'admin-branches' ? 'text-accent bg-accent-soft' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Facilities
                </button>
                <button
                  onClick={() => onTabChange('admin-outbox')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    activeTab === 'admin-outbox' ? 'text-accent bg-accent-soft' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Zoho WhatsApp Outbox
                </button>
                <button
                  onClick={() => onTabChange('admin-master-log')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    activeTab === 'admin-master-log' ? 'text-accent bg-accent-soft' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Master Log
                </button>
              </>
            )}
          </nav>
        </div>

        {/* Right side information */}
        <div className="flex items-center gap-3">
          {currentRole === 'patient' && (
            <button
              onClick={() => onTabChange('my-appointments')}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-semibold text-ink hover:bg-canvas border border-ink-divider transition-colors relative whitespace-nowrap"
            >
              <CalendarCheck className="w-3.5 h-3.5 text-accent shrink-0" />
              <span>My Appointments</span>
              {appointmentCount > 0 && (
                <span className="bg-accent text-white text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center shrink-0">
                  {appointmentCount}
                </span>
              )}
            </button>
          )}

          {currentRole === 'doctor' && (
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-status-successSolid animate-pulse"></span>
              <span className="text-xs font-semibold text-ink">{doctorName || 'Dr. Specialist'}</span>
            </div>
          )}

          {(currentRole === 'hospital_admin' || currentRole === 'super_admin') && (
            <span className="text-xs font-medium text-ink-muted hidden sm:inline">
              CANTO Central Health &bull; License: REG-KA-2026-9812
            </span>
          )}
        </div>
      </div>
    </header>
  );
};
