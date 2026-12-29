/**
 * GET /api/courses/map
 *
 * Returns courses with valid coordinates for map rendering.
 * Auth is optional — guests see all courses, authenticated users
 * also receive user_played / user_wishlisted status.
 *
 * Media priority per course (spec §5):
 *   1. paid official hero image → media_display_type: 'official_image'
 *   2. highest-priority approved community photo (thumbnail) → 'community_photo'
 *   3. official club logo → 'club_logo'
 *   4. no image → 'placeholder'  (client renders CourseImagePlaceholder)
 *
 * Filters:
 *   ?filter=ALL | MINE | PLAYED | WISHLIST
 *     MINE — courses the signed-in user has played or saved (their golf map)
 *   ?country=Scotland
 *   ?ranking=Top 100 Britain & Ireland
 *   ?mvpOnly=true  — only courses with mvp_data_status = 'ready'
 */
import sql from "@/app/api/utils/sql";
import { courseScope, boundedInteger } from "@/app/api/utils/courses/scope";
import { getSessionUserId } from "@/app/api/utils/getUserId";
import { activities } from "@/app/api/utils/activity/http";

// Generate Uploadcare thumbnail URL
function ucThumb(url, size = 400) {
  if (!url) return null;
  if (url.includes("ucarecdn.com")) {
    return url.replace(/\/?$/, `/-/preview/${size}x${size}/-/format/webp/`);
  }
  return url;
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const filter = searchParams.get("filter") || "ALL";
  const limit = Math.max(
    1,
    boundedInteger(searchParams.get("limit"), 2000, 2000),
  );
  const offset = boundedInteger(searchParams.get("offset"), 0, 100000);
  const ranking = searchParams.get("ranking") || "";
  const mvpOnly = searchParams.get("mvpOnly") === "true";

  // Auth optional — guests get no user status
  let userId = null;
  try {
    userId = await getSessionUserId(request);
  } catch {}

  // ?userId=<golfer> shows another golfer's golf map (#7): their played /
  // saved pins, under the same privacy rule as the rest of their passport.
  const ownerParam = searchParams.get("userId");
  if (ownerParam) {
    const owner = Number(ownerParam);
    if (!Number.isSafeInteger(owner) || owner < 1)
      return Response.json({ error: "Invalid userId" }, { status: 400 });
    if (owner !== userId && !(await activities.canViewPassport(userId, owner)))
      return Response.json({ error: "Passport is private" }, { status: 403 });
    userId = owner;
  }

  // A guest has no played/saved courses, so any personal filter is empty
  // rather than "every course".
  if (!userId && filter !== "ALL") {
    return Response.json({ courses: [], total: 0 });
  }

  const t0 = Date.now();
  try {
    // ── Build WHERE conditions ─────────────────────────────────────────────
    const conditions = [
      "c.latitude  IS NOT NULL",
      "c.longitude IS NOT NULL",
      "NOT (c.latitude = 0 AND c.longitude = 0)",
      "COALESCE(c.course_status, 'active') <> 'permanently_closed'",
      "c.latitude BETWEEN -90 AND 90",
      "c.longitude BETWEEN -180 AND 180",
    ];
    // Cast as int so Neon can type a null guest userId ($1::int IS NOT NULL)
    const params = [userId]; // $1 = userId (null for guests)
    let idx = 2;

    const scope = courseScope(searchParams, "c", idx);
    conditions.push(...scope.conditions);
    params.push(...scope.params);
    idx += scope.params.length;
    if (ranking) {
      conditions.push(`EXISTS (
        SELECT 1 FROM rankings r2
        WHERE r2.course_id = c.id
          AND r2.ranking_name = $${idx++}
          AND r2.is_active = true
      )`);
      params.push(ranking);
    }
    if (mvpOnly) {
      conditions.push(`c.mvp_data_status = 'ready'`);
    }

    // ── Filter joins (authenticated only) ─────────────────────────────────
    let joinClause = "";
    if (userId && filter === "PLAYED") {
      joinClause = `JOIN played_courses pf ON pf.course_id = c.id AND pf.user_id = $1::int`;
    } else if (userId && filter === "WISHLIST") {
      joinClause = `
        JOIN wishlist wf ON wf.course_id = c.id AND wf.user_id = $1::int
        LEFT JOIN played_courses pf2 ON pf2.course_id = c.id AND pf2.user_id = $1::int`;
      conditions.push("pf2.id IS NULL");
    } else if (userId && filter === "MINE") {
      // EXISTS rather than joins so a course that is both played and saved
      // is still returned once.
      conditions.push(`(
        EXISTS (SELECT 1 FROM played_courses pm
                WHERE pm.course_id = c.id AND pm.user_id = $1::int)
        OR EXISTS (SELECT 1 FROM wishlist wm
                   WHERE wm.course_id = c.id AND wm.user_id = $1::int)
      )`);
    }

    const where = `WHERE ${conditions.join(" AND ")}`;

    // Run count, paged map query (using set-based CTE joins instead of 4 correlated subqueries per row),
    // and optional MINE summary in parallel
    const [totalRows, rows, summaryRows] = await Promise.all([
      sql(
        `SELECT COUNT(*)::int AS total, $1::int AS viewer_id FROM courses c ${joinClause} ${where}`,
        params,
      ),
      sql(
        `WITH paged AS (
          SELECT
            c.id, c.name, c.club_name, c.city, c.county, c.country,
            c.latitude, c.longitude,
            c.par, c.holes, c.course_type, c.course_status,
            c.community_rating, c.played_count, c.wishlist_count,
            c.mvp_data_status, c.mvp_missing_fields,
            c.official_profile_status, c.official_hero_image_url,
            c.official_logo_url, c.official_gallery_enabled
          FROM courses c
          ${joinClause}
          ${where}
          ORDER BY c.id
          LIMIT $${idx} OFFSET $${idx + 1}
        ),
        best_photos AS (
          SELECT DISTINCT ON (cp.course_id)
            cp.course_id,
            COALESCE(cp.thumbnail_url, cp.image_url) AS thumbnail_url
          FROM course_photos cp
          JOIN paged p ON p.id = cp.course_id
          WHERE cp.moderation_status = 'approved'
            AND cp.deleted_at IS NULL
          ORDER BY cp.course_id, cp.is_featured DESC, NULLIF(cp.display_order, 0) ASC NULLS LAST, cp.like_count DESC, cp.uploaded_at DESC
        ),
        course_rankings AS (
          SELECT
            r.course_id,
            json_agg(
              json_build_object(
                'ranking_name', r.ranking_name,
                'position',     r.position
              ) ORDER BY r.position
            ) AS rankings
          FROM rankings r
          JOIN paged p ON p.id = r.course_id
          WHERE r.is_active = true
          GROUP BY r.course_id
        ),
        user_played_ids AS (
          SELECT pc.course_id
          FROM played_courses pc
          WHERE $1::int IS NOT NULL AND pc.user_id = $1::int
        ),
        user_wishlist_ids AS (
          SELECT wl.course_id
          FROM wishlist wl
          WHERE $1::int IS NOT NULL AND wl.user_id = $1::int
        )
        SELECT
          p.*,
          bp.thumbnail_url AS community_thumbnail_url,
          (up.course_id IS NOT NULL) AS user_played,
          (uw.course_id IS NOT NULL) AS user_wishlisted,
          cr.rankings
        FROM paged p
        LEFT JOIN best_photos bp ON bp.course_id = p.id
        LEFT JOIN course_rankings cr ON cr.course_id = p.id
        LEFT JOIN user_played_ids up ON up.course_id = p.id
        LEFT JOIN user_wishlist_ids uw ON uw.course_id = p.id
        ORDER BY p.id`,
        [...params, limit, offset],
      ),
      userId && filter === "MINE" && offset === 0
        ? sql(
            `SELECT
              (SELECT COUNT(DISTINCT course_id)::int FROM played_courses WHERE user_id = $1::int) AS played,
              (SELECT COUNT(DISTINCT w.course_id)::int FROM wishlist w
                WHERE w.user_id = $1::int AND NOT EXISTS (SELECT 1 FROM played_courses p
                  WHERE p.user_id = w.user_id AND p.course_id = w.course_id)) AS saved,
              (SELECT COUNT(DISTINCT CASE WHEN c.country IN ('USA','United States','United States of America') THEN 'USA' ELSE c.country END)::int
                FROM played_courses p JOIN courses c ON c.id = p.course_id
                WHERE p.user_id = $1::int AND c.country IS NOT NULL) AS countries`,
            [userId],
          )
        : Promise.resolve([]),
    ]);

    const total = totalRows[0]?.total ?? 0;

    // ── Resolve media priority client-side fields ──────────────────────────
    const courses = rows.map((c) => {
      let resolved_thumbnail_url = null;
      let media_display_type = "placeholder";

      // Priority A — paid official hero
      if (c.official_profile_status === "paid" && c.official_hero_image_url) {
        resolved_thumbnail_url = ucThumb(c.official_hero_image_url, 400);
        media_display_type = "official_image";

        // Priority B — approved community photo
      } else if (c.community_thumbnail_url) {
        resolved_thumbnail_url = ucThumb(c.community_thumbnail_url, 400);
        media_display_type = "community_photo";

        // Priority C — official club logo
      } else if (c.official_logo_url) {
        resolved_thumbnail_url = c.official_logo_url;
        media_display_type = "club_logo";
      }

      return {
        id: c.id,
        name: c.name,
        club_name: c.club_name,
        city: c.city,
        county: c.county,
        country: c.country,
        latitude: c.latitude,
        longitude: c.longitude,
        par: c.par,
        holes: c.holes,
        course_type: c.course_type,
        course_status: c.course_status,
        community_rating: c.community_rating,
        played_count: c.played_count,
        wishlist_count: c.wishlist_count,
        mvp_data_status: c.mvp_data_status,
        mvp_missing_fields: c.mvp_missing_fields,
        official_profile_status: c.official_profile_status,
        official_logo_url: c.official_logo_url,
        resolved_thumbnail_url,
        media_display_type,
        user_played: c.user_played,
        user_wishlisted: c.user_wishlisted,
        rankings: c.rankings ?? [],
      };
    });

    const summary = summaryRows[0];

    const nextOffset = offset + courses.length;
    return Response.json(
      {
        courses,
        summary,
        total,
        hasMore: nextOffset < total,
        nextOffset: nextOffset < total ? nextOffset : null,
      },
      { headers: { "Server-Timing": `api;dur=${Date.now() - t0}` } },
    );
  } catch (error) {
    console.error("Courses map error:", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}
