-- Lets a community be taken out of the app without deleting its members or
-- posts, so it can be brought back.
ALTER TABLE communities ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN NOT NULL DEFAULT false;
