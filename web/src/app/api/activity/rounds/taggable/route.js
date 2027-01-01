/**
 * GET /api/activity/rounds/taggable?tab=friends|all&q=...
 *
 * Returns golfers the authenticated user can tag in a recorded round:
 * - tab=friends: accepted friends (public or private), filtered by q
 * - tab=all:     public non-suspended, non-blocked users (private non-friends
 *                are NEVER returned), friends sorted first
 */
import sql from "@/app/api/utils/sql";
import { getSessionUserId } from "@/app/api/utils/getUserId";

export async function GET(request) {
  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const tab = String(searchParams.get("tab") || "friends").toLowerCase() === "all" ? "all" : "friends";
  const q = String(searchParams.get("q") || "").trim();
  const rawLimit = Number(searchParams.get("limit"));
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 200) : 100;
  const escaped = q.replace(/[\\%_]/g, "\\$&");
  const like = q ? `%${escaped}%` : null;

  try {
    if (tab === "friends") {
      const rows = await sql(
        `SELECT u.id,
                COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), 'Golfer') AS name,
                u.first_name,
                u.last_name,
                u.profile_photo_url AS avatar,
                u.location,
                true AS is_friend,
                COUNT(*) OVER()::int AS _total
           FROM users u
          WHERE u.id <> $1
            AND COALESCE(u.is_suspended, false) = false
            AND EXISTS (
              SELECT 1 FROM friendships f
               WHERE f.status = 'accepted'
                 AND ((f.user_id = $1 AND f.friend_id = u.id)
                   OR (f.friend_id = $1 AND f.user_id = u.id))
            )
            AND NOT EXISTS (
              SELECT 1 FROM friendships b
               WHERE b.status = 'blocked'
                 AND ((b.user_id = $1 AND b.friend_id = u.id)
                   OR (b.friend_id = $1 AND b.user_id = u.id))
            )
            AND ($2::text IS NULL OR CONCAT_WS(' ', u.first_name, u.last_name) ILIKE $2)
          ORDER BY u.first_name ASC NULLS LAST, u.last_name ASC NULLS LAST, u.id ASC
          LIMIT $3`,
        [userId, like, limit],
      );
      const total = rows[0]?._total ?? 0;
      const users = rows.map(({ _total, ...u }) => u);
      return Response.json({ tab, total, users });
    }

    // tab === "all" — public accounts only (private non-friends strictly excluded!)
    const rows = await sql(
      `SELECT u.id,
              COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), 'Golfer') AS name,
              u.first_name,
              u.last_name,
              u.profile_photo_url AS avatar,
              u.location,
              EXISTS (
                SELECT 1 FROM friendships f
                 WHERE f.status = 'accepted'
                   AND ((f.user_id = $1 AND f.friend_id = u.id)
                     OR (f.friend_id = $1 AND f.user_id = u.id))
              ) AS is_friend,
              COUNT(*) OVER()::int AS _total
         FROM users u
        WHERE u.id <> $1
          AND COALESCE(u.is_suspended, false) = false
          AND COALESCE((u.privacy_settings->>'profile_visible')::boolean, true) = true
          AND NOT EXISTS (
            SELECT 1 FROM friendships b
             WHERE b.status = 'blocked'
               AND ((b.user_id = $1 AND b.friend_id = u.id)
                 OR (b.friend_id = $1 AND b.user_id = u.id))
          )
          AND ($2::text IS NULL OR CONCAT_WS(' ', u.first_name, u.last_name) ILIKE $2)
        ORDER BY is_friend DESC, u.first_name ASC NULLS LAST, u.last_name ASC NULLS LAST, u.id ASC
        LIMIT $3`,
      [userId, like, limit],
    );
    const total = rows[0]?._total ?? 0;
    const users = rows.map(({ _total, ...u }) => u);
    return Response.json({ tab, total, users });
  } catch (error) {
    console.error("Taggable users GET error:", error);
    return Response.json({ error: "Unable to load golfers" }, { status: 500 });
  }
}
