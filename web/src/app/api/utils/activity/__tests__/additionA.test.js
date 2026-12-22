// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, test, expect, vi } from "vitest";

const state = vi.hoisted(() => ({ db: null, viewer: 1 }));

vi.mock("@/app/api/utils/getUserId", () => ({
  getSessionUserId: async () => state.viewer,
  getSessionUserIdOrNull: async () => state.viewer,
}));

vi.mock("@/app/api/utils/pushDelivery", () => ({
  flushPushOutbox: async () => ({ sent: 0 }),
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
  sql.transaction = async (queries) => {
    await state.db.exec("BEGIN");
    try {
      const out = [];
      for (const q of queries) {
        const res = await state.db.query(q.text, q.params);
        out.push(res.rows);
      }
      await state.db.exec("COMMIT");
      return out;
    } catch (e) {
      await state.db.exec("ROLLBACK");
      throw e;
    }
  };
  return { default: sql };
});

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
  await state.db.exec(readFileSync("migrations/20261222_comments_and_verification.sql", "utf8"));
  await state.db.exec(readFileSync("migrations/20261222_bulk_update_and_club_ids.sql", "utf8"));
  await state.db.exec(readFileSync("migrations/20261222_round_tags.sql", "utf8"));

  await state.db.exec(`
    INSERT INTO courses(id, hl_course_id, hl_club_id, club_name, name, country, course_type) VALUES
      (10, 'ENG-00010', 'ENG-C00010', 'Ganton Golf Club', 'Ganton Golf Club', 'England', 'Heathland');
    INSERT INTO users(id, email, password, first_name, last_name, privacy_settings) VALUES
      (1, 'alice@example.test', 'x', 'Alice', 'Private', '{"profile_visible": false}'::jsonb),
      (2, 'bob@example.test', 'x', 'Bob', 'Friend', '{"profile_visible": true}'::jsonb),
      (3, 'charlie@example.test', 'x', 'Charlie', 'BobFriend', '{"profile_visible": true}'::jsonb);
    -- Alice & Bob are accepted friends; Bob & Charlie are accepted friends; Alice & Charlie are NOT friends.
    INSERT INTO friendships(user_id, friend_id, status) VALUES
      (1, 2, 'accepted'),
      (2, 3, 'accepted');
  `);
  sql = (await import("@/app/api/utils/sql")).default;
}, 30000);

afterAll(() => state.db?.close());

test("Addition A: tag a friend in a round -> notify -> accept shows on passport & feed -> remove tag -> counts/rankings unchanged", async () => {
  const roundsRoute = await import("@/app/api/activity/rounds/route");
  const tagsRoute = await import("@/app/api/activity/rounds/[id]/tags/route");
  const notifRoute = await import("@/app/api/user/notifications/route");
  const feedRoute = await import("@/app/api/feed/route");
  const statsRoute = await import("@/app/api/user/passport-stats/route");

  // 1. Alice records a round with a photo and tries to tag Bob (friend) + Charlie (NOT Alice's friend)
  state.viewer = 1;
  const createRes = await roundsRoute.POST(
    req("activity/rounds", {
      courseId: 10,
      datePlayed: "2026-10-15",
      reviewText: "Great autumn fourball!",
      photos: ["https://cdn.example.test/ganton-1.jpg"],
      termsAccepted: true,
      taggedFriendIds: [2, 3],
      requestId: "round-collab-1",
    }),
  );
  expect(createRes.status).toBe(201);
  const { round } = await createRes.json();
  expect(round.id).toBeTruthy();
  // Only Bob (accepted friend) should be tagged; Charlie is silently skipped
  expect(round.tagged_friends).toHaveLength(1);
  expect(round.tagged_friends[0].tagged_user_id).toBe(2);
  expect(round.tagged_friends[0].status).toBe("pending");

  // 2. Bob receives a round_tag notification with pending round_tag_round_id
  state.viewer = 2;
  const bobNotifs = await (await notifRoute.GET(req("user/notifications"))).json();
  const tagNotif = bobNotifs.notifications.find((n) => n.notification_type === "round_tag");
  expect(tagNotif).toBeTruthy();
  expect(tagNotif.round_tag_round_id).toBe(round.id);
  expect(tagNotif.message).toContain("Ganton");

  // 3. Before Bob accepts: round is NOT on Bob's passport and NOT visible to Charlie
  const bobRoundsBefore = await (await roundsRoute.GET(req("activity/rounds"))).json();
  expect(bobRoundsBefore.rounds).toHaveLength(0);

  state.viewer = 3;
  const charlieFeedBefore = await (await feedRoute.GET(req("feed?filter=friends"))).json();
  expect(charlieFeedBefore.posts).toHaveLength(0);

  // 4. Bob accepts the tag
  state.viewer = 2;
  const acceptRes = await tagsRoute.PATCH(
    req(`activity/rounds/${round.id}/tags`, { action: "accept" }, "PATCH"),
    { params: { id: String(round.id) } },
  );
  expect(acceptRes.status).toBe(200);
  expect((await acceptRes.json()).status).toBe("accepted");

  // Round NOW appears on Bob's passport with is_tagged = true and the round's photo
  const bobRoundsAfter = await (await roundsRoute.GET(req("activity/rounds"))).json();
  expect(bobRoundsAfter.rounds).toHaveLength(1);
  expect(bobRoundsAfter.rounds[0]).toMatchObject({
    id: round.id,
    is_tagged: true,
    tagged_by_name: "Alice Private",
  });
  expect(bobRoundsAfter.rounds[0].photos).toEqual(["https://cdn.example.test/ganton-1.jpg"]);

  // Round appears in Bob's feed and Charlie's Friends feed with Bob in tagged_friends
  const bobFeed = await (await feedRoute.GET(req("feed?filter=all"))).json();
  const taggedPost = bobFeed.posts.find((p) => p.post_type === "played_course");
  expect(taggedPost).toBeTruthy();
  expect(taggedPost.tagged_friends.map((f) => f.id)).toEqual([2]);

  state.viewer = 3;
  const charlieFeedAfter = await (await feedRoute.GET(req("feed?filter=friends"))).json();
  expect(charlieFeedAfter.posts).toHaveLength(1);
  expect(charlieFeedAfter.posts[0].tagged_friends.map((f) => f.id)).toEqual([2]);

  // CRITICAL: Course played_count & Bob's played_courses / passport-stats MUST BE UNCHANGED
  const [courseRow] = await sql(`SELECT played_count FROM courses WHERE id = 10`);
  expect(courseRow.played_count).toBe(1);
  const bobPlayedRows = await sql(`SELECT * FROM played_courses WHERE user_id = 2`);
  expect(bobPlayedRows).toHaveLength(0);
  state.viewer = 2;
  const bobStats = await (await statsRoute.GET(req("user/passport-stats"))).json();
  expect(bobStats.stats.played_count).toBe(0);
  expect(bobStats.stats.rounds_count).toBe(0);

  // 5. Bob removes his tag later -> disappears from Bob's passport & Charlie's feed
  const removeRes = await tagsRoute.DELETE(
    req(`activity/rounds/${round.id}/tags`, null, "DELETE"),
    { params: { id: String(round.id) } },
  );
  expect(removeRes.status).toBe(200);

  const bobRoundsRemoved = await (await roundsRoute.GET(req("activity/rounds"))).json();
  expect(bobRoundsRemoved.rounds).toHaveLength(0);

  state.viewer = 3;
  const charlieFeedRemoved = await (await feedRoute.GET(req("feed?filter=friends"))).json();
  expect(charlieFeedRemoved.posts).toHaveLength(0);

  // Alice's original round is still intact!
  state.viewer = 1;
  const aliceRounds = await (await roundsRoute.GET(req("activity/rounds"))).json();
  expect(aliceRounds.rounds).toHaveLength(1);
  expect(aliceRounds.rounds[0].is_tagged).toBe(false);
});
