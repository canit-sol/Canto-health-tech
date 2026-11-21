import React from 'react';

interface BadgeProps {
  variant?: 'confirmed' | 'pending' | 'in_consultation' | 'completed' | 'cancelled' | 'teal' | 'neutral';
  children: React.ReactNode;
  size?: 'sm' | 'md';
}

export const Badge: React.FC<BadgeProps> = ({ variant = 'neutral', children, size = 'sm' }) => {
  const sizeClasses = size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-xs';
  
  const variantClasses = {
    confirmed: 'bg-emerald-50 text-emerald-700 border border-emerald-200/60',
    pending: 'bg-amber-50 text-amber-700 border border-amber-200/60',
    in_consultation: 'bg-sky-50 text-sky-700 border border-sky-200/60 animate-pulse',
    completed: 'bg-slate-100 text-slate-700 border border-slate-200',
    cancelled: 'bg-rose-50 text-rose-700 border border-rose-200/60',
    teal: 'bg-canto-soft-teal text-canto-deep-teal border border-canto-teal/20',
    neutral: 'bg-canto-surface text-canto-secondary border border-canto-border',
  }[variant];

  return (
    <span className={`inline-flex items-center font-medium rounded-full ${sizeClasses} ${variantClasses}`}>
      {children}
    </span>
  );
};
