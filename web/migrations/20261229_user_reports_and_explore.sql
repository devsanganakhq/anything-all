-- Migration: 20261229_user_reports_and_explore
-- 1. User Profile Reports (Report User flow -> Admin Moderation Queue "Profiles" tab)
-- 2. Default Explore Browse Grids visibility: keep only 'country' visible by default
--    so Explore shows the collapsible Explore by Country card without clutter
--    (admins can still toggle any other grid on/off in Admin Panel).

CREATE TABLE IF NOT EXISTS app_schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_profile_reports (
  id SERIAL PRIMARY KEY,
  reported_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  resolution_note TEXT,
  reviewed_by_admin_id UUID,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (reported_user_id <> reporter_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS user_profile_reports_open_uniq
  ON user_profile_reports (reported_user_id, reporter_id)
  WHERE status = 'open';

CREATE INDEX IF NOT EXISTS user_profile_reports_status_idx
  ON user_profile_reports (status, created_at DESC);

DO $$
BEGIN
  IF to_regclass('public.explore_browse_grids') IS NOT NULL THEN
    UPDATE explore_browse_grids
       SET is_visible = (grid_key = 'country'),
           updated_at = NOW();
  END IF;
END $$;

INSERT INTO app_schema_migrations (version)
VALUES ('20261229_user_reports_and_explore')
ON CONFLICT (version) DO NOTHING;
