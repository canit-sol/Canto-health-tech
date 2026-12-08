import React from 'react';
import { DSCard } from './Card';
import { DSButton } from './Button';

export interface DSEmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  actionVariant?: 'primary' | 'secondary' | 'mint';
  surface?: 'white' | 'cream' | 'mint';
  className?: string;
}

/**
 * Healthcare-Adapted Empty State
 * Replaces any placeholder or hardcoded demo content when no records exist.
 */
export const DSEmptyState: React.FC<DSEmptyStateProps> = ({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  actionVariant = 'primary',
  surface = 'white',
  className = '',
}) => {
  return (
    <DSCard
      surface={surface}
      padding="md"
      className={`text-center flex flex-col items-center justify-center max-w-lg mx-auto ${className}`}
    >
      <div
        className="w-12 h-12 rounded-xl bg-accent-soft border border-accent-border text-accent flex items-center justify-center mb-3.5"
        aria-hidden="true"
      >
        {icon}
      </div>

      <h3 className="font-semibold text-ds-h2 text-ink mb-1.5">{title}</h3>

      <p className="text-sm text-ink-body max-w-md leading-relaxed">
        {description}
      </p>

      {actionLabel && onAction && (
        <div className="mt-4">
          <DSButton variant={actionVariant} size="md" onClick={onAction}>
            {actionLabel}
          </DSButton>
        </div>
      )}
    </DSCard>
  );
};
