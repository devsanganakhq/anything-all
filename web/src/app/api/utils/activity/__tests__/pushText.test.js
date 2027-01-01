// #4: a person-to-person push leads with the sender's name, never the app name.
import { test, expect, vi } from "vitest";
vi.mock("@/app/api/utils/sql", () => ({ default: () => [] }));
test("push text leads with the sender's name", async () => {
  const { pushText } = await import("@/app/api/utils/pushDelivery");
  expect(pushText({ sender_name: "Ben Tester", message: "accepted your friend request" }))
    .toEqual({ title: "Ben Tester", body: "Ben Tester accepted your friend request" });
  expect(pushText({ sender_name: null, message: "Your photos are now live on the course page." }))
    .toEqual({ title: "Heathland Links", body: "Your photos are now live on the course page." });
});
