/**
 * Round tagging (collabs) API — Addition A.
 *
 * GET    /api/activity/rounds/:id/tags — list tags on a round
 * POST   /api/activity/rounds/:id/tags — author tags additional accepted friends
 * PATCH  /api/activity/rounds/:id/tags — tagged friend accepts or declines ({ action: 'accept'|'decline' })
 * DELETE /api/activity/rounds/:id/tags — tagged friend removes their own tag, or author removes a tagged friend
 *
 * NOTE: Accepting a tag increments the course's unified played_count (+1) so
 * club page rounds and Most Played stay identical; declining/removing subtracts (-1).
 */
import sql from "@/app/api/utils/sql";
import { getSessionUserId } from "@/app/api/utils/getUserId";
import {
  hasRoundTagsTable,
  tagFriendsOnRound,
  syncCoursePlayedCount,
} from "@/app/api/utils/roundTags";
import { activityService } from "@/app/api/utils/activity/service";

const activities = activityService(sql);

function parseRoundId(params) {
  const id = Number(params?.id);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function GET(request, { params }) {
  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }
  const roundId = parseRoundId(params);
  if (!roundId)
    return Response.json({ error: "Invalid round ID" }, { status: 400 });
  if (!(await hasRoundTagsTable()))
    return Response.json({ tags: [] });

  try {
    const [round] = await sql(
      `SELECT id, user_id FROM course_rounds WHERE id = $1`,
      [roundId],
    );
    if (!round)
      return Response.json({ error: "Round not found" }, { status: 404 });

    const isAuthor = Number(round.user_id) === Number(userId);
    if (!isAuthor) {
      const isTaggedOnRound =
        (
          await sql(
            `SELECT 1 FROM course_round_tags WHERE round_id = $1 AND tagged_user_id = $2 LIMIT 1`,
            [roundId, userId],
          )
        ).length > 0;
      if (!isTaggedOnRound && !(await activities.canViewPassport(userId, round.user_id))) {
        return Response.json({ error: "Round not found" }, { status: 404 });
      }
    }
    const tags = await sql(
      `SELECT crt.id, crt.round_id, crt.tagged_user_id AS user_id,
              crt.tagged_by_user_id, crt.status, crt.responded_at, crt.created_at,
              COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), 'Golfer') AS name,
              u.profile_photo_url AS avatar
       FROM course_round_tags crt
       JOIN users u ON u.id = crt.tagged_user_id
       WHERE crt.round_id = $1
         AND COALESCE(u.is_suspended, false) = false
         AND NOT EXISTS (
           SELECT 1 FROM friendships b
            WHERE b.status = 'blocked'
              AND ((b.user_id = $3 AND b.friend_id = crt.tagged_user_id)
                OR (b.friend_id = $3 AND b.user_id = crt.tagged_user_id))
         )
         AND ($2::boolean OR crt.status = 'accepted' OR crt.tagged_user_id = $3)
       ORDER BY crt.created_at ASC`,
      [roundId, isAuthor, userId],
    );
    return Response.json({ tags });
  } catch (error) {
    console.error("Round tags GET error:", error);
    return Response.json({ error: "Unable to load tags" }, { status: 500 });
  }
}

export async function POST(request, { params }) {
  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }
  const roundId = parseRoundId(params);
  if (!roundId)
    return Response.json({ error: "Invalid round ID" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const friendIds = body?.friendIds ?? body?.taggedFriendIds;
  if (!Array.isArray(friendIds) || !friendIds.length) {
    return Response.json({ error: "friendIds is required" }, { status: 400 });
  }

  try {
    const [round] = await sql(
      `SELECT id, user_id, course_id FROM course_rounds WHERE id = $1`,
      [roundId],
    );
    if (!round)
      return Response.json({ error: "Round not found" }, { status: 404 });
    if (Number(round.user_id) !== Number(userId))
      return Response.json({ error: "Only the round author can tag friends" }, { status: 403 });

    const tags = await tagFriendsOnRound({
      roundId: round.id,
      authorId: userId,
      courseId: round.course_id,
      friendIds,
    });
    return Response.json({ tags }, { status: 201 });
  } catch (error) {
    console.error("Round tags POST error:", error);
    return Response.json({ error: "Unable to tag friends" }, { status: 500 });
  }
}

export async function PATCH(request, { params }) {
  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }
  const roundId = parseRoundId(params);
  if (!roundId)
    return Response.json({ error: "Invalid round ID" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const action = String(body?.action || "").toLowerCase();
  if (action !== "accept" && action !== "decline") {
    return Response.json(
      { error: "action must be 'accept' or 'decline'" },
      { status: 400 },
    );
  }

  try {
    if (!(await hasRoundTagsTable())) {
      return Response.json({ error: "Round tags not available" }, { status: 404 });
    }
    const [roundRow] = await sql(
      `SELECT course_id, date_played, user_id FROM course_rounds WHERE id = $1`,
      [roundId],
    );
    if (!roundRow) {
      return Response.json({ error: "Round not found" }, { status: 404 });
    }
    if (action === "accept") {
      const blocked = await sql(
        `SELECT 1 FROM friendships
          WHERE status='blocked'
            AND ((user_id=$1 AND friend_id=$2) OR (user_id=$2 AND friend_id=$1))
          LIMIT 1`,
        [userId, roundRow.user_id],
      );
      if (blocked.length) {
        return Response.json({ error: "Cannot accept this tag" }, { status: 403 });
      }
    }
    const nextStatus = action === "accept" ? "accepted" : "declined";
    const rows = await sql(
      `UPDATE course_round_tags
       SET status = $3, responded_at = NOW()
       WHERE round_id = $1 AND tagged_user_id = $2
       RETURNING *`,
      [roundId, userId, nextStatus],
    );
    if (!rows.length) {
      return Response.json({ error: "Tag not found" }, { status: 404 });
    }

    if (roundRow?.course_id) {
      if (action === "accept") {
        await activities.syncTaggedUserPassportOnAccept(
          roundRow.course_id,
          userId,
          roundRow.date_played,
        );
      } else {
        await activities.reconcileTaggedUserPassportOnRemove(
          roundRow.course_id,
          userId,
        );
      }
    }

    // Mark the corresponding round_tag notification read
    await sql(
      `UPDATE notifications
       SET read_at = COALESCE(read_at, NOW())
       WHERE user_id = $1
         AND event_key = $2`,
      [userId, `round-tag:${roundId}:${userId}`],
    );

    return Response.json({ tag: rows[0], status: nextStatus });
  } catch (error) {
    console.error("Round tags PATCH error:", error);
    return Response.json({ error: "Unable to update tag" }, { status: 500 });
  }
}

export async function DELETE(request, { params }) {
  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }
  const roundId = parseRoundId(params);
  if (!roundId)
    return Response.json({ error: "Invalid round ID" }, { status: 400 });

  try {
    if (!(await hasRoundTagsTable())) {
      return Response.json({ removed: false }, { status: 404 });
    }
    const url = new URL(request.url);
    const body = await request.json().catch(() => ({}));
    const requestedTarget = Number(url.searchParams.get("userId") || body?.userId || userId);
    const targetUserId =
      Number.isSafeInteger(requestedTarget) && requestedTarget > 0
        ? requestedTarget
        : userId;

    if (targetUserId !== Number(userId)) {
      // Only the round author can remove another user's tag.
      const [round] = await sql(
        `SELECT user_id FROM course_rounds WHERE id = $1`,
        [roundId],
      );
      if (!round)
        return Response.json({ error: "Round not found" }, { status: 404 });
      if (Number(round.user_id) !== Number(userId))
        return Response.json({ error: "Forbidden" }, { status: 403 });
    }

    const [roundRow] = await sql(
      `SELECT course_id FROM course_rounds WHERE id = $1`,
      [roundId],
    );

    const deleted = await sql(
      `DELETE FROM course_round_tags
       WHERE round_id = $1 AND tagged_user_id = $2
       RETURNING id`,
      [roundId, targetUserId],
    );
    if (!deleted.length) {
      return Response.json({ error: "Tag not found" }, { status: 404 });
    }
    if (roundRow?.course_id) {
      await activities.reconcileTaggedUserPassportOnRemove(
        roundRow.course_id,
        targetUserId,
      );
    }
    return Response.json({ removed: true });
  } catch (error) {
    console.error("Round tags DELETE error:", error);
    return Response.json({ error: "Unable to remove tag" }, { status: 500 });
  }
}
