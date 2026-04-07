-- Store performance metrics (Core Web Vitals) per session
CREATE TABLE IF NOT EXISTS performance_metrics (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    lcp REAL,           -- Largest Contentful Paint (ms)
    fid REAL,           -- First Input Delay (ms)
    cls REAL,           -- Cumulative Layout Shift
    fcp REAL,           -- First Contentful Paint (ms)
    ttfb REAL,          -- Time to First Byte (ms)
    dom_load REAL,      -- DOM Content Loaded (ms)
    window_load REAL,   -- Window Load (ms)
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_perf_project ON performance_metrics(project_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_perf_session ON performance_metrics(session_id);

-- Store scroll depth milestones
CREATE TABLE IF NOT EXISTS scroll_depth (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    depth_25 BOOLEAN DEFAULT FALSE,
    depth_50 BOOLEAN DEFAULT FALSE,
    depth_75 BOOLEAN DEFAULT FALSE,
    depth_100 BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_scroll_project ON scroll_depth(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_scroll_session ON scroll_depth(session_id);

-- Store rage clicks for frustration analysis
CREATE TABLE IF NOT EXISTS rage_clicks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    x INTEGER NOT NULL,
    y INTEGER NOT NULL,
    clicks INTEGER NOT NULL,
    target TEXT,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rage_project ON rage_clicks(project_id, timestamp DESC);

-- Store click heatmap data (aggregated from mouse_click_detail events)
CREATE TABLE IF NOT EXISTS click_heatmap (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    x INTEGER NOT NULL,
    y INTEGER NOT NULL,
    viewport_width INTEGER,
    viewport_height INTEGER,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_clicks_project_url ON click_heatmap(project_id, url, timestamp DESC);

-- Store page views for journey tracking
CREATE TABLE IF NOT EXISTS page_views (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    title TEXT,
    referrer TEXT,
    duration_ms INTEGER,
    sequence INTEGER NOT NULL DEFAULT 0,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pageviews_project ON page_views(project_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_pageviews_session ON page_views(session_id, sequence);
