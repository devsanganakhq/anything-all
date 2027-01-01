/**
 * GET /api/user/passport-stats
 *
 * Returns a comprehensive lifetime stats payload for the Golf Passport.
 * Includes:
 *   - Headline stats (courses played, wish list, Top 100 B&I, countries, counties, reviews, achievements)
 *   - By-country breakdown
 *   - Ranking progress for each Top 100 list (played / wish list / total, no double-counting)
 *   - Achievements with unlock status
 *   - Club memberships summary
 */
import sql from "@/app/api/utils/sql";
import { getSessionUserId } from "@/app/api/utils/getUserId";
import { hasRoundTagsTable } from "@/app/api/utils/roundTags";

const VERIFIED_STATUSES = ["verified", "manually_verified"];

// Keep in sync with COLLECTION_CONFIG in rankings/collections/route.js
const TOP_RANKINGS = [
  {
    id: "top-100-bi",
    name: "Top 100 Britain & Ireland",
    ranking_year: 2026,
  },
  { id: "top-100-england", name: "Top 100 England", ranking_year: 2026 },
  { id: "top-50-scotland", name: "Top 50 Scotland", ranking_year: 2026 },
  { id: "top-50-wales", name: "Top 50 Wales", ranking_year: 2026 },
  {
    id: "top-25-ireland",
    name: "Top 25 Island of Ireland",
    ranking_year: 2026,
  },
];

export async function GET(request) {
  const t0 = Date.now();
  const USER_ID = await getSessionUserId(request);
  try {
    const hasTags = await hasRoundTagsTable();
    const roundsCountExpr = hasTags
      ? `((SELECT COUNT(*)::int FROM course_rounds WHERE user_id=$1) + (SELECT COUNT(*)::int FROM course_round_tags WHERE tagged_user_id=$1 AND status='accepted'))`
      : `(SELECT COUNT(*)::int FROM course_rounds WHERE user_id=$1)`;
    const rankingNames = TOP_RANKINGS.map((r) => r.name);
    const rankingYears = [...new Set(TOP_RANKINGS.map((r) => r.ranking_year))];

    // Run all 7 independent passport queries in parallel (single round-trip instead of 11+ sequential)
    const [
      headlineRows,
      byCountry,
      rankingRows,
      achievements,
      membershipsRaw,
      userClubRows,
      friendRows,
    ] = await Promise.all([
      sql(
        `SELECT
            (SELECT COUNT(*)::int  FROM played_courses              WHERE user_id = $1)                       AS played_count,
            (SELECT COUNT(*)::int  FROM wishlist                    WHERE user_id = $1)                       AS wishlist_count,
            (SELECT COUNT(*)::int  FROM played_courses pc
              JOIN rankings r ON r.course_id = pc.course_id
              WHERE pc.user_id = $1
                AND r.ranking_name = 'Top 100 Britain & Ireland'
                AND r.is_active = true
                AND r.verification_status = ANY($2))                                                         AS top100_bi_completed,
            (SELECT COUNT(DISTINCT CASE WHEN c.country IN ('USA','United States','United States of America') THEN 'USA' ELSE c.country END)::int
              FROM played_courses pc JOIN courses c ON c.id = pc.course_id
              WHERE pc.user_id = $1 AND c.country IS NOT NULL)                                               AS countries_played,
            (SELECT COUNT(DISTINCT c.county)::int
              FROM played_courses pc JOIN courses c ON c.id = pc.course_id
              WHERE pc.user_id = $1 AND c.county IS NOT NULL)                                                AS counties_played,
            (SELECT COUNT(*)::int FROM course_reviews WHERE user_id=$1 AND deleted_at IS NULL) AS reviews_count,
            ${roundsCountExpr} AS rounds_count,
            (SELECT COUNT(*)::int FROM curated_lists l WHERE is_published AND EXISTS(SELECT 1 FROM curated_list_courses WHERE list_id=l.id AND counts_for_completion)
             AND NOT EXISTS(SELECT 1 FROM curated_list_courses lc WHERE lc.list_id=l.id AND lc.counts_for_completion AND NOT EXISTS(SELECT 1 FROM played_courses p WHERE p.user_id=$1 AND p.course_id=lc.course_id))) AS lists_completed,
            (SELECT COUNT(*)::int FROM curated_lists WHERE is_published) AS lists_total,
            ((SELECT COUNT(*)::int FROM user_achievements WHERE user_id=$1)
             + (SELECT COUNT(*)::int FROM list_completion_awards WHERE user_id=$1 AND active)) AS achievements_unlocked`,
        [USER_ID, VERIFIED_STATUSES],
      ),
      sql(
        `SELECT
            c.country,
            COUNT(*)::int AS count
          FROM played_courses pc
          JOIN courses c ON c.id = pc.course_id
          WHERE pc.user_id = $1 AND c.country IS NOT NULL
          GROUP BY c.country
          ORDER BY count DESC`,
        [USER_ID],
      ),
      sql(
        `SELECT
            r.ranking_name,
            r.ranking_year,
            COUNT(*)::int                                                        AS total_count,
            COUNT(pc.id)::int                                                    AS played_count,
            COUNT(CASE WHEN wl.id IS NOT NULL AND pc.id IS NULL THEN 1 END)::int AS wishlist_count
          FROM rankings r
          LEFT JOIN played_courses pc
            ON pc.course_id = r.course_id AND pc.user_id = $1
          LEFT JOIN wishlist wl
            ON wl.course_id = r.course_id AND wl.user_id = $1
          WHERE r.ranking_name = ANY($2)
            AND r.ranking_year = ANY($3)
            AND r.is_active = true
            AND r.verification_status = ANY($4)
          GROUP BY r.ranking_name, r.ranking_year`,
        [USER_ID, rankingNames, rankingYears, VERIFIED_STATUSES],
      ),
      sql(
        `SELECT * FROM (
          SELECT a.id::text AS id,a.slug,a.name,a.description,a.icon_name,ua.unlocked_at
            FROM achievements a LEFT JOIN user_achievements ua ON ua.achievement_id=a.id AND ua.user_id=$1
          UNION ALL
          SELECT 'list-'||l.id::text AS id,'list-completion-'||l.id::text AS slug,
            'Completed '||l.title AS name,'Played every qualifying course in this Heathland Links list' AS description,
            'trophy' AS icon_name,aw.awarded_at AS unlocked_at
            FROM list_completion_awards aw JOIN curated_lists l ON l.id=aw.list_id
            WHERE aw.user_id=$1 AND aw.active AND l.is_published
        ) achievements ORDER BY unlocked_at DESC NULLS LAST,id ASC`,
        [USER_ID],
      ),
      sql(
        `SELECT ucm.hl_club_id, ucm.club_name, ucm.membership_type, ucm.visibility, ucm.verified_status, ucm.joined_year
          FROM user_club_memberships ucm
          WHERE ucm.user_id = $1
          ORDER BY CASE ucm.membership_type WHEN 'home' THEN 0 ELSE 1 END, ucm.display_order`,
        [USER_ID],
      ),
      sql(
        `SELECT NULLIF(TRIM(home_club_name), '') AS home_club_name FROM users WHERE id = $1`,
        [USER_ID],
      ),
      sql(
        `SELECT COUNT(*)::int AS friends_count
          FROM friendships
          WHERE (user_id = $1 OR friend_id = $1) AND status = 'accepted'`,
        [USER_ID],
      ),
    ]);

    const headline = headlineRows[0];
    const rankingByKey = new Map(
      rankingRows.map((r) => [`${r.ranking_name}::${r.ranking_year}`, r]),
    );
    const rankingProgress = TOP_RANKINGS.map(({ id, name, ranking_year }) => {
      const row = rankingByKey.get(`${name}::${ranking_year}`);
      const total = row?.total_count ?? 0;
      const played = row?.played_count ?? 0;
      const wishlist = row?.wishlist_count ?? 0;
      const pct = total > 0 ? Math.round((played / total) * 100) : 0;
      return {
        id,
        name,
        ranking_year,
        total,
        played,
        wishlist,
        unplayed: Math.max(0, total - played - wishlist),
        pct,
      };
    });

    const memberships = [...membershipsRaw];
    if (memberships.length === 0 && userClubRows[0]?.home_club_name) {
      memberships.push({
        club_name: userClubRows[0].home_club_name,
        membership_type: "home",
        visibility: "public",
        verified_status: false,
        joined_year: null,
      });
    }

    const friendRow = friendRows[0];

    return Response.json(
      {
        stats: {
          ...headline,
          friends_count: friendRow?.friends_count ?? 0,
        },
        byCountry,
        rankingProgress,
        achievements,
        memberships,
      },
      { headers: { "Server-Timing": `api;dur=${Date.now() - t0}` } },
    );
  } catch (error) {
    console.error("Passport stats error:", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}
