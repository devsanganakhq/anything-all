/**
 * POST /api/social/follow  — toggle follow/unfollow
 * GET  /api/social/follow  — check follow status
 * Body/params: { followeeId, followeeType, following? }  type: "user"|"course"|"community"
 * Send `following` true/false to set the state (safe to repeat). Without it the
 * call toggles, which is what already-installed app versions expect.
 */
import sql from "@/app/api/utils/sql";
import { getSessionUserId } from "@/app/api/utils/getUserId";
import { createNotification } from "@/app/api/utils/createNotification";

export async function POST(request) {
  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  const {
    followeeId: rawFolloweeId,
    followeeType = "user",
    following,
  } = await request.json();
  const followeeId = Number(rawFolloweeId);
  const validTypes = ["user", "club", "course", "community"];
  if (!Number.isSafeInteger(followeeId) || followeeId <= 0 || !validTypes.includes(followeeType))
    return Response.json(
      { error: "followeeId and valid followeeType required" },
      { status: 400 },
    );
  if (followeeType === "user" && followeeId === Number(userId))
    return Response.json({ error: "Cannot follow yourself" }, { status: 400 });

  try {
    if (followeeType === "user") {
      const blocked = await sql(
        `SELECT 1 FROM friendships WHERE status='blocked' AND ((user_id=$1 AND friend_id=$2) OR (user_id=$2 AND friend_id=$1))`,
        [userId, followeeId],
      );
      if (blocked.length)
        return Response.json(
          { error: "Action not permitted" },
          { status: 403 },
        );
    }

    const existing = await sql(
      `SELECT id FROM follows WHERE follower_id=$1 AND followee_type=$2 AND followee_id=$3`,
      [userId, followeeType, followeeId],
    );

    const follow =
      typeof following === "boolean" ? following : !existing.length;

    if (!follow) {
      await sql(
        `DELETE FROM follows WHERE follower_id=$1 AND followee_type=$2 AND followee_id=$3`,
        [userId, followeeType, followeeId],
      );
      return Response.json({ following: false });
    }

    const inserted = await sql(
      `INSERT INTO follows (follower_id, followee_type, followee_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id`,
      [userId, followeeType, followeeId],
    );

    if (followeeType === "user" && inserted.length) {
      await createNotification({
        userId: followeeId,
        notificationType: "follow",
        fromUserId: userId,
        message: "started following you",
        // One notification per follower: unfollowing and following again
        // does not send another.
        eventKey: `follow-user:${userId}`,
      });
    }

    const countRow = await sql(
      `SELECT COUNT(*)::int AS count FROM follows WHERE followee_type=$1 AND followee_id=$2`,
      [followeeType, followeeId],
    );
    return Response.json({ following: true, followerCount: countRow[0].count });
  } catch (error) {
    console.error("Follow failed", { code: error.code });
    return Response.json({ error: "Unable to update follow" }, { status: 500 });
  }
}

export async function GET(request) {
  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const followeeId = searchParams.get("followeeId");
  const followeeType = searchParams.get("followeeType") || "user";
  const validTypes = ["user", "club", "course", "community"];
  if (!followeeId || !validTypes.includes(followeeType))
    return Response.json(
      { error: "followeeId and valid followeeType required" },
      { status: 400 },
    );
  try {
    const row = await sql(
      `SELECT EXISTS(SELECT 1 FROM follows WHERE follower_id=$1 AND followee_type=$2 AND followee_id=$3) AS following`,
      [userId, followeeType, followeeId],
    );
    const countRow = await sql(
      `SELECT COUNT(*)::int AS count FROM follows WHERE followee_type=$1 AND followee_id=$2`,
      [followeeType, followeeId],
    );
    return Response.json({
      following: row[0].following,
      followerCount: countRow[0].count,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}
