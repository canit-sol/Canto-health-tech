import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  Phone,
  Printer,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { Drawer } from '../common/Drawer';
import { useToast } from '../common/Toast';
import {
  DSBadge,
  DSButton,
  DSCard,
  DSPageContainer,
  DSSectionLabel,
  DSSkeletonSlotGrid,
} from '../design-system';
import { formatDeduplicatedAddress } from './HospitalLandingTemplate';

interface RescheduleSlotItem {
  start_time: string;
  end_time: string;
  session_type?: string;
  duration_minutes?: number;
  status: string;
}

export interface ConfirmedBookingReceipt {
  appointment_id: string;
  booking_reference: string;
  digital_token: string;
  manage_token?: string;
  hospital?: { id?: string; name?: string; slug?: string };
  branch?: { id?: string; name?: string; slug?: string; address?: string; city?: string };
  speciality?: { id?: string; name?: string; slug?: string };
  doctor?: { id?: string; name?: string; slug?: string };
  appointment_date: string;
  start_time: string;
  end_time: string;
  consultation_fee?: number | null;
  patient_name?: string;
  patient_age?: number | null;
  patient_gender?: string | null;
  patient_phone?: string;
  status?: string;
  cancelled_at?: string;
  cancellation_reason?: string;
  rescheduled?: boolean;
}

interface BookingConfirmationCardProps {
  receipt: ConfirmedBookingReceipt;
  hospitalSlug: string;
  fallbackBranchSlug?: string;
  fallbackDoctorSlug?: string;
  onUpdateReceipt: (next: ConfirmedBookingReceipt) => void;
  onBookAnother: () => void;
}

function normalizeTenDigitPhone(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('91') && digits.length > 10) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0') && digits.length === 11) {
    digits = digits.slice(1);
  }
  return digits.slice(0, 10);
}

function getMaskedPhoneHint(rawPhone?: string): string | null {
  if (!rawPhone) return null;
  const digits = normalizeTenDigitPhone(rawPhone);
  if (digits.length < 4) return null;
  return `ending in ••••••${digits.slice(-4)}`;
}

function getIstDateBounds(): { todayStr: string; maxStr: string; quickDays: Array<{ iso: string; label: string; sub: string }> } {
  const now = new Date();
  // Format in Asia/Kolkata
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const todayParts = fmt.format(now);
  const [y, m, d] = todayParts.split('-').map(Number);
  const baseUtc = new Date(Date.UTC(y, m - 1, d));

  const toIso = (dt: Date) => dt.toISOString().slice(0, 10);
  const maxDt = new Date(baseUtc.getTime() + 90 * 86400000);

  const dayFmt = new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'UTC' });
  const dateFmt = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });

  const quickDays: Array<{ iso: string; label: string; sub: string }> = [];
  for (let i = 0; i < 10; i++) {
    const dt = new Date(baseUtc.getTime() + i * 86400000);
    quickDays.push({
      iso: toIso(dt),
      label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : dayFmt.format(dt),
      sub: dateFmt.format(dt),
    });
  }

  return { todayStr: toIso(baseUtc), maxStr: toIso(maxDt), quickDays };
}

function formatDisplayDate(isoDate?: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

function formatTime12h(time24?: string): string {
  if (!time24) return '';
  const [hStr, mStr] = time24.split(':');
  const h = Number(hStr);
  const min = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(min)) return time24;
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(min).padStart(2, '0')} ${period}`;
}

export const BookingConfirmationCard: React.FC<BookingConfirmationCardProps> = ({
  receipt,
  hospitalSlug,
  fallbackBranchSlug = '',
  fallbackDoctorSlug = '',
  onUpdateReceipt,
  onBookAnother,
}) => {
  const { showToast } = useToast();
  const isCancelled = (receipt.status || '').toLowerCase() === 'cancelled';

  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'info'; text: string } | null>(null);

  // Edit (Reschedule) Drawer State
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editDate, setEditDate] = useState(receipt.appointment_date);
  const [editSlots, setEditSlots] = useState<RescheduleSlotItem[]>([]);
  const [isLoadingEditSlots, setIsLoadingEditSlots] = useState(false);
  const [editSlotsMessage, setEditSlotsMessage] = useState('');
  const [selectedNewSlot, setSelectedNewSlot] = useState<RescheduleSlotItem | null>(null);
  const [editPhone, setEditPhone] = useState('');
  const [editError, setEditError] = useState('');
  const [isSubmittingEdit, setIsSubmittingEdit] = useState(false);

  // Cancel Drawer State
  const [isCancelOpen, setIsCancelOpen] = useState(false);
  const [cancelPhone, setCancelPhone] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState('');
  const [isSubmittingCancel, setIsSubmittingCancel] = useState(false);

  const { todayStr, maxStr, quickDays } = useMemo(() => getIstDateBounds(), []);
  const phoneHint = useMemo(() => getMaskedPhoneHint(receipt.patient_phone), [receipt.patient_phone]);

  const effectiveHospitalSlug = receipt.hospital?.slug || hospitalSlug;
  const effectiveBranchSlug = receipt.branch?.slug || fallbackBranchSlug;
  const effectiveDoctorSlug = receipt.doctor?.slug || fallbackDoctorSlug;

  const loadSlotsForDate = useCallback(
    async (targetDate: string) => {
      if (!effectiveHospitalSlug || !effectiveDoctorSlug || !effectiveBranchSlug || !targetDate) {
        setEditSlots([]);
        setEditSlotsMessage('Unable to load schedule for this branch.');
        return;
      }
      setIsLoadingEditSlots(true);
      setEditSlotsMessage('');
      try {
        const res = await fetch(
          apiUrl(
            `/api/catalyst/public/flow/${encodeURIComponent(effectiveHospitalSlug)}/doctors/${encodeURIComponent(
              effectiveDoctorSlug
            )}/slots?branch_slug=${encodeURIComponent(effectiveBranchSlug)}&date=${encodeURIComponent(targetDate)}`
          )
        );
        if (!res.ok) {
          const err = await extractApiError(res, 'Unable to load available time slots.');
          setEditSlots([]);
          setEditSlotsMessage(err.message);
          return;
        }
        const data = await res.json();
        const list: RescheduleSlotItem[] = Array.isArray(data.slots) ? data.slots : [];
        setEditSlots(list);
        if (list.length === 0) {
          setEditSlotsMessage(
            data.message || 'No open consultation slots on this date. Please try another date.'
          );
        }
      } catch {
        setEditSlots([]);
        setEditSlotsMessage('Network error while checking slot availability. Please try again.');
      } finally {
        setIsLoadingEditSlots(false);
      }
    },
    [effectiveHospitalSlug, effectiveDoctorSlug, effectiveBranchSlug]
  );

  useEffect(() => {
    if (isEditOpen && editDate) {
      setSelectedNewSlot(null);
      loadSlotsForDate(editDate);
    }
  }, [isEditOpen, editDate, loadSlotsForDate]);

  const openEditDrawer = () => {
    setEditDate(receipt.appointment_date >= todayStr ? receipt.appointment_date : todayStr);
    setSelectedNewSlot(null);
    setEditPhone('');
    setEditError('');
    setIsEditOpen(true);
  };

  const openCancelDrawer = () => {
    setCancelPhone('');
    setCancelReason('');
    setCancelError('');
    setIsCancelOpen(true);
  };

  const handleConfirmReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditError('');

    if (!selectedNewSlot) {
      setEditError('Please select an available time slot.');
      return;
    }
    if (editDate === receipt.appointment_date && selectedNewSlot.start_time === receipt.start_time) {
      setEditError('Please pick a different date or time slot.');
      return;
    }
    const cleanPhone = normalizeTenDigitPhone(editPhone);
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      setEditError('Enter the 10-digit mobile number used when booking (starts with 6–9).');
      return;
    }

    setIsSubmittingEdit(true);
    try {
      const res = await fetch(
        apiUrl(
          `/api/catalyst/public/flow/appointments/${encodeURIComponent(receipt.booking_reference)}/reschedule`
        ),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            patient_phone: cleanPhone,
            appointment_date: editDate,
            start_time: selectedNewSlot.start_time,
            end_time: selectedNewSlot.end_time,
            manage_token: receipt.manage_token || undefined,
          }),
        }
      );

      if (res.status === 409) {
        const apiErr = await extractApiError(
          res,
          'That slot was just booked by another patient. Please pick another available time.'
        );
        setEditError(apiErr.message);
        setSelectedNewSlot(null);
        await loadSlotsForDate(editDate);
        return;
      }

      if (!res.ok) {
        const apiErr = await extractApiError(res, 'Unable to reschedule appointment.');
        setEditError(apiErr.message);
        return;
      }

      const data = await res.json();
      onUpdateReceipt({
        ...receipt,
        appointment_date: data.appointment_date || editDate,
        start_time: data.start_time || selectedNewSlot.start_time,
        end_time: data.end_time || selectedNewSlot.end_time,
        digital_token: data.digital_token || receipt.digital_token,
        status: 'booked',
        rescheduled: true,
      });
      setIsEditOpen(false);
      const humanDate = formatDisplayDate(data.appointment_date || editDate);
      const humanTime = `${formatTime12h(data.start_time || selectedNewSlot.start_time)} – ${formatTime12h(
        data.end_time || selectedNewSlot.end_time
      )}`;
      setStatusBanner({
        type: 'success',
        text: `Appointment updated to ${humanDate} · ${humanTime}. Queue token: ${
          data.digital_token || receipt.digital_token
        }.`,
      });
      showToast({
        type: 'success',
        title: 'Appointment Updated',
        message: `Rescheduled to ${humanDate}, ${humanTime}.`,
      });
    } catch (err: any) {
      setEditError(err?.message || 'Unable to update appointment right now. Please try again.');
    } finally {
      setIsSubmittingEdit(false);
    }
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    setCancelError('');

    const cleanPhone = normalizeTenDigitPhone(cancelPhone);
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      setCancelError('Enter the 10-digit mobile number used when booking (starts with 6–9).');
      return;
    }

    setIsSubmittingCancel(true);
    try {
      const res = await fetch(
        apiUrl(
          `/api/catalyst/public/flow/appointments/${encodeURIComponent(receipt.booking_reference)}/cancel`
        ),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            patient_phone: cleanPhone,
            reason: cancelReason.trim() || undefined,
            manage_token: receipt.manage_token || undefined,
          }),
        }
      );

      if (!res.ok) {
        const apiErr = await extractApiError(res, 'Unable to cancel appointment.');
        setCancelError(apiErr.message);
        return;
      }

      const data = await res.json();
      onUpdateReceipt({
        ...receipt,
        status: 'cancelled',
        cancelled_at: data.cancelled_at,
        cancellation_reason: data.cancellation_reason,
      });
      setIsCancelOpen(false);
      setStatusBanner({
        type: 'info',
        text: 'Your appointment has been cancelled and the time slot has been released.',
      });
      showToast({
        type: 'success',
        title: 'Appointment Cancelled',
        message: 'Your booking has been cancelled and the slot is now free.',
      });
    } catch (err: any) {
      setCancelError(err?.message || 'Unable to cancel appointment right now. Please try again.');
    } finally {
      setIsSubmittingCancel(false);
    }
  };

  const branchLine = [
    receipt.branch?.name,
    formatDeduplicatedAddress([receipt.branch?.address, receipt.branch?.city]),
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <div className="min-h-screen bg-canvas py-4 sm:py-6 px-3 sm:px-4">
      <DSPageContainer className="max-w-[620px]">
        <DSCard surface="white" padding="md" className="space-y-4">
          {/* Status feedback banner after reschedule / cancel */}
          {statusBanner && (
            <div
              role="status"
              className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm ${
                statusBanner.type === 'success'
                  ? 'bg-status-successBg border-status-successBorder text-status-successInk'
                  : 'bg-canvas-subtle border-ink-divider text-ink'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{statusBanner.text}</span>
            </div>
          )}

          {/* Compact Top Header + Prominent Queue Token Side-by-Side */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3.5 pb-3.5 border-b border-ink-divider">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${
                  isCancelled
                    ? 'bg-status-dangerBg border-status-dangerBorder text-status-dangerInk'
                    : 'bg-accent-soft border-accent-border text-accent'
                }`}
                aria-hidden="true"
              >
                {isCancelled ? <XCircle className="w-5 h-5" /> : <CheckCircle2 className="w-5 h-5" />}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  {isCancelled ? (
                    <DSBadge variant="danger" size="sm">Cancelled</DSBadge>
                  ) : (
                    <DSBadge variant="success" size="sm">
                      {receipt.rescheduled ? 'Rescheduled' : 'Booked'}
                    </DSBadge>
                  )}
                  <span className="text-xs text-ink-muted tabular-nums">
                    Ref: {receipt.booking_reference}
                  </span>
                </div>
                <h1 className="font-semibold text-lg sm:text-xl text-ink tracking-[-0.015em] leading-snug">
                  {isCancelled ? 'Consultation Cancelled' : 'Your Consultation is Booked'}
                </h1>
                <p className="text-xs sm:text-sm text-ink-muted mt-0.5 leading-snug">
                  {isCancelled
                    ? 'This slot has been released. Book a new appointment anytime below.'
                    : 'Present your digital queue token at reception upon arrival.'}
                </p>
              </div>
            </div>

            {/* Compact, Prominent Digital Queue Token Pill */}
            <div
              className={`rounded-xl border px-4 py-2.5 text-center shrink-0 sm:min-w-[138px] ${
                isCancelled
                  ? 'bg-canvas-subtle border-ink-divider text-ink-muted'
                  : 'bg-accent-soft border-accent-border text-accent'
              }`}
            >
              <DSSectionLabel className={isCancelled ? 'text-ink-muted' : 'text-accent'}>
                Queue Token
              </DSSectionLabel>
              <div
                className={`font-bold text-2xl sm:text-[26px] leading-tight tracking-wide tabular-nums mt-0.5 ${
                  isCancelled ? 'line-through opacity-60' : 'text-accent'
                }`}
              >
                {receipt.digital_token}
              </div>
            </div>
          </div>

          {/* Compact 2-Column Appointment Summary Grid */}
          <div className="rounded-xl border border-ink-divider bg-canvas/50 p-3.5 sm:p-4 grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3 text-sm">
            {receipt.patient_name && (
              <div className="min-w-0">
                <span className="text-xs font-medium text-ink-muted block">Patient</span>
                <span className="font-semibold text-ink block truncate">
                  {receipt.patient_name}
                  {receipt.patient_age !== null && receipt.patient_age !== undefined
                    ? ` (${receipt.patient_age} yrs${receipt.patient_gender ? `, ${receipt.patient_gender}` : ''})`
                    : ''}
                </span>
              </div>
            )}

            <div className="min-w-0">
              <span className="text-xs font-medium text-ink-muted block">Clinician</span>
              <span className="font-semibold text-ink block truncate">
                {receipt.doctor?.name || 'Doctor'}
              </span>
            </div>

            <div className="min-w-0">
              <span className="text-xs font-medium text-ink-muted block">Date &amp; Time</span>
              <span className={`font-semibold block ${isCancelled ? 'text-ink-muted line-through' : 'text-ink'}`}>
                {formatDisplayDate(receipt.appointment_date)} · {formatTime12h(receipt.start_time)} –{' '}
                {formatTime12h(receipt.end_time)}
              </span>
            </div>

            {receipt.consultation_fee != null && Number(receipt.consultation_fee) > 0 && (
              <div className="min-w-0">
                <span className="text-xs font-medium text-ink-muted block">Consultation Fee</span>
                <span className="font-semibold text-ink inline-flex flex-wrap items-center gap-1.5 tabular-nums">
                  <Building2 className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
                  <span>₹{Number(receipt.consultation_fee).toLocaleString('en-IN')}</span>
                  <span className="text-ink-body font-medium">(Pay at hospital)</span>
                </span>
              </div>
            )}

            <div className="sm:col-span-2 pt-2.5 border-t border-ink-divider min-w-0">
              <span className="text-xs font-medium text-ink-muted block">Hospital &amp; Branch</span>
              <span className="font-semibold text-ink block">
                {receipt.hospital?.name}
                {branchLine ? <span className="font-normal text-ink-muted"> — {branchLine}</span> : null}
              </span>
            </div>
          </div>

          {/* Booking Management & Primary Actions */}
          <div className="space-y-2.5 pt-0.5 print:hidden">
            {!isCancelled && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <DSButton
                  variant="secondary"
                  size="sm"
                  icon={<Edit3 className="w-4 h-4" />}
                  onClick={openEditDrawer}
                >
                  Edit Appointment
                </DSButton>

                <DSButton
                  variant="secondary"
                  size="sm"
                  icon={<XCircle className="w-4 h-4 text-status-dangerInk" />}
                  className="text-status-dangerInk border-status-dangerBorder hover:bg-status-dangerBg"
                  onClick={openCancelDrawer}
                >
                  Cancel Booking
                </DSButton>

                <DSButton
                  variant="ghost"
                  size="sm"
                  icon={<Printer className="w-4 h-4" />}
                  className="col-span-2 sm:col-span-1 border border-ink-divider"
                  onClick={() => window.print()}
                >
                  Print / Save
                </DSButton>
              </div>
            )}

            <DSButton
              variant="primary"
              size="md"
              fullWidth
              onClick={onBookAnother}
            >
              {isCancelled ? 'Book a New Appointment' : 'Book Another Appointment'}
            </DSButton>
          </div>
        </DSCard>
      </DSPageContainer>

      {/* ===================================================================== */}
      {/* EDIT (RESCHEDULE) APPOINTMENT DRAWER                                  */}
      {/* ===================================================================== */}
      <Drawer
        isOpen={isEditOpen}
        onClose={() => !isSubmittingEdit && setIsEditOpen(false)}
        title="Edit Appointment"
        subtitle={`Reschedule your visit with ${receipt.doctor?.name || 'your doctor'} (${receipt.booking_reference})`}
        size="md"
      >
        <form onSubmit={handleConfirmReschedule} className="space-y-5">
          {editError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 rounded-xl bg-status-dangerBg border border-status-dangerBorder text-sm text-status-dangerInk"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{editError}</span>
            </div>
          )}

          <div className="p-3 rounded-xl bg-canvas border border-ink-divider text-xs sm:text-sm text-ink-body flex items-center justify-between gap-2">
            <span>Current slot:</span>
            <strong className="font-semibold text-ink">
              {formatDisplayDate(receipt.appointment_date)} · {formatTime12h(receipt.start_time)} –{' '}
              {formatTime12h(receipt.end_time)}
            </strong>
          </div>

          {/* Step 1: Choose New Date */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="reschedule-date-input" className="text-sm font-semibold text-ink flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-accent" aria-hidden="true" />
                <span>1. Select Date</span>
              </label>
              <input
                id="reschedule-date-input"
                type="date"
                min={todayStr}
                max={maxStr}
                value={editDate}
                onChange={(e) => e.target.value && setEditDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-ink-border bg-white text-base sm:text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {quickDays.slice(0, 5).map((d) => {
                const active = editDate === d.iso;
                return (
                  <button
                    key={d.iso}
                    type="button"
                    onClick={() => setEditDate(d.iso)}
                    className={`px-2 py-2 rounded-xl border text-center transition-colors ${
                      active
                        ? 'bg-accent text-white border-accent'
                        : 'bg-white text-ink border-ink-divider hover:bg-canvas-subtle'
                    }`}
                  >
                    <span className="block text-[11px] font-medium opacity-85 truncate">{d.label}</span>
                    <span className="block text-xs font-semibold mt-0.5">{d.sub}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Choose Available Slot */}
          <div className="space-y-2">
            <p className="text-sm font-semibold text-ink flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-accent" aria-hidden="true" />
              <span>2. Available Time Slots</span>
            </p>

            {isLoadingEditSlots ? (
              <DSSkeletonSlotGrid count={6} />
            ) : editSlots.length === 0 ? (
              <div className="p-4 rounded-xl border border-ink-divider bg-canvas text-sm text-ink-muted text-center">
                {editSlotsMessage || 'No available slots on this date.'}
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2 max-h-[210px] overflow-y-auto pr-1">
                {editSlots.map((slot) => {
                  const isCurrent =
                    editDate === receipt.appointment_date && slot.start_time === receipt.start_time;
                  const isSelected = selectedNewSlot?.start_time === slot.start_time;
                  return (
                    <button
                      key={slot.start_time}
                      type="button"
                      disabled={isCurrent}
                      onClick={() => {
                        setSelectedNewSlot(slot);
                        setEditError('');
                      }}
                      className={`px-2.5 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition-all ${
                        isCurrent
                          ? 'bg-canvas-subtle border-ink-divider text-ink-muted cursor-not-allowed'
                          : isSelected
                          ? 'bg-accent text-white border-accent shadow-subtle'
                          : 'bg-white text-ink border-ink-border hover:border-accent hover:bg-accent-soft/40'
                      }`}
                    >
                      {formatTime12h(slot.start_time)}
                      {isCurrent && <span className="block text-[10px] font-normal">Current</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Step 3: Patient Mobile Verification */}
          <div className="space-y-1.5 pt-2 border-t border-ink-divider">
            <label htmlFor="edit-verify-phone" className="text-sm font-semibold text-ink flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-accent" aria-hidden="true" />
              <span>3. Verify Registered Mobile Number *</span>
            </label>
            <p className="text-xs text-ink-muted">
              Confirm the 10-digit mobile number used for this booking{phoneHint ? ` (${phoneHint})` : ''}.
            </p>
            <div className="relative">
              <Phone className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                id="edit-verify-phone"
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                maxLength={10}
                required
                value={editPhone}
                onChange={(e) => setEditPhone(normalizeTenDigitPhone(e.target.value))}
                placeholder="10-digit mobile number"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-ink-border bg-white text-base sm:text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent tabular-nums"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <DSButton
              variant="secondary"
              size="md"
              disabled={isSubmittingEdit}
              onClick={() => setIsEditOpen(false)}
            >
              Close
            </DSButton>
            <DSButton
              type="submit"
              variant="primary"
              size="md"
              isLoading={isSubmittingEdit}
              disabled={!selectedNewSlot || isLoadingEditSlots}
            >
              {isSubmittingEdit ? 'Updating...' : 'Confirm New Slot'}
            </DSButton>
          </div>
        </form>
      </Drawer>

      {/* ===================================================================== */}
      {/* CANCEL APPOINTMENT CONFIRMATION DRAWER                                */}
      {/* ===================================================================== */}
      <Drawer
        isOpen={isCancelOpen}
        onClose={() => !isSubmittingCancel && setIsCancelOpen(false)}
        title="Cancel Appointment"
        subtitle={`Reference: ${receipt.booking_reference} · Queue Token ${receipt.digital_token}`}
        size="md"
      >
        <form onSubmit={handleConfirmCancel} className="space-y-4">
          <div className="p-3.5 rounded-xl bg-status-warningBg border border-status-warningBorder text-sm text-status-warningInk space-y-1">
            <p className="font-semibold">Are you sure you want to cancel this booking?</p>
            <p className="text-xs leading-relaxed">
              Cancelling will release your{' '}
              <strong>
                {formatDisplayDate(receipt.appointment_date)} ({formatTime12h(receipt.start_time)})
              </strong>{' '}
              slot with <strong>{receipt.doctor?.name}</strong> immediately so other patients can book it.
            </p>
          </div>

          {cancelError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 rounded-xl bg-status-dangerBg border border-status-dangerBorder text-sm text-status-dangerInk"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{cancelError}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="cancel-verify-phone" className="text-sm font-semibold text-ink flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-accent" aria-hidden="true" />
              <span>Verify Registered Mobile Number *</span>
            </label>
            <p className="text-xs text-ink-muted">
              Enter the 10-digit mobile number used for this booking{phoneHint ? ` (${phoneHint})` : ''}.
            </p>
            <div className="relative">
              <Phone className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                id="cancel-verify-phone"
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                maxLength={10}
                required
                value={cancelPhone}
                onChange={(e) => setCancelPhone(normalizeTenDigitPhone(e.target.value))}
                placeholder="10-digit mobile number"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-ink-border bg-white text-base sm:text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="cancel-reason-input" className="text-sm font-semibold text-ink">
                Reason (Optional)
              </label>
              <span className="text-xs text-ink-muted tabular-nums">{cancelReason.length}/200</span>
            </div>
            <textarea
              id="cancel-reason-input"
              rows={2}
              maxLength={200}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value.slice(0, 200))}
              placeholder="e.g. Schedule changed"
              className="w-full px-3 py-2 rounded-xl border border-ink-border bg-white text-base sm:text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <DSButton
              variant="secondary"
              size="md"
              disabled={isSubmittingCancel}
              onClick={() => setIsCancelOpen(false)}
            >
              Keep Appointment
            </DSButton>
            <DSButton
              type="submit"
              variant="danger"
              size="md"
              isLoading={isSubmittingCancel}
            >
              {isSubmittingCancel ? 'Cancelling...' : 'Confirm Cancellation'}
            </DSButton>
          </div>
        </form>
      </Drawer>
    </div>
  );
};
