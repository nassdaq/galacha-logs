-- ═══════════════════════════════════════════════════════════════════════════
-- Pay-as-you-go credit model:
--   granted_credits    — admin-given credits (free tier trial, comp grants)
--   purchased_credits  — paid credits (from payment webhook)
--   used_total         — total sessions consumed (never resets)
--
-- Remaining = (granted + purchased) - used_total
-- No monthly recursion. Credits persist until consumed.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE session_credits
    ADD COLUMN IF NOT EXISTS granted_credits   INTEGER NOT NULL DEFAULT 2000,
    ADD COLUMN IF NOT EXISTS purchased_credits INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS used_total        INTEGER NOT NULL DEFAULT 0;

-- Migration: treat all existing balance as "granted" for now,
-- and all existing usage as "used_total".
-- This is a safe default — admins can later reclassify to purchased_credits
-- based on payment history if needed.
UPDATE session_credits
SET granted_credits = monthly_limit,
    purchased_credits = 0,
    used_total = used_this_month
WHERE granted_credits = 2000  -- only migrate rows still at default
   OR used_total = 0;         -- or never migrated

-- New default for fresh signups: 2000 one-time free trial
ALTER TABLE session_credits ALTER COLUMN granted_credits SET DEFAULT 2000;
ALTER TABLE session_credits ALTER COLUMN purchased_credits SET DEFAULT 0;
ALTER TABLE session_credits ALTER COLUMN used_total SET DEFAULT 0;

-- Legacy columns monthly_limit, used_this_month, reset_date remain for now.
-- They will be dropped in a future migration once all code paths are updated.
