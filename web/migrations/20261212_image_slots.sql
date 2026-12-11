-- A default image per place in the app, each shown either whole (contain) or
-- filling its frame (cover). Additive; needs 20261210_branding first.
ALTER TABLE branding_settings
  ADD COLUMN IF NOT EXISTS fit TEXT NOT NULL DEFAULT 'contain' CHECK (fit IN ('contain', 'cover'));

-- image_id NULL = use the general default (default_listing_image).
INSERT INTO branding_settings(key) VALUES ('list_card'), ('course_card'), ('club_header')
  ON CONFLICT (key) DO NOTHING;
