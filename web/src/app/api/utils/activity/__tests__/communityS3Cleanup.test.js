// @vitest-environment node
//
// Verifies the two community DELETE paths hand every image URL off to
// deleteUploadedObjects (so the S3 object is removed, not just orphaned).
//
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, afterEach, test, expect, vi } from "vitest";

const state = vi.hoisted(() => ({
  db: null,
  viewer: 1,
  deleteCalls: [],
}));

vi.mock("@/app/api/utils/getUserId", () => ({
  getSessionUserId: async () => state.viewer,
  getSessionUserIdOrNull: async () => state.viewer,
}));

vi.mock("@/app/api/utils/upload", () => ({
  deleteUploadedObjects: async (urls) => {
    state.deleteCalls.push([...(urls || [])]);
    return (urls || []).length;
  },
}));

vi.mock("@/app/api/utils/createNotification", () => ({
  notifyCommunity: async () => null,
}));

vi.mock("@/app/api/utils/communityAccess", () => ({
  communityAccess: async () => true,
}));

vi.mock("@/app/api/utils/activity/validation", () => ({
  photoUrls: (v) => (Array.isArray(v) ? v : []),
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
  sql.transaction = (queries) =>
    state.db.transaction(async (tx) => {
      const out = [];
      for (const q of queries)
        out.push((await tx.query(q.text, q.params)).rows);
      return out;
    });
  return { default: sql };
});

beforeAll(async () => {
  state.db = new PGlite();
  // Minimal schema only for the columns the DELETE handlers actually read.
  await state.db.exec(`
    CREATE TABLE community_chat_messages (
      id SERIAL PRIMARY KEY,
      community_id INT NOT NULL,
      user_id INT NOT NULL,
      message_text TEXT DEFAULT '',
      image_url TEXT,
      image_urls JSONB DEFAULT '[]'::jsonb,
      is_deleted BOOLEAN DEFAULT false,
      deleted_by INT
    );
    CREATE TABLE community_members (
      community_id INT NOT NULL,
      user_id INT NOT NULL,
      role TEXT DEFAULT 'member'
    );
    CREATE TABLE community_posts (
      id SERIAL PRIMARY KEY,
      community_id INT NOT NULL,
      user_id INT NOT NULL,
      title TEXT,
      body TEXT DEFAULT '',
      photo_urls TEXT[] DEFAULT '{}',
      is_deleted BOOLEAN DEFAULT false,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE community_post_comments (
      id SERIAL PRIMARY KEY,
      post_id INT NOT NULL,
      user_id INT NOT NULL,
      image_urls JSONB DEFAULT '[]'::jsonb
    );
    CREATE TABLE notifications (
      id SERIAL PRIMARY KEY,
      community_post_id INT
    );
    CREATE TABLE feed_posts (
      id SERIAL PRIMARY KEY,
      author_id INT NOT NULL,
      post_type TEXT NOT NULL,
      community_id INT,
      course_id INT,
      caption TEXT,
      metadata JSONB DEFAULT '{}'::jsonb,
      is_private BOOLEAN DEFAULT false,
      deleted_at TIMESTAMPTZ
    );
  `);
});

afterAll(() => state.db?.close());

afterEach(async () => {
  await state.db.query(
    "TRUNCATE community_chat_messages, community_members, community_posts, community_post_comments, notifications, feed_posts RESTART IDENTITY",
  );
  state.deleteCalls = [];
});

function deleteReq(url, body) {
  return new Request(`https://example.test/api/${url}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("chat message DELETE sends every image URL through deleteUploadedObjects", async () => {
  await state.db.query(
    `INSERT INTO community_chat_messages(community_id, user_id, image_url, image_urls)
     VALUES (1, 1, 'https://cdn.example.test/uploads/one.jpg',
             '["https://cdn.example.test/uploads/two.jpg","https://cdn.example.test/uploads/three.jpg"]'::jsonb)`,
  );
  const mod = await import("@/app/api/communities/[id]/chat/route");
  const res = await mod.DELETE(deleteReq("communities/1/chat", { messageId: 1 }), {
    params: { id: "1" },
  });
  expect(res.status).toBe(200);
  expect(state.deleteCalls).toHaveLength(1);
  expect(state.deleteCalls[0]).toEqual([
    "https://cdn.example.test/uploads/one.jpg",
    "https://cdn.example.test/uploads/two.jpg",
    "https://cdn.example.test/uploads/three.jpg",
  ]);
  const row = (
    await state.db.query("SELECT image_url, image_urls, is_deleted FROM community_chat_messages WHERE id=1")
  ).rows[0];
  expect(row.is_deleted).toBe(true);
  expect(row.image_url).toBeNull();
});

test("community post DELETE cleans post photos AND every comment image", async () => {
  await state.db.query(
    `INSERT INTO community_posts(community_id, user_id, photo_urls)
     VALUES (1, 1, ARRAY['https://cdn.example.test/uploads/post1.jpg','https://cdn.example.test/uploads/post2.jpg'])`,
  );
  await state.db.query(
    `INSERT INTO community_post_comments(post_id, user_id, image_urls)
     VALUES (1, 2, '["https://cdn.example.test/uploads/c1.jpg"]'::jsonb),
            (1, 2, '["https://cdn.example.test/uploads/c2.jpg","https://cdn.example.test/uploads/c3.jpg"]'::jsonb)`,
  );
  const mod = await import("@/app/api/communities/[id]/posts/route");
  const res = await mod.DELETE(deleteReq("communities/1/posts", { postId: 1 }), {
    params: { id: "1" },
  });
  expect(res.status).toBe(200);
  expect(state.deleteCalls).toHaveLength(1);
  expect(state.deleteCalls[0].sort()).toEqual(
    [
      "https://cdn.example.test/uploads/post1.jpg",
      "https://cdn.example.test/uploads/post2.jpg",
      "https://cdn.example.test/uploads/c1.jpg",
      "https://cdn.example.test/uploads/c2.jpg",
      "https://cdn.example.test/uploads/c3.jpg",
    ].sort(),
  );
});
