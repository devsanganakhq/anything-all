// @vitest-environment node
//
// Uses the real @auth/core token functions: a renewed token must be readable by
// the same getToken() call every API route uses.
import { encode, getToken } from "@auth/core/jwt";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, afterEach, test, expect, vi } from "vitest";

const state = vi.hoisted(() => ({ db: null }));
vi.mock("@/auth", () => ({ auth: async () => null }));
vi.mock("@/app/api/utils/sql", () => ({
  default: (text, params = []) => state.db.query(text, params).then((r) => r.rows),
}));

const SECRET = "test-secret-not-used-anywhere-else";
const DAY = 24 * 60 * 60;

beforeAll(async () => {
  state.db = new PGlite();
  await state.db.exec(`
    CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE, is_suspended BOOLEAN DEFAULT false);
    CREATE TABLE auth_users (id TEXT PRIMARY KEY, email TEXT UNIQUE);
  `);
});
afterAll(() => state.db?.close());
afterEach(async () => {
  await state.db.query("TRUNCATE users, auth_users");
  vi.unstubAllEnvs();
});

const account = async (suspended = false) => {
  await state.db.query("INSERT INTO auth_users (id, email) VALUES ('u-1', 'golfer@example.test')");
  await state.db.query("INSERT INTO users (email, is_suspended) VALUES ('golfer@example.test', $1)", [suspended]);
};

const setup = (url = "https://example.test") => {
  vi.stubEnv("AUTH_SECRET", SECRET);
  vi.stubEnv("AUTH_URL", url);
  const secure = url.startsWith("https");
  const salt = secure ? "__Secure-authjs.session-token" : "authjs.session-token";
  const sign = (claims = {}, maxAge = 30 * DAY) =>
    encode({ token: { sub: "u-1", email: "golfer@example.test", name: "Golfer", ...claims }, secret: SECRET, salt, maxAge });
  const read = (token) =>
    getToken({ req: { headers: new Headers({ authorization: `Bearer ${token}` }) }, secret: SECRET, secureCookie: secure });
  const renew = async (headers) => {
    const { POST } = await import("@/app/api/auth/renew/route");
    const res = await POST(new Request(`${url}/api/auth/renew`, { method: "POST", headers }));
    return { status: res.status, body: await res.json() };
  };
  return { sign, read, renew, bearer: (t) => ({ authorization: `Bearer ${t}` }) };
};

for (const url of ["https://example.test", "http://localhost:3000"]) {
  test(`renews a valid token and keeps the identity (${url})`, async () => {
    await account();
    const { sign, read, renew, bearer } = setup(url);
    const old = await sign({}, DAY);
    const res = await renew(bearer(old));
    expect(res.status).toBe(200);
    expect(res.body.jwt).not.toBe(old);
    const [before, after] = [await read(old), await read(res.body.jwt)];
    expect(after).toMatchObject({ sub: "u-1", email: "golfer@example.test", name: "Golfer", authTime: before.iat });
    expect(after.exp).toBeGreaterThan(before.exp + 28 * DAY);
  });
}

test("rejects missing, garbage and expired tokens", async () => {
  await account();
  const { sign, renew, bearer } = setup();
  expect((await renew({})).status).toBe(401);
  expect((await renew(bearer("nonsense"))).status).toBe(401);
  expect((await renew(bearer(await sign({}, -DAY)))).status).toBe(401);
});

test("ignores a session cookie", async () => {
  await account();
  const { sign, renew } = setup();
  const res = await renew({ cookie: `__Secure-authjs.session-token=${await sign()}` });
  expect(res.status).toBe(401);
});

test("refuses deleted and suspended accounts", async () => {
  const { sign, renew, bearer } = setup();
  const token = await sign();
  expect((await renew(bearer(token))).status).toBe(401);
  await account(true);
  expect((await renew(bearer(token))).status).toBe(403);
});

test("stops 180 days after the original sign-in and never runs past it", async () => {
  await account();
  const { sign, read, renew, bearer } = setup();
  const now = Math.floor(Date.now() / 1000);

  const tooOld = await renew(bearer(await sign({ authTime: now - 181 * DAY })));
  expect(tooOld).toMatchObject({ status: 403, body: { error: "RENEWAL_NOT_ALLOWED" } });

  const nearEnd = await renew(bearer(await sign({ authTime: now - 175 * DAY })));
  const claims = await read(nearEnd.body.jwt);
  expect(claims.authTime).toBe(now - 175 * DAY);
  expect(claims.exp).toBeLessThanOrEqual(now + 5 * DAY + 5);
});
