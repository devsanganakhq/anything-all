/**
 * POST /api/social/block — block or unblock a user.
 * Removes friendship and mutual follows. Body: { targetUserId }
 */
import sql from "@/app/api/utils/sql";
import { getSessionUserId } from "@/app/api/utils/getUserId";

export async function POST(request) {
  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid request body" }, { status: 400 });
  }
  const targetId = Number(body?.targetUserId);
  if (!Number.isSafeInteger(targetId) || targetId <= 0 || targetId === userId)
    return Response.json({ error: "Invalid targetUserId" }, { status: 400 });

  try {
    const existing = await sql(
      `SELECT id FROM friendships WHERE status='blocked' AND user_id=$1 AND friend_id=$2`,
      [userId, targetId],
    );

    if (existing.length) {
      await sql(
        `DELETE FROM friendships WHERE user_id=$1 AND friend_id=$2 AND status='blocked'`,
        [userId, targetId],
      );
      return Response.json({ blocked: false });
    }

    // Only clear non-block friendship rows (never erase targetId's own block on userId!)
    await sql(
      `DELETE FROM friendships
        WHERE ((user_id=$1 AND friend_id=$2) OR (user_id=$2 AND friend_id=$1))
          AND status <> 'blocked'`,
      [userId, targetId],
    );
    await sql(
      `DELETE FROM follows WHERE (follower_id=$1 AND followee_type='user' AND followee_id=$2) OR (follower_id=$2 AND followee_type='user' AND followee_id=$1)`,
      [userId, targetId],
    );
    await sql(
      `INSERT INTO friendships (user_id, friend_id, status)
       VALUES ($1,$2,'blocked')
       ON CONFLICT (user_id, friend_id) DO UPDATE SET status='blocked'`,
      [userId, targetId],
    );
    return Response.json({ blocked: true });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}
