-- Per-page identity layer.
--
-- page_visits: one row per page visited per session. Computed during
-- the intelligence pipeline by segmenting the session trace between
-- Nav events. Each row captures what happened ON that specific page —
-- clicks, inputs, API calls, errors, dwell time.
--
-- page_profiles: aggregated identity per URL template per project.
-- Derived from page_visits by the discovery engine. Determines what
-- each page IS (auth, form, completion, workspace, error_prone, landing)
-- so flow detection doesn't have to guess start/end points.

CREATE TABLE IF NOT EXISTS page_visits (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id          UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    project_id          UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    template            TEXT NOT NULL,
    raw_url             TEXT,
    position            INT NOT NULL,
    is_entry            BOOLEAN NOT NULL DEFAULT FALSE,
    is_exit             BOOLEAN NOT NULL DEFAULT FALSE,
    dwell_ms            BIGINT NOT NULL DEFAULT 0,
    click_count         INT NOT NULL DEFAULT 0,
    input_count         INT NOT NULL DEFAULT 0,
    form_submit         BOOLEAN NOT NULL DEFAULT FALSE,
    scroll_count        INT NOT NULL DEFAULT 0,
    api_total           INT NOT NULL DEFAULT 0,
    api_2xx             INT NOT NULL DEFAULT 0,
    api_4xx             INT NOT NULL DEFAULT 0,
    api_5xx             INT NOT NULL DEFAULT 0,
    api_slow            INT NOT NULL DEFAULT 0,
    js_error_count      INT NOT NULL DEFAULT 0,
    rage_click_count    INT NOT NULL DEFAULT 0,
    console_error_count INT NOT NULL DEFAULT 0,
    input_fields        TEXT[] NOT NULL DEFAULT '{}',
    click_targets       TEXT[] NOT NULL DEFAULT '{}',
    api_endpoints       TEXT[] NOT NULL DEFAULT '{}',
    computed_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_page_visits_session
    ON page_visits (session_id);
CREATE INDEX IF NOT EXISTS idx_page_visits_project_template
    ON page_visits (project_id, template);

-- Aggregated page identity — one row per URL template per project.
CREATE TABLE IF NOT EXISTS page_profiles (
    project_id              UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    template                TEXT NOT NULL,
    total_visits            BIGINT NOT NULL DEFAULT 0,
    unique_sessions         BIGINT NOT NULL DEFAULT 0,
    entry_count             BIGINT NOT NULL DEFAULT 0,
    exit_count              BIGINT NOT NULL DEFAULT 0,
    exit_success_count      BIGINT NOT NULL DEFAULT 0,
    exit_failure_count      BIGINT NOT NULL DEFAULT 0,
    avg_dwell_ms            BIGINT NOT NULL DEFAULT 0,
    avg_clicks              REAL NOT NULL DEFAULT 0,
    avg_inputs              REAL NOT NULL DEFAULT 0,
    form_submit_rate        REAL NOT NULL DEFAULT 0,
    error_rate              REAL NOT NULL DEFAULT 0,
    rage_rate               REAL NOT NULL DEFAULT 0,
    api_error_rate          REAL NOT NULL DEFAULT 0,
    page_type               TEXT NOT NULL DEFAULT 'unknown',
    common_input_fields     TEXT[] NOT NULL DEFAULT '{}',
    common_api_endpoints    TEXT[] NOT NULL DEFAULT '{}',
    common_click_targets    TEXT[] NOT NULL DEFAULT '{}',
    mined_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (project_id, template)
);

CREATE INDEX IF NOT EXISTS idx_page_profiles_type
    ON page_profiles (project_id, page_type);
