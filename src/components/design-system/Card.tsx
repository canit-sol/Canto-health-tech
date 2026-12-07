import React from 'react';

export interface DSCardProps extends React.HTMLAttributes<HTMLDivElement> {
  surface?: 'white' | 'cream' | 'mint' | 'mint-raised' | 'accent-soft';
  padding?: 'none' | 'sm' | 'md' | 'lg';
  interactive?: boolean;
  selected?: boolean;
}

export const DSCard: React.FC<DSCardProps> = ({
  children,
  surface = 'white',
  padding = 'md',
  interactive = false,
  selected = false,
  className = '',
  ...props
}) => {
  const surfaceClasses = {
    white: 'bg-white border border-ink-divider',
    cream: 'bg-cream-50 border border-ink-divider',
    mint: 'bg-mint-100 border border-mint-300 text-mint-900',
    'mint-raised': 'bg-mint-200 border border-mint-300 text-mint-900',
    'accent-soft': 'bg-accent-soft border border-accent-border text-ink',
  }[surface];

  const paddingClasses = {
    none: '',
    sm: 'p-4',
    md: 'p-5',
    lg: 'p-5 sm:p-6',
  }[padding];

  const interactiveClasses = interactive
    ? 'cursor-pointer transition-all duration-150 hover:shadow-card-hover hover:border-accent-vivid/60 active:scale-[0.995]'
    : '';

  const selectedClasses = selected
    ? 'ring-2 ring-accent border-accent bg-accent-soft text-accent'
    : '';

  return (
    <div
      className={`rounded-[20px] shadow-card ${surfaceClasses} ${paddingClasses} ${interactiveClasses} ${selectedClasses} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
};

export const DSCardHeader: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  children,
  className = '',
  ...props
}) => (
  <div className={`mb-3 ${className}`} {...props}>
    {children}
  </div>
);

export const DSCardTitle: React.FC<React.HTMLAttributes<HTMLHeadingElement>> = ({
  children,
  className = '',
  ...props
}) => (
  <h3 className={`font-display font-semibold text-ds-h2 text-ink ${className}`} {...props}>
    {children}
  </h3>
);

export const DSCardDescription: React.FC<React.HTMLAttributes<HTMLParagraphElement>> = ({
  children,
  className = '',
  ...props
}) => (
  <p className={`text-sm text-ink-muted mt-1 leading-relaxed ${className}`} {...props}>
    {children}
  </p>
);

export interface DSSectionCardProps {
  title?: string;
  sectionLabel?: string;
  subtitle?: string;
  action?: React.ReactNode;
  flush?: boolean;
  children: React.ReactNode;
  className?: string;
}

/**
 * Standardized Section Card modeled after the Platform Command Overview directory card:
 * 20px radius, hairline warm border, optional header bar with 18-20px title or uppercase
 * section label, muted subtitle, and right-aligned action.
 */
export const DSSectionCard: React.FC<DSSectionCardProps> = ({
  title,
  sectionLabel,
  subtitle,
  action,
  flush = false,
  children,
  className = '',
}) => (
  <section
    className={`bg-white border border-ink-divider rounded-[20px] shadow-card overflow-hidden ${className}`}
  >
    {(title || sectionLabel || subtitle || action) && (
      <div className="px-5 py-4 border-b border-ink-divider/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="min-w-0">
          {sectionLabel && (
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
              {sectionLabel}
            </p>
          )}
          {title && (
            <h2 className="font-display font-semibold text-ds-h3 sm:text-ds-h2 text-ink leading-snug">
              {title}
            </h2>
          )}
          {subtitle && (
            <p className="text-sm text-ink-muted mt-0.5 leading-snug">{subtitle}</p>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    )}
    <div className={flush ? 'divide-y divide-ink-divider/70' : 'p-5'}>{children}</div>
  </section>
);
