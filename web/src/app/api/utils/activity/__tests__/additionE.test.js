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
    readFileSync("schema.sql", "utf8").replace('CREATE EXTENSION IF NOT EXISTS "pgcrypto";', ""),
  );
  await state.db.exec(readFileSync("migrations/20261201_courses_is_hidden.sql", "utf8"));
  // Seed a multi-course club (Sunningdale Old + New sharing ENG-C00001) + another club
  await state.db.exec(`
    INSERT INTO courses(id, hl_course_id, hl_club_id, club_name, name, city, county, country) VALUES
      (101, 'ENG-00001', 'ENG-C00001', 'Sunningdale Golf Club', 'Old Course', 'Sunningdale', 'Berkshire', 'England'),
      (102, 'ENG-00002', 'ENG-C00001', 'Sunningdale Golf Club', 'New Course', 'Sunningdale', 'Berkshire', 'England'),
      (103, 'ENG-00003', 'ENG-C00002', 'Walton Heath Golf Club', 'Old Course', 'Tadworth', 'Surrey', 'England'),
      (104, 'ENG-00004', 'ENG-C00002', 'Walton Heath Golf Club', 'New Course', 'Tadworth', 'Surrey', 'England');
    INSERT INTO users(id, email, password, first_name, home_club_id, home_club_name) VALUES
      (1, 'u1@example.test', 'x', 'Alice', 101, 'Sunningdale Golf Club'),
      (2, 'u2@example.test', 'x', 'Bob', NULL, NULL);
    -- Legacy user 1 had BOTH courses of Sunningdale saved as separate memberships before migration!
    INSERT INTO user_club_memberships(user_id, club_id, club_name, membership_type, visibility) VALUES
      (1, 101, 'Sunningdale Golf Club, Old Course', 'home', 'public'),
      (1, 102, 'Sunningdale Golf Club, New Course', 'additional', 'public');
  `);
  // Apply Addition E migration!
  await state.db.exec(readFileSync("migrations/20261222_bulk_update_and_club_ids.sql", "utf8"));
  sql = (await import("@/app/api/utils/sql")).default;
}, 30000);

afterAll(() => state.db?.close());

test("Addition E: migration converts & deduplicates multi-course memberships into one hl_club_id row", async () => {
  const rows = await sql(
    `SELECT club_id, hl_club_id, club_name, membership_type FROM user_club_memberships WHERE user_id = 1`,
  );
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    hl_club_id: "ENG-C00001",
    club_name: "Sunningdale Golf Club",
    membership_type: "home",
  });

  const [u1] = await sql(`SELECT home_hl_club_id, home_club_name FROM users WHERE id = 1`);
  expect(u1).toMatchObject({
    home_hl_club_id: "ENG-C00001",
    home_club_name: "Sunningdale Golf Club",
  });
});

test("Addition E: club search returns ONE result per club, and memberships block duplicate hl_club_id", async () => {
  const clubSearch = await import("@/app/api/clubs/search/route");
  const searchJson = await (await clubSearch.GET(req("clubs/search?q=Sunningdale"))).json();
  expect(searchJson.clubs).toHaveLength(1);
  expect(searchJson.clubs[0]).toMatchObject({
    hl_club_id: "ENG-C00001",
    club_name: "Sunningdale Golf Club",
    course_count: 2,
  });

  const memberships = await import("@/app/api/user/memberships/route");
  state.viewer = 2;

  // Add Sunningdale (via Old Course id 101) as home club -> saves hl_club_id ENG-C00001
  const addHome = await memberships.POST(
    req("user/memberships", { clubId: 101, clubName: "Sunningdale Golf Club", membershipType: "home" }),
  );
  expect(addHome.status).toBe(200);
  const homeJson = await addHome.json();
  expect(homeJson.membership.hl_club_id).toBe("ENG-C00001");

  // Attempting to add Sunningdale's New Course (id 102, same hl_club_id ENG-C00001) as member club MUST fail 409!
  const dupAttempt = await memberships.POST(
    req("user/memberships", { clubId: 102, clubName: "Sunningdale Golf Club, New Course", membershipType: "additional" }),
  );
  expect(dupAttempt.status).toBe(409);

  // Adding a different club (Walton Heath ENG-C00002) succeeds
  const addWalton = await memberships.POST(
    req("user/memberships", { hlClubId: "ENG-C00002", membershipType: "additional" }),
  );
  expect(addWalton.status).toBe(200);
  expect((await addWalton.json()).membership).toMatchObject({
    hl_club_id: "ENG-C00002",
    club_name: "Walton Heath Golf Club",
  });

  // Attempting to add Walton Heath again by hlClubId fails 409
  const dupWalton = await memberships.POST(
    req("user/memberships", { hlClubId: "ENG-C00002", membershipType: "additional" }),
  );
  expect(dupWalton.status).toBe(409);
});
