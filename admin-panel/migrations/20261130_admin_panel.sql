-- Standalone Admin Panel: isolated admin auth + mandatory TOTP 2FA,
-- immutable admin_audit_log, courses.is_hidden, user_reports, club_claims,
-- moderation queue columns & course_review_reports, notification CTA metadata.

CREATE TABLE IF NOT EXISTS app_schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 1. ISOLATED ADMIN AUTH & MANDATORY TOTP 2FA
-- ============================================================================

CREATE TABLE IF NOT EXISTS admin_accounts (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email                    TEXT NOT NULL,
  full_name                TEXT NOT NULL,
  role                     TEXT NOT NULL CHECK (role IN ('owner', 'editor')),
  status                   TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  password_hash            TEXT NOT NULL,
  totp_secret_enc          TEXT,
  totp_enabled             BOOLEAN NOT NULL DEFAULT false,
  totp_enrolled_at         TIMESTAMPTZ,
  failed_password_attempts INTEGER NOT NULL DEFAULT 0,
  failed_totp_attempts     INTEGER NOT NULL DEFAULT 0,
  locked_until             TIMESTAMPTZ,
  last_login_at            TIMESTAMPTZ,
  invited_by               UUID REFERENCES admin_accounts(id) ON DELETE SET NULL,
  disabled_at              TIMESTAMPTZ,
  disabled_by              UUID REFERENCES admin_accounts(id) ON DELETE SET NULL,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (email = LOWER(TRIM(email)) AND length(email) BETWEEN 3 AND 320),
  CHECK (NOT totp_enabled OR totp_secret_enc IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS admin_accounts_email_uq
  ON admin_accounts (LOWER(email));

CREATE TABLE IF NOT EXISTS admin_invites (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email       TEXT NOT NULL CHECK (email = LOWER(TRIM(email))),
  full_name   TEXT,
  role        TEXT NOT NULL CHECK (role IN ('owner', 'editor')),
  token_hash  TEXT NOT NULL UNIQUE,
  invited_by  UUID NOT NULL REFERENCES admin_accounts(id) ON DELETE RESTRICT,
  expires_at  TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  revoked_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS admin_invites_active_email_uq
  ON admin_invites (LOWER(email))
  WHERE accepted_at IS NULL AND revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS admin_sessions (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id               UUID NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
  token_hash             TEXT NOT NULL UNIQUE,
  two_factor_verified    BOOLEAN NOT NULL DEFAULT false,
  two_factor_verified_at TIMESTAMPTZ,
  ip_address             TEXT,
  user_agent             TEXT,
  expires_at             TIMESTAMPTZ NOT NULL,
  last_seen_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at             TIMESTAMPTZ,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS admin_sessions_admin_active_idx
  ON admin_sessions (admin_id, expires_at)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS admin_totp_used_codes (
  admin_id  UUID NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
  time_step BIGINT NOT NULL,
  used_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (admin_id, time_step)
);

CREATE TABLE IF NOT EXISTS admin_auth_rate_limits (
  id              BIGSERIAL PRIMARY KEY,
  scope           TEXT NOT NULL CHECK (scope IN ('login_ip', 'login_email', 'totp_admin', 'invite_ip')),
  identifier      TEXT NOT NULL,
  attempts        INTEGER NOT NULL DEFAULT 1,
  window_start_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_until    TIMESTAMPTZ,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (scope, identifier)
);

-- ============================================================================
-- 2. IMMUTABLE admin_audit_log
-- ============================================================================

CREATE TABLE IF NOT EXISTS admin_audit_log (
  id               SERIAL PRIMARY KEY,
  admin_user_id    INTEGER,
  admin_account_id UUID,
  actor_email      TEXT NOT NULL DEFAULT 'system@heathlandlinks.com',
  actor_role       TEXT NOT NULL DEFAULT 'system',
  action           TEXT NOT NULL,
  target_user_id   INTEGER,
  target_email     TEXT,
  target_type      TEXT,
  target_id        TEXT,
  reason           TEXT,
  note             TEXT,
  previous_value   JSONB,
  new_value        JSONB,
  ip_address       TEXT,
  user_agent       TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE admin_audit_log DROP CONSTRAINT IF EXISTS admin_audit_log_admin_user_id_fkey;
ALTER TABLE admin_audit_log DROP CONSTRAINT IF EXISTS admin_audit_log_target_user_id_fkey;
ALTER TABLE admin_audit_log ALTER COLUMN admin_user_id DROP NOT NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'admin_audit_log' AND column_name = 'target_id' AND data_type <> 'text'
  ) THEN
    ALTER TABLE admin_audit_log ALTER COLUMN target_id TYPE TEXT USING target_id::text;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'admin_audit_log' AND column_name = 'previous_value' AND data_type <> 'jsonb'
  ) THEN
    ALTER TABLE admin_audit_log ALTER COLUMN previous_value TYPE JSONB
      USING CASE WHEN previous_value IS NULL OR previous_value = '' THEN NULL ELSE to_jsonb(previous_value) END;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'admin_audit_log' AND column_name = 'new_value' AND data_type <> 'jsonb'
  ) THEN
    ALTER TABLE admin_audit_log ALTER COLUMN new_value TYPE JSONB
      USING CASE WHEN new_value IS NULL OR new_value = '' THEN NULL ELSE to_jsonb(new_value) END;
  END IF;
END $$;

ALTER TABLE admin_audit_log ADD COLUMN IF NOT EXISTS admin_account_id UUID;
ALTER TABLE admin_audit_log ADD COLUMN IF NOT EXISTS actor_email TEXT;
ALTER TABLE admin_audit_log ADD COLUMN IF NOT EXISTS actor_role TEXT;
ALTER TABLE admin_audit_log ADD COLUMN IF NOT EXISTS target_email TEXT;
ALTER TABLE admin_audit_log ADD COLUMN IF NOT EXISTS target_type TEXT;
ALTER TABLE admin_audit_log ADD COLUMN IF NOT EXISTS target_id TEXT;
ALTER TABLE admin_audit_log ADD COLUMN IF NOT EXISTS reason TEXT;
ALTER TABLE admin_audit_log ADD COLUMN IF NOT EXISTS note TEXT;
ALTER TABLE admin_audit_log ADD COLUMN IF NOT EXISTS previous_value JSONB;
ALTER TABLE admin_audit_log ADD COLUMN IF NOT EXISTS new_value JSONB;
ALTER TABLE admin_audit_log ADD COLUMN IF NOT EXISTS ip_address TEXT;
ALTER TABLE admin_audit_log ADD COLUMN IF NOT EXISTS user_agent TEXT;

UPDATE admin_audit_log
SET actor_email = COALESCE(actor_email, 'legacy-admin@heathlandlinks.com'),
    actor_role  = COALESCE(actor_role, 'owner')
WHERE actor_email IS NULL OR actor_role IS NULL;

ALTER TABLE admin_audit_log ALTER COLUMN actor_email SET NOT NULL;
ALTER TABLE admin_audit_log ALTER COLUMN actor_role SET NOT NULL;

CREATE INDEX IF NOT EXISTS admin_audit_log_created_idx ON admin_audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS admin_audit_log_action_idx ON admin_audit_log (action, created_at DESC);
CREATE INDEX IF NOT EXISTS admin_audit_log_actor_idx ON admin_audit_log (actor_email, created_at DESC);
CREATE INDEX IF NOT EXISTS admin_audit_log_target_idx ON admin_audit_log (target_type, target_id);

CREATE OR REPLACE FUNCTION prevent_admin_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'admin_audit_log is strictly append-only; % is prohibited', TG_OP
    USING ERRCODE = '42501';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_admin_audit_log_immutable ON admin_audit_log;
CREATE TRIGGER trg_admin_audit_log_immutable
  BEFORE UPDATE OR DELETE ON admin_audit_log
  FOR EACH ROW
  EXECUTE FUNCTION prevent_admin_audit_log_mutation();

-- ============================================================================
-- 3. COURSES & CLUBS (is_hidden + AUDIT METADATA)
-- ============================================================================

ALTER TABLE courses ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE courses ADD COLUMN IF NOT EXISTS hidden_at TIMESTAMPTZ;
ALTER TABLE courses ADD COLUMN IF NOT EXISTS hidden_by_admin_id UUID REFERENCES admin_accounts(id) ON DELETE SET NULL;
ALTER TABLE courses ADD COLUMN IF NOT EXISTS hidden_reason TEXT;
ALTER TABLE courses ADD COLUMN IF NOT EXISTS official_logo_url TEXT;
ALTER TABLE courses ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS courses_visible_idx ON courses (is_hidden, course_status) WHERE is_hidden = false;
CREATE INDEX IF NOT EXISTS courses_hl_club_id_idx ON courses (hl_club_id) WHERE hl_club_id IS NOT NULL;

ALTER TABLE course_photos ADD COLUMN IF NOT EXISTS moderated_by_admin_id UUID REFERENCES admin_accounts(id) ON DELETE SET NULL;
ALTER TABLE course_photos ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended_by_admin_id UUID REFERENCES admin_accounts(id) ON DELETE SET NULL;

-- ============================================================================
-- 3b. CURATED LISTS & COURSE REVIEWS (ensure tables exist on fresh/legacy DBs)
-- ============================================================================

CREATE TABLE IF NOT EXISTS curated_lists (
  id            SERIAL PRIMARY KEY,
  slug          TEXT NOT NULL UNIQUE,
  title         TEXT NOT NULL,
  description   TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'active',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS curated_list_courses (
  id                    SERIAL PRIMARY KEY,
  list_id               INTEGER NOT NULL REFERENCES curated_lists(id) ON DELETE CASCADE,
  course_id             INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  position              INTEGER NOT NULL DEFAULT 1,
  counts_for_completion BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (list_id, course_id)
);

CREATE TABLE IF NOT EXISTS course_reviews (
  id            SERIAL PRIMARY KEY,
  course_id     INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating        NUMERIC NOT NULL,
  review_text   TEXT,
  date_played   DATE,
  deleted_at    TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE course_reviews ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- ============================================================================
-- 4. REPORTS INBOX (missing_course, missing_club, app_issue) + NOTIFICATION CTA
-- ============================================================================

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS cta_label TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS target_path TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS event_key TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS notifications_report_event_key_uq
  ON notifications (event_key) WHERE event_key LIKE 'user_report_resolved:%';

CREATE TABLE IF NOT EXISTS user_reports (
  id                   SERIAL PRIMARY KEY,
  reporter_user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reporter_email       TEXT,
  reporter_name        TEXT,
  report_type          TEXT NOT NULL CHECK (report_type IN ('missing_course', 'missing_club', 'app_issue')),
  status               TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_review', 'resolved', 'dismissed')),
  title                TEXT,
  club_name            TEXT,
  course_name          TEXT,
  location_text        TEXT,
  country              TEXT,
  app_section          TEXT,
  website              TEXT,
  description          TEXT NOT NULL DEFAULT '',
  device_info          JSONB NOT NULL DEFAULT '{}'::jsonb,
  screenshots          JSONB NOT NULL DEFAULT '[]'::jsonb,
  resolved_course_id   INTEGER REFERENCES courses(id) ON DELETE SET NULL,
  resolution_note      TEXT,
  assigned_admin_id    UUID REFERENCES admin_accounts(id) ON DELETE SET NULL,
  resolved_by_admin_id UUID REFERENCES admin_accounts(id) ON DELETE SET NULL,
  resolved_at          TIMESTAMPTZ,
  notification_id      INTEGER REFERENCES notifications(id) ON DELETE SET NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS user_reports_status_type_idx
  ON user_reports (status, report_type, created_at DESC);

-- ============================================================================
-- 5. CLUB CLAIMS
-- ============================================================================

CREATE TABLE IF NOT EXISTS club_claims (
  id                        SERIAL PRIMARY KEY,
  course_id                 INTEGER NOT NULL REFERENCES courses(id) ON DELETE RESTRICT,
  hl_club_id                TEXT,
  apply_to_all_club_courses BOOLEAN NOT NULL DEFAULT false,
  applicant_user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
  contact_name              TEXT NOT NULL,
  contact_role              TEXT,
  contact_email             TEXT NOT NULL,
  contact_phone             TEXT,
  preferred_contact_method  TEXT CHECK (preferred_contact_method IN ('email', 'phone')),
  authorised_representative BOOLEAN NOT NULL DEFAULT false,
  evidence_urls             JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes                     TEXT,
  status                    TEXT NOT NULL DEFAULT 'pending'
                            CHECK (status IN ('pending', 'under_review', 'approved', 'rejected', 'revoked')),
  reviewed_by_admin_id      UUID REFERENCES admin_accounts(id) ON DELETE SET NULL,
  reviewed_at               TIMESTAMPTZ,
  rejection_reason          TEXT,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS club_claims_one_approved_per_course_uq
  ON club_claims (course_id) WHERE status = 'approved';
CREATE INDEX IF NOT EXISTS club_claims_status_idx
  ON club_claims (status, created_at DESC);

-- ============================================================================
-- 6. MODERATION QUEUE (REPORTED POSTS, REVIEWS, PHOTOS)
-- ============================================================================

ALTER TABLE feed_posts ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE feed_posts ADD COLUMN IF NOT EXISTS removed_by_admin_id UUID REFERENCES admin_accounts(id) ON DELETE SET NULL;
ALTER TABLE feed_posts ADD COLUMN IF NOT EXISTS removal_reason TEXT;

CREATE TABLE IF NOT EXISTS feed_post_reports (
  id                   SERIAL PRIMARY KEY,
  post_id              INTEGER NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
  reporter_id          INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reason               TEXT NOT NULL DEFAULT 'other',
  details              TEXT,
  status               TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved_removed', 'dismissed')),
  reviewed_by_admin_id UUID REFERENCES admin_accounts(id) ON DELETE SET NULL,
  reviewed_at          TIMESTAMPTZ,
  resolution_note      TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE feed_post_reports ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'open';
ALTER TABLE feed_post_reports ADD COLUMN IF NOT EXISTS reviewed_by_admin_id UUID REFERENCES admin_accounts(id) ON DELETE SET NULL;
ALTER TABLE feed_post_reports ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE feed_post_reports ADD COLUMN IF NOT EXISTS resolution_note TEXT;

CREATE TABLE IF NOT EXISTS community_reports (
  id                   SERIAL PRIMARY KEY,
  community_id         INTEGER,
  post_id              INTEGER,
  reporter_id          INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reason               TEXT NOT NULL DEFAULT 'other',
  details              TEXT,
  status               TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved_removed', 'dismissed')),
  reviewed_by_admin_id UUID REFERENCES admin_accounts(id) ON DELETE SET NULL,
  reviewed_at          TIMESTAMPTZ,
  resolution_note      TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE community_reports ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'open';
ALTER TABLE community_reports ADD COLUMN IF NOT EXISTS reviewed_by_admin_id UUID REFERENCES admin_accounts(id) ON DELETE SET NULL;
ALTER TABLE community_reports ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE community_reports ADD COLUMN IF NOT EXISTS resolution_note TEXT;

CREATE TABLE IF NOT EXISTS course_photo_reports (
  id                   SERIAL PRIMARY KEY,
  photo_id             INTEGER NOT NULL REFERENCES course_photos(id) ON DELETE CASCADE,
  reported_by_user_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reason               TEXT NOT NULL DEFAULT 'other',
  details              TEXT,
  status               TEXT NOT NULL DEFAULT 'open',
  reviewed_by_admin_id UUID REFERENCES admin_accounts(id) ON DELETE SET NULL,
  reviewed_at          TIMESTAMPTZ,
  resolution_note      TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE course_photo_reports ADD COLUMN IF NOT EXISTS reported_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE course_photo_reports ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'open';
ALTER TABLE course_photo_reports ADD COLUMN IF NOT EXISTS reviewed_by_admin_id UUID REFERENCES admin_accounts(id) ON DELETE SET NULL;
ALTER TABLE course_photo_reports ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE course_photo_reports ADD COLUMN IF NOT EXISTS resolution_note TEXT;

CREATE TABLE IF NOT EXISTS course_review_reports (
  id                   SERIAL PRIMARY KEY,
  review_id            INTEGER NOT NULL REFERENCES course_reviews(id) ON DELETE CASCADE,
  reporter_id          INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reason               TEXT NOT NULL CHECK (reason IN ('spam', 'inappropriate', 'misinformation', 'harassment', 'other')),
  details              TEXT,
  status               TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved_removed', 'dismissed')),
  reviewed_by_admin_id UUID REFERENCES admin_accounts(id) ON DELETE SET NULL,
  reviewed_at          TIMESTAMPTZ,
  resolution_note      TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (review_id, reporter_id)
);

CREATE INDEX IF NOT EXISTS feed_post_reports_open_idx ON feed_post_reports (status, created_at DESC);
CREATE INDEX IF NOT EXISTS community_reports_open_idx ON community_reports (status, created_at DESC);
CREATE INDEX IF NOT EXISTS course_photo_reports_open_idx ON course_photo_reports (status, created_at DESC);
CREATE INDEX IF NOT EXISTS course_review_reports_open_idx ON course_review_reports (status, created_at DESC);

INSERT INTO app_schema_migrations (version)
VALUES ('20261130_admin_panel')
ON CONFLICT DO NOTHING;
