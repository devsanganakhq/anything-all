import Papa from "papaparse";
import * as XLSX from "xlsx";
import { formatAdminCourseLabel } from "./formatCourse.js";

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_IMPORT_ROWS = 5000;

export const TEMPLATE_HEADERS = [
  "club_name",
  "course_name",
  "city",
  "county",
  "country",
  "region",
  "latitude",
  "longitude",
  "course_type",
  "holes",
  "par",
  "description",
  "website",
  "course_image_url",
  "official_logo_url",
  "hl_course_id",
  "hl_club_id",
  "course_status",
];

const HEADER_ALIASES = {
  club_name: "club_name",
  club: "club_name",
  course_name: "name",
  name: "name",
  display_name: "display_name",
  city: "city",
  town: "city",
  town_city: "city",
  county: "county",
  country: "country",
  region: "region",
  latitude: "latitude",
  lat: "latitude",
  longitude: "longitude",
  lng: "longitude",
  lon: "longitude",
  course_type: "course_type",
  type: "course_type",
  holes: "holes",
  par: "par",
  description: "description",
  website: "website",
  official_website_url: "website",
  course_image_url: "course_image_url",
  image_url: "course_image_url",
  official_logo_url: "official_logo_url",
  logo_url: "official_logo_url",
  hl_course_id: "hl_course_id",
  hl_club_id: "hl_club_id",
  course_status: "course_status",
  status: "course_status",
  // Optional green fee columns (accepted so unified country templates work in both Upload & Update)
  green_fee_currency: "green_fee_currency",
  green_fee_year: "green_fee_year",
  min_18h_green_fee: "min_18h_green_fee",
  min_fee_basis: "min_fee_basis",
  max_18h_green_fee: "max_18h_green_fee",
  max_fee_basis: "max_fee_basis",
  fee_coverage_status: "fee_coverage_status",
  green_fee_source_url: "green_fee_source_url",
  green_fee_verified_at: "green_fee_verified_at",
  fee_notes: "fee_notes",
};

// course_name may be blank for single-course clubs (defaults to club_name).
const REQUIRED_CANONICAL = ["club_name", "country", "latitude", "longitude"];
const VALID_COURSE_TYPES = new Set([
  "Links",
  "Heathland",
  "Parkland",
  "Downland",
  "Moorland",
  "Desert",
  "Cliff/Coastal",
  "Clifftop",
  "Woodland",
  "Mountain",
  "Resort",
  "Compact",
  "Inland links",
  "Pitch and putt",
  "Forest",
  "Parkland/forest",
  "Academy course",
  "Polder/parkland",
  "Executive",
  "Par 3",
  "Seaside",
  "Alpine",
  "Other",
]);
const VALID_COURSE_TYPES_MAP = new Map(
  Array.from(VALID_COURSE_TYPES, (v) => [v.toLowerCase(), v]),
);

export const VALID_COURSE_STATUSES = new Set([
  "active",
  "closed",
  "temporarily_closed",
  "permanently_closed",
  "under_construction",
]);

export function normalizeCourseStatus(raw) {
  const s = String(raw ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!s || s === "open" || s === "operating" || s === "live" || s === "active") return "active";
  if (s === "closed" || s === "closed_permanently") return "closed";
  if (s === "permanently_closed") return "permanently_closed";
  if (s === "temporarily_closed" || s === "temp_closed") return "temporarily_closed";
  if (s === "under_construction" || s === "in_construction" || s === "construction") return "under_construction";
  return s;
}

const AUSTRALIA_REGION_MAP = {
  nsw: "New South Wales",
  vic: "Victoria",
  qld: "Queensland",
  sa: "South Australia",
  wa: "Western Australia",
  tas: "Tasmania",
  nt: "Northern Territory",
  act: "Australian Capital Territory",
};

export function normalizeRegionForCountry(rawRegion, country) {
  const s = String(rawRegion ?? "").trim();
  if (!s) return null;
  if (String(country ?? "").trim().toLowerCase() === "australia") {
    const mapped = AUSTRALIA_REGION_MAP[s.toLowerCase()];
    if (mapped) return mapped;
  }
  return s;
}

export function isClosedWebsiteMarker(str) {
  return /^\*?\s*closed\s*\*?$/i.test(String(str ?? "").trim());
}

function isFormulaInjection(val) {
  return /^[=+\-@\t\r]/.test(String(val ?? ""));
}

function isValidHttpUrl(str) {
  try {
    const u = new URL(str);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export function buildCsvTemplate() {
  const sample = [
    "Sunningdale Golf Club",
    "Old Course",
    "Sunningdale",
    "Berkshire",
    "England",
    "South East",
    "51.3906",
    "-0.6317",
    "Heathland",
    "18",
    "70",
    "Classic Willie Park Jr. heathland course opened in 1901.",
    "https://www.sunningdalegolfclub.co.uk",
    "",
    "",
    "",
    "",
    "active",
  ];
  return Papa.unparse([TEMPLATE_HEADERS, sample]) + "\n";
}

export function buildXlsxTemplateBuffer() {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    TEMPLATE_HEADERS,
    [
      "Sunningdale Golf Club",
      "Old Course",
      "Sunningdale",
      "Berkshire",
      "England",
      "South East",
      51.3906,
      -0.6317,
      "Heathland",
      18,
      70,
      "Classic Willie Park Jr. heathland course opened in 1901.",
      "https://www.sunningdalegolfclub.co.uk",
      "",
      "",
      "",
      "",
      "active",
    ],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, "Courses");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
}

/**
 * Parses CSV text or XLSX buffer into raw 2D array of rows.
 * Note: blankrows is preserved here so row numbers match exact spreadsheet lines;
 * validators skip fully empty rows cleanly without counting them as rows or errors.
 */
export function parseSpreadsheetInput({ filename = "upload.csv", csvText = null, fileBuffer = null }) {
  const lower = String(filename || "").toLowerCase();
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
    if (!fileBuffer || fileBuffer.length === 0) {
      return { parseError: "Uploaded Excel file is empty." };
    }
    if (fileBuffer.length > MAX_IMPORT_BYTES) {
      return { parseError: "File exceeds 10 MB maximum size limit." };
    }
    try {
      const wb = XLSX.read(fileBuffer, { type: "buffer", raw: false });
      const preferredNames = [
        "master",
        "course_master",
        "master_courses",
        "developer_import",
        "courses",
      ];
      let targetSheet = null;
      for (const pref of preferredNames) {
        const hit = wb.SheetNames.find(
          (n) => String(n).trim().toLowerCase() === pref,
        );
        if (hit) {
          targetSheet = hit;
          break;
        }
      }
      const hasCourseHeaders = (row) => {
        if (!Array.isArray(row)) return false;
        const set = new Set(
          row.map((c) => String(c ?? "").trim().toLowerCase().replace(/\s+/g, "_")),
        );
        return set.has("club_name") && (set.has("country") || set.has("hl_course_id"));
      };
      if (!targetSheet) {
        for (const name of wb.SheetNames) {
          const preview = XLSX.utils.sheet_to_json(wb.Sheets[name], {
            header: 1,
            defval: "",
            range: 0,
          }).slice(0, 6);
          if (preview.some(hasCourseHeaders)) {
            targetSheet = name;
            break;
          }
        }
      }
      targetSheet = targetSheet || wb.SheetNames[0];
      if (!targetSheet) return { parseError: "Spreadsheet contains no worksheets." };
      let rows = XLSX.utils.sheet_to_json(wb.Sheets[targetSheet], {
        header: 1,
        defval: "",
        blankrows: true,
      });
      // If row 0 is a title banner (e.g. "Heathland Links — Canada Master...") and a
      // real header row appears within rows 1..5, start from that header row.
      if (rows.length > 1 && !hasCourseHeaders(rows[0])) {
        for (let r = 1; r < Math.min(rows.length, 6); r++) {
          if (hasCourseHeaders(rows[r])) {
            rows = rows.slice(r);
            break;
          }
        }
      }
      return { rows };
    } catch {
      return { parseError: "Unable to parse Excel file. Ensure it is a valid .xlsx workbook." };
    }
  }

  const rawText = csvText != null ? String(csvText) : fileBuffer ? fileBuffer.toString("utf8") : "";
  if (!rawText.trim()) {
    return { parseError: "Uploaded CSV file is empty." };
  }
  if (Buffer.byteLength(rawText, "utf8") > MAX_IMPORT_BYTES) {
    return { parseError: "File exceeds 10 MB maximum size limit." };
  }

  const normalized = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n$/, "");
  const parsed = Papa.parse(normalized, {
    header: false,
    skipEmptyLines: false,
  });
  if (parsed.errors?.length) {
    const first = parsed.errors[0];
    return { parseError: `CSV syntax error at row ${(first.row ?? 0) + 1}: ${first.message}` };
  }
  return { rows: parsed.data };
}

/**
 * Bulk Upload (New) dry-run validator.
 * Zero DB writes occur here. Any error locks publishing.
 */
export async function validateBulkCourses(sql, input) {
  const { rows, parseError } = parseSpreadsheetInput(input);
  if (parseError) {
    return {
      ok: false,
      headerErrors: [parseError],
      rows: [],
      summary: { totalRows: 0, validRows: 0, errorRows: 0, skippedEmptyRows: 0, newCountries: [] },
    };
  }

  if (!rows || rows.length < 2) {
    return {
      ok: false,
      headerErrors: ["File must include a header row and at least one course row."],
      rows: [],
      summary: { totalRows: 0, validRows: 0, errorRows: 0, skippedEmptyRows: 0, newCountries: [] },
    };
  }

  // Trim trailing empty header columns produced by Excel formatting
  let rawHeaders = rows[0].map((h) => String(h ?? "").trim());
  while (rawHeaders.length > 0 && rawHeaders[rawHeaders.length - 1] === "") {
    rawHeaders.pop();
  }

  const dataRows = rows.slice(1);
  const nonEmptyCount = dataRows.filter(
    (r) => Array.isArray(r) && r.some((cell) => String(cell ?? "").trim() !== ""),
  ).length;
  if (nonEmptyCount > MAX_IMPORT_ROWS) {
    return {
      ok: false,
      headerErrors: [`File has ${nonEmptyCount} rows; maximum allowed is ${MAX_IMPORT_ROWS}.`],
      rows: [],
      summary: { totalRows: nonEmptyCount, validRows: 0, errorRows: nonEmptyCount, skippedEmptyRows: 0, newCountries: [] },
    };
  }

  const headerErrors = [];
  const ignoredColumns = [];
  const columnMap = []; // index -> canonical key
  const seenCanonical = new Set();

  for (let i = 0; i < rawHeaders.length; i++) {
    const raw = rawHeaders[i];
    const norm = raw.toLowerCase().replace(/\s+/g, "_");
    if (!norm) {
      columnMap.push(null);
      continue;
    }
    const canonical = HEADER_ALIASES[norm];
    if (!canonical) {
      ignoredColumns.push(raw);
      columnMap.push(null);
      continue;
    }
    if (seenCanonical.has(canonical)) {
      headerErrors.push(`Duplicate column header mapping to "${canonical}" ("${raw}").`);
      columnMap.push(null);
      continue;
    }
    seenCanonical.add(canonical);
    columnMap.push(canonical);
  }

  for (const req of REQUIRED_CANONICAL) {
    if (!seenCanonical.has(req)) {
      headerErrors.push(`Missing required column "${req}".`);
    }
  }

  if (headerErrors.length > 0) {
    return {
      ok: false,
      headerErrors,
      ignoredColumns,
      rows: [],
      summary: { totalRows: nonEmptyCount, validRows: 0, errorRows: nonEmptyCount, skippedEmptyRows: 0, newCountries: [] },
    };
  }

  const existingCourses = await sql(
    `SELECT id, LOWER(COALESCE(club_name,'')) AS club_l, LOWER(COALESCE(name,'')) AS name_l,
            LOWER(TRIM(COALESCE(city,''))) AS city_l,
            LOWER(COALESCE(country,'')) AS country_l, LOWER(COALESCE(hl_course_id,'')) AS hl_id_l,
            country
     FROM courses`,
  );
  const existingCountries = new Set(
    existingCourses.map((c) => String(c.country || "").trim().toLowerCase()).filter(Boolean),
  );
  const existingByKey = new Map();
  const existingByHlId = new Map();
  for (const c of existingCourses) {
    const key = `${c.club_l}||${c.name_l}||${c.country_l}`;
    if (!existingByKey.has(key)) existingByKey.set(key, []);
    existingByKey.get(key).push({ id: c.id, city: c.city_l });
    if (c.hl_id_l) existingByHlId.set(c.hl_id_l, c.id);
  }

  const seenInFileKey = new Map();
  const seenInFileHlId = new Map();
  const newCountriesSet = new Set();
  const validatedRows = [];
  let skippedEmptyRows = 0;

  for (let idx = 0; idx < dataRows.length; idx++) {
    const rowNumber = idx + 2;
    const rawRow = Array.isArray(dataRows[idx]) ? dataRows[idx] : [];

    // Rule 2: Fully empty rows are skipped cleanly (not counted as rows or errors)
    const allBlank = rawRow.length === 0 || rawRow.every((cell) => String(cell ?? "").trim() === "");
    if (allBlank) {
      skippedEmptyRows++;
      continue;
    }

    const errors = [];
    const record = {};
    for (let c = 0; c < columnMap.length; c++) {
      const key = columnMap[c];
      if (!key) continue;
      record[key] = String(rawRow[c] ?? "").trim();
    }

    // Rule 3: Ignore *CLOSED* marker in website column
    if (record.website && isClosedWebsiteMarker(record.website)) {
      record.website = "";
    }

    // Formula injection defense on text fields
    for (const textKey of ["club_name", "name", "display_name", "city", "county", "country", "region", "description"]) {
      if (record[textKey] && isFormulaInjection(record[textKey])) {
        errors.push(`Field "${textKey}" starts with a disallowed spreadsheet formula character.`);
      }
    }

    if (!record.club_name) errors.push("Missing required field: club_name.");
    // Rule 1: Blank course_name is allowed for single-course clubs (defaults to club_name)
    const effectiveCourseName = record.name || record.club_name || "";
    if (!record.country) errors.push("Missing required field: country.");

    // Both blank is allowed; only one blank is an error.
    const hasLat = Boolean(record.latitude);
    const hasLng = Boolean(record.longitude);
    const noMapLocation = !hasLat && !hasLng;
    const lat = hasLat ? Number(record.latitude) : NaN;
    const lng = hasLng ? Number(record.longitude) : NaN;
    if (hasLat !== hasLng) {
      errors.push("Only one of latitude or longitude is provided — supply both or leave both blank.");
    } else if (!noMapLocation) {
      if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
        errors.push("Invalid latitude (must be a number between -90 and 90).");
      }
      if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
        errors.push("Invalid longitude (must be a number between -180 and 180).");
      }
      if (lat === 0 && lng === 0) {
        errors.push("Coordinates (0, 0) are invalid.");
      }
    }

    let holes = null;
    if (record.holes) {
      holes = Number(record.holes);
      if (!Number.isInteger(holes) || holes < 1 || holes > 36) {
        errors.push("Holes must be a whole number between 1 and 36.");
      }
    }

    let par = null;
    if (record.par) {
      par = Number(record.par);
      if (!Number.isInteger(par) || par < 12 || par > 90) {
        errors.push("Par must be a whole number between 12 and 90.");
      }
    }

    if (record.course_type) {
      if (isFormulaInjection(record.course_type)) {
        errors.push('Field "course_type" starts with a disallowed spreadsheet formula character.');
      } else if (record.course_type.length > 60) {
        errors.push("course_type must be 60 characters or fewer.");
      } else {
        const canonicalType = VALID_COURSE_TYPES_MAP.get(record.course_type.toLowerCase());
        record.course_type = canonicalType || record.course_type.trim();
      }
    }

    const courseStatus = normalizeCourseStatus(record.course_status || "active");
    if (!VALID_COURSE_STATUSES.has(courseStatus)) {
      errors.push(`Invalid course_status "${record.course_status}".`);
    }

    for (const urlField of ["website", "course_image_url", "official_logo_url"]) {
      if (record[urlField] && !isValidHttpUrl(record[urlField])) {
        errors.push(`Invalid URL in "${urlField}" (must start with http:// or https://).`);
      }
    }

    if (record.hl_club_id && !record.hl_course_id) {
      errors.push(`Row has hl_club_id "${record.hl_club_id}" without hl_course_id.`);
    }

    // In-file & DB duplicate checks
    const dedupeKey = `${(record.club_name || "").toLowerCase()}||${effectiveCourseName.toLowerCase()}||${(record.country || "").toLowerCase()}`;
    if (record.club_name && effectiveCourseName && record.country) {
      const town = (record.city || "").trim().toLowerCase();
      const sameTown = (other) => !town || !other || town === other;
      const inFile = seenInFileKey.get(dedupeKey)?.find((row) => sameTown(row.city));
      if (inFile) {
        errors.push(`Duplicate course in file (matches row #${inFile.rowNumber}).`);
      } else {
        seenInFileKey.set(dedupeKey, [...(seenInFileKey.get(dedupeKey) || []), { rowNumber, city: town }]);
      }
      const existing = existingByKey.get(dedupeKey)?.find((row) => sameTown(row.city));
      if (existing) {
        errors.push(`Course already exists in database (ID #${existing.id}) — use Bulk Update (In Place) instead.`);
      }
    }

    // Rule 5: An ID that already exists is an error instructing user to use Bulk Update
    if (record.hl_course_id) {
      const hlKey = record.hl_course_id.toLowerCase();
      if (seenInFileHlId.has(hlKey)) {
        errors.push(`Duplicate hl_course_id in file (matches row #${seenInFileHlId.get(hlKey)}).`);
      } else {
        seenInFileHlId.set(hlKey, rowNumber);
      }
      if (existingByHlId.has(hlKey)) {
        errors.push(
          `hl_course_id "${record.hl_course_id}" already exists in database (ID #${existingByHlId.get(hlKey)}) — use Bulk Update (In Place) instead.`,
        );
      }
    }

    if (record.country && !existingCountries.has(record.country.toLowerCase())) {
      newCountriesSet.add(record.country);
    }

    const normalized = {
      club_name: record.club_name,
      name: effectiveCourseName,
      display_name: record.display_name || formatAdminCourseLabel({ ...record, name: effectiveCourseName }),
      city: record.city || null,
      county: record.county || null,
      country: record.country,
      region: normalizeRegionForCountry(record.region, record.country),
      latitude: Number.isFinite(lat) ? lat : null,
      longitude: Number.isFinite(lng) ? lng : null,
      course_type: record.course_type || null,
      holes,
      par,
      description: record.description || null,
      website: record.website || null,
      course_image_url: record.course_image_url || null,
      official_logo_url: record.official_logo_url || null,
      hl_course_id: record.hl_course_id || null,
      hl_club_id: record.hl_club_id || null,
      course_status: courseStatus,
    };

    validatedRows.push({
      rowNumber,
      valid: errors.length === 0,
      errors,
      noMapLocation,
      hl_course_id: record.hl_course_id || "",
      hl_club_id: record.hl_club_id || "",
      club_name: record.club_name || "",
      preview: formatAdminCourseLabel(normalized),
      country: normalized.country,
      normalized,
    });
  }

  const validRows = validatedRows.filter((r) => r.valid).length;
  const errorRows = validatedRows.length - validRows;

  return {
    ok: errorRows === 0 && validRows > 0,
    headerErrors: [],
    ignoredColumns,
    rows: validatedRows,
    summary: {
      totalRows: validatedRows.length,
      validRows,
      errorRows,
      skippedEmptyRows,
      noMapLocationRows: validatedRows.filter((r) => r.valid && r.noMapLocation).length,
      newCountries: Array.from(newCountriesSet).sort(),
    },
  };
}
