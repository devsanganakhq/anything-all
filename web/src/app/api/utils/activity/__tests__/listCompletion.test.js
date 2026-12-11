// @vitest-environment node
// List completion prompt + reminder (#9), and how system notifications read.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { activityService } from "../service";
import { listService } from "../lists";

const state = vi.hoisted(() => ({ db: null }));
vi.mock("@/app/api/utils/getUserId", () => ({
  getSessionUserId: async () => 1,
  getSessionUserIdOrNull: async () => 1,
}));
vi.mock("@/app/api/utils/sql", () => {
  const sql = (text, params = []) => ({
    text,
    params,
    then(a, b) {
      return state.db.query(text, params).then((r) => r.rows).then(a, b);
    },
  });
  sql.transaction = (queries) =>
    state.db.transaction(async (tx) => {
      const out = [];
      for (const q of queries) out.push((await tx.query(q.text, q.params)).rows);
      return out;
    });
  return { default: sql };
});

let sql, activities, lists, listId;
beforeAll(async () => {
  state.db = new PGlite();
  await state.db.exec(
    readFileSync("schema.sql", "utf8").replace('CREATE EXTENSION IF NOT EXISTS "pgcrypto";', ""),
  );
  await state.db.exec(
    "INSERT INTO users(id,email,password,first_name) VALUES(1,'one@example.test','x','One');" +
      "INSERT INTO courses(id,name,club_name,country) VALUES(1,'North','Club One','England'),(2,'South','Club Two','England');",
  );
  for (const file of [
    "20261017_activity", "20261019_list_sources", "20261019_push_receipts",
    "20261110_list_completion_awards", "20261110_notification_refs",
    "20261113_list_review_hidden", "20261129_review_rounds", "20261201_notification_cta_label",
  ])
    await state.db.exec(readFileSync(`migrations/${file}.sql`, "utf8"));
  sql = (await import("@/app/api/utils/sql")).default;
  activities = activityService(sql);
  lists = listService(sql);
  listId = (await lists.save(1, null, { title: "Two courses", courseIds: [1, 2], isPublished: true })).id;
}, 60000);
afterAll(() => state.db?.close());

const round = (courseId, n) =>
  activities.create(1, "round", { courseId, datePlayed: "2026-01-0" + n, requestId: "completion-0000" + n });

test("only the save that finishes a list reports it, with one reminder", async () => {
  expect((await round(1, 1)).completedLists).toEqual([]);
  expect((await round(2, 2)).completedLists).toEqual([{ id: listId, title: "Two courses" }]);
  expect((await round(2, 3)).completedLists).toEqual([]);
  const rows = await sql("SELECT notification_type,target_path FROM notifications WHERE user_id=1");
  expect(rows).toEqual([{ notification_type: "list_review_reminder", target_path: `/lists/${listId}` }]);
});

test("system messages have no sender name and keep their button", async () => {
  await sql(
    "INSERT INTO notifications(user_id,notification_type,message,target_path,cta_label,event_key) VALUES(1,'report_missing_course_resolved','Great news!','/course/1','Go to club/course now','report-1')",
  );
  await sql("INSERT INTO notifications(user_id,notification_type,message,event_key) VALUES(1,'friend_accepted','accepted your friend request','gone-1')");
  const { GET } = await import("@/app/api/user/notifications/route");
  const body = await (await GET(new Request("https://example.test/api/user/notifications"))).json();
  const by = Object.fromEntries(body.notifications.map((n) => [n.notification_type, n]));
  expect(by.report_missing_course_resolved).toMatchObject({
    from_user_name: null, cta_label: "Go to club/course now", target_path: "/course/1",
  });
  expect(by.list_review_reminder).toMatchObject({ from_user_name: null, target_path: `/lists/${listId}` });
  // A deleted person's notification must not be attributed to the app (#4).
  expect(by.friend_accepted.from_user_name).toBe("Golfer");
});

test("completing a list posts to the feed and shows on the passport; deleting a round reverses it (N9, N10, N11, N19)", async () => {
  const slug = `list-completion-${listId}`;
  const stats = async () => (await (await (await import("@/app/api/user/passport-stats/route")).GET(new Request("https://example.test/api/user/passport-stats"))).json());
  const posts = async () => (await sql("SELECT id FROM feed_posts WHERE author_id=1 AND post_type='list_complete' AND metadata->>'list_id'=$1", [String(listId)])).length;
  // N9: one feed post, and its metadata points at the list the card opens.
  expect(await posts()).toBe(1);
  // N10/N11: the completion is an unlocked achievement on the golfer's own passport...
  const own = (await stats()).achievements.find((a) => a.slug === slug);
  expect(own).toMatchObject({ name: "Completed Two courses" });
  expect(own.unlocked_at).toBeTruthy();
  // ...and on a friend's/other viewer's view of that passport.
  await sql("INSERT INTO users(id,email,password,first_name) VALUES(2,'two@example.test','x','Two')");
  const social = await (await (await import("@/app/api/social/profile/[userId]/route")).GET(new Request("https://example.test/api/social/profile/1"), { params: { userId: "1" } })).json();
  expect(social.achievements.map((a) => a.slug)).toContain(slug);
  // N19: deleting the only round at course 1 drops the list to 1/2 on the server.
  expect((await lists.detail(1, listId)).played).toBe(2);
  const [{ id: roundId }] = await sql("SELECT id FROM course_rounds WHERE user_id=1 AND course_id=1");
  await activities.deleteRound(1, roundId);
  const after = await lists.detail(1, listId);
  expect([after.played, after.total, after.completed]).toEqual([1, 2, false]);
  expect((await sql("SELECT count(*)::int AS n FROM played_courses WHERE user_id=1 AND course_id=1"))[0].n).toBe(0);
  expect((await sql("SELECT count(*)::int AS n FROM course_rounds WHERE user_id=1"))[0].n).toBe(2);
  expect(await posts()).toBe(0);
  expect((await stats()).achievements.find((a) => a.slug === slug)).toBeUndefined();
});
