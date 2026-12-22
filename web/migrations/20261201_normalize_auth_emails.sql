-- 20261201_normalize_auth_emails.sql
--
-- Normalise auth_users.email to LOWER(TRIM(email)) and merge case-insensitive
-- duplicates in that table only. Mixed-case rows in auth_users caused the
-- auth adapter's duplicate-check to throw after a password reset, surfacing
-- as "Sign-in failed. Please try again." in the UI even though the reset
-- itself succeeded.
--
-- Scope: auth_users + its dependents (auth_accounts, auth_sessions). The
-- public.users table has many unrelated FKs; its own duplicate-email rows
-- (if any) are a separate concern and are NOT touched here.
--
-- Idempotent. Safe to re-run.
--
-- Canonical auth_users row per lowercase email =
--   1. the row that has a credentials auth_accounts row, else
--   2. the row with the most recent emailVerified timestamp, else
--   3. the smallest id.

BEGIN;

CREATE TEMP TABLE _au_keep ON COMMIT DROP AS
  SELECT lower_email, canonical_id
    FROM (
      SELECT
        LOWER(TRIM(u.email)) AS lower_email,
        u.id                 AS canonical_id,
        ROW_NUMBER() OVER (
          PARTITION BY LOWER(TRIM(u.email))
          ORDER BY
            CASE WHEN EXISTS (
              SELECT 1 FROM auth_accounts a
               WHERE a."userId" = u.id AND a.provider = 'credentials'
            ) THEN 0 ELSE 1 END,
            COALESCE(u."emailVerified", 'epoch'::timestamp) DESC,
            u.id::text ASC
        ) AS rk
      FROM auth_users u
    ) r
   WHERE rk = 1;

-- Re-point auth_accounts from ghost → canonical, dropping rows the canonical
-- already has a provider match for (prevents provider duplicates).
UPDATE auth_accounts a
   SET "userId" = k.canonical_id
  FROM auth_users ghost
  JOIN _au_keep k ON LOWER(TRIM(ghost.email)) = k.lower_email
 WHERE a."userId" = ghost.id
   AND ghost.id <> k.canonical_id
   AND NOT EXISTS (
     SELECT 1 FROM auth_accounts existing
      WHERE existing."userId" = k.canonical_id
        AND existing.provider = a.provider
   );

DELETE FROM auth_accounts a
 USING auth_users ghost
  JOIN _au_keep k ON LOWER(TRIM(ghost.email)) = k.lower_email
 WHERE a."userId" = ghost.id
   AND ghost.id <> k.canonical_id;

-- auth_sessions follow the same move-or-delete pattern.
UPDATE auth_sessions s
   SET "userId" = k.canonical_id
  FROM auth_users ghost
  JOIN _au_keep k ON LOWER(TRIM(ghost.email)) = k.lower_email
 WHERE s."userId" = ghost.id
   AND ghost.id <> k.canonical_id;

-- Delete the ghost auth_users rows.
DELETE FROM auth_users u
 USING _au_keep k
 WHERE LOWER(TRIM(u.email)) = k.lower_email
   AND u.id <> k.canonical_id;

-- Normalise the kept row.
UPDATE auth_users
   SET email = LOWER(TRIM(email))
 WHERE email <> LOWER(TRIM(email));

-- Prevent regressions: future inserts cannot create a case-insensitive dupe.
CREATE UNIQUE INDEX IF NOT EXISTS auth_users_email_ci_uq
  ON auth_users (LOWER(TRIM(email)));

COMMIT;
