import React from 'react';
import { Plus, X } from 'lucide-react';
import type { MultiSelectOption } from './MultiSelectPicker';

export interface SpecialityChipsFieldProps {
  label?: string;
  options: MultiSelectOption[];
  selectedIds: string[];
  primaryId: string;
  onRemove: (id: string) => void;
  onOpenPicker: () => void;
  disabled?: boolean;
  helperText?: string;
  emptyCatalogMessage?: string;
}

/**
 * Shared Hospital Specialities field displaying assigned specialities as chips
 * (Primary labelled "Primary", additional ones removable with X) plus an
 * "Assign Specialities" button next to the section heading.
 */
export const SpecialityChipsField: React.FC<SpecialityChipsFieldProps> = ({
  label = 'Hospital Specialities',
  options,
  selectedIds,
  primaryId,
  onRemove,
  onOpenPicker,
  disabled = false,
  helperText,
  emptyCatalogMessage = 'No specialities configured for this hospital yet. Add specialities under the Specialities tab first.',
}) => {
  const optionMap = new Map<string, MultiSelectOption>();
  options.forEach((opt) => optionMap.set(String(opt.id), opt));

  const normalizedPrimary = primaryId ? String(primaryId) : '';
  const uniqueIds = Array.from(
    new Set(
      [normalizedPrimary, ...selectedIds.map(String)].filter(Boolean)
    )
  );

  // Render assigned items that exist in options first, keeping primary at the front
  const assignedItems: MultiSelectOption[] = uniqueIds
    .map((id) => optionMap.get(id) || { id, label: id })
    .sort((a, b) => {
      if (String(a.id) === normalizedPrimary) return -1;
      if (String(b.id) === normalizedPrimary) return 1;
      return 0;
    });

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-sm font-semibold text-ink">
          {label}{' '}
          <span className="font-normal text-ink-muted">
            ({assignedItems.length} selected)
          </span>
        </label>

        {!disabled && (
          <button
            type="button"
            onClick={onOpenPicker}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-ink-border bg-white text-sm font-semibold text-accent hover:bg-accent-soft transition-colors focus:outline-none focus:ring-2 focus:ring-accent"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Assign Specialities</span>
          </button>
        )}
      </div>

      {options.length === 0 ? (
        <div className="p-3 bg-status-warningBg border border-status-warningBorder rounded-xl text-sm text-status-warningInk">
          {emptyCatalogMessage}
        </div>
      ) : assignedItems.length === 0 ? (
        <div className="p-3.5 bg-canvas border border-ink-border rounded-xl text-sm text-ink-muted">
          No specialities assigned yet. Click &ldquo;Assign Specialities&rdquo; to select.
        </div>
      ) : (
        <div className="p-3 bg-canvas border border-ink-border rounded-xl flex flex-wrap gap-2">
          {assignedItems.map((item) => {
            const isPrimary = String(item.id) === normalizedPrimary;
            return (
              <span
                key={item.id}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium border ${
                  isPrimary
                    ? 'bg-accent-soft border-accent-border text-accent font-semibold'
                    : 'bg-white border-ink-border text-ink'
                }`}
              >
                <span>{item.label}</span>
                {isPrimary ? (
                  <span className="px-2 py-0.5 rounded-full bg-accent text-white text-xs font-semibold">
                    Primary
                  </span>
                ) : (
                  !disabled && (
                    <button
                      type="button"
                      onClick={() => onRemove(String(item.id))}
                      aria-label={`Remove ${item.label}`}
                      className="p-0.5 rounded-full text-ink-muted hover:text-ink hover:bg-canvas transition-colors focus:outline-none focus:ring-2 focus:ring-accent"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )
                )}
              </span>
            );
          })}
        </div>
      )}

      {helperText && (
        <p className="text-[13px] text-ink-muted">{helperText}</p>
      )}
    </div>
  );
};
