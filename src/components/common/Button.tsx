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
  const baseClasses = 'inline-flex items-center justify-center font-medium transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-offset-1 disabled:opacity-50 disabled:pointer-events-none select-none';

  const sizeClasses = {
    sm: 'text-xs px-2.5 py-1.5 rounded gap-1.5 min-h-[32px]',
    md: 'text-sm px-3.5 py-2 rounded-md gap-2 min-h-[40px]',
    lg: 'text-base px-5 py-2.5 rounded-md gap-2.5 min-h-[46px]',
  }[size];

  const variantClasses = {
    primary: 'bg-canto-teal text-white hover:bg-canto-teal-hover focus:ring-canto-teal/40 active:scale-[0.98]',
    secondary: 'bg-white text-canto-primary border border-canto-border hover:bg-canto-surface hover:border-canto-secondary/30 focus:ring-canto-teal/20',
    subtle: 'bg-canto-soft-teal text-canto-deep-teal hover:bg-[#d9ede9] focus:ring-canto-teal/30',
    ghost: 'text-canto-secondary hover:text-canto-primary hover:bg-canto-surface focus:ring-canto-teal/20',
    danger: 'bg-rose-600 text-white hover:bg-rose-700 focus:ring-rose-500/30',
  }[variant];

  return (
    <button
      className={`${baseClasses} ${sizeClasses} ${variantClasses} ${className}`}
      disabled={disabled || isLoading}
      {...props}
    >
      {isLoading && (
        <svg className="animate-spin -ml-0.5 mr-2 h-4 w-4" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
        </svg>
      )}
      {!isLoading && icon && iconPosition === 'left' && <span className="shrink-0">{icon}</span>}
      <span>{children}</span>
      {!isLoading && icon && iconPosition === 'right' && <span className="shrink-0">{icon}</span>}
    </button>
  );
};
