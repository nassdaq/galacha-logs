-- Track storage size per session (replaces segment-based tracking)
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS storage_bytes BIGINT NOT NULL DEFAULT 0;

-- Backfill from existing session_segments data
UPDATE sessions s SET storage_bytes = sub.total_bytes
FROM (
    SELECT session_id, COALESCE(SUM(compressed_size), 0) AS total_bytes
    FROM session_segments
    GROUP BY session_id
) sub
WHERE s.id = sub.session_id AND s.storage_bytes = 0;
