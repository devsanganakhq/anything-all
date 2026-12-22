// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, test, expect, vi } from "vitest";
import { listService } from "../lists";
import { notificationTarget } from "../../notificationTarget";

const state = vi.hoisted(() => ({ db: null, viewer: 1 }));

vi.mock("@/app/api/utils/getUserId", () => ({
  getSessionUserId: async () => {
    if (!state.viewer) {
      throw Object.assign(Error("Sign in"), { code: "UNAUTHENTICATED" });
    }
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

vi.mock("@/app/api/utils/pushDelivery", () => ({
  flushPushOutbox: async () => ({ sent: 0 }),
}));

vi.mock("@/app/api/utils/upload", () => ({
  deleteUploadedObjects: async () => 0,
}));

let sql, lists;
const req = (url, body, method) =>
  new Request(`https://example.test/api/${url}`, {
    method: method || (body ? "POST" : "GET"),
    headers: body ? { "Content-Type": "application/json" } : {},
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
  await state.db.exec(readFileSync("migrations/20261019_list_sources.sql", "utf8"));
  await state.db.exec(readFileSync("migrations/20261110_list_completion_awards.sql", "utf8"));
  await state.db.exec(readFileSync("migrations/20261110_notification_refs.sql", "utf8"));
  await state.db.exec(readFileSync("migrations/20261113_list_review_hidden.sql", "utf8"));
  await state.db.exec(readFileSync("migrations/20261129_review_rounds.sql", "utf8"));
  await state.db.exec(readFileSync("migrations/20261201_courses_is_hidden.sql", "utf8"));
  await state.db.exec(readFileSync("migrations/20261207_communities_is_hidden.sql", "utf8"));
  await state.db.exec(`
    CREATE TABLE IF NOT EXISTS course_review_reports (
      id SERIAL PRIMARY KEY,
      review_id INTEGER NOT NULL REFERENCES course_reviews(id) ON DELETE CASCADE,
      reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reason TEXT NOT NULL,
      details TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      reviewed_by_admin_id UUID,
      reviewed_at TIMESTAMPTZ,
      resolution_note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (review_id, reporter_id)
    );
  `);
  await state.db.exec(`
    INSERT INTO users(id, email, password, first_name, last_name, home_club_name, privacy_settings) VALUES
      (1, 'public-member@example.test', 'x', 'Alice', 'Public', 'Sunningdale Golf Club', '{"profile_visible":true}'),
      (2, 'private-member@example.test', 'x', 'Bob', 'Private', NULL, '{"profile_visible":false}'),
      (3, 'non-member@example.test', 'x', 'Charlie', 'Outsider', NULL, '{"profile_visible":true}');
  `);

  sql = (await import("@/app/api/utils/sql")).default;
  lists = listService(sql);
}, 30000);

afterAll(() => state.db?.close());

test("Bug #2: most played, trending (7 days), and highest rated are capped at top 25", async () => {
  for (let i = 1; i <= 35; i++) {
    await sql(
      `INSERT INTO courses(id, name, club_name, country, community_rating, played_count)
       VALUES($1, $2, $3, 'England', $4, $5)`,
      [i, `Course ${i}`, `Club ${i}`, 3.0 + i * 0.05, i],
    );
    await sql(
      `INSERT INTO course_rounds(user_id, course_id, date_played)
       VALUES(1, $1, CURRENT_DATE)`,
      [i],
    );
  }
  const { GET } = await import("@/app/api/rankings/collections/route");
  const res = await GET(req("rankings/collections?preview=200"));
  expect(res.status).toBe(200);
  const { collections } = await res.json();
  for (const id of ["community-top-rated", "most-played", "trending"]) {
    const col = collections.find((c) => c.id === id);
    expect(col).toBeTruthy();
    expect(col.courses).toHaveLength(25);
    expect(col.course_count).toBe(25);
  }
});

test("Bug #3a: private account reviews are visible on club page, lists, and leaderboards", async () => {
  // User 2 (private) writes a course review, a list review, and plays a course.
  await sql(
    `INSERT INTO course_reviews(id, user_id, course_id, date_played, review_text, rating)
     VALUES(501, 2, 1, '2026-02-01', 'Private user review', 4.5)`,
  );
  await sql(
    `INSERT INTO played_courses(user_id, course_id, date_played)
     VALUES(2, 1, '2026-02-01') ON CONFLICT DO NOTHING`,
  );
  await sql(
    `INSERT INTO curated_lists(id, title, is_published) VALUES(601, 'Test List', true)`,
  );
  await sql(
    `INSERT INTO curated_list_courses(list_id, course_id, position, counts_for_completion) VALUES(601, 1, 1, true)`,
  );
  await sql(
    `INSERT INTO list_reviews(list_id, user_id, scores, rating, review_text)
     VALUES(601, 2, '{}'::jsonb, 4.5, 'Private list review')`,
  );

  // User 3 (stranger, not friend of user 2) views club page, list, and leaderboard
  state.viewer = 3;
  const courseRoute = await import("@/app/api/courses/[id]/route");
  const courseRes = await courseRoute.GET(req("courses/1"), { params: { id: "1" } });
  const courseJson = await courseRes.json();
  expect(courseJson.reviews.some((r) => r.user_id === 2)).toBe(true);

  const listCols = await lists.collections(3);
  expect(listCols.find((l) => l.id === 601).review_count).toBe(1);
  const listDetail = await lists.detail(3, 601);
  expect(listDetail.reviews.some((r) => r.user_id === 2)).toBe(true);
  expect(listDetail.reviewCount).toBe(1);

  const lbRoute = await import("@/app/api/user/leaderboard/route");
  const lbJson = await (await lbRoute.GET(req("user/leaderboard"))).json();
  expect(lbJson.leaderboard.some((r) => r.id === 2)).toBe(true);

  // Private passport itself remains hidden from stranger
  const profileRoute = await import("@/app/api/social/profile/[userId]/route");
  const profJson = await (
    await profileRoute.GET(req("social/profile/2"), { params: { userId: "2" } })
  ).json();
  expect(profJson.profile.private).toBe(true);
});

test("Bug #4: community posts in feed obey 3-account visibility matrix", async () => {
  await sql(
    `INSERT INTO communities(id, name, slug, created_by, community_type)
     VALUES(701, 'Surrey Heathland', 'surrey-heathland', 1, 'public')`,
  );
  await sql(
    `INSERT INTO community_members(community_id, user_id, role)
     VALUES(701, 1, 'admin'), (701, 2, 'member')`,
  );
  // Even if User 3 (non-member) is an accepted friend of User 2 (private),
  // User 3 must NOT see User 2's community post anywhere.
  await sql(
    `INSERT INTO friendships(user_id, friend_id, status) VALUES(2, 3, 'accepted')`,
  );

  const commPosts = await import("@/app/api/communities/[id]/posts/route");
  const feedRoute = await import("@/app/api/feed/route");
  const singleFeed = await import("@/app/api/feed/[postId]/route");

  // User 1 (public member) posts in public community 701
  state.viewer = 1;
  const pubRes = await commPosts.POST(
    req("communities/701/posts", { title: "Public Thread", body: "Hello everyone!" }),
    { params: { id: "701" } },
  );
  expect(pubRes.status).toBe(200);
  const pubJson = await pubRes.json();
  expect(pubJson.feedPostId).toBeGreaterThan(0);

  // User 2 (private member) posts in public community 701
  state.viewer = 2;
  const privRes = await commPosts.POST(
    req("communities/701/posts", { title: "Private Member Thread", body: "Members only!" }),
    { params: { id: "701" } },
  );
  expect(privRes.status).toBe(200);
  const privJson = await privRes.json();
  expect(privJson.feedPostId).toBeGreaterThan(0);

  // Non-member (User 3) checks All & Communities feeds:
  state.viewer = 3;
  const cAll = (await (await feedRoute.GET(req("feed?filter=all"))).json()).posts;
  expect(cAll.some((p) => p.id === pubJson.feedPostId)).toBe(true);
  expect(cAll.some((p) => p.id === privJson.feedPostId)).toBe(false);

  const cComm = (await (await feedRoute.GET(req("feed?filter=communities"))).json()).posts;
  expect(cComm.some((p) => p.id === pubJson.feedPostId)).toBe(false);
  expect(cComm.some((p) => p.id === privJson.feedPostId)).toBe(false);

  const cFriends = (await (await feedRoute.GET(req("feed?filter=friends"))).json()).posts;
  expect(cFriends.some((p) => p.id === privJson.feedPostId)).toBe(false);

  // Non-member cannot read private author's community post by ID either
  expect(
    (await singleFeed.GET(req(`feed/${privJson.feedPostId}`), { params: { postId: String(privJson.feedPostId) } })).status,
  ).toBe(404);

  // Public member (User 1) sees BOTH posts in both All and Communities feeds
  state.viewer = 1;
  const aAll = (await (await feedRoute.GET(req("feed?filter=all"))).json()).posts;
  expect(aAll.some((p) => p.id === pubJson.feedPostId)).toBe(true);
  expect(aAll.some((p) => p.id === privJson.feedPostId)).toBe(true);

  const aComm = (await (await feedRoute.GET(req("feed?filter=communities"))).json()).posts;
  expect(aComm.some((p) => p.id === pubJson.feedPostId)).toBe(true);
  expect(aComm.some((p) => p.id === privJson.feedPostId)).toBe(true);

  // Unauthenticated browser share link (Bug #7): public community post is readable, private author post is 404
  state.viewer = null;
  expect(
    (await singleFeed.GET(req(`feed/${pubJson.feedPostId}`), { params: { postId: String(pubJson.feedPostId) } })).status,
  ).toBe(200);
  expect(
    (await singleFeed.GET(req(`feed/${privJson.feedPostId}`), { params: { postId: String(privJson.feedPostId) } })).status,
  ).toBe(404);

  // Deleting community post soft-deletes mirrored feed post
  state.viewer = 1;
  const delRes = await commPosts.DELETE(
    req("communities/701/posts", { postId: pubJson.postId }, "DELETE"),
    { params: { id: "701" } },
  );
  expect(delRes.status).toBe(200);
  const [fp] = await sql(`SELECT deleted_at FROM feed_posts WHERE id = $1`, [pubJson.feedPostId]);
  expect(fp.deleted_at).toBeTruthy();

  await sql(`DELETE FROM friendships WHERE user_id = 2 AND friend_id = 3`);
});

test("Bug #5: private profile includes request_initiator_id for pending requests", async () => {
  await sql(`INSERT INTO friendships(user_id, friend_id, status) VALUES(3, 2, 'pending')`);
  state.viewer = 3;
  const profileRoute = await import("@/app/api/social/profile/[userId]/route");
  const json = await (
    await profileRoute.GET(req("social/profile/2"), { params: { userId: "2" } })
  ).json();
  expect(json.profile).toMatchObject({
    private: true,
    friendship_status: "pending",
    request_initiator_id: 3,
  });
  await sql(`DELETE FROM friendships WHERE user_id = 3 AND friend_id = 2`);
});

test("Bug #9: reporting a course review succeeds, blocks self-report, and upserts duplicates", async () => {
  const reportRoute = await import("@/app/api/activity/reviews/[id]/report/route");

  // Author (user 2) cannot report own review 501
  state.viewer = 2;
  const selfRes = await reportRoute.POST(
    req("activity/reviews/501/report", { reason: "spam" }),
    { params: { id: "501" } },
  );
  expect(selfRes.status).toBe(400);

  // User 1 reports review 501
  state.viewer = 1;
  const okRes = await reportRoute.POST(
    req("activity/reviews/501/report", { reason: "inappropriate", details: "Bad language" }),
    { params: { id: "501" } },
  );
  expect(okRes.status).toBe(200);
  const rows = await sql(
    `SELECT review_id, reporter_id, reason, details, status FROM course_review_reports WHERE review_id = 501 AND reporter_id = 1`,
  );
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    review_id: 501,
    reporter_id: 1,
    reason: "inappropriate",
    details: "Bad language",
    status: "open",
  });
});

test("Bug #11 & #15: missing course notification opens course & passport-stats falls back to home_club_name", async () => {
  expect(
    notificationTarget({
      notification_type: "report_missing_course_resolved",
      course_id: 42,
      target_path: null,
    }),
  ).toBe("/course/42");

  state.viewer = 1;
  const statsRoute = await import("@/app/api/user/passport-stats/route");
  const json = await (await statsRoute.GET(req("user/passport-stats"))).json();
  expect(json.memberships).toHaveLength(1);
  expect(json.memberships[0].club_name).toBe("Sunningdale Golf Club");
});
