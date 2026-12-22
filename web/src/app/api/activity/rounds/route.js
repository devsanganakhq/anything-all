import sql from "@/app/api/utils/sql";
import { boundedInteger } from "@/app/api/utils/courses/scope";
import {
  activities,
  authenticated,
  passportOwner,
} from "@/app/api/utils/activity/http";
import { hasRoundTagsTable, tagFriendsOnRound } from "@/app/api/utils/roundTags";

export function POST(request) {
  return authenticated(request, async (userId) => {
    const body = await request.json();
    const round = await activities.create(userId, "round", body);
    let tagged_friends = [];
    if (!round.replayed && Array.isArray(body?.taggedFriendIds) && body.taggedFriendIds.length) {
      tagged_friends = await tagFriendsOnRound({
        roundId: round.id,
        authorId: userId,
        courseId: round.course_id,
        friendIds: body.taggedFriendIds,
      });
    }
    return Response.json(
      { round: { ...round, tagged_friends } },
      { status: 201 },
    );
  });
}

export async function GET(request) {
  try {
    const offset = boundedInteger(
      new URL(request.url).searchParams.get("offset"),
      0,
      100000,
    );
    const { viewer, owner } = await passportOwner(request);
    const hasTags = await hasRoundTagsTable();
    const rounds = hasTags
      ? await sql(
          `SELECT r.*,
                  c.name AS course_name,
                  c.club_name,
                  c.country,
                  (r.user_id <> $1) AS is_tagged,
                  CASE WHEN r.user_id <> $1
                    THEN COALESCE(NULLIF(TRIM(CONCAT_WS(' ', author.first_name, author.last_name)), ''), 'Golfer')
                    ELSE NULL END AS tagged_by_name,
                  COALESCE((
                    SELECT json_agg(json_build_object(
                      'id', tu.id,
                      'name', COALESCE(NULLIF(TRIM(CONCAT_WS(' ', tu.first_name, tu.last_name)), ''), 'Golfer'),
                      'avatar', tu.profile_photo_url
                    ) ORDER BY crt.created_at ASC)
                    FROM course_round_tags crt
                    JOIN users tu ON tu.id = crt.tagged_user_id
                    WHERE crt.round_id = r.id
                      AND crt.status = 'accepted'
                      AND COALESCE(tu.is_suspended, false) = false
                  ), '[]'::json) AS tagged_friends
           FROM course_rounds r
           JOIN courses c ON c.id = r.course_id
           JOIN users author ON author.id = r.user_id
           WHERE r.user_id = $1
              OR EXISTS (
                SELECT 1 FROM course_round_tags crt
                WHERE crt.round_id = r.id
                  AND crt.tagged_user_id = $1
                  AND crt.status = 'accepted'
              )
           ORDER BY r.date_played DESC, r.id DESC
           LIMIT 101 OFFSET $2`,
          [owner, offset],
        )
      : await sql(
          `SELECT r.*, c.name AS course_name, c.club_name, c.country,
                  false AS is_tagged, NULL::text AS tagged_by_name, '[]'::json AS tagged_friends
           FROM course_rounds r
           JOIN courses c ON c.id = r.course_id
           WHERE r.user_id = $1
           ORDER BY r.date_played DESC, r.id DESC
           LIMIT 101 OFFSET $2`,
          [owner, offset],
        );
    return Response.json({
      rounds: rounds.slice(0, 100),
      nextOffset: rounds.length > 100 ? offset + 100 : null,
      currentUserId: viewer,
    });
  } catch (error) {
    return Response.json(
      { error: "Unable to load rounds" },
      { status: error.status || 500 },
    );
  }
}
