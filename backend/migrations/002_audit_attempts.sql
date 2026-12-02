-- Count audit starts so a site that crashes the server (e.g. Chromium OOM) is
-- marked failed instead of being retried on every restart.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS audit_attempts INTEGER NOT NULL DEFAULT 0;
