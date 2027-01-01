import { deleteUploadedObjects } from "@/app/api/utils/upload";
import { photoUrls } from "@/app/api/utils/activity/validation";
import { notifyCommunity } from "@/app/api/utils/createNotification";
import { communityAccess } from "@/app/api/utils/communityAccess";
/**
 * GET  /api/communities/:id/chat?limit=30&before=<id>  — paginated chat (newest first)
 * POST /api/communities/:id/chat                       — send message
 * Body: { text, imageUrl? }
 *
 * DELETE /api/communities/:id/chat  — delete a message (own or mod)
 * Body: { messageId }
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
  const { searchParams } = new URL(request.url);
  const limit = Math.min(50, parseInt(searchParams.get("limit") || "30", 10));
  const before = searchParams.get("before"); // load older messages before this id
  const since = searchParams.get("since"); // poll: load newer messages after this id

  try {
    if (!(await communityAccess(communityId, userId, { memberOnly: true })))
      return Response.json({ error: "Membership required" }, { status: 403 });
    let messages;

    const notBlockedAndActive = `AND COALESCE(u.is_suspended, false) = false
          AND NOT EXISTS (
            SELECT 1 FROM friendships b
             WHERE b.status = 'blocked'
               AND ((b.user_id = $4 AND b.friend_id = m.user_id)
                 OR (b.friend_id = $4 AND b.user_id = m.user_id))
          )`;

    if (since) {
      messages = await sql(
        `SELECT
            m.id, m.community_id, m.user_id, m.message_text, m.image_url, m.image_urls, m.is_deleted, m.created_at,
            COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), 'Golfer') AS sender_name,
            u.profile_photo_url AS sender_avatar,
            ${visibleHomeClub("u", "$4")}    AS sender_club
          FROM community_chat_messages m
          JOIN users u ON m.user_id=u.id
          WHERE m.community_id=$1 AND m.id > $2 AND m.is_deleted=false
          ${notBlockedAndActive}
          ORDER BY m.created_at ASC
          LIMIT $3`,
        [communityId, parseInt(since, 10), limit, userId],
      );
    } else if (before) {
      messages = await sql(
        `SELECT
            m.id, m.community_id, m.user_id, m.message_text, m.image_url, m.image_urls, m.is_deleted, m.created_at,
            COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), 'Golfer') AS sender_name,
            u.profile_photo_url AS sender_avatar,
            ${visibleHomeClub("u", "$4")}    AS sender_club
          FROM community_chat_messages m
          JOIN users u ON m.user_id=u.id
          WHERE m.community_id=$1 AND m.id < $2 AND m.is_deleted=false
          ${notBlockedAndActive}
          ORDER BY m.created_at DESC
          LIMIT $3`,
        [communityId, parseInt(before, 10), limit, userId],
      );
    } else {
      messages = await sql(
        `SELECT
            m.id, m.community_id, m.user_id, m.message_text, m.image_url, m.image_urls, m.is_deleted, m.created_at,
            COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), 'Golfer') AS sender_name,
            u.profile_photo_url AS sender_avatar,
            ${visibleHomeClub("u", "$3")}    AS sender_club
          FROM community_chat_messages m
          JOIN users u ON m.user_id=u.id
          WHERE m.community_id=$1 AND m.is_deleted=false
            AND COALESCE(u.is_suspended, false) = false
            AND NOT EXISTS (
              SELECT 1 FROM friendships b
               WHERE b.status = 'blocked'
                 AND ((b.user_id = $3 AND b.friend_id = m.user_id)
                   OR (b.friend_id = $3 AND b.user_id = m.user_id))
            )
          ORDER BY m.created_at DESC
          LIMIT $2`,
        [communityId, limit, userId],
      );
    }

    // Return in ascending order for rendering (oldest → newest)
    const sorted = since ? messages : [...messages].reverse();

    return Response.json({ messages: sorted, currentUserId: userId });
  } catch (error) {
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
  if (!Number.isSafeInteger(communityId) || communityId <= 0) {
    return Response.json({ error: "Invalid community ID" }, { status: 400 });
  }
  const body = await request.json().catch(() => null);
  if (!body) return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  const { text, imageUrl } = body;
  let images;
  try {
    images = photoUrls(body.imageUrls ?? (imageUrl ? [imageUrl] : []));
  } catch (e) {
    return Response.json({ error: e.message }, { status: 400 });
  }
  if (text != null && (typeof text !== "string" || text.length > 10000))
    return Response.json({ error: "Invalid message" }, { status: 400 });

  if (!text?.trim() && !images.length)
    return Response.json(
      { error: "text or imageUrl required" },
      { status: 400 },
    );

  try {
    const member = await sql(
      `SELECT id FROM community_members WHERE community_id=$1 AND user_id=$2`,
      [communityId, userId],
    );
    if (!member.length)
      return Response.json(
        { error: "Must be a member to chat" },
        { status: 403 },
      );

    const result = await sql(
      `INSERT INTO community_chat_messages (community_id, user_id, message_text, image_url,image_urls)
       VALUES ($1, $2, $3, $4,$5::jsonb) RETURNING id, created_at`,
      [
        communityId,
        userId,
        text?.trim() || null,
        images[0] || null,
        JSON.stringify(images),
      ],
    );

    await notifyCommunity({
      communityId,
      fromUserId: userId,
      message: "New community message",
      eventKey: `community-message:${result[0].id}`,
    });
    const author = await sql(
      `SELECT COALESCE(NULLIF(TRIM(CONCAT_WS(' ', first_name, last_name)), ''), 'Golfer') AS sender_name, profile_photo_url AS sender_avatar, home_club_name AS sender_club FROM users WHERE id=$1`,
      [userId],
    );

    return Response.json({
      success: true,
      message: {
        ...result[0],
        user_id: userId,
        message_text: text,
        image_url: images[0] || null,
        image_urls: images,
        ...author[0],
      },
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(request, { params }) {
  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  const { id } = params;
  const communityId = parseInt(id, 10);
  const { messageId } = await request.json();

  if (!messageId)
    return Response.json({ error: "messageId required" }, { status: 400 });

  try {
    // Check if own message or moderator
    const myRole = await sql(
      `SELECT role FROM community_members WHERE community_id=$1 AND user_id=$2`,
      [communityId, userId],
    );
    const isMod =
      myRole.length && ["admin", "moderator"].includes(myRole[0].role);

    const msg = await sql(
      `SELECT user_id, image_url, image_urls FROM community_chat_messages
       WHERE id=$1 AND community_id=$2 AND is_deleted=false`,
      [messageId, communityId],
    );
    if (!msg.length)
      return Response.json({ error: "Message not found" }, { status: 404 });
    if (!isMod && msg[0].user_id !== userId)
      return Response.json({ error: "Forbidden" }, { status: 403 });

    // Text and images are cleared, not just hidden (#8).
    await sql(
      `UPDATE community_chat_messages
       SET is_deleted=true, deleted_by=$1, message_text='', image_url=NULL, image_urls='[]'::jsonb
       WHERE id=$2`,
      [userId, messageId],
    );
    const images = [
      msg[0].image_url,
      ...(Array.isArray(msg[0].image_urls) ? msg[0].image_urls : []),
    ].filter(Boolean);
    await deleteUploadedObjects(images);

    return Response.json({ success: true });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}
