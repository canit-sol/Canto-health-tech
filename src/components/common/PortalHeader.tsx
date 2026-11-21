import React from 'react';
import { ArrowLeft, User, Stethoscope, Building2, CalendarCheck, ShieldCheck, Database } from 'lucide-react';
import { RoleType } from '../../types/database';

interface PortalHeaderProps {
  currentRole: RoleType;
  activeTab: string;
  onTabChange: (tab: string) => void;
  onBackToOverview: () => void;
  appointmentCount: number;
}

export const PortalHeader: React.FC<PortalHeaderProps> = ({
  currentRole,
  activeTab,
  onTabChange,
  onBackToOverview,
  appointmentCount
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
      case 'patient': return <User className="w-3.5 h-3.5 text-canto-teal" />;
      case 'doctor': return <Stethoscope className="w-3.5 h-3.5 text-canto-teal" />;
      case 'hospital_admin':
      case 'super_admin': return <Building2 className="w-3.5 h-3.5 text-canto-teal" />;
    }
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-canto-border transition-all">
      {/* Sub-header navigation row */}
      <div className="max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between">
        <div className="flex items-center gap-6">
          {/* Back to Overview Link */}
          <button
            onClick={onBackToOverview}
            className="flex items-center gap-1.5 text-xs font-semibold text-canto-secondary hover:text-canto-primary transition-colors py-1 px-2.5 rounded hover:bg-canto-surface border border-canto-border"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>CANTO Overview</span>
          </button>

          {/* Logo & Portal Badge */}
          <div className="flex items-center gap-2.5">
            <img src="/CANTO.png" alt="CANTO Health Tech" className="h-8 sm:h-9 object-contain" />
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-bold text-canto-deep-teal bg-canto-soft-teal rounded-full border border-canto-teal/20">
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
                    activeTab === 'doctors' ? 'text-canto-teal bg-canto-soft-teal/60' : 'text-canto-secondary hover:text-canto-primary'
                  }`}
                >
                  Find Doctors
                </button>
                <button
                  onClick={() => onTabChange('branches')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    activeTab === 'branches' ? 'text-canto-teal bg-canto-soft-teal/60' : 'text-canto-secondary hover:text-canto-primary'
                  }`}
                >
                  Care Hubs
                </button>
                <button
                  onClick={() => onTabChange('specialities')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    activeTab === 'specialities' ? 'text-canto-teal bg-canto-soft-teal/60' : 'text-canto-secondary hover:text-canto-primary'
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
                    activeTab === 'doctor-queue' ? 'text-canto-teal bg-canto-soft-teal/60' : 'text-canto-secondary hover:text-canto-primary'
                  }`}
                >
                  Today's Queue
                </button>
                <button
                  onClick={() => onTabChange('doctor-schedule')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    activeTab === 'doctor-schedule' ? 'text-canto-teal bg-canto-soft-teal/60' : 'text-canto-secondary hover:text-canto-primary'
                  }`}
                >
                  Schedule Rules
                </button>
                <button
                  onClick={() => onTabChange('doctor-calendar')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    activeTab === 'doctor-calendar' ? 'text-canto-teal bg-canto-soft-teal/60' : 'text-canto-secondary hover:text-canto-primary'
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
                    activeTab === 'admin-overview' ? 'text-canto-teal bg-canto-soft-teal/60' : 'text-canto-secondary hover:text-canto-primary'
                  }`}
                >
                  Metrics
                </button>
                <button
                  onClick={() => onTabChange('admin-doctors')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    activeTab === 'admin-doctors' ? 'text-canto-teal bg-canto-soft-teal/60' : 'text-canto-secondary hover:text-canto-primary'
                  }`}
                >
                  Doctors
                </button>
                <button
                  onClick={() => onTabChange('admin-branches')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    activeTab === 'admin-branches' ? 'text-canto-teal bg-canto-soft-teal/60' : 'text-canto-secondary hover:text-canto-primary'
                  }`}
                >
                  Facilities
                </button>
                <button
                  onClick={() => onTabChange('admin-outbox')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    activeTab === 'admin-outbox' ? 'text-canto-teal bg-canto-soft-teal/60' : 'text-canto-secondary hover:text-canto-primary'
                  }`}
                >
                  Zoho WhatsApp Outbox
                </button>
                <button
                  onClick={() => onTabChange('admin-master-log')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    activeTab === 'admin-master-log' ? 'text-canto-teal bg-canto-soft-teal/60' : 'text-canto-secondary hover:text-canto-primary'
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
              className="flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-semibold text-canto-primary hover:bg-canto-surface border border-canto-border transition-colors relative"
            >
              <CalendarCheck className="w-3.5 h-3.5 text-canto-teal" />
              <span>My Appointments</span>
              {appointmentCount > 0 && (
                <span className="bg-canto-teal text-white text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center">
                  {appointmentCount}
                </span>
              )}
            </button>
          )}

          {currentRole === 'doctor' && (
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              <span className="text-xs font-semibold text-canto-primary">Dr. Ananya Sharma</span>
            </div>
          )}

          {(currentRole === 'hospital_admin' || currentRole === 'super_admin') && (
            <span className="text-xs font-medium text-canto-secondary hidden sm:inline">
              CANTO Central Health &bull; License: REG-KA-2026-9812
            </span>
          )}
        </div>
      </div>
    </header>
  );
};
