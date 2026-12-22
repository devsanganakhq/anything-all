// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, test, expect } from "vitest";
import { DEFAULT_SHARE_META, shareMeta } from "../../shareMeta";

let db;
const sql = async (text, params = []) => (await db.query(text, params)).rows;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(
    readFileSync("schema.sql", "utf8").replace(
      'CREATE EXTENSION IF NOT EXISTS "pgcrypto";',
      "",
    ),
  );
  await db.exec(`INSERT INTO courses(id,name,club_name,county,country,is_hidden) VALUES
    (1,'Dunluce','Royal Portrush Golf Club','County Antrim','Northern Ireland',false),
    (2,'Hidden','Hidden Club','Kent','England',true)`);
  await db.exec(`INSERT INTO users(id,email,password,first_name,last_name,privacy_settings) VALUES
    (1,'a@example.test','x','Open','Golfer','{}'),
    (2,'b@example.test','x','Private','Golfer','{"profile_visible":false}')`);
}, 60000);
afterAll(() => db?.close());

test("shared pages get their own preview text", async () => {
  expect(await shareMeta(sql, "/course/1")).toEqual({
    title: "Royal Portrush Golf Club, Dunluce",
    description: "County Antrim, Northern Ireland. View this golf course on Heathland Links.",
  });
  expect((await shareMeta(sql, "/passport/1")).title).toBe("Open Golfer's Golf Passport");
  expect((await shareMeta(sql, "/feed/7")).title).toBe("A post on Heathland Links");
});

test("a course preview uses an approved course photo, else the logo image is used by the page", async () => {
  await db.exec(`INSERT INTO course_photos(course_id,user_id,image_url,photo_type,moderation_status) VALUES
    (1,1,'http://insecure.example/a.jpg','community','approved'),
    (1,1,'https://cdn.example/pending.jpg','community','pending'),
    (1,1,'https://cdn.example/dunluce.jpg','community','approved')`);
  expect((await shareMeta(sql, "/course/1")).image).toBe("https://cdn.example/dunluce.jpg");
  expect("image" in (await shareMeta(sql, "/passport/1"))).toBe(false);
  expect("image" in (await shareMeta(sql, "/feed/7"))).toBe(false);
});

test("nothing private or hidden appears in a preview", async () => {
  expect(await shareMeta(sql, "/course/2")).toEqual(DEFAULT_SHARE_META);
  expect(await shareMeta(sql, "/course/999")).toEqual(DEFAULT_SHARE_META);
  expect((await shareMeta(sql, "/passport/2")).title).toBe("Golf Passport");
  expect(await shareMeta(sql, "/account/signin")).toEqual(DEFAULT_SHARE_META);
  expect(await shareMeta(sql, "/course/1 OR 1=1")).toEqual(DEFAULT_SHARE_META);
});
