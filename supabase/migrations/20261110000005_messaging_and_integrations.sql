-- ============================================================================
-- MIGRATION: 20261110000005_messaging_and_integrations.sql
-- DESCRIPTION: Zoho CPaaS WhatsApp Outbox, External Mappings, and Idempotent Logs
-- ============================================================================

-- 1. WHATSAPP_NOTIFICATIONS (Zoho CPaaS Outbox Pattern)
CREATE TABLE IF NOT EXISTS public.whatsapp_notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    appointment_id UUID REFERENCES public.appointments(id) ON DELETE SET NULL,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    patient_phone VARCHAR(30) NOT NULL,
    template_id VARCHAR(100) NOT NULL,
    template_params JSONB NOT NULL DEFAULT '{}',
    zoho_message_id VARCHAR(100) UNIQUE,
    status VARCHAR(20) NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'submitted', 'sent', 'delivered', 'read', 'failed')),
    attempt_count SMALLINT NOT NULL DEFAULT 0,
    max_attempts SMALLINT NOT NULL DEFAULT 3,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_error_code VARCHAR(50),
    last_error_details TEXT,
    submitted_at TIMESTAMPTZ,
    delivered_at TIMESTAMPTZ,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wa_outbox_queue 
ON public.whatsapp_notifications (status, next_attempt_at) 
WHERE status = 'queued';

-- 2. EXTERNAL_ENTITY_MAPPINGS
CREATE TABLE IF NOT EXISTS public.external_entity_mappings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    internal_table VARCHAR(50) NOT NULL,
    internal_id UUID NOT NULL,
    external_system VARCHAR(40) NOT NULL CHECK (external_system IN ('his', 'crm', 'zoho_cpaas', 'stripe', 'razorpay')),
    external_id VARCHAR(100) NOT NULL,
    sync_status VARCHAR(20) NOT NULL DEFAULT 'synced' CHECK (sync_status IN ('synced', 'pending', 'failed', 'conflict')),
    last_synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    metadata JSONB NOT NULL DEFAULT '{}',
    CONSTRAINT uq_ext_sys_id UNIQUE (external_system, external_id),
    CONSTRAINT uq_int_ext_pair UNIQUE (internal_table, internal_id, external_system)
);

-- 3. INTEGRATION_LOGS (Idempotent Webhook & API Trace)
CREATE TABLE IF NOT EXISTS public.integration_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    system_name VARCHAR(40) NOT NULL,
    idempotency_key VARCHAR(120) UNIQUE,
    direction VARCHAR(10) NOT NULL CHECK (direction IN ('inbound', 'outbound')),
    event_type VARCHAR(80) NOT NULL,
    entity_type VARCHAR(50),
    entity_id UUID,
    payload JSONB,
    response_code INTEGER,
    response_body JSONB,
    status VARCHAR(20) NOT NULL CHECK (status IN ('success', 'failed', 'pending_retry')),
    retry_count SMALLINT NOT NULL DEFAULT 0,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. AUTH_LOGIN_LOGS (Automated 30-Day Retention)
CREATE TABLE IF NOT EXISTS public.auth_login_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    ip_address INET,
    user_agent TEXT,
    status VARCHAR(20) NOT NULL CHECK (status IN ('success', 'failed')),
    failure_reason VARCHAR(100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION purge_expired_login_logs()
RETURNS void LANGUAGE sql AS $$
  DELETE FROM public.auth_login_logs 
  WHERE created_at < NOW() - INTERVAL '30 days';
$$;
