import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { createDb } from "./db.js";
import { createAdminApp } from "./app.js";
import { createMailer } from "./utils/mailer.js";
import { createStorage } from "./utils/storage.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function loadDotEnv() {
  const envPath = path.join(rootDir, ".env");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadDotEnv();

const PORT = Number(process.env.PORT || 4100);
const DATABASE_URL = process.env.DATABASE_URL;
const ADMIN_ENCRYPTION_KEY = process.env.ADMIN_ENCRYPTION_KEY;
const ADMIN_APP_URL = process.env.ADMIN_APP_URL || `http://localhost:${PORT}`;
const IS_PROD = process.env.NODE_ENV === "production";

if (!DATABASE_URL) {
  console.error("FATAL: DATABASE_URL is required.");
  process.exit(1);
}
if (!ADMIN_ENCRYPTION_KEY) {
  console.error("FATAL: ADMIN_ENCRYPTION_KEY (64-char hex) is required.");
  process.exit(1);
}

const sql = createDb(DATABASE_URL);
const app = createAdminApp({
  sql,
  encryptionKeyHex: ADMIN_ENCRYPTION_KEY,
  adminAppUrl: ADMIN_APP_URL,
  secureCookie: IS_PROD || ADMIN_APP_URL.startsWith("https://"),
  mailer: createMailer(),
  storage: createStorage(),
});

// Serve built Vite SPA in production
const distDir = path.join(rootDir, "dist");
if (fs.existsSync(distDir)) {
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
    const content = fs.readFileSync(target);
    return new Response(content, {
      status: 200,
      headers: {
        "Content-Type": MIME[ext] || "application/octet-stream",
        "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=31536000, immutable",
      },
    });
  });
}

serve({ fetch: app.fetch, port: PORT }, (info) => {
  console.log(`Heathland Links Admin Panel running at http://localhost:${info.port}`);
});
