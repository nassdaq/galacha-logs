-- Add github_login to project_members for matching invites
ALTER TABLE project_members ADD COLUMN IF NOT EXISTS github_login TEXT;
CREATE INDEX IF NOT EXISTS idx_pm_github_login ON project_members(github_login);
