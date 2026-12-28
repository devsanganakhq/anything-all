// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, test, expect, vi } from "vitest";

const state = vi.hoisted(() => ({ db: null, viewer: 1 }));

vi.mock("@/app/api/utils/getUserId", () => ({
  getSessionUserId: async () => state.viewer,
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
        return state.db.query(text, params).then((r) => r.rows).then(a, b);
      },
    };
  };
  return { default: sql };
});

const req = (url, body) =>
  new Request(`https://example.test/api/${url}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

beforeAll(async () => {
  state.db = new PGlite();
  await state.db.exec(
    readFileSync("schema.sql", "utf8").replace(
      'CREATE EXTENSION IF NOT EXISTS "pgcrypto";',
      "",
    ),
  );
  await state.db.exec(readFileSync("migrations/20261222_explore_browse_grids.sql", "utf8"));
  await state.db.exec(readFileSync("migrations/20261229_user_reports_and_explore.sql", "utf8"));
  await state.db.exec(`
    INSERT INTO users(id, email, password, first_name, last_name) VALUES
      (1, 'reporter@example.test', 'x', 'Alex', 'Reporter'),
      (2, 'target@example.test', 'x', 'Sam', 'Reported');
  `);
}, 30000);

afterAll(() => state.db?.close());

test("Report User profile: creates open report, blocks self-report, deduplicates open repeat, and sets explore defaults", async () => {
  const reportRoute = await import("@/app/api/social/profile/[userId]/report/route");

  // Cannot report self
  state.viewer = 1;
  const selfRes = await reportRoute.POST(
    req("social/profile/1/report", { reason: "spam" }),
    { params: { userId: "1" } },
  );
  expect(selfRes.status).toBe(400);

  // First report succeeds with 201
  const okRes = await reportRoute.POST(
    req("social/profile/2/report", { reason: "harassment", details: "Abusive messages" }),
    { params: { userId: "2" } },
  );
  expect(okRes.status).toBe(201);
  const okBody = await okRes.json();
  expect(okBody.reported).toBe(true);
  expect(okBody.duplicate).toBe(false);

  // Repeat open report deduplicates gracefully with 200
  const dupRes = await reportRoute.POST(
    req("social/profile/2/report", { reason: "harassment" }),
    { params: { userId: "2" } },
  );
  expect(dupRes.status).toBe(200);
  expect((await dupRes.json()).duplicate).toBe(true);

  // Migration sets ONLY 'country' visible by default in explore_browse_grids
  const grids = (await state.db.query(`SELECT grid_key, is_visible FROM explore_browse_grids ORDER BY display_order`)).rows;
  expect(grids.filter((g) => g.is_visible).map((g) => g.grid_key)).toEqual(["country"]);
});
