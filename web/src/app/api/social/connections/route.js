/**
 * GET /api/social/connections?userId=X&type=followers|following|friends|mutual
 */
import sql from "@/app/api/utils/sql";
import { getSessionUserId } from "@/app/api/utils/getUserId";
import { activities } from "@/app/api/utils/activity/http";
import { visibleHomeClub } from "@/app/api/utils/homeClub";

export async function GET(request) {
  let viewerId;
  try {
    viewerId = await getSessionUserId(request);
  } catch {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const rawUserId = searchParams.get("userId");
  const targetId = rawUserId ? parseInt(rawUserId, 10) : viewerId;
  const type = searchParams.get("type") || "friends";
  if (!targetId || Number.isNaN(targetId))
    return Response.json({ error: "userId required" }, { status: 400 });

  try {
    const blocked = await sql(
      `SELECT 1 FROM friendships WHERE status='blocked' AND ((user_id=$1 AND friend_id=$2) OR (user_id=$2 AND friend_id=$1))`,
      [viewerId, targetId],
    );
    if (blocked.length)
      return Response.json({ error: "Not available" }, { status: 403 });
    // Another golfer's connections follow the same rule as the rest of their
    // passport: public profile, accepted friend, or yourself.
    if (!(await activities.canViewPassport(viewerId, targetId)))
      return Response.json({ error: "Passport is private" }, { status: 403 });

    let users = [];
    const statsVisibleExpr = (alias) => `(
      ${alias}.id = $2
      OR (
        COALESCE((${alias}.privacy_settings->>'stats_visible')::boolean, true) = true
        AND (
          COALESCE((${alias}.privacy_settings->>'profile_visible')::boolean, true) = true
          OR EXISTS (
            SELECT 1 FROM friendships fs
            WHERE fs.status = 'accepted'
              AND ((fs.user_id = $2 AND fs.friend_id = ${alias}.id) OR (fs.user_id = ${alias}.id AND fs.friend_id = $2))
          )
        )
      )
    )`;
    const notBlockedExpr = (alias) => `NOT EXISTS (
      SELECT 1 FROM friendships fb
      WHERE fb.status = 'blocked'
        AND ((fb.user_id = $2 AND fb.friend_id = ${alias}.id) OR (fb.user_id = ${alias}.id AND fb.friend_id = $2))
    )`;

    if (type === "friends") {
      users = await sql(
        `SELECT
            u.id,
            NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), '') AS name,
            u.profile_photo_url AS avatar,
            CASE WHEN ${statsVisibleExpr("u")} THEN u.location ELSE NULL END AS location,
            ${visibleHomeClub("u", viewerId)} AS home_club,
            f.created_at AS connected_at,
            (SELECT status FROM friendships WHERE (user_id=$2 AND friend_id=u.id) OR (user_id=u.id AND friend_id=$2) LIMIT 1) AS friendship_status,
            EXISTS(SELECT 1 FROM follows WHERE follower_id=$2 AND followee_type='user' AND followee_id=u.id) AS is_following,
            CASE WHEN ${statsVisibleExpr("u")} THEN (SELECT COUNT(*)::int FROM played_courses WHERE user_id=u.id) ELSE NULL END AS courses_played
          FROM friendships f
          JOIN users u ON u.id = (CASE WHEN f.user_id=$1 THEN f.friend_id ELSE f.user_id END)
          WHERE (f.user_id=$1 OR f.friend_id=$1)
            AND f.status='accepted'
            AND COALESCE(u.is_suspended, false) = false
            AND ${notBlockedExpr("u")}
          ORDER BY name`,
        [targetId, viewerId],
      );
    } else if (type === "followers") {
      users = await sql(
        `SELECT u.id, NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), '') AS name, u.profile_photo_url AS avatar,
            CASE WHEN ${statsVisibleExpr("u")} THEN u.location ELSE NULL END AS location,
            ${visibleHomeClub("u", viewerId)} AS home_club,
            fl.created_at AS connected_at,
            (SELECT status FROM friendships WHERE (user_id=$2 AND friend_id=u.id) OR (user_id=u.id AND friend_id=$2) LIMIT 1) AS friendship_status,
            EXISTS(SELECT 1 FROM follows WHERE follower_id=$2 AND followee_type='user' AND followee_id=u.id) AS is_following,
            CASE WHEN ${statsVisibleExpr("u")} THEN (SELECT COUNT(*)::int FROM played_courses WHERE user_id=u.id) ELSE NULL END AS courses_played
          FROM follows fl JOIN users u ON fl.follower_id=u.id
          WHERE fl.followee_type='user' AND fl.followee_id=$1
            AND COALESCE(u.is_suspended, false) = false
            AND ${notBlockedExpr("u")}
          ORDER BY name`,
        [targetId, viewerId],
      );
    } else if (type === "following") {
      users = await sql(
        `SELECT u.id, NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), '') AS name, u.profile_photo_url AS avatar,
            CASE WHEN ${statsVisibleExpr("u")} THEN u.location ELSE NULL END AS location,
            ${visibleHomeClub("u", viewerId)} AS home_club,
            fl.created_at AS connected_at,
            (SELECT status FROM friendships WHERE (user_id=$2 AND friend_id=u.id) OR (user_id=u.id AND friend_id=$2) LIMIT 1) AS friendship_status,
            EXISTS(SELECT 1 FROM follows WHERE follower_id=$2 AND followee_type='user' AND followee_id=u.id) AS is_following,
            CASE WHEN ${statsVisibleExpr("u")} THEN (SELECT COUNT(*)::int FROM played_courses WHERE user_id=u.id) ELSE NULL END AS courses_played
          FROM follows fl JOIN users u ON fl.followee_id=u.id
          WHERE fl.follower_id=$1 AND fl.followee_type='user'
            AND COALESCE(u.is_suspended, false) = false
            AND ${notBlockedExpr("u")}
          ORDER BY name`,
        [targetId, viewerId],
      );
    } else if (type === "mutual") {
      users = await sql(
        `SELECT u.id, NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), '') AS name, u.profile_photo_url AS avatar,
            CASE WHEN ${statsVisibleExpr("u")} THEN u.location ELSE NULL END AS location,
            ${visibleHomeClub("u", viewerId)} AS home_club,
            (SELECT status FROM friendships WHERE (user_id=$2 AND friend_id=u.id) OR (user_id=u.id AND friend_id=$2) LIMIT 1) AS friendship_status,
            EXISTS(SELECT 1 FROM follows WHERE follower_id=$2 AND followee_type='user' AND followee_id=u.id) AS is_following,
            CASE WHEN ${statsVisibleExpr("u")} THEN (SELECT COUNT(*)::int FROM played_courses WHERE user_id=u.id) ELSE NULL END AS courses_played
          FROM (
            SELECT friend_id AS mid FROM friendships WHERE user_id=$1 AND status='accepted'
            UNION SELECT user_id AS mid FROM friendships WHERE friend_id=$1 AND status='accepted'
          ) mf1
          JOIN (
            SELECT friend_id AS mid FROM friendships WHERE user_id=$2 AND status='accepted'
            UNION SELECT user_id AS mid FROM friendships WHERE friend_id=$2 AND status='accepted'
          ) mf2 ON mf1.mid=mf2.mid
          JOIN users u ON u.id=mf1.mid
          WHERE COALESCE(u.is_suspended, false) = false
            AND ${notBlockedExpr("u")}
          ORDER BY name`,
        [targetId, viewerId],
      );
    }

    return Response.json({ users, type });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}
