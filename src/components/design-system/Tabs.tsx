import React from 'react';

export interface DSTabItem<T extends string = string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
  badge?: string | number;
}

export interface DSTabsProps<T extends string = string> {
  tabs: DSTabItem<T>[];
  activeTab: T;
  onChange: (tabId: T) => void;
  rightSlot?: React.ReactNode;
  className?: string;
}

/**
 * Standardized horizontal navigation tabs aligned cleanly with the 1120px canvas.
 */
export function DSTabs<T extends string = string>({
  tabs,
  activeTab,
  onChange,
  rightSlot,
  className = '',
}: DSTabsProps<T>) {
  return (
    <div
      className={`flex items-center justify-between gap-4 border-b border-ink-divider overflow-x-auto ${className}`}
    >
      <nav className="flex items-center gap-5 sm:gap-7" role="tablist">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange(tab.id)}
              className={`py-3 px-0.5 border-b-2 text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors min-h-[44px] ${
                isActive
                  ? 'border-accent text-accent'
                  : 'border-transparent text-ink-muted hover:text-ink hover:border-ink-border/60'
              }`}
            >
              {tab.icon && <span className="shrink-0" aria-hidden="true">{tab.icon}</span>}
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                    isActive
                      ? 'bg-accent-soft text-accent border-accent-border/40'
                      : 'bg-cream-50 text-ink-muted border-ink-divider'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>
      {rightSlot && <div className="shrink-0 pb-1">{rightSlot}</div>}
    </div>
  );
}
