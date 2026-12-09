import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import * as XLSX from "xlsx";
import { createAdminApp } from "../server/app.js";
import { hashPassword } from "../server/security/crypto.js";
import { hotpAtStep, currentTimeStep } from "../server/security/totp.js";
import { REPORT_NOTIFICATION_TEMPLATES } from "../server/utils/notifications.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const webSchemaPath = path.resolve(rootDir, "..", "web", "schema.sql");
const adminMigrationPath = path.join(rootDir, "migrations", "20261130_admin_panel.sql");

function createPgliteAdapter(pg) {
  async function sql(text, params = []) {
    const res = await pg.query(text, params);
    return res.rows;
  }
  sql.exec = async (rawSql) => {
    await pg.exec(rawSql);
  };
  sql.transaction = async (fn) => {
    return pg.transaction(async (txClient) => {
      const tx = async (text, params = []) => {
        const res = await txClient.query(text, params);
        return res.rows;
      };
      return fn(tx);
    });
  };
  sql.close = async () => {
    await pg.close();
  };
  return sql;
}

function extractSessionCookie(res) {
  const raw = res.headers.get("set-cookie") || "";
  const match = raw.match(/hl_admin_session=([^;]+)/);
  return match ? `hl_admin_session=${match[1]}` : "";
}

describe("Heathland Links Standalone Admin Panel — Security, Penetration & Workflow Suite", () => {
  let pg;
  let sql;
  let app;
  const encryptionKeyHex = crypto.randomBytes(32).toString("hex");
  const ORIGIN = "https://admin.heathlandlinks.test";

  const OWNER_EMAIL = "owner@heathlandlinks.com";
  const OWNER_PASS = "OwnerStrong!2026";
  let ownerCookie = "";
  let ownerTotpSecret = "";
  let ownerId = "";

  const EDITOR_EMAIL = "editor@heathlandlinks.com";
  const EDITOR_PASS = "EditorStrong!2026";
  let editorCookie = "";
  let editorId = "";

  let testUserId;
  let testCourseId;

  async function req(urlPath, { method = "GET", body, cookie = "", headers = {} } = {}) {
    const h = { ...headers };
    if (cookie) h["Cookie"] = cookie;
    if (!["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase()) && !("X-Admin-Requested-With" in h)) {
      h["X-Admin-Requested-With"] = "1";
    }
    if (!("Origin" in h) && !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase())) {
      h["Origin"] = ORIGIN;
    }
    let payload;
    if (body !== undefined) {
      if (body instanceof FormData) {
        payload = body;
      } else {
        h["Content-Type"] = "application/json";
        payload = JSON.stringify(body);
      }
    }
    const res = await app.request(`${ORIGIN}${urlPath}`, { method, headers: h, body: payload });
    const ct = res.headers.get("content-type") || "";
    const data = ct.includes("application/json") ? await res.json().catch(() => null) : await res.text();
    return { res, status: res.status, data };
  }

  const sentPushes = [];

  beforeAll(async () => {
    pg = new PGlite();
    sql = createPgliteAdapter(pg);

    // Load exact existing web/schema.sql (PG 13+ / PGlite has built-in gen_random_uuid() without pgcrypto) + our additive admin panel migration
    const baseSchema = fs
      .readFileSync(webSchemaPath, "utf8")
      .replace(/CREATE EXTENSION IF NOT EXISTS\s+"?pgcrypto"?;/gi, "");
    await sql.exec(baseSchema);
    const migrationSql = fs.readFileSync(adminMigrationPath, "utf8");
    await sql.exec(migrationSql);
    // The two push tables, exactly as the app server's activity migration creates them.
    const activitySql = fs.readFileSync(
      path.resolve(rootDir, "..", "web", "migrations", "20261017_activity.sql"),
      "utf8",
    );
    for (const table of ["device_push_tokens", "push_outbox", "course_rounds"]) {
      await sql.exec(activitySql.match(new RegExp(`CREATE TABLE IF NOT EXISTS ${table} \\([\\s\\S]*?\\n\\);`))[0]);
    }

    app = createAdminApp({
      sendPush: async (messages) => {
        sentPushes.push(...messages);
        return messages.map((_, i) => ({ status: "ok", id: `ticket-${sentPushes.length}-${i}` }));
      },
      sql,
      encryptionKeyHex,
      adminAppUrl: ORIGIN,
      secureCookie: true,
    });

    // Seed initial Owner (mirroring scripts/bootstrap-owner.mjs)
    const ownerHash = await hashPassword(OWNER_PASS);
    const [owner] = await sql(
      `INSERT INTO admin_accounts (email, full_name, role, status, password_hash, totp_enabled)
       VALUES ($1, 'Founding Owner', 'owner', 'active', $2, false)
       RETURNING id`,
      [OWNER_EMAIL, ownerHash],
    );
    ownerId = owner.id;

    // Seed sample app user + auth_users + course for workflow tests
    await sql(
      `INSERT INTO auth_users (name, email, "emailVerified") VALUES ('Test Golfer', 'golfer@example.com', NULL)`,
    );
    const [u] = await sql(
      `INSERT INTO users (email, first_name, last_name) VALUES ('golfer@example.com', 'Test', 'Golfer') RETURNING id`,
    );
    testUserId = u.id;

    const [course] = await sql(
      `INSERT INTO courses (club_name, name, display_name, city, county, country, latitude, longitude, course_type, holes, par, website)
       VALUES ('Royal Portrush Golf Club', 'Dunluce', 'Royal Portrush Golf Club — Dunluce — Portrush, Northern Ireland', 'Portrush', 'County Antrim', 'Northern Ireland', 55.1997, -6.6347, 'links', 18, 72, 'https://royalportrushgolfclub.com')
       RETURNING id`,
      [],
    );
    testCourseId = course.id;
  }, 30000);

  afterAll(async () => {
    if (sql) await sql.close();
  });

  // ── 1. UNAUTHENTICATED & FORGED SESSION TESTS ──────────────────────────────
  it("blocks unauthenticated and forged-cookie requests on all protected endpoints with 401", async () => {
    const endpoints = [
      "/api/counts",
      "/api/courses",
      "/api/lists",
      "/api/moderation",
      "/api/reports",
      "/api/users",
      "/api/club-claims",
      "/api/admins",
      "/api/audit-log",
    ];
    for (const ep of endpoints) {
      const r1 = await req(ep);
      expect(r1.status).toBe(401);
      const r2 = await req(ep, { cookie: "hl_admin_session=forged-random-token-123" });
      expect(r2.status).toBe(401);
    }

    // Security headers present
    const health = await req("/api/health");
    expect(health.status).toBe(200);
    expect(health.res.headers.get("x-frame-options")).toBe("DENY");
    expect(health.res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(health.res.headers.get("cache-control")).toContain("no-store");
  });

  // ── 2. CSRF PROTECTION ─────────────────────────────────────────────────────
  it("rejects mutating requests with mismatched Origin or missing X-Admin-Requested-With header", async () => {
    const badOrigin = await req("/api/auth/login", {
      method: "POST",
      body: { email: OWNER_EMAIL, password: OWNER_PASS },
      headers: { Origin: "https://evil.example.com", "X-Admin-Requested-With": "1" },
    });
    expect(badOrigin.status).toBe(403);
    expect(badOrigin.data.error).toBe("CSRF_REJECTED");

    const missingHeader = await req("/api/auth/login", {
      method: "POST",
      body: { email: OWNER_EMAIL, password: OWNER_PASS },
      headers: { Origin: ORIGIN, "X-Admin-Requested-With": "" },
    });
    expect(missingHeader.status).toBe(403);
    expect(missingHeader.data.error).toBe("CSRF_REJECTED");
  });

  // ── 3. WRONG PASSWORDS + BRUTE-FORCE LOCKOUT ───────────────────────────────
  it("rejects wrong passwords and locks account with 429 after 5 failed attempts", async () => {
    for (let i = 0; i < 4; i++) {
      const bad = await req("/api/auth/login", {
        method: "POST",
        body: { email: OWNER_EMAIL, password: "WrongPassword!999" },
      });
      expect(bad.status).toBe(401);
    }
    const fifth = await req("/api/auth/login", {
      method: "POST",
      body: { email: OWNER_EMAIL, password: "WrongPassword!999" },
    });
    expect(fifth.status).toBe(429);
    expect(fifth.data.error).toBe("ACCOUNT_LOCKED");

    // Clear lock in DB for remaining test flow
    await sql(`UPDATE admin_accounts SET failed_password_attempts = 0, locked_until = NULL WHERE id = $1`, [
      ownerId,
    ]);
  });

  // ── 4. MANDATORY 2FA SKIP BYPASS, REPLAY PROTECTION & SESSION ROTATION ─────
  it("enforces mandatory 2FA, blocks pre-2FA access, blocks TOTP replay, and rotates session cookie", async () => {
    // Password step issues pre-2FA cookie only
    const loginRes = await req("/api/auth/login", {
      method: "POST",
      body: { email: OWNER_EMAIL, password: OWNER_PASS },
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.data.requiresTotpSetup).toBe(true);
    const pre2faCookie = extractSessionCookie(loginRes.res);
    expect(pre2faCookie).toContain("hl_admin_session=");

    // Attempting to bypass 2FA and call a business endpoint MUST fail with 403 TWO_FACTOR_REQUIRED
    const bypass = await req("/api/courses", { cookie: pre2faCookie });
    expect(bypass.status).toBe(403);
    expect(bypass.data.error).toBe("TWO_FACTOR_REQUIRED");

    // Enroll TOTP
    const setupRes = await req("/api/auth/totp/setup", { method: "POST", cookie: pre2faCookie });
    expect(setupRes.status).toBe(200);
    expect(setupRes.data.secret).toBeTruthy();
    expect(setupRes.data.qrDataUrl).toContain("data:image/png;base64,");
    ownerTotpSecret = setupRes.data.secret;

    // Verify valid 6-digit TOTP
    const code = hotpAtStep(ownerTotpSecret, currentTimeStep());
    const verifyRes = await req("/api/auth/totp/verify", {
      method: "POST",
      cookie: pre2faCookie,
      body: { code },
    });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.data.twoFactorVerified).toBe(true);
    ownerCookie = extractSessionCookie(verifyRes.res);
    expect(ownerCookie).toBeTruthy();
    expect(ownerCookie).not.toBe(pre2faCookie); // Session fixation rotation verified!

    // Old pre-2FA cookie must be revoked (401)
    const oldCookieAttempt = await req("/api/courses", { cookie: pre2faCookie });
    expect(oldCookieAttempt.status).toBe(401);

    // Reusing the SAME TOTP code on a new login MUST fail with 401 TOTP_CODE_REUSED
    const login2 = await req("/api/auth/login", {
      method: "POST",
      body: { email: OWNER_EMAIL, password: OWNER_PASS },
    });
    const pre2 = extractSessionCookie(login2.res);
    const replay = await req("/api/auth/totp/verify", {
      method: "POST",
      cookie: pre2,
      body: { code },
    });
    expect(replay.status).toBe(401);
    expect(replay.data.error).toBe("TOTP_CODE_REUSED");

    // Zero secret leakage on /api/auth/me
    const me = await req("/api/auth/me", { cookie: ownerCookie });
    expect(me.status).toBe(200);
    expect(JSON.stringify(me.data)).not.toContain("password_hash");
    expect(JSON.stringify(me.data)).not.toContain("totp_secret_enc");
  });

  // ── 5. INVITE-ONLY ONBOARDING, SINGLE-USE, REVOCATION & RBAC ───────────────
  it("enforces invite-only onboarding, single-use/revoked invite blocking, and Owner vs Editor RBAC", async () => {
    // Owner creates an invite for Editor
    const invRes = await req("/api/admins/invites", {
      method: "POST",
      cookie: ownerCookie,
      body: { email: EDITOR_EMAIL, fullName: "Ops Editor", role: "editor" },
    });
    expect(invRes.status).toBe(201);
    const token = invRes.data.inviteUrl.split("/invite/")[1];
    expect(token).toBeTruthy();

    // Accept invite
    const accRes = await req("/api/auth/accept-invite", {
      method: "POST",
      body: { token, fullName: "Ops Editor", password: EDITOR_PASS },
    });
    expect(accRes.status).toBe(201);
    expect(accRes.data.requiresTotpSetup).toBe(true);
    editorId = accRes.data.admin.id;
    const editorPre = extractSessionCookie(accRes.res);

    // Reusing the same invite link MUST fail with 410
    const reuseInv = await req("/api/auth/accept-invite", {
      method: "POST",
      body: { token, fullName: "Attacker", password: EDITOR_PASS },
    });
    expect(reuseInv.status).toBe(410);

    // Revoked invite cannot be used
    const inv2 = await req("/api/admins/invites", {
      method: "POST",
      cookie: ownerCookie,
      body: { email: "revoked@heathlandlinks.com", role: "editor" },
    });
    const revToken = inv2.data.inviteUrl.split("/invite/")[1];
    const delInv = await req(`/api/admins/invites/${inv2.data.invite.id}`, {
      method: "DELETE",
      cookie: ownerCookie,
    });
    expect(delInv.status).toBe(200);
    const useRevoked = await req(`/api/auth/invite-info?token=${revToken}`);
    expect(useRevoked.status).toBe(410);

    // Editor completes mandatory 2FA
    const edSetup = await req("/api/auth/totp/setup", { method: "POST", cookie: editorPre });
    const edCode = hotpAtStep(edSetup.data.secret, currentTimeStep());
    const edVerify = await req("/api/auth/totp/verify", {
      method: "POST",
      cookie: editorPre,
      body: { code: edCode },
    });
    expect(edVerify.status).toBe(200);
    editorCookie = extractSessionCookie(edVerify.res);

    // Editor MUST receive 403 OWNER_REQUIRED on all Owner-only endpoints
    const ownerOnlyCalls = [
      req("/api/admins", { cookie: editorCookie }),
      req("/api/admins/invites", {
        method: "POST",
        cookie: editorCookie,
        body: { email: "x@y.com", role: "owner" },
      }),
      req(`/api/users/${testUserId}`, {
        method: "DELETE",
        cookie: editorCookie,
        body: { confirmEmail: "golfer@example.com" },
      }),
      req(`/api/courses/${testCourseId}`, { method: "DELETE", cookie: editorCookie }),
      req("/api/audit-log/export", { cookie: editorCookie }),
    ];
    for (const res of await Promise.all(ownerOnlyCalls)) {
      expect(res.status).toBe(403);
      expect(res.data.error).toBe("OWNER_REQUIRED");
    }

    // Owner cannot self-demote or disable self / last active Owner
    const selfDemote = await req(`/api/admins/${ownerId}/role`, {
      method: "PATCH",
      cookie: ownerCookie,
      body: { role: "editor" },
    });
    expect(selfDemote.status).toBe(400);
    expect(selfDemote.data.error).toBe("SELF_ACTION_FORBIDDEN");
    const selfDisable = await req(`/api/admins/${ownerId}/status`, {
      method: "PATCH",
      cookie: ownerCookie,
      body: { status: "disabled" },
    });
    expect(selfDisable.status).toBe(400);
    expect(selfDisable.data.error).toBe("SELF_ACTION_FORBIDDEN");
  });

  // ── 6. COURSES, FORMATTING & STRICT BULK UPLOAD (CSV + XLSX) ───────────────
  it("enforces strict Club Name — Course Name — Location naming and atomic CSV/XLSX bulk upload validation", async () => {
    const listRes = await req("/api/courses", { cookie: editorCookie });
    expect(listRes.status).toBe(200);
    expect(listRes.data.courses[0].formatted_label).toBe(
      "Royal Portrush Golf Club — Dunluce — Portrush, County Antrim, Northern Ireland",
    );

    // Course details + official photo upload & delete (regression check for uploaded_at & nullable user_id)
    const detailRes = await req(`/api/courses/${testCourseId}`, { cookie: editorCookie });
    expect(detailRes.status).toBe(200);
    expect(Array.isArray(detailRes.data.photos)).toBe(true);

    const addPhoto = await req(`/api/courses/${testCourseId}/photos`, {
      method: "POST",
      cookie: editorCookie,
      body: { image_url: "https://example.com/rcd-9th.jpg", caption: "9th hole" },
    });
    expect(addPhoto.status).toBe(201);
    const delPhoto = await req(`/api/courses/${testCourseId}/photos/${addPhoto.data.photo.id}`, {
      method: "DELETE",
      cookie: editorCookie,
    });
    expect(delPhoto.status).toBe(200);

    // Hide & Unhide course
    const hideRes = await req(`/api/courses/${testCourseId}/visibility`, {
      method: "PATCH",
      cookie: editorCookie,
      body: { is_hidden: true, reason: "Seasonal maintenance" },
    });
    expect(hideRes.status).toBe(200);
    const unhideRes = await req(`/api/courses/${testCourseId}/visibility`, {
      method: "PATCH",
      cookie: editorCookie,
      body: { is_hidden: false, reason: "Reopened" },
    });
    expect(unhideRes.status).toBe(200);

    // Malformed CSV: unknown column, empty row, duplicate row, DB duplicate, (0,0) coords, formula injection -> 422 & 0 rows added
    const [{ count: countBefore }] = await sql(`SELECT COUNT(*)::int AS count FROM courses`);

    const badUnknownCol = await req("/api/courses/import/commit", {
      method: "POST",
      cookie: editorCookie,
      body: {
        filename: "bad-cols.csv",
        csv: "club_name,course_name,country,latitude,longitude,injected_col\nTest,Course,Scotland,56.3,-2.8,oops",
      },
    });
    expect(badUnknownCol.status).toBe(422);

    const badRowsCsv = [
      "club_name,course_name,city,county,country,latitude,longitude,course_type,holes,par",
      "Royal Portrush Golf Club,Dunluce,Portrush,Antrim,Northern Ireland,55.1997,-6.6347,links,18,72", // DB duplicate
      ",,,,Scotland,56.0,-2.0,links,18,72", // missing required
      "=CMD|' /C calc'!A0,Bad Formula,Fife,,Scotland,56.34,-2.8,links,18,72", // formula injection
      "Null Island Club,Null Course,Ocean,,Atlantic,0,0,links,18,72", // (0,0) invalid coord
      "Duplicate Club,Dup Course,Dornoch,,Scotland,57.88,-4.02,links,18,72",
      "Duplicate Club,Dup Course,Dornoch,,Scotland,57.88,-4.02,links,18,72", // in-file duplicate
    ].join("\n");

    const badCommit = await req("/api/courses/import/commit", {
      method: "POST",
      cookie: editorCookie,
      body: { filename: "bad-rows.csv", csv: badRowsCsv },
    });
    expect(badCommit.status).toBe(422);
    const [{ count: countAfterBad }] = await sql(`SELECT COUNT(*)::int AS count FROM courses`);
    expect(countAfterBad).toBe(countBefore); // Strictly ZERO partial writes!

    // Valid XLSX bulk upload -> atomic insert
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ["club_name", "course_name", "city", "county", "country", "latitude", "longitude", "course_type", "holes", "par"],
      ["Royal Dornoch Golf Club", "Championship", "Dornoch", "Sutherland", "Scotland", 57.8814, -4.0226, "links", 18, 70],
      ["Sunningdale Golf Club", "Old Course", "Sunningdale", "Berkshire", "England", 51.3895, -0.6311, "heathland", 18, 70],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, "Courses");
    const xlsxBuf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

    const goodCommit = await req("/api/courses/import/commit", {
      method: "POST",
      cookie: editorCookie,
      body: { filename: "new-courses.xlsx", fileBase64: xlsxBuf.toString("base64") },
    });
    expect(goodCommit.status).toBe(201);
    expect(goodCommit.data.importedCount).toBe(2);

    // Blank coordinates import without a pin; a same-named club in another town is not a duplicate.
    const noPin = await req("/api/courses/import/validate", {
      method: "POST",
      cookie: editorCookie,
      body: {
        filename: "no-pin.csv",
        csv: [
          "club_name,course_name,city,country,latitude,longitude",
          "Royal Dornoch Golf Club,Championship,Elsewhere,Scotland,,",
          "Royal Dornoch Golf Club,Championship,Dornoch,Scotland,,",
          "Half Pin Club,Main,Town,Scotland,56.1,",
        ].join("\n"),
      },
    });
    expect(noPin.data.rows.map((r) => r.valid)).toEqual([true, false, false]);
    expect(noPin.data.summary.noMapLocationRows).toBe(1);

    // Reports are paged and say how many there are in all.
    const paged = await req("/api/reports?status=all&limit=1", { cookie: editorCookie });
    expect(paged.status).toBe(200);
    expect(paged.data).toMatchObject({ page: 1, limit: 1 });
    expect(typeof paged.data.total).toBe("number");
  });

  // ── 7. LISTS, MODERATION QUEUE & CLUB CLAIMS ───────────────────────────────
  it("supports Lists reorder, Moderation remove/dismiss, and Club Claims approve/reject", async () => {
    // Lists
    const coursesRes = await req("/api/courses", { cookie: editorCookie });
    const ids = coursesRes.data.courses.slice(0, 2).map((c) => c.id);
    const listCreate = await req("/api/lists", {
      method: "POST",
      cookie: editorCookie,
      body: { title: "GB&I Classics", description: "Top classic links & heathland", courseIds: ids },
    });
    expect(listCreate.status).toBe(201);
    const listUpdate = await req(`/api/lists/${listCreate.data.list.id}`, {
      method: "PUT",
      cookie: editorCookie,
      body: { title: "GB&I Classics Updated", description: "Reordered", course_ids: ids.slice().reverse() },
    });
    expect(listUpdate.status).toBe(200);
    expect(listUpdate.data.course_ids).toEqual(ids.slice().reverse());

    // Moderation Queue: reported feed post & review
    const [fp] = await sql(
      `INSERT INTO feed_posts (author_id, post_type, caption) VALUES ($1, 'round', 'Spam link') RETURNING id`,
      [testUserId],
    );
    const [fpRep] = await sql(
      `INSERT INTO feed_post_reports (post_id, reporter_id, reason) VALUES ($1, $2, 'spam') RETURNING id`,
      [fp.id, testUserId],
    );
    const modList = await req("/api/moderation?status=open", { cookie: editorCookie });
    expect(modList.status).toBe(200);
    expect(modList.data.items.length).toBeGreaterThanOrEqual(1);

    const modRemove = await req(`/api/moderation/feed-posts/${fpRep.id}/action`, {
      method: "POST",
      cookie: editorCookie,
      body: { action: "remove", note: "Confirmed spam" },
    });
    expect(modRemove.status).toBe(200);
    const [fpCheck] = await sql(`SELECT deleted_at FROM feed_posts WHERE id = $1`, [fp.id]);
    expect(fpCheck.deleted_at).toBeTruthy();

    // A stale page cannot act on a handled report, so the log gets one entry.
    for (const action of ["remove", "dismiss"]) {
      const again = await req(`/api/moderation/feed-posts/${fpRep.id}/action`, {
        method: "POST",
        cookie: editorCookie,
        body: { action },
      });
      expect(again.status).toBe(409);
    }
    const [{ n: logged }] = await sql(
      `SELECT COUNT(*)::int AS n FROM admin_audit_log
       WHERE target_type = 'feed_post' AND target_id::text = $1`,
      [String(fp.id)],
    );
    expect(logged).toBe(1);

    // Photo reports behave the same way.
    const [photo] = await sql(
      `INSERT INTO course_photos (course_id, user_id, image_url) VALUES ($1, $2, 'https://example.com/p.jpg') RETURNING id`,
      [testCourseId, testUserId],
    );
    await sql(`INSERT INTO course_photo_reports (photo_id, reported_by_user_id, reason) VALUES ($1, $2, 'other')`, [photo.id, testUserId]);
    const actOnPhoto = (action) =>
      req(`/api/moderation/photos/${photo.id}/action`, {
        method: "POST",
        cookie: editorCookie,
        body: { action },
      });
    expect((await actOnPhoto("dismiss")).status).toBe(200);
    expect((await actOnPhoto("dismiss")).status).toBe(409);
    expect((await actOnPhoto("remove")).status).toBe(409);

    // Club Claim approve
    const [claim] = await sql(
      `INSERT INTO club_claims (course_id, contact_name, contact_email, contact_role)
       VALUES ($1, 'Club Secretary', 'secretary@royalportrushgolfclub.com', 'Secretary') RETURNING id`,
      [testCourseId],
    );
    const claimsList = await req("/api/club-claims?status=pending", { cookie: editorCookie });
    expect(claimsList.status).toBe(200);
    expect(claimsList.data.claims[0].domain_matches).toBe(true);

    const approveRes = await req(`/api/club-claims/${claim.id}`, {
      method: "PATCH",
      cookie: editorCookie,
      body: { action: "approve" },
    });
    expect(approveRes.status).toBe(200);
    const [courseCheck] = await sql(`SELECT is_claimed FROM courses WHERE id = $1`, [testCourseId]);
    expect(courseCheck.is_claimed).toBe(true);
  });

  // ── 8. REPORTS INBOX & EXACT AUTOMATED RESOLUTION NOTIFICATIONS ────────────
  it("dispatches exact client-mandated notifications when marking Missing Course, Missing Club, and App Issue Done", async () => {
    const [rCourse] = await sql(
      `INSERT INTO user_reports (reporter_user_id, reporter_email, report_type, club_name, course_name, country)
       VALUES ($1, 'golfer@example.com', 'missing_course', 'Royal Portrush Golf Club', 'Dunluce', 'Northern Ireland')
       RETURNING id`,
      [testUserId],
    );
    const [rClub] = await sql(
      `INSERT INTO user_reports (reporter_user_id, reporter_email, report_type, club_name, country)
       VALUES ($1, 'golfer@example.com', 'missing_club', 'St Enodoc Golf Club', 'England')
       RETURNING id`,
      [testUserId],
    );
    const [rIssue] = await sql(
      `INSERT INTO user_reports (reporter_user_id, reporter_email, report_type, title, description)
       VALUES ($1, 'golfer@example.com', 'app_issue', 'Map pin flicker', 'Seen on Android')
       RETURNING id`,
      [testUserId],
    );

    // Missing Course without course link must fail with 400
    const noCourse = await req(`/api/reports/${rCourse.id}/resolve`, {
      method: "POST",
      cookie: editorCookie,
      body: {},
    });
    expect(noCourse.status).toBe(400);

    // Resolve all 3; the reporter has one phone registered
    await sql(`INSERT INTO device_push_tokens (token, user_id) VALUES ('ExponentPushToken[reporter]', $1)`, [
      testUserId,
    ]);
    const res1 = await req(`/api/reports/${rCourse.id}/resolve`, {
      method: "POST",
      cookie: editorCookie,
      body: { resolvedCourseId: testCourseId },
    });
    expect(res1.status).toBe(200);
    expect(res1.data.notification.message).toBe(REPORT_NOTIFICATION_TEMPLATES.missing_course.message);
    expect(res1.data.notification.cta_label).toBe("Go to club/course now");
    expect(res1.data.notification.target_path).toBe(`/course/${testCourseId}`);

    const res2 = await req(`/api/reports/${rClub.id}/resolve`, {
      method: "POST",
      cookie: editorCookie,
      body: {},
    });
    expect(res2.status).toBe(200);
    expect(res2.data.notification.message).toBe(REPORT_NOTIFICATION_TEMPLATES.missing_club.message);
    expect(res2.data.notification.cta_label).toBe("Update your club memberships");
    expect(res2.data.notification.target_path).toBe("/profile/edit-memberships");

    const res3 = await req(`/api/reports/${rIssue.id}/resolve`, {
      method: "POST",
      cookie: editorCookie,
      body: {},
    });
    expect(res3.status).toBe(200);
    expect(res3.data.notification.message).toBe(REPORT_NOTIFICATION_TEMPLATES.app_issue.message);
    expect(res3.data.notification.cta_label).toBeNull();

    // Each resolution also reaches the phone, once
    expect([res1.data.pushSent, res2.data.pushSent, res3.data.pushSent]).toEqual([1, 1, 1]);
    expect(sentPushes.map((p) => p.data.path)).toEqual([
      `/course/${testCourseId}`,
      "/profile/edit-memberships",
      null,
    ]);
    expect(sentPushes[0].body).toBe(REPORT_NOTIFICATION_TEMPLATES.missing_course.message);
    const queued = await sql(`SELECT ticket_id FROM push_outbox WHERE sent_at IS NOT NULL`);
    expect(queued).toHaveLength(3);
  });

  // ── 9. PEOPLE MANAGEMENT & IMMUTABLE AUDIT LOG ENFORCEMENT ─────────────────
  it("supports Block, Resend Verification, Owner Permanent Delete, and enforces PostgreSQL Audit Log immutability", async () => {
    const resend = await req(`/api/users/${testUserId}/resend-verification`, {
      method: "POST",
      cookie: editorCookie,
    });
    expect(resend.status).toBe(200);

    const block = await req(`/api/users/${testUserId}/block`, {
      method: "POST",
      cookie: editorCookie,
      body: { blocked: true, reason: "Abuse check" },
    });
    expect(block.status).toBe(200);

    // Owner permanently deletes user — must succeed AND preserve immutable audit log
    const delUser = await req(`/api/users/${testUserId}`, {
      method: "DELETE",
      cookie: ownerCookie,
      body: { confirmEmail: "golfer@example.com", reason: "User GDPR erasure" },
    });
    expect(delUser.status).toBe(200);

    // HTTP mutations on /api/audit-log MUST return 405 Method Not Allowed
    for (const m of ["POST", "PUT", "PATCH", "DELETE"]) {
      const mut = await req("/api/audit-log", { method: m, cookie: ownerCookie, body: {} });
      expect(mut.status).toBe(405);
    }

    // Direct PostgreSQL UPDATE or DELETE on admin_audit_log MUST fail with SQLSTATE 42501
    await expect(
      sql(`DELETE FROM admin_audit_log WHERE id = (SELECT MIN(id) FROM admin_audit_log)`),
    ).rejects.toThrow(/append-only/i);

    await expect(
      sql(`UPDATE admin_audit_log SET action = 'tampered' WHERE id = (SELECT MIN(id) FROM admin_audit_log)`),
    ).rejects.toThrow(/append-only/i);

    // Verify permanent deletion was appended to immutable ledger
    const auditRes = await req("/api/audit-log?action=user_permanently_deleted", {
      cookie: ownerCookie,
    });
    expect(auditRes.status).toBe(200);
    expect(auditRes.data.entries.length).toBeGreaterThanOrEqual(1);
    expect(auditRes.data.entries[0].target_email).toBe("golfer@example.com");
  });

  // ── PAGING AND CSV EXPORTS ─────────────────────────────────────────────────
  it("pages courses, members and claims 50 at a time", async () => {
    await sql(
      `INSERT INTO courses (club_name, name, country, latitude, longitude)
       SELECT 'Paging Club ' || LPAD(i::text, 3, '0'), 'Main', 'Pagingland', 51.5, -0.25 FROM generate_series(1, 120) i`,
    );
    await sql(
      `INSERT INTO users (email, first_name) SELECT 'paging' || i || '@example.test', 'Paging' FROM generate_series(1, 55) i`,
    );
    await sql(
      `INSERT INTO club_claims (course_id, contact_name, contact_role, contact_email, status)
       SELECT id, 'Claimant', 'Secretary', 'sec@example.test', 'pending' FROM courses WHERE country = 'Pagingland' LIMIT 53`,
    );

    const seen = new Set();
    for (const [page, size] of [[1, 50], [2, 50], [3, 20]]) {
      const r = await req(`/api/courses?q=Paging%20Club&page=${page}&limit=500`, { cookie: ownerCookie });
      expect([r.data.total, r.data.courses.length]).toEqual([120, size]);
      r.data.courses.forEach((c) => seen.add(c.id));
    }
    expect(seen.size).toBe(120);

    const people = await req("/api/users?q=paging&page=2", { cookie: ownerCookie });
    expect([people.data.total, people.data.users.length]).toEqual([55, 5]);

    const first = await req("/api/club-claims?status=pending", { cookie: ownerCookie });
    expect(first.data.claims).toHaveLength(50);
    const second = await req("/api/club-claims?status=pending&page=2", { cookie: ownerCookie });
    expect(second.data.claims).toHaveLength(first.data.total - 50);
  });

  it("exports full CSV files, keeps member and audit exports Owner-only, and defuses formulas", async () => {
    await sql(
      `INSERT INTO users (email, first_name, last_name) VALUES ('formula@example.test', '=HYPERLINK("x")', 'Zed')`,
    );

    const courses = await req("/api/courses/export?q=Paging%20Club", { cookie: ownerCookie });
    expect(courses.status).toBe(200);
    expect(courses.res.headers.get("content-type")).toContain("text/csv");
    expect(courses.res.headers.get("content-disposition")).toContain("heathland-courses-");
    const lines = courses.data.trim().split(/\r\n/);
    expect(lines).toHaveLength(121);
    expect(lines[0]).toContain("club_name,course_name");
    expect(lines[1]).toContain(",-0.25");
    expect(lines[1]).not.toContain("'-0.25");

    const packed = await app.request(`${ORIGIN}/api/courses/export`, {
      headers: { Cookie: ownerCookie, "Accept-Encoding": "gzip" },
    });
    expect(packed.headers.get("content-encoding")).toBe("gzip");
    const { gunzipSync } = await import("node:zlib");
    expect(gunzipSync(Buffer.from(await packed.arrayBuffer())).toString("utf8")).toContain("Paging Club 120");

    const members = await req("/api/users/export", { cookie: ownerCookie });
    expect(members.status).toBe(200);
    const header = members.data.split(/\r\n/)[0].replace("\uFEFF", "");
    expect(header).toBe("id,first_name,last_name,email,status,email_verified,profile,location,home_club,courses_played,rounds,reviews,joined_at");
    expect(members.data).toContain("paging55@example.test");
    expect(members.data).toContain(`"'=HYPERLINK(""x"")"`);

    const audit = await req("/api/audit-log/export", { cookie: ownerCookie });
    expect(audit.res.headers.get("content-type")).toContain("text/csv");
    expect(audit.data).toContain("members_exported");
    expect(audit.data).toContain("courses_exported");

    for (const path of ["/api/users/export", "/api/courses/export", "/api/audit-log/export"]) {
      expect((await req(path)).status).toBe(401);
    }
    await sql("UPDATE admin_accounts SET role = 'editor' WHERE id = $1", [ownerId]);
    expect((await req("/api/users/export", { cookie: ownerCookie })).status).toBe(403);
    expect((await req("/api/audit-log/export", { cookie: ownerCookie })).status).toBe(403);
    expect((await req("/api/courses/export?q=Paging", { cookie: ownerCookie })).status).toBe(200);
    await sql("UPDATE admin_accounts SET role = 'owner' WHERE id = $1", [ownerId]);
  });

  it("manages communities: list, edit, hide, remove content, and Owner-only delete", async () => {
    await sql.exec(
      fs.readFileSync(path.resolve(rootDir, "..", "web", "migrations", "20261207_communities_is_hidden.sql"), "utf8"),
    );
    // The photo columns the app server's activity migration adds.
    for (const line of fs
      .readFileSync(path.resolve(rootDir, "..", "web", "migrations", "20261017_activity.sql"), "utf8")
      .match(/ALTER TABLE community_\w+ ADD COLUMN IF NOT EXISTS image_urls[^;]*;/g)) {
      await sql.exec(line);
    }
    const [{ id: memberId }] = await sql(
      `INSERT INTO users (email, first_name) VALUES ('community-tester@example.test', 'Cass') RETURNING id`,
    );
    const [community] = await sql(
      `INSERT INTO communities (name, slug, description, community_type, created_by, category, cover_photo_url, member_count, post_count)
       VALUES ('Links Lovers', 'links-lovers', 'People who love links golf.', 'public', $1, 'Golf Travel', 'https://img.test/c.jpg', 1, 1)
       RETURNING id`,
      [memberId],
    );
    await sql(`INSERT INTO communities (name, slug, description, community_type, created_by) VALUES ('Taken Name', 'taken-name', 'x', 'public', $1)`, [memberId]);
    const id = community.id;
    await sql(`INSERT INTO community_members (community_id, user_id, role) VALUES ($1, $2, 'admin')`, [id, memberId]);
    const [post] = await sql(
      `INSERT INTO community_posts (community_id, user_id, body, photo_urls) VALUES ($1, $2, 'A post', ARRAY['https://img.test/p.jpg']) RETURNING id`,
      [id, memberId],
    );
    const [comment] = await sql(
      `INSERT INTO community_post_comments (post_id, user_id, comment_text) VALUES ($1, $2, 'A comment') RETURNING id`,
      [post.id, memberId],
    );
    const [message] = await sql(
      `INSERT INTO community_chat_messages (community_id, user_id, message_text) VALUES ($1, $2, 'Hello') RETURNING id`,
      [id, memberId],
    );
    // Rows that point at the community without ON DELETE CASCADE.
    await sql(`INSERT INTO community_reports (reporter_id, community_id, post_id, reason) VALUES ($1, $2, $3, 'spam')`, [memberId, id, post.id]);
    await sql(`INSERT INTO notifications (user_id, notification_type, message, community_id) VALUES ($1, 'community_post', 'x', $2)`, [memberId, id]);

    expect((await req("/api/communities")).status).toBe(401);

    const list = await req("/api/communities?q=links%20lov", { cookie: ownerCookie });
    expect(list.status).toBe(200);
    expect(list.data.total).toBe(1);
    expect(list.data.communities[0]).toMatchObject({ name: "Links Lovers", member_count: 1, post_count: 1 });

    const posts = await req(`/api/communities/${id}/content?type=posts`, { cookie: ownerCookie });
    expect(posts.data.items[0].comments).toHaveLength(1);
    const chat = await req(`/api/communities/${id}/content?type=chat`, { cookie: ownerCookie });
    expect(chat.data.items).toHaveLength(1);

    const patch = (body) => req(`/api/communities/${id}`, { method: "PATCH", cookie: ownerCookie, body });
    expect((await patch({ name: "ab" })).status).toBe(400);
    expect((await patch({ name: "taken name" })).status).toBe(409);
    expect((await patch({ category: "Nonsense" })).status).toBe(400);
    expect((await patch({ name: "Links Lovers Club", description: "New words." })).status).toBe(200);

    const post_ = (p, body) => req(`/api/communities/${id}${p}`, { method: "POST", cookie: ownerCookie, body });
    expect((await post_("/visibility", { hidden: true })).status).toBe(200);
    expect((await req("/api/communities?filter=hidden", { cookie: ownerCookie })).data.total).toBe(1);
    expect((await post_("/visibility", {})).status).toBe(400);
    expect((await post_("/cover/remove")).status).toBe(200);

    expect((await post_(`/comments/${comment.id}/remove`)).status).toBe(200);
    expect((await post_(`/chat/${message.id}/remove`)).status).toBe(200);
    expect((await post_(`/chat/${message.id}/remove`)).status).toBe(404);
    expect((await post_(`/posts/${post.id}/remove`)).status).toBe(200);
    expect((await req(`/api/communities/${id}/content?type=posts`, { cookie: ownerCookie })).data.total).toBe(0);
    const [report] = await sql(`SELECT status FROM community_reports WHERE post_id = $1`, [post.id]);
    expect(report.status).toBe("resolved_removed");

    const del = (body) => req(`/api/communities/${id}`, { method: "DELETE", cookie: ownerCookie, body });
    await sql("UPDATE admin_accounts SET role = 'editor' WHERE id = $1", [ownerId]);
    expect((await del({ confirmName: "Links Lovers Club" })).status).toBe(403);
    await sql("UPDATE admin_accounts SET role = 'owner' WHERE id = $1", [ownerId]);
    expect((await del({ confirmName: "wrong" })).status).toBe(400);
    expect((await del({ confirmName: "Links Lovers Club", reason: "test" })).status).toBe(200);
    expect(await sql(`SELECT id FROM communities WHERE id = $1`, [id])).toHaveLength(0);
    expect(await sql(`SELECT id FROM community_members WHERE community_id = $1`, [id])).toHaveLength(0);

    const actions = (await sql(`SELECT action FROM admin_audit_log WHERE action LIKE 'community_%'`)).map((r) => r.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        "community_updated",
        "community_hidden",
        "community_cover_removed",
        "community_comment_removed",
        "community_message_removed",
        "community_post_removed",
        "community_deleted",
      ]),
    );
  });

  it("bulk hide: Owner only, keeps the selected, hides the rest, and logs each change", async () => {
    const mk = async (name) => (await sql(`INSERT INTO communities (name, slug, description, community_type, created_by, category) VALUES ($1, $2, 'x', 'public', (SELECT id FROM users LIMIT 1), 'Golf Travel') RETURNING id`, [name, name.toLowerCase().replace(/ /g, "-")]))[0].id;
    const keep = await mk("Bulk Keep");
    const other = await mk("Bulk Other");
    await sql("UPDATE communities SET is_hidden = true WHERE id = $1", [keep]);
    const post_ = (cookie, body) => req("/api/communities/hide-except", { method: "POST", cookie, body });
    expect((await post_("", { keepIds: [keep] })).status).toBe(401);
    expect((await post_(ownerCookie, { keepIds: [] })).status).toBe(400);
    expect((await post_(ownerCookie, { keepIds: [999999] })).status).toBe(404);
    await sql("UPDATE admin_accounts SET role = 'editor' WHERE id = $1", [ownerId]);
    expect((await post_(ownerCookie, { keepIds: [keep] })).status).toBe(403);
    await sql("UPDATE admin_accounts SET role = 'owner' WHERE id = $1", [ownerId]);
    const done = await post_(ownerCookie, { keepIds: [keep] });
    expect(done.status).toBe(200);
    expect(done.data.kept).toBe(1);
    expect((await sql("SELECT is_hidden FROM communities WHERE id = $1", [keep]))[0].is_hidden).toBe(false);
    expect((await sql("SELECT is_hidden FROM communities WHERE id = $1", [other]))[0].is_hidden).toBe(true);
    expect((await sql("SELECT COUNT(*)::int AS n FROM communities WHERE is_hidden = false"))[0].n).toBe(1);
    const log = await sql("SELECT action, target_id FROM admin_audit_log WHERE action IN ('community_hidden', 'community_unhidden', 'communities_bulk_hidden') AND (target_id IN ($1, $2) OR target_id IS NULL) ORDER BY id DESC LIMIT 10", [String(keep), String(other)]);
    const actions = log.map((r) => r.action);
    expect(actions).toContain("communities_bulk_hidden");
    expect(actions).toContain("community_unhidden");
    expect(log.filter((r) => r.action === "community_hidden" && r.target_id === String(other))).toHaveLength(1);
  });

  it("exports Reports, Moderation, Club Claims and Lists as CSV and logs each export", async () => {
    const files = { "/api/reports/export?status=all": "heathland-reports", "/api/moderation/export?status=all": "heathland-moderation", "/api/club-claims/export?status=all": "heathland-club-claims", "/api/lists/export": "heathland-lists" };
    for (const [path, name] of Object.entries(files)) {
      expect((await req(path)).status).toBe(401);
      const ok = await req(path, { cookie: ownerCookie });
      expect(ok.status).toBe(200);
      expect(ok.res.headers.get("content-type")).toContain("text/csv");
      expect(ok.res.headers.get("content-disposition")).toContain(name);
    }
    const log = (await sql("SELECT action FROM admin_audit_log WHERE action IN ('reports_exported', 'moderation_exported', 'club_claims_exported', 'lists_exported')")).map((r) => r.action);
    expect(new Set(log)).toEqual(new Set(["reports_exported", "moderation_exported", "club_claims_exported", "lists_exported"]));
  });
});
