import React, { useState, useMemo } from 'react';
import { useRouter, Link } from '../../lib/router';
import { cantoDB } from '../../lib/supabaseClient';
import { getAllDirectoryDoctors } from '../../data/directoryService';
import { InitialsTile } from '../common/InitialsTile';
import { Button } from '../common/Button';
import { useToast } from '../common/Toast';
import { AppointmentSlot } from '../../types/database';
import { 
  Calendar as CalendarIcon, Clock, MapPin, 
  CheckCircle2, ArrowLeft, ShieldCheck, MessageSquare, AlertCircle
} from 'lucide-react';

export const BookingDatePage: React.FC = () => {
  const { queryParams, navigate } = useRouter();
  const { showToast } = useToast();
  const patient = cantoDB.getPatient();

  const doctorParam = queryParams.get('doctor') || '';
  const branchParam = queryParams.get('branch') || '';

  // Find doctor in directory and real DB
  const allDirDoctors = useMemo(() => getAllDirectoryDoctors(), []);
  const allDbDoctors = useMemo(() => cantoDB.getDoctors(), []);
  const allBranches = useMemo(() => cantoDB.getBranches(), []);

  const dirDoctor = useMemo(() => {
    return (
      allDirDoctors.find(
        (d) => d.id === doctorParam || d.realDoctorId === doctorParam || d.slug === doctorParam
      ) || allDirDoctors[0]
    );
  }, [allDirDoctors, doctorParam]);

  const dbDoctor = useMemo(() => {
    if (!dirDoctor) return null;
    return allDbDoctors.find(
      (d) => d.id === dirDoctor.realDoctorId || d.id === dirDoctor.id
    ) || allDbDoctors[0];
  }, [allDbDoctors, dirDoctor]);

  // Resolve branch
  const branch = useMemo(() => {
    if (branchParam) {
      const b = allBranches.find(
        (br) =>
          br.id === branchParam ||
          br.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') === branchParam.toLowerCase() ||
          br.name.toLowerCase() === branchParam.toLowerCase()
      );
      if (b) return b;
    }
    // Fallback to first branch associated with doctor or main branch
    if (dirDoctor?.branchNames && dirDoctor.branchNames[0]) {
      const b = allBranches.find(
        (br) => br.name.toLowerCase() === dirDoctor.branchNames![0].toLowerCase()
      );
      if (b) return b;
    }
    return allBranches[0];
  }, [allBranches, branchParam, dirDoctor]);

  // Resolve dynamic fee for chosen branch
  const consultationFee = useMemo(() => {
    if (!dirDoctor) return 900;
    if (branch && dirDoctor.branchFees && dirDoctor.branchFees[branch.name]) {
      return dirDoctor.branchFees[branch.name];
    }
    return dirDoctor.fee || dbDoctor?.consultation_fee || 900;
  }, [dirDoctor, dbDoctor, branch]);

  // Date selection (next 5 days)
  const today = new Date();
  const dateOptions = useMemo(() => {
    return Array.from({ length: 5 }).map((_, i) => {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      return {
        dateStr: d.toISOString().split('T')[0],
        dayName: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : d.toLocaleDateString('en-US', { weekday: 'short' }),
        formatted: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      };
    });
  }, []);

  const [selectedDate, setSelectedDate] = useState<string>(dateOptions[0].dateStr);
  const [selectedSlot, setSelectedSlot] = useState<AppointmentSlot | null>(null);
  const [chiefComplaint, setChiefComplaint] = useState('');
  const [symptoms, setSymptoms] = useState('');
  const [phone, setPhone] = useState(patient?.profile?.phone || '+91 99001 23456');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmedBooking, setConfirmedBooking] = useState<any>(null);

  // Available slots
  const availableSlots: AppointmentSlot[] = useMemo(() => {
    if (!dbDoctor) {
      // Mock slots for demo doctor
      return [
        {
          id: 'mock-1',
          doctor_assignment_id: 'assign-mock-1',
          slot_date: selectedDate,
          start_time: '10:00:00',
          end_time: '10:30:00',
          start_timestamp_utc: `${selectedDate}T10:00:00Z`,
          end_timestamp_utc: `${selectedDate}T10:30:00Z`,
          status: 'available'
        },
        {
          id: 'mock-2',
          doctor_assignment_id: 'assign-mock-2',
          slot_date: selectedDate,
          start_time: '11:30:00',
          end_time: '12:00:00',
          start_timestamp_utc: `${selectedDate}T11:30:00Z`,
          end_timestamp_utc: `${selectedDate}T12:00:00Z`,
          status: 'available'
        },
        {
          id: 'mock-3',
          doctor_assignment_id: 'assign-mock-3',
          slot_date: selectedDate,
          start_time: '16:00:00',
          end_time: '16:30:00',
          start_timestamp_utc: `${selectedDate}T16:00:00Z`,
          end_timestamp_utc: `${selectedDate}T16:30:00Z`,
          status: 'available'
        }
      ];
    }
    const slots = cantoDB.getSlotsForDoctor(dbDoctor.id, selectedDate);
    if (slots.length > 0) return slots;

    // Fallback default slots if none in DB for this date
    return [
      {
        id: `auto-${selectedDate}-1`,
        doctor_assignment_id: `assign-${dbDoctor.id}`,
        slot_date: selectedDate,
        start_time: '10:00:00',
        end_time: '10:30:00',
        start_timestamp_utc: `${selectedDate}T10:00:00Z`,
        end_timestamp_utc: `${selectedDate}T10:30:00Z`,
        status: 'available'
      },
      {
        id: `auto-${selectedDate}-2`,
        doctor_assignment_id: `assign-${dbDoctor.id}`,
        slot_date: selectedDate,
        start_time: '11:30:00',
        end_time: '12:00:00',
        start_timestamp_utc: `${selectedDate}T11:30:00Z`,
        end_timestamp_utc: `${selectedDate}T12:00:00Z`,
        status: 'available'
      },
      {
        id: `auto-${selectedDate}-3`,
        doctor_assignment_id: `assign-${dbDoctor.id}`,
        slot_date: selectedDate,
        start_time: '16:00:00',
        end_time: '16:30:00',
        start_timestamp_utc: `${selectedDate}T16:00:00Z`,
        end_timestamp_utc: `${selectedDate}T16:30:00Z`,
        status: 'available'
      }
    ];
  }, [dbDoctor, selectedDate]);

  const morningSlots = availableSlots.filter((s) => parseInt(s.start_time.split(':')[0]) < 13);
  const eveningSlots = availableSlots.filter((s) => parseInt(s.start_time.split(':')[0]) >= 13);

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
      if (dbDoctor) {
        const res = await cantoDB.bookAppointmentSlot({
          slotId: selectedSlot.id,
          chiefComplaint,
          symptoms,
          consultationType: 'in_person'
        });
        setConfirmedBooking(res);
      } else {
        // Mock result for demo doctor
        setConfirmedBooking({
          bookingReference: 'CANTO-' + Math.floor(100000 + Math.random() * 900000),
          doctor: {
            profile: {
              first_name: dirDoctor.name.replace(/^Dr\.\s*/, '').split(' ')[0],
              last_name: dirDoctor.name.replace(/^Dr\.\s*/, '').split(' ').slice(1).join(' ')
            }
          },
          slot: selectedSlot
        });
      }

      showToast({
        type: 'success',
        title: 'Appointment Confirmed',
        message: 'Your in-person clinical consultation pass has been generated.'
      });
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Booking Error',
        message: err.message || 'Failed to complete reservation.'
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!dirDoctor) {
    return (
      <div className="min-h-screen bg-white">
        <div className="max-w-2xl mx-auto px-4 py-16 text-center">
          <h1 className="text-2xl font-bold text-[#193638]">Doctor not found</h1>
          <p className="text-sm text-[#667A7B] mt-2">
            The doctor profile for this booking link could not be located.
          </p>
          <Link
            to="/directory?type=doctors"
            className="mt-6 inline-block px-5 py-2.5 bg-[#0D817C] text-white rounded-xl text-sm font-medium hover:bg-[#0b6e6a]"
          >
            Browse Doctor Directory
          </Link>
        </div>
      </div>
    );
  }

  // Confirmation view
  if (confirmedBooking) {
    return (
      <div className="min-h-screen bg-[#F8FAFA] py-12 px-4 sm:px-6">
        <div className="max-w-lg mx-auto bg-white rounded-2xl border border-[#CCDCDA] shadow-elevated p-6 sm:p-8">
          <div className="text-center pb-6 border-b border-[#E2E8F0]">
            <div className="w-14 h-14 bg-[#E6F4F1] text-[#0D817C] rounded-full flex items-center justify-center mx-auto mb-3">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h2 className="text-2xl font-bold text-[#193638]">Appointment Confirmed</h2>
            <p className="text-sm text-[#667A7B] mt-1">Your in-person clinical pass is active</p>
            <div className="mt-3 inline-block px-3 py-1 bg-[#F0FDFA] border border-[#0D817C]/30 rounded-full text-xs font-mono font-bold text-[#0D817C]">
              Ref: {confirmedBooking.bookingReference}
            </div>
          </div>

          <div className="py-6 space-y-4 text-sm text-[#193638]">
            <div className="flex justify-between items-center py-2 border-b border-[#F1F5F9]">
              <span className="text-[#667A7B]">Consulting Doctor</span>
              <span className="font-semibold">{formattedDoctorName}</span>
            </div>
            <div className="flex justify-between items-center py-2 border-b border-[#F1F5F9]">
              <span className="text-[#667A7B]">Speciality</span>
              <span className="font-medium">{dirDoctor.speciality}</span>
            </div>
            <div className="flex justify-between items-center py-2 border-b border-[#F1F5F9]">
              <span className="text-[#667A7B]">Clinical Facility</span>
              <span className="font-medium text-right">{branch ? branch.name : dirDoctor.hospitalName}</span>
            </div>
            <div className="flex justify-between items-center py-2 border-b border-[#F1F5F9]">
              <span className="text-[#667A7B]">Date & Time</span>
              <span className="font-bold text-[#0D817C]">
                {selectedDate} at {selectedSlot?.start_time.slice(0, 5)}
              </span>
            </div>
            <div className="flex justify-between items-center py-2 border-b border-[#F1F5F9]">
              <span className="text-[#667A7B]">Consultation Fee</span>
              <span className="font-bold">₹{consultationFee}</span>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#E6F4F1] border border-[#CCDCDA] text-xs text-[#193638] flex items-start gap-3">
            <MessageSquare className="w-5 h-5 text-[#0D817C] flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-[#0D817C]">WhatsApp Notification Queued</p>
              <p className="text-[#667A7B] mt-0.5">
                Pass details and directions to {branch?.name || dirDoctor.hospitalName} have been queued to {phone}.
              </p>
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-3">
            <Link
              to={`/doctors/${dirDoctor.slug}`}
              className="w-full h-11 rounded-xl bg-[#193638] text-white text-sm font-semibold flex items-center justify-center hover:bg-[#122829] transition-colors"
            >
              Back to {formattedDoctorName}'s Profile
            </Link>
            <Link
              to="/directory?type=doctors"
              className="w-full h-11 rounded-xl border border-[#CCDCDA] text-[#193638] text-sm font-semibold flex items-center justify-center hover:bg-[#F8FAFA] transition-colors"
            >
              Browse Doctor Directory
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFA] py-8 px-4 sm:px-6">
      <div className="max-w-[760px] mx-auto">
        {/* Back Link to Doctor Profile */}
        <div className="mb-6">
          <Link
            to={`/doctors/${dirDoctor.slug}`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#193638] hover:text-[#0D817C] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D817C] rounded"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to {formattedDoctorName}'s profile
          </Link>
        </div>

        {/* Doctor Summary Banner */}
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 sm:p-6 mb-6 shadow-subtle flex flex-col sm:flex-row items-center sm:items-start gap-5">
          <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden flex-shrink-0 bg-[#E6F4F1] border border-[#CCDCDA]">
            {dirDoctor.avatar_url ? (
              <img
                src={dirDoctor.avatar_url}
                alt={formattedDoctorName}
                className="w-full h-full object-cover"
              />
            ) : (
              <InitialsTile name={formattedDoctorName} size="lg" />
            )}
          </div>
          <div className="flex-1 text-center sm:text-left">
            <h1 className="text-2xl font-bold text-[#193638]">{formattedDoctorName}</h1>
            <p className="text-sm text-[#667A7B] mt-1">
              {dirDoctor.designation || 'Consultant'}, {dirDoctor.speciality} • {dirDoctor.experience} years experience
            </p>
            <p className="text-sm text-[#667A7B] mt-1 flex items-center justify-center sm:justify-start gap-1.5">
              <MapPin className="w-4 h-4 text-[#0D817C]" />
              <span>
                {branch ? branch.name : dirDoctor.hospitalName} ({dirDoctor.hospitalName})
              </span>
            </p>
            <div className="mt-3 flex items-center justify-center sm:justify-start gap-3">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#E6F4F1] text-xs font-semibold text-[#0D817C]">
                In-person consultation
              </span>
              <span className="text-sm font-bold text-[#193638]">
                ₹{consultationFee} per consultation
              </span>
            </div>
          </div>
        </div>

        {/* Booking Form Card */}
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 sm:p-8 shadow-subtle space-y-6">
          {/* Step 1: Select Date */}
          <div>
            <label className="text-sm font-semibold text-[#193638] block mb-3 flex items-center gap-2">
              <CalendarIcon className="w-4 h-4 text-[#0D817C]" />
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
                      ? 'border-[#0D817C] bg-[#E6F4F1] text-[#0D817C] font-bold shadow-subtle'
                      : 'border-[#E2E8F0] bg-white text-[#667A7B] hover:border-[#CCDCDA]'
                  }`}
                >
                  <span className="block text-xs uppercase tracking-wider">{opt.dayName}</span>
                  <span className="block text-sm font-semibold mt-0.5">{opt.formatted}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Step 2: Select Slot */}
          <div>
            <label className="text-sm font-semibold text-[#193638] block mb-3 flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#0D817C]" />
              Available In-Person Slots
            </label>

            {/* Morning */}
            {morningSlots.length > 0 && (
              <div className="mb-4">
                <span className="text-xs uppercase font-semibold text-[#667A7B] tracking-wider block mb-2">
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
                            ? 'border-[#0D817C] bg-[#0D817C] text-white shadow-subtle'
                            : 'border-[#CCDCDA] bg-white text-[#193638] hover:border-[#0D817C]'
                        }`}
                      >
                        {slot.start_time.slice(0, 5)} - {slot.end_time.slice(0, 5)}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Evening */}
            {eveningSlots.length > 0 && (
              <div>
                <span className="text-xs uppercase font-semibold text-[#667A7B] tracking-wider block mb-2">
                  Afternoon & Evening Slots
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
                            ? 'border-[#0D817C] bg-[#0D817C] text-white shadow-subtle'
                            : 'border-[#CCDCDA] bg-white text-[#193638] hover:border-[#0D817C]'
                        }`}
                      >
                        {slot.start_time.slice(0, 5)} - {slot.end_time.slice(0, 5)}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {availableSlots.length === 0 && (
              <p className="text-sm text-[#667A7B] py-4 text-center">
                No slots open for this date. Please pick another day.
              </p>
            )}
          </div>

          {/* Step 3: Patient Details */}
          <div className="space-y-4 pt-4 border-t border-[#E2E8F0]">
            <div>
              <label className="text-sm font-semibold text-[#193638] block mb-1">
                Reason for Visit / Chief Complaint <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={chiefComplaint}
                onChange={(e) => setChiefComplaint(e.target.value)}
                placeholder="e.g. Chronic back pain, skin rash checkup, routine health review"
                className="w-full h-11 px-3.5 rounded-xl border border-[#CCDCDA] text-sm text-[#193638] focus:outline-none focus:ring-2 focus:ring-[#0D817C]"
              />
            </div>

            <div>
              <label className="text-sm font-semibold text-[#193638] block mb-1">
                Symptoms or Clinical Context <span className="text-xs font-normal text-[#667A7B]">(optional)</span>
              </label>
              <textarea
                value={symptoms}
                onChange={(e) => setSymptoms(e.target.value)}
                rows={2}
                placeholder="Describe any onset, current medications, or notes for Dr."
                className="w-full p-3 rounded-xl border border-[#CCDCDA] text-sm text-[#193638] focus:outline-none focus:ring-2 focus:ring-[#0D817C]"
              />
            </div>

            <div>
              <label className="text-sm font-semibold text-[#193638] block mb-1">
                WhatsApp Notification Phone <span className="text-red-500">*</span>
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 99001 23456"
                className="w-full h-11 px-3.5 rounded-xl border border-[#CCDCDA] text-sm text-[#193638] focus:outline-none focus:ring-2 focus:ring-[#0D817C]"
              />
              <p className="text-xs text-[#667A7B] mt-1">
                Appointment confirmation and entrance QR code will be dispatched here.
              </p>
            </div>
          </div>

          {/* Step 4: Submit Button */}
          <div className="pt-2">
            <button
              type="button"
              disabled={isSubmitting || !selectedSlot}
              onClick={handleConfirm}
              className={`w-full h-12 rounded-xl text-[15px] font-semibold text-white transition-all flex items-center justify-center ${
                !selectedSlot || isSubmitting
                  ? 'bg-[#193638]/50 cursor-not-allowed'
                  : 'bg-[#193638] hover:bg-[#122829] shadow-subtle'
              }`}
            >
              {isSubmitting ? 'Confirming Appointment...' : `Confirm In-Person Visit • ₹${consultationFee}`}
            </button>
            <p className="text-xs text-center text-[#667A7B] mt-2">
              Free cancellation up to 2 hours prior to scheduled consultation.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
