import React from 'react';

export interface DSBadgeProps {
  variant?: 'mint' | 'accent' | 'success' | 'warning' | 'danger' | 'info' | 'neutral';
  size?: 'sm' | 'md';
  children: React.ReactNode;
  className?: string;
}

/**
 * Accessible Status & Category Badge (all pairs >= 4.5:1 WCAG AA contrast)
 */
export const DSBadge: React.FC<DSBadgeProps> = ({
  variant = 'neutral',
  size = 'md',
  children,
  className = '',
}) => {
  const sizeClasses =
    size === 'sm' ? 'px-2.5 py-0.5 text-xs leading-tight' : 'px-3 py-0.5 text-[13px] leading-snug';

  const variantClasses = {
    mint: 'bg-accent-soft text-accent border border-accent-border',
    accent: 'bg-accent-soft text-accent border border-accent-border',
    success: 'bg-status-successBg text-status-successInk border border-status-successBorder',
    warning: 'bg-status-warningBg text-status-warningInk border border-status-warningBorder',
    danger: 'bg-status-dangerBg text-status-dangerInk border border-status-dangerBorder',
    info: 'bg-status-infoBg text-status-infoInk border border-accent-border',
    neutral: 'bg-canvas-subtle text-ink border border-ink-divider',
  }[variant];

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-sans font-semibold rounded-full whitespace-nowrap ${sizeClasses} ${variantClasses} ${className}`}
    >
      {children}
    </span>
  );
};
