/**
 * GET /api/rankings/collections
 *
 * Single source of truth for all ranking collections.
 * PUBLIC queries are strictly filtered to:
 *   is_active = true AND verification_status IN ('verified','manually_verified')
 *
 * Quarantined (inferred/unverified) rows are NEVER served publicly.
 * An incomplete verified collection is reported honestly — it is never
 * padded with unverified data to reach expected_size.
 */
import sql from "@/app/api/utils/sql";
import { getSessionUserIdOrNull } from "@/app/api/utils/getUserId";
import { hasRoundTagsTable } from "@/app/api/utils/roundTags";

// ── Central collection configuration ─────────────────────────────────────────
export const COLLECTION_CONFIG = [
  {
    id: "top-100-bi",
    ranking_name: "Top 100 Britain & Ireland",
    display_name: "Top 100 Britain & Ireland",
    ranking_region: "Britain & Ireland",
    ranking_source: "Top100GolfCourses.com",
    ranking_year: 2026,
    expected_size: 100,
    is_active: true,
    is_sample_data: false,
    accentColor: "gold",
    icon: "🏆",
    description:
      "The finest courses across England, Scotland, Wales and Ireland.",
  },
  {
    id: "top-100-england",
    ranking_name: "Top 100 England",
    display_name: "Top 100 England",
    ranking_region: "England",
    ranking_source: "Top100GolfCourses.com",
    ranking_year: 2026,
    expected_size: 100,
    is_active: true,
    is_sample_data: false,
    accentColor: "green",
    icon: "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
    description:
      "England's greatest courses, from the sandbelt south to the dunes of the north.",
  },
  {
    id: "top-50-scotland",
    ranking_name: "Top 50 Scotland",
    display_name: "Top 50 Scotland",
    ranking_region: "Scotland",
    ranking_source: "Top100GolfCourses.com",
    ranking_year: 2026,
    expected_size: 50,
    is_active: true,
    is_sample_data: false,
    accentColor: "purple",
    icon: "🏴󠁧󠁢󠁳󠁣󠁴󠁿",
    description:
      "Scotland's crown jewels — from Royal Dornoch to the Highlands.",
  },
  {
    id: "top-50-wales",
    ranking_name: "Top 50 Wales",
    display_name: "Top 50 Wales",
    ranking_region: "Wales",
    ranking_source: "Top100GolfCourses.com",
    ranking_year: 2026,
    expected_size: 50,
    is_active: true,
    is_sample_data: false,
    accentColor: "green",
    icon: "🏴󠁧󠁢󠁷󠁬󠁳󠁿",
    description:
      "Wales's best courses, from the dunes of Harlech to the valleys of the south.",
  },
  {
    id: "top-25-ireland",
    ranking_name: "Top 25 Island of Ireland",
    display_name: "Top 25 Island of Ireland",
    ranking_region: "Island of Ireland",
    ranking_source: "Top100GolfCourses.com",
    ranking_year: 2026,
    expected_size: 25,
    is_active: true,
    is_sample_data: false,
    accentColor: "gold",
    icon: "🇮🇪",
    description:
      "The best of the island of Ireland — Republic and Northern Ireland combined.",
  },
];

const CANONICAL_NAMES = COLLECTION_CONFIG.map((c) => c.ranking_name);
const VERIFIED_STATUSES = ["verified", "manually_verified"];

export async function GET(request) {
  try {
    const t0 = Date.now();
    const [userId, hasRoundTags] = await Promise.all([
      getSessionUserIdOrNull(request),
      hasRoundTagsTable(),
    ]);
    const { searchParams } = new URL(request.url);
    const collectionId = searchParams.get("id");
    const preview = Math.min(
      200,
      Math.max(
        1,
        parseInt(
          searchParams.get("preview") || (collectionId ? "200" : "8"),
          10,
        ),
      ),
    );

    const courseLimit = collectionId ? 200 : preview;
    const communityTopLimit = Math.min(preview, 25);

    const bestPhotoSql = `(SELECT COALESCE(cp.thumbnail_url, cp.image_url)
       FROM public.course_photos cp
      WHERE cp.course_id = c.id
        AND cp.moderation_status = 'approved'
        AND cp.deleted_at IS NULL
      ORDER BY cp.is_featured DESC, NULLIF(cp.display_order, 0) ASC NULLS LAST, cp.like_count DESC, cp.uploaded_at DESC
      LIMIT 1)`;

    const resolveCourseMedia = (row) => {
      let resolved_thumbnail_url = null;
      let media_display_type = "placeholder";
      if (row.official_profile_status === "paid" && row.official_hero_image_url) {
        resolved_thumbnail_url = row.official_hero_image_url;
        media_display_type = "official_image";
      } else if (row.community_thumbnail_url) {
        resolved_thumbnail_url = row.community_thumbnail_url;
        media_display_type = "community_photo";
      } else if (row.course_image_url) {
        resolved_thumbnail_url = row.course_image_url;
        media_display_type = "official_image";
      } else if (row.official_logo_url) {
        resolved_thumbnail_url = row.official_logo_url;
        media_display_type = "logo_card";
      }
      return { ...row, resolved_thumbnail_url, media_display_type };
    };

    const trendingCountExpr = hasRoundTags
      ? `(COUNT(DISTINCT r.id) + COUNT(DISTINCT crt.id))::int`
      : `COUNT(r.id)::int`;
    const trendingTagsJoin = hasRoundTags
      ? `LEFT JOIN public.course_round_tags crt ON crt.round_id = r.id AND crt.status = 'accepted'`
      : ``;

    // If a specific collectionId is requested, run ONLY that query; otherwise run all 6 in parallel
    const needNamed = !collectionId || COLLECTION_CONFIG.some((c) => c.id === collectionId);
    const needTopRated = !collectionId || collectionId === "community-top-rated";
    const needMostPlayed = !collectionId || collectionId === "most-played";
    const needTrending = !collectionId || collectionId === "trending";
    const needHiddenGems = !collectionId || collectionId === "hidden-gems";
    const needDestinations = !collectionId || collectionId === "golf-destinations";

    const [
      namedRows,
      topRatedRows,
      mostPlayedRows,
      trendingRows,
      hiddenGemsRows,
      destinations,
    ] = await Promise.all([
      needNamed
        ? sql(
            `SELECT
                r.ranking_name,
                COUNT(DISTINCT r.id)::int AS verified_count,
                json_agg(
                  json_build_object(
                    'position',          r.position,
                    'id',                c.id,
                    'name',              c.name,
                    'club_name',         c.club_name,
                    'display_name',      c.display_name,
                    'is_claimed',        c.is_claimed,
                    'city',              c.city,
                    'county',            c.county,
                    'country',           c.country,
                    'latitude',          c.latitude,
                    'longitude',         c.longitude,
                    'community_rating',  c.community_rating,
                    'played_count',      c.played_count,
                    'course_type',       c.course_type,
                    'holes',             c.holes,
                    'par',               c.par,
                    'official_logo_url', c.official_logo_url,
                    'verification_status', r.verification_status,
                    'research_batch',    r.research_batch,
                    'user_played',       ($4::int IS NOT NULL AND EXISTS (SELECT 1 FROM public.played_courses pc WHERE pc.user_id = $4 AND pc.course_id = c.id)),
                    'user_wishlisted',   ($4::int IS NOT NULL AND EXISTS (SELECT 1 FROM public.wishlist wl WHERE wl.user_id = $4 AND wl.course_id = c.id))
                  )
                  ORDER BY r.position NULLS LAST, c.name
                ) AS all_courses,
                (SELECT COUNT(*)::int
                 FROM public.rankings rq
                 WHERE rq.ranking_name = r.ranking_name
                   AND rq.ranking_year = ANY($2)
                   AND rq.is_active = false
                   AND rq.verification_status = 'unverified'
                ) AS unverified_count
              FROM public.rankings r
              JOIN public.courses  c ON c.id = r.course_id
              WHERE r.ranking_name = ANY($1)
                AND r.ranking_year = ANY($2)
                AND r.is_active = true
                AND r.verification_status = ANY($3)
                AND COALESCE(c.is_hidden, false) = false
              GROUP BY r.ranking_name
              ORDER BY ARRAY_POSITION($1, r.ranking_name)`,
            [
              CANONICAL_NAMES,
              COLLECTION_CONFIG.map((c) => c.ranking_year),
              VERIFIED_STATUSES,
              userId,
            ],
          )
        : Promise.resolve([]),
      needTopRated
        ? sql(
            `SELECT
                c.id, c.name, c.club_name, c.display_name, c.is_claimed, c.city, c.county, c.country,
                c.latitude, c.longitude, c.official_logo_url, c.course_image_url,
                c.official_profile_status, c.official_hero_image_url,
                ${bestPhotoSql} AS community_thumbnail_url,
                c.community_rating, c.played_count, c.course_type, c.holes, c.par,
                ($2::int IS NOT NULL AND EXISTS (SELECT 1 FROM public.played_courses pc WHERE pc.user_id = $2 AND pc.course_id = c.id)) AS user_played,
                ($2::int IS NOT NULL AND EXISTS (SELECT 1 FROM public.wishlist wl WHERE wl.user_id = $2 AND wl.course_id = c.id)) AS user_wishlisted,
                'rating' AS rank_metric, ROUND(c.community_rating::numeric, 1) AS rank_value,
                ROW_NUMBER() OVER (ORDER BY c.community_rating DESC NULLS LAST, c.played_count DESC NULLS LAST) AS position
              FROM public.courses c
              WHERE c.community_rating > 0
                AND COALESCE(c.is_hidden, false) = false
              ORDER BY c.community_rating DESC NULLS LAST, c.played_count DESC NULLS LAST
              LIMIT $1`,
            [communityTopLimit, userId],
          )
        : Promise.resolve([]),
      needMostPlayed
        ? sql(
            `SELECT
                c.id, c.name, c.club_name, c.display_name, c.is_claimed, c.city, c.county, c.country,
                c.latitude, c.longitude, c.official_logo_url, c.course_image_url,
                c.official_profile_status, c.official_hero_image_url,
                ${bestPhotoSql} AS community_thumbnail_url,
                c.community_rating, c.played_count, c.course_type, c.holes, c.par,
                ($2::int IS NOT NULL AND EXISTS (SELECT 1 FROM public.played_courses pc WHERE pc.user_id = $2 AND pc.course_id = c.id)) AS user_played,
                ($2::int IS NOT NULL AND EXISTS (SELECT 1 FROM public.wishlist wl WHERE wl.user_id = $2 AND wl.course_id = c.id)) AS user_wishlisted,
                'rounds' AS rank_metric, c.played_count AS rank_value,
                ROW_NUMBER() OVER (ORDER BY c.played_count DESC NULLS LAST, c.community_rating DESC NULLS LAST) AS position
              FROM public.courses c
              WHERE c.played_count > 0
                AND COALESCE(c.is_hidden, false) = false
              ORDER BY c.played_count DESC NULLS LAST, c.community_rating DESC NULLS LAST
              LIMIT $1`,
            [communityTopLimit, userId],
          )
        : Promise.resolve([]),
      needTrending
        ? sql(
            `SELECT
                c.id, c.name, c.club_name, c.display_name, c.is_claimed, c.city, c.county, c.country,
                c.latitude, c.longitude, c.official_logo_url, c.course_image_url,
                c.official_profile_status, c.official_hero_image_url,
                ${bestPhotoSql} AS community_thumbnail_url,
                c.community_rating, c.played_count, c.course_type, c.holes, c.par,
                ($2::int IS NOT NULL AND EXISTS (SELECT 1 FROM public.played_courses pc WHERE pc.user_id = $2 AND pc.course_id = c.id)) AS user_played,
                ($2::int IS NOT NULL AND EXISTS (SELECT 1 FROM public.wishlist wl WHERE wl.user_id = $2 AND wl.course_id = c.id)) AS user_wishlisted,
                ${trendingCountExpr} AS recent_plays,
                'recent_rounds' AS rank_metric, ${trendingCountExpr} AS rank_value,
                ROW_NUMBER() OVER (ORDER BY ${trendingCountExpr} DESC, c.community_rating DESC NULLS LAST, c.id) AS position
              FROM public.courses c
              INNER JOIN public.course_rounds r
                ON r.course_id = c.id
               AND r.date_played >= (CURRENT_DATE - INTERVAL '7 days')
               AND r.date_played <= CURRENT_DATE
              ${trendingTagsJoin}
              WHERE COALESCE(c.is_hidden, false) = false
              GROUP BY c.id
              ORDER BY ${trendingCountExpr} DESC, c.community_rating DESC NULLS LAST, c.id
              LIMIT $1`,
            [communityTopLimit, userId],
          )
        : Promise.resolve([]),
      needHiddenGems
        ? sql(
            `SELECT
                c.id, c.name, c.club_name, c.display_name, c.is_claimed, c.city, c.county, c.country,
                c.latitude, c.longitude, c.official_logo_url, c.course_image_url,
                c.official_profile_status, c.official_hero_image_url,
                ${bestPhotoSql} AS community_thumbnail_url,
                c.community_rating, c.played_count, c.course_type, c.holes, c.par,
                ($2::int IS NOT NULL AND EXISTS (SELECT 1 FROM public.played_courses pc WHERE pc.user_id = $2 AND pc.course_id = c.id)) AS user_played,
                ($2::int IS NOT NULL AND EXISTS (SELECT 1 FROM public.wishlist wl WHERE wl.user_id = $2 AND wl.course_id = c.id)) AS user_wishlisted,
                ROW_NUMBER() OVER (ORDER BY c.community_rating DESC NULLS LAST) AS position
              FROM public.courses c
              WHERE (c.played_count < 3 OR c.played_count IS NULL)
                AND COALESCE(c.is_hidden, false) = false
              ORDER BY c.community_rating DESC NULLS LAST
              LIMIT $1`,
            [preview, userId],
          )
        : Promise.resolve([]),
      needDestinations
        ? sql(`WITH destinations AS (
            SELECT CASE WHEN LOWER(TRIM(country)) IN ('usa','united states','united states of america') THEN 'USA'
              WHEN LOWER(TRIM(country)) IN ('uae','united arab emirates') THEN 'UAE' ELSE TRIM(country) END AS country,
              community_rating,latitude,longitude FROM courses WHERE country IS NOT NULL AND TRIM(country)<>'' AND COALESCE(is_hidden, false) = false
            UNION ALL SELECT 'Hawaii',community_rating,latitude,longitude FROM courses
            WHERE LOWER(TRIM(country)) IN ('usa','united states','united states of america') AND LOWER(TRIM(region))='hawaii' AND COALESCE(is_hidden, false) = false
          ) SELECT country,COUNT(*)::int AS course_count,ROUND(AVG(community_rating)::numeric,2) AS avg_rating,
           MIN(latitude) AS lat,MIN(longitude) AS lng FROM destinations GROUP BY country ORDER BY course_count DESC,country`)
        : Promise.resolve([]),
    ]);

    const topRated = topRatedRows.map(resolveCourseMedia);
    const mostPlayed = mostPlayedRows.map(resolveCourseMedia);
    const trending = trendingRows.map(resolveCourseMedia);
    const hiddenGems = hiddenGemsRows.map(resolveCourseMedia);

    const dbByName = Object.fromEntries(
      namedRows.map((r) => [r.ranking_name, r]),
    );

    const namedCollections = COLLECTION_CONFIG.map((cfg) => {
      const db = dbByName[cfg.ranking_name];
      const allCourses = Array.isArray(db?.all_courses) ? db.all_courses : [];
      const seenPositions = new Set();
      const seenIds = new Set();
      const uniqueCourses = [];
      for (const course of allCourses) {
        const positionKey =
          course.position == null
            ? `id:${course.id}`
            : `pos:${course.position}`;
        const idKey = course.id == null ? null : String(course.id);
        if (seenPositions.has(positionKey)) continue;
        if (idKey && seenIds.has(idKey)) continue;
        seenPositions.add(positionKey);
        if (idKey) seenIds.add(idKey);
        uniqueCourses.push(course);
      }
      const verifiedCount = uniqueCourses.length;
      const unverifiedCount = db ? db.unverified_count : 0;
      const isComplete = verifiedCount >= cfg.expected_size;
      const missingCount = Math.max(0, cfg.expected_size - verifiedCount);
      return {
        id: cfg.id,
        ranking_source: cfg.ranking_source,
        ranking_name: cfg.ranking_name,
        display_name: cfg.display_name,
        ranking_region: cfg.ranking_region,
        ranking_year: cfg.ranking_year,
        is_active: cfg.is_active,
        is_sample_data: false,
        expected_size: cfg.expected_size,
        verified_count: verifiedCount,
        course_count: verifiedCount,
        unverified_count: unverifiedCount,
        missing_count: missingCount,
        is_complete: isComplete,
        admin_warning:
          !isComplete && cfg.is_active
            ? `INCOMPLETE: ${verifiedCount} verified / ${cfg.expected_size} expected — ${missingCount} positions awaiting verified source data`
            : null,
        accentColor: cfg.accentColor,
        icon: cfg.icon,
        description: cfg.description,
        courses: uniqueCourses.slice(0, courseLimit),
      };
    });

    // ── 3. Assemble response ─────────────────────────────────────────────────
    const collections = [
      ...namedCollections,
      {
        id: "community-top-rated",
        ranking_source: "HEATHLAND_LINKS_COMMUNITY",
        ranking_name: "Community Top Rated",
        ranking_region: "Britain & Ireland",
        ranking_year: new Date().getFullYear(),
        is_sample_data: false,
        course_count: topRated.length,
        courses: topRated,
      },
      {
        id: "most-played",
        ranking_source: "HEATHLAND_LINKS_COMMUNITY",
        ranking_name: "Most Played",
        ranking_region: "Britain & Ireland",
        ranking_year: new Date().getFullYear(),
        is_sample_data: false,
        course_count: mostPlayed.length,
        courses: mostPlayed,
      },
      {
        id: "trending",
        ranking_source: "HEATHLAND_LINKS_COMMUNITY",
        ranking_name: "Trending",
        ranking_region: "Britain & Ireland",
        ranking_year: new Date().getFullYear(),
        is_sample_data: false,
        course_count: trending.length,
        courses: trending,
      },
      {
        id: "hidden-gems",
        ranking_source: "HEATHLAND_LINKS_COMMUNITY",
        ranking_name: "Hidden Gems",
        ranking_region: "Britain & Ireland",
        ranking_year: new Date().getFullYear(),
        is_sample_data: false,
        course_count: hiddenGems.length,
        courses: hiddenGems,
      },
      {
        id: "golf-destinations",
        ranking_source: "HEATHLAND_LINKS_COMMUNITY",
        ranking_name: "Golf Destinations",
        ranking_region: "Britain & Ireland",
        ranking_year: new Date().getFullYear(),
        is_sample_data: false,
        course_count: destinations.length,
        courses: destinations,
        is_destinations: true,
      },
    ];

    const headers = { "Server-Timing": `api;dur=${Date.now() - t0}` };
    if (collectionId) {
      const match = collections.find((c) => c.id === collectionId);
      return Response.json({ collections: match ? [match] : [] }, { headers });
    }

    return Response.json({ collections }, { headers });
  } catch (error) {
    console.error("Rankings collections error:", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}
