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
    mint: 'bg-mint-100 text-mint-900 border border-mint-300',
    accent: 'bg-accent-soft text-accent border border-accent-border',
    success: 'bg-status-successBg text-status-successInk border border-[#86EFAC]',
    warning: 'bg-status-warningBg text-status-warningInk border border-[#FDE047]',
    danger: 'bg-status-dangerBg text-status-dangerInk border border-[#FECACA]',
    info: 'bg-status-infoBg text-status-infoInk border border-[#93C5FD]',
    neutral: 'bg-cream-200 text-ink border border-ink-divider',
  }[variant];

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-sans font-semibold rounded-full whitespace-nowrap ${sizeClasses} ${variantClasses} ${className}`}
    >
      {children}
    </span>
  );
};
