import { Hono } from "hono";
import { getClientIp, getUserAgent, requireAdmin } from "../security/session.js";
import { writeAuditLog } from "../security/audit.js";

/**
 * Communities (/api/communities/*): list, edit, hide, remove content, delete.
 * Removing a post or chat message hides it from the app, the same way the
 * Moderation Queue does. Permanent deletion of a community is Owner only.
 */
const PAGE_LIMIT = 50;

// Same list as the app's "create community" screen.
export const COMMUNITY_CATEGORIES = [
  "Golf Travel",
  "Top 100 Chasers",
  "Regional Golf",
  "Golf Societies",
  "Course Recommendations",
  "Golf Photography",
  "Golf Architecture",
  "Club Communities",
];

const toId = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const personName = (alias) =>
  `COALESCE(NULLIF(TRIM(CONCAT_WS(' ', ${alias}.first_name, ${alias}.last_name)), ''), ${alias}.email, 'Member')`;

export function createCommunitiesRoutes({ sql }) {
  const app = new Hono();
  app.use("*", requireAdmin(sql));

  const notFound = (c, what = "Community") =>
    c.json({ error: "NOT_FOUND", message: `${what} not found.` }, 404);

  const audit = (db, c, entry) =>
    writeAuditLog(db, {
      admin: c.get("admin"),
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
      ...entry,
    });

  const findCommunity = async (db, id) => {
    if (!id) return null;
    const [row] = await db(`SELECT * FROM communities WHERE id = $1`, [id]);
    return row || null;
  };

  // GET /api/communities?q=&filter=all|visible|hidden&page=
  app.get("/", async (c) => {
    const q = String(c.req.query("q") || "").trim();
    const filter = String(c.req.query("filter") || "all");
    const page = toId(c.req.query("page")) || 1;

    const params = [];
    const where = [];
    if (q) {
      params.push(`%${q}%`);
      where.push(`(cm.name ILIKE $${params.length} OR cm.description ILIKE $${params.length})`);
    }
    if (filter === "hidden") where.push("cm.is_hidden = true");
    if (filter === "visible") where.push("cm.is_hidden = false");
    const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";

    const [{ total }] = await sql(
      `SELECT COUNT(*)::int AS total FROM communities cm ${clause}`,
      params,
    );
    const communities = await sql(
      `SELECT cm.id, cm.name, cm.description, cm.category, cm.community_type, cm.is_hidden,
              cm.cover_photo_url, cm.created_at,
              ${personName("u")} AS creator_name, u.email AS creator_email,
              (SELECT COUNT(*)::int FROM community_members m WHERE m.community_id = cm.id) AS member_count,
              (SELECT COUNT(*)::int FROM community_posts p WHERE p.community_id = cm.id AND p.is_deleted = false) AS post_count
       FROM communities cm
       LEFT JOIN users u ON u.id = cm.created_by
       ${clause}
       ORDER BY cm.created_at DESC, cm.id DESC
       LIMIT ${PAGE_LIMIT} OFFSET $${params.length + 1}`,
      [...params, (page - 1) * PAGE_LIMIT],
    );
    return c.json({ communities, total, categories: COMMUNITY_CATEGORIES });
  });

  // GET /api/communities/:id/content?type=posts|chat&page=
  app.get("/:id/content", async (c) => {
    const community = await findCommunity(sql, toId(c.req.param("id")));
    if (!community) return notFound(c);
    const type = c.req.query("type") === "chat" ? "chat" : "posts";
    const offset = ((toId(c.req.query("page")) || 1) - 1) * PAGE_LIMIT;

    if (type === "chat") {
      const [{ total }] = await sql(
        `SELECT COUNT(*)::int AS total FROM community_chat_messages
         WHERE community_id = $1 AND is_deleted = false`,
        [community.id],
      );
      const messages = await sql(
        `SELECT m.id, m.message_text, m.image_url, m.image_urls, m.created_at,
                ${personName("u")} AS author_name
         FROM community_chat_messages m
         LEFT JOIN users u ON u.id = m.user_id
         WHERE m.community_id = $1 AND m.is_deleted = false
         ORDER BY m.created_at DESC, m.id DESC
         LIMIT ${PAGE_LIMIT} OFFSET $2`,
        [community.id, offset],
      );
      return c.json({ items: messages, total });
    }

    const [{ total }] = await sql(
      `SELECT COUNT(*)::int AS total FROM community_posts
       WHERE community_id = $1 AND is_deleted = false`,
      [community.id],
    );
    const posts = await sql(
      `SELECT p.id, p.title, p.body, p.photo_urls, p.created_at, ${personName("u")} AS author_name
       FROM community_posts p
       LEFT JOIN users u ON u.id = p.user_id
       WHERE p.community_id = $1 AND p.is_deleted = false
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT ${PAGE_LIMIT} OFFSET $2`,
      [community.id, offset],
    );
    const comments = posts.length
      ? await sql(
          `SELECT cc.id, cc.post_id, cc.comment_text, cc.image_urls, cc.created_at,
                  ${personName("u")} AS author_name
           FROM community_post_comments cc
           LEFT JOIN users u ON u.id = cc.user_id
           WHERE cc.post_id = ANY($1::int[])
           ORDER BY cc.created_at, cc.id`,
          [posts.map((p) => p.id)],
        )
      : [];
    return c.json({
      items: posts.map((p) => ({ ...p, comments: comments.filter((x) => x.post_id === p.id) })),
      total,
    });
  });

  // PATCH /api/communities/:id  { name, description, category }
  app.patch("/:id", async (c) => {
    const community = await findCommunity(sql, toId(c.req.param("id")));
    if (!community) return notFound(c);
    const body = await c.req.json().catch(() => ({}));
    const name = String(body.name ?? community.name).trim();
    const description = String(body.description ?? community.description ?? "").trim();
    const category = String(body.category ?? community.category ?? "").trim();

    if (name.length < 3 || name.length > 80) {
      return c.json({ error: "INVALID_NAME", message: "The name needs 3 to 80 characters." }, 400);
    }
    if (!description || description.length > 2000) {
      return c.json(
        { error: "INVALID_DESCRIPTION", message: "A description of up to 2000 characters is required." },
        400,
      );
    }
    if (category !== (community.category ?? "") && !COMMUNITY_CATEGORIES.includes(category)) {
      return c.json({ error: "INVALID_CATEGORY", message: "Choose a category from the list." }, 400);
    }
    const [clash] = await sql(
      `SELECT id FROM communities WHERE LOWER(name) = LOWER($1) AND id <> $2 LIMIT 1`,
      [name, community.id],
    );
    if (clash && name.toLowerCase() !== community.name.toLowerCase()) {
      return c.json({ error: "NAME_TAKEN", message: "Another community already has that name." }, 409);
    }

    await sql.transaction(async (tx) => {
      await tx(`UPDATE communities SET name = $1, description = $2, category = $3 WHERE id = $4`, [
        name,
        description,
        category || null,
        community.id,
      ]);
      await audit(tx, c, {
        action: "community_updated",
        targetType: "community",
        targetId: community.id,
        previousValue: {
          name: community.name,
          description: community.description,
          category: community.category,
        },
        newValue: { name, description, category },
      });
    });
    return c.json({ ok: true });
  });

  // POST /api/communities/hide-except  { keepIds: [..] }  (Owner only)
  // Shows the selected communities and hides every other one, in one step.
  app.post("/hide-except", requireAdmin(sql, { ownerOnly: true }), async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const keepIds = [...new Set((Array.isArray(body.keepIds) ? body.keepIds : []).map(Number))];
    if (!keepIds.length || keepIds.some((id) => !Number.isInteger(id) || id < 1)) {
      return c.json(
        { error: "INVALID_REQUEST", message: "Select at least one community to keep." },
        400,
      );
    }
    const found = await sql(`SELECT id FROM communities WHERE id = ANY($1::int[])`, [keepIds]);
    if (found.length !== keepIds.length) {
      return c.json({ error: "NOT_FOUND", message: "One of the selected communities no longer exists." }, 404);
    }

    const result = await sql.transaction(async (tx) => {
      const toHide = await tx(
        `UPDATE communities SET is_hidden = true
         WHERE is_hidden = false AND NOT (id = ANY($1::int[]))
         RETURNING id, name`,
        [keepIds],
      );
      const toShow = await tx(
        `UPDATE communities SET is_hidden = false
         WHERE is_hidden = true AND id = ANY($1::int[])
         RETURNING id, name`,
        [keepIds],
      );
      for (const row of toHide) {
        await audit(tx, c, {
          action: "community_hidden",
          targetType: "community",
          targetId: row.id,
          note: `${row.name} (bulk: hide all except selected)`,
        });
      }
      for (const row of toShow) {
        await audit(tx, c, {
          action: "community_unhidden",
          targetType: "community",
          targetId: row.id,
          note: `${row.name} (bulk: hide all except selected)`,
        });
      }
      await audit(tx, c, {
        action: "communities_bulk_hidden",
        targetType: "community",
        newValue: { kept: keepIds, hidden_count: toHide.length, shown_count: toShow.length },
      });
      return { hidden: toHide.length, shown: toShow.length };
    });
    return c.json({ ok: true, ...result, kept: keepIds.length });
  });

  // POST /api/communities/:id/visibility  { hidden }
  app.post("/:id/visibility", async (c) => {
    const community = await findCommunity(sql, toId(c.req.param("id")));
    if (!community) return notFound(c);
    const body = await c.req.json().catch(() => ({}));
    if (typeof body.hidden !== "boolean") {
      return c.json({ error: "INVALID_REQUEST", message: "hidden must be true or false." }, 400);
    }
    await sql.transaction(async (tx) => {
      await tx(`UPDATE communities SET is_hidden = $1 WHERE id = $2`, [body.hidden, community.id]);
      await audit(tx, c, {
        action: body.hidden ? "community_hidden" : "community_unhidden",
        targetType: "community",
        targetId: community.id,
        note: community.name,
      });
    });
    return c.json({ ok: true });
  });

  // POST /api/communities/:id/cover/remove
  app.post("/:id/cover/remove", async (c) => {
    const community = await findCommunity(sql, toId(c.req.param("id")));
    if (!community) return notFound(c);
    await sql.transaction(async (tx) => {
      await tx(`UPDATE communities SET cover_photo_url = NULL WHERE id = $1`, [community.id]);
      await audit(tx, c, {
        action: "community_cover_removed",
        targetType: "community",
        targetId: community.id,
        previousValue: { cover_photo_url: community.cover_photo_url },
      });
    });
    return c.json({ ok: true });
  });

  app.post("/:id/posts/:postId/remove", async (c) => {
    const communityId = toId(c.req.param("id"));
    const postId = toId(c.req.param("postId"));
    if (!communityId || !postId) return notFound(c, "Post");
    const admin = c.get("admin");

    const removed = await sql.transaction(async (tx) => {
      const [post] = await tx(
        `UPDATE community_posts SET is_deleted = true, updated_at = NOW()
         WHERE id = $1 AND community_id = $2 AND is_deleted = false
         RETURNING id`,
        [postId, communityId],
      );
      if (!post) return false;
      await tx(
        `UPDATE communities SET post_count = GREATEST(0, COALESCE(post_count, 0) - 1) WHERE id = $1`,
        [communityId],
      );
      // Also hide the mirrored feed_posts row so it disappears immediately from Home feed
      await tx(
        `UPDATE feed_posts
            SET deleted_at = COALESCE(deleted_at, NOW()),
                removed_by_admin_id = $1,
                removal_reason = 'Removed via Communities moderation'
          WHERE community_id = $2
            AND metadata->>'community_post_id' = $3`,
        [admin.id, communityId, String(postId)],
      );
      // Any open report about it is settled by this removal.
      await tx(
        `UPDATE community_reports
         SET status = 'resolved_removed', reviewed_by_admin_id = $1, reviewed_at = NOW()
         WHERE post_id = $2 AND status = 'open'`,
        [admin.id, postId],
      );
      await audit(tx, c, {
        action: "community_post_removed",
        targetType: "community_post",
        targetId: postId,
        newValue: { community_id: communityId },
      });
      return true;
    });
    return removed ? c.json({ ok: true }) : notFound(c, "Post");
  });

  app.post("/:id/chat/:messageId/remove", async (c) => {
    const communityId = toId(c.req.param("id"));
    const messageId = toId(c.req.param("messageId"));
    if (!communityId || !messageId) return notFound(c, "Message");

    const removed = await sql.transaction(async (tx) => {
      const [message] = await tx(
        `UPDATE community_chat_messages SET is_deleted = true
         WHERE id = $1 AND community_id = $2 AND is_deleted = false
         RETURNING id`,
        [messageId, communityId],
      );
      if (!message) return false;
      await audit(tx, c, {
        action: "community_message_removed",
        targetType: "community_message",
        targetId: messageId,
        newValue: { community_id: communityId },
      });
      return true;
    });
    return removed ? c.json({ ok: true }) : notFound(c, "Message");
  });

  // Comments have no "removed" flag, so this one deletes the row; the audit log
  // keeps what it said.
  app.post("/:id/comments/:commentId/remove", async (c) => {
    const communityId = toId(c.req.param("id"));
    const commentId = toId(c.req.param("commentId"));
    if (!communityId || !commentId) return notFound(c, "Comment");

    const removed = await sql.transaction(async (tx) => {
      const [comment] = await tx(
        `DELETE FROM community_post_comments cc
         USING community_posts p
         WHERE cc.id = $1 AND p.id = cc.post_id AND p.community_id = $2
         RETURNING cc.comment_text, cc.image_urls, cc.user_id`,
        [commentId, communityId],
      );
      if (!comment) return false;
      await audit(tx, c, {
        action: "community_comment_removed",
        targetType: "community_comment",
        targetId: commentId,
        targetUserId: comment.user_id,
        previousValue: { comment_text: comment.comment_text, image_urls: comment.image_urls },
        newValue: { community_id: communityId },
      });
      return true;
    });
    return removed ? c.json({ ok: true }) : notFound(c, "Comment");
  });

  // DELETE /api/communities/:id  { confirmName, reason }
  app.delete("/:id", requireAdmin(sql, { ownerOnly: true }), async (c) => {
    const community = await findCommunity(sql, toId(c.req.param("id")));
    if (!community) return notFound(c);
    const body = await c.req.json().catch(() => ({}));
    if (String(body.confirmName || "").trim() !== community.name.trim()) {
      return c.json(
        { error: "CONFIRMATION_MISMATCH", message: "Type the community's exact name to confirm." },
        400,
      );
    }

    await sql.transaction(async (tx) => {
      // These rows point at the community without ON DELETE CASCADE, so they go
      // first. Members, posts, comments and chat are removed with the community.
      const posts = `SELECT id FROM community_posts WHERE community_id = $1`;
      await tx(
        `DELETE FROM community_reports WHERE community_id = $1 OR post_id IN (${posts})`,
        [community.id],
      );
      await tx(
        `DELETE FROM notifications
         WHERE community_id = $1 OR community_post_id IN (${posts})
            OR activity_id IN (SELECT id FROM activity_feed WHERE community_id = $1)`,
        [community.id],
      );
      await tx(`DELETE FROM activity_feed WHERE community_id = $1`, [community.id]);
      await tx(`DELETE FROM feed_posts WHERE community_id = $1`, [community.id]);
      await tx(`DELETE FROM communities WHERE id = $1`, [community.id]);
      await audit(tx, c, {
        action: "community_deleted",
        targetType: "community",
        targetId: community.id,
        reason: String(body.reason || "").trim() || null,
        previousValue: {
          name: community.name,
          description: community.description,
          created_by: community.created_by,
        },
      });
    });
    return c.json({ ok: true });
  });

  return app;
}
