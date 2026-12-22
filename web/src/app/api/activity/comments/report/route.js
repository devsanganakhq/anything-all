/**
 * POST /api/activity/comments/report
 * Report someone else's activity comment.
 * Body: { commentId, reason, details? }
 */
import sql from "@/app/api/utils/sql";
import { getSessionUserId } from "@/app/api/utils/getUserId";

const VALID_REASONS = [
  "spam",
  "inappropriate",
  "misinformation",
  "harassment",
  "other",
];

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

  const commentId = Number(body?.commentId);
  const reason = String(body?.reason || "").trim().toLowerCase();
  const details =
    typeof body?.details === "string" ? body.details.trim().slice(0, 1000) : null;

  if (!Number.isSafeInteger(commentId) || commentId <= 0) {
    return Response.json({ error: "Valid commentId required" }, { status: 400 });
  }
  if (!VALID_REASONS.includes(reason)) {
    return Response.json({ error: "Invalid reason" }, { status: 400 });
  }

  try {
    const [comment] = await sql(
      `SELECT id, user_id FROM activity_comments WHERE id = $1 AND deleted_at IS NULL`,
      [commentId],
    );
    if (!comment) {
      return Response.json({ error: "Comment not found" }, { status: 404 });
    }
    if (Number(comment.user_id) === Number(userId)) {
      return Response.json(
        { error: "You cannot report your own comment" },
        { status: 400 },
      );
    }

    await sql(
      `INSERT INTO comment_reports (comment_table, comment_id, reporter_id, reason, details, status)
       VALUES ('activity_comments', $1, $2, $3, $4, 'open')
       ON CONFLICT (comment_table, comment_id, reporter_id)
       DO UPDATE SET reason = EXCLUDED.reason,
                     details = EXCLUDED.details,
                     status = 'open',
                     reviewed_by_admin_id = NULL,
                     reviewed_at = NULL,
                     resolution_note = NULL`,
      [commentId, userId, reason, details || null],
    );
    return Response.json({ success: true });
  } catch (error) {
    console.error("Activity comment report error:", error);
    return Response.json({ error: "Failed to report comment" }, { status: 500 });
  }
}
