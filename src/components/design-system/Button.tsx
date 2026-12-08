import React from 'react';

export interface DSButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'mint' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  icon?: React.ReactNode;
  iconPosition?: 'left' | 'right';
  isLoading?: boolean;
  fullWidth?: boolean;
}

/**
 * Accessible Healthcare Button
 * - Primary: Deep navy (`bg-accent`) with crisp white text; hover `bg-accent-hover`
 * - Secondary / Soft highlight: White with slate border, or `bg-accent-soft` with navy ink
 * - Large mobile-first touch targets (44px mobile / 40px desktop) & 3px focus ring
 */
export const DSButton: React.FC<DSButtonProps> = ({
  children,
  variant = 'primary',
  size = 'md',
  icon,
  iconPosition = 'left',
  isLoading = false,
  fullWidth = false,
  className = '',
  disabled,
  type = 'button',
  ...props
}) => {
  const baseClasses =
    'inline-flex items-center justify-center font-sans font-semibold transition-all duration-150 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-55 disabled:pointer-events-none select-none whitespace-nowrap shrink-0';

  const sizeClasses = {
    sm: 'text-[13px] px-3.5 py-1.5 rounded-xl gap-1.5 min-h-[36px]',
    md: 'text-sm px-4 py-2 rounded-xl gap-2 min-h-[44px] sm:min-h-[40px]',
    lg: 'text-sm sm:text-base px-5 py-2.5 rounded-xl gap-2 min-h-[44px] sm:min-h-[42px]',
  }[size];

  const variantClasses = {
    primary:
      'bg-accent text-white hover:bg-accent-hover active:scale-[0.985] shadow-subtle',
    secondary:
      'bg-white text-ink border border-ink-border hover:bg-canvas-subtle active:scale-[0.985]',
    mint:
      'bg-accent-soft text-accent border border-accent-border hover:bg-accent-soft active:scale-[0.985]',
    ghost:
      'bg-transparent text-ink-body hover:text-ink hover:bg-canvas-subtle',
    danger:
      'bg-status-dangerSolid text-white hover:bg-status-dangerInk active:scale-[0.985]',
  }[variant];

  const widthClass = fullWidth ? 'w-full' : '';

  return (
    <button
      type={type}
      className={`${baseClasses} ${sizeClasses} ${variantClasses} ${widthClass} ${className}`}
      disabled={disabled || isLoading}
      {...props}
    >
      {isLoading && (
        <svg
          className="animate-spin h-5 w-5 shrink-0"
          fill="none"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="4"
          />
          <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8v8H4z"
          />
        </svg>
      )}
      {!isLoading && icon && iconPosition === 'left' && (
        <span className="shrink-0 inline-flex items-center justify-center" aria-hidden="true">
          {icon}
        </span>
      )}
      <span>{children}</span>
      {!isLoading && icon && iconPosition === 'right' && (
        <span className="shrink-0 inline-flex items-center justify-center" aria-hidden="true">
          {icon}
        </span>
      )}
    </button>
  );
};
