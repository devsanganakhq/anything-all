// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({ db: null }));
vi.mock("@/app/api/utils/sql", () => ({
  default: async (text, params = []) => (await state.db.query(text, params)).rows,
}));
vi.mock("@/app/api/utils/getUserId", () => ({
  getSessionUserId: async () => 1,
  getSessionUserIdOrNull: async () => 1,
}));

import { GET as list } from "@/app/api/communities/list/route";
import { GET as members } from "@/app/api/communities/[id]/members/route";
import { POST as react } from "@/app/api/communities/[id]/react/route";

const query = async (text, params) => (await state.db.query(text, params)).rows;
const get = (url) => new Request(`http://test${url}`);
let shown;
let hidden;
let post;

beforeAll(async () => {
  state.db = new PGlite();
  await state.db.exec(
    readFileSync("schema.sql", "utf8").replace(/CREATE EXTENSION IF NOT EXISTS\s+"?pgcrypto"?;/gi, ""),
  );
  await state.db.exec(readFileSync("migrations/20261207_communities_is_hidden.sql", "utf8"));
  await state.db.exec("INSERT INTO users(id,email) VALUES(1,'member@example.test')");
  [shown] = await query(
    "INSERT INTO communities(name,slug,category,community_type,created_by) VALUES('Shown','shown','Golf Travel','public',1) RETURNING id",
  );
  [hidden] = await query(
    "INSERT INTO communities(name,slug,category,community_type,created_by,is_hidden) VALUES('Hidden','hidden','Golf Photography','public',1,true) RETURNING id",
  );
  await query("INSERT INTO community_members(community_id,user_id,role) VALUES($1,1,'member'),($2,1,'member')", [
    shown.id,
    hidden.id,
  ]);
  [post] = await query(
    "INSERT INTO community_posts(community_id,user_id,body) VALUES($1,1,'x') RETURNING id",
    [hidden.id],
  );
}, 120000);

afterAll(() => state.db?.close());

test("the list shows only visible communities and only their categories", async () => {
  for (const filter of ["all", "my", "discover"]) {
    const body = await (await list(get(`/api/communities/list?filter=${filter}`))).json();
    expect(body.communities.map((c) => c.name)).not.toContain("Hidden");
    expect(body.categories).toEqual(["Golf Travel"]);
  }
});

test("hiding the last community of a category removes the category", async () => {
  await query("UPDATE communities SET is_hidden=true WHERE id=$1", [shown.id]);
  await query("UPDATE communities SET is_hidden=false WHERE id=$1", [hidden.id]);
  const body = await (await list(get("/api/communities/list?filter=all"))).json();
  expect(body.categories).toEqual(["Golf Photography"]);
  await query("UPDATE communities SET is_hidden=false WHERE id=$1", [shown.id]);
  await query("UPDATE communities SET is_hidden=true WHERE id=$1", [hidden.id]);
});

test("a hidden community's members and posts can't be reached by id", async () => {
  const hiddenMembers = await members(get("/x"), { params: { id: String(hidden.id) } });
  expect(hiddenMembers.status).toBe(404);
  const shownMembers = await members(get("/x"), { params: { id: String(shown.id) } });
  expect(shownMembers.status).toBe(200);

  const reaction = await react(
    new Request("http://test/x", {
      method: "POST",
      body: JSON.stringify({ postId: post.id, reactionType: "like" }),
    }),
    { params: { id: String(hidden.id) } },
  );
  expect(reaction.status).toBe(404);
});
