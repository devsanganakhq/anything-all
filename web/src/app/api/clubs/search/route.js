/**
 * GET /api/clubs/search?q=...&limit=25
 *
 * Returns ONE deduplicated result per golf club (grouped by `hl_club_id`,
 * falling back to `(club_name, country)` when a legacy row has no `hl_club_id`).
 * Used by Home Club search and Add Member Club search so multi-course clubs
 * (e.g. Sunningdale Old + New) appear once by club name (Addition E).
 */
import sql from "@/app/api/utils/sql";

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const q = String(searchParams.get("q") || "").trim();
  const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "25", 10) || 25));

  if (q.length < 1) {
    return Response.json({ clubs: [] });
  }

  try {
    const escaped = q.replace(/[\\%_]/g, "\\$&");
    const pattern = `%${escaped}%`;
    const prefix = `${escaped}%`;

    const rows = await sql(
      `WITH matched AS (
         SELECT
           c.id,
           NULLIF(TRIM(COALESCE(c.hl_club_id, '')), '') AS hl_club_id,
           COALESCE(NULLIF(TRIM(c.club_name), ''), TRIM(c.name)) AS club_name,
           c.name AS course_name,
           c.city,
           c.county,
           c.country,
           COALESCE(
             NULLIF(LOWER(TRIM(COALESCE(c.hl_club_id, ''))), ''),
             LOWER(TRIM(COALESCE(NULLIF(TRIM(c.club_name), ''), TRIM(c.name))))
               || '||' || LOWER(TRIM(COALESCE(c.country, '')))
           ) AS club_group_key
         FROM courses c
         WHERE COALESCE(c.is_hidden, false) = false
           AND (
             COALESCE(c.club_name, '') ILIKE $1
             OR c.name ILIKE $1
             OR COALESCE(c.city, '') ILIKE $1
             OR COALESCE(c.county, '') ILIKE $1
             OR COALESCE(c.country, '') ILIKE $1
           )
       ),
       grouped AS (
         SELECT
           club_group_key,
           MIN(id)::int AS club_id,
           MAX(hl_club_id) AS hl_club_id,
           (ARRAY_AGG(club_name ORDER BY id ASC))[1] AS club_name,
           (ARRAY_AGG(city ORDER BY id ASC) FILTER (WHERE NULLIF(TRIM(city), '') IS NOT NULL))[1] AS city,
           (ARRAY_AGG(county ORDER BY id ASC) FILTER (WHERE NULLIF(TRIM(county), '') IS NOT NULL))[1] AS county,
           (ARRAY_AGG(country ORDER BY id ASC) FILTER (WHERE NULLIF(TRIM(country), '') IS NOT NULL))[1] AS country,
           COUNT(*)::int AS course_count,
           ARRAY_AGG(course_name ORDER BY course_name ASC) AS course_names
         FROM matched
         GROUP BY club_group_key
       )
       SELECT club_id, hl_club_id, club_name, city, county, country, course_count, course_names
         FROM grouped
        ORDER BY
          CASE WHEN club_name ILIKE $2 THEN 0 ELSE 1 END,
          club_name ASC
        LIMIT $3`,
      [pattern, prefix, limit],
    );

    return Response.json({ clubs: rows });
  } catch (error) {
    console.error("Club search error:", error);
    return Response.json({ error: "Failed to search clubs" }, { status: 500 });
  }
}
