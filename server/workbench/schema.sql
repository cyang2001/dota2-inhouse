CREATE TABLE IF NOT EXISTS replay_jobs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  upload_token TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('uploading','queued','parsing','complete','failed')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  lease_until INTEGER,
  lease_token TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  report TEXT CHECK (report IS NULL OR json_valid(report))
);
CREATE INDEX IF NOT EXISTS replay_jobs_queue ON replay_jobs(status, created_at);
CREATE INDEX IF NOT EXISTS replay_jobs_expiry ON replay_jobs(expires_at);
