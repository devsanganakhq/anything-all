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

describe("Client Bug Fixes Phase 2 (#10–#13)", () => {
  let pg, sql, app, ownerCookie;
  const sentPushes = [];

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
      read("..", "web", "schema.sql").replace(
        /CREATE EXTENSION IF NOT EXISTS\s+"?pgcrypto"?;/gi,
        "",
      ),
    );
    const web = (f) => pg.exec(read("..", "web", "migrations", `${f}.sql`));
    for (const f of [
      "20261017_activity",
      "20261019_list_sources",
      "20261019_push_receipts",
      "20261110_list_completion_awards",
      "20261110_notification_refs",
      "20261113_list_review_hidden",
      "20261129_review_rounds",
    ]) {
      await web(f);
    }
    await pg.exec(read("migrations", "20261130_admin_panel.sql"));

    const sendPush = async (messages) => {
      sentPushes.push(...messages);
      return messages.map((_, idx) => ({ status: "ok", id: `ticket-${idx}` }));
    };

    app = createAdminApp({
      sql,
      encryptionKeyHex: crypto.randomBytes(32).toString("hex"),
      adminAppUrl: ORIGIN,
      sendPush,
    });

    const [owner] = await sql(
      `INSERT INTO admin_accounts (email, full_name, role, status, password_hash, totp_secret_enc, totp_enabled)
       VALUES ('owner@heathlandlinks.test', 'Owner', 'owner', 'active', 'x', 'x', true) RETURNING id`,
    );
    const { rawToken } = await createAdminSession(sql, {
      adminId: owner.id,
      twoFactorVerified: true,
    });
    ownerCookie = `hl_admin_session=${rawToken}`;
  }, 90000);

  afterAll(() => pg?.close());

  it("Bug #13: Add course form auto-generates unique hl_course_id & hl_club_id and reuses hl_club_id for same club", async () => {
    const first = await call("/api/courses", {
      method: "POST",
      body: {
        club_name: "Sunningdale Golf Club",
        name: "Old Course",
        city: "Sunningdale",
        county: "Berkshire",
        country: "England",
        course_type: "heathland",
        holes: 18,
        par: 70,
      },
    });
    expect(first.status).toBe(201);
    expect(first.data.course.hl_course_id).toBe("ENG-00001");
    expect(first.data.course.hl_club_id).toBe("ENG-C00001");
    expect(first.data.course.course_type).toBe("Heathland");

    const second = await call("/api/courses", {
      method: "POST",
      body: {
        club_name: "Sunningdale Golf Club",
        name: "New Course",
        city: "Sunningdale",
        county: "Berkshire",
        country: "England",
        course_type: "Heathland",
      },
    });
    expect(second.status).toBe(201);
    expect(second.data.course.hl_course_id).toBe("ENG-00002");
    expect(second.data.course.hl_club_id).toBe("ENG-C00001");

    const otherClub = await call("/api/courses", {
      method: "POST",
      body: {
        club_name: "St George's Hill",
        name: "Red & Blue",
        country: "England",
      },
    });
    expect(otherClub.status).toBe(201);
    expect(otherClub.data.course.hl_course_id).toBe("ENG-00003");
    expect(otherClub.data.course.hl_club_id).toBe("ENG-C00002");
  });

  it("Bug #10: Moderation queue returns full media_urls, text, author, reporter, and club for feed/community/review/photo reports", async () => {
    const [author] = await sql(
      `INSERT INTO users(email, password, first_name, last_name) VALUES('author@test.com','x','Alex','Author') RETURNING id`,
    );
    const [reporter] = await sql(
      `INSERT INTO users(email, password, first_name, last_name) VALUES('reporter@test.com','x','Rita','Reporter') RETURNING id`,
    );
    const [{ id: courseId }] = await sql(`SELECT id FROM courses WHERE hl_course_id = 'ENG-00001'`);

    const [fp] = await sql(
      `INSERT INTO feed_posts(author_id, post_type, course_id, caption) VALUES($1, 'photos', $2, 'Reported feed caption') RETURNING id`,
      [author.id, courseId],
    );
    await sql(
      `INSERT INTO feed_post_media(post_id, media_url, media_type, display_order) VALUES($1, 'https://cdn.test/fp1.jpg', 'photo', 0)`,
      [fp.id],
    );
    await sql(
      `INSERT INTO feed_post_reports(post_id, reporter_id, reason, details) VALUES($1, $2, 'inappropriate', 'Bad pic')`,
      [fp.id, reporter.id],
    );

    const [rv] = await sql(
      `INSERT INTO course_reviews(user_id, course_id, date_played, rating, review_text)
       VALUES($1, $2, '2026-03-01', 4.5, 'Offensive review text') RETURNING id`,
      [author.id, courseId],
    );
    await sql(
      `INSERT INTO course_photos(course_id, user_id, course_review_id, image_url, moderation_status)
       VALUES($1, $2, $3, 'https://cdn.test/rv1.jpg', 'approved')`,
      [courseId, author.id, rv.id],
    );
    await sql(
      `INSERT INTO course_review_reports(review_id, reporter_id, reason, details)
       VALUES($1, $2, 'harassment', 'Rude review')`,
      [rv.id, reporter.id],
    );

    const queue = await call("/api/moderation?status=open&type=all");
    expect(queue.status).toBe(200);
    const feedItem = queue.data.items.find((i) => i.kind === "feed_post");
    expect(feedItem).toMatchObject({
      content_text: "Reported feed caption",
      image_url: "https://cdn.test/fp1.jpg",
      media_urls: ["https://cdn.test/fp1.jpg"],
      author_name: "Alex Author",
      reporter_name: "Rita Reporter",
      reporter_email: "reporter@test.com",
    });

    const revItem = queue.data.items.find((i) => i.kind === "review");
    expect(revItem).toMatchObject({
      content_text: "Offensive review text",
      rating: 4.5,
      image_url: "https://cdn.test/rv1.jpg",
      media_urls: ["https://cdn.test/rv1.jpg"],
      author_name: "Alex Author",
      reporter_name: "Rita Reporter",
      reporter_email: "reporter@test.com",
    });
  });

  it("Bug #11: Resolving and retrying missing course notification sends Android-ready push & detailed delivery info", async () => {
    const [reporter] = await sql(
      `INSERT INTO users(email, password, first_name) VALUES('missingrep@test.com','x','Sam') RETURNING id`,
    );
    await sql(
      `INSERT INTO device_push_tokens(user_id, token) VALUES($1, 'ExponentPushToken[abc123]')`,
      [reporter.id],
    );
    const [{ id: courseId }] = await sql(`SELECT id FROM courses WHERE hl_course_id = 'ENG-00001'`);
    const [rep] = await sql(
      `INSERT INTO user_reports(reporter_user_id, reporter_email, report_type, club_name, course_name, country)
       VALUES($1, 'missingrep@test.com', 'missing_course', 'Sunningdale', 'Old Course', 'England') RETURNING id`,
      [reporter.id],
    );

    sentPushes.length = 0;
    const resolved = await call(`/api/reports/${rep.id}/resolve`, {
      method: "POST",
      body: { resolvedCourseId: courseId },
    });
    expect(resolved.status).toBe(200);
    expect(resolved.data.pushSent).toBe(1);
    expect(resolved.data.delivery).toMatchObject({
      inAppCreated: true,
      pushSent: 1,
      tokenCount: 1,
      skippedReason: null,
    });
    expect(sentPushes[0]).toMatchObject({
      to: "ExponentPushToken[abc123]",
      channelId: "default",
      priority: "high",
      data: { path: `/course/${courseId}` },
    });

    // Retry notify on resolved report re-delivers push cleanly
    sentPushes.length = 0;
    const retried = await call(`/api/reports/${rep.id}/notify`, {
      method: "POST",
      body: {},
    });
    expect(retried.status).toBe(200);
    expect(retried.data.pushSent).toBe(1);
    expect(sentPushes).toHaveLength(1);
  });

  it("Bug #12: Deleting a user with communities, nested comments, photos, rounds, and follows succeeds without deleting courses", async () => {
    const [victim] = await sql(
      `INSERT INTO users(email, password, first_name) VALUES('guestdelete@test.com','x','Guest') RETURNING id`,
    );
    const [other] = await sql(
      `INSERT INTO users(email, password, first_name) VALUES('otheruser@test.com','x','Other') RETURNING id`,
    );
    const [{ id: courseId }] = await sql(`SELECT id FROM courses WHERE hl_course_id = 'ENG-00001'`);

    await sql(`INSERT INTO device_push_tokens(user_id, token) VALUES($1, 'ExponentPushToken[del1]')`, [victim.id]);
    await sql(`INSERT INTO follows(follower_id, followee_type, followee_id) VALUES($1, 'user', $2)`, [other.id, victim.id]);
    const [comm] = await sql(
      `INSERT INTO communities(name, slug, created_by, community_type) VALUES('Guest Comm', 'guest-comm-del', $1, 'public') RETURNING id`,
      [victim.id],
    );
    await sql(`INSERT INTO community_members(community_id, user_id, role) VALUES($1, $2, 'admin'), ($1, $3, 'member')`, [comm.id, victim.id, other.id]);
    const [cpost] = await sql(
      `INSERT INTO community_posts(community_id, user_id, body) VALUES($1, $2, 'hi') RETURNING id`,
      [comm.id, victim.id],
    );
    await sql(
      `INSERT INTO notifications(user_id, notification_type, from_user_id, community_id, community_post_id, message)
       VALUES($1, 'community_post', $2, $3, $4, 'posted')`,
      [other.id, victim.id, comm.id, cpost.id],
    );
    const [fp] = await sql(
      `INSERT INTO feed_posts(author_id, post_type, course_id, caption) VALUES($1, 'played_course', $2, 'round') RETURNING id`,
      [victim.id, courseId],
    );
    const [parentC] = await sql(
      `INSERT INTO feed_comments(post_id, user_id, comment_text) VALUES($1, $2, 'parent') RETURNING id`,
      [fp.id, victim.id],
    );
    await sql(
      `INSERT INTO feed_comments(post_id, user_id, parent_comment_id, comment_text) VALUES($1, $2, $3, 'reply')`,
      [fp.id, other.id, parentC.id],
    );
    await sql(`INSERT INTO course_rounds(user_id, course_id, date_played) VALUES($1, $2, '2026-03-02')`, [victim.id, courseId]);

    const delRes = await call(`/api/users/${victim.id}`, {
      method: "DELETE",
      body: { confirmEmail: "guestdelete@test.com" },
    });
    expect(delRes.status).toBe(200);
    expect(await sql(`SELECT id FROM users WHERE id = $1`, [victim.id])).toHaveLength(0);
    // Course MUST still exist!
    expect(await sql(`SELECT id FROM courses WHERE id = $1`, [courseId])).toHaveLength(1);
    // Other user MUST still exist!
    expect(await sql(`SELECT id FROM users WHERE id = $1`, [other.id])).toHaveLength(1);
  });
});
