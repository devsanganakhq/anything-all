import { Hono } from "hono";
import { getClientIp, getUserAgent, requireAdmin } from "../security/session.js";
import { writeAuditLog } from "../security/audit.js";

const DEFAULT_GRIDS = [
  {
    grid_key: "country",
    label: "GOLF DESTINATIONS",
    subtitle: "Explore by country",
    is_visible: true,
    display_order: 1,
    description: "Browse courses grouped by country (England, Scotland, Ireland, Wales, etc.).",
  },
  {
    grid_key: "course_type",
    label: "COURSE TYPES",
    subtitle: "Explore by course style",
    is_visible: true,
    display_order: 2,
    description: "Browse by course style (Links, Heathland, Parkland, Moorland, etc.).",
  },
  {
    grid_key: "region",
    label: "REGIONS & COUNTIES",
    subtitle: "Explore by county or region",
    is_visible: true,
    display_order: 3,
    description: "Browse top counties and golf regions by course count.",
  },
  {
    grid_key: "green_fee",
    label: "GREEN FEE GUIDE",
    subtitle: "Explore by typical green fee",
    is_visible: true,
    display_order: 4,
    description: "Browse by green fee tiers (Under £75, £75–£150, £150–£250, £250+).",
  },
  {
    grid_key: "holes_format",
    label: "COURSE FORMATS",
    subtitle: "Explore by holes & multi-course clubs",
    is_visible: true,
    display_order: 5,
    description: "Browse 9-Hole Gems, Classic 18-Hole, Multi-Course Clubs, and 27+ Hole layouts.",
  },
  {
    grid_key: "continent",
    label: "WORLD REGIONS",
    subtitle: "Explore by continent",
    is_visible: true,
    display_order: 6,
    description: "Browse courses grouped by continent (Britain & Ireland, Europe, North America, etc.).",
  },
];

const DEFAULT_BY_KEY = Object.fromEntries(DEFAULT_GRIDS.map((g) => [g.grid_key, g]));
const VALID_KEYS = new Set(DEFAULT_GRIDS.map((g) => g.grid_key));

const CONTINENT_CASE = `CASE
  WHEN LOWER(TRIM(country)) IN ('england','scotland','wales','ireland','northern ireland','republic of ireland','united kingdom','uk','isle of man','jersey','guernsey','channel islands') THEN 'Britain & Ireland'
  WHEN LOWER(TRIM(country)) IN ('france','spain','portugal','italy','germany','netherlands','holland','belgium','switzerland','austria','sweden','norway','denmark','finland','iceland','greece','turkey','czech republic','czechia','poland','hungary','croatia','slovenia','slovakia','estonia','latvia','lithuania','luxembourg','bulgaria','romania','cyprus','malta') THEN 'Continental Europe'
  WHEN LOWER(TRIM(country)) IN ('usa','united states','united states of america','canada','mexico','bermuda','bahamas','dominican republic','barbados','jamaica','puerto rico','costa rica') THEN 'North America'
  WHEN LOWER(TRIM(country)) IN ('australia','new zealand','fiji') THEN 'Australia & NZ'
  WHEN LOWER(TRIM(country)) IN ('japan','south korea','korea','china','thailand','vietnam','singapore','malaysia','indonesia','india','philippines','taiwan','hong kong','sri lanka') THEN 'Asia'
  WHEN LOWER(TRIM(country)) IN ('uae','united arab emirates','dubai','abu dhabi','saudi arabia','qatar','oman','bahrain','south africa','morocco','egypt','kenya','mauritius','tunisia','namibia','zimbabwe') THEN 'Middle East & Africa'
  ELSE NULL END`;

async function ensureTable(sql) {
  const [exists] = await sql(
    `SELECT to_regclass('public.explore_browse_grids') IS NOT NULL AS ok`,
  );
  if (!exists?.ok) {
    await sql(`
      CREATE TABLE IF NOT EXISTS explore_browse_grids (
        grid_key TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        subtitle TEXT NOT NULL,
        is_visible BOOLEAN NOT NULL DEFAULT true,
        display_order INTEGER NOT NULL DEFAULT 0,
        updated_by TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
  }
  for (const g of DEFAULT_GRIDS) {
    await sql(
      `INSERT INTO explore_browse_grids (grid_key, label, subtitle, is_visible, display_order)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (grid_key) DO NOTHING`,
      [g.grid_key, g.label, g.subtitle, g.is_visible, g.display_order],
    );
  }
}

async function computeGridPreview(sql, gridKey) {
  if (gridKey === "country") {
    const rows = await sql(`
      SELECT country AS title, COUNT(*)::int AS count FROM (
        SELECT CASE
          WHEN LOWER(TRIM(country)) IN ('usa','united states','united states of america') THEN 'USA'
          WHEN LOWER(TRIM(country)) IN ('uae','united arab emirates') THEN 'UAE'
          ELSE TRIM(country)
        END AS country
        FROM courses WHERE country IS NOT NULL AND TRIM(country) <> '' AND COALESCE(is_hidden, false) = false
      ) sub GROUP BY country ORDER BY count DESC, country ASC
    `);
    return {
      tileCount: rows.length,
      courseCount: rows.reduce((s, r) => s + r.count, 0),
      preview: rows.slice(0, 6),
    };
  }

  if (gridKey === "course_type") {
    const rows = await sql(`
      SELECT INITCAP(LOWER(TRIM(course_type))) AS title, COUNT(*)::int AS count
      FROM courses
      WHERE NULLIF(TRIM(COALESCE(course_type, '')), '') IS NOT NULL AND COALESCE(is_hidden, false) = false
      GROUP BY INITCAP(LOWER(TRIM(course_type)))
      ORDER BY count DESC, title ASC
      LIMIT 12
    `);
    return {
      tileCount: rows.length,
      courseCount: rows.reduce((s, r) => s + r.count, 0),
      preview: rows.slice(0, 6),
    };
  }

  if (gridKey === "region") {
    const rows = await sql(`
      SELECT area AS title, COUNT(*)::int AS count FROM (
        SELECT COALESCE(NULLIF(TRIM(county), ''), NULLIF(TRIM(region), '')) AS area
        FROM courses WHERE COALESCE(is_hidden, false) = false
      ) sub WHERE area IS NOT NULL GROUP BY area ORDER BY count DESC, area ASC LIMIT 12
    `);
    return {
      tileCount: rows.length,
      courseCount: rows.reduce((s, r) => s + r.count, 0),
      preview: rows.slice(0, 6),
    };
  }

  if (gridKey === "green_fee") {
    const [colCheck] = await sql(
      `SELECT COUNT(*)::int AS cnt FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'courses'
         AND column_name IN ('min_18h_green_fee', 'max_18h_green_fee')`,
    );
    if ((colCheck?.cnt || 0) < 2) {
      return { tileCount: 0, courseCount: 0, preview: [] };
    }
    const [c] = await sql(`
      SELECT
        COUNT(*) FILTER (WHERE fee > 0 AND fee < 75)::int AS under_75,
        COUNT(*) FILTER (WHERE fee >= 75 AND fee < 150)::int AS b75,
        COUNT(*) FILTER (WHERE fee >= 150 AND fee <= 250)::int AS b150,
        COUNT(*) FILTER (WHERE fee > 250)::int AS b250
      FROM (
        SELECT COALESCE(min_18h_green_fee, max_18h_green_fee) AS fee
        FROM courses WHERE COALESCE(is_hidden, false) = false
          AND COALESCE(min_18h_green_fee, max_18h_green_fee) IS NOT NULL
      ) t
    `);
    const rows = [
      { title: "Under £75", count: c?.under_75 || 0 },
      { title: "£75 – £150", count: c?.b75 || 0 },
      { title: "£150 – £250", count: c?.b150 || 0 },
      { title: "£250+ Bucket List", count: c?.b250 || 0 },
    ].filter((r) => r.count > 0);
    return {
      tileCount: rows.length,
      courseCount: rows.reduce((s, r) => s + r.count, 0),
      preview: rows,
    };
  }

  if (gridKey === "holes_format") {
    const [c] = await sql(`
      SELECT
        COUNT(*) FILTER (WHERE holes = 9)::int AS h9,
        COUNT(*) FILTER (WHERE holes = 18)::int AS h18,
        COUNT(*) FILTER (WHERE holes >= 27)::int AS h27,
        COUNT(*) FILTER (
          WHERE NULLIF(TRIM(COALESCE(hl_club_id, '')), '') IS NOT NULL
            AND LOWER(TRIM(hl_club_id)) IN (
              SELECT LOWER(TRIM(hl_club_id)) FROM courses
              WHERE COALESCE(is_hidden, false) = false
                AND NULLIF(TRIM(COALESCE(hl_club_id, '')), '') IS NOT NULL
              GROUP BY LOWER(TRIM(hl_club_id)) HAVING COUNT(*) > 1
            )
        )::int AS multi
      FROM courses WHERE COALESCE(is_hidden, false) = false
    `);
    const rows = [
      { title: "9-Hole Gems", count: c?.h9 || 0 },
      { title: "Classic 18-Hole", count: c?.h18 || 0 },
      { title: "Multi-Course Clubs", count: c?.multi || 0 },
      { title: "27+ Hole Courses", count: c?.h27 || 0 },
    ].filter((r) => r.count > 0);
    return {
      tileCount: rows.length,
      courseCount: rows.reduce((s, r) => s + r.count, 0),
      preview: rows,
    };
  }

  if (gridKey === "continent") {
    const rows = await sql(`
      SELECT area AS title, COUNT(*)::int AS count FROM (
        SELECT ${CONTINENT_CASE} AS area
        FROM courses WHERE COALESCE(is_hidden, false) = false AND NULLIF(TRIM(COALESCE(country, '')), '') IS NOT NULL
      ) sub WHERE area IS NOT NULL GROUP BY area ORDER BY count DESC
    `);
    return {
      tileCount: rows.length,
      courseCount: rows.reduce((s, r) => s + r.count, 0),
      preview: rows.slice(0, 6),
    };
  }

  return { tileCount: 0, courseCount: 0, preview: [] };
}

export function createExploreGridsRoutes({ sql }) {
  const app = new Hono();
  app.use("*", requireAdmin(sql));

  async function loadAll() {
    await ensureTable(sql);
    const rows = await sql(
      `SELECT grid_key, label, subtitle, is_visible, display_order, updated_by, updated_at
       FROM explore_browse_grids
       ORDER BY display_order ASC, grid_key ASC`,
    );
    const enriched = await Promise.all(
      rows.map(async (r) => {
        const stats = await computeGridPreview(sql, r.grid_key);
        return {
          ...r,
          description: DEFAULT_BY_KEY[r.grid_key]?.description || "",
          ...stats,
        };
      }),
    );
    return enriched;
  }

  app.get("/", async (c) => {
    const grids = await loadAll();
    return c.json({ grids });
  });

  app.put("/reorder", async (c) => {
    const body = await c.req.json().catch(() => null);
    const order = Array.isArray(body?.order) ? body.order : [];
    const cleaned = [...new Set(order.filter((k) => VALID_KEYS.has(k)))];
    if (!cleaned.length) {
      return c.json(
        { error: "INVALID_INPUT", message: "A valid list of grid keys is required." },
        400,
      );
    }

    await ensureTable(sql);
    const admin = c.get("admin");
    await sql.transaction(async (tx) => {
      const before = await tx(
        `SELECT grid_key, display_order FROM explore_browse_grids ORDER BY display_order ASC`,
      );
      for (let i = 0; i < cleaned.length; i++) {
        await tx(
          `UPDATE explore_browse_grids
           SET display_order = $2, updated_by = $3, updated_at = NOW()
           WHERE grid_key = $1`,
          [cleaned[i], i + 1, admin?.email || null],
        );
      }
      await writeAuditLog(tx, {
        admin,
        action: "explore_grids_reordered",
        targetType: "explore_browse_grids",
        targetId: "all",
        previousValue: before.map((b) => b.grid_key),
        newValue: cleaned,
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });
    });

    return c.json({ grids: await loadAll() });
  });

  app.patch("/:key", async (c) => {
    const key = c.req.param("key");
    if (!VALID_KEYS.has(key)) {
      return c.json({ error: "NOT_FOUND", message: "Unknown browse grid." }, 404);
    }
    const body = await c.req.json().catch(() => ({}));
    const hasVisible = typeof body?.is_visible === "boolean";
    const hasLabel = typeof body?.label === "string" && body.label.trim().length > 0;
    const hasSubtitle = typeof body?.subtitle === "string" && body.subtitle.trim().length > 0;

    if (!hasVisible && !hasLabel && !hasSubtitle) {
      return c.json(
        { error: "INVALID_INPUT", message: "Provide is_visible, label, or subtitle to update." },
        400,
      );
    }

    await ensureTable(sql);
    const admin = c.get("admin");
    let updatedRow;
    await sql.transaction(async (tx) => {
      const [before] = await tx(
        `SELECT grid_key, label, subtitle, is_visible, display_order
         FROM explore_browse_grids WHERE grid_key = $1 FOR UPDATE`,
        [key],
      );
      const nextVisible = hasVisible ? body.is_visible : before.is_visible;
      const nextLabel = hasLabel ? body.label.trim().slice(0, 60) : before.label;
      const nextSubtitle = hasSubtitle ? body.subtitle.trim().slice(0, 100) : before.subtitle;

      const [after] = await tx(
        `UPDATE explore_browse_grids
         SET is_visible = $2, label = $3, subtitle = $4, updated_by = $5, updated_at = NOW()
         WHERE grid_key = $1
         RETURNING grid_key, label, subtitle, is_visible, display_order, updated_by, updated_at`,
        [key, nextVisible, nextLabel, nextSubtitle, admin?.email || null],
      );
      updatedRow = after;

      await writeAuditLog(tx, {
        admin,
        action:
          hasVisible && before.is_visible !== nextVisible
            ? nextVisible
              ? "explore_grid_shown"
              : "explore_grid_hidden"
            : "explore_grid_updated",
        targetType: "explore_browse_grids",
        targetId: key,
        previousValue: {
          is_visible: before.is_visible,
          label: before.label,
          subtitle: before.subtitle,
        },
        newValue: {
          is_visible: after.is_visible,
          label: after.label,
          subtitle: after.subtitle,
        },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });
    });

    return c.json({ grid: updatedRow, grids: await loadAll() });
  });

  return app;
}
