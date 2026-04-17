-- Auto-discovery: mine session traffic to learn site flows without manual config.
--
-- Two tables:
--   page_transitions     — directed graph of URL template → URL template edges
--   discovered_intents   — detected flows (entry → terminal) with choke points
--
-- Populated by a periodic mining job inside the intelligence worker.
-- Customer approves discovered intents to promote them to real IntentRules.

-- ─────────────────────────────────────────────────────────────────────
-- Page transition graph — one edge per (from, to) pair per project
-- ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS page_transitions (
    project_id         UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    from_template      TEXT NOT NULL,
    to_template        TEXT NOT NULL,
    transition_count   BIGINT NOT NULL DEFAULT 0,
    avg_dwell_ms       BIGINT NOT NULL DEFAULT 0,
    dropoff_count      BIGINT NOT NULL DEFAULT 0,    -- sessions that ended at from_template
    total_from_count   BIGINT NOT NULL DEFAULT 0,    -- total sessions that visited from_template
    mined_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (project_id, from_template, to_template)
);

CREATE INDEX IF NOT EXISTS idx_page_transitions_project
    ON page_transitions (project_id, transition_count DESC);

CREATE INDEX IF NOT EXISTS idx_page_transitions_from
    ON page_transitions (project_id, from_template);

-- ─────────────────────────────────────────────────────────────────────
-- Discovered intents — auto-detected flows from the transition graph
-- ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS discovered_intents (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id          UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name                TEXT NOT NULL,                -- auto-generated: "login_flow", "checkout_flow"
    entry_templates     TEXT[] NOT NULL DEFAULT '{}', -- where the flow starts
    steps               TEXT[] NOT NULL DEFAULT '{}', -- ordered path through the flow
    terminal_templates  TEXT[] NOT NULL DEFAULT '{}', -- where success is reached
    choke_templates     TEXT[] NOT NULL DEFAULT '{}', -- where users drop off
    volume_weekly       BIGINT NOT NULL DEFAULT 0,    -- sessions/week entering this flow
    conversion_rate     REAL NOT NULL DEFAULT 0.0,    -- % reaching terminal
    avg_steps           INT NOT NULL DEFAULT 0,
    avg_duration_ms     BIGINT NOT NULL DEFAULT 0,
    dropoff_rates       JSONB NOT NULL DEFAULT '[]'::jsonb,  -- per-step dropoff: [{step, rate}]
    status              TEXT NOT NULL DEFAULT 'suggested',     -- suggested | approved | dismissed
    discovered_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    approved_at         TIMESTAMPTZ,
    UNIQUE (project_id, name)
);

CREATE INDEX IF NOT EXISTS idx_discovered_intents_project
    ON discovered_intents (project_id, status, volume_weekly DESC);
