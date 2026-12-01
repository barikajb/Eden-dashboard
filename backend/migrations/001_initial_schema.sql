-- 001_initial_schema.sql
-- Eden Dashboard: search batches, businesses, and the batch <-> business join table.

CREATE EXTENSION IF NOT EXISTS pgcrypto;  -- gen_random_uuid()

-- ---------------------------------------------------------------------------
-- search_batches: one row per Google Places pull
-- ---------------------------------------------------------------------------
CREATE TABLE search_batches (
    id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    zip_code                 TEXT,
    location_query           TEXT NOT NULL,
    industry                 TEXT NOT NULL,
    -- normalized (lower/trimmed) keys used by the 30-day smart cache
    location_key             TEXT GENERATED ALWAYS AS (lower(btrim(location_query))) STORED,
    industry_key             TEXT GENERATED ALWAYS AS (lower(btrim(industry))) STORED,
    total_operational_found  INTEGER NOT NULL DEFAULT 0,
    created_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_search_batches_cache
    ON search_batches (location_key, industry_key, created_at DESC);
CREATE INDEX idx_search_batches_created_at
    ON search_batches (created_at DESC);

-- ---------------------------------------------------------------------------
-- businesses: one row per Google place (deduplicated across all searches)
-- ---------------------------------------------------------------------------
CREATE TABLE businesses (
    place_id             TEXT PRIMARY KEY,
    name                 TEXT NOT NULL,
    business_status      TEXT NOT NULL CHECK (business_status = 'OPERATIONAL'),
    address              TEXT,
    zip_code             TEXT,
    industry             TEXT,
    phone_number         TEXT,
    website_url          TEXT,
    rating               NUMERIC(2, 1),
    review_count         INTEGER NOT NULL DEFAULT 0,

    -- generated flags
    has_phone            BOOLEAN GENERATED ALWAYS AS (
                             phone_number IS NOT NULL AND btrim(phone_number) <> ''
                         ) STORED,
    has_website          BOOLEAN GENERATED ALWAYS AS (
                             website_url IS NOT NULL AND btrim(website_url) <> ''
                         ) STORED,

    -- audit results (NULL = not audited yet)
    has_ai_chatbot       BOOLEAN,
    has_online_ordering  BOOLEAN,
    has_ssl              BOOLEAN,
    is_mobile_friendly   BOOLEAN,
    chatbot_vendor       TEXT,   -- e.g. 'Intercom', 'Tidio' (pitch context)
    ordering_provider    TEXT,   -- e.g. 'Toast', 'DoorDash' (pitch context)

    -- tracking
    audit_status         TEXT NOT NULL DEFAULT 'pending'
                         CHECK (audit_status IN ('pending', 'completed', 'skipped_no_site', 'failed')),
    audit_error          TEXT,
    last_audited_at      TIMESTAMPTZ,
    call_status          TEXT NOT NULL DEFAULT 'not_called'
                         CHECK (call_status IN ('not_called', 'no_answer', 'booked_demo', 'not_interested')),
    caller_notes         TEXT,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_businesses_zip          ON businesses (zip_code);
CREATE INDEX idx_businesses_industry     ON businesses (lower(industry));
CREATE INDEX idx_businesses_call_status  ON businesses (call_status);
CREATE INDEX idx_businesses_review_count ON businesses (review_count);
CREATE INDEX idx_businesses_audit_queue  ON businesses (created_at) WHERE audit_status = 'pending';

-- keep updated_at fresh on every UPDATE
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_businesses_updated_at
    BEFORE UPDATE ON businesses
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- batch_businesses: which businesses each search returned
-- ---------------------------------------------------------------------------
CREATE TABLE batch_businesses (
    batch_id  UUID NOT NULL REFERENCES search_batches (id) ON DELETE CASCADE,
    place_id  TEXT NOT NULL REFERENCES businesses (place_id) ON DELETE CASCADE,
    PRIMARY KEY (batch_id, place_id)
);

CREATE INDEX idx_batch_businesses_place ON batch_businesses (place_id);
