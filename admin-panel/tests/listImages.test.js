// List images end to end: panel upload / use default / change default, read by the app's list API.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { createAdminApp } from "../server/app.js";
import { createAdminSession } from "../server/security/session.js";
import { brandingService } from "../../web/src/app/api/utils/branding.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...p) => fs.readFileSync(path.resolve(root, ...p), "utf8");
const ORIGIN = "https://admin.heathlandlinks.test";

function png(width, height, shade = 0) {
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
    chunk("IDAT", zlib.deflateSync(Buffer.alloc((width * 3 + 1) * height, shade))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

describe("List images", () => {
  let pg, sql, app, owner, editor, appApi, a, b;

  const call = (urlPath, { method = "GET", cookie = owner, body } = {}) =>
    app.request(`${ORIGIN}${urlPath}`, {
      method,
      headers: {
        Cookie: cookie,
        ...(method === "GET" ? {} : { "X-Admin-Requested-With": "1", Origin: ORIGIN, "Content-Type": "application/json" }),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  const upload = (id, buf, options) =>
    call(`/api/lists/${id}/image`, { method: "POST", body: { dataUrl: `data:image/png;base64,${buf.toString("base64")}` }, ...options });
  const uploadDefault = (buf) =>
    call("/api/branding/default-course-image", { method: "POST", body: { dataUrl: `data:image/png;base64,${buf.toString("base64")}` } });
  // What the app receives for its list cards.
  const appLists = async () => {
    const rows = await appApi.withListImages(await sql("SELECT * FROM curated_lists ORDER BY id"));
    return Object.fromEntries(rows.map((l) => [l.id, { own: l.has_image, url: l.image_url }]));
  };
  const audits = async () =>
    (await sql("SELECT action, actor_email, target_id FROM admin_audit_log WHERE action LIKE 'list_image%' ORDER BY id"));

  beforeAll(async () => {
    pg = new PGlite();
    sql = async (text, params = []) => (await pg.query(text, params)).rows;
    sql.transaction = (fn) =>
      pg.transaction((client) => fn(async (text, params = []) => (await client.query(text, params)).rows));
    await pg.exec(read("..", "web", "schema.sql").replace(/CREATE EXTENSION IF NOT EXISTS\s+"?pgcrypto"?;/gi, ""));
    await pg.exec(read("..", "web", "migrations", "20261017_activity.sql"));
    await pg.exec(read("..", "web", "migrations", "20261019_list_sources.sql"));
    await pg.exec(read("migrations", "20261130_admin_panel.sql"));
    app = createAdminApp({ sql, encryptionKeyHex: crypto.randomBytes(32).toString("hex"), adminAppUrl: ORIGIN });
    appApi = brandingService(sql);
    const session = async (email, role) => {
      const [row] = await sql(
        `INSERT INTO admin_accounts (email, full_name, role, status, password_hash, totp_secret_enc, totp_enabled)
         VALUES ($1, $1, $2, 'active', 'x', 'x', true) RETURNING id`,
        [email, role],
      );
      return `hl_admin_session=${(await createAdminSession(sql, { adminId: row.id, twoFactorVerified: true })).rawToken}`;
    };
    owner = await session("owner@heathlandlinks.com", "owner");
    editor = await session("editor@heathlandlinks.com", "editor");
    [a, b] = (await sql("INSERT INTO curated_lists(title,is_published) VALUES('A',true),('B',true) RETURNING id")).map((r) => r.id);
  }, 60000);
  afterAll(() => pg?.close());

  it("before the migrations the page still lists, and the app gets the built-in image", async () => {
    expect((await call("/api/lists")).status).toBe(200);
    expect((await upload(a, png(400, 300))).status).toBe(503);
    expect((await appLists())[a]).toEqual({ own: false, url: "/default-listing-image.jpg" });
    await pg.exec(read("..", "web", "migrations", "20261210_branding.sql"));
    await pg.exec(read("..", "web", "migrations", "20261211_list_images.sql"));
    const [setting] = await sql("SELECT image_id FROM branding_settings WHERE key='default_listing_image'");
    expect(setting).toEqual({ image_id: null });
  });

  it("1. an uploaded list image reaches the app, for that list only", async () => {
    const res = await upload(a, png(800, 500, 7));
    expect(res.status).toBe(201);
    const { image_id } = await res.json();
    const lists = await appLists();
    expect(lists[a]).toEqual({ own: true, url: `/api/branding/image?v=${image_id}` });
    expect(lists[b].own).toBe(false);
    expect((await appApi.image(String(image_id))).body.equals(png(800, 500, 7))).toBe(true);
    const preview = await call(`/api/lists/${a}/image`, { cookie: editor });
    expect(Buffer.from(await preview.arrayBuffer()).equals(png(800, 500, 7))).toBe(true);
  });

  it("3. a new default reaches every list without its own image, and not the one with its own", async () => {
    const own = (await appLists())[a].url;
    const { current } = await (await uploadDefault(png(600, 600, 3))).json();
    const lists = await appLists();
    expect(lists[b].url).toBe(`/api/branding/image?v=${current.id}`);
    expect(lists[a].url).toBe(own);
    expect((await appApi.current()).url).toBe(lists[b].url); // courses without a photo read this
    const preview = await call(`/api/lists/${b}/image`);
    expect(Buffer.from(await preview.arrayBuffer()).equals(png(600, 600, 3))).toBe(true);
  });

  it("2. Use default puts the list back on the default", async () => {
    expect((await call(`/api/lists/${a}/image`, { method: "DELETE" })).status).toBe(200);
    const lists = await appLists();
    expect(lists[a]).toEqual(lists[b]);
    // Pressing it again changes and logs nothing.
    const before = (await audits()).length;
    await call(`/api/lists/${a}/image`, { method: "DELETE" });
    expect((await audits()).length).toBe(before);
  });

  it("4. refuses wrong types, oversize files, unknown lists and signed-out callers", async () => {
    const bad = async (buf, pattern) => {
      const res = await upload(a, buf);
      expect(res.status).toBe(400);
      expect((await res.json()).message).toMatch(pattern);
    };
    await bad(Buffer.from("%PDF-1.7".padEnd(80, "x")), /Only JPG, PNG and WebP/);
    await bad(Buffer.concat([png(400, 300), Buffer.alloc(5 * 1024 * 1024)]), /larger than 5 MB/);
    expect((await upload(999999, png(400, 300))).status).toBe(404);
    expect((await upload(a, png(400, 300), { cookie: "" })).status).toBe(401);
    expect((await appLists())[a].own).toBe(false);
  });

  it("editors can set list images, not the default; every change is audited once", async () => {
    expect((await upload(b, png(400, 300), { cookie: editor })).status).toBe(201);
    expect((await call("/api/branding", { cookie: editor })).status).toBe(403);
    expect((await audits()).map((l) => [l.action, l.actor_email.split("@")[0], l.target_id])).toEqual([
      ["list_image_updated", "owner", String(a)],
      ["list_image_reset_to_default", "owner", String(a)],
      ["list_image_updated", "editor", String(b)],
    ]);
    // Editing the list's text keeps its image.
    await call(`/api/lists/${b}`, { method: "PUT", body: { title: "B2", description: "", course_ids: [], is_published: false } });
    expect((await appLists())[b].own).toBe(true);
  });
});
