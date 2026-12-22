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

describe("Admin Panel Additions C & D (Comment Moderation & Verification Email)", () => {
  let pg, sql, app, ownerCookie;
  const sentEmails = [];

  const call = async (urlPath, { method = "GET", body } = {}) => {
    const res = await app.request(`${ORIGIN}${urlPath}`, {
      method,
      headers: {
        Cookie: ownerCookie,
        ...(method === "GET"
          ? {}
          : {
              "X-Admin-Requested-With": "1",
              Origin: ORIGIN,
              "Content-Type": "application/json",
            }),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  };

  beforeAll(async () => {
    pg = new PGlite();
    sql = async (text, params = []) => (await pg.query(text, params)).rows;
    sql.transaction = (fn) =>
      pg.transaction((client) =>
        fn(async (text, params = []) => (await client.query(text, params)).rows),
      );
    await pg.exec(
      read("..", "web", "schema.sql").replace(/CREATE EXTENSION IF NOT EXISTS\s+"?pgcrypto"?;/gi, ""),
    );
    await pg.exec(read("..", "web", "migrations", "20261017_activity.sql"));
    await pg.exec(read("..", "web", "migrations", "20261222_comments_and_verification.sql"));
    await pg.exec(read("migrations", "20261130_admin_panel.sql"));

    const mailer = {
      sendInvite: async () => {},
      sendVerificationEmail: async (payload) => {
        sentEmails.push(payload);
      },
    };
    app = createAdminApp({
      sql,
      encryptionKeyHex: crypto.randomBytes(32).toString("hex"),
      adminAppUrl: ORIGIN,
      mailer,
    });

    const [owner] = await sql(
      `INSERT INTO admin_accounts (email, full_name, role, status, password_hash, totp_secret_enc, totp_enabled)
       VALUES ('owner@cd.test', 'Owner', 'owner', 'active', 'x', 'x', true) RETURNING id`,
    );
    const { rawToken } = await createAdminSession(sql, { adminId: owner.id, twoFactorVerified: true });
    ownerCookie = `hl_admin_session=${rawToken}`;
  }, 90000);

  afterAll(() => pg?.close());

  it("Addition C: Moderation queue lists reported comments with text and removes them in place", async () => {
    const [author] = await sql(`INSERT INTO users(email, password, first_name) VALUES('ca@test.com','x','Author') RETURNING id`);
    const [reporter] = await sql(`INSERT INTO users(email, password, first_name) VALUES('cr@test.com','x','Reporter') RETURNING id`);
    const [fp] = await sql(`INSERT INTO feed_posts(author_id, post_type, caption) VALUES($1, 'played_course', 'Post') RETURNING id`, [author.id]);
    const [fc] = await sql(`INSERT INTO feed_comments(post_id, user_id, comment_text) VALUES($1, $2, 'Nasty comment text') RETURNING id`, [fp.id, author.id]);
    const [rep] = await sql(
      `INSERT INTO comment_reports(comment_table, comment_id, reporter_id, reason, details)
       VALUES('feed_comments', $1, $2, 'harassment', 'Abusive') RETURNING id`,
      [fc.id, reporter.id],
    );

    const countsBefore = await call("/api/counts");
    expect(countsBefore.data.moderationOpen).toBeGreaterThanOrEqual(1);

    const queue = await call("/api/moderation?status=open&type=comment");
    expect(queue.status).toBe(200);
    expect(queue.data.items).toHaveLength(1);
    expect(queue.data.items[0]).toMatchObject({
      kind: "comment",
      content_text: "Nasty comment text",
      author_name: "Author",
      reporter_name: "Reporter",
      reason: "harassment",
    });

    const removeRes = await call(`/api/moderation/comments/${rep.id}/action`, {
      method: "POST",
      body: { action: "remove", note: "Violates rules" },
    });
    expect(removeRes.status).toBe(200);
    const [updated] = await sql(`SELECT deleted_at, removal_reason FROM feed_comments WHERE id = $1`, [fc.id]);
    expect(updated.deleted_at).toBeTruthy();
    expect(updated.removal_reason).toBe("Violates rules");
  });

  it("Addition D: Admin resend-verification dispatches verification email via mailer", async () => {
    const [u] = await sql(`INSERT INTO users(email, password, first_name) VALUES('unverified@test.com','x','Newbie') RETURNING id`);
    await sql(`INSERT INTO auth_users(id, email, "emailVerified") VALUES('00000000-0000-4000-8000-000000000099', 'unverified@test.com', NULL)`);

    const res = await call(`/api/users/${u.id}/resend-verification`, { method: "POST" });
    expect(res.status).toBe(200);
    expect(res.data.emailDispatched).toBe(true);
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].to).toBe("unverified@test.com");
    expect(sentEmails[0].token).toBeTruthy();
  });
});
