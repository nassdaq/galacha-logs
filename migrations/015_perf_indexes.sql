-- Perf indexes for admin panel + session queries.

-- users: display_name trigram for ILIKE search in admin user search
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_users_display_name_trgm
    ON users USING gin (display_name gin_trgm_ops)
    WHERE display_name IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_users_email_trgm
    ON users USING gin (email gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_users_created_at_desc
    ON users (created_at DESC);

-- session_credits: user_id lookup (get_or_create, join in admin)
CREATE INDEX IF NOT EXISTS idx_session_credits_user_id
    ON session_credits (user_id);

-- sessions: visitor_id legacy fallback + recent-visitor dedup
CREATE INDEX IF NOT EXISTS idx_sessions_visitor_id
    ON sessions (visitor_id);

-- sessions: project_id + start_time for list + analytics
CREATE INDEX IF NOT EXISTS idx_sessions_project_start
    ON sessions (project_id, start_time DESC);

-- sessions: created_at for daily analytics / admin dashboard
CREATE INDEX IF NOT EXISTS idx_sessions_created_at
    ON sessions (created_at DESC);

-- sessions: partial index for "visible" sessions (matches dashboard filter)
-- This speeds up list_for_project and the credit dedup visibility check.
CREATE INDEX IF NOT EXISTS idx_sessions_visible
    ON sessions (project_id, start_time DESC)
    WHERE metadata->>'userAgent' IS NOT NULL OR metadata->>'platform' IS NOT NULL;

-- sessions: index on metadata->>'country' for geo breakdown
CREATE INDEX IF NOT EXISTS idx_sessions_country
    ON sessions ((metadata->>'country'))
    WHERE metadata->>'country' IS NOT NULL;

-- projects: user_id for joins
CREATE INDEX IF NOT EXISTS idx_projects_user_id
    ON projects (user_id);
