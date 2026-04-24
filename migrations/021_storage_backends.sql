-- Runtime-configurable storage backend routing.
-- Existing sessions default to 'r2' so reads keep working after deploy.

CREATE TABLE IF NOT EXISTS storage_settings (
    id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    active_backend TEXT NOT NULL DEFAULT 'r2',
    minio_endpoint TEXT,
    minio_region TEXT NOT NULL DEFAULT 'us-east-1',
    minio_access_key TEXT,
    minio_secret_key TEXT,
    minio_bucket TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by UUID
);

INSERT INTO storage_settings (id, active_backend)
VALUES (1, 'r2')
ON CONFLICT (id) DO NOTHING;

ALTER TABLE sessions
    ADD COLUMN IF NOT EXISTS storage_backend VARCHAR(16) NOT NULL DEFAULT 'r2';

CREATE INDEX IF NOT EXISTS idx_sessions_storage_backend ON sessions(storage_backend);
