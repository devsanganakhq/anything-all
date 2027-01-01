// Course drawer images: upload, save on the course, several photos, captions, order, remove.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { createAdminApp } from "../server/app.js";
import { createAdminSession } from "../server/security/session.js";
import { createStorage } from "../server/utils/storage.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...p) => fs.readFileSync(path.resolve(root, ...p), "utf8");
const ORIGIN = "https://admin.heathlandlinks.test";
const ENV = { S3_BUCKET: "b", S3_PUBLIC_BASE_URL: "https://cdn.test/", AWS_ACCESS_KEY_ID: "k", AWS_SECRET_ACCESS_KEY: "s" };

function png(width, height) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(Buffer.alloc((width * 3 + 1) * height))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

describe("Course images", () => {
  let pg, sql, app, bare, editor, courseId;
  const stored = [];

  const call = (urlPath, { method = "GET", body, cookie = editor, target = app } = {}) =>
    target.request(`${ORIGIN}${urlPath}`, {
      method,
      headers: {
        Cookie: cookie,
        ...(method === "GET" ? {} : { "X-Admin-Requested-With": "1", Origin: ORIGIN, "Content-Type": "application/json" }),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  const upload = (kind, buf, options) =>
    call(`/api/uploads/${kind}`, { method: "POST", body: { dataUrl: `data:image/png;base64,${buf.toString("base64")}` }, ...options });
  const detail = async () => (await call(`/api/courses/${courseId}`)).json();
  const actions = async () =>
    (await sql("SELECT action FROM admin_audit_log ORDER BY id")).map((r) => r.action);

  beforeAll(async () => {
    pg = new PGlite();
    sql = async (text, params = []) => (await pg.query(text, params)).rows;
    sql.transaction = (fn) =>
      pg.transaction((client) => fn(async (text, params = []) => (await client.query(text, params)).rows));
    await pg.exec(read("..", "web", "schema.sql").replace(/CREATE EXTENSION IF NOT EXISTS\s+"?pgcrypto"?;/gi, ""));
    await pg.exec(read("migrations", "20261130_admin_panel.sql"));
    const options = { sql, encryptionKeyHex: crypto.randomBytes(32).toString("hex"), adminAppUrl: ORIGIN };
    const storage = createStorage(ENV, { client: { send: async (command) => stored.push(command.input) } });
    app = createAdminApp({ ...options, storage });
    bare = createAdminApp(options);
    const [row] = await sql(
      `INSERT INTO admin_accounts (email, full_name, role, status, password_hash, totp_secret_enc, totp_enabled)
       VALUES ('editor@heathlandlinks.com', 'E', 'editor', 'active', 'x', 'x', true) RETURNING id`,
    );
    editor = `hl_admin_session=${(await createAdminSession(sql, { adminId: row.id, twoFactorVerified: true })).rawToken}`;
    courseId = (await sql("INSERT INTO courses(name,club_name,country) VALUES('Old','Test Club','England') RETURNING id"))[0].id;
  }, 60000);
  afterAll(() => pg?.close());

  it("says clearly when file storage is not configured, and URLs still work", async () => {
    expect(createStorage({})).toBeNull();
    expect(await (await call("/api/uploads/status", { target: bare })).json()).toEqual({ ready: false });
    const res = await upload("hero", png(400, 300), { target: bare });
    expect(res.status).toBe(503);
    expect((await res.json()).message).toMatch(/Paste an image URL/);
    const added = await call(`/api/courses/${courseId}/photos`, { method: "POST", body: { image_url: "https://x.test/a.jpg", caption: "By URL" }, target: bare });
    expect(added.status).toBe(201);
  });

  it("stores an uploaded file and refuses bad ones", async () => {
    const res = await upload("hero", png(800, 400));
    expect(res.status).toBe(201);
    const { url } = await res.json();
    expect(url).toMatch(/^https:\/\/cdn\.test\/uploads\/admin\/hero\/[0-9a-f-]+\.png$/);
    expect(stored.at(-1)).toMatchObject({ Bucket: "b", ContentType: "image/png" });
    expect(stored.at(-1).Body.equals(png(800, 400))).toBe(true);

    const count = stored.length;
    for (const [kind, buf, status] of [
      ["hero", Buffer.from("<svg/>".padEnd(60)), 400],
      ["hero", png(150, 150), 400],
      ["hero", Buffer.concat([png(400, 300), Buffer.alloc(5 * 1024 * 1024)]), 400],
      ["constructor", png(400, 300), 404],
    ]) expect((await upload(kind, buf)).status).toBe(status);
    expect((await upload("logo", png(150, 150))).status).toBe(201); // small logos are fine
    expect((await upload("hero", png(400, 300), { cookie: "" })).status).toBe(401);
    expect(stored.length).toBe(count + 1);
  });

  it("saves logo and hero on the course, and Remove clears them", async () => {
    const logo = (await (await upload("logo", png(300, 300))).json()).url;
    const hero = (await (await upload("hero", png(900, 500))).json()).url;
    await call(`/api/courses/${courseId}`, { method: "PATCH", body: { official_logo_url: logo, course_image_url: hero } });
    expect((await detail()).course).toMatchObject({ official_logo_url: logo, course_image_url: hero });
    await call(`/api/courses/${courseId}`, { method: "PATCH", body: { official_logo_url: "", course_image_url: "" } });
    expect((await detail()).course).toMatchObject({ official_logo_url: null, course_image_url: null });
  });

  it("adds several photos with captions, reorders, edits, replaces and removes them", async () => {
    for (const caption of ["Second", "Third"]) {
      const { url } = await (await upload("photo", png(600, 400))).json();
      expect((await call(`/api/courses/${courseId}/photos`, { method: "POST", body: { image_url: url, caption } })).status).toBe(201);
    }
    let { photos } = await detail();
    expect(photos.map((p) => p.caption)).toEqual(["By URL", "Second", "Third"]);

    const ids = [photos[2].id, photos[0].id, photos[1].id];
    expect((await call(`/api/courses/${courseId}/photos/order`, { method: "PUT", body: { ids } })).status).toBe(200);
    expect((await detail()).photos.map((p) => p.caption)).toEqual(["Third", "By URL", "Second"]);
    // A stale or partial order is refused.
    expect((await call(`/api/courses/${courseId}/photos/order`, { method: "PUT", body: { ids: ids.slice(1) } })).status).toBe(409);

    const target = `/api/courses/${courseId}/photos/${ids[0]}`;
    expect((await call(target, { method: "PATCH", body: { caption: "New caption" } })).status).toBe(200);
    expect((await call(target, { method: "PATCH", body: { image_url: "https://x.test/new.jpg" } })).status).toBe(200);
    expect((await call(target, { method: "PATCH", body: { image_url: "javascript:alert(1)" } })).status).toBe(400);
    expect((await detail()).photos[0]).toMatchObject({ caption: "New caption", image_url: "https://x.test/new.jpg" });

    const [other] = await sql("INSERT INTO courses(name,club_name,country) VALUES('B','B','England') RETURNING id");
    expect((await call(`/api/courses/${other.id}/photos/${ids[0]}`, { method: "PATCH", body: { caption: "x" } })).status).toBe(404);
    await sql("UPDATE course_photos SET is_official=false WHERE id=$1", [ids[1]]);
    expect((await call(`/api/courses/${courseId}/photos/${ids[1]}`, { method: "PATCH", body: { caption: "x" } })).status).toBe(403);

    expect((await call(target, { method: "DELETE" })).status).toBe(200);
    expect((await detail()).photos).toHaveLength(2);
    const log = await actions();
    for (const action of ["course_image_file_uploaded", "course_updated", "course_photo_uploaded", "course_photos_reordered", "course_photo_updated", "course_photo_removed"])
      expect(log).toContain(action);
    expect(log.filter((a) => a === "course_photos_reordered")).toHaveLength(1);
  });
});
