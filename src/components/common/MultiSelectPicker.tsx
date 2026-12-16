import React, { useMemo, useState } from 'react';
import { ArrowLeft, Check, Search, X } from 'lucide-react';

export interface MultiSelectOption {
  id: string;
  label: string;
  description?: string;
  badge?: string;
}

export interface MultiSelectPickerProps {
  title: string;
  subtitle?: string;
  items: MultiSelectOption[];
  selectedIds: string[];
  lockedIds?: string[];
  searchPlaceholder?: string;
  emptyMessage?: string;
  doneLabel?: string;
  onDone: (nextSelectedIds: string[]) => void;
  onBack: () => void;
}

/**
 * Reusable high-performance multi-select picker designed to swap directly inside
 * an existing Drawer or inline section card without changing routes or opening another modal.
 */
export const MultiSelectPicker: React.FC<MultiSelectPickerProps> = ({
  title,
  subtitle,
  items,
  selectedIds,
  lockedIds = [],
  searchPlaceholder = 'Search options...',
  emptyMessage = 'No options configured yet.',
  doneLabel = 'Done',
  onDone,
  onBack,
}) => {
  const lockedSet = useMemo(() => new Set(lockedIds.map(String)), [lockedIds]);

  const [draftIds, setDraftIds] = useState<string[]>(() => {
    const merged = new Set([...lockedIds.map(String), ...selectedIds.map(String)]);
    return Array.from(merged);
  });
  const [searchQuery, setSearchQuery] = useState('');

  const selectedSet = useMemo(() => new Set(draftIds), [draftIds]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.description && item.description.toLowerCase().includes(q))
    );
  }, [items, searchQuery]);

  const toggleItem = (id: string) => {
    const sid = String(id);
    if (lockedSet.has(sid)) return;
    setDraftIds((prev) => {
      if (prev.includes(sid)) {
        return prev.filter((item) => item !== sid);
      }
      return [...prev, sid];
    });
  };

  const handleSelectAll = () => {
    setDraftIds((prev) => {
      const next = new Set(prev);
      lockedIds.forEach((id) => next.add(String(id)));
      filteredItems.forEach((item) => next.add(String(item.id)));
      return Array.from(next);
    });
  };

  const handleClear = () => {
    setDraftIds((prev) => prev.filter((id) => lockedSet.has(String(id))));
  };

  const handleDoneClick = () => {
    const validIds = new Set(items.map((i) => String(i.id)));
    const next = Array.from(
      new Set([
        ...lockedIds.map(String),
        ...draftIds.map(String).filter((id) => validIds.has(id) || lockedSet.has(id)),
      ])
    );
    onDone(next);
  };

  const totalSelectedCount = selectedSet.size;

  return (
    <div className="flex flex-col h-full min-h-[420px] space-y-4 text-sm text-ink">
      {/* Sub-view Navigation Header */}
      <div className="flex items-center justify-between gap-3 pb-3 border-b border-ink-divider">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-ink-border bg-white text-sm font-medium text-ink hover:bg-canvas transition-colors shrink-0 focus:outline-none focus:ring-2 focus:ring-accent"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Back</span>
          </button>
          <div className="min-w-0">
            <h4 className="text-base font-semibold text-ink truncate">{title}</h4>
            {subtitle && (
              <p className="text-[13px] text-ink-muted truncate">{subtitle}</p>
            )}
          </div>
        </div>
      </div>

      {/* Search & Bulk Actions */}
      <div className="space-y-3">
        <div className="relative">
          <Search
            className="w-4 h-4 text-ink-icon absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="w-full pl-9 pr-9 py-2.5 bg-canvas border border-ink-border rounded-xl text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-ink-muted hover:text-ink hover:bg-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="font-medium text-ink-muted">
            <strong className="text-ink font-semibold">{totalSelectedCount}</strong> selected
            {items.length > 0 ? ` of ${items.length}` : ''}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSelectAll}
              disabled={filteredItems.length === 0}
              className="px-2.5 py-1 rounded-lg border border-ink-border bg-white text-sm font-medium text-ink hover:bg-canvas disabled:opacity-50 transition-colors"
            >
              Select all
            </button>
            <button
              type="button"
              onClick={handleClear}
              disabled={totalSelectedCount <= lockedSet.size}
              className="px-2.5 py-1 rounded-lg border border-ink-border bg-white text-sm font-medium text-ink-muted hover:text-ink hover:bg-canvas disabled:opacity-50 transition-colors"
            >
              Clear
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Checkbox List */}
      {items.length === 0 ? (
        <div className="p-4 bg-status-warningBg border border-status-warningBorder rounded-xl text-sm text-status-warningInk">
          {emptyMessage}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="p-6 text-center bg-canvas border border-ink-divider rounded-xl text-sm text-ink-muted">
          No matches for &ldquo;{searchQuery}&rdquo;.
        </div>
      ) : (
        <div className="flex-1 max-h-[48vh] overflow-y-auto border border-ink-divider rounded-xl divide-y divide-ink-divider bg-white">
          {filteredItems.map((item) => {
            const sid = String(item.id);
            const isLocked = lockedSet.has(sid);
            const isChecked = isLocked || selectedSet.has(sid);
            return (
              <label
                key={sid}
                className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm transition-colors select-none ${
                  isLocked
                    ? 'bg-accent-soft/70 cursor-not-allowed'
                    : isChecked
                    ? 'bg-accent-soft/40 hover:bg-accent-soft/70 cursor-pointer'
                    : 'hover:bg-canvas cursor-pointer'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    disabled={isLocked}
                    onChange={() => toggleItem(sid)}
                    className="w-4 h-4 rounded border-ink-border text-accent focus:ring-accent disabled:opacity-80 shrink-0"
                  />
                  <div className="min-w-0">
                    <span
                      className={`block truncate ${
                        isChecked ? 'font-semibold text-ink' : 'font-medium text-ink-body'
                      }`}
                    >
                      {item.label}
                    </span>
                    {item.description && (
                      <span className="block text-[13px] text-ink-muted truncate">
                        {item.description}
                      </span>
                    )}
                  </div>
                </div>
                {item.badge && (
                  <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-accent text-white shrink-0">
                    {item.badge}
                  </span>
                )}
              </label>
            );
          })}
        </div>
      )}

      {/* Picker Footer Actions */}
      <div className="sticky bottom-0 bg-white pt-3 pb-1 border-t border-ink-divider flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="px-4 py-2 rounded-lg border border-ink-border bg-white text-sm font-semibold text-ink-muted hover:text-ink hover:bg-canvas transition-colors"
        >
          Back
        </button>
        <button
          type="button"
          onClick={handleDoneClick}
          className="px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white text-sm font-semibold inline-flex items-center gap-1.5 transition-colors shadow-xs"
        >
          <Check className="w-4 h-4 shrink-0" />
          <span>{doneLabel}</span>
        </button>
      </div>
    </div>
  );
};
