import { Hono } from "hono";
import { getClientIp, getUserAgent, requireAdmin } from "../security/session.js";
import { writeAuditLog } from "../security/audit.js";
import { describeImage, readImageUpload } from "../utils/imageUpload.js";

// Club logos are often small; photos and banners are held to the usual minimum.
const KINDS = { logo: { minSide: 100 }, hero: {}, photo: {} };

/** Uploads a course image file and returns the URL to save on the course. */
export function createUploadRoutes({ sql, storage }) {
  const app = new Hono();
  app.use("*", requireAdmin(sql));

  app.get("/status", (c) => c.json({ ready: Boolean(storage) }));

  app.post("/:kind", async (c) => {
    const kind = c.req.param("kind");
    if (!Object.hasOwn(KINDS, kind)) return c.json({ error: "NOT_FOUND" }, 404);
    if (!storage)
      return c.json(
        { error: "STORAGE_NOT_CONFIGURED", message: "File upload isn't set up on this admin site yet. Paste an image URL instead." },
        503,
      );
    const { image, message } = await readImageUpload(c, KINDS[kind]);
    if (!image) return c.json({ error: "INVALID_IMAGE", message }, 400);

    let url;
    try {
      url = await storage.upload(image, kind);
    } catch (err) {
      console.error("[admin-upload]", err?.name || "upload failed");
      return c.json({ error: "UPLOAD_FAILED", message: "The file could not be stored. Try again." }, 502);
    }
    await writeAuditLog(sql, {
      admin: c.get("admin"),
      action: "course_image_file_uploaded",
      targetType: "upload",
      newValue: { kind, url, ...describeImage(image) },
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });
    return c.json({ url }, 201);
  });

  return app;
}
