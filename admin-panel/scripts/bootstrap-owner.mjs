/**
 * One-time bootstrap script to create the initial Owner admin account.
 * Refuses to run if an active Owner already exists.
 *
 * Usage:
 *   DATABASE_URL=... OWNER_EMAIL=owner@heathlandlinks.com OWNER_NAME="Cameron" OWNER_PASSWORD="..." node scripts/bootstrap-owner.mjs
 */
import { createDb } from "../server/db.js";
import { hashPassword, validatePasswordPolicy } from "../server/security/crypto.js";

const url = process.env.DATABASE_URL;
const email = (process.env.OWNER_EMAIL || "").trim().toLowerCase();
const fullName = (process.env.OWNER_NAME || "").trim();
const password = process.env.OWNER_PASSWORD || "";

if (!url || !email || !fullName || !password) {
  console.error("Required env vars: DATABASE_URL, OWNER_EMAIL, OWNER_NAME, OWNER_PASSWORD");
  process.exit(1);
}

const policyError = validatePasswordPolicy(password);
if (policyError) {
  console.error(`Password policy failed: ${policyError}`);
  process.exit(1);
}

const sql = createDb(url);
const existing = await sql(`SELECT id, email FROM admin_accounts WHERE role = 'owner' AND status = 'active' LIMIT 1`);
if (existing.length > 0) {
  console.error(`Refusing to bootstrap: active owner already exists (${existing[0].email}). Use invite-only onboarding.`);
  await sql.close?.();
  process.exit(1);
}

const passwordHash = await hashPassword(password);
const [created] = await sql(
  `INSERT INTO admin_accounts (email, full_name, role, status, password_hash, totp_enabled)
   VALUES ($1, $2, 'owner', 'active', $3, false)
   RETURNING id, email, role`,
  [email, fullName, passwordHash],
);

await sql(
  `INSERT INTO admin_audit_log (admin_account_id, actor_email, actor_role, action, target_type, target_id, target_email, new_value)
   VALUES ($1, $2, 'owner', 'admin_owner_bootstrapped', 'admin_account', $1::text, $2, $3::jsonb)`,
  [created.id, created.email, JSON.stringify({ role: "owner", full_name: fullName })],
);

console.log(`Bootstrapped initial Owner: ${created.email} (${created.id}). Mandatory 2FA enrollment will be required on first login.`);
await sql.close?.();
