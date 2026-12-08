import React, { useState } from 'react';
import { LogIn } from 'lucide-react';
import { useRouter } from '../../lib/router';

interface PublicNavbarProps {
  onNavigateSection?: (sectionId: string) => void;
  onEnterPlatform?: () => void;
}

export const PublicNavbar: React.FC<PublicNavbarProps> = () => {
  const { pathname, queryParams, navigate } = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const currentType = queryParams.get('type');
  const isHome = pathname === '/' || pathname === '';
  const isDirectory = pathname === '/directory';
  const isHospitals = (isDirectory && (currentType === 'hospitals' || !currentType)) || pathname.startsWith('/hospitals');
  const isClinics = isDirectory && currentType === 'clinics';
  const isDoctors = (isDirectory && currentType === 'doctors') || pathname.startsWith('/doctors');

  const handleNav = (path: string) => {
    setMobileMenuOpen(false);
    navigate(path);
  };

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-ink-divider transition-colors duration-150">
      <div className="max-w-7xl mx-auto px-6 lg:px-8 h-20 flex items-center justify-between gap-4">
        {/* Left: CANTO Health Tech Logo */}
        <div
          onClick={() => handleNav('/')}
          role="link"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleNav('/');
          }}
          className="inline-flex items-center gap-3 cursor-pointer select-none focus:outline-none shrink-0 rounded"
          aria-label="CANTO Health Tech Home"
        >
          <img
            src="/CANTO.png"
            alt="CANTO Health Tech"
            className="h-9 sm:h-10 object-contain"
          />
        </div>

        {/* Center/Right: Desktop Navigation Links */}
        <nav aria-label="Primary Navigation" className="hidden md:flex items-center h-full gap-8">
          <button
            type="button"
            onClick={() => handleNav('/')}
            className={`h-full inline-flex items-center text-[15px] font-medium transition-colors border-b-2 ${
              isHome
                ? 'text-ink border-accent'
                : 'text-ink-body hover:text-ink border-transparent'
            }`}
          >
            Home
          </button>
          <button
            type="button"
            onClick={() => handleNav('/directory?type=hospitals')}
            className={`h-full inline-flex items-center text-[15px] font-medium transition-colors border-b-2 ${
              isHospitals
                ? 'text-ink border-accent'
                : 'text-ink-body hover:text-ink border-transparent'
            }`}
          >
            Hospitals
          </button>
          <button
            type="button"
            onClick={() => handleNav('/directory?type=clinics')}
            className={`h-full inline-flex items-center text-[15px] font-medium transition-colors border-b-2 ${
              isClinics
                ? 'text-ink border-accent'
                : 'text-ink-body hover:text-ink border-transparent'
            }`}
          >
            Clinics
          </button>
          <button
            type="button"
            onClick={() => handleNav('/directory?type=doctors')}
            className={`h-full inline-flex items-center text-[15px] font-medium transition-colors border-b-2 ${
              isDoctors
                ? 'text-ink border-accent'
                : 'text-ink-body hover:text-ink border-transparent'
            }`}
          >
            Doctors
          </button>
        </nav>

        {/* Far Right: Primary CTA, Sign In & Mobile Menu Toggle */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => handleNav('/login')}
            className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-[13px] font-semibold border transition-colors whitespace-nowrap ${
              pathname === '/login'
                ? 'border-accent text-accent bg-accent-soft'
                : 'border-ink-border text-ink hover:border-accent hover:text-accent-hover bg-white'
            }`}
          >
            <LogIn className="w-4 h-4 shrink-0 text-accent" />
            <span>Sign In</span>
          </button>

          <button
            type="button"
            onClick={() => handleNav('/directory?type=doctors')}
            className="hidden sm:inline-flex items-center justify-center px-4 py-2 rounded-lg text-[13px] font-medium text-white bg-accent hover:bg-accent-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 whitespace-nowrap"
          >
            Book Appointment
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden p-2.5 rounded-lg border border-ink-divider text-ink hover:border-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            aria-label="Toggle Menu"
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M3 5.5H17M3 10H17M3 14.5H17" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>

      {/* Mobile Navigation Dropdown */}
      {mobileMenuOpen && (
        <div className="md:hidden bg-white border-t border-ink-divider px-6 py-4 space-y-1.5">
          <button
            type="button"
            onClick={() => handleNav('/')}
            className={`block w-full text-left px-3.5 py-2.5 rounded-lg text-[15px] font-medium transition-colors ${
              isHome ? 'text-accent bg-accent-soft' : 'text-ink-body hover:bg-canvas'
            }`}
          >
            Home
          </button>
          <button
            type="button"
            onClick={() => handleNav('/directory?type=hospitals')}
            className={`block w-full text-left px-3.5 py-2.5 rounded-lg text-[15px] font-medium transition-colors ${
              isHospitals ? 'text-accent bg-accent-soft' : 'text-ink-body hover:bg-canvas'
            }`}
          >
            Hospitals
          </button>
          <button
            type="button"
            onClick={() => handleNav('/directory?type=clinics')}
            className={`block w-full text-left px-3.5 py-2.5 rounded-lg text-[15px] font-medium transition-colors ${
              isClinics ? 'text-accent bg-accent-soft' : 'text-ink-body hover:bg-canvas'
            }`}
          >
            Clinics
          </button>
          <button
            type="button"
            onClick={() => handleNav('/directory?type=doctors')}
            className={`block w-full text-left px-3.5 py-2.5 rounded-lg text-[15px] font-medium transition-colors ${
              isDoctors ? 'text-accent bg-accent-soft' : 'text-ink-body hover:bg-canvas'
            }`}
          >
            Doctors
          </button>
          <div className="pt-2 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => handleNav('/login')}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-[14px] font-semibold border border-ink-border text-ink hover:bg-accent-soft transition-colors whitespace-nowrap"
            >
              <LogIn className="w-4 h-4 shrink-0 text-accent" />
              <span>Sign In / Portals</span>
            </button>
            <button
              type="button"
              onClick={() => handleNav('/directory?type=doctors')}
              className="w-full inline-flex items-center justify-center px-5 py-2.5 rounded-lg text-[14px] font-medium text-white bg-accent hover:bg-accent-hover transition-colors whitespace-nowrap"
            >
              Book Appointment
            </button>
          </div>
        </div>
      )}
    </header>
  );
};
