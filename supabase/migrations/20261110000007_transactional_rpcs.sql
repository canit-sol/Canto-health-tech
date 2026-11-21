-- ============================================================================
-- MIGRATION: 20261110000007_transactional_rpcs.sql
-- DESCRIPTION: Atomic Booking with Lock, Cancellation with Slot Free, and Slot Gen
-- ============================================================================

-- 1. TRANSACTIONAL BOOKING RPC
CREATE OR REPLACE FUNCTION public.book_appointment_slot(
  p_slot_id UUID,
  p_chief_complaint TEXT,
  p_symptoms TEXT DEFAULT NULL,
  p_consultation_type VARCHAR DEFAULT 'in_person'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_slot RECORD;
  v_assignment RECORD;
  v_patient RECORD;
  v_booking_ref VARCHAR(24);
  v_appointment_id UUID;
  v_result JSONB;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: Caller is not authenticated.';
  END IF;

  SELECT p.id, pr.phone, pr.first_name, pr.last_name
  INTO v_patient
  FROM public.patients p
  JOIN public.profiles pr ON pr.id = p.id
  JOIN public.user_roles ur ON ur.user_id = p.id AND ur.role_id = 'patient'
  WHERE p.id = v_caller_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Forbidden: Authenticated user does not possess an active patient role.';
  END IF;

  -- Row lock
  SELECT s.*, bd.branch_id
  INTO v_slot
  FROM public.appointment_slots s
  JOIN public.doctor_assignments da ON da.id = s.doctor_assignment_id
  JOIN public.branch_departments bd ON bd.id = da.branch_department_id
  WHERE s.id = p_slot_id
  FOR UPDATE OF s;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not Found: The requested appointment slot does not exist.';
  END IF;

  IF v_slot.status != 'available' THEN
    RAISE EXCEPTION 'Conflict: This slot is no longer available. It may have just been booked by another patient.';
  END IF;

  -- Validate doctor assignment
  SELECT da.id, da.doctor_id, da.consultation_mode, da.is_active, da.start_date, da.end_date
  INTO v_assignment
  FROM public.doctor_assignments da
  WHERE da.id = v_slot.doctor_assignment_id;

  IF NOT FOUND OR v_assignment.is_active = FALSE THEN
    RAISE EXCEPTION 'Unprocessable: The doctor assignment for this slot is inactive.';
  END IF;

  IF CURRENT_DATE < v_assignment.start_date OR (v_assignment.end_date IS NOT NULL AND CURRENT_DATE > v_assignment.end_date) THEN
    RAISE EXCEPTION 'Unprocessable: The doctor assignment has expired or has not commenced.';
  END IF;

  -- Transition slot status
  UPDATE public.appointment_slots
  SET status = 'booked'
  WHERE id = p_slot_id;

  -- Generate reference
  v_booking_ref := 'CANTO-' || TO_CHAR(v_slot.slot_date, 'YYYY') || '-' || UPPER(SUBSTRING(MD5(gen_random_uuid()::text), 1, 6));

  -- Insert appointment record
  INSERT INTO public.appointments (
    booking_reference,
    patient_id,
    doctor_id,
    branch_id,
    slot_id,
    appointment_date,
    start_time,
    end_time,
    consultation_type,
    status,
    chief_complaint,
    symptoms,
    payment_status,
    is_demo
  ) VALUES (
    v_booking_ref,
    v_caller_id,
    v_assignment.doctor_id,
    v_slot.branch_id,
    p_slot_id,
    v_slot.slot_date,
    v_slot.start_time,
    v_slot.end_time,
    p_consultation_type,
    'confirmed',
    p_chief_complaint,
    p_symptoms,
    'pending',
    FALSE
  ) RETURNING id INTO v_appointment_id;

  -- Enqueue WhatsApp notification into outbox (Zoho CPaaS)
  IF v_patient.phone IS NOT NULL THEN
    INSERT INTO public.whatsapp_notifications (
      appointment_id,
      patient_id,
      patient_phone,
      template_id,
      template_params,
      status
    ) VALUES (
      v_appointment_id,
      v_caller_id,
      v_patient.phone,
      'canto_appointment_confirmed_v1',
      jsonb_build_object(
        'patient_name', v_patient.first_name,
        'booking_reference', v_booking_ref,
        'date', TO_CHAR(v_slot.slot_date, 'DD Mon YYYY'),
        'time', TO_CHAR(v_slot.start_time, 'HH12:MI AM')
      ),
      'queued'
    );
  END IF;

  SELECT jsonb_build_object(
    'success', TRUE,
    'appointment_id', v_appointment_id,
    'booking_reference', v_booking_ref,
    'slot_date', v_slot.slot_date,
    'start_time', v_slot.start_time,
    'end_time', v_slot.end_time,
    'status', 'confirmed'
  ) INTO v_result;

  RETURN v_result;
END;
$$;

-- 2. TRANSACTIONAL CANCELLATION RPC
CREATE OR REPLACE FUNCTION public.cancel_appointment(
  p_appointment_id UUID,
  p_cancellation_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_appt RECORD;
  v_patient RECORD;
  v_result JSONB;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: Caller is not authenticated.';
  END IF;

  SELECT a.*, b.hospital_id
  INTO v_appt
  FROM public.appointments a
  JOIN public.branches b ON b.id = a.branch_id
  WHERE a.id = p_appointment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not Found: Appointment record does not exist.';
  END IF;

  IF v_appt.status IN ('completed', 'cancelled', 'no_show') THEN
    RAISE EXCEPTION 'Bad Request: Cannot cancel an appointment with status: %', v_appt.status;
  END IF;

  -- Mark appointment cancelled
  UPDATE public.appointments
  SET status = 'cancelled',
      cancellation_reason = p_cancellation_reason,
      cancelled_at = now(),
      cancelled_by = v_caller_id,
      updated_at = now()
  WHERE id = p_appointment_id;

  -- Free slot if date is today or future
  IF v_appt.appointment_date >= CURRENT_DATE THEN
    UPDATE public.appointment_slots
    SET status = 'available'
    WHERE id = v_appt.slot_id;
  END IF;

  -- Enqueue cancellation notification
  SELECT pr.phone, pr.first_name INTO v_patient
  FROM public.patients p
  JOIN public.profiles pr ON pr.id = p.id
  WHERE p.id = v_appt.patient_id;

  IF v_patient.phone IS NOT NULL THEN
    INSERT INTO public.whatsapp_notifications (
      appointment_id,
      patient_id,
      patient_phone,
      template_id,
      template_params,
      status
    ) VALUES (
      p_appointment_id,
      v_appt.patient_id,
      v_patient.phone,
      'canto_appointment_cancelled_v1',
      jsonb_build_object(
        'patient_name', v_patient.first_name,
        'booking_reference', v_appt.booking_reference,
        'date', TO_CHAR(v_appt.appointment_date, 'DD Mon YYYY'),
        'reason', COALESCE(p_cancellation_reason, 'Schedule adjustment')
      ),
      'queued'
    );
  END IF;

  SELECT jsonb_build_object(
    'success', TRUE,
    'appointment_id', p_appointment_id,
    'status', 'cancelled',
    'slot_freed', (v_appt.appointment_date >= CURRENT_DATE)
  ) INTO v_result;

  RETURN v_result;
END;
$$;
