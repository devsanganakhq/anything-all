/**
 * Shared definitions & SQL builders for Explore Browse Grids.
 * Used by GET /api/explore/browse-grids (public app) and Admin Panel.
 */
import sql from "@/app/api/utils/sql";

export const DEFAULT_BROWSE_GRIDS = [
  {
    grid_key: "country",
    label: "GOLF DESTINATIONS",
    subtitle: "Explore by country",
    is_visible: true,
    display_order: 1,
  },
  {
    grid_key: "course_type",
    label: "COURSE TYPES",
    subtitle: "Explore by course style",
    is_visible: false,
    display_order: 2,
  },
  {
    grid_key: "region",
    label: "REGIONS & COUNTIES",
    subtitle: "Explore by county or region",
    is_visible: false,
    display_order: 3,
  },
  {
    grid_key: "green_fee",
    label: "GREEN FEE GUIDE",
    subtitle: "Explore by typical green fee",
    is_visible: false,
    display_order: 4,
  },
  {
    grid_key: "holes_format",
    label: "COURSE FORMATS",
    subtitle: "Explore by holes & multi-course clubs",
    is_visible: false,
    display_order: 5,
  },
  {
    grid_key: "continent",
    label: "WORLD REGIONS",
    subtitle: "Explore by continent",
    is_visible: false,
    display_order: 6,
  },
];

export const CONTINENT_COUNTRY_MAP = {
  "britain-ireland": {
    title: "Britain & Ireland",
    icon: "🇬🇧",
    countries: [
      "england",
      "scotland",
      "wales",
      "ireland",
      "northern ireland",
      "republic of ireland",
      "united kingdom",
      "uk",
      "isle of man",
      "jersey",
      "guernsey",
      "channel islands",
    ],
  },
  europe: {
    title: "Continental Europe",
    icon: "🇪🇺",
    countries: [
      "france",
      "spain",
      "portugal",
      "italy",
      "germany",
      "netherlands",
      "holland",
      "belgium",
      "switzerland",
      "austria",
      "sweden",
      "norway",
      "denmark",
      "finland",
      "iceland",
      "greece",
      "turkey",
      "czech republic",
      "czechia",
      "poland",
      "hungary",
      "croatia",
      "slovenia",
      "slovakia",
      "estonia",
      "latvia",
      "lithuania",
      "luxembourg",
      "bulgaria",
      "romania",
      "cyprus",
      "malta",
    ],
  },
  "north-america": {
    title: "North America",
    icon: "🌎",
    countries: [
      "usa",
      "united states",
      "united states of america",
      "canada",
      "mexico",
      "bermuda",
      "bahamas",
      "dominican republic",
      "barbados",
      "jamaica",
      "puerto rico",
      "costa rica",
    ],
  },
  oceania: {
    title: "Australia & NZ",
    icon: "🌏",
    countries: ["australia", "new zealand", "fiji"],
  },
  asia: {
    title: "Asia",
    icon: "🏯",
    countries: [
      "japan",
      "south korea",
      "korea",
      "china",
      "thailand",
      "vietnam",
      "singapore",
      "malaysia",
      "indonesia",
      "india",
      "philippines",
      "taiwan",
      "hong kong",
      "sri lanka",
    ],
  },
  "middle-east-africa": {
    title: "Middle East & Africa",
    icon: "🌍",
    countries: [
      "uae",
      "united arab emirates",
      "dubai",
      "abu dhabi",
      "saudi arabia",
      "qatar",
      "oman",
      "bahrain",
      "south africa",
      "morocco",
      "egypt",
      "kenya",
      "mauritius",
      "tunisia",
      "namibia",
      "zimbabwe",
    ],
  },
};

const COURSE_TYPE_ICONS = {
  links: "🌊",
  heathland: "🌿",
  parkland: "🌳",
  moorland: "⛰️",
  downland: "🏞️",
  clifftop: "🪨",
  coastal: "🏖️",
  woodland: "🌲",
  desert: "🏜️",
  mountain: "🏔️",
  resort: "⛳",
};

export function continentSqlCase(colExpr = "country") {
  const parts = Object.entries(CONTINENT_COUNTRY_MAP).map(([key, cfg]) => {
    const list = cfg.countries.map((c) => `'${c.replace(/'/g, "''")}'`).join(",");
    return `WHEN LOWER(TRIM(${colExpr})) IN (${list}) THEN '${key}'`;
  });
  return `CASE ${parts.join(" ")} ELSE NULL END`;
}

export async function loadExploreGridConfigs(db = sql) {
  try {
    const [existsRow] = await db(
      `SELECT to_regclass('public.explore_browse_grids') IS NOT NULL AS ok`,
    );
    if (!existsRow?.ok) return DEFAULT_BROWSE_GRIDS;
    const rows = await db(
      `SELECT grid_key, label, subtitle, is_visible, display_order, updated_by, updated_at
       FROM explore_browse_grids
       ORDER BY display_order ASC, grid_key ASC`,
    );
    if (!rows.length) return DEFAULT_BROWSE_GRIDS;
    const byKey = new Map(rows.map((r) => [r.grid_key, r]));
    const merged = [
      ...rows,
      ...DEFAULT_BROWSE_GRIDS.filter((d) => !byKey.has(d.grid_key)),
    ];
    merged.sort((a, b) => (a.display_order ?? 99) - (b.display_order ?? 99));
    return merged;
  } catch {
    return DEFAULT_BROWSE_GRIDS;
  }
}

export async function loadBrowseGridItems(gridKey, db = sql) {
  if (gridKey === "country") {
    const rows = await db(`
      WITH destinations AS (
        SELECT CASE
          WHEN LOWER(TRIM(country)) IN ('usa','united states','united states of america') THEN 'USA'
          WHEN LOWER(TRIM(country)) IN ('uae','united arab emirates') THEN 'UAE'
          ELSE TRIM(country)
        END AS country
        FROM courses
        WHERE country IS NOT NULL AND TRIM(country) <> '' AND COALESCE(is_hidden, false) = false
        UNION ALL
        SELECT 'Hawaii'
        FROM courses
        WHERE LOWER(TRIM(country)) IN ('usa','united states','united states of america')
          AND LOWER(TRIM(region)) = 'hawaii'
          AND COALESCE(is_hidden, false) = false
      )
      SELECT country, COUNT(*)::int AS course_count
      FROM destinations
      GROUP BY country
      ORDER BY course_count DESC, country ASC
    `);
    return rows.map((r) => ({
      id: `country:${r.country}`,
      title: r.country,
      country: r.country,
      course_count: r.course_count,
      filterKey: "country",
      filterValue: r.country,
    }));
  }

  if (gridKey === "course_type") {
    const rows = await db(`
      SELECT INITCAP(LOWER(TRIM(course_type))) AS label,
             COUNT(*)::int AS course_count
      FROM courses
      WHERE NULLIF(TRIM(COALESCE(course_type, '')), '') IS NOT NULL
        AND COALESCE(is_hidden, false) = false
      GROUP BY INITCAP(LOWER(TRIM(course_type)))
      ORDER BY course_count DESC, label ASC
      LIMIT 12
    `);
    return rows.map((r) => ({
      id: `type:${r.label.toLowerCase()}`,
      title: r.label,
      icon: COURSE_TYPE_ICONS[r.label.toLowerCase()] || "⛳",
      course_count: r.course_count,
      filterKey: "type",
      filterValue: r.label,
    }));
  }

  if (gridKey === "region") {
    const rows = await db(`
      SELECT area_name,
             filter_key,
             MIN(country) AS country,
             COUNT(*)::int AS course_count
      FROM (
        SELECT
          CASE
            WHEN NULLIF(TRIM(COALESCE(county, '')), '') IS NOT NULL THEN TRIM(county)
            ELSE TRIM(region)
          END AS area_name,
          CASE
            WHEN NULLIF(TRIM(COALESCE(county, '')), '') IS NOT NULL THEN 'county'
            ELSE 'region'
          END AS filter_key,
          CASE
            WHEN LOWER(TRIM(country)) IN ('usa','united states','united states of america') THEN 'USA'
            WHEN LOWER(TRIM(country)) IN ('uae','united arab emirates') THEN 'UAE'
            ELSE TRIM(country)
          END AS country
        FROM courses
        WHERE COALESCE(is_hidden, false) = false
          AND (NULLIF(TRIM(COALESCE(county, '')), '') IS NOT NULL
            OR NULLIF(TRIM(COALESCE(region, '')), '') IS NOT NULL)
      ) sub
      GROUP BY area_name, filter_key
      ORDER BY course_count DESC, area_name ASC
      LIMIT 12
    `);
    return rows.map((r) => ({
      id: `${r.filter_key}:${r.area_name.toLowerCase()}`,
      title: r.area_name,
      country: r.country,
      course_count: r.course_count,
      filterKey: r.filter_key,
      filterValue: r.area_name,
    }));
  }

  if (gridKey === "green_fee") {
    const [colCheck] = await db(
      `SELECT COUNT(*)::int AS cnt FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'courses'
         AND column_name IN ('min_18h_green_fee', 'max_18h_green_fee')`,
    );
    if ((colCheck?.cnt || 0) < 2) return [];
    const [counts] = await db(`
      SELECT
        COUNT(*) FILTER (WHERE fee > 0 AND fee < 75)::int AS under_75,
        COUNT(*) FILTER (WHERE fee >= 75 AND fee < 150)::int AS band_75_150,
        COUNT(*) FILTER (WHERE fee >= 150 AND fee <= 250)::int AS band_150_250,
        COUNT(*) FILTER (WHERE fee > 250)::int AS band_250_plus
      FROM (
        SELECT COALESCE(min_18h_green_fee, max_18h_green_fee) AS fee
        FROM courses
        WHERE COALESCE(is_hidden, false) = false
          AND COALESCE(min_18h_green_fee, max_18h_green_fee) IS NOT NULL
      ) fees
    `);
    const bands = [
      { id: "fee:under-75", title: "Under £75", icon: "💷", filterValue: "under-75", course_count: counts?.under_75 || 0 },
      { id: "fee:75-150", title: "£75 – £150", icon: "💷", filterValue: "75-150", course_count: counts?.band_75_150 || 0 },
      { id: "fee:150-250", title: "£150 – £250", icon: "🏅", filterValue: "150-250", course_count: counts?.band_150_250 || 0 },
      { id: "fee:250-plus", title: "£250+ Bucket List", icon: "👑", filterValue: "250-plus", course_count: counts?.band_250_plus || 0 },
    ];
    return bands
      .filter((b) => b.course_count > 0)
      .map((b) => ({ ...b, filterKey: "feeBand" }));
  }

  if (gridKey === "holes_format") {
    const [counts] = await db(`
      SELECT
        COUNT(*) FILTER (WHERE holes = 9)::int AS nine_hole,
        COUNT(*) FILTER (WHERE holes = 18)::int AS eighteen_hole,
        COUNT(*) FILTER (WHERE holes >= 27)::int AS twenty_seven_plus,
        COUNT(*) FILTER (
          WHERE NULLIF(TRIM(COALESCE(hl_club_id, '')), '') IS NOT NULL
            AND LOWER(TRIM(hl_club_id)) IN (
              SELECT LOWER(TRIM(hl_club_id))
              FROM courses
              WHERE COALESCE(is_hidden, false) = false
                AND NULLIF(TRIM(COALESCE(hl_club_id, '')), '') IS NOT NULL
              GROUP BY LOWER(TRIM(hl_club_id))
              HAVING COUNT(*) > 1
            )
        )::int AS multi_course
      FROM courses
      WHERE COALESCE(is_hidden, false) = false
    `);
    const formats = [
      { id: "fmt:9-hole", title: "9-Hole Gems", icon: "⛳", filterValue: "9-hole", course_count: counts?.nine_hole || 0 },
      { id: "fmt:18-hole", title: "Classic 18-Hole", icon: "🏌️", filterValue: "18-hole", course_count: counts?.eighteen_hole || 0 },
      { id: "fmt:multi-course", title: "Multi-Course Clubs", icon: "🏛️", filterValue: "multi-course", course_count: counts?.multi_course || 0 },
      { id: "fmt:27-plus", title: "27+ Hole Courses", icon: "🗺️", filterValue: "27-plus", course_count: counts?.twenty_seven_plus || 0 },
    ];
    return formats
      .filter((f) => f.course_count > 0)
      .map((f) => ({ ...f, filterKey: "format" }));
  }

  if (gridKey === "continent") {
    const caseExpr = continentSqlCase("country");
    const rows = await db(`
      SELECT continent_key, COUNT(*)::int AS course_count
      FROM (
        SELECT ${caseExpr} AS continent_key
        FROM courses
        WHERE COALESCE(is_hidden, false) = false
          AND NULLIF(TRIM(COALESCE(country, '')), '') IS NOT NULL
      ) sub
      WHERE continent_key IS NOT NULL
      GROUP BY continent_key
      ORDER BY course_count DESC
    `);
    return rows
      .filter((r) => CONTINENT_COUNTRY_MAP[r.continent_key])
      .map((r) => {
        const cfg = CONTINENT_COUNTRY_MAP[r.continent_key];
        return {
          id: `continent:${r.continent_key}`,
          title: cfg.title,
          icon: cfg.icon,
          course_count: r.course_count,
          filterKey: "continent",
          filterValue: r.continent_key,
        };
      });
  }

  return [];
}
