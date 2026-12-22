import { feedVisibility } from "@/app/api/utils/feedVisibility";
/**
 * GET /api/feed
 *
 * Paginated social activity feed for Heathland Links.
 * Shows content from: self · accepted friends · followed users.
 * Respects all privacy settings. Never returns private/sponsored/hidden posts.
 *
 * Query params:
 *   filter   all | friends | clubs | communities | achievements
 *   page     default 1
 *   limit    default 15 (max 30)
 */
import sql from "@/app/api/utils/sql";
import { getSessionUserId } from "@/app/api/utils/getUserId";
import { visibleHomeClub } from "@/app/api/utils/homeClub";
import {
  hasRoundTagsTable,
  TAGGED_FRIENDS_JSON_SQL,
  ACCEPTED_TAG_AUDIENCE_SQL,
} from "@/app/api/utils/roundTags";

// $1 is always the viewer.
const FRIEND_OF_VIEWER = `EXISTS(SELECT 1 FROM friendships f WHERE f.status='accepted'
  AND ((f.user_id=$1 AND f.friend_id=fp.author_id) OR (f.friend_id=$1 AND f.user_id=fp.author_id)))`;
const PUBLIC_AUTHOR = `COALESCE((u.privacy_settings->>'profile_visible')::boolean,true)`;
// Shares a Home or Away club with the viewer: matched by hl_club_id first
// (Addition E), with club_id and legacy home_club_name fallback.
const SHARES_CLUB = `(
  EXISTS(SELECT 1 FROM user_club_memberships mine JOIN user_club_memberships theirs
    ON (
      (mine.hl_club_id IS NOT NULL AND theirs.hl_club_id IS NOT NULL AND LOWER(theirs.hl_club_id) = LOWER(mine.hl_club_id))
      OR (mine.club_id IS NOT NULL AND theirs.club_id = mine.club_id)
    )
   WHERE mine.user_id=$1 AND theirs.user_id=fp.author_id
     AND (theirs.visibility='public' OR ${FRIEND_OF_VIEWER}))
  OR EXISTS(SELECT 1 FROM users me WHERE me.id=$1
    AND (
      (me.home_hl_club_id IS NOT NULL AND u.home_hl_club_id IS NOT NULL AND LOWER(me.home_hl_club_id) = LOWER(u.home_hl_club_id)
        AND ${visibleHomeClub("u", "$1")} IS NOT NULL)
      OR NULLIF(LOWER(TRIM(me.home_club_name)),'') = LOWER(TRIM(${visibleHomeClub("u", "$1")}))
    ))
)`;
// A post about a club (any of its courses) that the viewer follows.
const ABOUT_FOLLOWED_CLUB = `EXISTS(SELECT 1 FROM follows fw
  JOIN courses followed ON followed.id=fw.followee_id
  JOIN courses posted ON posted.id=fp.course_id
  WHERE fw.follower_id=$1 AND fw.followee_type='course'
    AND (
      posted.id=followed.id
      OR (NULLIF(TRIM(COALESCE(followed.hl_club_id,'')),'') IS NOT NULL
        AND LOWER(TRIM(COALESCE(posted.hl_club_id,''))) = LOWER(TRIM(followed.hl_club_id)))
      OR (NULLIF(TRIM(followed.club_name),'') IS NOT NULL
        AND LOWER(posted.club_name)=LOWER(followed.club_name)
        AND posted.country IS NOT DISTINCT FROM followed.country)
    ))`;
const SHARES_COMMUNITY = `EXISTS(SELECT 1 FROM community_members mine JOIN community_members theirs
  ON theirs.community_id=mine.community_id WHERE mine.user_id=$1 AND theirs.user_id=fp.author_id)`;
const MEMBER_OF_POST_COMMUNITY = `EXISTS(SELECT 1 FROM community_members m
  WHERE m.community_id=fp.community_id AND m.user_id=$1)`;
export const ACHIEVEMENT_POST_TYPES = `('achievement','milestone','list_complete','passport_complete','ranking_progress','ranking_complete')`;

/**
 * News Feed tabs:
 *   all          own activity + friends + community posts (public author in
 *                public community for everyone; private author for members) +
 *                public profiles
 *   friends      friends only
 *   clubs        friends / public profiles sharing a Home or Away club, plus
 *                public profiles' activity on clubs you follow
 *   communities  posts inside communities the viewer has joined (both public
 *                and private authors who are members of that community)
 *   achievements achievements earned by friends / public profiles
 */
export function feedAudience(filter) {
  const others = `fp.author_id<>$1 AND (${FRIEND_OF_VIEWER} OR ${PUBLIC_AUTHOR})`;
  switch (filter) {
    case "friends":
      return `fp.author_id<>$1 AND ${FRIEND_OF_VIEWER}`;
    case "clubs":
      return `${others} AND (${SHARES_CLUB} OR (${PUBLIC_AUTHOR} AND ${ABOUT_FOLLOWED_CLUB}))`;
    case "communities":
      return `fp.community_id IS NOT NULL AND ${MEMBER_OF_POST_COMMUNITY}`;
    case "achievements":
      return `${others} AND fp.post_type IN ${ACHIEVEMENT_POST_TYPES}`;
    default:
      return `(fp.author_id=$1 OR ${FRIEND_OF_VIEWER} OR ${MEMBER_OF_POST_COMMUNITY} OR ${SHARES_COMMUNITY} OR ${PUBLIC_AUTHOR})`;
  }
}

// A review is also a round (#22): a "played" post for a round that belongs to
// a review is never shown next to that review's post.
export const REVIEW_ROUND_DUPLICATE = `NOT (fp.post_type='played_course' AND COALESCE(fp.metadata->>'round_id','') ~ '^[0-9]+$'
  AND EXISTS(SELECT 1 FROM course_rounds rr WHERE rr.id=(fp.metadata->>'round_id')::int AND rr.review_id IS NOT NULL))`;

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const filter = (searchParams.get("filter") || "all").toLowerCase();
  const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
  const limit = Math.min(
    30,
    Math.max(1, parseInt(searchParams.get("limit") || "15", 10)),
  );
  const offset = (page - 1) * limit;

  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch (err) {
    const status = err.code === "UNAUTHENTICATED" ? 401 : 500;
    return Response.json(
      { error: err.code ?? "auth_error", message: err.message },
      { status },
    );
  }

  try {
    // ── Audience per tab (client rules #14/#15) ────────────────────────────
    // feedVisibility (below) already limits every tab to the viewer's own
    // posts, friends' posts, and public posts from public profiles, so each
    // tab only narrows WHO the author is.
    const hasTags = await hasRoundTagsTable();
    const baseAudience = feedAudience(filter);
    const audience =
      hasTags && (filter === "all" || filter === "friends")
        ? `(${baseAudience} OR ${ACCEPTED_TAG_AUDIENCE_SQL})`
        : baseAudience;
    const visibility = hasTags
      ? `(${feedVisibility} OR (fp.deleted_at IS NULL AND COALESCE(u.is_suspended,false)=false AND NOT EXISTS(SELECT 1 FROM friendships b WHERE b.status='blocked' AND ((b.user_id=$1 AND b.friend_id=fp.author_id) OR (b.friend_id=$1 AND b.user_id=fp.author_id))) AND ${ACCEPTED_TAG_AUDIENCE_SQL}))`
      : feedVisibility;
    const taggedFriendsCol = hasTags
      ? `${TAGGED_FRIENDS_JSON_SQL} AS tagged_friends,`
      : `'[]'::json AS tagged_friends,`;

    // ── Main query ─────────────────────────────────────────────────────────
    const rows = await sql(
      `SELECT
          fp.id, fp.author_id, fp.post_type, fp.course_id, fp.community_id,
          fp.club_name, fp.caption, fp.metadata, fp.is_private, fp.created_at,

          -- Author
          COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), 'Golfer')  AS author_name,
          u.first_name                         AS author_first_name,
          u.profile_photo_url                  AS author_avatar,
          u.location                           AS author_location,
          CASE WHEN COALESCE((u.privacy_settings->>'profile_visible')::boolean,true)
               THEN ${visibleHomeClub("u", "$1")} ELSE NULL END AS author_home_club,

          -- Course
          CASE WHEN NULLIF(TRIM(c.club_name), '') IS NOT NULL AND LOWER(TRIM(c.club_name)) <> LOWER(TRIM(c.name)) THEN c.club_name || ', ' || c.name ELSE c.name END AS course_name,
          c.city             AS course_city,
          c.county           AS course_county,
          c.country          AS course_country,
          c.course_image_url AS course_image_url,
          c.par              AS course_par,
          c.holes            AS course_holes,

          -- Best ranking for this course
          (SELECT r2.ranking_name FROM rankings r2 WHERE r2.course_id = fp.course_id ORDER BY r2.position ASC LIMIT 1) AS top_ranking_name,
          (SELECT r3.position    FROM rankings r3 WHERE r3.course_id = fp.course_id ORDER BY r3.position ASC LIMIT 1) AS top_ranking_position,

          -- Community
          cm.name AS community_name,

          -- Review data from played_courses
          CASE WHEN fp.metadata ? 'round_id' THEN NULL WHEN fp.metadata ? 'course_review_id' THEN cr.rating ELSE pc.rating END AS rating,
          CASE WHEN fp.metadata ? 'round_id' THEN rd.comments WHEN fp.metadata ? 'course_review_id' THEN cr.review_text ELSE pc.review_text END AS review_text,
          COALESCE(rd.date_played,cr.date_played,pc.date_played) AS date_played,

          -- Reactions
          (SELECT COUNT(*)::int FROM feed_reactions WHERE post_id = fp.id)                             AS reaction_count,
          (SELECT COUNT(*)::int FROM feed_reactions WHERE post_id = fp.id AND reaction_type='like')    AS like_count,
          (SELECT COUNT(*)::int FROM feed_reactions WHERE post_id = fp.id AND reaction_type='love')    AS love_count,
          (SELECT COUNT(*)::int FROM feed_reactions WHERE post_id = fp.id AND reaction_type='celebrate') AS celebrate_count,
          (SELECT reaction_type FROM feed_reactions WHERE post_id = fp.id AND user_id = $1 LIMIT 1)    AS user_reaction,

          -- Comments
          (SELECT COUNT(*)::int FROM feed_comments WHERE post_id = fp.id AND deleted_at IS NULL) AS comment_count,

          -- Accepted tagged playing partners (Addition A)
          ${taggedFriendsCol}

          -- Primary photo: feed_post_media, else approved course photos for this round
          COALESCE(
            (SELECT media_url FROM feed_post_media WHERE post_id = fp.id AND media_type='photo' ORDER BY display_order LIMIT 1),
            (SELECT COALESCE(cp.image_url, cp.thumbnail_url)
               FROM course_photos cp
              WHERE cp.user_id = fp.author_id
                AND cp.course_id = fp.course_id
                AND cp.moderation_status = 'approved' AND cp.deleted_at IS NULL
                AND fp.post_type IN ('review', 'played_course', 'photos')
                AND (
                  (fp.metadata ? 'course_review_id' AND cp.course_review_id=(fp.metadata->>'course_review_id')::int)
                  OR (fp.metadata ? 'round_id' AND cp.round_id=(fp.metadata->>'round_id')::int)
                  OR (NOT(fp.metadata ? 'course_review_id' OR fp.metadata ? 'round_id') AND
                     ((fp.metadata ? 'review_id' AND cp.review_id=(fp.metadata->>'review_id')::int) OR (NOT(fp.metadata ? 'review_id') AND fp.post_type='photos')))
                )
              ORDER BY cp.uploaded_at DESC
              LIMIT 1)
          ) AS primary_photo,
          COALESCE(
            NULLIF((SELECT COUNT(*)::int FROM feed_post_media WHERE post_id = fp.id AND media_type='photo'), 0),
            (SELECT COUNT(*)::int FROM course_photos cp
              WHERE cp.user_id = fp.author_id
                AND cp.course_id = fp.course_id
                AND cp.moderation_status = 'approved' AND cp.deleted_at IS NULL
                AND fp.post_type IN ('review', 'played_course', 'photos')
                AND (
                  (fp.metadata ? 'course_review_id' AND cp.course_review_id=(fp.metadata->>'course_review_id')::int)
                  OR (fp.metadata ? 'round_id' AND cp.round_id=(fp.metadata->>'round_id')::int)
                  OR (NOT(fp.metadata ? 'course_review_id' OR fp.metadata ? 'round_id') AND
                     ((fp.metadata ? 'review_id' AND cp.review_id=(fp.metadata->>'review_id')::int) OR (NOT(fp.metadata ? 'review_id') AND fp.post_type='photos')))
                )),
            0
          ) AS photo_count,

          -- Up to 5 photo URLs for carousel
          COALESCE(
            (SELECT json_agg(x.media_url ORDER BY x.display_order)
             FROM (SELECT media_url, display_order FROM feed_post_media
                   WHERE post_id = fp.id AND media_type = 'photo'
                   ORDER BY display_order LIMIT 5) x),
            (SELECT json_agg(x.image_url ORDER BY x.uploaded_at DESC)
             FROM (SELECT COALESCE(cp.image_url, cp.thumbnail_url) AS image_url, cp.uploaded_at
                     FROM course_photos cp
                    WHERE cp.user_id = fp.author_id
                      AND cp.course_id = fp.course_id
                      AND cp.moderation_status = 'approved' AND cp.deleted_at IS NULL
                      AND fp.post_type IN ('review', 'played_course', 'photos')
                      AND (
                        (fp.metadata ? 'course_review_id' AND cp.course_review_id=(fp.metadata->>'course_review_id')::int)
                  OR (fp.metadata ? 'round_id' AND cp.round_id=(fp.metadata->>'round_id')::int)
                  OR (NOT(fp.metadata ? 'course_review_id' OR fp.metadata ? 'round_id') AND
                     ((fp.metadata ? 'review_id' AND cp.review_id=(fp.metadata->>'review_id')::int) OR (NOT(fp.metadata ? 'review_id') AND fp.post_type='photos')))
                      )
                    ORDER BY cp.uploaded_at DESC
                    LIMIT 5) x)
          ) AS photo_urls,

          -- Time ago
          CASE
            WHEN fp.created_at > NOW() - INTERVAL '1 minute'  THEN 'just now'
            WHEN fp.created_at > NOW() - INTERVAL '1 hour'    THEN EXTRACT(EPOCH FROM NOW()-fp.created_at)::int/60  || 'm ago'
            WHEN fp.created_at > NOW() - INTERVAL '24 hours'  THEN EXTRACT(EPOCH FROM NOW()-fp.created_at)::int/3600 || 'h ago'
            WHEN fp.created_at > NOW() - INTERVAL '7 days'    THEN EXTRACT(EPOCH FROM NOW()-fp.created_at)::int/86400 || 'd ago'
            ELSE TO_CHAR(fp.created_at, 'DD Mon')
          END AS time_ago

        FROM feed_posts fp
        JOIN users u ON fp.author_id = u.id
        LEFT JOIN courses      c  ON fp.course_id    = c.id
        LEFT JOIN communities  cm ON fp.community_id = cm.id
        LEFT JOIN LATERAL (
          SELECT rating, review_text, date_played
          FROM played_courses
          WHERE user_id = fp.author_id AND course_id = fp.course_id
          ORDER BY date_played DESC NULLS LAST, created_at DESC
          LIMIT 1
        ) pc ON true
        LEFT JOIN course_reviews cr ON cr.id=(fp.metadata->>'course_review_id')::int AND cr.deleted_at IS NULL
        LEFT JOIN course_rounds rd ON rd.id=(fp.metadata->>'round_id')::int

        WHERE ${audience}
          AND ${visibility}
          AND fp.is_sponsored = false
          AND NOT EXISTS (SELECT 1 FROM friendships blocked
            WHERE blocked.status = 'blocked'
              AND ((blocked.user_id = $1 AND blocked.friend_id = fp.author_id)
                OR (blocked.friend_id = $1 AND blocked.user_id = fp.author_id)))
          AND fp.id NOT IN (SELECT post_id FROM feed_hidden_posts WHERE user_id = $1)

          AND ${REVIEW_ROUND_DUPLICATE}

        ORDER BY fp.created_at DESC, fp.id DESC
        LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    );

    const countRows = await sql(
      `SELECT COUNT(DISTINCT fp.id)::int AS total
        FROM feed_posts fp JOIN users u ON fp.author_id = u.id
        WHERE ${audience}
          AND ${visibility}
          AND fp.is_sponsored = false
          AND NOT EXISTS (SELECT 1 FROM friendships blocked
            WHERE blocked.status = 'blocked'
              AND ((blocked.user_id = $1 AND blocked.friend_id = fp.author_id)
                OR (blocked.friend_id = $1 AND blocked.user_id = fp.author_id)))
          AND fp.id NOT IN (SELECT post_id FROM feed_hidden_posts WHERE user_id = $1)

          AND ${REVIEW_ROUND_DUPLICATE}`,
      [userId],
    );

    const total = countRows[0]?.total ?? 0;
    const hasMore = offset + rows.length < total;

    // Parse metadata + photo_urls on each post
    const posts = rows.map((p) => {
      let meta = p.metadata || {};
      if (typeof meta === "string") {
        try {
          meta = JSON.parse(meta);
        } catch {
          meta = {};
        }
      }
      let photoUrls = [];
      if (p.photo_urls) {
        try {
          photoUrls =
            typeof p.photo_urls === "string"
              ? JSON.parse(p.photo_urls)
              : p.photo_urls;
        } catch {}
      }

      let taggedFriends = [];
      if (p.tagged_friends) {
        try {
          taggedFriends =
            typeof p.tagged_friends === "string"
              ? JSON.parse(p.tagged_friends)
              : p.tagged_friends;
        } catch {}
      }

      return {
        ...p,
        metadata: meta,
        photo_urls: photoUrls.filter(Boolean),
        tagged_friends: Array.isArray(taggedFriends) ? taggedFriends : [],
        rating: p.rating
          ? Number(p.rating)
          : meta.rating
            ? Number(meta.rating)
            : null,
        review_text: p.review_text || meta.review_text || null,
        top_ranking_position: p.top_ranking_position
          ? parseInt(p.top_ranking_position)
          : null,
        author_first_name: p.author_first_name || null,
        author_home_club: p.author_home_club || null,
      };
    });

    return Response.json({ posts, page, limit, total, hasMore });
  } catch (error) {
    console.error("Feed error:", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}
