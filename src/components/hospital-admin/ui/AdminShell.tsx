import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  ChevronDown,
  ExternalLink,
  LogOut,
  Shield,
} from 'lucide-react';
import { AdminTabs, AdminTabItem } from './AdminTabs';

export interface AdminShellProps<T extends string = string> {
  sectionLabel?: string;
  adminName: string;
  adminEmail?: string;
  roleLabel: string;
  publicPageUrl?: string;
  notificationCount?: number;
  onNotificationsClick?: () => void;
  onSecurityClick?: () => void;
  onSignOut: () => void;
  topBanner?: React.ReactNode;
  tabs: AdminTabItem<T>[];
  activeTab: T;
  onTabChange: (tabId: T) => void;
  onBack?: () => void;
  children: React.ReactNode;
  footerBar?: React.ReactNode;
}

/**
 * Shared Hospital Admin workspace shell:
 * - 64px top header aligned to 1200px: CANTO logo, thin divider, "Hospital Administration" on left;
 *   conditional notification bell (hidden when 0) + avatar dropdown menu on right.
 * - Full-width pill AdminTabs bar directly underneath.
 * - Centered 1200px main content container + optional StickySaveBar footer slot.
 */
export function AdminShell<T extends string = string>({
  sectionLabel = 'Hospital Administration',
  adminName,
  adminEmail,
  roleLabel,
  publicPageUrl,
  notificationCount = 0,
  onNotificationsClick,
  onSecurityClick,
  onSignOut,
  topBanner,
  tabs,
  activeTab,
  onTabChange,
  onBack,
  children,
  footerBar,
}: AdminShellProps<T>) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const initials =
    adminName
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'HA';

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  return (
    <div className="min-h-screen bg-cream flex flex-col font-sans text-ink">
      {topBanner}

      {/* Sticky Top Header (64px) + Tab Bar */}
      <div className="sticky top-0 z-30">
        <header className="w-full bg-white border-b border-ink-divider">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            {/* Left: Logo + thin divider + "Hospital Administration" */}
            <div className="flex items-center gap-3.5 min-w-0">
              <img
                src="/CANTO.png"
                alt="CANTO Health Flow"
                className="h-7 sm:h-8 w-auto object-contain shrink-0"
              />
              <span
                className="h-5 w-px bg-ink-divider shrink-0 hidden sm:block"
                aria-hidden="true"
              />
              <span className="text-sm sm:text-base font-semibold text-ink tracking-tight truncate hidden sm:inline">
                {sectionLabel}
              </span>
            </div>

            {/* Right: Notification Bell (hidden if 0) + Avatar Menu */}
            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              {notificationCount > 0 && (
                <button
                  type="button"
                  onClick={onNotificationsClick}
                  aria-label={`${notificationCount} notifications`}
                  className="relative min-w-[40px] min-h-[40px] rounded-xl text-ink-body hover:text-ink hover:bg-cream-100 inline-flex items-center justify-center transition-colors focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <Bell className="w-5 h-5" aria-hidden="true" />
                  <span
                    className="absolute top-2 right-2 w-2 h-2 rounded-full bg-status-dangerSolid ring-2 ring-white"
                    aria-hidden="true"
                  />
                </button>
              )}

              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  onClick={() => setMenuOpen((prev) => !prev)}
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                  className="min-h-[44px] sm:min-h-[40px] pl-1.5 pr-2.5 py-1 rounded-xl hover:bg-cream-100 inline-flex items-center gap-2.5 transition-colors focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <span className="w-9 h-9 rounded-full bg-accent text-white font-semibold text-xs inline-flex items-center justify-center shrink-0">
                    {initials}
                  </span>
                  <span className="text-left hidden sm:block min-w-0">
                    <span className="block text-sm font-semibold text-ink leading-tight truncate max-w-[150px]">
                      {adminName}
                    </span>
                    <span className="block text-xs text-ink-muted leading-tight truncate max-w-[150px]">
                      {roleLabel}
                    </span>
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-ink-muted shrink-0 transition-transform ${
                      menuOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {menuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-64 bg-white border border-ink-divider rounded-[16px] shadow-elevated p-2 z-50 space-y-1"
                  >
                    <div className="px-3 py-2 border-b border-ink-divider/80 mb-1">
                      <p className="text-sm font-semibold text-ink truncate">{adminName}</p>
                      <p className="text-xs text-ink-muted truncate">{adminEmail || roleLabel}</p>
                    </div>

                    {onSecurityClick && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          onSecurityClick();
                        }}
                        className="w-full text-left px-3 py-2.5 rounded-xl text-sm font-medium text-ink-body hover:text-ink hover:bg-cream-100 inline-flex items-center gap-2.5 transition-colors"
                      >
                        <Shield className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
                        <span>My account / Security</span>
                      </button>
                    )}

                    {publicPageUrl && (
                      <a
                        href={publicPageUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        role="menuitem"
                        onClick={() => setMenuOpen(false)}
                        className="w-full text-left px-3 py-2.5 rounded-xl text-sm font-medium text-ink-body hover:text-ink hover:bg-cream-100 inline-flex items-center gap-2.5 transition-colors"
                      >
                        <ExternalLink className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
                        <span>Open Public Page</span>
                      </a>
                    )}

                    <div className="pt-1 mt-1 border-t border-ink-divider/80">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          onSignOut();
                        }}
                        className="w-full text-left px-3 py-2.5 rounded-xl text-sm font-medium text-status-dangerInk hover:bg-status-dangerBg inline-flex items-center gap-2.5 transition-colors"
                      >
                        <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>Sign out</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        <AdminTabs
          tabs={tabs}
          activeTab={activeTab}
          onChange={onTabChange}
          onBack={onBack}
        />
      </div>

      {/* Main Content Area aligned to 1200px */}
      <main className="flex-1 w-full">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-6 sm:py-8">
          {children}
        </div>
      </main>

      {footerBar}
    </div>
  );
}
