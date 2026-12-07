import React from 'react';

export interface FormCardProps {
  id?: string;
  title?: string;
  subtitle?: string;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  noPadding?: boolean;
}

/**
 * Clean 16px-radius white card with thin warm border and soft shadow for
 * stacked Hospital Admin form sections.
 */
export const FormCard: React.FC<FormCardProps> = ({
  id,
  title,
  subtitle,
  headerRight,
  children,
  className = '',
  noPadding = false,
}) => (
  <section
    id={id}
    className={`bg-white border border-ink-divider rounded-[16px] shadow-card ${
      noPadding ? 'overflow-hidden' : 'p-5 sm:p-6'
    } ${className}`}
  >
    {(title || subtitle || headerRight) && (
      <div
        className={`flex flex-col sm:flex-row sm:items-start justify-between gap-3 ${
          noPadding ? 'px-5 sm:px-6 pt-5 sm:pt-6 pb-4' : 'mb-5'
        }`}
      >
        <div className="min-w-0">
          {title && (
            <h2 className="font-display font-semibold text-[18px] sm:text-[20px] leading-snug tracking-[-0.01em] text-ink">
              {title}
            </h2>
          )}
          {subtitle && (
            <p className="text-sm text-ink-muted mt-1 leading-relaxed">
              {subtitle}
            </p>
          )}
        </div>
        {headerRight && <div className="shrink-0">{headerRight}</div>}
      </div>
    )}
    {children}
  </section>
);
