// @vitest-environment node
// The app's Photos tab follows the order set in the admin panel.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, test, expect, vi } from "vitest";

let db;
vi.mock("@/app/api/utils/getUserId", () => ({
  getSessionUserId: async () => {
    throw new Error("guest");
  },
}));
vi.mock("@/app/api/utils/sql", () => ({
  default: async (first, ...rest) => {
    if (Array.isArray(first)) {
      const text = first.reduce((out, part, i) => out + (i ? `$${i}` : "") + part, "");
      return (await db.query(text, rest)).rows;
    }
    return (await db.query(first, rest[0] || [])).rows;
  },
}));

beforeAll(async () => {
  db = new PGlite();
  await db.exec(readFileSync("schema.sql", "utf8").replace('CREATE EXTENSION IF NOT EXISTS "pgcrypto";', ""));
  await db.exec("ALTER TABLE course_photos ALTER COLUMN user_id DROP NOT NULL");
  await db.exec("INSERT INTO courses(id,name,country) VALUES(1,'One','England')");
  const add = (caption, order, day, featured = false) =>
    db.query(
      `INSERT INTO course_photos(course_id,image_url,caption,moderation_status,display_order,uploaded_at,is_featured)
       VALUES(1,$1,$2,'approved',$3,$4,$5)`,
      [`https://x.test/${caption}.jpg`, caption, order, `2026-01-${day}`, featured],
    );
  await add("second", 2, "03");
  await add("first", 1, "01");
  await add("member-new", 0, "09");
  await add("member-old", 0, "02");
  await add("featured", 0, "01", true);
}, 60000);
afterAll(() => db?.close());

test("featured first, then the admin's order, then other photos newest first", async () => {
  const { GET } = await import("@/app/api/courses/[id]/photos/route");
  const res = await GET(new Request("https://x.test/api/courses/1/photos"), { params: { id: "1" } });
  expect(res.status).toBe(200);
  expect((await res.json()).photos.map((p) => p.caption)).toEqual([
    "featured",
    "first",
    "second",
    "member-new",
    "member-old",
  ]);
});
