/**
 * GET /api/communities/:id/members
 * Returns members grouped by role (admin → moderator → member).
 * Never exposes email addresses.
 */
import sql from "@/app/api/utils/sql";
import { communityVisible } from "@/app/api/utils/communityVisible";
import { getSessionUserIdOrNull } from "@/app/api/utils/getUserId";
import { visibleHomeClub } from "@/app/api/utils/homeClub";

export async function GET(request, { params }) {
  const userId = (await getSessionUserIdOrNull(request)) ?? 0;
  const { id } = params;
  const communityId = parseInt(id, 10);

  try {
    const visible = await sql(
      `SELECT 1 FROM communities c WHERE c.id=$1 AND ${communityVisible("c")}`,
      [communityId],
    );
    if (!visible.length)
      return Response.json({ error: "Community not found" }, { status: 404 });

    // Must be a member to see member list
    const membership = await sql(
      `SELECT role FROM community_members WHERE community_id=$1 AND user_id=$2`,
      [communityId, userId],
    );
    if (!membership.length) {
      // Check if community is public first
      const comm = await sql(
        `SELECT community_type FROM communities WHERE id=$1`,
        [communityId],
      );
      if (comm[0]?.community_type === "private") {
        return Response.json(
          { error: "Members list is private" },
          { status: 403 },
        );
      }
    }

    const canSeeStats = `(
      u.id = $2
      OR (
        COALESCE((u.privacy_settings->>'stats_visible')::boolean, true) = true
        AND (
          COALESCE((u.privacy_settings->>'profile_visible')::boolean, true) = true
          OR ($2 > 0 AND EXISTS (
            SELECT 1 FROM friendships f
            WHERE f.status = 'accepted'
              AND ((f.user_id = $2 AND f.friend_id = u.id) OR (f.user_id = u.id AND f.friend_id = $2))
          ))
        )
      )
    )`;

    const members = await sql(
      `SELECT
          u.id,
          COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), 'Golfer') AS name,
          u.profile_photo_url            AS avatar,
          CASE WHEN ${canSeeStats} THEN u.location ELSE NULL END AS location,
          ${visibleHomeClub("u", userId)}               AS home_club,
          CASE WHEN ${canSeeStats} THEN u.handicap ELSE NULL END AS handicap,
          cm.role,
          cm.joined_at,
          CASE WHEN ${canSeeStats}
            THEN (SELECT COUNT(*)::int FROM played_courses WHERE user_id=u.id)
            ELSE NULL
          END AS courses_played,
          c.created_by = u.id AS is_owner
        FROM community_members cm
        JOIN users u ON cm.user_id=u.id
        JOIN communities c ON cm.community_id=c.id
        WHERE cm.community_id=$1
          AND COALESCE(u.is_suspended, false) = false
          AND ($2 <= 0 OR NOT EXISTS (
            SELECT 1 FROM friendships fb
            WHERE fb.status = 'blocked'
              AND ((fb.user_id = $2 AND fb.friend_id = u.id) OR (fb.user_id = u.id AND fb.friend_id = $2))
          ))
        ORDER BY
          CASE cm.role WHEN 'admin' THEN 1 WHEN 'moderator' THEN 2 ELSE 3 END,
          cm.joined_at ASC`,
      [communityId, userId],
    );

    return Response.json({ members, total: members.length });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}
