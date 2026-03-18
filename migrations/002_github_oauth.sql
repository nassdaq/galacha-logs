-- GitHub OAuth: add github_id, avatar_url, display_name to users
-- Make hashed_password nullable (GitHub users don't have passwords)

ALTER TABLE users ADD COLUMN IF NOT EXISTS github_id BIGINT UNIQUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name TEXT;
ALTER TABLE users ALTER COLUMN hashed_password DROP NOT NULL;
