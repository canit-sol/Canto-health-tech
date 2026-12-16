import React, { useState, useEffect, useMemo } from 'react';
import {
  MapPin,
  CheckCircle2,
  MessageSquare,
  AlertCircle,
} from 'lucide-react';
import { Doctor, AppointmentSlot } from '../../types/database';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { useToast } from '../common/Toast';

interface BookingJourneyModalProps {
  doctor: Doctor | null;
  isOpen: boolean;
  onClose: () => void;
  onBookingSuccess: () => void;
}

export const BookingJourneyModal: React.FC<BookingJourneyModalProps> = ({
  doctor,
  isOpen,
  onClose,
  onBookingSuccess,
}) => {
  const { showToast } = useToast();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const consultationType: 'in_person' | 'video' = 'in_person';

  const dateOptions = useMemo(() => {
    const today = new Date();
    return Array.from({ length: 5 }).map((_, i) => {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      return {
        dateStr: d.toISOString().split('T')[0],
        dayName: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : d.toLocaleDateString('en-US', { weekday: 'short' }),
        formatted: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      };
    });
  }, []);

  const [selectedDate, setSelectedDate] = useState<string>(dateOptions[0].dateStr);
  const [availableSlots, setAvailableSlots] = useState<AppointmentSlot[]>([]);
  const [isLoadingSlots, setIsLoadingSlots] = useState(false);
  const [slotsError, setSlotsError] = useState('');
  const [selectedSlot, setSelectedSlot] = useState<AppointmentSlot | null>(null);

  const [chiefComplaint, setChiefComplaint] = useState('');
  const [symptoms, setSymptoms] = useState('');
  const [phone, setPhone] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [bookingResult, setBookingResult] = useState<any>(null);

  useEffect(() => {
    if (!doctor?.id || !isOpen) {
      setAvailableSlots([]);
      return;
    }
    let cancelled = false;
    setIsLoadingSlots(true);
    setSlotsError('');

    fetch(apiUrl(`/api/slots?doctor_id=${encodeURIComponent(doctor.id)}&date=${encodeURIComponent(selectedDate)}`))
      .then(async (res) => {
        if (cancelled) return;
        if (!res.ok) {
          throw await extractApiError(res, 'Unable to load available consultation slots.');
        }
        const data = await res.json();
        const list = Array.isArray(data) ? data : data.slots || [];
        setAvailableSlots(list);
        setIsLoadingSlots(false);
      })
      .catch((err: any) => {
        if (!cancelled) {
          setAvailableSlots([]);
          setSlotsError(err?.message || 'Unable to load available consultation slots.');
          setIsLoadingSlots(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [doctor?.id, selectedDate, isOpen]);

  if (!doctor) return null;

  const morningSlots = availableSlots.filter((s) => parseInt(s.start_time.split(':')[0], 10) < 13);
  const eveningSlots = availableSlots.filter((s) => parseInt(s.start_time.split(':')[0], 10) >= 13);

  const handleNextStep = () => {
    if (step === 1) setStep(2);
    else if (step === 2) {
      if (!selectedSlot) {
        showToast({ type: 'error', title: 'Slot Required', message: 'Please select an available consultation slot.' });
        return;
      }
      setStep(3);
    }
  };

  const handleConfirmBooking = async () => {
    if (!selectedSlot) return;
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
          consultation_type: consultationType,
          patient_phone: phone.trim() || undefined,
        }),
      });
      if (!res.ok) {
        throw await extractApiError(res, 'Failed to complete reservation.');
      }
      const data = await res.json();
      setBookingResult({
        bookingReference: data.booking_reference || data.bookingReference,
        slot_date: selectedSlot.slot_date,
        start_time: selectedSlot.start_time,
      });
      setStep(4);
      showToast({
        type: 'success',
        title: 'Appointment Confirmed',
        message: `Booking Ref ${data.booking_reference || data.bookingReference}.`,
      });
      onBookingSuccess();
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

  const handleReset = () => {
    setStep(1);
    setSelectedSlot(null);
    setChiefComplaint('');
    setSymptoms('');
    setBookingResult(null);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleReset}
      title={step === 4 ? 'Appointment Confirmed' : `Book with ${doctor.profile.first_name} ${doctor.profile.last_name}`}
      subtitle={step === 4 ? 'Your digital appointment pass is ready' : `${doctor.specialities[0]?.name || 'Specialist'}${doctor.consultation_fee != null ? ` • ₹${doctor.consultation_fee}` : ''}`}
      maxWidth={step === 4 ? 'md' : 'xl'}
    >
      {step !== 4 && (
        <div className="flex items-center justify-between mb-6 pb-3 border-b border-ink-divider text-xs">
          <div className="flex items-center gap-2">
            <span className={`w-5 h-5 rounded-full flex items-center justify-center font-bold ${step >= 1 ? 'bg-accent text-white' : 'bg-canvas text-ink-muted'}`}>1</span>
            <span className={step === 1 ? 'font-semibold text-ink' : 'text-ink-muted'}>Mode</span>
          </div>
          <div className="h-px w-8 bg-ink-divider" />
          <div className="flex items-center gap-2">
            <span className={`w-5 h-5 rounded-full flex items-center justify-center font-bold ${step >= 2 ? 'bg-accent text-white' : 'bg-canvas text-ink-muted'}`}>2</span>
            <span className={step === 2 ? 'font-semibold text-ink' : 'text-ink-muted'}>Date &amp; Slot</span>
          </div>
          <div className="h-px w-8 bg-ink-divider" />
          <div className="flex items-center gap-2">
            <span className={`w-5 h-5 rounded-full flex items-center justify-center font-bold ${step >= 3 ? 'bg-accent text-white' : 'bg-canvas text-ink-muted'}`}>3</span>
            <span className={step === 3 ? 'font-semibold text-ink' : 'text-ink-muted'}>Symptoms</span>
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <p className="text-xs text-ink-muted">Consultation mode:</p>
          <div className="p-4 rounded-lg border border-accent bg-accent-soft shadow-subtle">
            <div className="w-8 h-8 rounded-md bg-accent-soft text-accent flex items-center justify-center mb-3">
              <MapPin className="w-4 h-4" />
            </div>
            <h4 className="text-sm font-bold text-ink">In-Person Consultation</h4>
            <p className="text-xs text-ink-muted mt-1 leading-relaxed">
              Physical consultation at the clinic with digital queue confirmation.
            </p>
          </div>
          <div className="mt-6 flex justify-end">
            <Button variant="primary" onClick={handleNextStep}>
              Proceed to Slot Selection
            </Button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-5">
          <div>
            <label className="text-xs font-semibold text-ink block mb-2">Select Consultation Date</label>
            <div className="grid grid-cols-5 gap-2">
              {dateOptions.map((opt) => (
                <button
                  key={opt.dateStr}
                  type="button"
                  onClick={() => {
                    setSelectedDate(opt.dateStr);
                    setSelectedSlot(null);
                  }}
                  className={`p-2.5 rounded-md text-center border transition-all ${
                    selectedDate === opt.dateStr
                      ? 'border-accent bg-accent-soft text-accent font-bold'
                      : 'border-ink-divider bg-white text-ink-muted hover:border-ink-border'
                  }`}
                >
                  <span className="block text-[11px] uppercase tracking-wider">{opt.dayName}</span>
                  <span className="block text-xs font-semibold mt-0.5">{opt.formatted}</span>
                </button>
              ))}
            </div>
          </div>

          {isLoadingSlots ? (
            <p className="text-xs text-ink-muted text-center py-4">Loading available slots...</p>
          ) : slotsError ? (
            <div className="p-3 rounded-lg bg-status-dangerBg border border-status-dangerBorder text-xs text-status-dangerInk flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{slotsError}</span>
            </div>
          ) : availableSlots.length === 0 ? (
            <p className="text-xs text-ink-muted text-center py-4">No slots available on this date.</p>
          ) : (
            <div>
              {morningSlots.length > 0 && (
                <div className="mb-4">
                  <span className="text-xs font-semibold text-ink block">Morning Session</span>
                  <div className="grid grid-cols-4 gap-2 mt-2">
                    {morningSlots.map((slot) => {
                      const isAvailable = slot.status === 'available';
                      const isSelected = selectedSlot?.id === slot.id;
                      return (
                        <button
                          key={slot.id}
                          type="button"
                          disabled={!isAvailable}
                          onClick={() => setSelectedSlot(slot)}
                          className={`py-2 px-2 rounded text-xs font-medium border text-center transition-all ${
                            !isAvailable
                              ? 'bg-canvas text-ink-muted border-ink-divider cursor-not-allowed line-through'
                              : isSelected
                              ? 'bg-accent text-white border-accent shadow-sm'
                              : 'bg-white text-ink border-ink-divider hover:border-accent'
                          }`}
                        >
                          {slot.start_time}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {eveningSlots.length > 0 && (
                <div>
                  <span className="text-xs font-semibold text-ink block">Evening Session</span>
                  <div className="grid grid-cols-4 gap-2 mt-2">
                    {eveningSlots.map((slot) => {
                      const isAvailable = slot.status === 'available';
                      const isSelected = selectedSlot?.id === slot.id;
                      return (
                        <button
                          key={slot.id}
                          type="button"
                          disabled={!isAvailable}
                          onClick={() => setSelectedSlot(slot)}
                          className={`py-2 px-2 rounded text-xs font-medium border text-center transition-all ${
                            !isAvailable
                              ? 'bg-canvas text-ink-muted border-ink-divider cursor-not-allowed line-through'
                              : isSelected
                              ? 'bg-accent text-white border-accent shadow-sm'
                              : 'bg-white text-ink border-ink-divider hover:border-accent'
                          }`}
                        >
                          {slot.start_time}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-between pt-4 border-t border-ink-divider">
            <Button variant="ghost" size="sm" onClick={() => setStep(1)}>
              Back
            </Button>
            <Button variant="primary" onClick={handleNextStep} disabled={!selectedSlot}>
              Next: Patient Information
            </Button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-ink block mb-1">Chief Reason for Consultation *</label>
            <input
              type="text"
              value={chiefComplaint}
              onChange={(e) => setChiefComplaint(e.target.value)}
              placeholder="e.g. Routine clinical checkup"
              className="w-full px-3 py-2 text-sm bg-white border border-ink-border rounded-xl text-ink focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/15"
              required
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-ink block mb-1">Detailed Symptoms or Context (Optional)</label>
            <textarea
              rows={3}
              value={symptoms}
              onChange={(e) => setSymptoms(e.target.value)}
              placeholder="Describe duration, triggers, or current medications..."
              className="w-full px-3 py-2 text-sm bg-white border border-ink-border rounded-xl text-ink focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/15 resize-none"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-ink block mb-1">WhatsApp Notification Mobile Number *</label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98765 43210"
              className="w-full px-3 py-2 text-sm bg-white border border-ink-border rounded-xl text-ink focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/15 tabular-nums"
            />
            <p className="text-[11px] text-ink-muted mt-1 flex items-center gap-1">
              <MessageSquare className="w-3.5 h-3.5 text-accent" />
              Official appointment pass will be delivered via WhatsApp.
            </p>
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-ink-divider">
            <Button variant="ghost" size="sm" onClick={() => setStep(2)}>
              Back
            </Button>
            <Button variant="primary" onClick={handleConfirmBooking} isLoading={isSubmitting}>
              Confirm Reservation{doctor.consultation_fee != null ? ` (₹${doctor.consultation_fee})` : ''}
            </Button>
          </div>
        </div>
      )}

      {step === 4 && bookingResult && (
        <div className="text-center py-4 space-y-5">
          <div className="w-12 h-12 rounded-full bg-status-successBg text-status-successInk flex items-center justify-center mx-auto border border-status-successBorder">
            <CheckCircle2 className="w-7 h-7" />
          </div>
          <div>
            <h3 className="text-xl font-bold text-ink">Booking Confirmed!</h3>
            <p className="text-xs text-ink-muted mt-1">
              Your appointment has been recorded.
            </p>
          </div>
          <div className="bg-canvas p-4 rounded-lg border border-ink-divider text-left space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-ink-divider">
              <span className="text-xs text-ink-muted">Reference Code</span>
              <span className="text-sm tabular-nums font-bold text-accent tracking-wider">
                {bookingResult.bookingReference}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <span className="text-ink-muted block">Doctor</span>
                <span className="font-semibold text-ink">{doctor.profile.first_name} {doctor.profile.last_name}</span>
              </div>
              <div>
                <span className="text-ink-muted block">Date &amp; Time</span>
                <span className="font-semibold text-ink">{bookingResult.slot_date} at {bookingResult.start_time}</span>
              </div>
            </div>
          </div>
          <Button variant="primary" className="w-full" onClick={handleReset}>
            Done &amp; View Appointments
          </Button>
        </div>
      )}
    </Modal>
  );
};
