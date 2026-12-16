import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface DrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'md' | 'lg' | 'xl';
}

/**
 * Reusable right-hand Slide-Over Drawer (~50vw on desktop, full-width on mobile).
 * Opens in-place without changing the route, locks background scroll, and closes
 * via X button, backdrop click, or Escape key.
 */
export const Drawer: React.FC<DrawerProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  footer,
  size = 'lg',
}) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) onClose();
    };
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.body.style.overflow = 'unset';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const widthClass = {
    md: 'w-full md:w-[44vw] md:min-w-[440px] max-w-xl',
    lg: 'w-full md:w-[50vw] md:min-w-[480px] max-w-2xl',
    xl: 'w-full md:w-[56vw] md:min-w-[520px] max-w-3xl',
  }[size];

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Dimmed backdrop keeping underlying page visible in context */}
      <div
        className="fixed inset-0 bg-ink/30 backdrop-blur-[2px] transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Right-side Slide-Over Panel */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title || 'Details panel'}
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 ${widthClass} h-full bg-white border-l border-ink-divider shadow-elevated flex flex-col text-sm text-ink-body transition-transform duration-200`}
      >
        {/* Header */}
        <div className="px-5 sm:px-6 py-5 border-b border-ink-divider flex items-start justify-between gap-4 shrink-0 bg-white">
          <div className="min-w-0">
            {title && (
              <h3 className="text-lg sm:text-ds-h2 font-semibold text-ink tracking-tight leading-snug">
                {title}
              </h3>
            )}
            {subtitle && (
              <p className="text-sm text-ink-muted mt-1 leading-snug">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="rounded-xl min-w-[40px] min-h-[40px] inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-canvas transition-colors shrink-0 focus:outline-none focus:ring-2 focus:ring-accent"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 text-sm leading-relaxed space-y-5">
          {children}
        </div>

        {/* Optional Sticky Footer */}
        {footer && (
          <div className="px-5 sm:px-6 py-4 border-t border-ink-divider bg-canvas shrink-0 flex flex-wrap items-center justify-end gap-3">
            {footer}
          </div>
        )}
      </aside>
    </div>
  );
};
