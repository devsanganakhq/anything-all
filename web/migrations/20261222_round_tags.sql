-- Addition A: Tag friends (collabs) in recorded rounds without altering course played_count or rankings.
BEGIN;

CREATE TABLE IF NOT EXISTS app_schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS course_round_tags (
  id SERIAL PRIMARY KEY,
  round_id INTEGER NOT NULL REFERENCES course_rounds(id) ON DELETE CASCADE,
  tagged_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tagged_by_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  responded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (round_id, tagged_user_id),
  CHECK (tagged_user_id <> tagged_by_user_id)
);

CREATE INDEX IF NOT EXISTS course_round_tags_tagged_user_status_idx
  ON course_round_tags (tagged_user_id, status);

CREATE INDEX IF NOT EXISTS course_round_tags_round_status_idx
  ON course_round_tags (round_id, status);

INSERT INTO app_schema_migrations (version)
VALUES ('20261222_round_tags')
ON CONFLICT (version) DO NOTHING;

COMMIT;
