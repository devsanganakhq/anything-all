import { Hono } from "hono";
import { getClientIp, getUserAgent, requireAdmin } from "../security/session.js";
import { writeAuditLog } from "../security/audit.js";
import { imageInfo } from "../utils/imageInfo.js";

const KEY = "default_course";
export const MAX_BYTES = 2 * 1024 * 1024;
export const MIN_SIDE = 400;
const MAX_SIDE = 6000;

const summary = (row) =>
  row
    ? {
        id: row.id,
        contentType: row.content_type,
        byteSize: row.byte_size,
        width: row.width,
        height: row.height,
        uploadedBy: row.uploaded_by,
        createdAt: row.created_at,
      }
    : null;

/** Owner-only management of the default course image. Every change is audited. */
export function createBrandingRoutes({ sql }) {
  const app = new Hono();
  app.use("*", requireAdmin(sql, { ownerOnly: true }));
  app.onError((err, c) => {
    if (err?.code === "42P01")
      return c.json(
        { error: "MIGRATION_REQUIRED", message: "Branding is not set up on this database yet (migration 20261210_branding)." },
        503,
      );
    throw err;
  });

  async function state() {
    const [settings] = await sql("SELECT * FROM branding_settings WHERE key=$1", [KEY]);
    const ids = [settings?.image_id, settings?.previous_image_id].filter(Boolean);
    const rows = ids.length
      ? await sql(
          "SELECT id,content_type,byte_size,width,height,uploaded_by,created_at FROM branding_images WHERE id = ANY($1::int[])",
          [ids],
        )
      : [];
    const find = (id) => summary(rows.find((r) => r.id === id));
    return {
      current: find(settings?.image_id),
      previous: settings?.has_previous ? find(settings.previous_image_id) : null,
      canRestore: Boolean(settings?.has_previous),
      limits: { maxBytes: MAX_BYTES, minSide: MIN_SIDE },
    };
  }

  const audit = (tx, c, action, previousId, nextId, extra = {}) =>
    writeAuditLog(tx, {
      admin: c.get("admin"),
      action,
      targetType: "branding",
      targetId: KEY,
      previousValue: { imageId: previousId ?? "built-in" },
      newValue: { imageId: nextId ?? "built-in", ...extra },
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });

  app.get("/", async (c) => c.json(await state()));

  app.get("/images/:id", async (c) => {
    const id = Number(c.req.param("id"));
    const [row] = Number.isSafeInteger(id) && id > 0 && id < 2 ** 31
      ? await sql(
          "SELECT content_type, encode(data,'base64') AS data FROM branding_images WHERE id=$1 AND kind=$2",
          [id, KEY],
        )
      : [];
    if (!row) return c.json({ error: "NOT_FOUND", message: "Image not found." }, 404);
    return c.body(Buffer.from(row.data, "base64"), 200, { "Content-Type": row.content_type });
  });

  app.post("/default-course-image", async (c) => {
    const bad = (message) => c.json({ error: "INVALID_IMAGE", message }, 400);
    // Base64 is 4/3 of the file; reject oversized bodies before parsing them.
    if (Number(c.req.header("content-length") || 0) > MAX_BYTES * 1.4 + 1024)
      return bad("The image is larger than 2 MB.");
    const body = await c.req.json().catch(() => null);
    const match = /^data:[^;,]*;base64,([A-Za-z0-9+/]+={0,2})$/.exec(body?.dataUrl || "");
    if (!match) return bad("Choose a JPEG, PNG or WebP image.");
    const buf = Buffer.from(match[1], "base64");
    if (buf.length > MAX_BYTES) return bad("The image is larger than 2 MB.");
    const info = imageInfo(buf);
    if (!info) return bad("Only JPEG, PNG and WebP images are allowed.");
    if (Math.min(info.width, info.height) < MIN_SIDE)
      return bad(`The image is too small. Both sides must be at least ${MIN_SIDE} pixels.`);
    if (Math.max(info.width, info.height) > MAX_SIDE)
      return bad(`The image is too large. Neither side may exceed ${MAX_SIDE} pixels.`);

    await sql.transaction(async (tx) => {
      await tx("INSERT INTO branding_settings(key) VALUES($1) ON CONFLICT (key) DO NOTHING", [KEY]);
      // Lock the row so two uploads cannot both record the same "previous".
      const [before] = await tx("SELECT image_id FROM branding_settings WHERE key=$1 FOR UPDATE", [KEY]);
      const [image] = await tx(
        `INSERT INTO branding_images(kind,content_type,data,byte_size,width,height,uploaded_by)
         VALUES($1,$2,decode($3,'base64'),$4,$5,$6,$7) RETURNING id`,
        [KEY, info.type, buf.toString("base64"), buf.length, info.width, info.height, c.get("admin").email],
      );
      await tx(
        "UPDATE branding_settings SET previous_image_id=image_id, has_previous=true, image_id=$2, updated_at=NOW() WHERE key=$1",
        [KEY, image.id],
      );
      await audit(tx, c, "branding_default_image_uploaded", before.image_id, image.id, {
        contentType: info.type,
        byteSize: buf.length,
        width: info.width,
        height: info.height,
      });
    });
    return c.json(await state(), 201);
  });

  // Swaps current and previous, so a restore can itself be undone.
  app.post("/default-course-image/restore", async (c) => {
    const restored = await sql.transaction(async (tx) => {
      const [before] = await tx("SELECT * FROM branding_settings WHERE key=$1 FOR UPDATE", [KEY]);
      if (!before?.has_previous) return false;
      await tx(
        "UPDATE branding_settings SET image_id=previous_image_id, previous_image_id=image_id, updated_at=NOW() WHERE key=$1",
        [KEY],
      );
      await audit(tx, c, "branding_default_image_restored", before.image_id, before.previous_image_id);
      return true;
    });
    if (!restored)
      return c.json({ error: "NOTHING_TO_RESTORE", message: "There is no previous image to restore." }, 409);
    return c.json(await state());
  });

  return app;
}
