-- Bump free tier from 200 to 2000 sessions/month
UPDATE session_credits
SET monthly_limit = 2000
WHERE plan = 'free' AND monthly_limit = 200;

-- Update default for new users
ALTER TABLE session_credits ALTER COLUMN monthly_limit SET DEFAULT 2000;
