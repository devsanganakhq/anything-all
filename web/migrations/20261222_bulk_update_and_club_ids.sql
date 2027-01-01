BEGIN;

-- ============================================================================
-- Addition B: Green fee columns on courses + Bulk Update backup snapshots
-- ============================================================================
ALTER TABLE courses
  ADD COLUMN IF NOT EXISTS green_fee_currency TEXT,
  ADD COLUMN IF NOT EXISTS green_fee_year INTEGER,
  ADD COLUMN IF NOT EXISTS min_18h_green_fee NUMERIC(10, 2),
  ADD COLUMN IF NOT EXISTS min_fee_basis TEXT,
  ADD COLUMN IF NOT EXISTS max_18h_green_fee NUMERIC(10, 2),
  ADD COLUMN IF NOT EXISTS max_fee_basis TEXT,
  ADD COLUMN IF NOT EXISTS fee_coverage_status TEXT,
  ADD COLUMN IF NOT EXISTS green_fee_source_url TEXT,
  ADD COLUMN IF NOT EXISTS green_fee_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS fee_notes TEXT;

CREATE TABLE IF NOT EXISTS course_bulk_update_backups (
  id SERIAL PRIMARY KEY,
  country TEXT NOT NULL,
  filename TEXT,
  file_sha256 TEXT,
  admin_id UUID,
  admin_email TEXT,
  row_count INTEGER NOT NULL DEFAULT 0,
  snapshot JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- Addition E: Home club & club memberships keyed by hl_club_id
-- ============================================================================
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS home_hl_club_id TEXT;

ALTER TABLE user_club_memberships
  ADD COLUMN IF NOT EXISTS hl_club_id TEXT;

-- 1. Backfill hl_club_id on user_club_memberships from linked course_id
UPDATE user_club_memberships ucm
   SET hl_club_id = TRIM(c.hl_club_id)
  FROM courses c
 WHERE ucm.hl_club_id IS NULL
   AND ucm.club_id = c.id
   AND NULLIF(TRIM(COALESCE(c.hl_club_id, '')), '') IS NOT NULL;

-- 2. Backfill remaining memberships by exact club_name match
UPDATE user_club_memberships ucm
   SET hl_club_id = matched.hl_club_id
  FROM (
    SELECT DISTINCT ON (LOWER(TRIM(club_name)))
           LOWER(TRIM(club_name)) AS club_key,
           TRIM(hl_club_id) AS hl_club_id
      FROM courses
     WHERE NULLIF(TRIM(COALESCE(club_name, '')), '') IS NOT NULL
       AND NULLIF(TRIM(COALESCE(hl_club_id, '')), '') IS NOT NULL
     ORDER BY LOWER(TRIM(club_name)), id ASC
  ) matched
 WHERE ucm.hl_club_id IS NULL
   AND LOWER(TRIM(COALESCE(ucm.club_name, ''))) = matched.club_key;

-- 3. Deduplicate any user who previously added 2+ courses of the same club
--    (prefer keeping membership_type = 'home', otherwise lowest id)
DELETE FROM user_club_memberships a
 USING user_club_memberships b
 WHERE a.user_id = b.user_id
   AND a.hl_club_id IS NOT NULL
   AND b.hl_club_id IS NOT NULL
   AND LOWER(a.hl_club_id) = LOWER(b.hl_club_id)
   AND (
     (b.membership_type = 'home' AND a.membership_type <> 'home')
     OR (a.membership_type = b.membership_type AND a.id > b.id)
   );

-- 4. Normalize stored club_name to canonical club_name for hl_club_id-linked rows
UPDATE user_club_memberships ucm
   SET club_name = canonical.club_name
  FROM (
    SELECT DISTINCT ON (LOWER(TRIM(hl_club_id)))
           LOWER(TRIM(hl_club_id)) AS club_id_key,
           TRIM(club_name) AS club_name
      FROM courses
     WHERE NULLIF(TRIM(COALESCE(hl_club_id, '')), '') IS NOT NULL
       AND NULLIF(TRIM(COALESCE(club_name, '')), '') IS NOT NULL
     ORDER BY LOWER(TRIM(hl_club_id)), id ASC
  ) canonical
 WHERE ucm.hl_club_id IS NOT NULL
   AND LOWER(TRIM(ucm.hl_club_id)) = canonical.club_id_key;

-- 5. Backfill users.home_hl_club_id from home membership, then home_club_id, then home_club_name
UPDATE users u
   SET home_hl_club_id = ucm.hl_club_id,
       home_club_name = COALESCE(NULLIF(TRIM(ucm.club_name), ''), u.home_club_name)
  FROM user_club_memberships ucm
 WHERE ucm.user_id = u.id
   AND ucm.membership_type = 'home'
   AND ucm.hl_club_id IS NOT NULL
   AND u.home_hl_club_id IS NULL;

UPDATE users u
   SET home_hl_club_id = TRIM(c.hl_club_id),
       home_club_name = COALESCE(NULLIF(TRIM(c.club_name), ''), u.home_club_name)
  FROM courses c
 WHERE u.home_hl_club_id IS NULL
   AND u.home_club_id = c.id
   AND NULLIF(TRIM(COALESCE(c.hl_club_id, '')), '') IS NOT NULL;

UPDATE users u
   SET home_hl_club_id = matched.hl_club_id
  FROM (
    SELECT DISTINCT ON (LOWER(TRIM(club_name)))
           LOWER(TRIM(club_name)) AS club_key,
           TRIM(hl_club_id) AS hl_club_id
      FROM courses
     WHERE NULLIF(TRIM(COALESCE(club_name, '')), '') IS NOT NULL
       AND NULLIF(TRIM(COALESCE(hl_club_id, '')), '') IS NOT NULL
     ORDER BY LOWER(TRIM(club_name)), id ASC
  ) matched
 WHERE u.home_hl_club_id IS NULL
   AND LOWER(TRIM(COALESCE(u.home_club_name, ''))) = matched.club_key;

-- 6. Enforce one membership per (user_id, hl_club_id)
CREATE UNIQUE INDEX IF NOT EXISTS user_club_memberships_user_hl_club_uq
  ON user_club_memberships (user_id, LOWER(hl_club_id))
  WHERE hl_club_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS app_schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO app_schema_migrations (version)
VALUES ('20261222_bulk_update_and_club_ids')
ON CONFLICT DO NOTHING;

COMMIT;
