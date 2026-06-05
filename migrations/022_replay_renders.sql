-- Background-rendered HLS replay videos.
-- Renderer service (services/renderer) picks up sessions with render_state='pending'
-- and writes an HLS manifest + segments + meta.json to MinIO; dashboard plays the
-- file instead of reconstructing rrweb chunks client-side.
ALTER TABLE sessions
    ADD COLUMN IF NOT EXISTS replay_video_path TEXT,
    ADD COLUMN IF NOT EXISTS replay_meta_path  TEXT,
    ADD COLUMN IF NOT EXISTS render_state      TEXT,
    ADD COLUMN IF NOT EXISTS render_attempts   INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS render_error      TEXT,
    ADD COLUMN IF NOT EXISTS rendered_at       TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS render_claimed_at TIMESTAMPTZ;

-- Partial index — only sessions awaiting render. Worker polls this efficiently.
CREATE INDEX IF NOT EXISTS idx_sessions_render_queue
    ON sessions (render_attempts, start_time)
    WHERE render_state IN ('pending', 'rendering');
