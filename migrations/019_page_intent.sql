-- Per-page intent + outcome + friction.
--
-- Adds the analytical layer on top of page_profiles: for each URL
-- template, what the users ARE TRYING TO DO there, whether they
-- succeed, and what specifically gets in their way.

ALTER TABLE page_profiles
    ADD COLUMN IF NOT EXISTS inferred_intent     TEXT NOT NULL DEFAULT 'unknown',
    ADD COLUMN IF NOT EXISTS success_rate        REAL NOT NULL DEFAULT 0.0,
    ADD COLUMN IF NOT EXISTS friction_score      REAL NOT NULL DEFAULT 0.0,
    ADD COLUMN IF NOT EXISTS friction_signals    JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS impact_score        REAL NOT NULL DEFAULT 0.0;

CREATE INDEX IF NOT EXISTS idx_page_profiles_impact
    ON page_profiles (project_id, impact_score DESC);

CREATE INDEX IF NOT EXISTS idx_page_profiles_intent
    ON page_profiles (project_id, inferred_intent);
