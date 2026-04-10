-- ═══════════════════════════════════════════════════════════════════════════
-- Retroactive credit refund for sessions that were charged but are invisible
-- in the dashboard (no userAgent and no platform in metadata).
--
-- Before the fix, every new session_id was charged a credit immediately.
-- But the dashboard only shows sessions with proper metadata, causing users
-- to see "7k sessions" while being charged "19k credits".
--
-- This script:
-- 1. Counts orphan sessions (invisible ones) per user for the current month
-- 2. Deducts that count from used_this_month (refund)
-- 3. Optionally DELETES the orphan session rows (they serve no purpose)
--
-- Run with: psql $DATABASE_URL -f refund_orphan_sessions.sql
-- Review the output before committing the transaction.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

-- Step 1: Show the damage per user — BEFORE running any refund
\echo '=== Orphan session count per user (this month) ==='
SELECT
    p.user_id,
    u.email,
    COUNT(*) AS orphan_sessions,
    (SELECT used_this_month FROM session_credits WHERE user_id = p.user_id) AS currently_used,
    (SELECT monthly_limit FROM session_credits WHERE user_id = p.user_id) AS monthly_limit
FROM sessions s
JOIN projects p ON s.project_id = p.id
LEFT JOIN users u ON p.user_id = u.id
WHERE s.start_time >= date_trunc('month', NOW())
  AND s.metadata->>'userAgent' IS NULL
  AND s.metadata->>'platform' IS NULL
GROUP BY p.user_id, u.email
ORDER BY orphan_sessions DESC;

-- Step 2: Refund orphan-session credits per user
\echo ''
\echo '=== Applying refunds ==='
WITH orphan_counts AS (
    SELECT
        p.user_id,
        COUNT(*) AS orphan_count
    FROM sessions s
    JOIN projects p ON s.project_id = p.id
    WHERE s.start_time >= date_trunc('month', NOW())
      AND s.metadata->>'userAgent' IS NULL
      AND s.metadata->>'platform' IS NULL
    GROUP BY p.user_id
)
UPDATE session_credits sc
SET used_this_month = GREATEST(sc.used_this_month - oc.orphan_count, 0)
FROM orphan_counts oc
WHERE sc.user_id = oc.user_id
RETURNING sc.user_id, sc.used_this_month, oc.orphan_count AS refunded;

-- Step 3: Optionally delete the orphan session rows (recommended — they're invisible anyway)
-- Uncomment this block if you want to clean them up:
--
-- \echo ''
-- \echo '=== Deleting orphan session rows ==='
-- WITH deleted AS (
--     DELETE FROM sessions
--     WHERE start_time >= date_trunc('month', NOW())
--       AND metadata->>'userAgent' IS NULL
--       AND metadata->>'platform' IS NULL
--     RETURNING id
-- )
-- SELECT COUNT(*) AS deleted_rows FROM deleted;

\echo ''
\echo '=== Review the output above. Type COMMIT; to apply or ROLLBACK; to cancel ==='

-- COMMIT intentionally NOT included — run interactively and decide.
