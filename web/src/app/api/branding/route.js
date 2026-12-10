/** GET /api/branding — public: which default course image the app should show. */
import sql from "@/app/api/utils/sql";
import { brandingService } from "@/app/api/utils/branding";

export async function GET() {
  try {
    return Response.json(
      { defaultCourseImage: await brandingService(sql).current() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("GET /api/branding", { name: error?.name, code: error?.code });
    // An error (not "no custom image") makes the app keep what it has cached.
    return Response.json({ error: "Unable to load branding" }, { status: 500 });
  }
}
