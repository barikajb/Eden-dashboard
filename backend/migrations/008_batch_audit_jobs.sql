-- 008_batch_audit_jobs.sql
-- Bulk AI website audits for a saved batch, run in the background and polled by the dashboard.
-- search_batches.id is a UUID, so batch_id is too.

CREATE TABLE batch_audit_jobs (
    id               SERIAL PRIMARY KEY,
    batch_id         UUID NOT NULL REFERENCES search_batches (id) ON DELETE CASCADE,
    status           VARCHAR(20) NOT NULL DEFAULT 'running'
                     CHECK (status IN ('running', 'completed', 'failed')),
    total_count      INT NOT NULL,
    completed_count  INT NOT NULL DEFAULT 0,
    failed_count     INT NOT NULL DEFAULT 0,
    force            BOOLEAN NOT NULL DEFAULT false,      -- re-audit leads that already have an audit
    last_error       TEXT,                                -- latest per-business failure, for troubleshooting
    started_by       UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at      TIMESTAMPTZ
);

CREATE INDEX idx_batch_audit_jobs_batch ON batch_audit_jobs (batch_id, created_at DESC);
-- at most one running job per batch (a second click joins the running one)
CREATE UNIQUE INDEX uq_batch_audit_jobs_running ON batch_audit_jobs (batch_id) WHERE status = 'running';
