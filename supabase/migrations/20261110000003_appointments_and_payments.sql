-- ============================================================================
-- MIGRATION: 20261110000003_appointments_and_payments.sql
-- DESCRIPTION: Master Appointments with Partial Unique Index & Payments Schema
-- ============================================================================

-- 1. APPOINTMENTS
CREATE TABLE IF NOT EXISTS public.appointments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_reference VARCHAR(24) NOT NULL UNIQUE,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
    doctor_id UUID NOT NULL REFERENCES public.doctors(id) ON DELETE RESTRICT,
    branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE RESTRICT,
    slot_id UUID NOT NULL REFERENCES public.appointment_slots(id) ON DELETE RESTRICT,
    appointment_date DATE NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    consultation_type VARCHAR(20) NOT NULL CHECK (consultation_type IN ('in_person', 'video')),
    status VARCHAR(20) NOT NULL DEFAULT 'confirmed' CHECK (status IN ('requested', 'confirmed', 'in_consultation', 'completed', 'cancelled', 'no_show')),
    chief_complaint VARCHAR(255) NOT NULL,
    symptoms TEXT,
    cancellation_reason TEXT,
    cancelled_at TIMESTAMPTZ,
    cancelled_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    payment_status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid', 'refunded', 'exempt')),
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Crucial Partial Unique Index: Prevents multiple active appointments on the same slot,
-- while allowing rebooking of cancelled slots while preserving history.
CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_active_slot 
ON public.appointments(slot_id) 
WHERE status IN ('requested', 'confirmed', 'in_consultation', 'completed');

CREATE INDEX IF NOT EXISTS idx_appt_doctor_queue ON public.appointments(doctor_id, appointment_date, status);
CREATE INDEX IF NOT EXISTS idx_appt_patient_history ON public.appointments(patient_id, appointment_date DESC);

-- 2. PAYMENTS
CREATE TABLE IF NOT EXISTS public.payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    appointment_id UUID NOT NULL REFERENCES public.appointments(id) ON DELETE RESTRICT,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
    hospital_id UUID NOT NULL REFERENCES public.hospitals(id) ON DELETE RESTRICT,
    currency VARCHAR(3) NOT NULL DEFAULT 'INR',
    amount NUMERIC(10,2) NOT NULL CHECK (amount >= 0),
    tax_amount NUMERIC(10,2) NOT NULL DEFAULT 0.00 CHECK (tax_amount >= 0),
    total_amount NUMERIC(10,2) NOT NULL CHECK (total_amount >= 0),
    gateway_provider VARCHAR(30) NOT NULL CHECK (gateway_provider IN ('stripe', 'razorpay', 'cash_pos')),
    gateway_order_id VARCHAR(100) UNIQUE,
    gateway_payment_id VARCHAR(100) UNIQUE,
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'authorized', 'captured', 'failed', 'refunded')),
    refund_amount NUMERIC(10,2) NOT NULL DEFAULT 0.00,
    paid_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
