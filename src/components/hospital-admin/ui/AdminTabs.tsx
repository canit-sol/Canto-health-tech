import React, { useRef } from 'react';
import { ArrowLeft } from 'lucide-react';

export interface AdminTabItem<T extends string = string> {
  id: T;
  label: string;
  icon: React.ReactNode;
}

export interface AdminTabsProps<T extends string = string> {
  tabs: AdminTabItem<T>[];
  activeTab: T;
  onChange: (tabId: T) => void;
  onBack?: () => void;
  backLabel?: string;
}

/**
 * Full-width Hospital Admin tab bar below the top header.
 * Left back arrow, followed by icon+label tabs where the active tab is a filled navy pill
 * and inactive tabs are plain text. Full keyboard ArrowLeft/ArrowRight navigation & focus rings.
 */
export function AdminTabs<T extends string = string>({
  tabs,
  activeTab,
  onChange,
  onBack,
  backLabel = 'Go back',
}: AdminTabsProps<T>) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const nextIndex = (index + 1) % tabs.length;
      tabRefs.current[nextIndex]?.focus();
      onChange(tabs[nextIndex].id);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prevIndex = (index - 1 + tabs.length) % tabs.length;
      tabRefs.current[prevIndex]?.focus();
      onChange(tabs[prevIndex].id);
    } else if (e.key === 'Home') {
      e.preventDefault();
      tabRefs.current[0]?.focus();
      onChange(tabs[0].id);
    } else if (e.key === 'End') {
      e.preventDefault();
      const last = tabs.length - 1;
      tabRefs.current[last]?.focus();
      onChange(tabs[last].id);
    }
  };

  return (
    <div className="w-full bg-white border-b border-ink-divider">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-2.5 flex items-center gap-2 sm:gap-3 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label={backLabel}
            title={backLabel}
            className="min-w-[40px] min-h-[40px] rounded-xl text-ink-body hover:text-ink hover:bg-canvas inline-flex items-center justify-center transition-colors shrink-0 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          </button>
        )}

        <nav
          role="tablist"
          aria-label="Hospital Administration Sections"
          className="flex items-center gap-1.5 sm:gap-2 min-w-0"
        >
          {tabs.map((tab, idx) => {
            const isActive = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                type="button"
                role="tab"
                id={`admin-tab-${tab.id}`}
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                onClick={() => onChange(tab.id)}
                onKeyDown={(e) => handleKeyDown(e, idx)}
                className={`min-h-[40px] px-3.5 sm:px-4 py-2 rounded-xl text-sm inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-all focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  isActive
                    ? 'bg-accent text-white font-semibold shadow-subtle'
                    : 'bg-transparent text-ink-body font-medium hover:text-ink hover:bg-canvas'
                }`}
              >
                <span className={`shrink-0 ${isActive ? 'text-white' : 'text-ink-icon'}`} aria-hidden="true">
                  {tab.icon}
                </span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
