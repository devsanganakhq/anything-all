import { getRequestListener } from "@hono/node-server";
import { createDb } from "../server/db.js";
import { createAdminApp } from "../server/app.js";
import { createMailer } from "../server/utils/mailer.js";
import { createStorage } from "../server/utils/storage.js";

let cachedListener = null;

function getListener() {
  if (cachedListener) return cachedListener;

  const DATABASE_URL = process.env.DATABASE_URL;
  const ADMIN_ENCRYPTION_KEY = process.env.ADMIN_ENCRYPTION_KEY;
  if (!DATABASE_URL) throw new Error("DATABASE_URL environment variable is required.");
  if (!ADMIN_ENCRYPTION_KEY) throw new Error("ADMIN_ENCRYPTION_KEY environment variable is required.");

  const ADMIN_APP_URL =
    process.env.ADMIN_APP_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "https://localhost");

  const sql = createDb(DATABASE_URL);
  const app = createAdminApp({
    sql,
    encryptionKeyHex: ADMIN_ENCRYPTION_KEY,
    adminAppUrl: ADMIN_APP_URL,
    secureCookie: true,
    mailer: createMailer(),
    storage: createStorage(),
  });

  cachedListener = getRequestListener(app.fetch);
  return cachedListener;
}

export default async function handler(req, res) {
  const listener = getListener();
  return listener(req, res);
}
