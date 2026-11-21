-- Migration 003: Add doctor registration, qualifications detail, and social media fields
-- Safe, idempotent additions of nullable columns and default false flags

ALTER TABLE doctors ADD COLUMN registration_number TEXT;
ALTER TABLE doctors ADD COLUMN registration_council TEXT;
ALTER TABLE doctors ADD COLUMN registration_year INTEGER;
ALTER TABLE doctors ADD COLUMN registration_verified INTEGER NOT NULL DEFAULT 0;
ALTER TABLE doctors ADD COLUMN awards TEXT;
ALTER TABLE doctors ADD COLUMN memberships TEXT;
ALTER TABLE doctors ADD COLUMN qualifications_detail TEXT;
ALTER TABLE doctors ADD COLUMN social_links TEXT;
ALTER TABLE doctors ADD COLUMN show_social_public INTEGER NOT NULL DEFAULT 0;
