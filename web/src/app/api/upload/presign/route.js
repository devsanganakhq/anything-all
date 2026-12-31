/**
 * POST /api/upload/presign
 *
 * Returns a short-lived S3 presigned PUT URL so authenticated mobile clients can
 * upload high-resolution photos directly to S3 without hitting Vercel's 4.5 MB
 * serverless function request body limit.
 */
import { getSessionUserId } from "@/app/api/utils/getUserId";
import {
  createPresignedImageUpload,
  uploadErrorStatus,
} from "@/app/api/utils/upload";

export async function POST(request) {
  try {
    await getSessionUserId(request);
  } catch (err) {
    if (err?.code === "ACCOUNT_SUSPENDED" || err?.status === 403) {
      return Response.json({ error: "Account suspended" }, { status: 403 });
    }
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const result = createPresignedImageUpload({
      contentType: body?.contentType || "image/jpeg",
      fileSize: body?.fileSize ?? null,
    });
    return Response.json(result);
  } catch (error) {
    console.error("Presign upload error:", error);
    return Response.json(
      { error: error.message || "Unable to prepare upload" },
      { status: uploadErrorStatus(error) },
    );
  }
}
