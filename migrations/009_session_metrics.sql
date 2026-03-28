-- Track error count, first interaction time, and network transfer per session
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS error_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS first_interaction_at TIMESTAMPTZ;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS total_transfer_bytes BIGINT NOT NULL DEFAULT 0;
