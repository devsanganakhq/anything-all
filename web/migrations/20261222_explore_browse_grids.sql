-- Explore Browse Grids: Admin-controlled visibility and ordering for Explore screen browse grids.
BEGIN;

CREATE TABLE IF NOT EXISTS app_schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS explore_browse_grids (
  grid_key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  subtitle TEXT NOT NULL,
  is_visible BOOLEAN NOT NULL DEFAULT true,
  display_order INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO explore_browse_grids (grid_key, label, subtitle, is_visible, display_order) VALUES
  ('country', 'GOLF DESTINATIONS', 'Explore by country', true, 1),
  ('course_type', 'COURSE TYPES', 'Explore by course style', true, 2),
  ('region', 'REGIONS & COUNTIES', 'Explore by county or region', true, 3),
  ('green_fee', 'GREEN FEE GUIDE', 'Explore by typical green fee', true, 4),
  ('holes_format', 'COURSE FORMATS', 'Explore by holes & multi-course clubs', true, 5),
  ('continent', 'WORLD REGIONS', 'Explore by continent', true, 6)
ON CONFLICT (grid_key) DO NOTHING;

INSERT INTO app_schema_migrations (version)
VALUES ('20261222_explore_browse_grids')
ON CONFLICT (version) DO NOTHING;

COMMIT;
