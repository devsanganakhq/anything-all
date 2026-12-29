import { deleteUploadedObjects } from "@/app/api/utils/upload";
import { photoUrls as validatePhotos } from "@/app/api/utils/activity/validation";
import { notifyCommunity } from "@/app/api/utils/createNotification";
import { communityAccess } from "@/app/api/utils/communityAccess";
/**
 * GET  /api/communities/:id/posts  — paginated posts, pinned first
 * POST /api/communities/:id/posts  — create a post
 */
import sql from "@/app/api/utils/sql";
import {
  getSessionUserId,
  getSessionUserIdOrNull,
} from "@/app/api/utils/getUserId";
import { visibleHomeClub } from "@/app/api/utils/homeClub";

export async function GET(request, { params }) {
  const userId = (await getSessionUserIdOrNull(request)) ?? 0;
  const { id } = params;
  const communityId = parseInt(id, 10);
  if (!Number.isSafeInteger(communityId) || communityId <= 0) {
    return Response.json({ error: "Invalid community ID" }, { status: 400 });
  }

  try {
    if (!(await communityAccess(communityId, userId)))
      return Response.json(
        { error: "Community not available" },
        { status: 403 },
      );
    const isMember =
      userId > 0 &&
      (
        await sql(
          `SELECT 1 FROM community_members WHERE community_id=$1 AND user_id=$2 LIMIT 1`,
          [communityId, userId],
        )
      ).length > 0;
    const posts = await sql(
      `SELECT
          cp.id,
          cp.user_id,
          cp.title,
          cp.body,
          cp.post_type,
          cp.photo_urls,
          cp.course_id,
          cp.is_pinned,
          cp.created_at,

          COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), 'Golfer') AS author_name,
          u.profile_photo_url            AS author_photo,
          ${visibleHomeClub("u", "$1")}               AS author_club,

          COALESCE(co.name,'') AS course_name,

          (SELECT COUNT(*)::int FROM community_post_comments WHERE post_id=cp.id AND deleted_at IS NULL) AS comment_count,

          -- Reactions grouped
          (SELECT json_agg(json_build_object('type',reaction_type,'count',cnt))
            FROM (SELECT reaction_type, COUNT(*)::int AS cnt FROM community_reactions WHERE post_id=cp.id GROUP BY reaction_type) rt
          ) AS reactions,

          -- Current user's reaction
          (SELECT reaction_type FROM community_reactions WHERE post_id=cp.id AND user_id=$1 LIMIT 1) AS my_reaction,

          CASE
            WHEN cp.created_at > NOW()-INTERVAL'1 hour'   THEN EXTRACT(EPOCH FROM (NOW()-cp.created_at))::int/60||'m'
            WHEN cp.created_at > NOW()-INTERVAL'24 hours' THEN EXTRACT(EPOCH FROM (NOW()-cp.created_at))::int/3600||'h'
            WHEN cp.created_at > NOW()-INTERVAL'7 days'   THEN EXTRACT(EPOCH FROM (NOW()-cp.created_at))::int/86400||'d'
            ELSE TO_CHAR(cp.created_at,'DD Mon')
          END AS time_ago

        FROM community_posts cp
        JOIN users u ON cp.user_id=u.id
        LEFT JOIN courses co ON cp.course_id=co.id
        WHERE cp.community_id=$2
          AND cp.is_deleted=false
          AND COALESCE(u.is_suspended, false) = false
          AND NOT EXISTS (
            SELECT 1 FROM friendships b
             WHERE b.status = 'blocked'
               AND ((b.user_id = $1 AND b.friend_id = cp.user_id)
                 OR (b.friend_id = $1 AND b.user_id = cp.user_id))
          )
          AND ($3::boolean OR cp.user_id = $1 OR COALESCE((u.privacy_settings->>'profile_visible')::boolean, true) = true)
        ORDER BY cp.is_pinned DESC, cp.created_at DESC
        LIMIT 50`,
      [userId, communityId, isMember],
    );

    return Response.json({ posts });
  } catch (error) {
    console.error("Posts GET error:", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(request, { params }) {
  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  const { id } = params;
  const communityId = parseInt(id, 10);
  const {
    title,
    body,
    postType = "discussion",
    photoUrls = [],
    courseId,
  } = await request.json();

  try {
    validatePhotos(photoUrls);
  } catch (e) {
    return Response.json({ error: e.message }, { status: 400 });
  }
  if (body != null && (typeof body !== "string" || body.length > 20000))
    return Response.json({ error: "Invalid post body" }, { status: 400 });
  if (!body?.trim() && photoUrls.length === 0) {
    return Response.json(
      { error: "Post body or photo required" },
      { status: 400 },
    );
  }

  try {
    // Membership check
    const member = await sql(
      `SELECT id FROM community_members WHERE community_id=$1 AND user_id=$2`,
      [communityId, userId],
    );
    if (!member.length)
      return Response.json(
        { error: "Must be a member to post" },
        { status: 403 },
      );

    const result = await sql(
      `INSERT INTO community_posts (community_id, user_id, title, body, post_type, photo_urls, course_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [
        communityId,
        userId,
        title || null,
        body?.trim() || "",
        postType,
        photoUrls,
        courseId || null,
      ],
    );
    const communityPostId = result[0].id;

    // Update post count
    await sql(`UPDATE communities SET post_count=post_count+1 WHERE id=$1`, [
      communityId,
    ]);

    // Mirror into feed_posts so community posts appear in the All & Communities feeds
    // (visibility is enforced dynamically by feedVisibility based on author privacy & membership).
    const feedCaption = body?.trim() || (title ? String(title).trim() : "");
    const feedRes = await sql(
      `INSERT INTO feed_posts (author_id, post_type, community_id, course_id, caption, metadata, is_private)
       VALUES ($1, 'community_discussion', $2, $3, $4, $5::jsonb, false)
       RETURNING id`,
      [
        userId,
        communityId,
        courseId || null,
        feedCaption,
        JSON.stringify({
          community_post_id: communityPostId,
          title: title ? String(title).trim() : null,
          post_type: postType,
        }),
      ],
    );
    const feedPostId = feedRes[0]?.id;
    if (feedPostId && Array.isArray(photoUrls) && photoUrls.length > 0) {
      for (let i = 0; i < photoUrls.length; i++) {
        await sql(
          `INSERT INTO feed_post_media (post_id, media_url, media_type, display_order)
           VALUES ($1, $2, 'photo', $3)`,
          [feedPostId, photoUrls[i], i],
        );
      }
    }

    await notifyCommunity({
      communityId,
      fromUserId: userId,
      message: "New community post",
      eventKey: `community-post:${communityPostId}`,
      type: "community_post",
    });
    return Response.json({ success: true, postId: communityPostId, feedPostId });
  } catch (error) {
    console.error("Posts POST error:", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

/**
 * DELETE /api/communities/:id/posts  — delete a post (author, or community admin/moderator)
 * Body: { postId }
 * The post is soft-deleted and its text, images and comment images are
 * cleared; uploaded files are removed from storage (#8).
 */
export async function DELETE(request, { params }) {
  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }
  const communityId = parseInt(params.id, 10);
  let postId;
  try {
    postId = Number((await request.json())?.postId);
  } catch {
    postId = NaN;
  }
  if (!Number.isSafeInteger(communityId) || !Number.isSafeInteger(postId) || postId < 1)
    return Response.json({ error: "postId required" }, { status: 400 });

  try {
    const [post] = await sql(
      `SELECT cp.user_id, cp.photo_urls,
         EXISTS(SELECT 1 FROM community_members m WHERE m.community_id=$2 AND m.user_id=$3
           AND m.role IN ('admin','moderator')) AS is_mod
       FROM community_posts cp WHERE cp.id=$1 AND cp.community_id=$2 AND cp.is_deleted=false`,
      [postId, communityId, userId],
    );
    if (!post) return Response.json({ error: "Post not found" }, { status: 404 });
    if (post.user_id !== userId && !post.is_mod)
      return Response.json({ error: "Forbidden" }, { status: 403 });

    const comments = await sql(
      `SELECT image_urls FROM community_post_comments WHERE post_id=$1`,
      [postId],
    );
    await sql.transaction([
      sql(
        `UPDATE community_posts SET is_deleted=true, title=NULL, body='', photo_urls='{}', updated_at=NOW()
         WHERE id=$1 AND community_id=$2`,
        [postId, communityId],
      ),
      sql(
        `UPDATE feed_posts SET deleted_at=NOW()
         WHERE community_id=$1 AND metadata->>'community_post_id'=$2 AND deleted_at IS NULL`,
        [communityId, String(postId)],
      ),
      sql(`UPDATE community_post_comments SET image_urls='[]'::jsonb WHERE post_id=$1`, [postId]),
      sql(`DELETE FROM notifications WHERE community_post_id=$1`, [postId]),
    ]);
    await deleteUploadedObjects([
      ...(post.photo_urls || []),
      ...comments.flatMap((c) => (Array.isArray(c.image_urls) ? c.image_urls : [])),
    ]);
    return Response.json({ success: true });
  } catch (error) {
    console.error("Posts DELETE error:", { code: error.code });
    return Response.json({ error: "Unable to delete post" }, { status: 500 });
  }
}
