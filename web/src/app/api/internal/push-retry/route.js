import { timingSafeEqual } from "node:crypto";
import { flushPushOutbox } from "@/app/api/utils/pushDelivery";
import sql from "@/app/api/utils/sql";
export async function GET(request) {
  const expected = process.env.CRON_SECRET;
  const provided = request.headers.get("authorization") || "";
  const correct = `Bearer ${expected}`;
  if (
    !expected ||
    provided.length !== correct.length ||
    !timingSafeEqual(Buffer.from(provided), Buffer.from(correct))
  )
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  // Daily housekeeping on the same schedule: copies of deleted lists expire
  // after 30 days (admin panel, Deleted lists).
  try {
    await sql("DELETE FROM deleted_lists WHERE deleted_at < NOW() - INTERVAL '30 days'");
  } catch (error) {
    console.error("deleted list cleanup", { code: error?.code });
  }
  return Response.json(await flushPushOutbox());
}
