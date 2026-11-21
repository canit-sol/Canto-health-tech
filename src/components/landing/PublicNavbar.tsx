import React, { useState } from 'react';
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
    <header className="sticky top-0 z-30 bg-white border-b border-[#E5ECEA] transition-colors duration-150">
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
                ? 'text-[#0C1F1D] border-[#0F6B5E]'
                : 'text-[#4B5E5B] hover:text-[#0C1F1D] border-transparent'
            }`}
          >
            Home
          </button>
          <button
            type="button"
            onClick={() => handleNav('/directory?type=hospitals')}
            className={`h-full inline-flex items-center text-[15px] font-medium transition-colors border-b-2 ${
              isHospitals
                ? 'text-[#0C1F1D] border-[#0F6B5E]'
                : 'text-[#4B5E5B] hover:text-[#0C1F1D] border-transparent'
            }`}
          >
            Hospitals
          </button>
          <button
            type="button"
            onClick={() => handleNav('/directory?type=clinics')}
            className={`h-full inline-flex items-center text-[15px] font-medium transition-colors border-b-2 ${
              isClinics
                ? 'text-[#0C1F1D] border-[#0F6B5E]'
                : 'text-[#4B5E5B] hover:text-[#0C1F1D] border-transparent'
            }`}
          >
            Clinics
          </button>
          <button
            type="button"
            onClick={() => handleNav('/directory?type=doctors')}
            className={`h-full inline-flex items-center text-[15px] font-medium transition-colors border-b-2 ${
              isDoctors
                ? 'text-[#0C1F1D] border-[#0F6B5E]'
                : 'text-[#4B5E5B] hover:text-[#0C1F1D] border-transparent'
            }`}
          >
            Doctors
          </button>
        </nav>

        {/* Far Right: Primary CTA & Mobile Menu Toggle */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => handleNav('/directory?type=doctors')}
            className="hidden sm:inline-flex items-center justify-center px-5 py-2.5 rounded-lg text-[14px] font-medium text-white bg-[#0F6B5E] hover:bg-[#0D5B50] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F6B5E] focus-visible:ring-offset-2"
          >
            Book Appointment
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden p-2.5 rounded-lg border border-[#E5ECEA] text-[#0C1F1D] hover:border-[#0F6B5E] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F6B5E]"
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
        <div className="md:hidden bg-white border-t border-[#E5ECEA] px-6 py-4 space-y-1.5">
          <button
            type="button"
            onClick={() => handleNav('/')}
            className={`block w-full text-left px-3.5 py-2.5 rounded-lg text-[15px] font-medium transition-colors ${
              isHome ? 'text-[#0F6B5E] bg-[#F0FDFA]' : 'text-[#4B5E5B] hover:bg-[#F7F9F8]'
            }`}
          >
            Home
          </button>
          <button
            type="button"
            onClick={() => handleNav('/directory?type=hospitals')}
            className={`block w-full text-left px-3.5 py-2.5 rounded-lg text-[15px] font-medium transition-colors ${
              isHospitals ? 'text-[#0F6B5E] bg-[#F0FDFA]' : 'text-[#4B5E5B] hover:bg-[#F7F9F8]'
            }`}
          >
            Hospitals
          </button>
          <button
            type="button"
            onClick={() => handleNav('/directory?type=clinics')}
            className={`block w-full text-left px-3.5 py-2.5 rounded-lg text-[15px] font-medium transition-colors ${
              isClinics ? 'text-[#0F6B5E] bg-[#F0FDFA]' : 'text-[#4B5E5B] hover:bg-[#F7F9F8]'
            }`}
          >
            Clinics
          </button>
          <button
            type="button"
            onClick={() => handleNav('/directory?type=doctors')}
            className={`block w-full text-left px-3.5 py-2.5 rounded-lg text-[15px] font-medium transition-colors ${
              isDoctors ? 'text-[#0F6B5E] bg-[#F0FDFA]' : 'text-[#4B5E5B] hover:bg-[#F7F9F8]'
            }`}
          >
            Doctors
          </button>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => handleNav('/directory?type=doctors')}
              className="w-full inline-flex items-center justify-center px-5 py-3 rounded-lg text-[14px] font-medium text-white bg-[#0F6B5E] hover:bg-[#0D5B50] transition-colors"
            >
              Book Appointment
            </button>
          </div>
        </div>
      )}
    </header>
  );
};
