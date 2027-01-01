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
    INSERT INTO courses(id, hl_course_id, hl_club_id, club_name, name, country, course_type, latitude, longitude) VALUES
      (10, 'ENG-00010', 'ENG-C00010', 'Ganton Golf Club', 'Ganton Golf Club', 'England', 'Heathland', 54.1872, -0.4945);
    INSERT INTO users(id, email, password, first_name, last_name, privacy_settings) VALUES
      (1, 'alice@example.test', 'x', 'Alice', 'Private', '{"profile_visible": false}'::jsonb),
      (2, 'bob@example.test', 'x', 'Bob', 'Friend', '{"profile_visible": true}'::jsonb),
      (3, 'charlie@example.test', 'x', 'Charlie', 'PublicNonFriend', '{"profile_visible": true}'::jsonb),
      (4, 'dave@example.test', 'x', 'Dave', 'PrivateStranger', '{"profile_visible": false}'::jsonb);
    -- Alice & Bob are accepted friends; Bob & Charlie are accepted friends; Alice & Charlie/Dave are NOT friends.
    INSERT INTO friendships(user_id, friend_id, status) VALUES
      (1, 2, 'accepted'),
      (2, 3, 'accepted');
  `);
  sql = (await import("@/app/api/utils/sql")).default;
}, 30000);

afterAll(() => state.db?.close());

test("Addition A (Dec 28): tag friends or public golfers -> Friends/All tabs -> accept updates unified played_count (+1/-1) & rankings -> creator delete cascades", async () => {
  const roundsRoute = await import("@/app/api/activity/rounds/route");
  const roundIdRoute = await import("@/app/api/activity/rounds/[id]/route");
  const tagsRoute = await import("@/app/api/activity/rounds/[id]/tags/route");
  const taggableRoute = await import("@/app/api/activity/rounds/taggable/route");
  const notifRoute = await import("@/app/api/user/notifications/route");
  const feedRoute = await import("@/app/api/feed/route");
  const collectionsRoute = await import("@/app/api/rankings/collections/route");
  const passportStatsRoute = await import("@/app/api/user/passport-stats/route");
  const mapRoute = await import("@/app/api/courses/map/route");
  const socialProfileRoute = await import("@/app/api/social/profile/[userId]/route");

  // 0. Taggable search tabs: Friends tab shows Bob; All tab shows Bob + Charlie (public) and NEVER Dave (private stranger)
  state.viewer = 1;
  const friendsTab = await (await taggableRoute.GET(req("activity/rounds/taggable?tab=friends"))).json();
  expect(friendsTab.users.map((u) => u.id)).toEqual([2]);

  const allTab = await (await taggableRoute.GET(req("activity/rounds/taggable?tab=all"))).json();
  expect(allTab.users.map((u) => u.id)).toEqual([2, 3]);
  expect(allTab.users.some((u) => u.id === 4)).toBe(false);

  // 1. Alice records a round today and tags Bob (friend), Charlie (public non-friend), and Dave (private stranger)
  const today = new Date().toISOString().slice(0, 10);
  const createRes = await roundsRoute.POST(
    req("activity/rounds", {
      courseId: 10,
      datePlayed: today,
      reviewText: "Great autumn fourball!",
      photos: ["https://cdn.example.test/ganton-1.jpg"],
      termsAccepted: true,
      taggedFriendIds: [2, 3, 4],
      requestId: "round-collab-1",
    }),
  );
  expect(createRes.status).toBe(201);
  const { round } = await createRes.json();
  expect(round.id).toBeTruthy();
  // Bob (friend) + Charlie (public non-friend) are tagged; Dave (private stranger) is rejected!
  expect(round.tagged_friends.map((t) => t.tagged_user_id).sort()).toEqual([2, 3]);
  expect(round.tagged_friends.every((t) => t.status === "pending")).toBe(true);

  // Before anyone accepts, played_count is 1 (Alice's round)
  let [courseRow] = await sql(`SELECT played_count FROM courses WHERE id = 10`);
  expect(courseRow.played_count).toBe(1);

  // 2. Bob receives a round_tag notification with pending round_tag_round_id
  state.viewer = 2;
  const bobNotifs = await (await notifRoute.GET(req("user/notifications"))).json();
  const tagNotif = bobNotifs.notifications.find((n) => n.notification_type === "round_tag");
  expect(tagNotif).toBeTruthy();
  expect(tagNotif.round_tag_round_id).toBe(round.id);
  expect(tagNotif.message).toContain("Ganton");

  // 3. Before Bob accepts: round is NOT on Bob's passport, courses played, countries, or map
  const bobRoundsBefore = await (await roundsRoute.GET(req("activity/rounds"))).json();
  expect(bobRoundsBefore.rounds).toHaveLength(0);
  const bobStatsBefore = await (await passportStatsRoute.GET(req("user/passport-stats"))).json();
  expect(bobStatsBefore.stats.played_count).toBe(0);
  expect(bobStatsBefore.stats.countries_played).toBe(0);
  expect(bobStatsBefore.stats.rounds_count).toBe(0);
  const bobMapBefore = await (await mapRoute.GET(req("courses/map?filter=MINE"))).json();
  expect(bobMapBefore.courses).toHaveLength(0);

  // 4. Bob accepts -> played_count becomes 2 (+1) on club page AND Most Played AND Trending!
  state.viewer = 2;
  const acceptRes = await tagsRoute.PATCH(
    req(`activity/rounds/${round.id}/tags`, { action: "accept" }, "PATCH"),
    { params: { id: String(round.id) } },
  );
  expect(acceptRes.status).toBe(200);
  expect((await acceptRes.json()).status).toBe("accepted");

  // Bob's full Passport (rounds, courses played, countries, map, profile) updates identically to recording it himself!
  const bobStatsAfter = await (await passportStatsRoute.GET(req("user/passport-stats"))).json();
  expect(bobStatsAfter.stats.played_count).toBe(1);
  expect(bobStatsAfter.stats.countries_played).toBe(1);
  expect(bobStatsAfter.stats.rounds_count).toBe(1);
  expect(bobStatsAfter.byCountry).toEqual([{ country: "England", count: 1 }]);
  const bobMapAfter = await (await mapRoute.GET(req("courses/map?filter=MINE"))).json();
  expect(bobMapAfter.courses.map((c) => c.id)).toEqual([10]);
  expect(bobMapAfter.summary).toMatchObject({ played: 1, saved: 0, countries: 1 });
  const bobProfileAfter = await (
    await socialProfileRoute.GET(req("social/profile/2"), { params: { userId: "2" } })
  ).json();
  expect(bobProfileAfter.profile.courses_played).toBe(1);
  expect(bobProfileAfter.profile.countries_played).toBe(1);
  expect(bobProfileAfter.recentCourses.map((c) => c.id)).toEqual([10]);

  [courseRow] = await sql(`SELECT played_count FROM courses WHERE id = 10`);
  expect(courseRow.played_count).toBe(2);

  // Check Explore collections: Most Played & Trending both reflect 2, AND Alice has user_played=true!
  state.viewer = 1;
  const colsRes = await (await collectionsRoute.GET(req("rankings/collections"))).json();
  const mostPlayed = colsRes.collections.find((c) => c.id === "most-played");
  const trending = colsRes.collections.find((c) => c.id === "trending");
  expect(mostPlayed.courses[0].played_count).toBe(2);
  expect(mostPlayed.courses[0].user_played).toBe(true);
  expect(trending.courses[0].recent_plays).toBe(2);
  expect(trending.courses[0].user_played).toBe(true);

  // Round appears on Bob's passport with is_tagged = true and the round's photo
  state.viewer = 2;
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

  // Charlie (public non-friend) also accepts -> played_count becomes 3!
  state.viewer = 3;
  const charlieAccept = await tagsRoute.PATCH(
    req(`activity/rounds/${round.id}/tags`, { action: "accept" }, "PATCH"),
    { params: { id: String(round.id) } },
  );
  expect(charlieAccept.status).toBe(200);
  [courseRow] = await sql(`SELECT played_count FROM courses WHERE id = 10`);
  expect(courseRow.played_count).toBe(3);

  // 5. Bob removes his tag later -> played_count drops back to 2 (-1), disappears from Bob's passport
  state.viewer = 2;
  const removeRes = await tagsRoute.DELETE(
    req(`activity/rounds/${round.id}/tags`, null, "DELETE"),
    { params: { id: String(round.id) } },
  );
  expect(removeRes.status).toBe(200);
  [courseRow] = await sql(`SELECT played_count FROM courses WHERE id = 10`);
  expect(courseRow.played_count).toBe(2);

  const bobRoundsRemoved = await (await roundsRoute.GET(req("activity/rounds"))).json();
  expect(bobRoundsRemoved.rounds).toHaveLength(0);
  const bobStatsRemoved = await (await passportStatsRoute.GET(req("user/passport-stats"))).json();
  expect(bobStatsRemoved.stats.played_count).toBe(0);
  expect(bobStatsRemoved.stats.countries_played).toBe(0);
  expect(bobStatsRemoved.stats.rounds_count).toBe(0);
  const bobMapRemoved = await (await mapRoute.GET(req("courses/map?filter=MINE"))).json();
  expect(bobMapRemoved.courses).toHaveLength(0);

  // Verify Charlie's passport currently has Ganton before Alice deletes the main round
  state.viewer = 3;
  const charlieStatsBeforeDel = await (await passportStatsRoute.GET(req("user/passport-stats"))).json();
  expect(charlieStatsBeforeDel.stats.played_count).toBe(1);
  expect(charlieStatsBeforeDel.stats.countries_played).toBe(1);

  // 6. Alice deletes the main round -> cascades Charlie's tag & reverts Charlie's passport & resets played_count to 0!
  state.viewer = 1;
  const delRes = await roundIdRoute.DELETE(
    req(`activity/rounds/${round.id}`, null, "DELETE"),
    { params: { id: String(round.id) } },
  );
  expect(delRes.status).toBe(200);
  [courseRow] = await sql(`SELECT played_count FROM courses WHERE id = 10`);
  expect(courseRow.played_count).toBe(0);

  state.viewer = 3;
  const charlieStatsAfterDel = await (await passportStatsRoute.GET(req("user/passport-stats"))).json();
  expect(charlieStatsAfterDel.stats.played_count).toBe(0);
  expect(charlieStatsAfterDel.stats.countries_played).toBe(0);
  expect(charlieStatsAfterDel.stats.rounds_count).toBe(0);
  const charlieMapAfterDel = await (await mapRoute.GET(req("courses/map?filter=MINE"))).json();
  expect(charlieMapAfterDel.courses).toHaveLength(0);
});
