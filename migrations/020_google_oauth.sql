-- Google OAuth: add google_id to users
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id TEXT UNIQUE;
