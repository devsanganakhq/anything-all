import { Hono } from "hono";
import { getClientIp, getUserAgent, requireAdmin } from "../security/session.js";
import { writeAuditLog } from "../security/audit.js";
import { formatAdminCourseLabel } from "../utils/formatCourse.js";

function slugify(str) {
  return String(str || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function createListsRoutes({ sql }) {
  const app = new Hono();
  app.use("*", requireAdmin(sql));

  // GET /api/lists — all curated lists with ordered courses
  app.get("/", async (c) => {
    const lists = await sql(
      `SELECT id, slug, title, description, display_order, status, created_at
       FROM curated_lists
       ORDER BY display_order ASC, id ASC`,
    );
    const items = await sql(
      `SELECT clc.list_id, clc.course_id, clc.position,
              c.club_name, c.name, c.city, c.county, c.country
       FROM curated_list_courses clc
       JOIN courses c ON c.id = clc.course_id
       WHERE COALESCE(clc.counts_for_completion, true) = true
       ORDER BY clc.position ASC`,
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
        courses: byList.get(l.id) || [],
      })),
    });
  });

  async function saveList(c, existingId) {
    const admin = c.get("admin");
    const body = await c.req.json().catch(() => ({}));
    const title = String(body.title || "").trim();
    const description = String(body.description || "").trim();
    const status = body.status === "draft" ? "draft" : "published";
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
           SET title = $1, description = $2, status = $3, display_order = $4
           WHERE id = $5
           RETURNING *`,
          [title, description, status, displayOrder, existingId],
        );
        listRow = updated;

        await tx(`DELETE FROM curated_list_courses WHERE list_id = $1`, [existingId]);
      } else {
        const slug = slugify(body.slug || title) || `list-${Date.now()}`;
        const [inserted] = await tx(
          `INSERT INTO curated_lists (slug, title, description, status, display_order)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING *`,
          [slug, title, description, status, displayOrder],
        );
        listRow = inserted;
      }

      for (let i = 0; i < courseIds.length; i++) {
        await tx(
          `INSERT INTO curated_list_courses (list_id, course_id, position, counts_for_completion)
           VALUES ($1, $2, $3, true)`,
          [listRow.id, courseIds[i], i + 1],
        );
      }

      await writeAuditLog(tx, {
        admin,
        action: existingId ? "list_updated" : "list_created",
        targetType: "curated_list",
        targetId: listRow.id,
        previousValue: prev
          ? { title: prev.title, description: prev.description, status: prev.status }
          : null,
        newValue: {
          title: listRow.title,
          description: listRow.description,
          status: listRow.status,
          course_count: courseIds.length,
          course_ids: courseIds,
        },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });

      return listRow;
    });

    return c.json({ list: result, course_ids: courseIds }, existingId ? 200 : 201);
  }

  app.post("/", (c) => saveList(c, null));
  app.put("/:id", (c) => saveList(c, Number(c.req.param("id"))));

  // DELETE /api/lists/:id — Owner-only
  app.delete("/:id", requireAdmin(sql, { ownerOnly: true }), async (c) => {
    const admin = c.get("admin");
    const id = Number(c.req.param("id"));
    const rows = await sql(`SELECT id, title, slug FROM curated_lists WHERE id = $1`, [id]);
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
