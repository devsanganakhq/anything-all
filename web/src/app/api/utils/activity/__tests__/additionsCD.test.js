// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, test, expect, vi } from "vitest";

const state = vi.hoisted(() => ({ db: null, viewer: 1, sentEmails: [] }));

vi.mock("@/app/api/utils/getUserId", () => ({
  getSessionUserId: async () => {
    if (!state.viewer) throw Object.assign(Error("Sign in"), { code: "UNAUTHENTICATED" });
    return state.viewer;
  },
  getSessionUserIdOrNull: async () => state.viewer,
}));

vi.mock("@/app/api/utils/sql", () => {
  const sql = (parts, ...values) => {
    let text, params;
    if (typeof parts === "string") {
      text = parts;
      params = values[0] || [];
    } else {
      text = parts.reduce((s, p, i) => s + (i ? `$${i}` : "") + p, "");
      params = values;
    }
    return {
      text,
      params,
      then(a, b) {
        return state.db.query(text, params).then((r) => r.rows).then(a, b);
      },
    };
  };
  sql.transaction = (queries) =>
    state.db.transaction(async (tx) => {
      const out = [];
      for (const q of queries) out.push((await tx.query(q.text, q.params)).rows);
      return out;
    });
  return { default: sql };
});

vi.mock("@/app/api/utils/pushDelivery", () => ({
  flushPushOutbox: async () => ({ sent: 0 }),
}));

vi.mock("@/app/api/utils/send-email", () => ({
  sendEmail: async (payload) => {
    state.sentEmails.push(payload);
    return { id: "msg-test" };
  },
}));

let sql;
const req = (url, body, method) =>
  new Request(`https://example.test/api/${url}`, {
    method: method || (body ? "POST" : "GET"),
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });

beforeAll(async () => {
  state.db = new PGlite();
  await state.db.exec(
    readFileSync("schema.sql", "utf8").replace('CREATE EXTENSION IF NOT EXISTS "pgcrypto";', ""),
  );
  await state.db.exec(readFileSync("migrations/20261017_activity.sql", "utf8"));
  await state.db.exec(readFileSync("migrations/20261110_notification_refs.sql", "utf8"));
  await state.db.exec(readFileSync("migrations/20261207_communities_is_hidden.sql", "utf8"));
  await state.db.exec(`
    INSERT INTO auth_users(id, email, "emailVerified") VALUES
      ('00000000-0000-4000-8000-000000000001', 'existing@example.test', NULL);
    INSERT INTO users(id, email, password, first_name) VALUES
      (1, 'existing@example.test', 'x', 'Alice'),
      (2, 'newuser@example.test', 'x', 'Bob');
  `);
  // Migration marks existing users verified!
  await state.db.exec(readFileSync("migrations/20261222_comments_and_verification.sql", "utf8"));
  // Insert a brand-new unverified signup AFTER the migration
  await state.db.exec(`
    INSERT INTO auth_users(id, email, "emailVerified") VALUES
      ('00000000-0000-4000-8000-000000000002', 'newuser@example.test', NULL);
  `);
  sql = (await import("@/app/api/utils/sql")).default;
}, 30000);

afterAll(() => {
  state.db?.close();
  vi.unstubAllEnvs();
});

test("Addition C: edit, delete, and report comments across all 3 tables (feed, community, activity)", async () => {
  // Setup a feed post, a community post, and an activity feed row
  const [fp] = await sql(`INSERT INTO feed_posts(author_id, post_type, caption) VALUES(1, 'played_course', 'Hi') RETURNING id`);
  const [comm] = await sql(`INSERT INTO communities(name, slug, created_by, community_type) VALUES('C1', 'c1-addc', 1, 'public') RETURNING id`);
  await sql(`INSERT INTO community_members(community_id, user_id, role) VALUES($1, 1, 'admin'), ($1, 2, 'member')`, [comm.id]);
  const [cp] = await sql(`INSERT INTO community_posts(community_id, user_id, body) VALUES($1, 1, 'Thread') RETURNING id`, [comm.id]);
  const [af] = await sql(`INSERT INTO activity_feed(user_id, activity_type) VALUES(1, 'played_course') RETURNING id`);

  // 1. Feed comments
  const feedComment = await import("@/app/api/feed/comment/route");
  const feedCommentReport = await import("@/app/api/feed/comment/report/route");
  state.viewer = 1;
  const fcCreate = await (await feedComment.POST(req("feed/comment", { postId: fp.id, text: "First comment" }))).json();
  expect(fcCreate.success).toBe(true);
  // Other user cannot edit/delete
  state.viewer = 2;
  expect((await feedComment.PATCH(req("feed/comment", { commentId: fcCreate.comment.id, text: "Hack" }, "PATCH"))).status).toBe(403);
  expect((await feedComment.DELETE(req("feed/comment", { commentId: fcCreate.comment.id }, "DELETE"))).status).toBe(403);
  // Other user can report
  expect((await feedCommentReport.POST(req("feed/comment/report", { commentId: fcCreate.comment.id, reason: "spam" }))).status).toBe(200);
  // Author cannot self-report
  state.viewer = 1;
  expect((await feedCommentReport.POST(req("feed/comment/report", { commentId: fcCreate.comment.id, reason: "spam" }))).status).toBe(400);
  // Author can edit -> edited_at set
  const fcEdit = await (await feedComment.PATCH(req("feed/comment", { commentId: fcCreate.comment.id, text: "Edited comment" }, "PATCH"))).json();
  expect(fcEdit.comment.comment_text).toBe("Edited comment");
  expect(fcEdit.comment.edited_at).toBeTruthy();
  // Author can delete -> soft-deleted and hidden from GET
  expect((await feedComment.DELETE(req("feed/comment", { commentId: fcCreate.comment.id }, "DELETE"))).status).toBe(200);
  const fcList = await (await feedComment.GET(req(`feed/comment?postId=${fp.id}`))).json();
  expect(fcList.comments).toHaveLength(0);

  // 2. Community post comments
  const commComment = await import("@/app/api/communities/[id]/comments/route");
  const commCommentReport = await import("@/app/api/communities/[id]/comments/report/route");
  state.viewer = 2;
  const ccCreate = await (
    await commComment.POST(req(`communities/${comm.id}/comments`, { postId: cp.id, text: "Comm reply" }), { params: { id: String(comm.id) } })
  ).json();
  expect(ccCreate.success).toBe(true);
  const ccEdit = await (
    await commComment.PATCH(
      req(`communities/${comm.id}/comments`, { commentId: ccCreate.comment.id, text: "Comm reply edited" }, "PATCH"),
      { params: { id: String(comm.id) } },
    )
  ).json();
  expect(ccEdit.comment.edited_at).toBeTruthy();
  state.viewer = 1;
  expect(
    (
      await commCommentReport.POST(
        req(`communities/${comm.id}/comments/report`, { commentId: ccCreate.comment.id, reason: "harassment" }),
        { params: { id: String(comm.id) } },
      )
    ).status,
  ).toBe(200);
  state.viewer = 2;
  expect(
    (
      await commComment.DELETE(
        req(`communities/${comm.id}/comments`, { commentId: ccCreate.comment.id }, "DELETE"),
        { params: { id: String(comm.id) } },
      )
    ).status,
  ).toBe(200);

  // 3. Activity comments
  const actComment = await import("@/app/api/activity/comments/route");
  const actCommentReport = await import("@/app/api/activity/comments/report/route");
  state.viewer = 1;
  const acCreate = await (await actComment.POST(req("activity/comments", { activityId: af.id, text: "Nice round!" }))).json();
  expect(acCreate.success).toBe(true);
  const acEdit = await (await actComment.PATCH(req("activity/comments", { commentId: acCreate.comment.id, text: "Great round!" }, "PATCH"))).json();
  expect(acEdit.comment.edited_at).toBeTruthy();
  state.viewer = 2;
  expect((await actCommentReport.POST(req("activity/comments/report", { commentId: acCreate.comment.id, reason: "inappropriate" }))).status).toBe(200);
  state.viewer = 1;
  expect((await actComment.DELETE(req("activity/comments", { commentId: acCreate.comment.id }, "DELETE"))).status).toBe(200);
  expect((await (await actComment.GET(req(`activity/comments?activityId=${af.id}`))).json()).comments).toHaveLength(0);

  // All 3 reports recorded in comment_reports
  const reports = await sql(`SELECT comment_table FROM comment_reports ORDER BY comment_table`);
  expect(reports.map((r) => r.comment_table)).toEqual([
    "activity_comments",
    "community_post_comments",
    "feed_comments",
  ]);
});

test("Addition D: existing users marked verified, new signup unverified -> resend -> verify-email marks verified", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test_key");
  vi.stubEnv("AUTH_URL", "https://anything-all.vercel.app");

  const profileRoute = await import("@/app/api/user/profile/route");
  const resendRoute = await import("@/app/api/auth/resend-verification/route");
  const verifyRoute = await import("@/app/api/auth/verify-email/route");

  // User 1 (existed before migration) is verified
  state.viewer = 1;
  const p1 = await (await profileRoute.GET(req("user/profile"))).json();
  expect(p1.profile.email_verified).toBe(true);

  // User 2 (new signup) starts unverified
  state.viewer = 2;
  const p2 = await (await profileRoute.GET(req("user/profile"))).json();
  expect(p2.profile.email_verified).toBe(false);

  // Resend verification dispatches Resend email with 24h link
  state.sentEmails.length = 0;
  const resendRes = await resendRoute.POST(req("auth/resend-verification", {}));
  expect(resendRes.status).toBe(200);
  expect(state.sentEmails).toHaveLength(1);
  const urlMatch = state.sentEmails[0].text.match(/https:\/\/anything-all\.vercel\.app\/account\/verify-email\?token=([a-f0-9]+)/);
  expect(urlMatch).toBeTruthy();
  const rawToken = urlMatch[1];

  // Verify token marks emailVerified and consumes token
  const verifyRes = await verifyRoute.POST(req("auth/verify-email", { token: rawToken }));
  expect(verifyRes.status).toBe(200);
  expect((await verifyRes.json()).ok).toBe(true);

  // Profile is now verified
  const p2After = await (await profileRoute.GET(req("user/profile"))).json();
  expect(p2After.profile.email_verified).toBe(true);

  // Reusing same token fails
  expect((await verifyRoute.POST(req("auth/verify-email", { token: rawToken }))).status).toBe(400);
});
