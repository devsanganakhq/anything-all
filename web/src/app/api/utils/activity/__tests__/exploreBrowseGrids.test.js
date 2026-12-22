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

const req = (url) => new Request(`https://example.test/api/${url}`);

beforeAll(async () => {
  state.db = new PGlite();
  await state.db.exec(
    readFileSync("schema.sql", "utf8").replace(
      'CREATE EXTENSION IF NOT EXISTS "pgcrypto";',
      "",
    ),
  );
  await state.db.exec(readFileSync("migrations/20261201_courses_is_hidden.sql", "utf8"));
  await state.db.exec(readFileSync("migrations/20261222_bulk_update_and_club_ids.sql", "utf8"));
  await state.db.exec(readFileSync("migrations/20261222_explore_browse_grids.sql", "utf8"));

  await state.db.exec(`
    INSERT INTO courses (id, hl_course_id, hl_club_id, club_name, name, county, country, course_type, holes, min_18h_green_fee, is_hidden) VALUES
      (1, 'ENG-00001', 'ENG-C00001', 'Sunningdale Golf Club', 'Old Course', 'Berkshire', 'England', 'Heathland', 18, 325, false),
      (2, 'ENG-00002', 'ENG-C00001', 'Sunningdale Golf Club', 'New Course', 'Berkshire', 'England', 'Heathland', 18, 325, false),
      (3, 'SCO-00001', 'SCO-C00001', 'North Berwick Golf Club', 'West Links', 'East Lothian', 'Scotland', 'Links', 18, 220, false),
      (4, 'ENG-00003', 'ENG-C00002', 'Royal Worlington', 'Royal Worlington', 'Suffolk', 'England', 'Heathland', 9, 65, false),
      (5, 'ESP-00001', 'ESP-C00001', 'Valderrama', 'Valderrama', 'Andalusia', 'Spain', 'Parkland', 18, 400, false),
      (6, 'ENG-00004', 'ENG-C00003', 'Hidden Course', 'Hidden Course', 'Surrey', 'England', 'Links', 18, 50, true);
  `);
}, 30000);

afterAll(() => state.db?.close());

test("Explore Browse Grids: returns all visible grids with live counts and respects hide/unhide + ordering", async () => {
  const gridsRoute = await import("@/app/api/explore/browse-grids/route");
  const listRoute = await import("@/app/api/courses/list/route");

  const res1 = await gridsRoute.GET();
  expect(res1.status).toBe(200);
  const { grids } = await res1.json();
  expect(grids.map((g) => g.key)).toEqual([
    "country",
    "course_type",
    "region",
    "green_fee",
    "holes_format",
    "continent",
  ]);

  // Verify live counts exclude hidden courses
  const courseTypeGrid = grids.find((g) => g.key === "course_type");
  expect(courseTypeGrid.items.find((i) => i.title === "Heathland")?.course_count).toBe(3);
  expect(courseTypeGrid.items.find((i) => i.title === "Links")?.course_count).toBe(1);

  const formatGrid = grids.find((g) => g.key === "holes_format");
  expect(formatGrid.items.find((i) => i.filterValue === "9-hole")?.course_count).toBe(1);
  expect(formatGrid.items.find((i) => i.filterValue === "multi-course")?.course_count).toBe(2);

  // Verify /api/courses/list filters work for each browse grid type
  const linksList = await (await listRoute.GET(req("courses/list?type=Links&paginated=true"))).json();
  expect(linksList.courses.map((c) => c.id)).toEqual([3]);

  const countyList = await (await listRoute.GET(req("courses/list?county=Berkshire&paginated=true"))).json();
  expect(countyList.courses.map((c) => c.id).sort()).toEqual([1, 2]);

  const feeList = await (await listRoute.GET(req("courses/list?feeBand=under-75&paginated=true"))).json();
  expect(feeList.courses.map((c) => c.id)).toEqual([4]);

  const multiList = await (await listRoute.GET(req("courses/list?format=multi-course&paginated=true"))).json();
  expect(multiList.courses.map((c) => c.id).sort()).toEqual([1, 2]);

  const europeList = await (await listRoute.GET(req("courses/list?continent=europe&paginated=true"))).json();
  expect(europeList.courses.map((c) => c.id)).toEqual([5]);

  // Simulate Admin hiding green_fee & continent, and moving course_type above country
  await state.db.exec(`
    UPDATE explore_browse_grids SET is_visible = false WHERE grid_key IN ('green_fee', 'continent');
    UPDATE explore_browse_grids SET display_order = 1 WHERE grid_key = 'course_type';
    UPDATE explore_browse_grids SET display_order = 2 WHERE grid_key = 'country';
  `);

  const res2 = await gridsRoute.GET();
  const after = await res2.json();
  expect(after.grids.map((g) => g.key)).toEqual(["course_type", "country", "region", "holes_format"]);
});
