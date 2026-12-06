ALTER TABLE replay_jobs ADD COLUMN target TEXT NOT NULL DEFAULT 'workbench'
  CHECK (target IN ('workbench','inhouse'));
