/**
 * GET /api/friends/list?status=accepted|pending&direction=inbound|outbound
 * Returns friendships for the current user.
 */
import sql from "@/app/api/utils/sql";
import { getSessionUserId } from "@/app/api/utils/getUserId";
import { visibleHomeClub } from "@/app/api/utils/homeClub";

export async function GET(request) {
  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const status = String(searchParams.get("status") || "accepted").toLowerCase();
  const direction = String(searchParams.get("direction") || "both").toLowerCase();
  if (status !== "accepted" && status !== "pending") {
    return Response.json({ error: "Invalid status filter" }, { status: 400 });
  }

  try {
    let friends;

    if (status === "pending") {
      let whereClause;
      if (direction === "inbound")
        whereClause = `f.friend_id = $1 AND f.status = 'pending'`;
      else if (direction === "outbound")
        whereClause = `f.user_id = $1 AND f.status = 'pending'`;
      else
        whereClause = `(f.user_id = $1 OR f.friend_id = $1) AND f.status = 'pending'`;

      friends = await sql(
        `SELECT
            f.id,
            CASE WHEN f.user_id=$1 THEN f.friend_id ELSE f.user_id END AS friend_id,
            CASE WHEN f.user_id=$1 THEN COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u2.first_name, u2.last_name)), ''), 'Golfer') ELSE COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u1.first_name, u1.last_name)), ''), 'Golfer') END AS friend_name,
            CASE WHEN f.user_id=$1 THEN u2.profile_photo_url ELSE u1.profile_photo_url END AS friend_photo,
            CASE WHEN COALESCE((CASE WHEN f.user_id=$1 THEN u2.privacy_settings ELSE u1.privacy_settings END ->>'profile_visible')::boolean, true)
              THEN (CASE WHEN f.user_id=$1 THEN u2.location ELSE u1.location END) ELSE NULL END AS friend_location,
            CASE WHEN COALESCE((CASE WHEN f.user_id=$1 THEN u2.privacy_settings ELSE u1.privacy_settings END ->>'profile_visible')::boolean, true)
              THEN (CASE WHEN f.user_id=$1 THEN ${visibleHomeClub("u2", "$1")} ELSE ${visibleHomeClub("u1", "$1")} END) ELSE NULL END AS home_club,
            CASE WHEN COALESCE((CASE WHEN f.user_id=$1 THEN u2.privacy_settings ELSE u1.privacy_settings END ->>'profile_visible')::boolean, true)
              THEN (CASE WHEN f.user_id=$1 THEN u2.bio ELSE u1.bio END) ELSE NULL END AS bio,
            CASE WHEN COALESCE((CASE WHEN f.user_id=$1 THEN u2.privacy_settings ELSE u1.privacy_settings END ->>'profile_visible')::boolean, true)
                  AND COALESCE((CASE WHEN f.user_id=$1 THEN u2.privacy_settings ELSE u1.privacy_settings END ->>'stats_visible')::boolean, true)
              THEN (SELECT COUNT(*)::int FROM played_courses
                    WHERE user_id=(CASE WHEN f.user_id=$1 THEN f.friend_id ELSE f.user_id END))
              ELSE NULL END AS courses_played,
            f.user_id AS requester_id,
            f.status,
            f.created_at
          FROM friendships f
          JOIN users u1 ON f.user_id=u1.id
          JOIN users u2 ON f.friend_id=u2.id
          WHERE ${whereClause}
            AND COALESCE(u1.is_suspended, false) = false
            AND COALESCE(u2.is_suspended, false) = false
          ORDER BY f.created_at DESC`,
        [userId],
      );
    } else {
      friends = await sql(
        `SELECT
            f.id,
            CASE WHEN f.user_id=$1 THEN f.friend_id ELSE f.user_id END AS friend_id,
            CASE WHEN f.user_id=$1 THEN COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u2.first_name, u2.last_name)), ''), 'Golfer') ELSE COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u1.first_name, u1.last_name)), ''), 'Golfer') END AS friend_name,
            CASE WHEN f.user_id=$1 THEN u2.profile_photo_url ELSE u1.profile_photo_url END AS friend_photo,
            CASE WHEN f.user_id=$1 THEN u2.location ELSE u1.location END AS friend_location,
            CASE WHEN f.user_id=$1 THEN ${visibleHomeClub("u2", "$1")} ELSE ${visibleHomeClub("u1", "$1")} END AS home_club,
            CASE WHEN f.user_id=$1 THEN u2.bio ELSE u1.bio END AS bio,
            CASE WHEN COALESCE((CASE WHEN f.user_id=$1 THEN u2.privacy_settings ELSE u1.privacy_settings END ->>'stats_visible')::boolean, true)
              THEN (SELECT COUNT(*)::int FROM played_courses
                    WHERE user_id=(CASE WHEN f.user_id=$1 THEN f.friend_id ELSE f.user_id END))
              ELSE NULL END AS courses_played,
            f.status,
            f.created_at
          FROM friendships f
          JOIN users u1 ON f.user_id=u1.id
          JOIN users u2 ON f.friend_id=u2.id
          WHERE (f.user_id=$1 OR f.friend_id=$1)
            AND f.status=$2
            AND COALESCE(u1.is_suspended, false) = false
            AND COALESCE(u2.is_suspended, false) = false
          ORDER BY friend_name ASC`,
        [userId, status],
      );
    }

    return Response.json({ friends });
  } catch (error) {
    console.error("Friends list error:", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}
