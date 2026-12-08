import React from 'react';

export interface DSSkeletonProps {
  className?: string;
  rounded?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'full';
}

export const DSSkeleton: React.FC<DSSkeletonProps> = ({
  className = 'h-5 w-full',
  rounded = 'md',
}) => {
  const radiusClass = {
    sm: 'rounded-sm',
    md: 'rounded-md',
    lg: 'rounded-lg',
    xl: 'rounded-xl',
    '2xl': 'rounded-2xl',
    full: 'rounded-full',
  }[rounded];

  return (
    <div
      aria-hidden="true"
      className={`ds-skeleton ${radiusClass} ${className}`}
    />
  );
};

export const DSSkeletonCard: React.FC<{ lines?: number; className?: string }> = ({
  lines = 3,
  className = '',
}) => (
  <div
    role="status"
    aria-busy="true"
    aria-label="Loading content"
    className={`rounded-[20px] bg-white border border-ink-divider p-5 space-y-3 shadow-card ${className}`}
  >
    <div className="flex items-center gap-3.5">
      <DSSkeleton className="h-12 w-12 shrink-0" rounded="xl" />
      <div className="flex-1 space-y-2">
        <DSSkeleton className="h-5 w-2/3" rounded="md" />
        <DSSkeleton className="h-3.5 w-1/2" rounded="md" />
      </div>
    </div>
    <div className="space-y-2 pt-1">
      {Array.from({ length: lines }).map((_, idx) => (
        <DSSkeleton
          key={idx}
          className={`h-3.5 ${idx === lines - 1 ? 'w-3/4' : 'w-full'}`}
        />
      ))}
    </div>
    <span className="visually-hidden">Loading...</span>
  </div>
);

export const DSSkeletonSlotGrid: React.FC<{ count?: number }> = ({ count = 8 }) => (
  <div
    role="status"
    aria-busy="true"
    aria-label="Loading available appointment slots"
    className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5"
  >
    {Array.from({ length: count }).map((_, idx) => (
      <DSSkeleton key={idx} className="h-10 w-full" rounded="lg" />
    ))}
    <span className="visually-hidden">Loading appointment slots...</span>
  </div>
);

export const DSSkeletonTable: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div
    role="status"
    aria-busy="true"
    aria-label="Loading records"
    className="rounded-[20px] bg-white border border-ink-divider p-5 space-y-3 shadow-card"
  >
    <DSSkeleton className="h-6 w-1/3" />
    <div className="space-y-2.5 pt-1">
      {Array.from({ length: rows }).map((_, idx) => (
        <DSSkeleton key={idx} className="h-11 w-full" rounded="lg" />
      ))}
    </div>
    <span className="visually-hidden">Loading table records...</span>
  </div>
);
