import React from 'react';

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  className?: string;
}

/**
 * Standard Hospital Admin page header:
 * ~32px semi-bold title + muted 14px subtitle on the left,
 * primary/secondary action buttons aligned cleanly on the right.
 */
export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  actions,
  className = '',
}) => (
  <div
    className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 ${className}`}
  >
    <div className="min-w-0">
      <h1 className="font-display font-semibold text-[28px] sm:text-[32px] leading-[1.16] tracking-[-0.02em] text-ink break-words">
        {title}
      </h1>
      {subtitle && (
        <p className="text-sm text-ink-muted mt-1 leading-relaxed">
          {subtitle}
        </p>
      )}
    </div>

    {actions && (
      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
        {actions}
      </div>
    )}
  </div>
);
