import { CONTINENT_COUNTRY_MAP } from "@/app/api/utils/exploreBrowseGrids";

// Canonical database countries are preserved; Hawaii is a destination within USA.
export function courseScope(searchParams, alias = "", start = 1) {
  const col = (name) => `${alias ? `${alias}.` : ""}${name}`;
  const conditions = [`COALESCE(${col("is_hidden")}, false) = false`],
    params = [];
  const add = (condition, value) => {
    conditions.push(condition.replaceAll("?", `$${start + params.length}`));
    params.push(value);
  };
  let country = (searchParams.get("country") || "").trim();
  let region = (searchParams.get("region") || "").trim();
  const county = (searchParams.get("county") || "").trim();
  const continent = (searchParams.get("continent") || "").trim().toLowerCase();
  const format = (searchParams.get("format") || "").trim().toLowerCase();
  const feeBand = (searchParams.get("feeBand") || "").trim().toLowerCase();

  if (country.toLowerCase() === "hawaii") {
    country = "USA";
    region = "Hawaii";
  }
  if (
    ["usa", "united states", "united states of america"].includes(
      country.toLowerCase(),
    )
  ) {
    conditions.push(
      `LOWER(TRIM(${col("country")})) IN ('usa','united states','united states of america')`,
    );
  } else if (["uae", "united arab emirates"].includes(country.toLowerCase())) {
    conditions.push(
      `LOWER(TRIM(${col("country")})) IN ('uae','united arab emirates')`,
    );
  } else if (country) add(`LOWER(TRIM(${col("country")})) = LOWER(?)`, country);
  if (region) add(`LOWER(TRIM(${col("region")})) = LOWER(?)`, region);
  if (county) add(`LOWER(TRIM(${col("county")})) = LOWER(?)`, county);

  if (continent && CONTINENT_COUNTRY_MAP[continent]) {
    add(
      `LOWER(TRIM(${col("country")})) = ANY(?::text[])`,
      CONTINENT_COUNTRY_MAP[continent].countries,
    );
  }

  if (format === "9-hole") {
    conditions.push(`${col("holes")} = 9`);
  } else if (format === "18-hole") {
    conditions.push(`${col("holes")} = 18`);
  } else if (format === "27-plus") {
    conditions.push(`${col("holes")} >= 27`);
  } else if (format === "multi-course") {
    conditions.push(
      `NULLIF(TRIM(COALESCE(${col("hl_club_id")}, '')), '') IS NOT NULL AND LOWER(TRIM(${col("hl_club_id")})) IN (SELECT LOWER(TRIM(hl_club_id)) FROM courses WHERE COALESCE(is_hidden, false) = false AND NULLIF(TRIM(COALESCE(hl_club_id, '')), '') IS NOT NULL GROUP BY LOWER(TRIM(hl_club_id)) HAVING COUNT(*) > 1)`,
    );
  }

  const feeExpr = `COALESCE(${col("min_18h_green_fee")}, ${col("max_18h_green_fee")})`;
  if (feeBand === "under-75") {
    conditions.push(`${feeExpr} > 0 AND ${feeExpr} < 75`);
  } else if (feeBand === "75-150") {
    conditions.push(`${feeExpr} >= 75 AND ${feeExpr} < 150`);
  } else if (feeBand === "150-250") {
    conditions.push(`${feeExpr} >= 150 AND ${feeExpr} <= 250`);
  } else if (feeBand === "250-plus") {
    conditions.push(`${feeExpr} > 250`);
  }

  const q = (searchParams.get("q") || "").trim();
  if (q)
    add(
      `(${["name", "club_name", "display_name", "city", "county"].map((k) => `COALESCE(${col(k)},'') ILIKE ?`).join(" OR ")})`,
      `%${q.replace(/[\\%_]/g, "\\$&")}%`,
    );
  const type = (searchParams.get("type") || "").trim();
  if (type) add(`LOWER(TRIM(${col("course_type")})) = LOWER(?)`, type);
  return { conditions, params };
}
export function boundedInteger(value, fallback, max) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 ? Math.min(n, max) : fallback;
}
