-- 004_bookings.sql
-- Meetings booked through the public Cal.com page (delivered by the Cal.com webhook).

CREATE TABLE bookings (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cal_uid         TEXT NOT NULL UNIQUE,          -- Cal.com booking uid (idempotency key)
    business_id     TEXT REFERENCES businesses (place_id) ON DELETE SET NULL,
    deal_id         UUID REFERENCES deals (id) ON DELETE SET NULL,
    status          TEXT NOT NULL DEFAULT 'booked'
                    CHECK (status IN ('booked', 'rescheduled', 'cancelled')),
    start_time      TIMESTAMPTZ NOT NULL,
    end_time        TIMESTAMPTZ,
    business_name   TEXT,
    contact_name    TEXT,
    contact_email   TEXT,
    contact_phone   TEXT,
    meet_url        TEXT,
    notes           TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_bookings_business ON bookings (business_id, start_time DESC);
CREATE INDEX idx_bookings_deal     ON bookings (deal_id, start_time);
CREATE INDEX idx_bookings_email    ON bookings (lower(contact_email));

CREATE TRIGGER trg_bookings_updated_at
    BEFORE UPDATE ON bookings
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- where a call-log entry came from: a rep ('manual') or the booking page ('cal.com')
ALTER TABLE call_logs ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';
