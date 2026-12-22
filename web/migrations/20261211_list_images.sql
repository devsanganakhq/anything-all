-- Optional image per list, and the shared default under the setting name
-- default_listing_image. Additive; needs 20261210_branding first.
ALTER TABLE curated_lists
  ADD COLUMN IF NOT EXISTS image_id INTEGER REFERENCES branding_images(id) ON DELETE SET NULL;

-- Carry over anything saved under the earlier setting name.
UPDATE branding_settings SET key = 'default_listing_image'
  WHERE key = 'default_course'
    AND NOT EXISTS (SELECT 1 FROM branding_settings WHERE key = 'default_listing_image');
UPDATE branding_images SET kind = 'default_listing_image' WHERE kind = 'default_course';

-- image_id NULL = the Heathland Links image built into the app.
INSERT INTO branding_settings(key) VALUES ('default_listing_image') ON CONFLICT (key) DO NOTHING;
