/**
 * POST /api/communities/:id/comments/report
 * Report someone else's community post comment.
 * Body: { commentId, reason, details? }
 */
import sql from "@/app/api/utils/sql";
import { getSessionUserId } from "@/app/api/utils/getUserId";
import { communityAccess } from "@/app/api/utils/communityAccess";

const VALID_REASONS = [
  "spam",
  "inappropriate",
  "misinformation",
  "harassment",
  "other",
];

export async function POST(request, { params }) {
  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  const communityId = Number((await params)?.id);
  if (!Number.isSafeInteger(communityId) || communityId <= 0) {
    return Response.json({ error: "Valid communityId required" }, { status: 400 });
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
    if (!(await communityAccess(communityId, userId))) {
      return Response.json({ error: "Community not available" }, { status: 403 });
    }
    const [comment] = await sql(
      `SELECT cpc.id, cpc.user_id
         FROM community_post_comments cpc
         JOIN community_posts cp ON cp.id = cpc.post_id
        WHERE cpc.id = $1 AND cp.community_id = $2
          AND cpc.deleted_at IS NULL AND cp.is_deleted = false`,
      [commentId, communityId],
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
       VALUES ('community_post_comments', $1, $2, $3, $4, 'open')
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
    console.error("Community comment report error:", error);
    return Response.json({ error: "Failed to report comment" }, { status: 500 });
  }
}
