import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ email: "", inserts: [] }));

vi.mock("@/app/api/utils/sql", () => ({
  default: async (query) => {
    if (query.startsWith("SELECT email FROM users")) {
      return [{ email: state.email }];
    }
    if (query.includes("INSERT INTO")) {
      state.inserts.push(query);
      return [{ id: 7 }];
    }
    return [];
  },
}));
vi.mock("@/app/api/utils/getUserId", () => ({
  getSessionUserId: async () => 1,
}));

import { POST } from "@/app/api/communities/create/route";

const create = () =>
  POST(
    new Request("http://test/api/communities/create", {
      method: "POST",
      body: JSON.stringify({
        name: "Links Lovers",
        slug: "links-lovers",
        description: "A community for people who love links golf.",
        category: "Golf Travel",
      }),
    }),
  );

beforeEach(() => {
  state.inserts = [];
});

it("lets a company account create a community", async () => {
  state.email = "Staff@HeathlandLinks.com";
  const response = await create();
  expect(response.status).toBe(200);
  expect(state.inserts).toHaveLength(2);
});

it.each([
  "golfer@example.com",
  "someone@heathlinks.com",
  "someone@notheathlandlinks.com",
  "someone@heathlandlinks.com.example.org",
])("refuses %s", async (email) => {
  state.email = email;
  const response = await create();
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ code: "PREMIUM_REQUIRED" });
  expect(state.inserts).toHaveLength(0);
});
