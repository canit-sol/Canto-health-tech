import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'lg',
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
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
  }[maxWidth];

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto">
      {/* Backdrop */}
      <div 
        className="fixed inset-0 bg-ink/25 backdrop-blur-[2px] transition-opacity" 
        onClick={onClose}
      />
      
      {/* Centered Modal */}
      <div className="flex min-h-full items-center justify-center p-4 sm:p-6 text-center">
        <div 
          role="dialog"
          aria-modal="true"
          className={`w-full ${widthClass} transform rounded-[20px] bg-white p-5 sm:p-6 text-left align-middle shadow-elevated border border-ink-divider transition-all animate-in fade-in zoom-in-95 duration-150`}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3 pb-4 border-b border-ink-divider/80">
            <div className="min-w-0">
              {title && <h3 className="font-display font-semibold text-ds-h2 text-ink tracking-tight leading-snug">{title}</h3>}
              {subtitle && <p className="text-sm text-ink-muted mt-1 leading-snug">{subtitle}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="rounded-xl min-w-[40px] min-h-[40px] inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-cream-100 transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Body */}
          <div className="mt-5">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
};
