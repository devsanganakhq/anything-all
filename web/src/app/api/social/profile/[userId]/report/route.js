/**
 * POST /api/social/profile/:userId/report
 *
 * Allows an authenticated member to report another golfer's profile for
 * admin moderation review (Moderation Queue -> Profiles tab).
 */
import sql from "@/app/api/utils/sql";
import { getSessionUserId } from "@/app/api/utils/getUserId";

const ALLOWED_REASONS = new Set([
  "inappropriate",
  "harassment",
  "spam",
  "impersonation",
  "offensive_content",
  "other",
]);

export async function POST(request, { params }) {
  let reporterId;
  try {
    reporterId = await getSessionUserId(request);
  } catch {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  const targetId = Number(params?.userId);
  if (!Number.isSafeInteger(targetId) || targetId <= 0) {
    return Response.json({ error: "Invalid user ID" }, { status: 400 });
  }
  if (targetId === Number(reporterId)) {
    return Response.json({ error: "You cannot report your own profile" }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const rawReason = String(body?.reason || "").trim().toLowerCase();
  const reason = ALLOWED_REASONS.has(rawReason)
    ? rawReason
    : rawReason.length > 0 && rawReason.length <= 100
      ? rawReason
      : null;
  if (!reason) {
    return Response.json({ error: "A report reason is required" }, { status: 400 });
  }
  const details = body?.details ? String(body.details).trim().slice(0, 1000) : null;

  try {
    const [target] = await sql(
      `SELECT id FROM users WHERE id = $1 AND COALESCE(is_suspended, false) = false`,
      [targetId],
    );
    if (!target) {
      return Response.json({ error: "User not found" }, { status: 404 });
    }

    const [tbl] = await sql(`SELECT to_regclass('public.user_profile_reports') AS tbl`);
    if (!tbl?.tbl) {
      return Response.json({ error: "Profile reporting not initialized" }, { status: 503 });
    }

    const inserted = await sql(
      `INSERT INTO user_profile_reports (reported_user_id, reporter_id, reason, details)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (reported_user_id, reporter_id) WHERE status = 'open' DO NOTHING
       RETURNING id, status, created_at`,
      [targetId, reporterId, reason, details],
    );

    if (!inserted.length) {
      return Response.json({
        reported: true,
        duplicate: true,
        message: "You have already reported this profile. Our team is reviewing it.",
      });
    }

    return Response.json(
      {
        reported: true,
        duplicate: false,
        report: inserted[0],
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("Report user profile error:", error);
    return Response.json({ error: "Unable to submit report" }, { status: 500 });
  }
}
