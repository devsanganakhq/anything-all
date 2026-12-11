import {
  invalid,
  positiveId,
  scoreReview,
  LIST_CATEGORIES,
  photoUrls,
} from "./validation";
import { brandingService } from "../branding";
// Curated-list source metadata comes from the client workbooks and includes
// import/verification bookkeeping. Golfers only see the fields the app renders,
// and notes written for the data team (master-record matching, candidate
// benches) are withheld; price, tie and history notes stay visible.
const PUBLIC_LIST_FIELDS = ["notes", "price_rank", "fee_amount_native", "fee_currency",
  "host_years", "times_hosted", "first_host_year", "last_host_year", "venue_status"];
const INTERNAL_NOTE = /\b(country master|USA master|master (ID|record|correction)|Candidate_Bench|deterministically)\b/i;
export function publicListMetadata(metadata) {
  const out = {};
  for (const key of PUBLIC_LIST_FIELDS)
    if (metadata?.[key] != null) out[key] = metadata[key];
  if (typeof out.notes === "string" && INTERNAL_NOTE.test(out.notes)) delete out.notes;
  return out;
}

export function listService(sql) {
  async function collections(userId = null) {
    const rows = await sql(
      `SELECT l.*,
   (SELECT COUNT(*)::int FROM curated_list_courses lc LEFT JOIN courses c ON c.id=lc.course_id WHERE lc.list_id=l.id AND lc.counts_for_completion AND (c.id IS NULL OR COALESCE(c.is_hidden,false)=false)) AS total,
   (SELECT COUNT(*)::int FROM curated_list_courses lc LEFT JOIN courses c ON c.id=lc.course_id JOIN played_courses pc ON pc.course_id=lc.course_id AND pc.user_id=$1 WHERE lc.list_id=l.id AND lc.counts_for_completion AND (c.id IS NULL OR COALESCE(c.is_hidden,false)=false)) AS played,
   -- Same rule as the list's own page, so both show the same score (S30).
   (SELECT AVG(r.rating) FROM list_reviews r JOIN users ru ON ru.id=r.user_id WHERE r.list_id=l.id AND r.hidden_at IS NULL AND NOT COALESCE(ru.is_suspended,false)
     AND NOT EXISTS(SELECT 1 FROM friendships WHERE status='blocked' AND ((user_id=$1 AND friend_id=r.user_id) OR (friend_id=$1 AND user_id=r.user_id)))
     AND (r.user_id=$1 OR COALESCE((ru.privacy_settings->>'profile_visible')::boolean,true)
       OR EXISTS(SELECT 1 FROM friendships WHERE status='accepted' AND ((user_id=$1 AND friend_id=r.user_id) OR (friend_id=$1 AND user_id=r.user_id))))) AS rating,
   (SELECT COUNT(*)::int FROM list_reviews r JOIN users ru ON ru.id=r.user_id WHERE r.list_id=l.id AND r.hidden_at IS NULL AND NOT COALESCE(ru.is_suspended,false)
     AND NOT EXISTS(SELECT 1 FROM friendships WHERE status='blocked' AND ((user_id=$1 AND friend_id=r.user_id) OR (friend_id=$1 AND user_id=r.user_id)))
     AND (r.user_id=$1 OR COALESCE((ru.privacy_settings->>'profile_visible')::boolean,true)
       OR EXISTS(SELECT 1 FROM friendships WHERE status='accepted' AND ((user_id=$1 AND friend_id=r.user_id) OR (friend_id=$1 AND user_id=r.user_id))))) AS review_count,
   (SELECT COUNT(DISTINCT pc.user_id)::int FROM curated_list_courses lc LEFT JOIN courses c ON c.id=lc.course_id JOIN played_courses pc ON pc.course_id=lc.course_id WHERE lc.list_id=l.id AND lc.counts_for_completion AND (c.id IS NULL OR COALESCE(c.is_hidden,false)=false)) AS started,
   (SELECT COUNT(*)::int FROM (SELECT pc.user_id FROM curated_list_courses lc LEFT JOIN courses c ON c.id=lc.course_id JOIN played_courses pc ON pc.course_id=lc.course_id
     WHERE lc.list_id=l.id AND lc.counts_for_completion AND (c.id IS NULL OR COALESCE(c.is_hidden,false)=false) GROUP BY pc.user_id
     HAVING COUNT(*)=(SELECT COUNT(*) FROM curated_list_courses lc2 LEFT JOIN courses c2 ON c2.id=lc2.course_id WHERE lc2.list_id=l.id AND lc2.counts_for_completion AND (c2.id IS NULL OR COALESCE(c2.is_hidden,false)=false))) complete) AS completed
   FROM curated_lists l WHERE l.is_published ORDER BY started DESC,l.display_order,l.id`,
      [userId],
    );
    return brandingService(sql).withListImages(rows);
  }
  async function detail(userId, id) {
    id = positiveId(id);
    const rows = await sql(
      "SELECT * FROM curated_lists WHERE id=$1 AND is_published",
      [id],
    );
    if (!rows.length) throw invalid("List not found", 404);
    const courses = await sql(
      `SELECT c.*,lc.id AS entry_id,lc.position,lc.entry_key,lc.display_name AS entry_display_name,
   lc.counts_for_completion,lc.source_metadata,p.id IS NOT NULL AS user_played,
   w.id IS NOT NULL AND p.id IS NULL AS user_wishlisted FROM curated_list_courses lc LEFT JOIN courses c ON c.id=lc.course_id
   LEFT JOIN played_courses p ON p.course_id=lc.course_id AND p.user_id=$2
   LEFT JOIN wishlist w ON w.course_id=lc.course_id AND w.user_id=$2 WHERE lc.list_id=$1 AND (c.id IS NULL OR COALESCE(c.is_hidden,false)=false) ORDER BY lc.position`,
      [id, userId],
    );
    const reviews = await sql(
      `SELECT r.*,COALESCE(NULLIF(TRIM(CONCAT_WS(' ',u.first_name,u.last_name)),''),'Golfer') AS name,
   u.profile_photo_url AS avatar FROM list_reviews r JOIN users u ON u.id=r.user_id WHERE r.list_id=$1 AND r.hidden_at IS NULL AND NOT COALESCE(u.is_suspended,false)
   AND NOT EXISTS(SELECT 1 FROM friendships WHERE status='blocked' AND ((user_id=$2 AND friend_id=r.user_id) OR (friend_id=$2 AND user_id=r.user_id)))
   AND (r.user_id=$2 OR COALESCE((u.privacy_settings->>'profile_visible')::boolean,true)
     OR EXISTS(SELECT 1 FROM friendships WHERE status='accepted' AND ((user_id=$2 AND friend_id=r.user_id) OR (friend_id=$2 AND user_id=r.user_id))))
   ORDER BY r.created_at DESC,r.id DESC LIMIT 100`,
      [id, userId],
    );
    const [aggregate] = await sql(
      `SELECT AVG(r.rating) AS rating,COUNT(*)::int AS count FROM list_reviews r JOIN users u ON u.id=r.user_id
       WHERE r.list_id=$1 AND r.hidden_at IS NULL AND NOT COALESCE(u.is_suspended,false)
       AND NOT EXISTS(SELECT 1 FROM friendships WHERE status='blocked' AND ((user_id=$2 AND friend_id=r.user_id) OR (friend_id=$2 AND user_id=r.user_id)))
       AND (r.user_id=$2 OR COALESCE((u.privacy_settings->>'profile_visible')::boolean,true)
         OR EXISTS(SELECT 1 FROM friendships WHERE status='accepted' AND ((user_id=$2 AND friend_id=r.user_id) OR (friend_id=$2 AND user_id=r.user_id))))`,
      [id, userId],
    );
    const eligible = courses.filter((c) => c.counts_for_completion),
      completed = eligible.length > 0 && eligible.every((c) => c.user_played);
    const summary = (await collections(userId)).find((l) => l.id === id);
    const myReview = userId
      ? (
          await sql(
            "SELECT id,scores,rating,review_text,photos,hidden_at FROM list_reviews WHERE list_id=$1 AND user_id=$2",
            [id, userId],
          )
        )[0] || null
      : null;
    return {
      list: {
        ...rows[0],
        image_url: summary.image_url,
        has_image: summary.has_image,
        started: summary.started,
        completed: summary.completed,
      },
      courses: courses.map((c) => ({ ...c, source_metadata: publicListMetadata(c.source_metadata) })),
      reviews,
      rating: aggregate.rating,
      reviewCount: aggregate.count,
      completed,
      total: eligible.length,
      played: eligible.filter((c) => c.user_played).length,
      canReview: !!userId && completed && !myReview,
      // A completed list's review stays editable (#9).
      canEditReview: !!userId && completed && !!myReview,
      myReview,
    };
  }
  async function save(userId, id, body) {
    const title = typeof body.title === "string" ? body.title.trim() : "",
      description = body.description ?? "";
    if (
      !title ||
      title.length > 160 ||
      typeof description !== "string" ||
      description.length > 20000
    )
      throw invalid("Provide a title and description within the limits");
    if (!Array.isArray(body.courseIds) || body.courseIds.length > 1000)
      throw invalid("Choose up to 1,000 courses");
    const ids = body.courseIds.map(positiveId);
    if (new Set(ids).size !== ids.length)
      throw invalid("Courses must be unique");
    if (
      typeof body.isPublished !== "boolean" ||
      (body.isPublished && !ids.length)
    )
      throw invalid("Published lists must contain courses");
    const order = body.displayOrder ?? 0;
    if (!Number.isInteger(order) || Math.abs(order) > 100000)
      throw invalid("Invalid display order");
    if (id) id = positiveId(id);
    const existing = id
      ? await sql(
          "SELECT * FROM curated_list_courses WHERE list_id=$1 ORDER BY position",
          [id],
        )
      : [];
    const entries = ids.map((courseId, i) => {
      const prior = existing.find((e) => e.course_id === courseId);
      return {
        course_id: courseId,
        position: i + 1,
        entry_key: prior?.entry_key || `course-${courseId}`,
        display_name: prior?.display_name || null,
        counts_for_completion: true,
        source_metadata: prior?.source_metadata || {},
      };
    });
    for (const history of existing.filter((e) => !e.counts_for_completion))
      entries.push({ ...history, position: entries.length + 1 });
    if (!id)
      id = Number(
        (
          await sql(
            "SELECT nextval(pg_get_serial_sequence('curated_lists','id')) AS id",
          )
        )[0].id,
      );
    const results = await sql.transaction([
      sql("SELECT pg_advisory_xact_lock(-2,$1::int)", [id]),
      sql(
        `INSERT INTO curated_lists(id,title,description,is_published,display_order,created_by) VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT(id) DO UPDATE SET title=EXCLUDED.title,description=EXCLUDED.description,is_published=EXCLUDED.is_published,display_order=EXCLUDED.display_order,updated_at=NOW() RETURNING *`,
        [id, title, description, body.isPublished, order, userId],
      ),
      sql("DELETE FROM curated_list_courses WHERE list_id=$1", [id]),
      sql(
        `INSERT INTO curated_list_courses(list_id,course_id,position,entry_key,display_name,counts_for_completion,source_metadata)
    SELECT $1,course_id,position,entry_key,display_name,counts_for_completion,source_metadata FROM jsonb_to_recordset($2::jsonb)
    AS x(course_id int,position int,entry_key text,display_name text,counts_for_completion boolean,source_metadata jsonb)`,
        [id, JSON.stringify(entries)],
      ),
    ]);
    return results[1][0];
  }
  async function review(userId, id, body) {
    id = positiveId(id);
    const rating = scoreReview(body.scores, LIST_CATEGORIES),
      photos = photoUrls(body.photos),
      text = body.reviewText ?? "";
    if (typeof text !== "string" || text.length > 10000)
      throw invalid("Review must be at most 10,000 characters");
    if (photos.length && body.termsAccepted !== true)
      throw invalid("Photo permission confirmation is required");
    const results = await sql.transaction([
      sql("SELECT pg_advisory_xact_lock(-2,$1::int)", [id]),
      sql(
        `INSERT INTO list_reviews(list_id,user_id,scores,rating,review_text,photos)
    SELECT $1,$2,$3::jsonb,$4,$5,$6::jsonb FROM curated_lists l WHERE l.id=$1 AND l.is_published
    AND EXISTS(SELECT 1 FROM curated_list_courses WHERE list_id=l.id AND counts_for_completion)
    AND NOT EXISTS(SELECT 1 FROM curated_list_courses lc WHERE lc.list_id=l.id AND lc.counts_for_completion AND NOT EXISTS
     (SELECT 1 FROM played_courses p WHERE p.user_id=$2 AND p.course_id=lc.course_id))
    ON CONFLICT(user_id,list_id) DO UPDATE SET scores=EXCLUDED.scores,rating=EXCLUDED.rating,
      review_text=EXCLUDED.review_text,photos=EXCLUDED.photos
    RETURNING *`,
        [
          id,
          userId,
          JSON.stringify(body.scores),
          rating,
          text.trim(),
          JSON.stringify(photos),
        ],
      ),
    ]);
    if (results[1].length) return results[1][0];
    const previous = await sql(
      "SELECT * FROM list_reviews WHERE list_id=$1 AND user_id=$2",
      [id, userId],
    );
    if (
      previous.length &&
      LIST_CATEGORIES.every(
        (c) => previous[0].scores[c.key] === body.scores[c.key],
      ) &&
      previous[0].review_text === text.trim() &&
      JSON.stringify(previous[0].photos) === JSON.stringify(photos)
    )
      return previous[0];
    throw invalid(
      previous.length
        ? "Your list review can be edited again once every course on the list is played"
        : "Complete every course in the published list before reviewing it",
      409,
    );
  }
  return { collections, detail, save, review };
}
