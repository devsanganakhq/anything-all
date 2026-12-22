import { Hono } from "hono";
import { getClientIp, getUserAgent, requireAdmin } from "../security/session.js";
import { writeAuditLog } from "../security/audit.js";
import {
  describeImage, isMissingSchema, MAX_BYTES, MIGRATION_NEEDED, MIN_SIDE, readImageUpload, storeImage,
} from "../utils/imageUpload.js";

const KEY = "default_listing_image";
const SLOTS = ["list_card", "course_card", "club_header"];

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
    const settings = await sql("SELECT * FROM branding_settings WHERE key = ANY($1::text[])", [[KEY, ...SLOTS]]);
    const ids = settings.flatMap((s) => [s.image_id, s.previous_image_id]).filter(Boolean);
    const rows = ids.length
      ? await sql(
          "SELECT id,content_type,byte_size,width,height,uploaded_by,created_at FROM branding_images WHERE id = ANY($1::int[])",
          [ids],
        )
      : [];
    const find = (id) => summary(rows.find((r) => r.id === id));
    const view = (key) => {
      const s = settings.find((row) => row.key === key);
      return {
        current: find(s?.image_id),
        previous: s?.has_previous ? find(s.previous_image_id) : null,
        canRestore: Boolean(s?.has_previous),
        fit: s?.fit ?? "contain",
      };
    };
    const { fit: _unused, ...general } = view(KEY);
    return {
      ...general,
      slots: Object.fromEntries(SLOTS.map((slot) => [slot, view(slot)])),
      limits: { maxBytes: MAX_BYTES, minSide: MIN_SIDE },
    };
  }
  const audit = (tx, c, key, action, previousId, nextId, extra = {}) =>
    writeAuditLog(tx, {
      admin: c.get("admin"),
      action,
      targetType: "branding",
      targetId: key,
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
          "SELECT content_type, encode(data,'base64') AS data FROM branding_images WHERE id=$1 AND kind = ANY($2::text[])",
          [id, [KEY, ...SLOTS]],
        )
      : [];
    if (!row) return c.json({ error: "NOT_FOUND", message: "Image not found." }, 404);
    return c.body(Buffer.from(row.data, "base64"), 200, { "Content-Type": row.content_type });
  });

  // Points a setting at a new image (null = fall back), remembering the one before.
  const point = (c, key, image, action) =>
    sql.transaction(async (tx) => {
      await tx("INSERT INTO branding_settings(key) VALUES($1) ON CONFLICT (key) DO NOTHING", [key]);
      // Lock the row so two uploads cannot both record the same "previous".
      const [before] = await tx("SELECT image_id FROM branding_settings WHERE key=$1 FOR UPDATE", [key]);
      if (!image && !before.image_id) return;
      const id = image ? await storeImage(tx, key, image, c.get("admin").email) : null;
      await tx(
        "UPDATE branding_settings SET previous_image_id=image_id, has_previous=true, image_id=$2, updated_at=NOW() WHERE key=$1",
        [key, id],
      );
      await audit(tx, c, key, action, before.image_id, id, image ? describeImage(image) : {});
    });

  const upload = async (c, key, action) => {
    const { image, message } = await readImageUpload(c);
    if (!image) return c.json({ error: "INVALID_IMAGE", message }, 400);
    await point(c, key, image, action);
    return c.json(await state(), 201);
  };

  // Swaps current and previous, so a restore can itself be undone.
  const restore = async (c, key, action) => {
    const restored = await sql.transaction(async (tx) => {
      const [before] = await tx("SELECT * FROM branding_settings WHERE key=$1 FOR UPDATE", [key]);
      if (!before?.has_previous) return false;
      await tx(
        "UPDATE branding_settings SET image_id=previous_image_id, previous_image_id=image_id, updated_at=NOW() WHERE key=$1",
        [key],
      );
      await audit(tx, c, key, action, before.image_id, before.previous_image_id);
      return true;
    });
    if (!restored)
      return c.json({ error: "NOTHING_TO_RESTORE", message: "There is no previous image to restore." }, 409);
    return c.json(await state());
  };

  app.post("/default-course-image", (c) => upload(c, KEY, "branding_default_image_uploaded"));
  app.post("/default-course-image/restore", (c) => restore(c, KEY, "branding_default_image_restored"));

  const slot = (c) => (SLOTS.includes(c.req.param("slot")) ? c.req.param("slot") : null);
  const noSlot = (c) => c.json({ error: "NOT_FOUND", message: "Unknown image place." }, 404);

  app.post("/slots/:slot/image", (c) => (slot(c) ? upload(c, slot(c), "branding_place_image_uploaded") : noSlot(c)));
  app.post("/slots/:slot/restore", (c) => (slot(c) ? restore(c, slot(c), "branding_place_image_restored") : noSlot(c)));
  app.delete("/slots/:slot/image", async (c) => {
    if (!slot(c)) return noSlot(c);
    await point(c, slot(c), null, "branding_place_image_removed");
    return c.json(await state());
  });
  app.put("/slots/:slot/fit", async (c) => {
    const key = slot(c);
    if (!key) return noSlot(c);
    const { fit } = (await c.req.json().catch(() => ({}))) || {};
    if (!["contain", "cover"].includes(fit))
      return c.json({ error: "INVALID_INPUT", message: "Choose Fit or Fill." }, 400);
    await sql.transaction(async (tx) => {
      await tx("INSERT INTO branding_settings(key) VALUES($1) ON CONFLICT (key) DO NOTHING", [key]);
      const [before] = await tx("SELECT fit FROM branding_settings WHERE key=$1 FOR UPDATE", [key]);
      if (before.fit === fit) return;
      await tx("UPDATE branding_settings SET fit=$2, updated_at=NOW() WHERE key=$1", [key, fit]);
      await writeAuditLog(tx, {
        admin: c.get("admin"),
        action: "branding_place_fit_changed",
        targetType: "branding",
        targetId: key,
        previousValue: { fit: before.fit },
        newValue: { fit },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });
    });
    return c.json(await state());
  });
  return app;
}
