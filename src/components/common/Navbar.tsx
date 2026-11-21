import React from 'react';
import { Stethoscope, ShieldCheck, UserCheck, CalendarCheck, Sparkles, Database } from 'lucide-react';
import { RoleType } from '../../types/database';

interface NavbarProps {
  currentRole: RoleType;
  onRoleChange: (role: RoleType) => void;
  activeTab: string;
  onTabChange: (tab: string) => void;
  appointmentCount: number;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentRole,
  onRoleChange,
  activeTab,
  onTabChange,
  appointmentCount
}) => {
  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-canto-border transition-all">
      {/* Top Utility System Bar */}
      <div className="bg-canto-surface border-b border-canto-border/60 py-1.5 px-4 sm:px-8 text-xs text-canto-secondary flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1.5 font-medium text-canto-primary">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            CANTO Health Flow Engine
          </span>
          <span className="hidden sm:inline text-canto-border">|</span>
          <span className="hidden sm:inline text-[11px] text-canto-secondary">
            Multi-Tenant Relational PostgreSQL 16 &bull; Zoho CPaaS Integrated
          </span>
        </div>

        {/* Role Switcher Pill */}
        <div className="flex items-center gap-1 bg-white p-0.5 rounded-full border border-canto-border shadow-subtle">
          <button
            onClick={() => onRoleChange('patient')}
            className={`flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium transition-all ${
              currentRole === 'patient'
                ? 'bg-canto-teal text-white shadow-sm'
                : 'text-canto-secondary hover:text-canto-primary'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>Patient</span>
          </button>
          
          <button
            onClick={() => onRoleChange('doctor')}
            className={`flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium transition-all ${
              currentRole === 'doctor'
                ? 'bg-canto-teal text-white shadow-sm'
                : 'text-canto-secondary hover:text-canto-primary'
            }`}
          >
            <Stethoscope className="w-3.5 h-3.5" />
            <span>Doctor Workspace</span>
          </button>

          <button
            onClick={() => onRoleChange('hospital_admin')}
            className={`flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium transition-all ${
              currentRole === 'hospital_admin' || currentRole === 'super_admin'
                ? 'bg-canto-teal text-white shadow-sm'
                : 'text-canto-secondary hover:text-canto-primary'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Admin</span>
          </button>
        </div>
      </div>

      {/* Main Navigation Bar */}
      <div className="max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between">
        {/* Brand & Logo */}
        <div className="flex items-center gap-6">
          <div 
            onClick={() => onTabChange('home')}
            className="flex items-center gap-3 cursor-pointer group"
          >
            <img 
              src="/CANTO.png" 
              alt="CANTO Health Tech" 
              className="h-9 sm:h-10 object-contain transition-transform group-hover:scale-[1.02]" 
            />
          </div>

          {/* Navigation Items (Role Dependent) */}
          <nav className="hidden md:flex items-center gap-1">
            {currentRole === 'patient' && (
              <>
                <button
                  onClick={() => onTabChange('home')}
                  className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                    activeTab === 'home' ? 'text-canto-teal bg-canto-soft-teal/50' : 'text-canto-secondary hover:text-canto-primary'
                  }`}
                >
                  Explore Care
                </button>
                <button
                  onClick={() => onTabChange('doctors')}
                  className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                    activeTab === 'doctors' ? 'text-canto-teal bg-canto-soft-teal/50' : 'text-canto-secondary hover:text-canto-primary'
                  }`}
                >
                  Find Doctors
                </button>
                <button
                  onClick={() => onTabChange('branches')}
                  className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                    activeTab === 'branches' ? 'text-canto-teal bg-canto-soft-teal/50' : 'text-canto-secondary hover:text-canto-primary'
                  }`}
                >
                  Care Hubs & Facilities
                </button>
                <button
                  onClick={() => onTabChange('specialities')}
                  className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                    activeTab === 'specialities' ? 'text-canto-teal bg-canto-soft-teal/50' : 'text-canto-secondary hover:text-canto-primary'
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
                  className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                    activeTab === 'doctor-queue' ? 'text-canto-teal bg-canto-soft-teal/50' : 'text-canto-secondary hover:text-canto-primary'
                  }`}
                >
                  Today's Patient Queue
                </button>
                <button
                  onClick={() => onTabChange('doctor-schedule')}
                  className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                    activeTab === 'doctor-schedule' ? 'text-canto-teal bg-canto-soft-teal/50' : 'text-canto-secondary hover:text-canto-primary'
                  }`}
                >
                  Schedule & Shift Rules
                </button>
                <button
                  onClick={() => onTabChange('doctor-calendar')}
                  className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                    activeTab === 'doctor-calendar' ? 'text-canto-teal bg-canto-soft-teal/50' : 'text-canto-secondary hover:text-canto-primary'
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
                  className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                    activeTab === 'admin-overview' ? 'text-canto-teal bg-canto-soft-teal/50' : 'text-canto-secondary hover:text-canto-primary'
                  }`}
                >
                  Command Center
                </button>
                <button
                  onClick={() => onTabChange('admin-doctors')}
                  className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                    activeTab === 'admin-doctors' ? 'text-canto-teal bg-canto-soft-teal/50' : 'text-canto-secondary hover:text-canto-primary'
                  }`}
                >
                  Doctor Roster
                </button>
                <button
                  onClick={() => onTabChange('admin-branches')}
                  className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                    activeTab === 'admin-branches' ? 'text-canto-teal bg-canto-soft-teal/50' : 'text-canto-secondary hover:text-canto-primary'
                  }`}
                >
                  Hospitals & Branches
                </button>
                <button
                  onClick={() => onTabChange('admin-outbox')}
                  className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                    activeTab === 'admin-outbox' ? 'text-canto-teal bg-canto-soft-teal/50' : 'text-canto-secondary hover:text-canto-primary'
                  }`}
                >
                  Zoho WhatsApp Outbox
                </button>
                <button
                  onClick={() => onTabChange('admin-master-log')}
                  className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                    activeTab === 'admin-master-log' ? 'text-canto-teal bg-canto-soft-teal/50' : 'text-canto-secondary hover:text-canto-primary'
                  }`}
                >
                  Master Appointments
                </button>
              </>
            )}
          </nav>
        </div>

        {/* Right Action Area */}
        <div className="flex items-center gap-3">
          {currentRole === 'patient' && (
            <button
              onClick={() => onTabChange('my-appointments')}
              className="flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium text-canto-primary hover:bg-canto-surface border border-canto-border transition-colors relative"
            >
              <CalendarCheck className="w-4 h-4 text-canto-teal" />
              <span>My Appointments</span>
              {appointmentCount > 0 && (
                <span className="bg-canto-teal text-white text-[11px] font-semibold w-5 h-5 rounded-full flex items-center justify-center">
                  {appointmentCount}
                </span>
              )}
            </button>
          )}

          {currentRole === 'doctor' && (
            <div className="flex items-center gap-2.5">
              <img 
                src="https://images.unsplash.com/photo-1559839734-2b71ea197ec2?auto=format&fit=crop&q=80&w=120&h=120"
                alt="Dr. Ananya Sharma" 
                className="w-8 h-8 rounded-full object-cover border border-canto-border"
              />
              <div className="text-left hidden sm:block">
                <p className="text-xs font-semibold text-canto-primary leading-tight">Dr. Ananya Sharma</p>
                <p className="text-[11px] text-canto-secondary">Dermatology &bull; Active Shift</p>
              </div>
            </div>
          )}

          {(currentRole === 'hospital_admin' || currentRole === 'super_admin') && (
            <div className="flex items-center gap-2">
              <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-canto-surface border border-canto-border text-xs text-canto-primary font-medium">
                <Database className="w-3.5 h-3.5 text-canto-teal" />
                CANTO Central Health (Indiranagar)
              </span>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
