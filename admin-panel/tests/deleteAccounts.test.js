// Main admin deletes admin accounts; Owner deletes an app member with every kind of activity.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { createAdminApp } from "../server/app.js";
import { createAdminSession } from "../server/security/session.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...p) => fs.readFileSync(path.resolve(root, ...p), "utf8");
const ORIGIN = "https://admin.heathlandlinks.test";

describe("Deleting accounts", () => {
  let pg, sql, app;
  const people = {};

  const call = async (urlPath, who, { method = "GET", body } = {}) => {
    const res = await app.request(`${ORIGIN}${urlPath}`, {
      method,
      headers: {
        Cookie: people[who].cookie,
        ...(method === "GET" ? {} : { "X-Admin-Requested-With": "1", Origin: ORIGIN, "Content-Type": "application/json" }),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  const del = (target, who, confirmEmail = people[target].email) =>
    call(`/api/admins/${people[target].id}`, who, { method: "DELETE", body: { confirmEmail } });
  const n = async (text, params = []) => Number((await sql(text, params))[0].n);

  beforeAll(async () => {
    pg = new PGlite();
    sql = async (text, params = []) => (await pg.query(text, params)).rows;
    sql.transaction = (fn) =>
      pg.transaction((client) => fn(async (text, params = []) => (await client.query(text, params)).rows));
    await pg.exec(read("..", "web", "schema.sql").replace(/CREATE EXTENSION IF NOT EXISTS\s+"?pgcrypto"?;/gi, ""));
    const web = (f) => pg.exec(read("..", "web", "migrations", `${f}.sql`));
    for (const f of ["20261017_activity", "20261019_list_sources", "20261019_push_receipts", "20261110_list_completion_awards",
      "20261110_notification_refs", "20261113_list_review_hidden", "20261129_review_rounds"]) await web(f);
    await pg.exec(read("migrations", "20261130_admin_panel.sql"));
    for (const f of ["20261210_branding", "20261211_list_images", "20261212_image_slots", "20261213_deleted_lists", "20261214_deleted_lists_privacy"])
      await web(f);
    app = createAdminApp({ sql, encryptionKeyHex: crypto.randomBytes(32).toString("hex"), adminAppUrl: ORIGIN });

    let day = 1;
    for (const [key, role] of [["main", "owner"], ["owner2", "owner"], ["editor", "editor"]]) {
      const email = `${key}@heathlandlinks.com`;
      const [row] = await sql(
        `INSERT INTO admin_accounts (email, full_name, role, status, password_hash, totp_secret_enc, totp_enabled, created_at)
         VALUES ($1, $1, $2, 'active', 'x', 'x', true, $3) RETURNING id`,
        [email, role, `2026-01-0${day++}`],
      );
      const { rawToken } = await createAdminSession(sql, { adminId: row.id, twoFactorVerified: true });
      people[key] = { id: row.id, email, cookie: `hl_admin_session=${rawToken}` };
    }
  }, 90000);
  afterAll(() => pg?.close());

  it("only the main admin can delete, and the main admin is protected", async () => {
    const team = (await call("/api/admins", "owner2")).data;
    expect(team.viewerIsMain).toBe(false);
    expect(team.admins.filter((a) => a.is_main).map((a) => a.email)).toEqual([people.main.email]);

    expect((await del("editor", "owner2")).status).toBe(403);
    expect((await del("main", "owner2")).status).toBe(403);
    expect((await del("editor", "editor")).status).toBe(403);
    expect((await del("main", "main")).status).toBe(400);
    expect((await del("editor", "main", "wrong@x.com")).status).toBe(400);
    for (const [path, body] of [["status", { status: "disabled" }], ["role", { role: "editor" }]])
      expect((await call(`/api/admins/${people.main.id}/${path}`, "owner2", { method: "PATCH", body })).status).toBe(403);
    expect(await n("SELECT COUNT(*) n FROM admin_accounts")).toBe(3);
  });

  it("deletes another Owner for good: signed out, invitations handled, history kept", async () => {
    // owner2 invited someone, which used to block deleting them.
    const sent = await call("/api/admins/invites", "owner2", { method: "POST", body: { email: "new@heathlandlinks.com", role: "editor" } });
    expect(sent.status).toBe(201);
    expect((await del("owner2", "main")).status).toBe(200);
    expect(await n("SELECT COUNT(*) n FROM admin_accounts WHERE id=$1", [people.owner2.id])).toBe(0);
    expect((await call("/api/admins", "owner2")).status).toBe(401);
    expect(await n("SELECT COUNT(*) n FROM admin_audit_log WHERE actor_email=$1", [people.owner2.email])).toBeGreaterThan(0);
    expect(await n("SELECT COUNT(*) n FROM admin_audit_log WHERE action='admin_deleted'")).toBe(1);
    expect((await del("owner2", "main")).status).toBe(404);

    // A finished invitation can be cleared from the list.
    const id = sent.data.invite.id;
    expect((await call(`/api/admins/invites/${id}`, "main", { method: "DELETE" })).data).toEqual({ ok: true });
    expect((await call(`/api/admins/invites/${id}`, "main", { method: "DELETE" })).data).toEqual({ ok: true, removed: true });
    expect(await n("SELECT COUNT(*) n FROM admin_invites WHERE id=$1", [id])).toBe(0);
  });

  it("clears every expired or revoked invitation, keeping pending and accepted ones", async () => {
    const add = (email, extra) =>
      sql(
        `INSERT INTO admin_invites (email, role, token_hash, invited_by, expires_at, revoked_at, accepted_at)
         VALUES ($1, 'editor', $1, $2, NOW() + $3::interval, $4, $5)`,
        [email, people.main.id, extra.expires ?? "1 day", extra.revoked ?? null, extra.accepted ?? null],
      );
    await add("old@x.com", { expires: "-1 day" });
    await add("revoked@x.com", { revoked: new Date() });
    await add("pending@x.com", {});
    await add("accepted@x.com", { expires: "-1 day", accepted: new Date() });
    expect((await call("/api/admins/invites", "editor", { method: "DELETE" })).status).toBe(403);
    expect((await call("/api/admins/invites", "main", { method: "DELETE" })).data).toEqual({ ok: true, removed: 2 });
    const left = (await sql("SELECT email FROM admin_invites ORDER BY email")).map((r) => r.email);
    expect(left).toEqual(["accepted@x.com", "pending@x.com"]);
  });

  it("People: deleting an app member removes their activity and nothing else", async () => {
    const [member] = await sql("INSERT INTO users(email,password,first_name) VALUES('gone@example.com','x','Gone') RETURNING id");
    const [stays] = await sql("INSERT INTO users(email,password,first_name) VALUES('stays@example.com','x','Stays') RETURNING id");
    const [course] = await sql("INSERT INTO courses(name,club_name,country) VALUES('A','A','England') RETURNING id");
    const [list] = await sql("INSERT INTO curated_lists(title,is_published,created_by) VALUES('L',true,$1) RETURNING id", [member.id]);
    for (const u of [member, stays]) {
      await sql("INSERT INTO played_courses(user_id,course_id) VALUES($1,$2)", [u.id, course.id]);
      await sql("INSERT INTO course_rounds(user_id,course_id,date_played,request_id) VALUES($1,$2,'2026-01-01',$3)", [u.id, course.id, `req-${u.id}-0000000000`]);
      await sql("INSERT INTO course_reviews(user_id,course_id,date_played,rating,request_id) VALUES($1,$2,'2026-01-01',4,$3)", [u.id, course.id, `rev-${u.id}-0000000000`]);
      await sql("INSERT INTO list_reviews(list_id,user_id,scores,rating) VALUES($1,$2,'{}',4)", [list.id, u.id]);
      await sql("INSERT INTO list_completion_awards(user_id,list_id) VALUES($1,$2)", [u.id, list.id]);
      await sql("INSERT INTO feed_posts(author_id,post_type,caption) VALUES($1,'review','x')", [u.id]);
    }
    const res = await call(`/api/users/${member.id}`, "main", { method: "DELETE", body: { confirmEmail: "gone@example.com" } });
    expect(res.status).toBe(200);
    for (const [table, column] of [["users", "id"], ["played_courses", "user_id"], ["course_rounds", "user_id"], ["course_reviews", "user_id"],
      ["list_reviews", "user_id"], ["list_completion_awards", "user_id"], ["feed_posts", "author_id"]]) {
      expect([table, await n(`SELECT COUNT(*) n FROM ${table} WHERE ${column}=$1`, [member.id])]).toEqual([table, 0]);
      expect([table, await n(`SELECT COUNT(*) n FROM ${table} WHERE ${column}=$1`, [stays.id])]).toEqual([table, 1]);
    }
    expect(await n("SELECT COUNT(*) n FROM curated_lists WHERE id=$1", [list.id])).toBe(1);
    // Course totals no longer include the removed member.
    expect(await n("SELECT played_count n FROM courses WHERE id=$1", [course.id])).toBe(1);
  });
});
