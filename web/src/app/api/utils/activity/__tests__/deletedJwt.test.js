// @vitest-environment node
//
// A token outlives a deleted account. In production auth() reads BOTH the
// session cookie and the mobile Bearer token, so every path must refuse to
// recreate the profile once the auth_users record is gone.
//
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, afterEach, test, expect, vi } from "vitest";

const state = vi.hoisted(() => ({ db: null, sessionEmail: null, bearerEmail: null }));

vi.mock("@/auth", () => ({
  auth: async () => {
    const email = state.sessionEmail ?? state.bearerEmail;
    return email ? { user: { email } } : null;
  },
}));
vi.mock("@auth/core/jwt", () => ({
  getToken: async ({ raw }) => {
    if (!state.bearerEmail) return null;
    return raw ? "raw.jwt" : { sub: "u-1", email: state.bearerEmail };
  },
}));
vi.mock("@/app/api/utils/sql", () => ({
  default: (text, params = []) => state.db.query(text, params).then((r) => r.rows),
}));

beforeAll(async () => {
  state.db = new PGlite();
  await state.db.exec(`
    CREATE TABLE users (
      id SERIAL PRIMARY KEY, email TEXT UNIQUE, password TEXT, first_name TEXT,
      last_name TEXT, profile_photo_url TEXT, is_suspended BOOLEAN DEFAULT false
    );
    CREATE TABLE auth_users (id TEXT PRIMARY KEY, email TEXT UNIQUE);
  `);
});
afterAll(() => state.db?.close());
afterEach(async () => {
  await state.db.query("TRUNCATE users, auth_users RESTART IDENTITY");
  state.sessionEmail = null;
  state.bearerEmail = null;
});

const request = () =>
  new Request("https://example.test/api/anything", {
    headers: { Authorization: "Bearer stub" },
  });
const userCount = async () =>
  (await state.db.query("SELECT COUNT(*)::int c FROM users")).rows[0].c;

for (const via of ["bearerEmail", "sessionEmail"]) {
  test(`deleted account (${via}) is rejected and no profile is recreated`, async () => {
    state[via] = "gone@example.test";
    const m = await import("@/app/api/utils/getUserId");
    await expect(m.getSessionUserId(request())).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    await expect(m.getCurrentProfileUser(request())).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    expect(await m.getSessionUserIdOrNull(request())).toBeNull();
    expect(await userCount()).toBe(0);
  });
}

test("token and native success routes refuse a deleted account", async () => {
  state.bearerEmail = "gone@example.test";
  const { GET: token } = await import("@/app/api/auth/token/route");
  const { GET: success } = await import("@/app/api/auth/expo-web-success/route");
  expect((await token(request())).status).toBe(401);
  expect((await success(request())).status).toBe(401);
  expect(await userCount()).toBe(0);
});

test("first login with a live account still creates the profile", async () => {
  await state.db.query("INSERT INTO auth_users (id, email) VALUES ('u-1', 'New@example.test')");
  state.bearerEmail = "new@example.test";
  const { getSessionUserId } = await import("@/app/api/utils/getUserId");
  const id = await getSessionUserId(request());
  expect(typeof id).toBe("number");
  expect(await userCount()).toBe(1);
});
