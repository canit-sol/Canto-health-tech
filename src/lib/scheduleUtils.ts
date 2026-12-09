export type SessionTypeKey = 'morning' | 'afternoon' | 'evening';

export interface DaySessionConfig {
  session_type: SessionTypeKey;
  start_time: string;
  end_time: string;
}

export interface DayScheduleConfig {
  day_of_week: number; // 0=Sun..6=Sat
  label: string;
  is_active: boolean;
  slot_duration_minutes: number;
  sessions: DaySessionConfig[];
}

export const DAY_ORDER_MON_FIRST: Array<{ dow: number; label: string; full: string }> = [
  { dow: 1, label: 'Mon', full: 'Monday' },
  { dow: 2, label: 'Tue', full: 'Tuesday' },
  { dow: 3, label: 'Wed', full: 'Wednesday' },
  { dow: 4, label: 'Thu', full: 'Thursday' },
  { dow: 5, label: 'Fri', full: 'Friday' },
  { dow: 6, label: 'Sat', full: 'Saturday' },
  { dow: 0, label: 'Sun', full: 'Sunday' },
];

export const ALLOWED_SLOT_DURATIONS = [5, 10, 15, 20, 30, 45, 60] as const;

const SESSION_DEFAULTS: Record<SessionTypeKey, { start: string; end: string }> = {
  morning: { start: '09:00', end: '13:00' },
  afternoon: { start: '14:00', end: '17:00' },
  evening: { start: '17:30', end: '20:30' },
};

export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = (hhmm || '00:00').split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

export function buildDayWiseScheduleFromRules(
  rules: any[],
  fallbackSlotDuration = 20
): DayScheduleConfig[] {
  const activeRules = (Array.isArray(rules) ? rules : []).filter(
    (r) => r && r.is_active !== false && r.is_active !== 0
  );

  const byDow = new Map<number, any[]>();
  for (const r of activeRules) {
    const dow = Number(r.day_of_week ?? r.weekday);
    if (!Number.isFinite(dow) || dow < 0 || dow > 6) continue;
    if (!byDow.has(dow)) byDow.set(dow, []);
    byDow.get(dow)!.push(r);
  }

  return DAY_ORDER_MON_FIRST.map(({ dow, label }) => {
    const dayRules = (byDow.get(dow) || []).sort((a, b) =>
      String(a.start_time || '').localeCompare(String(b.start_time || ''))
    );
    const seenTypes = new Set<SessionTypeKey>();
    const sessions: DaySessionConfig[] = [];
    for (const r of dayRules) {
      const rawType = String(r.session_type || r.session || 'morning').toLowerCase();
      const sType: SessionTypeKey =
        rawType === 'afternoon' || rawType === 'evening' ? rawType : 'morning';
      if (seenTypes.has(sType)) continue;
      seenTypes.add(sType);
      sessions.push({
        session_type: sType,
        start_time: String(r.start_time || SESSION_DEFAULTS[sType].start).slice(0, 5),
        end_time: String(r.end_time || SESSION_DEFAULTS[sType].end).slice(0, 5),
      });
      if (sessions.length >= 3) break;
    }

    const dur = Number(
      dayRules[0]?.slot_duration_minutes ?? dayRules[0]?.slot_duration ?? fallbackSlotDuration
    );
    return {
      day_of_week: dow,
      label,
      is_active: sessions.length > 0,
      slot_duration_minutes: ALLOWED_SLOT_DURATIONS.includes(dur as any) ? dur : fallbackSlotDuration,
      sessions:
        sessions.length > 0
          ? sessions
          : [{ session_type: 'morning', start_time: '09:00', end_time: '13:00' }],
    };
  });
}

export function validateDayWiseSchedule(days: DayScheduleConfig[]): string | null {
  for (const d of days) {
    if (!d.is_active) continue;
    const dayMeta = DAY_ORDER_MON_FIRST.find((x) => x.dow === d.day_of_week);
    const dayName = dayMeta?.full || d.label;
    if (!d.sessions || d.sessions.length === 0) {
      return `${dayName} is active and must have at least 1 session.`;
    }
    if (d.sessions.length > 3) {
      return `${dayName} cannot have more than 3 sessions.`;
    }
    const sorted = [...d.sessions].sort((a, b) => a.start_time.localeCompare(b.start_time));
    for (let i = 0; i < sorted.length; i++) {
      const s = sorted[i];
      if (!s.start_time || !s.end_time) {
        return `${dayName}: all session start and end times are required.`;
      }
      const startMin = hhmmToMinutes(s.start_time);
      const endMin = hhmmToMinutes(s.end_time);
      if (startMin >= endMin) {
        return `${dayName}: session end time (${s.end_time}) must be after start time (${s.start_time}).`;
      }
      if (endMin - startMin < d.slot_duration_minutes) {
        return `${dayName}: session ${s.start_time}–${s.end_time} is shorter than the ${d.slot_duration_minutes}-minute slot duration.`;
      }
      if (i > 0 && s.start_time < sorted[i - 1].end_time) {
        return `${dayName}: sessions ${sorted[i - 1].start_time}–${sorted[i - 1].end_time} and ${s.start_time}–${s.end_time} overlap.`;
      }
    }
  }
  return null;
}

export function nextAvailableSession(existing: DaySessionConfig[]): DaySessionConfig | null {
  if (existing.length >= 3) return null;
  const used = new Set(existing.map((s) => s.session_type));
  const order: SessionTypeKey[] = ['morning', 'afternoon', 'evening'];
  const nextType = order.find((k) => !used.has(k)) || 'evening';
  const def = SESSION_DEFAULTS[nextType];
  return { session_type: nextType, start_time: def.start, end_time: def.end };
}
