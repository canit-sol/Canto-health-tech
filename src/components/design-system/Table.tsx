import React from 'react';

export interface DSTableProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * Standardized responsive data table container matching DSSectionCard styling.
 */
export const DSTable: React.FC<DSTableProps> = ({ children, className = '' }) => (
  <div
    className={`bg-white border border-ink-divider rounded-[20px] shadow-card overflow-hidden ${className}`}
  >
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse text-sm">{children}</table>
    </div>
  </div>
);

export const DSTableHead: React.FC<React.HTMLAttributes<HTMLTableSectionElement>> = ({
  children,
  className = '',
  ...props
}) => (
  <thead
    className={`bg-cream-50 border-b border-ink-divider text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted ${className}`}
    {...props}
  >
    {children}
  </thead>
);

export const DSTableBody: React.FC<React.HTMLAttributes<HTMLTableSectionElement>> = ({
  children,
  className = '',
  ...props
}) => (
  <tbody className={`divide-y divide-ink-divider/70 text-ink-body ${className}`} {...props}>
    {children}
  </tbody>
);

export const DSTableRow: React.FC<React.HTMLAttributes<HTMLTableRowElement>> = ({
  children,
  className = '',
  ...props
}) => (
  <tr className={`hover:bg-cream-50/80 transition-colors ${className}`} {...props}>
    {children}
  </tr>
);
