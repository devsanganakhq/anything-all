import { Hono } from "hono";
import { getClientIp, getUserAgent, requireAdmin } from "../security/session.js";
import { writeAuditLog } from "../security/audit.js";
import { formatAdminCourseLabel } from "../utils/formatCourse.js";
import { csvDownload, toCsv } from "../utils/csv.js";
import {
  describeImage, isMissingSchema, MIGRATION_NEEDED, readImageUpload, storeImage,
} from "../utils/imageUpload.js";

export function createListsRoutes({ sql }) {
  const app = new Hono();
  app.use("*", requireAdmin(sql));
  app.onError((err, c) => {
    if (isMissingSchema(err)) return c.json(MIGRATION_NEEDED, 503);
    throw err;
  });

  // GET /api/lists/export — one row per course in each list.
  app.get("/export", async (c) => {
    const rows = await sql(
      `SELECT l.id AS list_id, l.title AS list_title, CASE WHEN COALESCE(l.is_published, true) THEN 'published' ELSE 'draft' END AS list_status,
              clc.position, c.club_name, c.name AS course_name, c.city, c.country,
              CASE WHEN COALESCE(clc.counts_for_completion, true) THEN 'yes' ELSE 'no' END AS counts_for_completion
       FROM curated_lists l
       LEFT JOIN curated_list_courses clc ON clc.list_id = l.id
       LEFT JOIN courses c ON c.id = clc.course_id
       ORDER BY l.display_order ASC, l.id ASC, clc.position ASC, clc.id ASC`,
    );
    await writeAuditLog(sql, {
      admin: c.get("admin"),
      action: "lists_exported",
      targetType: "list",
      newValue: { exported_rows: rows.length },
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });
    return csvDownload(
      c,
      "heathland-lists",
      toCsv(["list_id", "list_title", "list_status", "position", "club_name", "course_name", "city", "country", "counts_for_completion"], rows),
    );
  });

  // GET /api/lists — all curated lists with ordered courses
  app.get("/", async (c) => {
    const lists = await sql(
      // * so the page still loads before the image_id column exists.
      `SELECT *, COALESCE(is_published, true) AS is_published
       FROM curated_lists
       ORDER BY display_order ASC, id ASC`,
    );
    const items = await sql(
      `SELECT clc.list_id, clc.course_id, clc.position,
              c.club_name, c.name, c.city, c.county, c.country
       FROM curated_list_courses clc
       JOIN courses c ON c.id = clc.course_id
       WHERE COALESCE(clc.counts_for_completion, true) = true
       ORDER BY clc.position ASC, clc.id ASC`,
    );

    const byList = new Map();
    for (const item of items) {
      if (!byList.has(item.list_id)) byList.set(item.list_id, []);
      byList.get(item.list_id).push({
        course_id: item.course_id,
        position: item.position,
        formatted_label: formatAdminCourseLabel(item),
      });
    }

    return c.json({
      lists: lists.map((l) => ({
        ...l,
        status: l.is_published ? "published" : "draft",
        courses: byList.get(l.id) || [],
      })),
    });
  });

  // Writes the ranked courses by moving rows rather than recreating them, so each
  // course keeps its display name, fee and history details. Rows that do not
  // count towards completion (not shown on the page) keep their places.
  async function writeCourses(tx, listId, courseIds) {
    const rows = await tx(`SELECT * FROM curated_list_courses WHERE list_id = $1 ORDER BY position, id`, [listId]);
    const wanted = new Set(courseIds);
    const byCourse = new Map(rows.filter((r) => r.course_id != null).map((r) => [r.course_id, r]));
    const removed = rows.filter((r) => r.counts_for_completion !== false && !wanted.has(r.course_id));
    for (const row of removed) await tx(`DELETE FROM curated_list_courses WHERE id = $1`, [row.id]);
    // Positions are unique within a list: move everything aside before renumbering.
    await tx(`UPDATE curated_list_courses SET position = position + 1000000 WHERE list_id = $1`, [listId]);

    const kept = rows.filter((r) => r.counts_for_completion === false && !wanted.has(r.course_id));
    const ranked = [...courseIds];
    for (let position = 1; ranked.length || kept.length; position++) {
      if (kept.length && (kept[0].position <= position || !ranked.length)) {
        await tx(`UPDATE curated_list_courses SET position = $1 WHERE id = $2`, [position, kept.shift().id]);
        continue;
      }
      const courseId = ranked.shift();
      const row = byCourse.get(courseId);
      if (row)
        await tx(`UPDATE curated_list_courses SET position = $1, counts_for_completion = true WHERE id = $2`, [position, row.id]);
      else
        await tx(
          `INSERT INTO curated_list_courses (list_id, course_id, position, counts_for_completion) VALUES ($1, $2, $3, true)`,
          [listId, courseId, position],
        );
    }
  }

  const rankedIds = async (tx, listId) =>
    (await tx(
      `SELECT course_id FROM curated_list_courses
        WHERE list_id = $1 AND COALESCE(counts_for_completion, true) ORDER BY position`,
      [listId],
    )).map((r) => r.course_id);

  async function saveList(c, existingId) {
    const admin = c.get("admin");
    const body = await c.req.json().catch(() => ({}));
    const title = String(body.title || "").trim();
    const description = String(body.description || "").trim();
    const rawCourseIds = Array.isArray(body.course_ids)
      ? body.course_ids
      : Array.isArray(body.courseIds)
        ? body.courseIds
        : null; // not sent: leave the courses as they are
    const courseIds = rawCourseIds && [...new Set(rawCourseIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    const invalid = (message) => c.json({ error: "INVALID_INPUT", message }, 400);

    if (!title) return invalid("List title is required.");

    const result = await sql.transaction(async (tx) => {
      let prev = null;
      if (existingId) {
        [prev] = await tx(`SELECT * FROM curated_lists WHERE id = $1 FOR UPDATE`, [existingId]);
        if (!prev) return { status: 404 };
      }
      // A new list is a draft until the admin publishes it.
      const isPublished =
        body.is_published !== undefined
          ? Boolean(body.is_published)
          : body.status !== undefined
            ? body.status === "published"
            : Boolean(prev?.is_published);
      const previousIds = prev ? await rankedIds(tx, existingId) : [];
      const nextIds = courseIds ?? previousIds;
      if (isPublished && !nextIds.length) return { status: 400 };
      // Kept when not sent: the page has no field for it.
      const displayOrder = Number.isInteger(body.display_order) ? body.display_order : (prev?.display_order ?? 0);

      const [listRow] = prev
        ? await tx(
            `UPDATE curated_lists SET title = $1, description = $2, is_published = $3, display_order = $4, updated_at = NOW()
             WHERE id = $5 RETURNING *`,
            [title, description, isPublished, displayOrder, existingId],
          )
        : await tx(
            `INSERT INTO curated_lists (title, description, is_published, display_order) VALUES ($1, $2, $3, $4) RETURNING *`,
            [title, description, isPublished, displayOrder],
          );
      if (courseIds) await writeCourses(tx, listRow.id, courseIds);

      await writeAuditLog(tx, {
        admin,
        action: prev ? "list_updated" : "list_created",
        targetType: "curated_list",
        targetId: listRow.id,
        previousValue: prev
          ? { title: prev.title, description: prev.description, is_published: prev.is_published, course_ids: previousIds }
          : null,
        newValue: {
          title: listRow.title,
          description: listRow.description,
          is_published: listRow.is_published,
          course_count: nextIds.length,
          course_ids: nextIds,
        },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });
      return { listRow, courseIds: nextIds };
    });

    if (result.status === 404) return c.json({ error: "NOT_FOUND", message: "List not found." }, 404);
    if (result.status === 400) return invalid("Add at least one course before publishing this list.");
    const { listRow } = result;
    return c.json(
      {
        list: { ...listRow, status: listRow.is_published ? "published" : "draft" },
        course_ids: result.courseIds,
      },
      existingId ? 200 : 201,
    );
  }
  app.post("/", (c) => saveList(c, null));
  app.put("/:id", (c) => saveList(c, Number(c.req.param("id"))));

  // A list's own image. Any admin who can edit lists can change it.
  const listId = (c) => {
    const id = Number(c.req.param("id"));
    return Number.isSafeInteger(id) && id > 0 && id < 2 ** 31 ? id : null;
  };
  const noList = (c) => c.json({ error: "NOT_FOUND", message: "List not found." }, 404);

  // The image the app shows for this list: its own, else the default.
  app.get("/:id/image", async (c) => {
    const id = listId(c);
    const [list] = id ? await sql("SELECT image_id FROM curated_lists WHERE id=$1", [id]) : [];
    if (!list) return noList(c);
    const [row] = await sql(
      `SELECT content_type, encode(data,'base64') AS data FROM branding_images
        WHERE id = COALESCE($1::int, (SELECT image_id FROM branding_settings WHERE key='default_listing_image'))`,
      [list.image_id],
    );
    if (!row) return c.redirect("/default-course-banner.jpg", 302);
    return c.body(Buffer.from(row.data, "base64"), 200, { "Content-Type": row.content_type });
  });

  const setImage = (c, id, image) =>
    sql.transaction(async (tx) => {
      const [before] = await tx("SELECT title, image_id FROM curated_lists WHERE id=$1 FOR UPDATE", [id]);
      if (!before) return null;
      if (!image && !before.image_id) return { image_id: null };
      const next = image ? await storeImage(tx, "list", image, c.get("admin").email) : null;
      await tx("UPDATE curated_lists SET image_id=$2, updated_at=NOW() WHERE id=$1", [id, next]);
      await writeAuditLog(tx, {
        admin: c.get("admin"),
        action: image ? "list_image_updated" : "list_image_reset_to_default",
        targetType: "curated_list",
        targetId: id,
        previousValue: { title: before.title, imageId: before.image_id ?? "default" },
        newValue: { title: before.title, imageId: next ?? "default", ...(image ? describeImage(image) : {}) },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });
      return { image_id: next };
    });

  app.post("/:id/image", async (c) => {
    const id = listId(c);
    if (!id) return noList(c);
    const { image, message } = await readImageUpload(c);
    if (!image) return c.json({ error: "INVALID_IMAGE", message }, 400);
    const result = await setImage(c, id, image);
    return result ? c.json(result, 201) : noList(c);
  });

  app.delete("/:id/image", async (c) => {
    const id = listId(c);
    const result = id ? await setImage(c, id, null) : null;
    return result ? c.json(result) : noList(c);
  });

  // Older databases may not have the review and award tables yet.
  const hasTable = async (db, name) => (await db(`SELECT to_regclass($1) IS NOT NULL AS ok`, [name]))[0].ok;

  async function usage(db, id) {
    const [row] = await db(
      `SELECT
         (SELECT COUNT(*)::int FROM curated_list_courses WHERE list_id = $1 AND COALESCE(counts_for_completion, true)) AS courses,
         (SELECT COUNT(DISTINCT p.user_id)::int FROM curated_list_courses lc JOIN played_courses p ON p.course_id = lc.course_id
           WHERE lc.list_id = $1 AND COALESCE(lc.counts_for_completion, true)) AS started`,
      [id],
    );
    const count = async (table, where) =>
      (await hasTable(db, table)) ? (await db(`SELECT COUNT(*)::int AS n FROM ${table} WHERE ${where}`, [id]))[0].n : 0;
    return {
      ...row,
      completed: await count("list_completion_awards", "list_id = $1 AND active"),
      reviews: await count("list_reviews", "list_id = $1"),
    };
  }

  // GET /api/lists/:id/usage — what deleting the list would affect (Owner-only)
  app.get("/:id/usage", requireAdmin(sql, { ownerOnly: true }), async (c) => {
    const id = listId(c);
    const [list] = id ? await sql(`SELECT title FROM curated_lists WHERE id = $1`, [id]) : [];
    if (!list) return noList(c);
    return c.json({ title: list.title, ...(await usage(sql, id)) });
  });

  // DELETE /api/lists/:id — Owner-only. All or nothing; golfers' rounds are kept.
  app.delete("/:id", requireAdmin(sql, { ownerOnly: true }), async (c) => {
    const id = listId(c);
    if (!id) return noList(c);
    const deleted = await sql.transaction(async (tx) => {
      const [list] = await tx(`SELECT id, title, description, is_published FROM curated_lists WHERE id = $1 FOR UPDATE`, [id]);
      if (!list) return false;
      const affected = await usage(tx, id);
      const courseIds = await rankedIds(tx, id);
      await tx(`DELETE FROM feed_posts WHERE post_type = 'list_complete' AND metadata->>'list_id' = $1`, [String(id)]);
      if (await hasTable(tx, "list_reviews")) await tx(`DELETE FROM list_reviews WHERE list_id = $1`, [id]);
      if (await hasTable(tx, "list_completion_awards")) await tx(`DELETE FROM list_completion_awards WHERE list_id = $1`, [id]);
      await tx(`DELETE FROM curated_list_courses WHERE list_id = $1`, [id]);
      await tx(`DELETE FROM curated_lists WHERE id = $1`, [id]);
      await writeAuditLog(tx, {
        admin: c.get("admin"),
        action: "list_deleted",
        targetType: "curated_list",
        targetId: id,
        previousValue: { ...list, course_ids: courseIds, golfers_started: affected.started, golfers_completed: affected.completed, reviews_removed: affected.reviews },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });
      return true;
    });
    return deleted ? c.json({ ok: true }) : noList(c);
  });
  return app;
}
