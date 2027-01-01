/**
 * Course data for the countries added from the second set of workbooks
 * (Japan, Germany, France, Italy, South Korea, Mexico, Norway, Sweden, Morocco,
 * Channel Islands, Isle of Man, South Africa, China, Malaysia).
 *
 * Two layouts exist. Workbooks built to the Heathland template already carry an
 * hl_course_id; the others carry their own course_id (layout_id for Japan),
 * which is used as the hl_course_id so a re-run never adds a course twice.
 *
 * Every master-sheet row is kept. A row with a problem is never dropped: a bad
 * coordinate is removed from the row and reported, so no wrong pin ever shows.
 */

// Rough national bounding boxes, generous enough for islands and overseas
// outliers. A coordinate outside its box is a data error, not a course.
export const BOUNDS = {
  Japan: { lat: [20, 46], lng: [122, 154] },
  Germany: { lat: [47.2, 55.1], lng: [5.8, 15.1] },
  France: { lat: [41.2, 51.2], lng: [-5.5, 9.8] },
  Italy: { lat: [35.4, 47.2], lng: [6.5, 18.8] },
  "South Korea": { lat: [33, 38.7], lng: [124.5, 131] },
  Mexico: { lat: [14.5, 32.8], lng: [-118.6, -86.5] },
  Norway: { lat: [57.8, 71.3], lng: [4.4, 31.3] },
  Sweden: { lat: [55.2, 69.2], lng: [10.9, 24.3] },
  Morocco: { lat: [21, 36], lng: [-17.2, -0.9] },
  "Channel Islands": { lat: [49.1, 49.8], lng: [-2.8, -2] },
  "Isle of Man": { lat: [54, 54.5], lng: [-4.9, -4.3] },
  "South Africa": { lat: [-35, -22], lng: [16.3, 33] },
  China: { lat: [18, 53.6], lng: [73.4, 135.1] },
  Malaysia: { lat: [0.8, 7.4], lng: [99.5, 119.4] },
};

const A = {
  // Heathland template: hl_course_id column, club and course names ready.
  idCol: "hl_course_id",
  clubId: ["hl_club_id"],
  club: ["club_name"],
  course: ["course_name"],
  display: ["display_name"],
  city: ["town_city"],
  county: ["county"],
  region: ["region"],
  holes: ["holes"],
  par: ["par"],
  website: ["official_website_url"],
  status: ["course_status", "operating_status"],
  type: ["course_type"],
};
const B = {
  // Other workbooks: course_id column, names and places under local headings.
  idCol: "course_id",
  clubId: ["venue_id"],
  club: ["club_name"],
  course: ["course_name"],
  display: [],
  city: ["town_city"],
  county: ["state"],
  region: ["state"],
  holes: ["holes"],
  par: ["par"],
  website: ["official_website", "published_website"],
  status: [],
  type: [],
};

export const NEW_COUNTRY_WORKBOOKS = [
  { key: "japan", file: "japan_database.xlsx", country: "Japan", sheet: "Master_Courses", ...B,
    idCol: "layout_id", club: ["club_name"], course: ["layout_name"], city: [], county: ["prefecture"],
    region: ["prefecture"], holes: ["round_holes"], website: ["published_website"], status: ["current_operation_status"] },
  { key: "germany", file: "germany_database.xlsx", country: "Germany", sheet: "Master_Courses", ...A,
    extraSheets: ["V2_Exclusions"] },
  { key: "france", file: "france.xlsx", country: "France", sheet: "Course_Master", ...A },
  { key: "italy", file: "italy.xlsx", country: "Italy", sheet: "Course_Master", ...A },
  { key: "south_korea", file: "south_korea.xlsx", country: "South Korea", sheet: "Master_Courses", ...B,
    club: ["venue_name_en", "venue_name"], course: ["course_name_en", "course_name", "course_name_ko"],
    city: ["municipality"], county: ["province"], region: ["province"], website: ["website"], type: [] },
  { key: "mexico", file: "mexico_database.xlsx", country: "Mexico", sheet: "Master_Courses", ...B,
    website: ["official_website"] },
  { key: "norway", file: "norway.xlsx", country: "Norway", sheet: "Master_Courses", ...B },
  { key: "sweden", file: "sweden.xlsx", country: "Sweden", sheet: "Master_Courses", ...B },
  { key: "morocco", file: "morocco.xlsx", country: "Morocco", sheet: "Master_Courses", ...B },
  { key: "channel_islands", file: "channel_islands.xlsx", country: "Channel Islands", sheet: "Course_Master", ...A },
  { key: "isle_of_man", file: "Isle_of_man_.xlsx", country: "Isle of Man", sheet: "Course_Master", ...A },
  { key: "south_africa", file: "south_africa_database.xlsx", country: "South Africa", sheet: "Master_Courses", ...A },
  { key: "china", file: "china.xlsx", country: "China", sheet: "Master_Courses", ...B,
    club: ["club_name", "club_name_en"], course: ["course_name", "course_name_en"] },
  { key: "malaysia", file: "malaysia.xlsx", country: "Malaysia", sheet: "Master_Courses", ...B },
];

const text = (value) => {
  if (value === undefined || value === null) return null;
  const t = String(value).replace(/\s+/g, " ").trim();
  return t || null;
};
const first = (row, keys) => {
  for (const key of keys) {
    const t = text(row[key]);
    if (t) return t;
  }
  return null;
};
const intOrNull = (value) => {
  const t = text(value);
  if (!t) return null;
  const n = Number.parseInt(t.replace(/,/g, ""), 10);
  return Number.isFinite(n) ? n : null;
};
const numberOrNull = (value) => {
  const t = text(value);
  if (!t) return null;
  const n = Number.parseFloat(t.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};

/** Golf terrain only; everything else the sheets put here (e.g. "Handicap") is not a terrain. */
export function terrainOf(value) {
  const t = String(value || "").toLowerCase();
  for (const [word, type] of [
    ["links", "Links"], ["heathland", "Heathland"], ["moorland", "Moorland"],
    ["downland", "Downland"], ["desert", "Desert"], ["parkland", "Parkland"],
  ])
    if (t.includes(word)) return type;
  return null;
}

export function statusOf(value) {
  const t = String(value || "").toLowerCase();
  if (/permanent\w*\s+clos|clos\w*\s+permanent|defunct|demolish/.test(t)) return "permanently_closed";
  if (/temporar\w*\s+clos|clos\w*\s+temporar|under renovation|closed during/.test(t)) return "temporarily_closed";
  if (/under construction/.test(t)) return "under_construction";
  return "active";
}

function websiteOf(value) {
  const t = text(value);
  if (!t || /\s/.test(t) || !t.includes(".")) return null;
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}

/**
 * Turn one workbook row into a course row plus the problems found.
 * Returns { course, issues, noCoordinates, coordinateRemoved }.
 */
export function normalizeNewCountryRow(raw, spec, origin = spec.sheet) {
  const issues = [];
  const id = text(raw[spec.idCol]);
  const club = first(raw, spec.club);
  const courseName = first(raw, spec.course);
  const name = courseName || club || first(raw, spec.display);
  if (!id) return { course: null, issues: ["no course id"] };
  if (!name) return { course: null, issues: ["no name"] };

  let latitude = numberOrNull(raw.latitude ?? raw.lat);
  let longitude = numberOrNull(raw.longitude ?? raw.lng);
  let coordinateRemoved = false;
  const bounds = BOUNDS[spec.country];
  if (latitude === 0 && longitude === 0) latitude = longitude = null;
  if (latitude != null && longitude != null) {
    const inside = (lat, lng) =>
      lat >= bounds.lat[0] && lat <= bounds.lat[1] && lng >= bounds.lng[0] && lng <= bounds.lng[1];
    if (!inside(latitude, longitude)) {
      if (inside(longitude, latitude)) {
        [latitude, longitude] = [longitude, latitude];
        issues.push("latitude and longitude were swapped; corrected");
      } else {
        issues.push(`coordinates (${latitude}, ${longitude}) are outside ${spec.country}; removed`);
        latitude = longitude = null;
        coordinateRemoved = true;
      }
    }
  } else if (latitude != null || longitude != null) {
    issues.push("only one of latitude and longitude was given; removed");
    latitude = longitude = null;
    coordinateRemoved = true;
  }

  let holes = intOrNull(first(raw, spec.holes));
  if (holes != null && (holes < 1 || holes > 54)) {
    issues.push(`holes ${holes} is not plausible; left blank`);
    holes = null;
  }
  let par = intOrNull(first(raw, spec.par));
  // Par covers every hole, so a 27-hole complex legitimately has par 108.
  const parLimit = holes && holes > 18 ? Math.round(holes * 5.5) : 90;
  if (par != null && (par < 3 || par > parLimit)) {
    issues.push(`par ${par} is not plausible; left blank`);
    par = null;
  }

  const display =
    first(raw, spec.display) ||
    (club && courseName && club.toLowerCase() !== courseName.toLowerCase() ? `${club} — ${courseName}` : club || courseName);

  const place = first(raw, spec.county);
  return {
    course: {
      hl_course_id: id,
      hl_club_id: first(raw, spec.clubId),
      name,
      club_name: club || name,
      display_name: display,
      city: first(raw, spec.city),
      county: place,
      region: first(raw, spec.region) || place,
      country: spec.country,
      latitude,
      longitude,
      course_type: terrainOf(first(raw, spec.type)),
      holes,
      par,
      website: websiteOf(first(raw, spec.website)),
      course_status: statusOf(first(raw, spec.status)),
      mvp_data_status: latitude != null ? "ready" : "needs_coords",
      mvp_missing_fields: latitude != null ? [] : ["latitude", "longitude"],
      source_file: spec.file,
      source_sheet: origin,
    },
    issues,
    noCoordinates: latitude == null && !coordinateRemoved,
    coordinateRemoved,
  };
}

/** Same club, course and place twice would be one course listed twice. */
export function duplicateGroups(courses) {
  const groups = new Map();
  for (const c of courses) {
    const key = [c.country, c.club_name, c.name, c.latitude, c.longitude].join("|").toLowerCase();
    (groups.get(key) || groups.set(key, []).get(key)).push(c.hl_course_id);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}
