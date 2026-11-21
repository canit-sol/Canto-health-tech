-- ============================================================================
-- MIGRATION: 20261110000002_scheduling_and_appointment_slots.sql
-- DESCRIPTION: Doctor Scheduling Rules, Exceptions, and Discrete Slots
-- ============================================================================

-- 1. SCHEDULE_RULES (Linked to doctor_assignment_id)
CREATE TABLE IF NOT EXISTS public.schedule_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_assignment_id UUID NOT NULL REFERENCES public.doctor_assignments(id) ON DELETE CASCADE,
    day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    session_type VARCHAR(20) NOT NULL CHECK (session_type IN ('morning', 'evening', 'full_day')),
    start_time TIME NOT NULL,
    end_time TIME NOT NULL CHECK (end_time > start_time),
    slot_duration_minutes SMALLINT NOT NULL DEFAULT 20 CHECK (slot_duration_minutes IN (10, 15, 20, 30, 45, 60)),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT uq_assignment_shift UNIQUE (doctor_assignment_id, day_of_week, session_type)
);

-- 2. SCHEDULE_EXCEPTIONS (Linked to doctor_assignment_id)
CREATE TABLE IF NOT EXISTS public.schedule_exceptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_assignment_id UUID NOT NULL REFERENCES public.doctor_assignments(id) ON DELETE CASCADE,
    exception_date DATE NOT NULL,
    session_type VARCHAR(20) NOT NULL CHECK (session_type IN ('morning', 'evening', 'full_day', 'custom')),
    exception_type VARCHAR(20) NOT NULL CHECK (exception_type IN ('leave', 'holiday', 'custom_hours')),
    start_time TIME,
    end_time TIME CHECK (end_time IS NULL OR end_time > start_time),
    reason VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_exception_slot UNIQUE (doctor_assignment_id, exception_date, session_type, start_time)
);

-- 3. APPOINTMENT_SLOTS (Linked to doctor_assignment_id)
CREATE TABLE IF NOT EXISTS public.appointment_slots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_assignment_id UUID NOT NULL REFERENCES public.doctor_assignments(id) ON DELETE CASCADE,
    slot_date DATE NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL CHECK (end_time > start_time),
    start_timestamp_utc TIMESTAMPTZ NOT NULL,
    end_timestamp_utc TIMESTAMPTZ NOT NULL CHECK (end_timestamp_utc > start_timestamp_utc),
    status VARCHAR(20) NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'reserved', 'booked', 'blocked')),
    reserved_until TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_assignment_slot_collision UNIQUE (doctor_assignment_id, slot_date, start_time)
);

CREATE INDEX IF NOT EXISTS idx_slots_search ON public.appointment_slots (doctor_assignment_id, slot_date, status) WHERE status = 'available';
