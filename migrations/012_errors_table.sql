-- Store JS errors for querying top errors across projects
CREATE TABLE IF NOT EXISTS errors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    message TEXT NOT NULL,
    source TEXT,
    lineno INTEGER,
    colno INTEGER,
    stack TEXT,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Index for querying top errors by project
CREATE INDEX IF NOT EXISTS idx_errors_project_timestamp ON errors(project_id, timestamp DESC);

-- Index for grouping by message
CREATE INDEX IF NOT EXISTS idx_errors_project_message ON errors(project_id, message);
