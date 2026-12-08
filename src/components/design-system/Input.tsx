import React, { useId, forwardRef } from 'react';
import { AlertCircle } from 'lucide-react';

interface BaseFieldProps {
  label?: string;
  helperText?: string;
  error?: string;
  required?: boolean;
  containerClassName?: string;
  leftIcon?: React.ReactNode;
  rightAdornment?: React.ReactNode;
}

export interface DSInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'>,
    BaseFieldProps {}

export interface DSTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement>,
    BaseFieldProps {}

export interface DSSelectProps
  extends React.SelectHTMLAttributes<HTMLSelectElement>,
    BaseFieldProps {}

const fieldBaseStyle =
  'w-full bg-white text-ink text-base sm:text-sm font-sans placeholder:text-ink-muted/80 border border-ink-border rounded-xl transition-colors duration-150 focus:outline-none focus:border-accent focus:ring-[3px] focus:ring-accent-vivid/35 disabled:bg-canvas-subtle disabled:text-ink-muted disabled:cursor-not-allowed';

const fieldErrorStyle =
  'border-status-dangerSolid focus:border-status-dangerSolid focus:ring-status-dangerSolid/20';

/**
 * Accessible Healthcare Text Input
 * - 16px floor on mobile (prevents iOS auto-zoom), 14px on desktop
 * - 44px mobile / 40px desktop minimum height tap target
 * - Gestalt label-to-input proximity with accessible error & helper linking
 */
export const DSInput = forwardRef<HTMLInputElement, DSInputProps>(({
  id: providedId,
  label,
  helperText,
  error,
  required,
  containerClassName = '',
  className = '',
  leftIcon,
  rightAdornment,
  ...props
}, ref) => {
  const autoId = useId();
  const id = providedId || autoId;
  const helperId = helperText ? `${id}-helper` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, helperId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={`flex flex-col gap-1.5 ${containerClassName}`}>
      {label && (
        <label
          htmlFor={id}
          className="text-sm font-semibold text-ink leading-snug"
        >
          {label}
          {required && (
            <span className="text-accent ml-1 font-bold" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}

      <div className="relative flex items-center">
        {leftIcon && (
          <span
            className="absolute left-3.5 text-ink-muted pointer-events-none inline-flex items-center"
            aria-hidden="true"
          >
            {leftIcon}
          </span>
        )}

        <input
          ref={ref}
          id={id}
          required={required}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={describedBy}
          className={`${fieldBaseStyle} min-h-[44px] sm:min-h-[40px] px-3.5 py-2 ${
            leftIcon ? 'pl-10' : ''
          } ${rightAdornment ? 'pr-11' : ''} ${error ? fieldErrorStyle : ''} ${className}`}
          {...props}
        />

        {rightAdornment && (
          <div className="absolute right-2 flex items-center">{rightAdornment}</div>
        )}
      </div>

      {error && (
        <p
          id={errorId}
          role="alert"
          className="flex items-center gap-1.5 text-[13px] font-medium text-status-dangerInk mt-0.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}

      {helperText && !error && (
        <p id={helperId} className="text-[13px] text-ink-muted leading-snug">
          {helperText}
        </p>
      )}
    </div>
  );
});
DSInput.displayName = 'DSInput';

export const DSTextarea = forwardRef<HTMLTextAreaElement, DSTextareaProps>(({
  id: providedId,
  label,
  helperText,
  error,
  required,
  containerClassName = '',
  className = '',
  rows = 3,
  ...props
}, ref) => {
  const autoId = useId();
  const id = providedId || autoId;
  const helperId = helperText ? `${id}-helper` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, helperId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={`flex flex-col gap-1.5 ${containerClassName}`}>
      {label && (
        <label
          htmlFor={id}
          className="text-sm font-semibold text-ink leading-snug"
        >
          {label}
          {required && (
            <span className="text-accent ml-1 font-bold" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}

      <textarea
        ref={ref}
        id={id}
        rows={rows}
        required={required}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        className={`${fieldBaseStyle} min-h-[84px] px-3.5 py-2.5 resize-y ${
          error ? fieldErrorStyle : ''
        } ${className}`}
        {...props}
      />

      {error && (
        <p
          id={errorId}
          role="alert"
          className="flex items-center gap-1.5 text-[13px] font-medium text-status-dangerInk mt-0.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}

      {helperText && !error && (
        <p id={helperId} className="text-[13px] text-ink-muted leading-snug">
          {helperText}
        </p>
      )}
    </div>
  );
});
DSTextarea.displayName = 'DSTextarea';

export const DSSelect = forwardRef<HTMLSelectElement, DSSelectProps>(({
  id: providedId,
  label,
  helperText,
  error,
  required,
  containerClassName = '',
  className = '',
  children,
  ...props
}, ref) => {
  const autoId = useId();
  const id = providedId || autoId;
  const helperId = helperText ? `${id}-helper` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, helperId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={`flex flex-col gap-1.5 ${containerClassName}`}>
      {label && (
        <label
          htmlFor={id}
          className="text-sm font-semibold text-ink leading-snug"
        >
          {label}
          {required && (
            <span className="text-accent ml-1 font-bold" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}

      <select
        ref={ref}
        id={id}
        required={required}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        className={`${fieldBaseStyle} min-h-[44px] sm:min-h-[40px] px-3.5 py-2 ${
          error ? fieldErrorStyle : ''
        } ${className}`}
        {...props}
      >
        {children}
      </select>

      {error && (
        <p
          id={errorId}
          role="alert"
          className="flex items-center gap-1.5 text-[13px] font-medium text-status-dangerInk mt-0.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}

      {helperText && !error && (
        <p id={helperId} className="text-[13px] text-ink-muted leading-snug">
          {helperText}
        </p>
      )}
    </div>
  );
});
DSSelect.displayName = 'DSSelect';
