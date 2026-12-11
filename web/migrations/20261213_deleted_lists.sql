-- A copy of each deleted list (courses, reviews, awards and completion posts),
-- so the owner can restore it. Additive.
CREATE TABLE IF NOT EXISTS deleted_lists (
  id          SERIAL PRIMARY KEY,
  list_id     INTEGER NOT NULL,
  title       TEXT NOT NULL,
  snapshot    JSONB NOT NULL,
  deleted_by  TEXT NOT NULL,
  deleted_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  restored_at TIMESTAMPTZ
);
