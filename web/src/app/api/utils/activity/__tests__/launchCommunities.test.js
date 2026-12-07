// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  LAUNCH_COMMUNITIES,
  applyLaunchCommunities,
  planLaunchCommunities,
  undoLaunchCommunities,
} from "../../../../../../scripts/launch-communities.mjs";
import { communityVisible } from "../../communityVisible";

let db;
const query = async (text, params) => (await db.query(text, params)).rows;
const visible = async () =>
  (await query(`SELECT name FROM communities c WHERE ${communityVisible("c")} ORDER BY name`)).map((c) => c.name);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(
    readFileSync("schema.sql", "utf8").replace(/CREATE EXTENSION IF NOT EXISTS\s+"?pgcrypto"?;/gi, ""),
  );
  await db.exec("INSERT INTO users(id,email) VALUES(1,'owner@example.test')");
  await db.exec(
    "INSERT INTO communities(name,slug,category,created_by) VALUES('Top 100 courses of GB&I','top-gbi','Top 100 Chasers',1),('England','england','Top 100 Chasers',1)",
  );
}, 120000);

afterAll(() => db?.close());

test("hidden filter works before the column exists", async () => {
  expect(await visible()).toHaveLength(2);
});

test("apply leaves exactly the eight launch communities and undo restores", async () => {
  await db.exec(readFileSync("migrations/20261207_communities_is_hidden.sql", "utf8"));

  const plan = await planLaunchCommunities(query);
  expect(plan.keep).toHaveLength(1);
  expect(plan.create).toHaveLength(7);
  expect(plan.hide.map((c) => c.name)).toEqual(["England"]);
  expect(await visible()).toHaveLength(2);

  const state = await applyLaunchCommunities(query);
  expect(await visible()).toEqual(LAUNCH_COMMUNITIES.map((c) => c.name).sort());
  expect((await planLaunchCommunities(query)).create).toHaveLength(0);

  await undoLaunchCommunities(query, state);
  expect(await visible()).toEqual(["England", "Top 100 courses of GB&I"]);
});
