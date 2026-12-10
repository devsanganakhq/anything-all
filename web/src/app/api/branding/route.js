/** GET /api/branding — public: the default image for lists and courses without one. */
import sql from "@/app/api/utils/sql";
import { brandingService } from "@/app/api/utils/branding";

export async function GET() {
  try {
    const service = brandingService(sql);
    const current = await service.current();
    const slots = await service.slots();
    return Response.json(
      // defaultCourseImage is what the previous app build reads.
      { defaultListingImage: current, defaultCourseImage: current, slots },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("GET /api/branding", { name: error?.name, code: error?.code });
    // An error (not "no custom image") makes the app keep what it has cached.
    return Response.json({ error: "Unable to load branding" }, { status: 500 });
  }
}
