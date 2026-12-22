/**
 * Lists accounts and communities that look like test data, with what each one
 * owns. Read-only: this script has no delete step.
 *
 *   DATABASE_URL=... node scripts/report-test-data.mjs
 */
import { neon } from "@neondatabase/serverless";

if (!process.env.DATABASE_URL) {
  console.error("Set DATABASE_URL to the database you want to inspect.");
  process.exit(1);
}
const sql = neon(process.env.DATABASE_URL);

const users = await sql(`
  SELECT u.id, u.email, TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS name,
    (SELECT COUNT(*)::int FROM course_rounds WHERE user_id=u.id) AS rounds,
    (SELECT COUNT(*)::int FROM course_reviews WHERE user_id=u.id AND deleted_at IS NULL) AS reviews,
    (SELECT COUNT(*)::int FROM feed_posts WHERE author_id=u.id AND deleted_at IS NULL) AS posts,
    (SELECT COUNT(*)::int FROM communities WHERE created_by=u.id) AS communities
  FROM users u
  WHERE u.email ~* '(@example\\.|\\.test$|\\.local$|\\+test|^test|^qa[._+-]|^demo[._+-]|^stub\\.)'
     OR u.first_name ~* '^(test|demo|dummy)\\M'
  ORDER BY u.id`);

const communities = await sql(`
  SELECT id, name, created_by,
    (SELECT COUNT(*)::int FROM community_members WHERE community_id=c.id) AS members
  FROM communities c WHERE name ~* '(test|demo|dummy)' ORDER BY id`);

console.log(`Accounts that look like test data: ${users.length}`);
console.table(users);
console.log(`Communities that look like test data: ${communities.length}`);
console.table(communities);
console.log("Nothing was changed. Check this list before anything is removed.");
