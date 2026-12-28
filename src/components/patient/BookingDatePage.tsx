import React, { useState, useMemo, useEffect } from 'react';
import { useRouter, Link } from '../../lib/router';
import { fetchAllDirectoryDoctors } from '../../data/directoryService';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { DirectoryDoctor } from '../../types/directory';
import { InitialsTile } from '../common/InitialsTile';
import { useToast } from '../common/Toast';
import { AppointmentSlot } from '../../types/database';
import {
  Calendar as CalendarIcon,
  Clock,
  MapPin,
  CheckCircle2,
  ArrowLeft,
  MessageSquare,
  AlertCircle,
} from 'lucide-react';

export const BookingDatePage: React.FC = () => {
  const { queryParams } = useRouter();
  const { showToast } = useToast();

  const doctorParam = queryParams.get('doctor') || '';
  const branchParam = queryParams.get('branch') || '';

  const [allDirDoctors, setAllDirDoctors] = useState<DirectoryDoctor[]>([]);
  const [isLoadingDoctor, setIsLoadingDoctor] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setIsLoadingDoctor(true);
    setLoadError('');
    fetchAllDirectoryDoctors()
      .then((list) => {
        if (!cancelled) {
          setAllDirDoctors(list);
          setIsLoadingDoctor(false);
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setLoadError(err?.message || 'Unable to load doctors.');
          setIsLoadingDoctor(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const dirDoctor = useMemo(() => {
    return allDirDoctors.find(
      (d) => d.id === doctorParam || d.realDoctorId === doctorParam || d.slug === doctorParam
    );
  }, [allDirDoctors, doctorParam]);

  const consultationFee = dirDoctor?.fee ?? 0;

  const today = useMemo(() => new Date(), []);
  const dateOptions = useMemo(() => {
    return Array.from({ length: 5 }).map((_, i) => {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      return {
        dateStr: d.toISOString().split('T')[0],
        dayName: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : d.toLocaleDateString('en-US', { weekday: 'short' }),
        formatted: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      };
    });
  }, [today]);

  const [selectedDate, setSelectedDate] = useState<string>(dateOptions[0].dateStr);
  const [availableSlots, setAvailableSlots] = useState<AppointmentSlot[]>([]);
  const [isLoadingSlots, setIsLoadingSlots] = useState(false);
  const [slotsError, setSlotsError] = useState('');
  const [selectedSlot, setSelectedSlot] = useState<AppointmentSlot | null>(null);
  const [chiefComplaint, setChiefComplaint] = useState('');
  const [symptoms, setSymptoms] = useState('');
  const [phone, setPhone] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmedBooking, setConfirmedBooking] = useState<any>(null);

  useEffect(() => {
    if (!dirDoctor) {
      setAvailableSlots([]);
      return;
    }
    let cancelled = false;
    setIsLoadingSlots(true);
    setSlotsError('');
    const qs = new URLSearchParams({
      doctor_id: dirDoctor.realDoctorId || dirDoctor.id,
      date: selectedDate,
    });
    if (branchParam) qs.set('branch_id', branchParam);

    fetch(apiUrl(`/api/slots?${qs.toString()}`))
      .then(async (res) => {
        if (cancelled) return;
        if (!res.ok) {
          throw await extractApiError(res, 'Unable to load available slots.');
        }
        const data = await res.json();
        const list = Array.isArray(data) ? data : data.slots || [];
        setAvailableSlots(list.filter((s: AppointmentSlot) => s.status === 'available'));
        setIsLoadingSlots(false);
      })
      .catch((err: any) => {
        if (!cancelled) {
          setAvailableSlots([]);
          setSlotsError(err?.message || 'Unable to load available slots.');
          setIsLoadingSlots(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [dirDoctor, selectedDate, branchParam]);

  const morningSlots = availableSlots.filter((s) => parseInt(s.start_time.split(':')[0], 10) < 13);
  const eveningSlots = availableSlots.filter((s) => parseInt(s.start_time.split(':')[0], 10) >= 13);

  const formattedDoctorName = useMemo(() => {
    if (!dirDoctor) return '';
    return dirDoctor.name.startsWith('Dr.') ? dirDoctor.name : `Dr. ${dirDoctor.name}`;
  }, [dirDoctor]);

  const handleConfirm = async () => {
    if (!selectedSlot) {
      showToast({ type: 'error', title: 'Slot Required', message: 'Please select an available consultation slot.' });
      return;
    }
    if (!chiefComplaint.trim()) {
      showToast({ type: 'error', title: 'Reason Required', message: 'Please enter the chief reason for your visit.' });
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await fetch(apiUrl('/api/appointments/book'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slot_id: selectedSlot.id,
          chief_complaint: chiefComplaint.trim(),
          symptoms: symptoms.trim() || undefined,
          consultation_type: 'in_person',
          patient_phone: phone.trim() || undefined,
        }),
      });
      if (!res.ok) {
        throw await extractApiError(res, 'Failed to complete reservation.');
      }
      const data = await res.json();
      setConfirmedBooking({
        bookingReference: data.booking_reference || data.bookingReference,
        slot: selectedSlot,
      });
      showToast({
        type: 'success',
        title: 'Appointment Confirmed',
        message: 'Your in-person clinical consultation pass has been generated.',
      });
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Booking Error',
        message: err.message || 'Failed to complete reservation.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoadingDoctor) {
    return (
      <div className="min-h-screen bg-canvas py-16 px-4 text-center text-sm text-ink-muted">
        Loading clinician details...
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-canvas py-16 px-4">
        <div className="max-w-lg mx-auto bg-white rounded-2xl border border-status-dangerBorder p-6 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-status-dangerInk mx-auto" />
          <h1 className="text-xl font-bold text-ink">Unable to Load Booking Page</h1>
          <p className="text-sm text-status-dangerInk">{loadError}</p>
        </div>
      </div>
    );
  }

  if (!dirDoctor) {
    return (
      <div className="min-h-screen bg-white">
        <div className="max-w-2xl mx-auto px-4 py-16 text-center">
          <h1 className="text-2xl font-bold text-ink">Doctor not found</h1>
          <p className="text-sm text-ink-muted mt-2">
            The doctor profile for this booking link could not be located.
          </p>
        </div>
      </div>
    );
  }

  if (confirmedBooking) {
    return (
      <div className="min-h-screen bg-canvas py-12 px-4 sm:px-6">
        <div className="max-w-lg mx-auto bg-white rounded-2xl border border-ink-border shadow-elevated p-6 sm:p-8">
          <div className="text-center pb-6 border-b border-ink-divider">
            <div className="w-14 h-14 bg-accent-soft text-accent rounded-full flex items-center justify-center mx-auto mb-3">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h2 className="text-2xl font-bold text-ink">Appointment Confirmed</h2>
            <p className="text-sm text-ink-muted mt-1">Your in-person clinical pass is active</p>
            <div className="mt-3 inline-block px-3 py-1 bg-accent-soft border border-accent rounded-full text-xs tabular-nums font-bold text-accent">
              Ref: {confirmedBooking.bookingReference}
            </div>
          </div>

          <div className="py-6 space-y-4 text-sm text-ink">
            <div className="flex justify-between items-center py-2 border-b border-ink-divider">
              <span className="text-ink-muted">Consulting Doctor</span>
              <span className="font-semibold">{formattedDoctorName}</span>
            </div>
            <div className="flex justify-between items-center py-2 border-b border-ink-divider">
              <span className="text-ink-muted">Date &amp; Time</span>
              <span className="font-bold text-accent">
                {selectedDate} at {selectedSlot?.start_time.slice(0, 5)}
              </span>
            </div>
            <div className="flex justify-between items-center py-2 border-b border-ink-divider">
              <span className="text-ink-muted">Consultation Fee</span>
              <span className="font-bold">₹{consultationFee}</span>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-accent-soft border border-ink-border text-xs text-ink flex items-start gap-3">
            <MessageSquare className="w-5 h-5 text-accent flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-accent">WhatsApp Notification Queued</p>
              <p className="text-ink-muted mt-0.5">
                Pass details have been queued{phone ? ` to ${phone}` : ''}.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas py-8 px-4 sm:px-6">
      <div className="max-w-[760px] mx-auto">
        <div className="mb-6">
          <Link
            to={`/${dirDoctor.hospitalSlug || ''}`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-ink hover:text-accent-hover transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </Link>
        </div>

        <div className="bg-white rounded-2xl border border-ink-divider p-5 sm:p-6 mb-6 shadow-subtle flex flex-col sm:flex-row items-center sm:items-start gap-5">
          <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden flex-shrink-0 bg-accent-soft border border-ink-border">
            {dirDoctor.avatar_url ? (
              <img src={apiUrl(dirDoctor.avatar_url)} alt={formattedDoctorName} className="w-full h-full object-cover" />
            ) : (
              <InitialsTile name={formattedDoctorName} size="lg" />
            )}
          </div>
          <div className="flex-1 text-center sm:text-left">
            <h1 className="text-2xl font-bold text-ink">{formattedDoctorName}</h1>
            <p className="text-sm text-ink-muted mt-1">
              {dirDoctor.speciality}
              {dirDoctor.experience ? ` • ${dirDoctor.experience} years experience` : ''}
            </p>
            {dirDoctor.hospitalName && (
              <p className="text-sm text-ink-muted mt-1 flex items-center justify-center sm:justify-start gap-1.5">
                <MapPin className="w-4 h-4 text-accent" />
                <span>{dirDoctor.hospitalName}</span>
              </p>
            )}
            <div className="mt-3 flex items-center justify-center sm:justify-start gap-3">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-accent-soft text-xs font-semibold text-accent">
                In-person consultation
              </span>
              <span className="text-sm font-bold text-ink">₹{consultationFee} per consultation</span>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-ink-divider p-6 sm:p-8 shadow-subtle space-y-6">
          <div>
            <label className="text-sm font-semibold text-ink block mb-3 flex items-center gap-2">
              <CalendarIcon className="w-4 h-4 text-accent" />
              Select Consultation Date
            </label>
            <div className="grid grid-cols-5 gap-2 sm:gap-3">
              {dateOptions.map((opt) => (
                <button
                  key={opt.dateStr}
                  type="button"
                  onClick={() => {
                    setSelectedDate(opt.dateStr);
                    setSelectedSlot(null);
                  }}
                  className={`py-3 px-2 rounded-xl text-center border transition-all ${
                    selectedDate === opt.dateStr
                      ? 'border-accent bg-accent-soft text-accent font-bold shadow-subtle'
                      : 'border-ink-divider bg-white text-ink-muted hover:border-ink-border'
                  }`}
                >
                  <span className="block text-xs uppercase tracking-wider">{opt.dayName}</span>
                  <span className="block text-sm font-semibold mt-0.5">{opt.formatted}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-sm font-semibold text-ink block mb-3 flex items-center gap-2">
              <Clock className="w-4 h-4 text-accent" />
              Available In-Person Slots
            </label>

            {isLoadingSlots ? (
              <p className="text-sm text-ink-muted py-4 text-center">Loading available slots...</p>
            ) : slotsError ? (
              <div className="p-4 rounded-xl bg-status-dangerBg border border-status-dangerBorder text-sm text-status-dangerInk text-center">
                {slotsError}
              </div>
            ) : availableSlots.length === 0 ? (
              <p className="text-sm text-ink-muted py-4 text-center">
                No slots open for this date. Please pick another day.
              </p>
            ) : (
              <>
                {morningSlots.length > 0 && (
                  <div className="mb-4">
                    <span className="text-xs uppercase font-semibold text-ink-muted tracking-wider block mb-2">
                      Morning Slots
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {morningSlots.map((slot) => {
                        const isSelected = selectedSlot?.id === slot.id;
                        return (
                          <button
                            key={slot.id}
                            type="button"
                            onClick={() => setSelectedSlot(slot)}
                            className={`py-2 px-3 rounded-lg text-xs font-semibold text-center border transition-all ${
                              isSelected
                                ? 'border-accent bg-accent text-white shadow-subtle'
                                : 'border-ink-border bg-white text-ink hover:border-accent'
                            }`}
                          >
                            {slot.start_time.slice(0, 5)} - {slot.end_time.slice(0, 5)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {eveningSlots.length > 0 && (
                  <div>
                    <span className="text-xs uppercase font-semibold text-ink-muted tracking-wider block mb-2">
                      Afternoon &amp; Evening Slots
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {eveningSlots.map((slot) => {
                        const isSelected = selectedSlot?.id === slot.id;
                        return (
                          <button
                            key={slot.id}
                            type="button"
                            onClick={() => setSelectedSlot(slot)}
                            className={`py-2 px-3 rounded-lg text-xs font-semibold text-center border transition-all ${
                              isSelected
                                ? 'border-accent bg-accent text-white shadow-subtle'
                                : 'border-ink-border bg-white text-ink hover:border-accent'
                            }`}
                          >
                            {slot.start_time.slice(0, 5)} - {slot.end_time.slice(0, 5)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="space-y-4 pt-4 border-t border-ink-divider">
            <div>
              <label className="text-sm font-semibold text-ink block mb-1">
                Reason for Visit / Chief Complaint *
              </label>
              <input
                type="text"
                value={chiefComplaint}
                onChange={(e) => setChiefComplaint(e.target.value)}
                placeholder="e.g. Routine consultation"
                className="w-full h-11 px-3.5 rounded-xl border border-ink-border text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>

            <div>
              <label className="text-sm font-semibold text-ink block mb-1">
                Symptoms or Clinical Context <span className="text-xs font-normal text-ink-muted">(optional)</span>
              </label>
              <textarea
                value={symptoms}
                onChange={(e) => setSymptoms(e.target.value)}
                rows={2}
                placeholder="Describe any onset or notes"
                className="w-full p-3 rounded-xl border border-ink-border text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>

            <div>
              <label className="text-sm font-semibold text-ink block mb-1">
                WhatsApp Notification Phone *
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full h-11 px-3.5 rounded-xl border border-ink-border text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>
          </div>

          <div className="pt-2">
            <button
              type="button"
              disabled={isSubmitting || !selectedSlot}
              onClick={handleConfirm}
              className={`w-full h-12 rounded-xl text-[15px] font-semibold text-white transition-all flex items-center justify-center ${
                !selectedSlot || isSubmitting
                  ? 'bg-accent/50 cursor-not-allowed'
                  : 'bg-accent hover:bg-accent-hover shadow-subtle'
              }`}
            >
              {isSubmitting ? 'Confirming Appointment...' : `Confirm In-Person Visit • ₹${consultationFee}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
