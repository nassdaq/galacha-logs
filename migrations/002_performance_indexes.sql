-- Composite index for session lookup (the hot path in event ingestion)
-- Covers: WHERE project_id = $1 AND visitor_id = $2 AND start_time > $3
CREATE INDEX IF NOT EXISTS idx_sessions_project_visitor_time
    ON sessions(project_id, visitor_id, start_time DESC);

-- Composite index for segment lookup
-- Covers: WHERE session_id = $1 AND sequence_num = $2
-- (already has UNIQUE constraint which creates an index, but explicit for clarity)
