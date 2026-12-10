// Default course image: owner-only, validated, audited, restorable, and read by the app API.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { createAdminApp } from "../server/app.js";
import { createAdminSession } from "../server/security/session.js";
import { imageInfo } from "../server/utils/imageInfo.js";
import { brandingService } from "../../web/src/app/api/utils/branding.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...p) => fs.readFileSync(path.resolve(root, ...p), "utf8");
const ORIGIN = "https://admin.heathlandlinks.test";

// A real, decodable PNG of the given size.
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
  const rows = Buffer.alloc((width * 3 + 1) * height);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
const dataUrl = (buf, type = "image/png") => `data:${type};base64,${buf.toString("base64")}`;

describe("Branding: default course image", () => {
  let pg, sql, app, owner, editor, appApi;

  const call = (urlPath, { method = "GET", cookie = "", body, headers = {} } = {}) =>
    app.request(`${ORIGIN}${urlPath}`, {
      method,
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(method === "GET" ? {} : { "X-Admin-Requested-With": "1", Origin: ORIGIN, "Content-Type": "application/json" }),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  const upload = (cookie, buf, type) =>
    call("/api/branding/default-course-image", { method: "POST", cookie, body: { dataUrl: dataUrl(buf, type) } });
  const restore = (cookie) =>
    call("/api/branding/default-course-image/restore", { method: "POST", cookie, body: {} });
  const audits = () =>
    sql("SELECT action, actor_email, previous_value, new_value FROM admin_audit_log WHERE target_type='branding' ORDER BY id");

  beforeAll(async () => {
    pg = new PGlite();
    sql = async (text, params = []) => (await pg.query(text, params)).rows;
    sql.transaction = (fn) =>
      pg.transaction((client) => fn(async (text, params = []) => (await client.query(text, params)).rows));
    await pg.exec(read("..", "web", "schema.sql").replace(/CREATE EXTENSION IF NOT EXISTS\s+"?pgcrypto"?;/gi, ""));
    await pg.exec(read("migrations", "20261130_admin_panel.sql"));
    appApi = brandingService(sql);
    app = createAdminApp({ sql, encryptionKeyHex: crypto.randomBytes(32).toString("hex"), adminAppUrl: ORIGIN });

    const session = async (email, role) => {
      const [row] = await sql(
        `INSERT INTO admin_accounts (email, full_name, role, status, password_hash, totp_secret_enc, totp_enabled)
         VALUES ($1, $1, $2, 'active', 'x', 'x', true) RETURNING id`,
        [email, role],
      );
      const { rawToken } = await createAdminSession(sql, { adminId: row.id, twoFactorVerified: true });
      return `hl_admin_session=${rawToken}`;
    };
    owner = await session("owner@heathlandlinks.com", "owner");
    editor = await session("editor@heathlandlinks.com", "editor");
  }, 60000);
  afterAll(() => pg?.close());

  it("before the migration: the app API shows the built-in image and the panel says what is missing", async () => {
    expect(await appApi.current()).toEqual({ id: null, url: null });
    const res = await call("/api/branding", { cookie: owner });
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("MIGRATION_REQUIRED");
    await pg.exec(read("..", "web", "migrations", "20261210_branding.sql"));
    await pg.exec(read("..", "web", "migrations", "20261210_branding.sql")); // safe to run twice
    await pg.exec(read("..", "web", "migrations", "20261211_list_images.sql"));
    await pg.exec(read("..", "web", "migrations", "20261211_list_images.sql"));
    await pg.exec(read("..", "web", "migrations", "20261212_image_slots.sql"));
    await pg.exec(read("..", "web", "migrations", "20261212_image_slots.sql"));
  });

  it("is owner-only: no session 401, editor 403, forged origin 403", async () => {
    const small = png(500, 500);
    expect((await call("/api/branding")).status).toBe(401);
    expect((await upload("", small)).status).toBe(401);
    expect((await call("/api/branding", { cookie: editor })).status).toBe(403);
    expect((await upload(editor, small)).status).toBe(403);
    expect((await restore(editor)).status).toBe(403);
    const forged = await call("/api/branding/default-course-image", {
      method: "POST", cookie: owner, body: { dataUrl: dataUrl(small) }, headers: { Origin: "https://evil.example" },
    });
    expect(forged.status).toBe(403);
    expect(await audits()).toHaveLength(0);
  });

  it("checks type from the bytes, file size and pixel size", async () => {
    const reject = async (buf, type, pattern) => {
      const res = await upload(owner, buf, type);
      expect(res.status).toBe(400);
      expect((await res.json()).message).toMatch(pattern);
    };
    await reject(Buffer.from("<svg onload=alert(1)></svg>".padEnd(64)), "image/png", /Only JPG, PNG and WebP/);
    await reject(Buffer.from("GIF89a".padEnd(64, "x")), "image/jpeg", /Only JPG, PNG and WebP/);
    await reject(png(100, 900), "image/png", /too small/);
    await reject(Buffer.concat([png(500, 500), Buffer.alloc(5 * 1024 * 1024)]), "image/png", /larger than 5 MB/);
    const empty = await call("/api/branding/default-course-image", { method: "POST", cookie: owner, body: {} });
    expect(empty.status).toBe(400);
    expect((await restore(owner)).status).toBe(409);
    expect(await audits()).toHaveLength(0);
    // Just under the limit is accepted.
    expect((await upload(owner, Buffer.concat([png(500, 500), Buffer.alloc(4 * 1024 * 1024)]))).status).toBe(201);
    await pg.exec("UPDATE branding_settings SET image_id=NULL, previous_image_id=NULL, has_previous=false");
  });

  it("reads the size of the real current banner (JPEG)", () => {
    const info = imageInfo(fs.readFileSync(path.resolve(root, "public", "default-course-banner.jpg")));
    expect(info.type).toBe("image/jpeg");
    expect(info.width).toBeGreaterThan(400);
  });

  it("upload, replace and restore reach the app API and are audited", async () => {
    const first = png(500, 500);
    const second = png(800, 600);
    let res = await upload(owner, first);
    expect(res.status).toBe(201);
    let state = await res.json();
    const firstId = state.current.id;
    expect(state).toMatchObject({ canRestore: true, previous: null }); // previous = built-in
    expect(await appApi.current()).toEqual({ id: firstId, url: `/api/branding/image?v=${firstId}` });
    const served = await appApi.image(String(firstId));
    expect(served.contentType).toBe("image/png");
    expect(served.body.equals(first)).toBe(true);

    state = await (await upload(owner, second)).json();
    const secondId = state.current.id;
    expect(state.previous.id).toBe(firstId);
    expect((await appApi.current()).id).toBe(secondId);

    const preview = await call(`/api/branding/images/${secondId}`, { cookie: owner });
    expect(Buffer.from(await preview.arrayBuffer()).equals(second)).toBe(true);

    state = await (await restore(owner)).json();
    expect(state.current.id).toBe(firstId);
    expect(state.previous.id).toBe(secondId);
    expect((await appApi.current()).id).toBe(firstId);

    const log = (await audits()).slice(1); // after the accepted size check above
    expect(log.map((l) => l.action)).toEqual([
      "branding_default_image_uploaded",
      "branding_default_image_uploaded",
      "branding_default_image_restored",
    ]);
    expect(log.every((l) => l.actor_email === "owner@heathlandlinks.com")).toBe(true);
    expect(log[0].previous_value).toEqual({ imageId: "built-in" });
    expect(log[2]).toMatchObject({ previous_value: { imageId: secondId }, new_value: { imageId: firstId } });
  });

  it("each place has its own image and fit, falling back to the general default", async () => {
    const send = (path, method, body) => call(`/api/branding/slots/${path}`, { method, cookie: owner, body });
    const image = png(1200, 600);
    expect((await appApi.slots()).list_card).toEqual({ url: null, fit: "contain" });
    let state = await (await send("list_card/image", "POST", { dataUrl: dataUrl(image) })).json();
    const id = state.slots.list_card.current.id;
    expect(state.slots.course_card.current).toBeNull();
    expect((await send("list_card/fit", "PUT", { fit: "cover" })).status).toBe(200);
    const slots = await appApi.slots();
    expect(slots.list_card).toEqual({ url: `/api/branding/image?v=${id}`, fit: "cover" });
    expect(slots.club_header).toEqual({ url: null, fit: "contain" });
    expect((await appApi.image(String(id))).body.equals(image)).toBe(true);
    const preview = await call(`/api/branding/images/${id}`, { cookie: owner });
    expect(preview.status).toBe(200);
    // A list without its own image takes the list card image.
    expect((await appApi.withListImages([{ id: 1, image_id: null }]))[0].image_url).toBe(slots.list_card.url);

    state = await (await send("list_card/image", "DELETE")).json();
    expect(state.slots.list_card.current).toBeNull();
    state = await (await send("list_card/restore", "POST", {})).json();
    expect(state.slots.list_card.current.id).toBe(id);

    expect((await send("nope/image", "POST", { dataUrl: dataUrl(image) })).status).toBe(404);
    expect((await send("list_card/fit", "PUT", { fit: "stretch" })).status).toBe(400);
    expect((await call("/api/branding/slots/list_card/fit", { method: "PUT", cookie: editor, body: { fit: "contain" } })).status).toBe(403);
    const log = (await sql("SELECT action FROM admin_audit_log WHERE target_id='list_card' ORDER BY id")).map((r) => r.action);
    expect(log).toEqual([
      "branding_place_image_uploaded",
      "branding_place_fit_changed",
      "branding_place_image_removed",
      "branding_place_image_restored",
    ]);
  });

  it("the app image endpoint ignores junk ids", async () => {
    for (const id of [null, "", "0", "-1", "abc", "1;DROP TABLE users", "9999999999999"])
      expect(await appApi.image(id)).toBeNull();
    expect(await appApi.image("999999")).toBeNull();
  });
});
