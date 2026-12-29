import sql from "@/app/api/utils/sql";
import { getSessionUserId } from "@/app/api/utils/getUserId";
import { COLLECTION_CONFIG } from "@/app/api/rankings/collections/route";

const VERIFIED_STATUSES = ["verified", "manually_verified"];
const CANONICAL_NAMES = COLLECTION_CONFIG.map((c) => c.ranking_name);
const RANKING_YEARS = [
  ...new Set(COLLECTION_CONFIG.map((c) => c.ranking_year)),
];

export async function GET(request, { params }) {
  const { id } = params;

  // Guard against static paths (list/map) accidentally matching :id
  if (!id || !/^\d+$/.test(String(id))) {
    return Response.json({ error: "Course not found" }, { status: 404 });
  }

  // Authentication is optional — guests may view course pages
  let userId = null;
  try {
    userId = await getSessionUserId(request);
  } catch {}

  const t0 = Date.now();
  try {
    const course = await sql`
      SELECT * FROM courses WHERE id = ${id} AND COALESCE(is_hidden, false) = false
    `;

    if (course.length === 0) {
      return Response.json({ error: "Course not found" }, { status: 404 });
    }

    // Run all independent course-detail queries in parallel instead of 10 serial DB round-trips
    const [
      rankings,
      photos,
      reviews,
      curatedLists,
      rounds,
      categoryAverages,
      reviewStatsRows,
      recentActivity,
      followerCountRow,
      userStatusRows,
    ] = await Promise.all([
      // One verified row per public collection — duplicate imports of the
      // same list (year/source/region splits) must not appear twice.
      sql(
        `SELECT id, ranking_name, ranking_source, ranking_year, position,
                ranking_region, verification_status, source_url
         FROM (
           SELECT DISTINCT ON (ranking_name)
                  id, ranking_name, ranking_source, ranking_year, position,
                  ranking_region, verification_status, source_url
           FROM   rankings
           WHERE  course_id = $1
             AND  is_active = true
             AND  verification_status = ANY($2)
             AND  ranking_name = ANY($3)
             AND  ranking_year = ANY($4)
           ORDER BY ranking_name, ranking_year DESC, id ASC
         ) unique_rankings
         ORDER BY ranking_year DESC, position ASC`,
        [id, VERIFIED_STATUSES, CANONICAL_NAMES, RANKING_YEARS],
      ),
      sql`
        SELECT mp.*, u.first_name, u.last_name
        FROM   member_photos mp
        LEFT JOIN users u ON u.id = mp.user_id
        WHERE  mp.course_id = ${id} AND (mp.user_id IS NULL OR
          (COALESCE(u.is_suspended,false)=false
           AND NOT EXISTS(SELECT 1 FROM friendships b WHERE b.status='blocked' AND
             ((b.user_id=${userId} AND b.friend_id=mp.user_id) OR (b.friend_id=${userId} AND b.user_id=mp.user_id)))
           AND (mp.user_id=${userId} OR COALESCE((u.privacy_settings->>'profile_visible')::boolean,true)
            OR EXISTS(SELECT 1 FROM friendships f WHERE f.status='accepted' AND
              ((f.user_id=${userId} AND f.friend_id=mp.user_id) OR (f.friend_id=${userId} AND f.user_id=mp.user_id))))))
        ORDER BY mp.created_at DESC
        LIMIT 18
      `,
      sql(
        `SELECT r.*,u.first_name,u.last_name,u.profile_photo_url,
        COALESCE((SELECT json_agg(json_build_object('id',cp.id,'image_url',cp.image_url,'thumbnail_url',COALESCE(cp.thumbnail_url,cp.image_url),'caption',cp.caption) ORDER BY cp.uploaded_at,cp.id)
          FROM course_photos cp WHERE cp.course_review_id=r.id AND cp.deleted_at IS NULL AND cp.moderation_status='approved'),'[]') AS photos
        FROM course_reviews r JOIN users u ON u.id=r.user_id WHERE r.course_id=$1 AND r.deleted_at IS NULL
        AND COALESCE(u.is_suspended,false)=false AND NOT EXISTS(SELECT 1 FROM friendships WHERE status='blocked'
         AND ((user_id=$2 AND friend_id=r.user_id) OR (friend_id=$2 AND user_id=r.user_id)))
        ORDER BY r.created_at DESC,r.id DESC LIMIT 100`,
        [id, userId],
      ),
      sql(
        `SELECT l.id,l.title FROM curated_lists l JOIN curated_list_courses lc ON lc.list_id=l.id WHERE lc.course_id=$1 AND l.is_published ORDER BY l.display_order,l.id`,
        [id],
      ),
      sql(
        `SELECT r.*,u.first_name,u.last_name,u.profile_photo_url FROM course_rounds r JOIN users u ON u.id=r.user_id
        WHERE r.course_id=$1 AND COALESCE(u.is_suspended,false)=false
        AND NOT EXISTS(SELECT 1 FROM friendships b WHERE b.status='blocked' AND ((b.user_id=$2 AND b.friend_id=r.user_id) OR (b.friend_id=$2 AND b.user_id=r.user_id)))
        AND (r.user_id=$2 OR COALESCE((u.privacy_settings->>'profile_visible')::boolean,true) OR EXISTS(SELECT 1 FROM friendships f WHERE f.status='accepted' AND ((f.user_id=$2 AND f.friend_id=r.user_id) OR (f.friend_id=$2 AND f.user_id=r.user_id))))
        ORDER BY r.date_played DESC,r.id DESC LIMIT 100`,
        [id, userId],
      ),
      sql(
        `SELECT category.key, ROUND(AVG(category.value::numeric), 1)::float AS average
        FROM course_reviews r
        JOIN users u ON u.id = r.user_id
        CROSS JOIN LATERAL jsonb_each_text(r.scores) category
        WHERE r.course_id=$1 AND r.deleted_at IS NULL AND r.scores IS NOT NULL
          AND COALESCE(u.is_suspended,false)=false
          AND NOT EXISTS(SELECT 1 FROM friendships b WHERE b.status='blocked' AND ((b.user_id=$2 AND b.friend_id=r.user_id) OR (b.friend_id=$2 AND b.user_id=r.user_id)))
        GROUP BY category.key`,
        [id, userId],
      ),
      sql(
        `SELECT COUNT(*)::int AS total,
        COUNT(*) FILTER(WHERE ROUND(r.rating)=1)::int AS one,COUNT(*) FILTER(WHERE ROUND(r.rating)=2)::int AS two,
        COUNT(*) FILTER(WHERE ROUND(r.rating)=3)::int AS three,COUNT(*) FILTER(WHERE ROUND(r.rating)=4)::int AS four,
        COUNT(*) FILTER(WHERE ROUND(r.rating)=5)::int AS five
        FROM course_reviews r
        JOIN users u ON u.id = r.user_id
        WHERE r.course_id=$1 AND r.deleted_at IS NULL
          AND COALESCE(u.is_suspended,false)=false
          AND NOT EXISTS(SELECT 1 FROM friendships b WHERE b.status='blocked' AND ((b.user_id=$2 AND b.friend_id=r.user_id) OR (b.friend_id=$2 AND b.user_id=r.user_id)))`,
        [id, userId],
      ),
      sql`
        SELECT af.id, af.user_id, af.activity_type, af.created_at,
               u.first_name, u.last_name, u.profile_photo_url
        FROM   activity_feed af
        JOIN   users u ON u.id = af.user_id
        WHERE  af.course_id = ${id} AND COALESCE(u.is_suspended,false)=false
          AND (af.user_id=${userId} OR COALESCE((u.privacy_settings->>'profile_visible')::boolean,true)
            OR EXISTS(SELECT 1 FROM friendships f WHERE f.status='accepted' AND
              ((f.user_id=${userId} AND f.friend_id=af.user_id) OR (f.friend_id=${userId} AND f.user_id=af.user_id))))
          AND NOT EXISTS(SELECT 1 FROM friendships b WHERE b.status='blocked' AND
            ((b.user_id=${userId} AND b.friend_id=af.user_id) OR (b.friend_id=${userId} AND b.user_id=af.user_id)))
        ORDER  BY af.created_at DESC
        LIMIT  10
      `,
      sql`
        SELECT COUNT(*)::int AS count
        FROM   follows
        WHERE  followee_type = 'course' AND followee_id = ${id}
      `,
      userId
        ? sql(
            `SELECT
               (SELECT COUNT(*) > 0 FROM wishlist       WHERE user_id=$1 AND course_id=$2) AS wishlisted,
               (SELECT COUNT(*) > 0 FROM played_courses WHERE user_id=$1 AND course_id=$2) AS played,
               (SELECT COUNT(*) > 0 FROM follows        WHERE follower_id=$1 AND followee_type='course' AND followee_id=$2) AS following,
               (SELECT COUNT(*) > 0 FROM course_reviews WHERE user_id=$1 AND course_id=$2 AND deleted_at IS NULL) AS has_reviewed,
               (SELECT COALESCE(MAX(created_at) <= NOW()-INTERVAL '30 days',true) FROM course_reviews WHERE user_id=$1 AND course_id=$2 AND deleted_at IS NULL) AS can_review`,
            [userId, id],
          )
        : Promise.resolve([]),
    ]);

    const reviewStats = reviewStatsRows[0];
    let userStatus = { wishlisted: false, played: false, following: false, hasReviewed: false, canReview: false };
    const statusRow = userStatusRows[0];
    if (statusRow) {
      userStatus = {
        wishlisted: statusRow.wishlisted ?? false,
        played: statusRow.played ?? false,
        following: statusRow.following ?? false,
        hasReviewed: statusRow.has_reviewed ?? false,
        canReview: statusRow.can_review ?? false,
      };
    }

    return Response.json(
      {
        course: course[0],
        rankings,
        curatedLists,
        photos,
        reviews,
        rounds,
        categoryAverages,
        reviewStats,
        recentActivity,
        followerCount: followerCountRow[0]?.count ?? 0,
        userStatus,
      },
      { headers: { "Server-Timing": `api;dur=${Date.now() - t0}` } },
    );
  } catch (error) {
    console.error("Error fetching course details:", error);
    return Response.json(
      { error: "Failed to fetch course details" },
      { status: 500 },
    );
  }
}
