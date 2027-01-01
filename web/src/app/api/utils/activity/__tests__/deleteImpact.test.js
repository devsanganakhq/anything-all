// @vitest-environment node
// N18/N19/N12: deleting a round or review must update every dependent number on
// the server, and the lists must be ordered by how many golfers have started them.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, test, expect } from "vitest";
import { activityService } from "../service";
import { listService } from "../lists";
import { COURSE_CATEGORIES } from "../validation";

let db, service, lists, three, two;
const scores = Object.fromEntries(COURSE_CATEGORIES.map((c) => [c.key, 8]));
const listScores = Object.fromEntries(
  ["enjoyment", "memorability", "value", "recommend", "overall"].map((k) => [k, 8]),
);
const one = async (text, params = []) => (await db.query(text, params)).rows[0];
const n = async (text, params = []) => Number((await one(text, params)).n);
const round = (courseId, id, date = "2026-01-10") =>
  service.create(1, "round", { courseId, datePlayed: date, requestId: `req-${id}-00000` });

// Every number the client listed, read straight from the database.
async function snapshot(label) {
  const s = {
    label,
    coursesPlayed: await n("SELECT COUNT(*) n FROM played_courses WHERE user_id=1"),
    rounds: await n("SELECT COUNT(*) n FROM course_rounds WHERE user_id=1"),
    reviews: await n("SELECT COUNT(*) n FROM course_reviews WHERE user_id=1 AND deleted_at IS NULL"),
    course1Played: await n("SELECT COUNT(*) n FROM played_courses WHERE user_id=1 AND course_id=1"),
    list: `${(await lists.detail(1, three)).played}/${(await lists.detail(1, three)).total}`,
    listComplete: (await lists.detail(1, three)).completed,
    achievement: await n("SELECT COUNT(*) n FROM list_completion_awards WHERE user_id=1 AND list_id=$1 AND active", [three]),
    feedPost: await n("SELECT COUNT(*) n FROM feed_posts WHERE author_id=1 AND post_type='list_complete' AND metadata->>'list_id'=$1", [String(three)]),
    listReviewVisible: await n("SELECT COUNT(*) n FROM list_reviews WHERE user_id=1 AND list_id=$1 AND hidden_at IS NULL", [three]),
    course1Rounds: (await one("SELECT played_count FROM courses WHERE id=1")).played_count,
    course1Rating: (await one("SELECT community_rating FROM courses WHERE id=1")).community_rating,
    // 30-day rule: can user 1 review course 1 again right now?
    canReviewCourse1: await n(
      `SELECT (NOT EXISTS(SELECT 1 FROM course_reviews WHERE user_id=1 AND course_id=1 AND deleted_at IS NULL
         AND created_at > NOW()-INTERVAL '30 days'))::int n`,
    ),
  };
  return s;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(
    readFileSync("schema.sql", "utf8").replace('CREATE EXTENSION IF NOT EXISTS "pgcrypto";', ""),
  );
  await db.exec(
    "INSERT INTO users(id,email,password,first_name) VALUES(1,'a@example.test','x','Ann'),(2,'b@example.test','x','Bob'),(3,'c@example.test','x','Cy');" +
      "INSERT INTO courses(id,name,country) VALUES(1,'One','England'),(2,'Two','England'),(3,'Three','England'),(4,'Four','England');",
  );
  for (const file of [
    "20261017_activity", "20261019_list_sources", "20261019_push_receipts",
    "20261110_list_completion_awards", "20261110_notification_refs",
    "20261113_list_review_hidden", "20261129_review_rounds", "20261201_notification_cta_label",
  ])
    await db.exec(readFileSync(`migrations/${file}.sql`, "utf8"));
  const sql = (text, params = []) => ({
    text,
    params,
    then(a, b) {
      return db.query(text, params).then((r) => r.rows).then(a, b);
    },
  });
  sql.transaction = async (queries) =>
    db.transaction(async (tx) => {
      const out = [];
      for (const q of queries) out.push((await tx.query(q.text, q.params)).rows);
      return out;
    });
  service = activityService(sql);
  lists = listService(sql);
  three = (await lists.save(1, null, { title: "Three courses", courseIds: [1, 2, 3], isPublished: true })).id;
  two = (await lists.save(1, null, { title: "Two courses", courseIds: [1, 4], isPublished: true })).id;
}, 60000);
afterAll(() => db?.close());

test("N12: lists are ordered by distinct golfers who started them, matching the database", async () => {
  await service.create(2, "round", { courseId: 1, datePlayed: "2026-01-11", requestId: "req-u2-c1-first-00000" });
  await service.create(3, "round", { courseId: 4, datePlayed: "2026-01-12", requestId: "req-u3-c4-first-00000" });
  const shown = await lists.collections(1);
  const fromDb = (
    await db.query(
      `SELECT l.id, (SELECT COUNT(DISTINCT pc.user_id) FROM curated_list_courses lc JOIN played_courses pc ON pc.course_id=lc.course_id
         WHERE lc.list_id=l.id AND lc.counts_for_completion)::int AS started
       FROM curated_lists l WHERE is_published ORDER BY started DESC, l.id`,
    )
  ).rows;
  expect(shown.map((l) => [l.id, l.started])).toEqual(fromDb.map((l) => [l.id, l.started]));
  // "Two courses" was started by golfers 2 and 3; "Three courses" only by golfer 2.
  expect(shown.map((l) => [l.id, l.started])).toEqual([[two, 2], [three, 1]]);
});

test("N18/N19: deleting a round or review updates every dependent number on the server", async () => {
  await service.create(1, "review", { courseId: 1, datePlayed: "2026-01-10", reviewText: "Fine", scores, feeBand: "£150–£250", requestId: "req-u1-c1-review-00000" });
  await round(2, "u1-c2-a");
  const c2b = await round(2, "u1-c2-b", "2026-01-12");
  const c3 = await round(3, "u1-c3");
  await lists.review(1, three, { scores: listScores, photos: [], reviewText: "Done" });
  // S30: the View all page shows the same score as the list's own page, and
  // "No score yet" (null) for a list nobody has reviewed.
  const cards = await lists.collections(1);
  const card = cards.find((l) => l.id === three);
  expect(Number(card.rating)).toBe(Number((await lists.detail(1, three)).rating));
  expect(Number(card.review_count)).toBe(1);
  expect(cards.find((l) => l.id === two).rating).toBeNull();
  const before = await snapshot("0 start (list complete)");

  // N18: only the owner can delete a round; anyone else gets "not found".
  await expect(service.deleteRound(2, c2b.id)).rejects.toMatchObject({ status: 404 });
  expect((await snapshot("owner check")).rounds).toBe(before.rounds);

  // A second round at a course the golfer still has another round at.
  await service.deleteRound(1, c2b.id);
  const afterExtra = await snapshot("1 deleted a second round at course 2");
  expect(afterExtra).toMatchObject({ coursesPlayed: 3, rounds: before.rounds - 1, list: "3/3", listComplete: true, achievement: 1, feedPost: 1, listReviewVisible: 1 });

  // The only round at course 3: the course is no longer played and the list breaks.
  await service.deleteRound(1, c3.id);
  const afterLast = await snapshot("2 deleted the only round at course 3");
  expect(afterLast).toMatchObject({ coursesPlayed: 2, rounds: before.rounds - 2, list: "2/3", listComplete: false, achievement: 0, feedPost: 0, listReviewVisible: 0 });
  expect((await one("SELECT played_count FROM courses WHERE id=3")).played_count).toBe(0);

  // Deleting the review also removes its round, and the 30-day timer is released.
  expect(afterLast.canReviewCourse1).toBe(0);
  const review = await one("SELECT id FROM course_reviews WHERE user_id=1 AND course_id=1");
  await service.deleteReview(1, review.id);
  const afterReview = await snapshot("3 deleted the review at course 1");
  expect(afterReview).toMatchObject({ coursesPlayed: 1, reviews: 0, course1Played: 0, list: "1/3", canReviewCourse1: 1 });
  expect(afterReview.rounds).toBe(afterLast.rounds - 1);
  expect(afterReview.course1Rating).toBeNull();
  // Other golfers' rounds still count toward the club page.
  expect(afterReview.course1Rounds).toBe(1);

  // Completing the list again brings the post and achievement back.
  await round(1, "u1-c1-again");
  await round(3, "u1-c3-again");
  expect(await snapshot("4 completed again")).toMatchObject({ list: "3/3", achievement: 1, feedPost: 1, listReviewVisible: 1 });

  console.table([before, afterExtra, afterLast, afterReview]);
});
