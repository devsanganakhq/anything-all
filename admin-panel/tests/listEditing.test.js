// Saving a list keeps course details and non-counting entries; delete is all-or-nothing.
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

describe("List editing and deleting", () => {
  let pg, sql, app, owner, editor, listId, courses;

  const call = async (urlPath, { method = "GET", body, cookie = owner } = {}) => {
    const res = await app.request(`${ORIGIN}${urlPath}`, {
      method,
      headers: {
        Cookie: cookie,
        ...(method === "GET" ? {} : { "X-Admin-Requested-With": "1", Origin: ORIGIN, "Content-Type": "application/json" }),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  const rows = () =>
    sql(
      `SELECT course_id, position, entry_key, display_name, counts_for_completion, source_metadata
         FROM curated_list_courses WHERE list_id=$1 ORDER BY position`,
      [listId],
    );
  const panel = async () => (await call("/api/lists")).data.lists.find((l) => l.id === listId);
  // Exactly what "Save List & Order" sends.
  const save = async (change = {}) => {
    const l = await panel();
    return call(`/api/lists/${listId}`, {
      method: "PUT",
      body: { title: l.title, description: l.description, course_ids: l.courses.map((c) => c.course_id), is_published: true, status: "published", ...change },
    });
  };
  const n = async (text, params = []) => Number((await sql(text, params))[0].n);

  beforeAll(async () => {
    pg = new PGlite();
    sql = async (text, params = []) => (await pg.query(text, params)).rows;
    sql.transaction = (fn) =>
      pg.transaction((client) => fn(async (text, params = []) => (await client.query(text, params)).rows));
    await pg.exec(read("..", "web", "schema.sql").replace(/CREATE EXTENSION IF NOT EXISTS\s+"?pgcrypto"?;/gi, ""));
    for (const f of ["20261017_activity", "20261019_list_sources", "20261019_push_receipts", "20261110_list_completion_awards"])
      await pg.exec(read("..", "web", "migrations", `${f}.sql`));
    await pg.exec(read("migrations", "20261130_admin_panel.sql"));
    await pg.exec(read("..", "web", "migrations", "20261213_deleted_lists.sql"));
    await pg.exec(read("..", "web", "migrations", "20261214_deleted_lists_privacy.sql"));
    await pg.exec(read("..", "web", "migrations", "20261214_deleted_lists_privacy.sql")); // safe to run twice
    app = createAdminApp({ sql, encryptionKeyHex: crypto.randomBytes(32).toString("hex"), adminAppUrl: ORIGIN });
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
    courses = (await sql(
      "INSERT INTO courses(name,club_name,country) VALUES('A','A','USA'),('B','B','USA'),('C','C','USA'),('D','D','USA') RETURNING id",
    )).map((c) => c.id);
    listId = (await sql("INSERT INTO curated_lists(title,description,is_published,display_order) VALUES('Hosts','d',true,7) RETURNING id"))[0].id;
    // Like the U.S. Open list: a venue that no longer counts sits between counting ones.
    const [a, b, c] = courses;
    for (const [courseId, position, key, counts] of [[a, 1, "a", true], [null, 2, "gone", false], [b, 3, "b", true], [c, 4, "c", true]])
      await sql(
        `INSERT INTO curated_list_courses(list_id,course_id,position,entry_key,display_name,counts_for_completion,source_metadata)
         VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [listId, courseId, position, key, `Name ${key}`, counts, { notes: `note ${key}` }],
      );
  }, 90000);
  afterAll(() => pg?.close());

  it("a title or description edit saves and changes nothing else", async () => {
    const before = await rows();
    expect((await save({ title: "Hosts renamed", description: "new" })).status).toBe(200);
    expect(await rows()).toEqual(before);
    const [list] = await sql("SELECT title, description, display_order FROM curated_lists WHERE id=$1", [listId]);
    expect(list).toEqual({ title: "Hosts renamed", description: "new", display_order: 7 });
  });

  it("reorder, add and remove keep each course's details and the non-counting entry's place", async () => {
    const [a, b, c, d] = courses;
    expect((await save({ course_ids: [c, a, b, d] })).status).toBe(200);
    expect((await rows()).map((r) => [r.course_id, r.position, r.entry_key])).toEqual([
      [c, 1, "c"], [null, 2, "gone"], [a, 3, "a"], [b, 4, "b"], [d, 5, null],
    ]);
    expect((await save({ course_ids: [c, b] })).status).toBe(200);
    expect((await rows()).map((r) => [r.entry_key, r.position, r.display_name, r.source_metadata?.notes ?? null])).toEqual([
      ["c", 1, "Name c", "note c"], ["gone", 2, "Name gone", "note gone"], ["b", 3, "Name b", "note b"],
    ]);
  });

  it("a new list is a draft, and an empty one cannot be published", async () => {
    const made = await call("/api/lists", { method: "POST", body: { title: "Fresh", description: "" } });
    expect(made.status).toBe(201);
    expect(made.data.list.is_published).toBe(false);
    const empty = await call(`/api/lists/${made.data.list.id}`, {
      method: "PUT",
      body: { title: "Fresh", course_ids: [], is_published: true },
    });
    expect(empty.status).toBe(400);
    expect(empty.data.message).toMatch(/at least one course/);
    expect((await call(`/api/lists/${made.data.list.id}`, { method: "DELETE" })).status).toBe(200);
  });

  it("saved copies expire after 30 days, can be removed for good, and forget deleted golfers", async () => {
    const [golfer] = await sql("INSERT INTO users(email,password,first_name) VALUES('z@example.test','x','Z') RETURNING id");
    const [other] = await sql("INSERT INTO users(email,password,first_name) VALUES('y@example.test','x','Y') RETURNING id");
    const make = async (title) => {
      const [list] = await sql("INSERT INTO curated_lists(title,is_published,created_by) VALUES($1,true,$2) RETURNING id", [title, golfer.id]);
      for (const u of [golfer, other])
        await sql("INSERT INTO list_reviews(list_id,user_id,scores,rating,review_text) VALUES($1,$2,'{}',4,$3)", [list.id, u.id, `words of ${u.id}`]);
      expect((await call(`/api/lists/${list.id}`, { method: "DELETE" })).status).toBe(200);
      return (await call("/api/lists/deleted")).data.lists.find((d) => d.title === title);
    };

    const kept = await make("Kept copy");
    expect(kept.days_left).toBe(30);

    // Account deletion strips that golfer from every saved copy.
    await sql("DELETE FROM users WHERE id=$1", [golfer.id]);
    const [{ snapshot }] = await sql("SELECT snapshot FROM deleted_lists WHERE id=$1", [kept.id]);
    expect(snapshot.reviews.map((r) => r.user_id)).toEqual([other.id]);
    expect(snapshot.list.created_by).toBeNull();
    expect(JSON.stringify(snapshot)).not.toContain(`words of ${golfer.id}`);

    // Day 29: still there. Day 31: gone, and cannot be restored.
    await sql("UPDATE deleted_lists SET deleted_at = NOW() - INTERVAL '29 days' WHERE id=$1", [kept.id]);
    expect((await call("/api/lists/deleted")).data.lists.find((d) => d.id === kept.id).days_left).toBe(1);
    await sql("UPDATE deleted_lists SET deleted_at = NOW() - INTERVAL '31 days' WHERE id=$1", [kept.id]);
    expect((await call(`/api/lists/deleted/${kept.id}/restore`, { method: "POST", body: {} })).status).toBe(404);
    expect(await n("SELECT COUNT(*) n FROM deleted_lists WHERE id=$1", [kept.id])).toBe(0);

    await sql("INSERT INTO users(id,email,password,first_name) VALUES($1,'z2@example.test','x','Z')", [golfer.id]);
    const doomed = await make("Doomed copy");
    expect((await call(`/api/lists/deleted/${doomed.id}`, { method: "DELETE", cookie: editor })).status).toBe(403);
    expect((await call(`/api/lists/deleted/${doomed.id}`, { method: "DELETE" })).status).toBe(200);
    expect((await call(`/api/lists/deleted/${doomed.id}`, { method: "DELETE" })).status).toBe(404);
    expect(await n("SELECT COUNT(*) n FROM deleted_lists WHERE id=$1", [doomed.id])).toBe(0);
    expect(await n("SELECT COUNT(*) n FROM admin_audit_log WHERE action='list_permanently_deleted'")).toBe(1);
  });

  it("deleting a reviewed, completed list removes it cleanly and keeps rounds", async () => {
    const [user] = await sql("INSERT INTO users(email,password,first_name) VALUES('g@example.test','x','G') RETURNING id");
    await sql("INSERT INTO played_courses(user_id,course_id) VALUES($1,$2),($1,$3)", [user.id, courses[2], courses[1]]);
    await sql("INSERT INTO course_rounds(user_id,course_id,date_played,request_id) VALUES($1,$2,'2026-01-01','req-delete-000001')", [user.id, courses[1]]);
    const [post] = await sql(
      "INSERT INTO feed_posts(author_id,post_type,caption,metadata) VALUES($1,'list_complete','x',$2) RETURNING id",
      [user.id, { list_id: listId }],
    );
    await sql("INSERT INTO list_completion_awards(user_id,list_id,feed_post_id) VALUES($1,$2,$3)", [user.id, listId, post.id]);
    await sql("INSERT INTO list_reviews(list_id,user_id,scores,rating) VALUES($1,$2,'{}',4)", [listId, user.id]);

    expect((await call(`/api/lists/${listId}/usage`, { cookie: editor })).status).toBe(403);
    expect((await call(`/api/lists/${listId}`, { method: "DELETE", cookie: editor })).status).toBe(403);
    expect((await call(`/api/lists/${listId}/usage`)).data).toEqual({
      title: "Hosts renamed", courses: 2, started: 1, completed: 1, reviews: 1,
    });
    const before = {
      list: await sql("SELECT * FROM curated_lists WHERE id=$1", [listId]),
      courses: await rows(),
      reviews: await sql("SELECT * FROM list_reviews WHERE list_id=$1", [listId]),
      awards: await sql("SELECT * FROM list_completion_awards WHERE list_id=$1", [listId]),
      posts: await sql("SELECT * FROM feed_posts WHERE id=$1", [post.id]),
    };
    expect((await call(`/api/lists/${listId}`, { method: "DELETE" })).status).toBe(200);
    for (const table of ["curated_lists WHERE id", "curated_list_courses WHERE list_id", "list_reviews WHERE list_id", "list_completion_awards WHERE list_id"])
      expect(await n(`SELECT COUNT(*) n FROM ${table}=$1`, [listId])).toBe(0);
    expect(await n("SELECT COUNT(*) n FROM feed_posts WHERE id=$1", [post.id])).toBe(0);
    expect(await n("SELECT COUNT(*) n FROM course_rounds WHERE user_id=$1", [user.id])).toBe(1);
    expect(await n("SELECT COUNT(*) n FROM admin_audit_log WHERE action='list_deleted' AND target_id=$1", [String(listId)])).toBe(1);
    expect((await call(`/api/lists/${listId}`, { method: "DELETE" })).status).toBe(404);

    // Restore: everything comes back as it was, once, for the owner only.
    const { lists: deleted } = (await call("/api/lists/deleted")).data;
    const record = deleted.find((d) => d.title === "Hosts renamed");
    expect((await call("/api/lists/deleted", { cookie: editor })).status).toBe(403);
    expect((await call(`/api/lists/deleted/${record.id}/restore`, { method: "POST", body: {}, cookie: editor })).status).toBe(403);
    const restored = await call(`/api/lists/deleted/${record.id}/restore`, { method: "POST", body: {} });
    expect(restored).toMatchObject({ status: 200, data: { list_id: listId } });
    expect({
      list: await sql("SELECT * FROM curated_lists WHERE id=$1", [listId]),
      courses: await rows(),
      reviews: await sql("SELECT * FROM list_reviews WHERE list_id=$1", [listId]),
      awards: await sql("SELECT * FROM list_completion_awards WHERE list_id=$1", [listId]),
      posts: await sql("SELECT * FROM feed_posts WHERE id=$1", [post.id]),
    }).toEqual(before);
    expect((await call(`/api/lists/deleted/${record.id}/restore`, { method: "POST", body: {} })).status).toBe(404);
    expect(await n("SELECT COUNT(*) n FROM admin_audit_log WHERE action='list_restored'")).toBe(1);

    // A golfer who has since removed a round does not get the completion back.
    await call(`/api/lists/${listId}`, { method: "DELETE" });
    await sql("DELETE FROM played_courses WHERE user_id=$1 AND course_id=$2", [user.id, courses[1]]);
    const again = (await call("/api/lists/deleted")).data.lists[0];
    expect((await call(`/api/lists/deleted/${again.id}/restore`, { method: "POST", body: {} })).status).toBe(200);
    expect(await n("SELECT COUNT(*) n FROM list_completion_awards WHERE list_id=$1 AND active", [listId])).toBe(0);
    expect(await n("SELECT COUNT(*) n FROM feed_posts WHERE id=$1", [post.id])).toBe(0);
  });
});
