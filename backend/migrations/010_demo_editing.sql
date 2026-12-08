-- 010_demo_editing.sql
-- Editable demos: the worker saves the demo's content (copy, menu/services, colours, font, features)
-- on the job, reps edit it (form or Claude) and re-record the video under the same URLs.

ALTER TABLE demo_jobs
    ADD COLUMN content    JSONB,
    ADD COLUMN kind       VARCHAR(10) NOT NULL DEFAULT 'new' CHECK (kind IN ('new', 'rerecord')),
    ADD COLUMN edited_at  TIMESTAMPTZ;           -- last edit published after this job's video was made

-- a re-record reuses its demo's slug so links already emailed keep working
ALTER TABLE demo_jobs DROP CONSTRAINT demo_jobs_slug_key;
CREATE INDEX idx_demo_jobs_slug ON demo_jobs (slug);
