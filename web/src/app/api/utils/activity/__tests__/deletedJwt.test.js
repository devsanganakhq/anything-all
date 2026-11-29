// @vitest-environment node
//
// Guards the Bearer-JWT path in getUserId.js: a signed JWT alone must NEVER
// resurrect a users row after an account has been permanently deleted (#2 in
// the Prereqs). We test the public resolver by driving it with a real PGlite
// users table and asserting that a missing row is not auto-inserted when the
// caller came in via bearer-only.
//
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, afterEach, test, expect, vi } from "vitest";

const state = vi.hoisted(() => ({
  db: null,
  sessionEmail: null,      // what auth() returns (null → no cookie session)
  bearerEmail: null,       // what the JWT yields (null → no bearer token)
}));

vi.mock("@/auth", () => ({ auth: async () => ({ user: state.sessionEmail ? { email: state.sessionEmail } : null }) }));
vi.mock("@auth/core/jwt", () => ({
  // getToken() returns a signed-JWT payload. We never verify it in tests;
  // the resolver trusts the mock, mirroring prod where the signature check
  // has already passed by the time _getEmailFromBearerToken runs.
  getToken: async () => (state.bearerEmail ? { email: state.bearerEmail } : null),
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

beforeAll(async () => {
  state.db = new PGlite();
  // Minimal users + auth_users shape needed by _resolveUser & the auth_users
  // existence check in _getEmailFromBearerToken.
  await state.db.exec(`
    CREATE TABLE users (
      id SERIAL PRIMARY KEY,
      email TEXT UNIQUE,
      password TEXT,
      first_name TEXT,
      last_name TEXT,
      is_suspended BOOLEAN DEFAULT false
    );
    CREATE TABLE auth_users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE
    );
  `);
});

afterAll(() => state.db?.close());

afterEach(async () => {
  await state.db.query("TRUNCATE users, auth_users RESTART IDENTITY");
  state.sessionEmail = null;
  state.bearerEmail = null;
});

function makeRequest() {
  return new Request("https://example.test/api/anything", {
    headers: { Authorization: "Bearer stub" },
  });
}

test("bearer-only caller whose users row no longer exists gets PROFILE_NOT_FOUND — no ghost insert", async () => {
  await state.db.query(
    "INSERT INTO auth_users (id, email) VALUES ('u-1', 'ghost@example.test')",
  );
  state.bearerEmail = "ghost@example.test"; // JWT still valid; profile wiped.

  const { getSessionUserId } = await import("@/app/api/utils/getUserId");
  await expect(getSessionUserId(makeRequest())).rejects.toMatchObject({
    code: "PROFILE_NOT_FOUND",
  });

  const after = await state.db.query("SELECT COUNT(*)::int c FROM users");
  expect(after.rows[0].c).toBe(0);
});

test("bearer-only caller whose auth_users row has been removed is rejected as UNAUTHENTICATED", async () => {
  // No auth_users row for this email → the token is treated as revoked,
  // even though its signature is still valid.
  state.bearerEmail = "dangling@example.test";

  const { getSessionUserId } = await import("@/app/api/utils/getUserId");
  await expect(getSessionUserId(makeRequest())).rejects.toMatchObject({
    code: "UNAUTHENTICATED",
  });

  const after = await state.db.query("SELECT COUNT(*)::int c FROM users");
  expect(after.rows[0].c).toBe(0);
});

test("cookie-session first-login still bootstraps a users row (OAuth path keeps working)", async () => {
  state.sessionEmail = "new@example.test";

  const { getSessionUserId } = await import("@/app/api/utils/getUserId");
  const id = await getSessionUserId(makeRequest());
  expect(typeof id).toBe("number");

  const row = await state.db.query(
    "SELECT id, email FROM users WHERE email = 'new@example.test'",
  );
  expect(row.rows).toHaveLength(1);
  expect(row.rows[0].id).toBe(id);
});
