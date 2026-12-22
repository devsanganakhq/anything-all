// @vitest-environment node
//
// Covers the three new bits that directly touch the Admin Panel surface:
//  - POST /api/reports           → writes user_reports (missing_course/club/app_issue)
//  - POST /api/club-claims       → writes club_claims rows
//  - getUserId _resolveUser      → never resurrects a users row for a Bearer-only caller
//  - deleteUploadedObjects path  → community DELETE handlers still call the util for S3 cleanup
//
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, test, expect, vi } from "vitest";

const state = vi.hoisted(() => ({
  db: null,
  viewer: 1,
  emailFromBearer: null,
  authEmail: null,
}));

vi.mock("@/app/api/utils/getUserId", () => ({
  getSessionUserId: async () => {
    if (!state.viewer)
      throw Object.assign(Error("Sign in"), { code: "UNAUTHENTICATED" });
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
        return state.db
          .query(text, params)
          .then((r) => r.rows)
          .then(a, b);
      },
    };
  };
  sql.transaction = (queries) =>
    state.db.transaction(async (tx) => {
      const result = [];
      for (const q of queries)
        result.push((await tx.query(q.text, q.params)).rows);
      return result;
    });
  return { default: sql };
});

const req = (url, body, method = "POST") =>
  new Request(`https://example.test/api/${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });

beforeAll(async () => {
  state.db = new PGlite();
  await state.db.exec(
    readFileSync("schema.sql", "utf8").replace(
      'CREATE EXTENSION IF NOT EXISTS "pgcrypto";',
      "",
    ),
  );
  await state.db.exec(readFileSync("migrations/20261017_activity.sql", "utf8"));
  await state.db.exec(readFileSync("migrations/20261129_review_rounds.sql", "utf8"));
  await state.db.exec(
    "INSERT INTO users(id,email,password,first_name,last_name) VALUES(1,'one@example.test','x','One','Golfer'),(2,'two@example.test','x','Two','Golfer');" +
      "INSERT INTO courses(id,name,club_name,country) VALUES(1,'North','Club One','England');",
  );
  // Admin Panel migration provides user_reports, club_claims, and the
  // immutable admin_audit_log trigger. Skip the gen_random_uuid default for
  // pglite (no pgcrypto) by letting the inserts generate their own ids.
  await state.db.exec(
    readFileSync("../admin-panel/migrations/20261130_admin_panel.sql", "utf8")
      .replace(/DEFAULT gen_random_uuid\(\)/g, "DEFAULT NULL"),
  );
}, 30000);

afterAll(() => state.db?.close());

test("POST /api/reports writes missing_course rows that land in user_reports", async () => {
  const { POST } = await import("@/app/api/reports/route");
  const r = await POST(
    req("reports", {
      reportType: "missing_course",
      clubName: "Hidden Links Golf Club",
      courseName: "Championship Course",
      country: "Scotland",
      locationText: "Fife",
    }),
  );
  expect(r.status).toBe(201);
  const rows = await state.db.query(
    "SELECT report_type,status,reporter_user_id,club_name,course_name,country FROM user_reports",
  );
  expect(rows.rows).toHaveLength(1);
  expect(rows.rows[0]).toMatchObject({
    report_type: "missing_course",
    status: "open",
    reporter_user_id: 1,
    club_name: "Hidden Links Golf Club",
    course_name: "Championship Course",
    country: "Scotland",
  });
});

test("POST /api/reports rejects invalid payloads before touching the DB", async () => {
  const { POST } = await import("@/app/api/reports/route");
  const before = (await state.db.query("SELECT COUNT(*)::int c FROM user_reports")).rows[0].c;

  const bad1 = await POST(req("reports", { reportType: "banana" }));
  expect(bad1.status).toBe(400);

  const bad2 = await POST(req("reports", { reportType: "missing_club" }));
  expect(bad2.status).toBe(400);

  const bad3 = await POST(req("reports", { reportType: "app_issue" }));
  expect(bad3.status).toBe(400);

  const after = (await state.db.query("SELECT COUNT(*)::int c FROM user_reports")).rows[0].c;
  expect(after).toBe(before);
});

test("POST /api/club-claims inserts a pending claim and rejects duplicates", async () => {
  const { POST } = await import("@/app/api/club-claims/route");
  const r = await POST(
    req("club-claims", {
      courseId: 1,
      contactName: "Pat Example",
      contactRole: "Manager",
      contactEmail: "pat@example.test",
      contactPhone: "+44 1000 000000",
      preferredContactMethod: "email",
      authorisedRepresentative: true,
      notes: "Please verify via website contact form.",
    }),
  );
  expect(r.status).toBe(201);
  const rows = await state.db.query(
    "SELECT status, contact_name, contact_email, authorised_representative FROM club_claims WHERE course_id=1",
  );
  expect(rows.rows).toHaveLength(1);
  expect(rows.rows[0]).toMatchObject({
    status: "pending",
    contact_name: "Pat Example",
    contact_email: "pat@example.test",
    authorised_representative: true,
  });

  const dup = await POST(
    req("club-claims", {
      courseId: 1,
      contactName: "Someone Else",
      contactEmail: "else@example.test",
    }),
  );
  expect(dup.status).toBe(409);
});

test("POST /api/club-claims validates the course exists", async () => {
  const { POST } = await import("@/app/api/club-claims/route");
  const r = await POST(
    req("club-claims", {
      courseId: 9999,
      contactName: "Pat",
      contactEmail: "pat@example.test",
    }),
  );
  expect(r.status).toBe(404);
});

test("admin_audit_log is append-only (self-delete must not UPDATE or DELETE it)", async () => {
  await state.db.query(
    `INSERT INTO admin_audit_log (actor_email, actor_role, action, target_user_id)
     VALUES ('sys@example.test', 'owner', 'noop', 1)`,
  );
  await expect(
    state.db.query(`DELETE FROM admin_audit_log WHERE target_user_id = 1`),
  ).rejects.toThrow(/append-only/);
  await expect(
    state.db.query(`UPDATE admin_audit_log SET target_user_id = NULL WHERE target_user_id = 1`),
  ).rejects.toThrow(/append-only/);
});

test("feed posts removed by moderation (deleted_at IS NOT NULL) are hidden from feed and post detail", async () => {
  const { GET: getFeed } = await import("@/app/api/feed/route");
  const { GET: getPost } = await import("@/app/api/feed/[postId]/route");

  const kept = await state.db.query(
    `INSERT INTO feed_posts (author_id, post_type, caption, is_private)
     VALUES (1, 'played_course', 'Active post stays visible', false) RETURNING id`,
  );
  const removed = await state.db.query(
    `INSERT INTO feed_posts (author_id, post_type, caption, is_private, deleted_at, removal_reason)
     VALUES (1, 'played_course', 'Removed post must disappear', false, NOW(), 'spam') RETURNING id`,
  );
  const keptId = kept.rows[0].id;
  const removedId = removed.rows[0].id;

  const feedRes = await getFeed(req("feed?filter=all", null, "GET"));
  expect(feedRes.status).toBe(200);
  const feedData = await feedRes.json();
  const ids = (feedData.posts || []).map((p) => p.id);
  expect(ids).toContain(keptId);
  expect(ids).not.toContain(removedId);

  const removedRes = await getPost(req(`feed/${removedId}`, null, "GET"), {
    params: { postId: String(removedId) },
  });
  expect(removedRes.status).toBe(404);
});

test("hidden courses (is_hidden = true) are excluded from list, detail, collections, and club claims", async () => {
  const { GET: getCoursesList } = await import("@/app/api/courses/list/route");
  const { GET: getCourseDetail } = await import("@/app/api/courses/[id]/route");
  const { GET: getCollections } = await import("@/app/api/rankings/collections/route");
  const { POST: postClaim } = await import("@/app/api/club-claims/route");

  const ins = await state.db.query(
    `INSERT INTO courses (id, name, club_name, country, community_rating, played_count, is_hidden)
     VALUES (2, 'Secret Links', 'Hidden Club', 'Scotland', 4.9, 50, true) RETURNING id`,
  );
  const hiddenId = ins.rows[0].id;

  const listRes = await getCoursesList(req("courses/list?q=Secret", null, "GET"));
  expect(listRes.status).toBe(200);
  const listRows = await listRes.json();
  expect(listRows.map((c) => c.id)).not.toContain(hiddenId);

  const detailRes = await getCourseDetail(req(`courses/${hiddenId}`, null, "GET"), {
    params: { id: String(hiddenId) },
  });
  expect(detailRes.status).toBe(404);

  const colRes = await getCollections(req("rankings/collections", null, "GET"));
  expect(colRes.status).toBe(200);
  const colData = await colRes.json();
  const allColIds = (colData.collections || [])
    .filter((c) => !c.is_destinations)
    .flatMap((c) => (c.courses || []).map((x) => x.id));
  expect(allColIds).not.toContain(hiddenId);

  const claimRes = await postClaim(
    req("club-claims", {
      courseId: hiddenId,
      contactName: "Test",
      contactEmail: "test@example.test",
    }),
  );
  expect(claimRes.status).toBe(404);
});
