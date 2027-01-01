/**
 * GET /api/communities/list
 * Params: filter (my|discover|all), q (search), category
 */
import sql from "@/app/api/utils/sql";
import { communityVisible } from "@/app/api/utils/communityVisible";
import { canCreateCommunities } from "@/app/api/utils/canCreateCommunities";
import { getSessionUserIdOrNull } from "@/app/api/utils/getUserId";
import { ensureCommunityJoinRequestsTable } from "@/app/api/utils/ensureCommunityJoinRequestsTable";

export async function GET(request) {
  const userId = (await getSessionUserIdOrNull(request)) ?? 0;
  const { searchParams } = new URL(request.url);
  const filter = searchParams.get("filter") || "all";
  const q = (searchParams.get("q") || "").trim();
  const category = (searchParams.get("category") || "").trim() || null;
  const searchPattern = q ? `%${q.replace(/[\\%_]/g, "\\$&")}%` : null;

  const searchClause = `AND ($2::text IS NULL OR c.name ILIKE $2 ESCAPE '\\' OR COALESCE(c.description,'') ILIKE $2 ESCAPE '\\')`;
  const categoryClause = `AND ($3::text IS NULL OR c.category = $3)`;

  const pendingClause =
    userId > 0
      ? `EXISTS(SELECT 1 FROM community_join_requests WHERE community_id=c.id AND user_id=$1 AND status='pending') AS join_request_pending`
      : `false AS join_request_pending`;

  try {
    await ensureCommunityJoinRequestsTable();

    let communities;

    if (filter === "my") {
      communities = await sql(
        `SELECT * FROM (
            SELECT
              c.*,
              cm.role,
              cm.joined_at,
              (SELECT COUNT(*)::int FROM community_members WHERE community_id=c.id) AS member_count,
              (SELECT COUNT(*)::int FROM community_posts  WHERE community_id=c.id AND created_at > NOW()-INTERVAL'7 days' AND is_deleted=false) AS recent_posts,
              (SELECT MAX(created_at) FROM community_posts  WHERE community_id=c.id AND is_deleted=false) AS last_post_at,
              (SELECT MAX(created_at) FROM community_chat_messages WHERE community_id=c.id AND is_deleted=false) AS last_chat_at,
              ${pendingClause}
            FROM communities c
            JOIN community_members cm ON c.id=cm.community_id
            WHERE cm.user_id=$1 AND ${communityVisible("c")} ${searchClause} ${categoryClause}
          ) ranked
          ORDER BY GREATEST(COALESCE(last_post_at, created_at), COALESCE(last_chat_at, created_at)) DESC`,
        [userId, searchPattern, category],
      );
    } else if (filter === "discover") {
      communities = await sql(
        `SELECT
            c.*,
            (SELECT COUNT(*)::int FROM community_members WHERE community_id=c.id) AS member_count,
            (SELECT COUNT(*)::int FROM community_posts  WHERE community_id=c.id AND created_at > NOW()-INTERVAL'7 days' AND is_deleted=false) AS recent_posts,
            false AS is_member,
            NULL  AS role,
            ${pendingClause}
          FROM communities c
          WHERE NOT EXISTS(SELECT 1 FROM community_members WHERE community_id=c.id AND user_id=$1)
            AND ${communityVisible("c")}
            ${searchClause} ${categoryClause}
          ORDER BY (SELECT COUNT(*)::int FROM community_members WHERE community_id=c.id) DESC
          LIMIT 30`,
        [userId, searchPattern, category],
      );
    } else {
      communities = await sql(
        `SELECT
            c.*,
            (SELECT COUNT(*)::int FROM community_members WHERE community_id=c.id) AS member_count,
            (SELECT COUNT(*)::int FROM community_posts  WHERE community_id=c.id AND created_at > NOW()-INTERVAL'7 days' AND is_deleted=false) AS recent_posts,
            EXISTS(SELECT 1 FROM community_members WHERE community_id=c.id AND user_id=$1) AS is_member,
            (SELECT role FROM community_members WHERE community_id=c.id AND user_id=$1 LIMIT 1) AS role,
            ${pendingClause}
          FROM communities c
          WHERE ${communityVisible("c")} ${searchClause} ${categoryClause}
          ORDER BY (SELECT COUNT(*)::int FROM community_members WHERE community_id=c.id) DESC
          LIMIT 50`,
        [userId, searchPattern, category],
      );
    }

    // Tells the app whether to open the create form or the premium message.
    const can_create = await canCreateCommunities(userId);
    // Chips on the Communities screen: only categories that still have a visible community.
    const categoryRows = await sql(
      `SELECT DISTINCT c.category FROM communities c
        WHERE ${communityVisible("c")} AND NULLIF(TRIM(c.category), '') IS NOT NULL
        ORDER BY c.category`,
    );
    return Response.json({
      communities,
      can_create,
      categories: categoryRows.map((r) => r.category),
    });
  } catch (error) {
    console.error("Communities list error:", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}
