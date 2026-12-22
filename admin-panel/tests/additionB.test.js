import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { createAdminApp } from "../server/app.js";
import { createAdminSession } from "../server/security/session.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...p) => fs.readFileSync(path.resolve(root, ...p), "utf8");
const ORIGIN = "https://admin.heathlandlinks.test";

describe("Addition B: Country-scoped in-place Bulk Update with Green Fees & Backup", () => {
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
    await pg.exec(read("..", "web", "migrations", "20261017_activity.sql"));
    await pg.exec(read("..", "web", "migrations", "20261222_bulk_update_and_club_ids.sql"));
    await pg.exec(read("migrations", "20261130_admin_panel.sql"));

    app = createAdminApp({
      sql,
      encryptionKeyHex: crypto.randomBytes(32).toString("hex"),
      adminAppUrl: ORIGIN,
    });

    const [owner] = await sql(
      `INSERT INTO admin_accounts (email, full_name, role, status, password_hash, totp_secret_enc, totp_enabled)
       VALUES ('owner@bulku.test', 'Owner', 'owner', 'active', 'x', 'x', true) RETURNING id`,
    );
    const { rawToken } = await createAdminSession(sql, { adminId: owner.id, twoFactorVerified: true });
    ownerCookie = `hl_admin_session=${rawToken}`;
  }, 90000);

  afterAll(() => pg?.close());

  it("updates 10 rows in place with green fees, keeps blank cells, rejects missing rows, takes backup, and preserves reviews/photos/rounds", async () => {
    const [golfer] = await sql(
      `INSERT INTO users(email, password, first_name) VALUES('golfer@bulku.test','x','Cam') RETURNING id`,
    );

    const courseIds = [];
    for (let i = 1; i <= 10; i++) {
      const hlCourseId = `ENG-${String(i).padStart(5, "0")}`;
      const hlClubId = `ENG-C${String(i).padStart(5, "0")}`;
      const [c] = await sql(
        `INSERT INTO courses(hl_course_id, hl_club_id, club_name, name, city, country, par, holes, description)
         VALUES($1, $2, $3, $4, $5, 'England', 70, 18, $6) RETURNING id`,
        [hlCourseId, hlClubId, `Club ${i}`, `Course ${i}`, `Town ${i}`, `Old desc ${i}`],
      );
      courseIds.push(c.id);
    }
    // Also insert a Scotland course to verify country isolation
    await sql(
      `INSERT INTO courses(hl_course_id, hl_club_id, club_name, name, country)
       VALUES('SCO-00001', 'SCO-C00001', 'Royal Dornoch', 'Championship', 'Scotland')`,
    );

    // Attach review, photo, and round to course #1 — MUST survive update untouched!
    await sql(
      `INSERT INTO course_reviews(user_id, course_id, date_played, rating, review_text)
       VALUES($1, $2, '2026-03-01', 5, 'Unforgettable')`,
      [golfer.id, courseIds[0]],
    );
    await sql(
      `INSERT INTO course_photos(course_id, user_id, image_url, moderation_status)
       VALUES($1, $2, 'https://cdn.test/keep-me.jpg', 'approved')`,
      [courseIds[0], golfer.id],
    );
    await sql(
      `INSERT INTO course_rounds(user_id, course_id, date_played)
       VALUES($1, $2, '2026-03-01')`,
      [golfer.id, courseIds[0]],
    );

    // 1. Unmatched row + cross-country row MUST be rejected & never inserted
    const badCsv = [
      "hl_course_id,hl_club_id,par,min_18h_green_fee",
      "ENG-00001,ENG-C00001,71,250",
      "ENG-99999,ENG-C99999,72,100",
      "SCO-00001,SCO-C00001,70,200",
    ].join("\n");
    const badVal = await call("/api/courses/bulk-update/validate", {
      method: "POST",
      body: { country: "England", filename: "bad.csv", csv: badCsv },
    });
    expect(badVal.status).toBe(422);
    expect(badVal.data.ok).toBe(false);
    expect(badVal.data.summary.notFound).toBe(2); // ENG-99999 + SCO-00001 not in England!
    expect(badVal.data.summary.toUpdate).toBe(1);

    // 2. Valid 10-row England update: empty description cell MUST keep old description; green fees update!
    const lines = [
      "hl_course_id,hl_club_id,par,description,green_fee_currency,green_fee_year,min_18h_green_fee,max_18h_green_fee,fee_notes",
    ];
    for (let i = 1; i <= 10; i++) {
      lines.push(
        `ENG-${String(i).padStart(5, "0")},ENG-C${String(i).padStart(5, "0")},72,,GBP,2026,${120 + i * 10},${200 + i * 10},Peak summer rate`,
      );
    }
    const goodCsv = lines.join("\n");

    const preview = await call("/api/courses/bulk-update/validate", {
      method: "POST",
      body: { country: "England", filename: "england-10.csv", csv: goodCsv },
    });
    expect(preview.status).toBe(200);
    expect(preview.data.ok).toBe(true);
    expect(preview.data.summary).toMatchObject({
      totalRows: 10,
      toUpdate: 10,
      notFound: 0,
      errorRows: 0,
    });
    // Description was empty, so it must NOT appear in changes!
    expect(preview.data.rows[0].changes.some((c) => c.field === "description")).toBe(false);
    expect(preview.data.rows[0].changes.some((c) => c.field === "min_18h_green_fee")).toBe(true);

    const commit = await call("/api/courses/bulk-update/commit", {
      method: "POST",
      body: { country: "England", filename: "england-10.csv", csv: goodCsv },
    });
    expect(commit.status).toBe(200);
    expect(commit.data.ok).toBe(true);
    expect(commit.data.updatedCount).toBe(10);
    expect(commit.data.backupId).toBeGreaterThan(0);

    // Verify course #1 updated in place with same internal id, old description kept, new green fee saved
    const [c1] = await sql(`SELECT * FROM courses WHERE id = $1`, [courseIds[0]]);
    expect(c1.description).toBe("Old desc 1");
    expect(c1.par).toBe(72);
    expect(c1.green_fee_currency).toBe("GBP");
    expect(Number(c1.min_18h_green_fee)).toBe(130);
    expect(Number(c1.max_18h_green_fee)).toBe(210);

    // Reviews, photos, rounds on course #1 MUST remain intact!
    expect(await sql(`SELECT id FROM course_reviews WHERE course_id = $1`, [courseIds[0]])).toHaveLength(1);
    expect(await sql(`SELECT id FROM course_photos WHERE course_id = $1`, [courseIds[0]])).toHaveLength(1);
    expect(await sql(`SELECT id FROM course_rounds WHERE course_id = $1`, [courseIds[0]])).toHaveLength(1);

    // Backup snapshot stored all 10 pre-update rows
    const [backup] = await sql(`SELECT row_count, country FROM course_bulk_update_backups WHERE id = $1`, [
      commit.data.backupId,
    ]);
    expect(backup).toMatchObject({ row_count: 10, country: "England" });
  });
});
