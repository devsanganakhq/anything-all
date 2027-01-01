/**
 * Shared generator for Heathland Links canonical IDs:
 *   hl_club_id:   <ISO3>-C00001  (reused for multiple courses at the same club)
 *   hl_course_id: <ISO3>-00001   (unique per course)
 */

const COUNTRY_PREFIXES = {
  england: "ENG",
  scotland: "SCO",
  wales: "WAL",
  "northern ireland": "NIR",
  ireland: "IRL",
  "republic of ireland": "IRL",
  "united kingdom": "GBR",
  uk: "GBR",
  usa: "USA",
  "united states": "USA",
  "united states of america": "USA",
  us: "USA",
  uae: "UAE",
  "united arab emirates": "UAE",
  dubai: "UAE",
  spain: "ESP",
  portugal: "POR",
  france: "FRA",
  australia: "AUS",
  "new zealand": "NZL",
  "south africa": "ZAF",
  canada: "CAN",
  japan: "JPN",
  germany: "DEU",
  italy: "ITA",
  netherlands: "NLD",
  holland: "NLD",
  sweden: "SWE",
  norway: "NOR",
  denmark: "DEN",
  switzerland: "CHE",
  austria: "AUT",
  belgium: "BEL",
  iceland: "ISL",
  finland: "FIN",
  greece: "GRC",
  turkey: "TUR",
  morocco: "MAR",
  mexico: "MEX",
  thailand: "THA",
  "south korea": "KOR",
  korea: "KOR",
  china: "CHN",
  india: "IND",
  singapore: "SGP",
  malaysia: "MYS",
  indonesia: "IDN",
  vietnam: "VNM",
  brazil: "BRA",
  argentina: "ARG",
  chile: "CHL",
  cyprus: "CYP",
  malta: "MLT",
  czechia: "CZE",
  "czech republic": "CZE",
  poland: "POL",
  hungary: "HUN",
  croatia: "HRV",
  bulgaria: "BGR",
  slovenia: "SVN",
  estonia: "EST",
  latvia: "LVA",
  lithuania: "LTU",
  mauritius: "MUS",
  seychelles: "SYC",
  barbados: "BRB",
  bahamas: "BHS",
  bermuda: "BMU",
  "dominican republic": "DOM",
  jamaica: "JAM",
  "puerto rico": "PRI",
  "isle of man": "IMN",
  jersey: "JEY",
  guernsey: "GGY",
};

const VALID_COURSE_TYPES = new Map([
  ["links", "Links"],
  ["heathland", "Heathland"],
  ["parkland", "Parkland"],
  ["downland", "Downland"],
  ["moorland", "Moorland"],
  ["desert", "Desert"],
  ["cliff/coastal", "Cliff/Coastal"],
  ["clifftop", "Clifftop"],
  ["woodland", "Woodland"],
  ["mountain", "Mountain"],
  ["resort", "Resort"],
  ["other", "Other"],
]);

export function normalizeCourseType(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  return VALID_COURSE_TYPES.get(s.toLowerCase()) || s;
}

export function countryCodePrefix(country) {
  const clean = String(country || "").trim().toLowerCase();
  if (!clean) return "GLF";
  if (COUNTRY_PREFIXES[clean]) return COUNTRY_PREFIXES[clean];
  const letters = clean.replace(/[^a-z]/g, "").toUpperCase();
  return (letters.slice(0, 3) || "GLF").padEnd(3, "X");
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Generates unique `hl_course_id` and `hl_club_id` using the same `<ISO3>-00001` /
 * `<ISO3>-C00001` convention as the master bulk uploads.
 *
 * - If `existingHlClubId` is provided, preserves it.
 * - Else if another course at the same `(club_name, country)` already has an
 *   `hl_club_id`, reuses that `hl_club_id`.
 * - Otherwise allocates the next sequential `<PREFIX>-C00001`.
 * - If `existingHlCourseId` is provided, preserves it; otherwise allocates the
 *   next sequential `<PREFIX>-00001`, checking for uniqueness.
 */
export async function resolveCourseAndClubIds(
  tx,
  { clubName, country, existingHlCourseId = null, existingHlClubId = null, allocated = null } = {},
) {
  const prefix = countryCodePrefix(country);
  const esc = escapeRegex(prefix);
  const usedCourseIds = allocated?.courseIds || null;
  const usedClubIds = allocated?.clubIds || null;
  const clubByKey = allocated?.clubByKey || null;
  const clubKey =
    clubName && country
      ? `${String(clubName).trim().toLowerCase()}|${String(country).trim().toLowerCase()}`
      : null;

  // Serialize ID allocation per country prefix to avoid concurrent collisions
  await tx(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`course_ids:${prefix}`]);

  // 1. Resolve hl_club_id
  let hlClubId = String(existingHlClubId || "").trim() || null;
  if (!hlClubId && clubKey && clubByKey?.has(clubKey)) {
    hlClubId = clubByKey.get(clubKey);
  }
  if (!hlClubId && clubName && country) {
    const match = await tx(
      `SELECT hl_club_id
         FROM courses
        WHERE LOWER(TRIM(COALESCE(club_name, ''))) = LOWER(TRIM($1))
          AND LOWER(TRIM(COALESCE(country, ''))) = LOWER(TRIM($2))
          AND NULLIF(TRIM(COALESCE(hl_club_id, '')), '') IS NOT NULL
        ORDER BY id ASC
        LIMIT 1`,
      [clubName, country],
    );
    if (match.length && match[0].hl_club_id) {
      hlClubId = String(match[0].hl_club_id).trim();
    }
  }
  if (!hlClubId) {
    const [row] = await tx(
      `SELECT COALESCE(MAX(SUBSTRING(hl_club_id FROM $1)::int), 0) AS max_num
         FROM courses
        WHERE hl_club_id ~ $2`,
      [`^${esc}-C([0-9]+)$`, `^${esc}-C[0-9]+$`],
    );
    let nextClub = Number(row?.max_num || 0) + 1;
    while (true) {
      const candidate = `${prefix}-C${String(nextClub).padStart(5, "0")}`;
      if (usedClubIds?.has(candidate)) {
        nextClub++;
        continue;
      }
      const clash = await tx(`SELECT 1 FROM courses WHERE hl_club_id = $1 LIMIT 1`, [candidate]);
      if (!clash.length) {
        hlClubId = candidate;
        break;
      }
      nextClub++;
    }
  }
  if (hlClubId) {
    usedClubIds?.add(hlClubId);
    if (clubKey) clubByKey?.set(clubKey, hlClubId);
  }

  // 2. Resolve hl_course_id
  let hlCourseId = String(existingHlCourseId || "").trim() || null;
  if (!hlCourseId) {
    const [row] = await tx(
      `SELECT COALESCE(MAX(SUBSTRING(hl_course_id FROM $1)::int), 0) AS max_num
         FROM courses
        WHERE hl_course_id ~ $2`,
      [`^${esc}-([0-9]+)$`, `^${esc}-[0-9]+$`],
    );
    let nextCourse = Number(row?.max_num || 0) + 1;
    while (true) {
      const candidate = `${prefix}-${String(nextCourse).padStart(5, "0")}`;
      if (usedCourseIds?.has(candidate)) {
        nextCourse++;
        continue;
      }
      const clash = await tx(`SELECT 1 FROM courses WHERE hl_course_id = $1 LIMIT 1`, [candidate]);
      if (!clash.length) {
        hlCourseId = candidate;
        break;
      }
      nextCourse++;
    }
  }
  if (hlCourseId) {
    usedCourseIds?.add(hlCourseId);
  }

  return { hlCourseId, hlClubId };
}
