/**
 * GET /api/social/profile/:userId
 * Public golfer profile. Respects privacy. Never exposes email.
 */
import { activities } from "@/app/api/utils/activity/http";
import sql from "@/app/api/utils/sql";
import { getSessionUserIdOrNull } from "@/app/api/utils/getUserId";
import { visibleHomeClub } from "@/app/api/utils/homeClub";
import { hasRoundTagsTable } from "@/app/api/utils/roundTags";

export async function GET(request, { params }) {
  const t0 = Date.now();
  const targetId = parseInt(params.userId, 10);
  const viewerId = await getSessionUserIdOrNull(request);
  if (!targetId || isNaN(targetId))
    return Response.json({ error: "Invalid userId" }, { status: 400 });

  try {
    // Run block check and core profile lookup in parallel (1 round-trip instead of 2)
    const [blocked, rows] = await Promise.all([
      viewerId
        ? sql(
            `SELECT 1 FROM friendships WHERE status='blocked'
              AND ((user_id=$1 AND friend_id=$2) OR (user_id=$2 AND friend_id=$1))`,
            [viewerId, targetId],
          )
        : Promise.resolve([]),
      sql(
        `SELECT
            u.id,
            COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), 'Golfer')  AS name,
            u.profile_photo_url                  AS avatar,
            u.location,
            ${visibleHomeClub("u", viewerId)}                     AS home_club,
            u.member_since,
            u.bio,
            u.privacy_settings,

            CASE WHEN (u.id=$1 OR EXISTS(SELECT 1 FROM friendships f WHERE f.status='accepted' AND ((f.user_id=$1 AND f.friend_id=u.id) OR (f.friend_id=$1 AND f.user_id=u.id))) OR COALESCE((u.privacy_settings->>'profile_visible')::boolean,true))
              THEN u.handicap ELSE NULL END AS handicap,

            CASE WHEN (u.id=$1 OR EXISTS(SELECT 1 FROM friendships f WHERE f.status='accepted' AND ((f.user_id=$1 AND f.friend_id=u.id) OR (f.friend_id=$1 AND f.user_id=u.id))) OR COALESCE((u.privacy_settings->>'profile_visible')::boolean,true))
              THEN (SELECT COUNT(*)::int FROM played_courses WHERE user_id=u.id)
              ELSE NULL END AS courses_played,

            CASE WHEN (u.id=$1 OR EXISTS(SELECT 1 FROM friendships f WHERE f.status='accepted' AND ((f.user_id=$1 AND f.friend_id=u.id) OR (f.friend_id=$1 AND f.user_id=u.id))) OR COALESCE((u.privacy_settings->>'profile_visible')::boolean,true))
              THEN (SELECT COUNT(DISTINCT CASE WHEN c.country IN ('USA','United States','United States of America') THEN 'USA' ELSE c.country END)::int
                    FROM played_courses pc JOIN courses c ON pc.course_id=c.id WHERE pc.user_id=u.id AND c.country IS NOT NULL)
              ELSE NULL END AS countries_played,

            (SELECT COUNT(*)::int FROM follows WHERE followee_type='user' AND followee_id=u.id) AS follower_count,
            (SELECT COUNT(*)::int FROM follows WHERE follower_id=u.id AND followee_type='user') AS following_count,
            (SELECT COUNT(*)::int FROM friendships WHERE (user_id=u.id OR friend_id=u.id) AND status='accepted') AS friend_count,

            (SELECT status FROM friendships
              WHERE (user_id=$1 AND friend_id=u.id) OR (user_id=u.id AND friend_id=$1) LIMIT 1) AS friendship_status,

            (SELECT user_id FROM friendships
              WHERE ((user_id=$1 AND friend_id=u.id) OR (user_id=u.id AND friend_id=$1))
                AND status='pending' LIMIT 1) AS request_initiator_id,

            EXISTS(SELECT 1 FROM follows WHERE follower_id=$1 AND followee_type='user' AND followee_id=u.id) AS is_following,

            (SELECT COUNT(*)::int FROM (
              SELECT friend_id AS mid FROM friendships WHERE user_id=$1 AND status='accepted'
              UNION SELECT user_id AS mid FROM friendships WHERE friend_id=$1 AND status='accepted'
            ) mf WHERE mid IN (
              SELECT friend_id FROM friendships WHERE user_id=u.id AND status='accepted'
              UNION SELECT user_id FROM friendships WHERE friend_id=u.id AND status='accepted'
            )) AS mutual_friends_count

          FROM users u WHERE u.id=$2 AND COALESCE(u.is_suspended,false)=false`,
        [viewerId, targetId],
      ),
    ]);

    if (blocked.length)
      return Response.json({ error: "Profile not available" }, { status: 403 });

    if (!rows.length)
      return Response.json({ error: "User not found" }, { status: 404 });

    const user = rows[0];
    const isFriend = user.friendship_status === "accepted";
    const isSelf = targetId === viewerId;
    const isVisible = user.privacy_settings?.profile_visible ?? true;

    if (!isVisible && !isFriend && !isSelf) {
      return Response.json(
        {
          profile: {
            id: user.id,
            name: user.name,
            avatar: user.avatar,
            private: true,
            is_following: user.is_following,
            friendship_status: user.friendship_status,
            request_initiator_id: user.request_initiator_id,
            is_self: isSelf,
          },
        },
        { headers: { "Server-Timing": `api;dur=${Date.now() - t0}` } },
      );
    }

    const canSeeActivity =
      (user.privacy_settings?.activity_visible ?? true) || isFriend || isSelf;
    const canSeeFriends = isSelf || isFriend;
    const hasTags = canSeeActivity ? await hasRoundTagsTable() : false;
    const roundsCountSql = hasTags
      ? `((SELECT COUNT(*)::int FROM course_rounds WHERE user_id=$1) + (SELECT COUNT(*)::int FROM course_round_tags WHERE tagged_user_id=$1 AND status='accepted'))`
      : `(SELECT COUNT(*)::int FROM course_rounds WHERE user_id=$1)`;
    const recentDateSubquery = hasTags
      ? `SELECT MAX(d) AS date_played FROM (
           SELECT r.date_played AS d FROM course_rounds r WHERE r.user_id=pc.user_id AND r.course_id=pc.course_id
           UNION ALL
           SELECT cr.date_played AS d FROM course_round_tags crt JOIN course_rounds cr ON cr.id=crt.round_id
            WHERE crt.tagged_user_id=pc.user_id AND cr.course_id=pc.course_id AND crt.status='accepted'
         ) all_dates`
      : `SELECT MAX(r.date_played) AS date_played FROM course_rounds r WHERE r.user_id=pc.user_id AND r.course_id=pc.course_id`;

    // Run all 6 remaining profile sections in parallel (1 round-trip instead of 6 serial)
    const [
      achievements,
      recentCourses,
      passportCountsRows,
      mutualFriends,
      clubMemberships,
      favourites,
    ] = await Promise.all([
      sql(
        `SELECT * FROM (
          SELECT a.id::text AS id,a.slug,a.name,a.description,a.icon_name,ua.unlocked_at
            FROM user_achievements ua JOIN achievements a ON ua.achievement_id=a.id WHERE ua.user_id=$1
          UNION ALL
          SELECT 'list-'||l.id::text,'list-completion-'||l.id::text,'Completed '||l.title,
            'Played every qualifying course in this Heathland Links list','trophy',aw.awarded_at
            FROM list_completion_awards aw JOIN curated_lists l ON l.id=aw.list_id
            WHERE aw.user_id=$1 AND aw.active AND l.is_published
        ) achievements ORDER BY unlocked_at DESC`,
        [targetId],
      ),
      canSeeActivity
        ? sql(
            `SELECT c.id, c.name, c.club_name, c.display_name, c.city, c.county, c.country,
                c.course_type, pc.rating,
                COALESCE(last.date_played, pc.date_played) AS date_played
              FROM played_courses pc JOIN courses c ON pc.course_id=c.id
              LEFT JOIN LATERAL (${recentDateSubquery}) last ON true
              WHERE pc.user_id=$1
              ORDER BY COALESCE(last.date_played, pc.date_played) DESC NULLS LAST, pc.created_at DESC
              LIMIT 5`,
            [targetId],
          )
        : Promise.resolve([]),
      canSeeActivity
        ? sql(
            `SELECT
               (SELECT COUNT(*)::int FROM played_courses WHERE user_id=$1) AS played_count,
               (SELECT COUNT(*)::int FROM wishlist WHERE user_id=$1) AS wishlist_count,
               ${roundsCountSql} AS rounds_count,
               (SELECT COUNT(*)::int FROM course_reviews WHERE user_id=$1 AND deleted_at IS NULL) AS reviews_count,
               (SELECT COUNT(*)::int FROM list_completion_awards WHERE user_id=$1 AND active) AS lists_completed,
               (SELECT COUNT(*)::int FROM curated_lists WHERE is_published) AS lists_total`,
            [targetId],
          )
        : Promise.resolve([]),
      isSelf || !viewerId
        ? Promise.resolve([])
        : sql(
            `SELECT u2.id, COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u2.first_name, u2.last_name)), ''), 'Golfer') AS name, u2.profile_photo_url AS avatar
          FROM (
            SELECT friend_id AS mid FROM friendships WHERE user_id=$1 AND status='accepted'
            UNION SELECT user_id AS mid FROM friendships WHERE friend_id=$1 AND status='accepted'
          ) mf
          JOIN users u2 ON u2.id=mf.mid
          WHERE mf.mid IN (
            SELECT friend_id FROM friendships WHERE user_id=$2 AND status='accepted'
            UNION SELECT user_id FROM friendships WHERE friend_id=$2 AND status='accepted'
          ) LIMIT 5`,
            [viewerId, targetId],
          ),
      sql(
        `SELECT
            ucm.id, ucm.club_id, ucm.hl_club_id, ucm.club_name, ucm.membership_type,
            ucm.display_order, ucm.visibility, ucm.verified_status, ucm.joined_year,
            COALESCE(c.id, c2.id) AS course_id,
            COALESCE(c.city, c2.city) AS club_city,
            COALESCE(c.country, c2.country) AS club_country
          FROM user_club_memberships ucm
          LEFT JOIN courses c ON ucm.club_id = c.id
          LEFT JOIN LATERAL (
            SELECT id, city, country FROM courses
             WHERE ucm.club_id IS NULL
               AND ucm.hl_club_id IS NOT NULL
               AND LOWER(TRIM(hl_club_id)) = LOWER(TRIM(ucm.hl_club_id))
             ORDER BY id ASC LIMIT 1
          ) c2 ON true
          WHERE ucm.user_id = $1
            AND (
              ucm.visibility = 'public'
              OR (ucm.visibility = 'friends' AND $2 = true)
              OR (ucm.visibility = 'private' AND $3 = true)
            )
          ORDER BY
            CASE ucm.membership_type WHEN 'home' THEN 0 ELSE 1 END,
            ucm.display_order ASC`,
        [targetId, canSeeFriends, isSelf],
      ),
      // Visibility was already verified above — fetch favourites directly without a redundant canViewPassport query
      sql(
        `SELECT f.position,c.id,c.name,c.club_name,c.country
           FROM passport_favourites f JOIN courses c ON c.id=f.course_id
          WHERE f.user_id=$1 ORDER BY f.position`,
        [targetId],
      ),
    ]);

    const { privacy_settings, ...publicUser } = user;
    return Response.json(
      {
        profile: { ...publicUser, private: false, is_self: isSelf },
        achievements,
        recentCourses,
        passportCounts: passportCountsRows[0] || null,
        mutualFriends,
        clubMemberships,
        favourites,
      },
      { headers: { "Server-Timing": `api;dur=${Date.now() - t0}` } },
    );
  } catch (error) {
    console.error("Profile error:", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}
