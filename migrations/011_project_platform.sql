-- Add platform column to projects table for SDK type tracking
ALTER TABLE projects ADD COLUMN IF NOT EXISTS platform TEXT NOT NULL DEFAULT 'web';

-- Valid platforms: web, react-native, flutter, swift, kotlin
