import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { PGlite } from "@electric-sql/pglite";
import { createAdminApp } from "../server/app.js";
import { hashPassword, encryptSecret, parseEncryptionKey } from "../server/security/crypto.js";
import { hotpAtStep, currentTimeStep } from "../server/security/totp.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const webSchemaPath = path.resolve(rootDir, "..", "web", "schema.sql");
const adminMigrationPath = path.join(rootDir, "migrations", "20261130_admin_panel.sql");
const distDir = path.join(rootDir, "dist");

const PORT = Number(process.env.PORT || 4100);
const ADMIN_APP_URL = `http://localhost:${PORT}`;
const ENCRYPTION_KEY_HEX =
  process.env.ADMIN_ENCRYPTION_KEY || crypto.randomBytes(32).toString("hex");

// Fixed Base32 demo secret for local preview convenience ONLY (never used in production)
const DEMO_EMAIL = "owner@heathlandlinks.com";
const DEMO_PASS = "OwnerDemo!2026";
const DEMO_TOTP_SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";

function createPgliteAdapter(pg) {
  async function sql(text, params = []) {
    const res = await pg.query(text, params);
    return res.rows;
  }
  sql.exec = async (rawSql) => {
    await pg.exec(rawSql);
  };
  sql.transaction = async (fn) =>
    pg.transaction(async (txClient) => {
      const tx = async (text, params = []) => {
        const res = await txClient.query(text, params);
        return res.rows;
      };
      return fn(tx);
    });
  sql.close = async () => pg.close();
  return sql;
}

async function seedDemoData(sql, encryptionKey) {
  const baseSchema = fs
    .readFileSync(webSchemaPath, "utf8")
    .replace(/CREATE EXTENSION IF NOT EXISTS\s+"?pgcrypto"?;/gi, "");
  await sql.exec(baseSchema);
  await sql.exec(fs.readFileSync(adminMigrationPath, "utf8"));

  // Seed Owner (pre-enrolled with DEMO_TOTP_SECRET so 2FA verify can be tested immediately)
  const ownerHash = await hashPassword(DEMO_PASS);
  const [owner] = await sql(
    `INSERT INTO admin_accounts (email, full_name, role, status, password_hash, totp_enabled)
     VALUES ($1, 'Heathland Owner', 'owner', 'active', $2, false)
     RETURNING id`,
    [DEMO_EMAIL, ownerHash],
  );
  const encSecret = encryptSecret(DEMO_TOTP_SECRET, encryptionKey, owner.id);
  await sql(
    `UPDATE admin_accounts SET totp_secret_enc = $1, totp_enabled = true, totp_enrolled_at = NOW() WHERE id = $2`,
    [encSecret, owner.id],
  );

  // Seed an Editor account
  const editorHash = await hashPassword("EditorDemo!2026");
  await sql(
    `INSERT INTO admin_accounts (email, full_name, role, status, password_hash, totp_enabled, invited_by)
     VALUES ('editor@heathlandlinks.com', 'Claire Henderson', 'editor', 'active', $1, false, $2)`,
    [editorHash, owner.id],
  );

  // Seed sample courses
  const [c1] = await sql(
    `INSERT INTO courses (club_name, name, display_name, city, county, country, latitude, longitude, course_type, holes, par, website, description)
     VALUES ('Royal Portrush Golf Club', 'Dunluce', 'Royal Portrush Golf Club — Dunluce — Portrush, County Antrim, Northern Ireland', 'Portrush', 'County Antrim', 'Northern Ireland', 55.1997, -6.6347, 'Links', 18, 72, 'https://royalportrushgolfclub.com', 'Iconic championship links on the Antrim coast and host of The Open Championship.')
     RETURNING id`,
  );
  const [c2] = await sql(
    `INSERT INTO courses (club_name, name, display_name, city, county, country, latitude, longitude, course_type, holes, par, website, description)
     VALUES ('Sunningdale Golf Club', 'Old Course', 'Sunningdale Golf Club — Old Course — Sunningdale, Berkshire, England', 'Sunningdale', 'Berkshire', 'England', 51.3906, -0.6317, 'Heathland', 18, 70, 'https://sunningdalegolfclub.co.uk', 'Classic Willie Park Jr. heathland masterpiece opened in 1901.')
     RETURNING id`,
  );
  const [c3] = await sql(
    `INSERT INTO courses (club_name, name, display_name, city, county, country, latitude, longitude, course_type, holes, par, website, description)
     VALUES ('Royal Dornoch Golf Club', 'Championship', 'Royal Dornoch Golf Club — Championship — Dornoch, Sutherland, Scotland', 'Dornoch', 'Sutherland', 'Scotland', 57.8814, -4.0226, 'Links', 18, 70, 'https://royaldornoch.com', 'Revered Highland links shaped by Old Tom Morris.')
     RETURNING id`,
  );

  // Seed sample curated list
  const [list] = await sql(
    `INSERT INTO curated_lists (slug, title, description, display_order)
     VALUES ('top-gbi-links-heathland', 'Top GB&I Links & Heathland', 'Hand-picked championship links and classic heathland venues.', 1)
     RETURNING id`,
  );
  await sql(
    `INSERT INTO curated_list_courses (list_id, course_id, position) VALUES ($1,$2,1), ($1,$3,2), ($1,$4,3)`,
    [list.id, c1.id, c2.id, c3.id],
  );

  // Seed sample golfers
  await sql(
    `INSERT INTO auth_users (name, email, "emailVerified") VALUES
      ('Alan Baird', 'alan.baird@example.com', NOW()),
      ('Cameron Reid', 'cameron.reid@example.com', NULL)`,
  );
  const [u1] = await sql(
    `INSERT INTO users (email, first_name, last_name, location, home_club_name)
     VALUES ('alan.baird@example.com', 'Alan', 'Baird', 'Edinburgh, Scotland', 'Muirfield')
     RETURNING id`,
  );
  const [u2] = await sql(
    `INSERT INTO users (email, first_name, last_name, location)
     VALUES ('cameron.reid@example.com', 'Cameron', 'Reid', 'Surrey, England')
     RETURNING id`,
  );

  // Seed 3 open Reports (missing_course, missing_club, app_issue)
  await sql(
    `INSERT INTO user_reports (reporter_user_id, reporter_email, reporter_name, report_type, club_name, course_name, location_text, country, description)
     VALUES
      ($1, 'alan.baird@example.com', 'Alan Baird', 'missing_course', 'Royal Dornoch Golf Club', 'Struie Course', 'Dornoch, Sutherland', 'Scotland', 'Would love to log rounds on the 18-hole Struie Course alongside the Championship links.'),
      ($2, 'cameron.reid@example.com', 'Cameron Reid', 'missing_club', 'St Enodoc Golf Club', NULL, 'Rock, Cornwall', 'England', 'Trying to add St Enodoc to my club memberships list.'),
      ($1, 'alan.baird@example.com', 'Alan Baird', 'app_issue', NULL, NULL, NULL, NULL, 'Pin clustering slows slightly when zooming quickly around East Lothian on older Android devices.')`,
    [u1.id, u2.id],
  );

  // Seed 1 open Moderation item
  const [fp] = await sql(
    `INSERT INTO feed_posts (author_id, post_type, course_id, caption)
     VALUES ($1, 'round', $2, 'Check out free discount golf balls at spam-example-link.invalid!')
     RETURNING id`,
    [u2.id, c2.id],
  );
  await sql(
    `INSERT INTO feed_post_reports (post_id, reporter_id, reason, details)
     VALUES ($1, $2, 'spam', 'Promotional spam post in public feed.')`,
    [fp.id, u1.id],
  );

  // Seed 1 pending Club Claim with matching official domain
  await sql(
    `INSERT INTO club_claims (course_id, contact_name, contact_role, contact_email, contact_phone, notes)
     VALUES ($1, 'John MacLeod', 'Club Secretary', 'secretary@royalportrushgolfclub.com', '+44 28 7082 2311', 'Official club office verifying Royal Portrush listing.')`,
    [c1.id],
  );

  // Seed initial immutable audit log entry
  await sql(
    `INSERT INTO admin_audit_log (admin_account_id, actor_email, actor_role, action, target_type, target_id, new_value, ip_address)
     VALUES ($1, $2, 'owner', 'admin_environment_initialized', 'system', 'local-preview', '{"mode":"pglite-preview"}'::jsonb, '127.0.0.1')`,
    [owner.id, DEMO_EMAIL],
  );
}

async function main() {
  const pg = new PGlite();
  const sql = createPgliteAdapter(pg);
  const encryptionKey = parseEncryptionKey(ENCRYPTION_KEY_HEX);

  await seedDemoData(sql, encryptionKey);

  const app = createAdminApp({
    sql,
    encryptionKeyHex: ENCRYPTION_KEY_HEX,
    adminAppUrl: ADMIN_APP_URL,
    secureCookie: false, // local HTTP preview
  });

  // Serve built Vite SPA
  const MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".ico": "image/x-icon",
    ".json": "application/json",
    ".woff2": "font/woff2",
  };

  app.get("*", (c) => {
    const reqPath = c.req.path === "/" ? "/index.html" : c.req.path;
    const safePath = path.normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, "");
    let target = path.join(distDir, safePath);
    if (!target.startsWith(distDir) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
      target = path.join(distDir, "index.html");
    }
    const ext = path.extname(target).toLowerCase();
    return new Response(fs.readFileSync(target), {
      status: 200,
      headers: { "Content-Type": MIME[ext] || "application/octet-stream" },
    });
  });

  serve({ fetch: app.fetch, port: PORT }, (info) => {
    const currentCode = hotpAtStep(DEMO_TOTP_SECRET, currentTimeStep());
    console.log(`Heathland Links Admin Panel (Local Preview) running at http://localhost:${info.port}`);
    console.log(`Demo Owner Email: ${DEMO_EMAIL}`);
    console.log(`Demo Owner Password: ${DEMO_PASS}`);
    console.log(`Demo TOTP Secret (Base32): ${DEMO_TOTP_SECRET}`);
    console.log(`Current 6-digit TOTP Code: ${currentCode}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
