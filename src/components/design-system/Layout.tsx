import React from 'react';

export interface DSPageContainerProps extends React.HTMLAttributes<HTMLDivElement> {
  size?: 'default' | 'narrow';
}

/**
 * Centered page container aligned to 1120px max-width so headers and body
 * share the exact same left and right edges across every screen.
 */
export const DSPageContainer: React.FC<DSPageContainerProps> = ({
  children,
  size = 'default',
  className = '',
  ...props
}) => {
  const widthClass = size === 'narrow' ? 'max-w-[880px]' : 'max-w-[1120px]';
  return (
    <div
      className={`w-full ${widthClass} mx-auto px-4 sm:px-6 ${className}`}
      {...props}
    >
      {children}
    </div>
  );
};

export interface DSSectionLabelProps extends React.HTMLAttributes<HTMLParagraphElement> {
  as?: 'p' | 'span' | 'h2' | 'h3';
}

/** Small uppercase section micro-label extracted from Platform Command Overview. */
export const DSSectionLabel: React.FC<DSSectionLabelProps> = ({
  as: Tag = 'p',
  children,
  className = '',
  ...props
}) => (
  <Tag
    className={`text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted leading-snug ${className}`}
    {...props}
  >
    {children}
  </Tag>
);

export interface DSPageHeaderProps {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  actions?: React.ReactNode;
  bordered?: boolean;
  className?: string;
}

/**
 * Standard page header: 28-32px semi-bold title, muted 14px subtitle,
 * optional uppercase eyebrow, and right-aligned primary/secondary actions.
 */
export const DSPageHeader: React.FC<DSPageHeaderProps> = ({
  title,
  subtitle,
  eyebrow,
  actions,
  bordered = true,
  className = '',
}) => (
  <div
    className={`flex flex-col sm:flex-row sm:items-end justify-between gap-4 ${
      bordered ? 'pb-4 border-b border-ink-divider' : ''
    } ${className}`}
  >
    <div className="min-w-0">
      {eyebrow && <DSSectionLabel className="mb-1.5">{eyebrow}</DSSectionLabel>}
      <h1 className="font-display font-semibold text-ds-h1 text-ink tracking-[-0.02em] leading-[1.18] break-words">
        {title}
      </h1>
      {subtitle && (
        <p className="text-sm text-ink-muted mt-1 leading-relaxed max-w-2xl">
          {subtitle}
        </p>
      )}
    </div>
    {actions && (
      <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>
    )}
  </div>
);

export interface DSFormGridProps extends React.HTMLAttributes<HTMLDivElement> {
  columns?: 2 | 3;
}

/** Two-column form layout on desktop, single-column stack on mobile. */
export const DSFormGrid: React.FC<DSFormGridProps> = ({
  columns = 2,
  children,
  className = '',
  ...props
}) => (
  <div
    className={`grid grid-cols-1 ${
      columns === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'
    } gap-4 ${className}`}
    {...props}
  >
    {children}
  </div>
);
