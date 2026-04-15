-- Intelligence pipeline schema.
--
-- Four tables + two columns on sessions. Everything derived from existing
-- event/session data; no SDK changes required.
--
--   project_intent_configs  — per-project customer-defined classification
--   session_features        — pure behavioral feature vector per session
--   session_understandings  — classifier output: intent/outcome/narrative/bucket
--   session_buckets         — per-project aggregate per bucket_fingerprint
--                             (caches LLM narrative/hypothesis/fix once per bucket)
--   sessions.understanding_status   — pipeline state: null | pending | done | failed
--   sessions.understanding_at       — last pipeline run timestamp

-- ─────────────────────────────────────────────────────────────────────
-- Per-project intent configuration (strictly optional)
-- ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS project_intent_configs (
    project_id            UUID PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    rules                 JSONB NOT NULL DEFAULT '[]'::jsonb,
    success_url_patterns  JSONB NOT NULL DEFAULT '[]'::jsonb,
    error_url_patterns    JSONB NOT NULL DEFAULT '[]'::jsonb,
    default_weight        REAL NOT NULL DEFAULT 0.0,
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─────────────────────────────────────────────────────────────────────
-- Session features — one row per session, computed once
-- ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS session_features (
    session_id                 UUID PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
    project_id                 UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,

    -- lifecycle
    duration_ms                BIGINT NOT NULL DEFAULT 0,
    active_duration_ms         BIGINT NOT NULL DEFAULT 0,
    idle_gap_count             INT NOT NULL DEFAULT 0,
    max_idle_ms                BIGINT NOT NULL DEFAULT 0,
    first_interaction_ms       BIGINT,
    time_to_first_api_ms       BIGINT,

    -- journey
    pageview_count             INT NOT NULL DEFAULT 0,
    unique_urls                INT NOT NULL DEFAULT 0,
    url_path                   TEXT[] NOT NULL DEFAULT '{}',
    entry_url                  TEXT,
    exit_url                   TEXT,
    path_templates             TEXT[] NOT NULL DEFAULT '{}',

    -- interaction
    click_count                INT NOT NULL DEFAULT 0,
    input_count                INT NOT NULL DEFAULT 0,
    scroll_count               INT NOT NULL DEFAULT 0,
    rage_click_count           INT NOT NULL DEFAULT 0,
    visibility_hidden_count    INT NOT NULL DEFAULT 0,
    click_targets              TEXT[] NOT NULL DEFAULT '{}',

    -- network
    api_total                  INT NOT NULL DEFAULT 0,
    api_2xx                    INT NOT NULL DEFAULT 0,
    api_4xx                    INT NOT NULL DEFAULT 0,
    api_5xx                    INT NOT NULL DEFAULT 0,
    api_unknown                INT NOT NULL DEFAULT 0,
    api_slow_count             INT NOT NULL DEFAULT 0,
    api_error_count            INT NOT NULL DEFAULT 0,
    api_error_urls             TEXT[] NOT NULL DEFAULT '{}',
    api_slow_urls              TEXT[] NOT NULL DEFAULT '{}',
    unique_api_paths           INT NOT NULL DEFAULT 0,
    duplicate_api_burst_count  INT NOT NULL DEFAULT 0,
    top_duplicate_paths        JSONB NOT NULL DEFAULT '[]'::jsonb,
    avg_api_dur_ms             BIGINT,
    max_api_dur_ms             BIGINT,

    -- errors + warnings
    js_error_count             INT NOT NULL DEFAULT 0,
    console_error_count        INT NOT NULL DEFAULT 0,
    console_warn_count         INT NOT NULL DEFAULT 0,

    -- context
    device_class               TEXT NOT NULL DEFAULT 'unknown',
    connection_type            TEXT,
    timezone                   TEXT,
    country                    TEXT,
    language                   TEXT,

    -- derived behavior signals (domain-agnostic)
    network_quality            TEXT NOT NULL DEFAULT 'unknown',
    has_form_interaction       BOOLEAN NOT NULL DEFAULT FALSE,
    has_form_submit            BOOLEAN NOT NULL DEFAULT FALSE,
    has_multi_step_flow        BOOLEAN NOT NULL DEFAULT FALSE,
    ended_with_server_error    BOOLEAN NOT NULL DEFAULT FALSE,
    ended_with_client_error    BOOLEAN NOT NULL DEFAULT FALSE,
    ended_with_js_error        BOOLEAN NOT NULL DEFAULT FALSE,
    ended_with_rage            BOOLEAN NOT NULL DEFAULT FALSE,

    -- lifecycle
    computed_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    extractor_version          INT NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_session_features_project_computed
    ON session_features (project_id, computed_at DESC);

CREATE INDEX IF NOT EXISTS idx_session_features_project_duration
    ON session_features (project_id, duration_ms DESC);

CREATE INDEX IF NOT EXISTS idx_session_features_project_friction
    ON session_features (project_id, rage_click_count DESC, api_5xx DESC);

-- ─────────────────────────────────────────────────────────────────────
-- Session understandings — classifier output
-- ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS session_understandings (
    session_id          UUID PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
    project_id          UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,

    intent_label        TEXT NOT NULL,
    intent_kind         TEXT NOT NULL,         -- configured | generic | unknown
    outcome             TEXT NOT NULL,         -- success | dropoff | technical_failure | rage_abandon | bounce | in_progress
    journey_stage       TEXT NOT NULL,         -- landed | explored | engaged | converted | abandoned

    friction_tags       TEXT[] NOT NULL DEFAULT '{}',
    value_score         REAL NOT NULL DEFAULT 0.0,
    friction_score      REAL NOT NULL DEFAULT 0.0,

    bucket_fingerprint  TEXT NOT NULL,
    bucket_label        TEXT NOT NULL,

    narrative           TEXT NOT NULL,
    matched_rules       TEXT[] NOT NULL DEFAULT '{}',

    computed_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    classifier_version  INT NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_session_understandings_project_bucket
    ON session_understandings (project_id, bucket_fingerprint);

CREATE INDEX IF NOT EXISTS idx_session_understandings_project_intent_outcome
    ON session_understandings (project_id, intent_label, outcome);

CREATE INDEX IF NOT EXISTS idx_session_understandings_project_value
    ON session_understandings (project_id, value_score DESC);

CREATE INDEX IF NOT EXISTS idx_session_understandings_project_friction
    ON session_understandings (project_id, friction_score DESC);

CREATE INDEX IF NOT EXISTS idx_session_understandings_project_outcome
    ON session_understandings (project_id, outcome);

-- ─────────────────────────────────────────────────────────────────────
-- Session buckets — per-project aggregate per fingerprint.
-- Caches LLM-generated narrative/hypothesis/fix so the LLM is called
-- at most once per bucket across millions of sessions.
-- ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS session_buckets (
    project_id                UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    bucket_fingerprint        TEXT NOT NULL,

    intent_label              TEXT NOT NULL,
    outcome                   TEXT NOT NULL,
    device_class              TEXT NOT NULL,
    network_quality           TEXT NOT NULL,
    bucket_label              TEXT NOT NULL,

    sample_size               BIGINT NOT NULL DEFAULT 0,
    representative_session_id UUID,
    avg_value_score           REAL NOT NULL DEFAULT 0.0,
    avg_friction_score        REAL NOT NULL DEFAULT 0.0,
    total_value_score         DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    total_friction_score      DOUBLE PRECISION NOT NULL DEFAULT 0.0,

    -- LLM cache (optional, populated on bucket creation/drift)
    llm_narrative             TEXT,
    llm_hypothesis            TEXT,
    llm_recommended_fix       TEXT,
    llm_model                 TEXT,
    llm_generated_at          TIMESTAMPTZ,
    llm_tokens_in             INT,
    llm_tokens_out            INT,

    first_seen_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    PRIMARY KEY (project_id, bucket_fingerprint)
);

CREATE INDEX IF NOT EXISTS idx_buckets_project_size
    ON session_buckets (project_id, sample_size DESC);

CREATE INDEX IF NOT EXISTS idx_buckets_project_impact
    ON session_buckets (project_id, avg_value_score DESC);

CREATE INDEX IF NOT EXISTS idx_buckets_project_friction
    ON session_buckets (project_id, avg_friction_score DESC);

CREATE INDEX IF NOT EXISTS idx_buckets_project_outcome
    ON session_buckets (project_id, outcome, sample_size DESC);

-- ─────────────────────────────────────────────────────────────────────
-- Pipeline state on sessions
-- ─────────────────────────────────────────────────────────────────────
ALTER TABLE sessions
    ADD COLUMN IF NOT EXISTS understanding_status TEXT,
    ADD COLUMN IF NOT EXISTS understanding_at     TIMESTAMPTZ;

-- Partial index for the worker's "pending" scan: sessions that have real
-- metadata (so they're actually visible) and have never been processed.
CREATE INDEX IF NOT EXISTS idx_sessions_understanding_pending
    ON sessions (project_id, created_at)
    WHERE understanding_status IS NULL
      AND (metadata->>'userAgent' IS NOT NULL OR metadata->>'platform' IS NOT NULL);
