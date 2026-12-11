-- Course list, map and search filter on courses.is_hidden. The Admin Panel
-- migration also adds this column; adding it here keeps the web app working on
-- a database where only the web migrations have been applied.
ALTER TABLE courses ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN NOT NULL DEFAULT false;
