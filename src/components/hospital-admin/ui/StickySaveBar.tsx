import React, { useEffect } from 'react';
import { AlertCircle, Check, CheckCircle2, RotateCcw } from 'lucide-react';
import { DSButton } from '../../design-system';

export interface StickySaveBarProps {
  isDirty: boolean;
  isSaving: boolean;
  onReset: () => void;
  onSave?: () => void;
  formId?: string;
  saveLabel?: string;
  cleanMessage?: string;
  dirtyMessage?: string;
  warnOnLeave?: boolean;
}

/**
 * Sticky bottom save bar aligned to 1200px:
 * - Clean state: green check icon + "All changes are saved"
 * - Dirty state: amber notice + "You have unsaved changes"
 * - Reset (outlined) reverts to last saved values; Save Changes (navy) disabled while clean or saving
 * - Registers beforeunload guard while unsaved changes exist
 */
export const StickySaveBar: React.FC<StickySaveBarProps> = ({
  isDirty,
  isSaving,
  onReset,
  onSave,
  formId,
  saveLabel = 'Save Changes',
  cleanMessage = 'All changes are saved',
  dirtyMessage = 'You have unsaved changes',
  warnOnLeave = true,
}) => {
  useEffect(() => {
    if (!warnOnLeave || !isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty, warnOnLeave]);

  return (
    <div
      className="fixed bottom-0 inset-x-0 z-30 w-full bg-white/95 backdrop-blur-md border-t border-ink-divider shadow-[0_-4px_20px_rgba(30,36,32,0.06)] safe-bottom-bar"
      role="region"
      aria-label="Save changes bar"
    >
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm" aria-live="polite">
          {isDirty ? (
            <>
              <AlertCircle
                className="w-4 h-4 text-status-warningInk shrink-0"
                aria-hidden="true"
              />
              <span className="font-medium text-status-warningInk">
                {dirtyMessage}
              </span>
            </>
          ) : (
            <>
              <CheckCircle2
                className="w-4 h-4 text-status-successInk shrink-0"
                aria-hidden="true"
              />
              <span className="text-ink-muted font-medium">
                {cleanMessage}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2.5 self-end sm:self-auto">
          <DSButton
            type="button"
            variant="secondary"
            size="md"
            disabled={!isDirty || isSaving}
            icon={<RotateCcw className="w-4 h-4" />}
            onClick={onReset}
          >
            Reset
          </DSButton>

          <DSButton
            type={formId ? 'submit' : 'button'}
            form={formId}
            variant="primary"
            size="md"
            disabled={!isDirty || isSaving}
            isLoading={isSaving}
            icon={<Check className="w-4 h-4" />}
            onClick={formId ? undefined : onSave}
          >
            {isSaving ? 'Saving...' : saveLabel}
          </DSButton>
        </div>
      </div>
    </div>
  );
};
