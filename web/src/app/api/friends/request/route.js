/**
 * POST /api/friends/request  — send a friend request
 * DELETE /api/friends/request — cancel outbound pending request
 * Body: { friendId }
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

  const { friendId } = await request.json();
  if (!friendId || friendId === userId)
    return Response.json({ error: "Invalid friendId" }, { status: 400 });

  try {
    const blocked = await sql(
      `SELECT 1 FROM friendships WHERE status='blocked'
        AND ((user_id=$1 AND friend_id=$2) OR (user_id=$2 AND friend_id=$1))`,
      [userId, friendId],
    );
    if (blocked.length)
      return Response.json({ error: "Action not permitted" }, { status: 403 });

    const existing = await sql(
      `SELECT id, status FROM friendships
        WHERE (user_id=$1 AND friend_id=$2) OR (user_id=$2 AND friend_id=$1)`,
      [userId, friendId],
    );
    if (existing.length)
      return Response.json(
        { error: "Friendship already exists", status: existing[0].status },
        { status: 409 },
      );

    const [request] = await sql(
      `INSERT INTO friendships (user_id, friend_id, status) VALUES ($1, $2, 'pending') RETURNING id`,
      [userId, friendId],
    );
    // A cancelled or declined earlier request leaves its notification behind;
    // replace it so the golfer never sees the same request twice.
    await sql(
      `DELETE FROM notifications WHERE user_id=$1 AND from_user_id=$2 AND notification_type='friend_request'`,
      [friendId, userId],
    );
    await createNotification({
      userId: friendId,
      notificationType: "friend_request",
      fromUserId: userId,
      message: "sent you a friend request",
      // a retried request reuses the same row; a new request after decline gets a new id
      eventKey: `friend-request:${request.id}`,
    });
    return Response.json({ success: true });
  } catch (error) {
    // Two taps at once: the second insert hits the unique (user_id, friend_id).
    if (error.code === "23505")
      return Response.json(
        { error: "Friendship already exists", status: "pending" },
        { status: 409 },
      );
    console.error("Friend request failed", { code: error.code });
    return Response.json({ error: "Unable to send request" }, { status: 500 });
  }
}

export async function DELETE(request) {
  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  const { friendId } = await request.json();
  if (!friendId)
    return Response.json({ error: "friendId required" }, { status: 400 });
  try {
    const cancelled = await sql(
      `DELETE FROM friendships WHERE user_id=$1 AND friend_id=$2 AND status='pending' RETURNING id`,
      [userId, friendId],
    );
    if (cancelled.length)
      await sql(
        `DELETE FROM notifications WHERE user_id=$1 AND from_user_id=$2 AND notification_type='friend_request'`,
        [friendId, userId],
      );
    return Response.json({ success: true });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}
