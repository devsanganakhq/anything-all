/** GET /api/branding/default-course-image?v=<id> — public image bytes. */
import sql from "@/app/api/utils/sql";
import { brandingService } from "@/app/api/utils/branding";

export async function GET(request) {
  try {
    const image = await brandingService(sql).image(
      new URL(request.url).searchParams.get("v"),
    );
    if (!image) return Response.json({ error: "Not found" }, { status: 404 });
    // The id in the URL never changes content, so it can be cached for good.
    return new Response(image.body, {
      headers: {
        "Content-Type": image.contentType,
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("GET /api/branding/default-course-image", { name: error?.name, code: error?.code });
    return Response.json({ error: "Unable to load image" }, { status: 500 });
  }
}
