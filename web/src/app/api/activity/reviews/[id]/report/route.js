/**
 * POST /api/activity/reviews/:id/report
 * Report a course review from the club page.
 * Body: { reason, details? }
 * reason: "spam" | "inappropriate" | "misinformation" | "harassment" | "other"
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

export async function POST(request, { params }) {
  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  const resolvedParams = await params;
  const reviewId = Number(resolvedParams?.id);
  if (!Number.isSafeInteger(reviewId) || reviewId <= 0) {
    return Response.json({ error: "Invalid review ID" }, { status: 400 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid request body" }, { status: 400 });
  }

  const reason = String(body?.reason || "").trim().toLowerCase();
  const details =
    typeof body?.details === "string" ? body.details.trim().slice(0, 1000) : null;

  if (!VALID_REASONS.includes(reason)) {
    return Response.json({ error: "Invalid report reason" }, { status: 400 });
  }

  try {
    const [review] = await sql(
      `SELECT id, user_id FROM course_reviews WHERE id = $1 AND deleted_at IS NULL`,
      [reviewId],
    );
    if (!review) {
      return Response.json({ error: "Review not found" }, { status: 404 });
    }
    if (Number(review.user_id) === Number(userId)) {
      return Response.json(
        { error: "You cannot report your own review" },
        { status: 400 },
      );
    }

    await sql(
      `INSERT INTO course_review_reports (review_id, reporter_id, reason, details, status)
       VALUES ($1, $2, $3, $4, 'open')
       ON CONFLICT (review_id, reporter_id)
       DO UPDATE SET reason = EXCLUDED.reason,
                     details = EXCLUDED.details,
                     status = 'open',
                     reviewed_by_admin_id = NULL,
                     reviewed_at = NULL,
                     resolution_note = NULL`,
      [reviewId, userId, reason, details || null],
    );

    return Response.json({ success: true });
  } catch (error) {
    console.error("Review report error:", error);
    return Response.json({ error: "Failed to submit report" }, { status: 500 });
  }
}
