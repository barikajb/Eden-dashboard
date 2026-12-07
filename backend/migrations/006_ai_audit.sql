-- 006_ai_audit.sql
-- Industry-adaptive AI website audit, and Google's business type for each lead.

ALTER TABLE businesses ADD COLUMN IF NOT EXISTS industry_category     VARCHAR(60);   -- e.g. 'Home Services', set by the AI audit
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS ai_audit_summary      TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS recommended_solutions JSONB;         -- [{solution, reason, estimated_value}]
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS audit_updated_at      TIMESTAMPTZ;   -- when the AI audit last ran
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS google_type           TEXT;          -- Google's primaryTypeDisplayName, e.g. 'Dentist'
