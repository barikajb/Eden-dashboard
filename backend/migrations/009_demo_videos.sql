-- 009_demo_videos.sql
-- Personalized demo site + narrated walkthrough video per lead.
-- The dashboard queues a job here; a GitHub Actions worker claims it, builds the site and the MP4,
-- uploads both to Cloudflare R2 and reports back the public URLs.

CREATE TABLE demo_jobs (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id   TEXT NOT NULL REFERENCES businesses (place_id) ON DELETE CASCADE,
    slug          TEXT NOT NULL UNIQUE,
    highlights    TEXT[] NOT NULL DEFAULT '{}',          -- chatbot / booking / ordering
    status        VARCHAR(20) NOT NULL DEFAULT 'queued'
                  CHECK (status IN ('queued', 'generating_site', 'recording', 'rendering', 'completed', 'failed')),
    error         TEXT,
    demo_url      TEXT,
    video_url     TEXT,
    watch_url     TEXT,                                    -- small page with the video + booking button
    poster_url    TEXT,
    requested_by  UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    started_at    TIMESTAMPTZ,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at   TIMESTAMPTZ
);

CREATE INDEX idx_demo_jobs_business ON demo_jobs (business_id, created_at DESC);
CREATE INDEX idx_demo_jobs_queue ON demo_jobs (created_at) WHERE status = 'queued';
-- one unfinished job per business (a second click joins it)
CREATE UNIQUE INDEX uq_demo_jobs_active ON demo_jobs (business_id)
    WHERE status NOT IN ('completed', 'failed');

-- latest finished demo, used by email templates ({{demo_link}}, {{demo_video_link}})
ALTER TABLE businesses
    ADD COLUMN demo_site_url  TEXT,
    ADD COLUMN demo_video_url TEXT;
