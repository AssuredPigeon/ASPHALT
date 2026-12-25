-- Migration: 001_password_reset_jti.sql
-- Purpose: Persistently bind temporary password recovery authorization tokens (jti)
--          and capped token expiration timestamps to verified password_resets rows.
-- Safety: Non-destructive, idempotent column/index additions only.
--         Assumes no unverified primary-key or foreign-key constraints on password_resets.
-- Note: Not executed automatically against remote Supabase; run against target PostgreSQL
--       instance before deploying auth recovery endpoints.

ALTER TABLE IF EXISTS password_resets
  ADD COLUMN IF NOT EXISTS reset_jti VARCHAR(64),
  ADD COLUMN IF NOT EXISTS reset_token_expires_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_password_resets_user_active_jti
  ON password_resets (id_usuario, reset_jti)
  WHERE used = FALSE;
