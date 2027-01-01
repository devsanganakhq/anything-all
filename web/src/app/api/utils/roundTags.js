import sql from "@/app/api/utils/sql";
import { createNotification } from "@/app/api/utils/createNotification";

let _cachedHasRoundTags = false;

export async function hasRoundTagsTable(db = sql) {
  if (db === sql && _cachedHasRoundTags) return true;
  try {
    const [row] = await db(
      `SELECT to_regclass('public.course_round_tags') AS tbl`,
    );
    const exists = Boolean(row?.tbl);
    if (db === sql && exists) _cachedHasRoundTags = true;
    return exists;
  } catch {
    return false;
  }
}

/**
 * Recompute courses.played_count as the unified total of recorded rounds plus
 * accepted collaborative round tags so club pages and Most Played stay identical.
 */
export async function syncCoursePlayedCount(db, courseId) {
  const cid = Number(courseId);
  if (!Number.isSafeInteger(cid) || cid <= 0) return;
  const hasTags = await hasRoundTagsTable(db);
  if (hasTags) {
    await db(
      `UPDATE courses
          SET played_count = (
                (SELECT COUNT(*) FROM course_rounds WHERE course_id = $1)
                + (SELECT COUNT(*)
                     FROM course_round_tags crt
                     JOIN course_rounds cr ON cr.id = crt.round_id
                    WHERE cr.course_id = $1
                      AND crt.status = 'accepted')
              )
        WHERE id = $1`,
      [cid],
    );
  } else {
    await db(
      `UPDATE courses
          SET played_count = (SELECT COUNT(*) FROM course_rounds WHERE course_id = $1)
        WHERE id = $1`,
      [cid],
    );
  }
}

export function parseTaggedFriendIds(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const ids = [];
  for (const v of raw) {
    const n = Number(v);
    if (Number.isSafeInteger(n) && n > 0 && !seen.has(n)) {
      seen.add(n);
      ids.push(n);
      if (ids.length >= 10) break;
    }
  }
  return ids;
}

export async function tagFriendsOnRound({
  roundId,
  authorId,
  courseId,
  friendIds,
}) {
  const candidates = parseTaggedFriendIds(friendIds).filter(
    (id) => id !== Number(authorId),
  );
  if (!candidates.length) return [];
  if (!(await hasRoundTagsTable())) return [];

  // Accepted friends (public or private) OR any public non-suspended, non-blocked user
  // can be tagged in a round. Private non-friends cannot be tagged.
  const eligibleRows = await sql(
    `SELECT u.id,
            COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), 'Golfer') AS name,
            u.profile_photo_url AS avatar
     FROM users u
     WHERE u.id = ANY($2::int[])
       AND COALESCE(u.is_suspended, false) = false
       AND NOT EXISTS (
         SELECT 1 FROM friendships b
         WHERE b.status = 'blocked'
           AND ((b.user_id = $1 AND b.friend_id = u.id)
             OR (b.friend_id = $1 AND b.user_id = u.id))
       )
       AND (
         COALESCE((u.privacy_settings->>'profile_visible')::boolean, true) = true
         OR EXISTS (
           SELECT 1 FROM friendships f
           WHERE f.status = 'accepted'
             AND ((f.user_id = $1 AND f.friend_id = u.id)
               OR (f.friend_id = $1 AND f.user_id = u.id))
         )
       )`,
    [authorId, candidates],
  );
  if (!eligibleRows.length) return [];

  const [course] = await sql(
    `SELECT name, club_name FROM courses WHERE id = $1`,
    [courseId],
  );
  const courseLabel =
    course?.club_name &&
    course?.name &&
    course.club_name.trim().toLowerCase() !== course.name.trim().toLowerCase()
      ? `${course.club_name}, ${course.name}`
      : course?.name || course?.club_name || "a course";

  const [post] = await sql(
    `SELECT id FROM feed_posts
     WHERE author_id = $1
       AND post_type = 'played_course'
       AND metadata->>'round_id' = $2
       AND deleted_at IS NULL
     ORDER BY id DESC
     LIMIT 1`,
    [authorId, String(roundId)],
  );
  const feedPostId = post?.id ?? null;

  const created = [];
  for (const friend of eligibleRows) {
    const inserted = await sql(
      `INSERT INTO course_round_tags (round_id, tagged_user_id, tagged_by_user_id, status)
       VALUES ($1, $2, $3, 'pending')
       ON CONFLICT (round_id, tagged_user_id) DO NOTHING
       RETURNING id, round_id, tagged_user_id, tagged_by_user_id, status, created_at`,
      [roundId, friend.id, authorId],
    );
    if (inserted.length) {
      created.push({
        ...inserted[0],
        name: friend.name,
        avatar: friend.avatar,
      });
      await createNotification({
        userId: friend.id,
        notificationType: "round_tag",
        fromUserId: authorId,
        message: `tagged you in a round at ${courseLabel}`,
        feedPostId,
        targetPath: "/notifications",
        eventKey: `round-tag:${roundId}:${friend.id}`,
      });
    }
  }

  return created;
}

export const TAGGED_FRIENDS_JSON_SQL = `CASE
  WHEN fp.post_type = 'played_course' AND COALESCE(fp.metadata->>'round_id','') ~ '^[0-9]+$'
  THEN COALESCE((
    SELECT json_agg(json_build_object(
      'id', tu.id,
      'name', COALESCE(NULLIF(TRIM(CONCAT_WS(' ', tu.first_name, tu.last_name)), ''), 'Golfer'),
      'first_name', COALESCE(NULLIF(TRIM(tu.first_name), ''), 'Golfer'),
      'avatar', tu.profile_photo_url
    ) ORDER BY crt.created_at ASC)
    FROM course_round_tags crt
    JOIN users tu ON tu.id = crt.tagged_user_id
    WHERE crt.round_id = (fp.metadata->>'round_id')::int
      AND crt.status = 'accepted'
      AND COALESCE(tu.is_suspended, false) = false
  ), '[]'::json)
  ELSE '[]'::json END`;

export const ACCEPTED_TAG_AUDIENCE_SQL = `(fp.post_type = 'played_course'
  AND COALESCE(fp.metadata->>'round_id','') ~ '^[0-9]+$'
  AND EXISTS (
    SELECT 1 FROM course_round_tags crt
    JOIN users tu ON tu.id = crt.tagged_user_id
    WHERE crt.round_id = (fp.metadata->>'round_id')::int
      AND crt.status = 'accepted'
      AND COALESCE(tu.is_suspended, false) = false
      AND NOT EXISTS (
        SELECT 1 FROM friendships tb
        WHERE tb.status = 'blocked'
          AND ((tb.user_id = $1 AND tb.friend_id = crt.tagged_user_id)
            OR (tb.friend_id = $1 AND tb.user_id = crt.tagged_user_id))
      )
      AND (
        crt.tagged_user_id = $1
        OR EXISTS (
          SELECT 1 FROM friendships tf
          WHERE tf.status = 'accepted'
            AND ((tf.user_id = $1 AND tf.friend_id = crt.tagged_user_id)
              OR (tf.friend_id = $1 AND tf.user_id = crt.tagged_user_id))
        )
      )
  ))`;
