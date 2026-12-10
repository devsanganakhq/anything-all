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

  async function saveList(c, existingId) {
    const admin = c.get("admin");
    const body = await c.req.json().catch(() => ({}));
    const title = String(body.title || "").trim();
    const description = String(body.description || "").trim();
    const isPublished =
      body.is_published !== undefined
        ? Boolean(body.is_published)
        : body.status === "draft"
          ? false
          : true;
    const displayOrder = Number.isFinite(Number(body.display_order))
      ? Number(body.display_order)
      : 0;
    const rawCourseIds = Array.isArray(body.course_ids)
      ? body.course_ids
      : Array.isArray(body.courseIds)
        ? body.courseIds
        : [];
    const courseIds = [...new Set(rawCourseIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))];

    if (!title) {
      return c.json({ error: "INVALID_INPUT", message: "List title is required." }, 400);
    }

    const result = await sql.transaction(async (tx) => {
      let prev = null;
      let listRow;

      if (existingId) {
        const rows = await tx(`SELECT * FROM curated_lists WHERE id = $1 LIMIT 1`, [existingId]);
        if (!rows.length) throw Object.assign(new Error("List not found."), { status: 404 });
        prev = rows[0];

        const [updated] = await tx(
          `UPDATE curated_lists
           SET title = $1,
               description = $2,
               is_published = $3,
               display_order = $4,
               updated_at = NOW()
           WHERE id = $5
           RETURNING *`,
          [title, description, isPublished, displayOrder, existingId],
        );
        listRow = updated;

        // Only clear the ranked (counts_for_completion=true) rows. Bonus /
        // non-counted rows do not appear in the admin edit UI, so wiping
        // everything used to delete them silently.
        await tx(
          `DELETE FROM curated_list_courses
            WHERE list_id = $1 AND COALESCE(counts_for_completion, true) = true`,
          [existingId],
        );
      } else {
        const [inserted] = await tx(
          `INSERT INTO curated_lists (title, description, is_published, display_order)
           VALUES ($1, $2, $3, $4)
           RETURNING *`,
          [title, description, isPublished, displayOrder],
        );
        listRow = inserted;
      }

      for (let i = 0; i < courseIds.length; i++) {
        // ON CONFLICT: a bonus row may already exist for this course; keep it
        // but move it into the ranked set at the position the admin chose.
        await tx(
          `INSERT INTO curated_list_courses (list_id, course_id, position, counts_for_completion)
           VALUES ($1, $2, $3, true)
           ON CONFLICT (list_id, course_id)
           DO UPDATE SET position = EXCLUDED.position, counts_for_completion = true`,
          [listRow.id, courseIds[i], i + 1],
        );
      }

      await writeAuditLog(tx, {
        admin,
        action: existingId ? "list_updated" : "list_created",
        targetType: "curated_list",
        targetId: listRow.id,
        previousValue: prev
          ? { title: prev.title, description: prev.description, is_published: prev.is_published }
          : null,
        newValue: {
          title: listRow.title,
          description: listRow.description,
          is_published: listRow.is_published,
          course_count: courseIds.length,
          course_ids: courseIds,
        },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });

      return listRow;
    });

    return c.json(
      {
        list: { ...result, status: result.is_published ? "published" : "draft" },
        course_ids: courseIds,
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

  // DELETE /api/lists/:id — Owner-only
  app.delete("/:id", requireAdmin(sql, { ownerOnly: true }), async (c) => {
    const admin = c.get("admin");
    const id = Number(c.req.param("id"));
    const rows = await sql(`SELECT id, title FROM curated_lists WHERE id = $1`, [id]);
    if (!rows.length) return c.json({ error: "NOT_FOUND" }, 404);

    await sql(`DELETE FROM curated_list_courses WHERE list_id = $1`, [id]);
    await sql(`DELETE FROM curated_lists WHERE id = $1`, [id]);

    await writeAuditLog(sql, {
      admin,
      action: "list_deleted",
      targetType: "curated_list",
      targetId: id,
      previousValue: rows[0],
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });
    return c.json({ ok: true });
  });

  return app;
}
