-- 011_industry_audit_small_business.sql
-- Industry-specific audit checks, and keeping chains / big businesses out of the lead list.

ALTER TABLE businesses ADD COLUMN IF NOT EXISTS audit_industry        VARCHAR(60); -- category the checks were picked for
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS audit_checks          JSONB;       -- [{key, label, missing_label, present, provider}]
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS google_primary_type   TEXT;        -- Google's primaryType, e.g. 'department_store'
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS is_large_business     BOOLEAN;     -- NULL = not checked yet
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS large_business_reason TEXT;
