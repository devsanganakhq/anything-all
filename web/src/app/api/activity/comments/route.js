/**
 * GET    /api/activity/comments?activityId=X — list activity comments
 * POST   /api/activity/comments              — create activity comment
 * PATCH  /api/activity/comments              — edit own activity comment
 * DELETE /api/activity/comments              — soft-delete own activity comment
 */
import sql from "@/app/api/utils/sql";
import { getSessionUserId } from "@/app/api/utils/getUserId";
import { createNotification } from "@/app/api/utils/createNotification";
import { activityService } from "@/app/api/utils/activity/service";

const activities = activityService(sql);

export async function GET(request) {
  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch {
    return Response.json({ error: "Sign in required" }, { status: 401 });
  }
  const { searchParams } = new URL(request.url);
  const activityId = Number(searchParams.get("activityId"));
  if (!Number.isSafeInteger(activityId) || activityId <= 0) {
    return Response.json({ error: "activityId required" }, { status: 400 });
  }

  try {
    const [act] = await sql(`SELECT id, user_id FROM activity_feed WHERE id = $1`, [activityId]);
    if (!act || !(await activities.canViewPassport(userId, act.user_id))) {
      return Response.json({ error: "Activity not found" }, { status: 404 });
    }
    const comments = await sql(
      `SELECT ac.id, ac.activity_id, ac.user_id, ac.comment_text,
              ac.created_at, ac.edited_at,
              COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), 'Golfer') AS author_name,
              u.profile_photo_url AS author_avatar
         FROM activity_comments ac
         JOIN users u ON u.id = ac.user_id
        WHERE ac.activity_id = $1
          AND ac.deleted_at IS NULL
          AND COALESCE(u.is_suspended, false) = false
          AND NOT EXISTS (
            SELECT 1 FROM friendships b
             WHERE b.status = 'blocked'
               AND ((b.user_id = $2 AND b.friend_id = ac.user_id)
                 OR (b.friend_id = $2 AND b.user_id = ac.user_id))
          )
        ORDER BY ac.created_at ASC
        LIMIT 100`,
      [activityId, userId],
    );
    return Response.json({ comments });
  } catch (error) {
    console.error("Activity comments GET error:", error);
    return Response.json({ error: "Failed to load comments" }, { status: 500 });
  }
}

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

  const activityId = Number(body?.activityId);
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!Number.isSafeInteger(activityId) || activityId <= 0 || !text || text.length > 5000) {
    return Response.json({ error: "activityId and text required" }, { status: 400 });
  }

  try {
    const [act] = await sql(`SELECT id, user_id FROM activity_feed WHERE id = $1`, [activityId]);
    if (!act || !(await activities.canViewPassport(userId, act.user_id))) {
      return Response.json({ error: "Activity not found" }, { status: 404 });
    }

    const [created] = await sql(
      `INSERT INTO activity_comments (activity_id, user_id, comment_text)
       VALUES ($1, $2, $3)
       RETURNING id, activity_id, user_id, comment_text, created_at, edited_at`,
      [activityId, userId, text],
    );

    if (act.user_id !== userId) {
      await createNotification({
        userId: act.user_id,
        notificationType: "activity_comment",
        fromUserId: userId,
        activityId,
        message: "commented on your activity",
        eventKey: `activity-comment:${created.id}`,
      });
    }

    const [author] = await sql(
      `SELECT COALESCE(NULLIF(TRIM(CONCAT_WS(' ', first_name, last_name)), ''), 'Golfer') AS author_name,
              profile_photo_url AS author_avatar
         FROM users WHERE id = $1`,
      [userId],
    );
    return Response.json({ success: true, comment: { ...created, ...author } });
  } catch (error) {
    console.error("Activity comments POST error:", error);
    return Response.json({ error: "Failed to post comment" }, { status: 500 });
  }
}

export async function PATCH(request) {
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

  const commentId = Number(body?.commentId);
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!Number.isSafeInteger(commentId) || commentId <= 0 || !text || text.length > 5000) {
    return Response.json({ error: "commentId and text required" }, { status: 400 });
  }

  try {
    const [existing] = await sql(
      `SELECT id, user_id FROM activity_comments WHERE id = $1 AND deleted_at IS NULL`,
      [commentId],
    );
    if (!existing) return Response.json({ error: "Comment not found" }, { status: 404 });
    if (Number(existing.user_id) !== Number(userId)) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }

    const [updated] = await sql(
      `UPDATE activity_comments
          SET comment_text = $1, edited_at = NOW()
        WHERE id = $2
        RETURNING id, activity_id, user_id, comment_text, created_at, edited_at`,
      [text, commentId],
    );
    return Response.json({ success: true, comment: updated });
  } catch (error) {
    console.error("Activity comments PATCH error:", error);
    return Response.json({ error: "Failed to edit comment" }, { status: 500 });
  }
}

export async function DELETE(request) {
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

  const commentId = Number(body?.commentId);
  if (!Number.isSafeInteger(commentId) || commentId <= 0) {
    return Response.json({ error: "commentId required" }, { status: 400 });
  }

  try {
    const [existing] = await sql(
      `SELECT id, user_id FROM activity_comments WHERE id = $1 AND deleted_at IS NULL`,
      [commentId],
    );
    if (!existing) return Response.json({ error: "Comment not found" }, { status: 404 });
    if (Number(existing.user_id) !== Number(userId)) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }

    await sql(`UPDATE activity_comments SET deleted_at = NOW() WHERE id = $1`, [commentId]);
    return Response.json({ success: true });
  } catch (error) {
    console.error("Activity comments DELETE error:", error);
    return Response.json({ error: "Failed to delete comment" }, { status: 500 });
  }
}
