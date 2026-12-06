-- 003_crm.sql
-- CRM layer: users (admins and reps), deals (the Kanban pipeline) and call logs.
-- businesses is keyed by place_id (TEXT), so business_id columns reference that.

-- ---------------------------------------------------------------------------
-- users
-- ---------------------------------------------------------------------------
CREATE TABLE users (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name                TEXT NOT NULL,
    email               TEXT NOT NULL,
    -- NULL = cannot sign in with a password (the built-in access-key owner)
    password_hash       TEXT,
    role                TEXT NOT NULL DEFAULT 'rep' CHECK (role IN ('admin', 'rep')),
    google_calendar_id  TEXT,
    is_active           BOOLEAN NOT NULL DEFAULT true,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX users_email_key ON users (lower(email));

-- ---------------------------------------------------------------------------
-- deals: one card on the pipeline board
-- Splits of amount_collected: 25% rep / 45% engineering / 30% business.
-- business_split takes the rounding remainder so the three always add up exactly.
-- ---------------------------------------------------------------------------
CREATE TABLE deals (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id        TEXT NOT NULL REFERENCES businesses (place_id) ON DELETE CASCADE,
    assigned_rep_id    UUID REFERENCES users (id) ON DELETE SET NULL,
    stage              TEXT NOT NULL DEFAULT 'Cold'
                       CHECK (stage IN ('Cold', 'Demo Sent', 'Meeting Booked', 'Closed Won', 'Lost')),
    package_name       TEXT,
    deal_value         NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (deal_value >= 0),
    amount_collected   NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (amount_collected >= 0),
    rep_commission     NUMERIC(12, 2) GENERATED ALWAYS AS (round(amount_collected * 0.25, 2)) STORED,
    engineering_split  NUMERIC(12, 2) GENERATED ALWAYS AS (round(amount_collected * 0.45, 2)) STORED,
    business_split     NUMERIC(12, 2) GENERATED ALWAYS AS (
                           amount_collected - round(amount_collected * 0.25, 2) - round(amount_collected * 0.45, 2)
                       ) STORED,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_deals_business ON deals (business_id);
CREATE INDEX idx_deals_rep      ON deals (assigned_rep_id);
CREATE INDEX idx_deals_stage    ON deals (stage);
-- a business can only be in the open part of the pipeline once
CREATE UNIQUE INDEX uq_deals_open_business ON deals (business_id)
    WHERE stage IN ('Cold', 'Demo Sent', 'Meeting Booked');

CREATE TRIGGER trg_deals_updated_at
    BEFORE UPDATE ON deals
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- call_logs
-- ---------------------------------------------------------------------------
CREATE TABLE call_logs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id     TEXT NOT NULL REFERENCES businesses (place_id) ON DELETE CASCADE,
    rep_id          UUID REFERENCES users (id) ON DELETE SET NULL,
    outcome         TEXT NOT NULL
                    CHECK (outcome IN ('No Answer', 'Gatekeeper', 'Demo Sent', 'Meeting Booked', 'Not Interested')),
    notes           TEXT,
    next_follow_up  TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_call_logs_business ON call_logs (business_id, created_at DESC);
CREATE INDEX idx_call_logs_rep      ON call_logs (rep_id);
