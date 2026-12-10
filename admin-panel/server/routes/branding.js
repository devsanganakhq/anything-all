import { Hono } from "hono";
import { getClientIp, getUserAgent, requireAdmin } from "../security/session.js";
import { writeAuditLog } from "../security/audit.js";
import {
  describeImage, isMissingSchema, MAX_BYTES, MIGRATION_NEEDED, MIN_SIDE, readImageUpload, storeImage,
} from "../utils/imageUpload.js";

const KEY = "default_listing_image";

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

/** Owner-only management of the default list and course image. Every change is audited. */
export function createBrandingRoutes({ sql }) {
  const app = new Hono();
  app.use("*", requireAdmin(sql, { ownerOnly: true }));
  app.onError((err, c) => {
    if (isMissingSchema(err)) return c.json(MIGRATION_NEEDED, 503);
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
    const { image, message } = await readImageUpload(c);
    if (!image) return c.json({ error: "INVALID_IMAGE", message }, 400);

    await sql.transaction(async (tx) => {
      await tx("INSERT INTO branding_settings(key) VALUES($1) ON CONFLICT (key) DO NOTHING", [KEY]);
      // Lock the row so two uploads cannot both record the same "previous".
      const [before] = await tx("SELECT image_id FROM branding_settings WHERE key=$1 FOR UPDATE", [KEY]);
      const id = await storeImage(tx, KEY, image, c.get("admin").email);
      await tx(
        "UPDATE branding_settings SET previous_image_id=image_id, has_previous=true, image_id=$2, updated_at=NOW() WHERE key=$1",
        [KEY, id],
      );
      await audit(tx, c, "branding_default_image_uploaded", before.image_id, id, describeImage(image));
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
