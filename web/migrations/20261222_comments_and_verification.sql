BEGIN;

-- Addition C: Comments edit, delete, and report across all 3 comment tables
ALTER TABLE feed_comments
  ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS removed_by_admin_id UUID,
  ADD COLUMN IF NOT EXISTS removal_reason TEXT;

ALTER TABLE community_post_comments
  ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS removed_by_admin_id UUID,
  ADD COLUMN IF NOT EXISTS removal_reason TEXT;

ALTER TABLE activity_comments
  ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS removed_by_admin_id UUID,
  ADD COLUMN IF NOT EXISTS removal_reason TEXT;

CREATE TABLE IF NOT EXISTS comment_reports (
  id SERIAL PRIMARY KEY,
  comment_table TEXT NOT NULL CHECK (comment_table IN ('feed_comments', 'community_post_comments', 'activity_comments')),
  comment_id INTEGER NOT NULL,
  reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL CHECK (reason IN ('spam', 'inappropriate', 'misinformation', 'harassment', 'other')),
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved_removed', 'dismissed')),
  reviewed_by_admin_id UUID,
  reviewed_at TIMESTAMPTZ,
  resolution_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (comment_table, comment_id, reporter_id)
);

CREATE INDEX IF NOT EXISTS comment_reports_open_idx
  ON comment_reports (status, created_at DESC);

-- Addition D: Mark all existing users as email-verified so nobody is locked out
UPDATE auth_users
   SET "emailVerified" = NOW()
 WHERE "emailVerified" IS NULL;

CREATE TABLE IF NOT EXISTS app_schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO app_schema_migrations (version)
VALUES ('20261222_comments_and_verification')
ON CONFLICT DO NOTHING;

COMMIT;
