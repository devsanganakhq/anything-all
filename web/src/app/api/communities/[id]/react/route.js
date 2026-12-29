/**
 * POST /api/communities/:id/react
 * Body: { postId, reactionType }
 * reactionType: 'like' | 'love' | 'insightful' | 'funny' | null (to remove)
 */
import sql from "@/app/api/utils/sql";
import { communityAccess } from "@/app/api/utils/communityAccess";
import { getSessionUserId } from "@/app/api/utils/getUserId";
import { createNotification } from "@/app/api/utils/createNotification";

export async function POST(request, { params }) {
  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch (err) {
    return Response.json(
      { error: err?.code === "ACCOUNT_SUSPENDED" ? "Account suspended" : "Not authenticated" },
      { status: err?.code === "ACCOUNT_SUSPENDED" ? 403 : 401 },
    );
  }

  const communityId = Number(params?.id);
  if (!Number.isSafeInteger(communityId) || communityId <= 0) {
    return Response.json({ error: "Invalid community ID" }, { status: 400 });
  }
  const body = await request.json().catch(() => null);
  const { postId, reactionType } = body || {};

  const valid = ["like", "love", "insightful", "funny"];
  if (!postId)
    return Response.json({ error: "postId required" }, { status: 400 });
  if (reactionType && !valid.includes(reactionType)) {
    return Response.json({ error: "Invalid reactionType" }, { status: 400 });
  }

  try {
    if (!(await communityAccess(communityId, userId, { memberOnly: true }))) {
      return Response.json({ error: "Post not found" }, { status: 404 });
    }
    const post = await sql(
      `SELECT cp.id, cp.user_id, cp.community_id
         FROM community_posts cp
        WHERE cp.id = $1
          AND cp.community_id = $2
          AND cp.is_deleted = false
          AND NOT EXISTS (
            SELECT 1 FROM friendships b
             WHERE b.status = 'blocked'
               AND ((b.user_id = $3 AND b.friend_id = cp.user_id)
                 OR (b.friend_id = $3 AND b.user_id = cp.user_id))
          )`,
      [postId, communityId, userId],
    );
    if (!post.length)
      return Response.json({ error: "Post not found" }, { status: 404 });

    const existing = await sql(
      `SELECT id, reaction_type FROM community_reactions WHERE post_id=$1 AND user_id=$2`,
      [postId, userId],
    );

    let reacted = false;
    let appliedType = reactionType;

    if (existing.length) {
      if (!reactionType || existing[0].reaction_type === reactionType) {
        // Toggle off
        await sql(
          `DELETE FROM community_reactions WHERE post_id=$1 AND user_id=$2`,
          [postId, userId],
        );
        // Return refreshed totals so the client doesn't need an extra refetch
        // to update the reaction chip count.
        const totals = await sql(
          `SELECT reaction_type, COUNT(*)::int AS count
            FROM community_reactions WHERE post_id=$1
            GROUP BY reaction_type`,
          [postId],
        );
        return Response.json({ reacted: false, reactionType: null, totals });
      } else {
        // Change type
        await sql(
          `UPDATE community_reactions SET reaction_type=$1 WHERE post_id=$2 AND user_id=$3`,
          [reactionType, postId, userId],
        );
        reacted = true;
      }
    } else if (reactionType) {
      await sql(
        `INSERT INTO community_reactions (post_id, user_id, reaction_type)
         VALUES ($1, $2, $3) ON CONFLICT (post_id, user_id) DO NOTHING`,
        [postId, userId, reactionType],
      );
      reacted = true;
    }

    if (reacted) {
      await createNotification({
        userId: post[0].user_id,
        notificationType: "community_post_like",
        fromUserId: userId,
        communityId: post[0].community_id || parseInt(communityId, 10),
        communityPostId: parseInt(postId, 10),
        message: "liked your community post",
        eventKey: `community-like:${parseInt(postId, 10)}:${userId}`,
      });
    }

    // Return updated totals
    const totals = await sql(
      `SELECT reaction_type, COUNT(*)::int AS count
        FROM community_reactions WHERE post_id=$1
        GROUP BY reaction_type`,
      [postId],
    );

    return Response.json({
      reacted: true,
      reactionType: appliedType,
      totals,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}
