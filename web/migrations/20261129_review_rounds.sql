-- Client rule (#13, #22): a course review is also a recorded round.
-- Each live review owns exactly one course_rounds row (course_rounds.review_id),
-- so every existing "rounds" counter (courses.played_count, passport rounds,
-- Most Played, leaderboards) counts it without double counting, and the feed
-- shows only the review post for that round.
--
-- Most reviews already have a paired round from the legacy played_courses
-- migration (same legacy_played_id, or same golfer/course/date); those are
-- linked, not duplicated. Only reviews with no round get a new row.
--
-- Additive and rerunnable. Apply BEFORE deploying the code that writes review_id.
-- Rollback (after the previous code is live again):
--   DELETE FROM course_rounds WHERE request_id LIKE 'review-round-%';
--   ALTER TABLE course_rounds DROP COLUMN review_id;
BEGIN;

ALTER TABLE course_rounds
  ADD COLUMN IF NOT EXISTS review_id INT REFERENCES course_reviews(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS course_rounds_review_id_key
  ON course_rounds(review_id) WHERE review_id IS NOT NULL;

-- 1. Legacy pairs created from the same played_courses row.
WITH pairs AS (
  SELECT v.id AS vid, r.id AS rid,
         ROW_NUMBER() OVER (PARTITION BY v.id ORDER BY r.id) AS per_review,
         ROW_NUMBER() OVER (PARTITION BY r.id ORDER BY v.id) AS per_round
  FROM course_reviews v
  JOIN course_rounds r
    ON r.legacy_played_id = v.legacy_played_id
   AND r.user_id = v.user_id AND r.course_id = v.course_id
  WHERE v.deleted_at IS NULL AND r.review_id IS NULL
    AND v.legacy_played_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM course_rounds x WHERE x.review_id = v.id)
)
UPDATE course_rounds r SET review_id = p.vid
FROM pairs p WHERE r.id = p.rid AND p.per_review = 1 AND p.per_round = 1;

-- 2. Same golfer, course and played date (one round per review).
WITH pairs AS (
  SELECT v.id AS vid, r.id AS rid,
         ROW_NUMBER() OVER (PARTITION BY v.id ORDER BY r.id) AS per_review,
         ROW_NUMBER() OVER (PARTITION BY r.id ORDER BY v.id) AS per_round
  FROM course_reviews v
  JOIN course_rounds r
    ON r.user_id = v.user_id AND r.course_id = v.course_id
   AND r.date_played = v.date_played
  WHERE v.deleted_at IS NULL AND r.review_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM course_rounds x WHERE x.review_id = v.id)
)
UPDATE course_rounds r SET review_id = p.vid
FROM pairs p WHERE r.id = p.rid AND p.per_review = 1 AND p.per_round = 1;

-- 3. Live reviews that still have no round get one.
INSERT INTO course_rounds (user_id, course_id, date_played, comments, photos, request_id, review_id, created_at)
SELECT v.user_id, v.course_id, v.date_played, '', '[]'::jsonb,
       'review-round-' || v.id, v.id, v.created_at
FROM course_reviews v
WHERE v.deleted_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM course_rounds x WHERE x.review_id = v.id)
ON CONFLICT (user_id, request_id) DO NOTHING;

-- 4. Course round totals now include every review.
UPDATE courses c SET played_count = x.n
FROM (SELECT course_id, COUNT(*)::int AS n FROM course_rounds GROUP BY course_id) x
WHERE c.id = x.course_id AND c.played_count IS DISTINCT FROM x.n;

INSERT INTO app_schema_migrations(version) VALUES ('20261129_review_rounds')
ON CONFLICT DO NOTHING;
COMMIT;
