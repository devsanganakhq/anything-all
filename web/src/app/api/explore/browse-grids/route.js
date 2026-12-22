/**
 * GET /api/explore/browse-grids
 *
 * Returns all currently visible Explore Browse Grids (controlled via Admin Panel)
 * in their configured display order, populated with live course counts from DB.
 */
import sql from "@/app/api/utils/sql";
import {
  loadExploreGridConfigs,
  loadBrowseGridItems,
} from "@/app/api/utils/exploreBrowseGrids";

export async function GET() {
  try {
    const configs = await loadExploreGridConfigs(sql);
    const visibleConfigs = configs.filter((g) => g.is_visible !== false);

    const grids = await Promise.all(
      visibleConfigs.map(async (cfg) => {
        const items = await loadBrowseGridItems(cfg.grid_key, sql);
        return {
          key: cfg.grid_key,
          label: cfg.label,
          subtitle: cfg.subtitle,
          display_order: cfg.display_order,
          items,
        };
      }),
    );

    // Hide grids that have zero matching courses in the current catalog
    const nonEmpty = grids.filter((g) => g.items.length > 0);
    return Response.json(
      { grids: nonEmpty },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Explore browse grids error:", error);
    return Response.json(
      { error: "Unable to load explore browse grids" },
      { status: 500 },
    );
  }
}
