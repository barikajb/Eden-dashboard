-- 005_email_outreach.sql
-- Email outreach through the connected Gmail account: templates, send log, OAuth tokens,
-- scraped contact emails and unsubscribes.
-- Note: businesses are keyed by Google place_id (TEXT), so email_logs.business_id is TEXT.

ALTER TABLE businesses ADD COLUMN IF NOT EXISTS contact_email    TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS email_scanned_at TIMESTAMPTZ;  -- NULL = website not scanned for an email yet
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS unsubscribed_at  TIMESTAMPTZ;  -- set by the unsubscribe link; blocks sending

-- businesses that were audited before this migration get scanned for an email in the background
CREATE INDEX idx_businesses_email_scan ON businesses (created_at)
    WHERE email_scanned_at IS NULL AND audit_status = 'completed';

-- ---------------------------------------------------------------------------
CREATE TABLE email_templates (
    id          SERIAL PRIMARY KEY,
    name        VARCHAR(200) NOT NULL,
    subject     VARCHAR(300) NOT NULL,
    body_html   TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Placeholders: {{business_name}}, {{city}}, {{demo_link}} (= https://eden-xi.com/demo?biz=<business name>)
INSERT INTO email_templates (name, subject, body_html) VALUES
(
    'Starter Website ($499–$999)',
    'A website for {{business_name}}?',
    $tpl$<p>Hi {{business_name}} team,</p>
<p>I was looking for businesses in {{city}} and noticed {{business_name}} doesn't have a website yet. Most customers check online before they call or visit, so that's likely costing you business.</p>
<p>We build fast, mobile-friendly websites for local businesses, with your hours, services, photos and a click-to-call button, starting at $499. I put together a quick preview of what yours could look like:</p>
<p><a href="{{demo_link}}">See the {{business_name}} preview</a></p>
<p>Would you be open to a 15-minute call this week?</p>
<p>Best,<br>The Eden.xi team</p>$tpl$
),
(
    'AI Chatbot ($399–$750)',
    'Answering {{business_name}} customers after hours',
    $tpl$<p>Hi {{business_name}} team,</p>
<p>When people visit your website after hours or while you're busy, there's no one to answer their questions, so many of them leave and call a competitor.</p>
<p>We add an AI assistant to local business websites in {{city}}. It answers common questions about hours, pricing and services, captures leads and books appointments 24/7. Setup starts at $399, and it's trained on your business.</p>
<p><a href="{{demo_link}}">See how it would work for {{business_name}}</a></p>
<p>Worth a quick 15-minute look?</p>
<p>Best,<br>The Eden.xi team</p>$tpl$
),
(
    'Online Ordering / Booking ($500–$1,200)',
    'Online orders and bookings for {{business_name}}',
    $tpl$<p>Hi {{business_name}} team,</p>
<p>Customers in {{city}} increasingly expect to order or book online, and the big delivery apps take 15–30% of every order.</p>
<p>We set up commission-free online ordering and booking right on your own website, so customers can order pickup or book a time in a few taps and you keep the full sale. Packages run $500–$1,200.</p>
<p><a href="{{demo_link}}">See what it could look like for {{business_name}}</a></p>
<p>Open to a short call to see if it's a fit?</p>
<p>Best,<br>The Eden.xi team</p>$tpl$
),
(
    'Cold Call Follow-Up',
    'Following up on my call with {{business_name}}',
    $tpl$<p>Hi {{business_name}} team,</p>
<p>Thanks for taking my call earlier. As promised, here's the preview we put together for {{business_name}}:</p>
<p><a href="{{demo_link}}">View your preview</a></p>
<p>It shows how a better website, an AI chat assistant and online ordering or booking could bring in more customers from {{city}}. You can book a time on that page whenever suits you, or just reply to this email.</p>
<p>Best,<br>The Eden.xi team</p>$tpl$
);

-- ---------------------------------------------------------------------------
CREATE TABLE email_logs (
    id                SERIAL PRIMARY KEY,
    business_id       TEXT REFERENCES businesses (place_id) ON DELETE CASCADE,
    sent_by           UUID REFERENCES users (id) ON DELETE SET NULL,   -- the dashboard user who clicked Send
    rep_email         VARCHAR(320) NOT NULL,                           -- the connected mailbox it went out from
    template_id       INT REFERENCES email_templates (id) ON DELETE SET NULL,
    recipient_email   VARCHAR(320) NOT NULL,
    subject           VARCHAR(300) NOT NULL,
    status            VARCHAR(20) NOT NULL DEFAULT 'sent'
                      CHECK (status IN ('queued', 'sent', 'replied', 'bounced')),
    gmail_message_id  VARCHAR(100),
    gmail_thread_id   VARCHAR(100),
    sent_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    replied_at        TIMESTAMPTZ
);

CREATE INDEX idx_email_logs_business ON email_logs (business_id, sent_at DESC);
CREATE INDEX idx_email_logs_sent     ON email_logs (sent_at) WHERE status = 'sent';

-- ---------------------------------------------------------------------------
-- OAuth tokens for the connected Gmail account (encrypted by the API before storing).
-- The most recently connected row is the active sender.
CREATE TABLE gmail_tokens (
    email          VARCHAR(320) PRIMARY KEY,
    access_token   TEXT,
    refresh_token  TEXT NOT NULL,
    token_expiry   TIMESTAMPTZ,
    connected_by   UUID REFERENCES users (id) ON DELETE SET NULL,
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
