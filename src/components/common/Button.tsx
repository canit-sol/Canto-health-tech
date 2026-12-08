import React from 'react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'subtle' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  icon?: React.ReactNode;
  iconPosition?: 'left' | 'right';
  isLoading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = 'primary',
  size = 'md',
  icon,
  iconPosition = 'left',
  isLoading = false,
  className = '',
  disabled,
  ...props
}) => {
  const baseClasses = 'inline-flex items-center justify-center font-sans font-semibold transition-all duration-150 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50 disabled:pointer-events-none select-none whitespace-nowrap flex-nowrap shrink-0';

  const sizeClasses = {
    sm: 'text-xs px-3.5 py-2 rounded-xl gap-2 min-h-[36px]',
    md: 'text-sm px-4 py-2.5 rounded-xl gap-2 min-h-[42px]',
    lg: 'text-base px-5 py-3 rounded-xl gap-2.5 min-h-[48px]',
  }[size];

  const variantClasses = {
    primary: 'bg-accent text-white hover:bg-accent-hover shadow-subtle active:scale-[0.985]',
    secondary: 'bg-white text-ink border border-ink-divider hover:bg-canvas hover:border-ink-border/60',
    subtle: 'bg-accent-soft text-accent hover:bg-accent-soft',
    ghost: 'text-ink-muted hover:text-ink hover:bg-canvas-subtle',
    danger: 'bg-status-dangerSolid text-white hover:bg-status-dangerInk',
  }[variant];

  return (
    <button
      className={`${baseClasses} ${sizeClasses} ${variantClasses} ${className}`}
      disabled={disabled || isLoading}
      {...props}
    >
      {isLoading && (
        <svg className="animate-spin -ml-0.5 mr-2 h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
        </svg>
      )}
      {!isLoading && icon && iconPosition === 'left' && (
        <span className="shrink-0 inline-flex items-center justify-center">{icon}</span>
      )}
      {children}
      {!isLoading && icon && iconPosition === 'right' && (
        <span className="shrink-0 inline-flex items-center justify-center">{icon}</span>
      )}
    </button>
  );
};
