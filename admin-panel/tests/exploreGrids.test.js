import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { createAdminApp } from "../server/app.js";
import { createAdminSession } from "../server/security/session.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...p) => fs.readFileSync(path.resolve(root, ...p), "utf8");
const ORIGIN = "https://admin.heathlandlinks.test";

describe("Admin Panel: Explore Browse Grids controls", () => {
  let pg, sql, app, ownerCookie;

  const call = async (urlPath, { method = "GET", body } = {}) => {
    const res = await app.request(`${ORIGIN}${urlPath}`, {
      method,
      headers: {
        Cookie: ownerCookie,
        ...(method === "GET"
          ? {}
          : {
              "X-Admin-Requested-With": "1",
              Origin: ORIGIN,
              "Content-Type": "application/json",
            }),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  };

  beforeAll(async () => {
    pg = new PGlite();
    sql = async (text, params = []) => (await pg.query(text, params)).rows;
    sql.transaction = (fn) =>
      pg.transaction((client) =>
        fn(async (text, params = []) => (await client.query(text, params)).rows),
      );
    await pg.exec(
      read("..", "web", "schema.sql").replace(/CREATE EXTENSION IF NOT EXISTS\s+"?pgcrypto"?;/gi, ""),
    );
    await pg.exec(read("..", "web", "migrations", "20261201_courses_is_hidden.sql"));
    await pg.exec(read("..", "web", "migrations", "20261222_bulk_update_and_club_ids.sql"));
    await pg.exec(read("..", "web", "migrations", "20261222_explore_browse_grids.sql"));
    await pg.exec(read("migrations", "20261130_admin_panel.sql"));

    app = createAdminApp({
      sql,
      encryptionKeyHex: crypto.randomBytes(32).toString("hex"),
      adminAppUrl: ORIGIN,
    });

    const [owner] = await sql(
      `INSERT INTO admin_accounts (email, full_name, role, status, password_hash, totp_secret_enc, totp_enabled)
       VALUES ('owner@explore.test', 'Owner', 'owner', 'active', 'x', 'x', true) RETURNING id`,
    );
    const { rawToken } = await createAdminSession(sql, { adminId: owner.id, twoFactorVerified: true });
    ownerCookie = `hl_admin_session=${rawToken}`;

    await sql(
      `INSERT INTO courses (hl_course_id, hl_club_id, club_name, name, county, country, course_type, holes, is_hidden) VALUES
        ('ENG-00001', 'ENG-C00001', 'Sunningdale Golf Club', 'Old Course', 'Berkshire', 'England', 'Heathland', 18, false),
        ('ENG-00002', 'ENG-C00001', 'Sunningdale Golf Club', 'New Course', 'Berkshire', 'England', 'Heathland', 18, false),
        ('SCO-00001', 'SCO-C00001', 'North Berwick', 'West Links', 'East Lothian', 'Scotland', 'Links', 18, false)`,
    );
  }, 60000);

  afterAll(() => pg?.close());

  test("lists all 6 browse grids with live previews, hides/unhides, edits headings, reorders, and logs audit events", async () => {
    const listRes = await call("/api/explore-grids");
    expect(listRes.status).toBe(200);
    const { grids } = listRes.data;
    expect(grids).toHaveLength(6);
    expect(grids[0].grid_key).toBe("country");
    expect(grids[0].tileCount).toBe(2);
    expect(grids[0].courseCount).toBe(3);

    // Hide course_type
    const hideRes = await call("/api/explore-grids/course_type", {
      method: "PATCH",
      body: { is_visible: false },
    });
    expect(hideRes.status).toBe(200);
    expect(hideRes.data.grid.is_visible).toBe(false);

    // Unhide + rename course_type
    const showRes = await call("/api/explore-grids/course_type", {
      method: "PATCH",
      body: {
        is_visible: true,
        label: "COURSE STYLES",
        subtitle: "Links, Heathland & more",
      },
    });
    expect(showRes.status).toBe(200);
    expect(showRes.data.grid.is_visible).toBe(true);
    expect(showRes.data.grid.label).toBe("COURSE STYLES");

    // Reorder: put course_type first
    const reorderRes = await call("/api/explore-grids/reorder", {
      method: "PUT",
      body: {
        order: ["course_type", "country", "region", "green_fee", "holes_format", "continent"],
      },
    });
    expect(reorderRes.status).toBe(200);
    expect(reorderRes.data.grids.map((g) => g.grid_key)).toEqual([
      "course_type",
      "country",
      "region",
      "green_fee",
      "holes_format",
      "continent",
    ]);

    // Audit log recorded all changes
    const logs = await sql(
      `SELECT action FROM admin_audit_log WHERE target_type = 'explore_browse_grids' ORDER BY id ASC`,
    );
    expect(logs.map((l) => l.action)).toEqual([
      "explore_grid_hidden",
      "explore_grid_shown",
      "explore_grids_reordered",
    ]);
  });
});
