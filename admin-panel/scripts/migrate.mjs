import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createDb } from "../server/db.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}

const isProd = /neondb|production|prod\b/i.test(url) && !/release|preview|branch|local|127\.0\.0\.1|localhost/i.test(url);
if (isProd && process.env.CONFIRM_PRODUCTION_MIGRATION !== "1") {
  console.error("Refusing to run migration against production host without CONFIRM_PRODUCTION_MIGRATION=1");
  process.exit(1);
}

const sql = createDb(url);
const migrationSql = readFileSync(resolve(__dirname, "../migrations/20261130_admin_panel.sql"), "utf8");

await sql.exec(migrationSql);
console.log("Applied migration 20261130_admin_panel.sql successfully.");
await sql.close?.();
