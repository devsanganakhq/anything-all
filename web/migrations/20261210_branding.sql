-- Branding images the owner can change from the admin panel (default course
-- image). Additive: nothing existing is altered. Until the owner uploads one,
-- there is no row and every client shows its built-in image.
CREATE TABLE IF NOT EXISTS branding_images (
  id           SERIAL PRIMARY KEY,
  kind         TEXT NOT NULL,
  content_type TEXT NOT NULL,
  data         BYTEA NOT NULL,
  byte_size    INTEGER NOT NULL,
  width        INTEGER NOT NULL,
  height       INTEGER NOT NULL,
  uploaded_by  TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- image_id NULL = the built-in image. has_previous marks that previous_image_id
-- is meaningful (it can itself be NULL, i.e. "previous was the built-in image").
CREATE TABLE IF NOT EXISTS branding_settings (
  key               TEXT PRIMARY KEY,
  image_id          INTEGER REFERENCES branding_images(id),
  previous_image_id INTEGER REFERENCES branding_images(id),
  has_previous      BOOLEAN NOT NULL DEFAULT false,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
