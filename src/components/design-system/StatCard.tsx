import React from 'react';

export interface DSStatCardProps {
  label: string;
  value: string | number;
  subtext?: string;
  subtextTone?: 'muted' | 'success' | 'warning';
  icon?: React.ReactNode;
  iconTone?: 'neutral' | 'accent' | 'mint' | 'success';
  valueTone?: 'ink' | 'success' | 'accent';
  className?: string;
}

/**
 * Stat metric tile extracted from the Platform Command Overview reference screen.
 */
export const DSStatCard: React.FC<DSStatCardProps> = ({
  label,
  value,
  subtext,
  subtextTone = 'muted',
  icon,
  iconTone = 'neutral',
  valueTone = 'ink',
  className = '',
}) => {
  const iconBg = {
    neutral: 'bg-white border-ink-divider text-ink-muted',
    accent: 'bg-accent-soft border-accent-border/40 text-accent',
    mint: 'bg-accent-soft border-accent-border text-accent',
    success: 'bg-status-successBg border-status-successBorder text-status-successInk',
  }[iconTone];

  const valueColor = {
    ink: 'text-ink',
    success: 'text-status-successInk',
    accent: 'text-accent',
  }[valueTone];

  const subColor = {
    muted: 'text-ink-muted',
    success: 'text-status-successInk font-medium',
    warning: 'text-status-warningInk font-medium',
  }[subtextTone];

  return (
    <div
      className={`bg-white border border-ink-divider rounded-[16px] p-4 shadow-subtle flex items-center justify-between gap-3 ${className}`}
    >
      <div className="min-w-0">
        <span className="text-xs font-medium text-ink-muted block truncate">{label}</span>
        <div className={`text-2xl font-semibold tabular-nums leading-tight mt-1 ${valueColor}`}>
          {value}
        </div>
        {subtext && (
          <span className={`text-xs block mt-1 truncate ${subColor}`}>{subtext}</span>
        )}
      </div>
      {icon && (
        <div
          className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${iconBg}`}
          aria-hidden="true"
        >
          {icon}
        </div>
      )}
    </div>
  );
};
