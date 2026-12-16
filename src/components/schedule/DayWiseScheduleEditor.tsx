import React, { useState } from 'react';
import { Copy, Plus, Trash2 } from 'lucide-react';
import {
  ALLOWED_SLOT_DURATIONS,
  DayScheduleConfig,
  nextAvailableSession,
} from '../../lib/scheduleUtils';

interface DayWiseScheduleEditorProps {
  days: DayScheduleConfig[];
  onChange: (next: DayScheduleConfig[]) => void;
  globalSlotDuration: number;
  onGlobalSlotDurationChange: (dur: number) => void;
  showSlotDurationSelect?: boolean;
}

const SESSION_LABELS: Record<string, string> = {
  morning: 'Session 1 (Morning)',
  afternoon: 'Session 2 (Afternoon)',
  evening: 'Session 3 (Evening)',
};

export const DayWiseScheduleEditor: React.FC<DayWiseScheduleEditorProps> = ({
  days,
  onChange,
  globalSlotDuration,
  onGlobalSlotDurationChange,
  showSlotDurationSelect = true,
}) => {
  const [selectedDow, setSelectedDow] = useState<number>(() => {
    const firstActive = days.find((d) => d.is_active);
    return firstActive ? firstActive.day_of_week : 1;
  });

  const activeDay = days.find((d) => d.day_of_week === selectedDow) || days[0];

  const updateDay = (dow: number, updater: (prev: DayScheduleConfig) => DayScheduleConfig) => {
    onChange(days.map((d) => (d.day_of_week === dow ? updater(d) : d)));
  };

  const handleCopyToAllDays = () => {
    if (!activeDay) return;
    const copiedSessions = activeDay.sessions.map((s) => ({ ...s }));
    onChange(
      days.map((d) =>
        d.is_active
          ? {
              ...d,
              slot_duration_minutes: globalSlotDuration,
              sessions: copiedSessions.map((s) => ({ ...s })),
            }
          : d
      )
    );
  };

  const handleAddSession = () => {
    if (!activeDay) return;
    const nextSess = nextAvailableSession(activeDay.sessions);
    if (!nextSess) return;
    updateDay(activeDay.day_of_week, (d) => ({
      ...d,
      is_active: true,
      sessions: [...d.sessions, nextSess],
    }));
  };

  const handleRemoveSession = (idx: number) => {
    if (!activeDay || activeDay.sessions.length <= 1) return;
    updateDay(activeDay.day_of_week, (d) => ({
      ...d,
      sessions: d.sessions.filter((_, i) => i !== idx),
    }));
  };

  return (
    <div className="space-y-4">
      {/* Practice Days Toggle Row */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <label className="font-semibold text-ink text-sm block">Practice Days</label>
          <span className="text-[13px] text-ink-muted">Click a day tab below to edit its sessions</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {days.map((d) => (
            <label
              key={d.day_of_week}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-sm font-semibold cursor-pointer transition-colors ${
                d.is_active
                  ? 'bg-accent-soft border-accent-border text-accent'
                  : 'bg-canvas border-ink-border text-ink-muted'
              }`}
            >
              <input
                type="checkbox"
                checked={d.is_active}
                onChange={(e) => {
                  const checked = e.target.checked;
                  updateDay(d.day_of_week, (prev) => ({ ...prev, is_active: checked }));
                  if (checked) setSelectedDow(d.day_of_week);
                }}
                className="rounded text-accent focus:ring-accent"
              />
              <span>{d.label}</span>
            </label>
          ))}
        </div>
      </div>

      {/* Day Tabs + Day-wise Sessions (up to 3) */}
      <div className="p-3.5 bg-canvas border border-ink-divider rounded-xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-divider pb-2.5">
          <div className="flex flex-wrap gap-1.5">
            {days.map((d) => (
              <button
                key={d.day_of_week}
                type="button"
                onClick={() => setSelectedDow(d.day_of_week)}
                className={`px-3 py-1.5 rounded-lg text-sm font-semibold transition-colors ${
                  selectedDow === d.day_of_week
                    ? 'bg-accent text-white'
                    : d.is_active
                    ? 'bg-white border border-ink-border text-ink hover:bg-accent-soft'
                    : 'bg-white/60 border border-ink-divider text-ink-muted opacity-70'
                }`}
              >
                {d.label} {d.is_active ? `(${d.sessions.length})` : '(Off)'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleCopyToAllDays}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-accent-border bg-white text-accent text-[13px] font-semibold hover:bg-accent-soft transition-colors"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Copy to all days</span>
          </button>
        </div>

        {activeDay && !activeDay.is_active ? (
          <div className="py-4 text-center text-sm text-ink-muted">
            {activeDay.label} is marked as Off. Check {activeDay.label} above to add consultation sessions.
          </div>
        ) : (
          activeDay && (
            <div className="space-y-3">
              {activeDay.sessions.map((sess, idx) => (
                <div
                  key={`${activeDay.day_of_week}-${idx}`}
                  className="p-3 bg-white border border-ink-divider rounded-lg space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-bold text-ink">
                      {SESSION_LABELS[sess.session_type] || `Session ${idx + 1}`}
                    </span>
                    {activeDay.sessions.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveSession(idx)}
                        className="text-danger hover:opacity-80 p-1 rounded"
                        title="Remove session"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[13px] font-semibold text-ink-muted block mb-1">Start</label>
                      <input
                        type="time"
                        value={sess.start_time}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateDay(activeDay.day_of_week, (d) => ({
                            ...d,
                            sessions: d.sessions.map((item, i) =>
                              i === idx ? { ...item, start_time: val } : item
                            ),
                          }));
                        }}
                        className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                      />
                    </div>
                    <div>
                      <label className="text-[13px] font-semibold text-ink-muted block mb-1">End</label>
                      <input
                        type="time"
                        value={sess.end_time}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateDay(activeDay.day_of_week, (d) => ({
                            ...d,
                            sessions: d.sessions.map((item, i) =>
                              i === idx ? { ...item, end_time: val } : item
                            ),
                          }));
                        }}
                        className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                      />
                    </div>
                  </div>
                </div>
              ))}

              {activeDay.sessions.length < 3 && (
                <button
                  type="button"
                  onClick={handleAddSession}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline pt-1"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Session ({activeDay.sessions.length}/3)</span>
                </button>
              )}
            </div>
          )
        )}
      </div>

      {/* Slot Duration Selector (NO description text) */}
      {showSlotDurationSelect && (
        <div>
          <label className="font-semibold text-ink block mb-1.5 text-sm">Appointment Slot Duration</label>
          <select
            value={globalSlotDuration}
            onChange={(e) => {
              const nextDur = Number(e.target.value);
              onGlobalSlotDurationChange(nextDur);
              onChange(days.map((d) => ({ ...d, slot_duration_minutes: nextDur })));
            }}
            className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
          >
            {ALLOWED_SLOT_DURATIONS.map((dur) => (
              <option key={dur} value={dur}>
                {dur} Minutes
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
};
