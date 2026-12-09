import React, { useState } from 'react';
import { Calendar, Clock, MapPin, Video, AlertCircle, XCircle, FileText, CheckCircle2 } from 'lucide-react';
import { Appointment } from '../../types/database';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { useToast } from '../common/Toast';

interface AppointmentHistoryProps {
  appointments: Appointment[];
  onBookNew: () => void;
}

export const AppointmentHistory: React.FC<AppointmentHistoryProps> = ({
  appointments,
  onBookNew,
}) => {
  const { showToast } = useToast();
  const [selectedApptForCancel, setSelectedApptForCancel] = useState<Appointment | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);
  const [viewPassAppt, setViewPassAppt] = useState<Appointment | null>(null);

  const handleConfirmCancel = async () => {
    if (!selectedApptForCancel) return;
    try {
      setIsCancelling(true);
      const res = await fetch(
        apiUrl(`/api/appointments/${encodeURIComponent(selectedApptForCancel.id)}/cancel`),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason: cancelReason.trim() }),
        }
      );
      if (!res.ok) {
        throw await extractApiError(res, 'Unable to cancel appointment.');
      }
      const data = await res.json().catch(() => ({}));
      showToast({
        type: 'success',
        title: 'Appointment Cancelled',
        message: data.slot_freed
          ? 'Appointment cancelled and the consultation slot has been released back to available.'
          : 'Appointment marked as cancelled in history.',
      });
      setSelectedApptForCancel(null);
      setCancelReason('');
    } catch (err: any) {
      showToast({ type: 'error', title: 'Cancellation Failed', message: err.message || 'Unable to cancel appointment.' });
    } finally {
      setIsCancelling(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-10">
      <div className="flex flex-col sm:flex-row items-start sm:items-end justify-between mb-8 pb-4 border-b border-ink-divider">
        <div>
          <h1 className="text-3xl font-bold text-ink tracking-tight">Your Care Records & History</h1>
          <p className="text-sm text-ink-muted mt-1">
            Active consultation passes, digital queue status, and past visit summaries.
          </p>
        </div>
        <Button variant="primary" size="md" onClick={onBookNew} className="mt-4 sm:mt-0">
          Book New Consultation
        </Button>
      </div>

      {appointments.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-lg border border-ink-divider p-8">
          <Calendar className="w-10 h-10 text-ink-muted mx-auto mb-3" />
          <h3 className="text-base font-bold text-ink">No appointments scheduled</h3>
          <p className="text-xs text-ink-muted mt-1 max-w-sm mx-auto">
            You don't have any booked appointments yet. Explore verified doctors to reserve a consultation slot.
          </p>
          <Button variant="primary" size="sm" onClick={onBookNew} className="mt-4">
            Find Specialists
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {appointments.map((appt) => {
            const isCancellable = ['requested', 'booked'].includes(appt.status);
            return (
              <div
                key={appt.id}
                className="bg-white p-5 rounded-lg border border-ink-divider shadow-subtle hover:border-ink-divider transition-all flex flex-col md:flex-row items-start md:items-center justify-between gap-5"
              >
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 rounded-full bg-accent-soft text-accent flex items-center justify-center font-bold text-sm shrink-0 border border-accent">
                    {appt.doctor?.profile.first_name[4] || 'Dr'}
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center gap-2.5">
                      <h3 className="text-base font-bold text-ink">
                        {appt.doctor?.profile.first_name} {appt.doctor?.profile.last_name}
                      </h3>
                      <Badge variant={appt.status === 'booked' ? 'booked' : appt.status === 'completed' ? 'completed' : 'cancelled'}>
                        {appt.status.toUpperCase()}
                      </Badge>
                      <span className="text-xs tabular-nums font-medium text-ink-muted">
                        {appt.booking_reference}
                      </span>
                    </div>

                    <p className="text-xs text-ink-muted font-medium">
                      {appt.doctor?.specialities[0]?.name} &bull; {appt.branch?.name}
                    </p>

                    <div className="flex flex-wrap items-center gap-4 text-xs text-ink-muted pt-1">
                      <span className="flex items-center gap-1 font-semibold text-ink">
                        <Calendar className="w-3.5 h-3.5 text-accent" />
                        {appt.appointment_date}
                      </span>
                      <span className="flex items-center gap-1 font-semibold text-ink">
                        <Clock className="w-3.5 h-3.5 text-accent" />
                        {appt.start_time} - {appt.end_time}
                      </span>
                      <span className="flex items-center gap-1 capitalize">
                        {appt.consultation_type === 'in_person' ? (
                          <>
                            <MapPin className="w-3.5 h-3.5 text-accent" /> In-Person Care Hub
                          </>
                        ) : (
                          <>
                            <Video className="w-3.5 h-3.5 text-accent" /> HD Video Call
                          </>
                        )}
                      </span>
                    </div>

                    {appt.chief_complaint && (
                      <p className="text-xs text-ink-muted pt-1">
                        <strong className="text-ink font-medium">Reason:</strong> {appt.chief_complaint}
                      </p>
                    )}

                    {appt.cancellation_reason && (
                      <p className="text-xs text-rose-600 pt-0.5">
                        <strong>Cancelled:</strong> {appt.cancellation_reason}
                      </p>
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2.5 w-full md:w-auto justify-end border-t md:border-t-0 pt-3 md:pt-0 border-ink-divider">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setViewPassAppt(appt)}
                    icon={<FileText className="w-3.5 h-3.5" />}
                  >
                    View Pass
                  </Button>

                  {isCancellable && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setSelectedApptForCancel(appt)}
                      className="text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                    >
                      Cancel
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Cancellation Confirmation Modal */}
      <Modal
        isOpen={!!selectedApptForCancel}
        onClose={() => setSelectedApptForCancel(null)}
        title="Cancel Appointment"
        subtitle="This action releases the consultation slot back to the central pool."
        maxWidth="md"
      >
        {selectedApptForCancel && (
          <div className="space-y-4">
            <div className="p-3 bg-status-warningBg rounded border border-amber-200 text-xs text-amber-800">
              <p className="font-semibold">Important:</p>
              <p className="mt-0.5">
                Cancelling will release slot <strong>{selectedApptForCancel.start_time}</strong> on <strong>{selectedApptForCancel.appointment_date}</strong>. 
                Your cancellation will be logged for clinical audit and an alert will be enqueued to Zoho WhatsApp.
              </p>
            </div>

            <div>
              <label className="text-xs font-semibold text-ink block mb-1">
                Reason for Cancellation (Required)
              </label>
              <input
                type="text"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="e.g. Schedule clash, symptom resolved, emergency..."
                className="w-full px-3 py-2 text-sm bg-white border border-ink-border rounded-xl text-ink focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/15 rounded-md"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-ink-divider">
              <Button variant="ghost" size="sm" onClick={() => setSelectedApptForCancel(null)}>
                Keep Appointment
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={handleConfirmCancel}
                isLoading={isCancelling}
                disabled={!cancelReason.trim()}
              >
                Confirm Cancellation
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Digital Appointment Pass Modal */}
      <Modal
        isOpen={!!viewPassAppt}
        onClose={() => setViewPassAppt(null)}
        title="CANTO Digital Healthcare Pass"
        subtitle="Show this pass at front desk reception for express zero-queue entry."
        maxWidth="md"
      >
        {viewPassAppt && (
          <div className="space-y-4 text-center py-2">
            <div className="p-5 rounded-lg bg-canvas border border-ink-divider text-left space-y-3 font-sans">
              <div className="flex items-center justify-between pb-3 border-b border-ink-divider">
                <div>
                  <span className="text-[11px] uppercase tracking-wider text-ink-muted block">Pass Reference</span>
                  <span className="text-base tabular-nums font-bold text-accent tracking-wide">
                    {viewPassAppt.booking_reference}
                  </span>
                </div>
                <Badge variant={viewPassAppt.status === 'booked' ? 'booked' : 'completed'}>
                  {viewPassAppt.status.toUpperCase()}
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-ink-muted block">Patient</span>
                  <span className="font-semibold text-ink">{viewPassAppt.patient?.profile.first_name} {viewPassAppt.patient?.profile.last_name}</span>
                </div>
                <div>
                  <span className="text-ink-muted block">Practitioner</span>
                  <span className="font-semibold text-ink">{viewPassAppt.doctor?.profile.first_name} {viewPassAppt.doctor?.profile.last_name}</span>
                </div>
                <div>
                  <span className="text-ink-muted block">Date & Time</span>
                  <span className="font-semibold text-ink">{viewPassAppt.appointment_date} ({viewPassAppt.start_time})</span>
                </div>
                <div>
                  <span className="text-ink-muted block">Location</span>
                  <span className="font-semibold text-ink">{viewPassAppt.branch?.name}</span>
                </div>
              </div>

              <div className="pt-2 border-t border-ink-divider text-[11px] text-ink-muted flex items-center justify-between">
                <span>Payment: <strong className="text-ink uppercase">{viewPassAppt.payment_status}</strong></span>
                <span>Type: <strong className="text-ink capitalize">{viewPassAppt.consultation_type.replace('_', ' ')}</strong></span>
              </div>
            </div>

            <Button variant="primary" className="w-full" onClick={() => setViewPassAppt(null)}>
              Close Pass
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
};
