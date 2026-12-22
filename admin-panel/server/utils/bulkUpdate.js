/**
 * Addition B: Country-scoped in-place Bulk Update engine.
 *
 * Rules:
 * - Matches ONLY existing courses in the chosen country by `hl_course_id`
 *   (and checks `hl_club_id` consistency when present).
 * - Never inserts new rows; unmatched rows are rejected and listed.
 * - Empty cells keep the existing database value.
 * - Supports all standard course fields PLUS green fee columns.
 * - Produces a full field-level diff preview before committing.
 */
import { parseSpreadsheetInput, MAX_IMPORT_ROWS } from "./bulkImport.js";
import { formatAdminCourseLabel } from "./formatCourse.js";
import { normalizeCourseType } from "./courseIds.js";

const UPDATE_HEADER_ALIASES = {
  hl_course_id: "hl_course_id",
  hl_club_id: "hl_club_id",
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
  course_status: "course_status",
  status: "course_status",
  // Green fee fields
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
  "Other",
]);

const VALID_STATUSES = new Set([
  "active",
  "temporarily_closed",
  "permanently_closed",
  "under_construction",
]);

export const UPDATABLE_COLUMNS = [
  "hl_club_id",
  "club_name",
  "name",
  "display_name",
  "city",
  "county",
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
  "course_status",
  "green_fee_currency",
  "green_fee_year",
  "min_18h_green_fee",
  "min_fee_basis",
  "max_18h_green_fee",
  "max_fee_basis",
  "fee_coverage_status",
  "green_fee_source_url",
  "green_fee_verified_at",
  "fee_notes",
];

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

function valuesDiffer(field, oldVal, newVal) {
  if (oldVal == null && newVal == null) return false;
  if (oldVal == null || newVal == null) return true;
  if (["latitude", "longitude", "min_18h_green_fee", "max_18h_green_fee"].includes(field)) {
    return Math.abs(Number(oldVal) - Number(newVal)) > 1e-6;
  }
  if (["holes", "par", "green_fee_year"].includes(field)) {
    return Number(oldVal) !== Number(newVal);
  }
  if (field === "green_fee_verified_at") {
    const t1 = new Date(oldVal).getTime();
    const t2 = new Date(newVal).getTime();
    return t1 !== t2;
  }
  return String(oldVal).trim() !== String(newVal).trim();
}

export async function validateBulkCourseUpdates(sql, { filename, csvText, fileBuffer, country }) {
  const targetCountry = String(country || "").trim();
  if (!targetCountry) {
    return {
      ok: false,
      country: "",
      headerErrors: ["Select a target country before validating a bulk update."],
      rows: [],
      summary: { totalRows: 0, toUpdate: 0, unchanged: 0, notFound: 0, errorRows: 0 },
    };
  }

  const { rows, parseError } = parseSpreadsheetInput({ filename, csvText, fileBuffer });
  if (parseError) {
    return {
      ok: false,
      country: targetCountry,
      headerErrors: [parseError],
      rows: [],
      summary: { totalRows: 0, toUpdate: 0, unchanged: 0, notFound: 0, errorRows: 0 },
    };
  }
  if (!rows || rows.length < 2) {
    return {
      ok: false,
      country: targetCountry,
      headerErrors: ["File must include a header row and at least one course row."],
      rows: [],
      summary: { totalRows: 0, toUpdate: 0, unchanged: 0, notFound: 0, errorRows: 0 },
    };
  }

  const rawHeaders = rows[0].map((h) => String(h ?? "").trim());
  const dataRows = rows.slice(1);
  if (dataRows.length > MAX_IMPORT_ROWS) {
    return {
      ok: false,
      country: targetCountry,
      headerErrors: [`File has ${dataRows.length} rows; maximum allowed is ${MAX_IMPORT_ROWS}.`],
      rows: [],
      summary: { totalRows: dataRows.length, toUpdate: 0, unchanged: 0, notFound: 0, errorRows: dataRows.length },
    };
  }

  const headerErrors = [];
  const columnMap = [];
  const seenCanonical = new Set();

  for (let i = 0; i < rawHeaders.length; i++) {
    const raw = rawHeaders[i];
    const norm = raw.toLowerCase().replace(/\s+/g, "_");
    if (!norm) {
      headerErrors.push(`Column ${i + 1} has an empty header.`);
      columnMap.push(null);
      continue;
    }
    const canonical = UPDATE_HEADER_ALIASES[norm];
    if (!canonical) {
      headerErrors.push(`Unknown column header "${raw}".`);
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

  if (!seenCanonical.has("hl_course_id")) {
    headerErrors.push('Missing required key column "hl_course_id".');
  }

  if (headerErrors.length > 0) {
    return {
      ok: false,
      country: targetCountry,
      headerErrors,
      rows: [],
      summary: { totalRows: dataRows.length, toUpdate: 0, unchanged: 0, notFound: 0, errorRows: dataRows.length },
    };
  }

  // Detect available green fee columns gracefully
  const dbCols = new Set(
    (
      await sql(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'courses'`,
      )
    ).map((r) => r.column_name),
  );

  const selectableCols = [
    "id",
    "hl_course_id",
    "country",
    ...UPDATABLE_COLUMNS.filter((col) => dbCols.has(col)),
  ];

  // Load ONLY existing courses in the selected country
  const existingRows = await sql(
    `SELECT ${selectableCols.join(", ")}
       FROM courses
      WHERE LOWER(TRIM(COALESCE(country, ''))) = LOWER(TRIM($1))
        AND NULLIF(TRIM(COALESCE(hl_course_id, '')), '') IS NOT NULL`,
    [targetCountry],
  );
  const byHlCourseId = new Map();
  for (const row of existingRows) {
    byHlCourseId.set(String(row.hl_course_id).trim().toLowerCase(), row);
  }

  const seenInFile = new Map();
  const previewRows = [];

  for (let idx = 0; idx < dataRows.length; idx++) {
    const rowNumber = idx + 2;
    const rawRow = Array.isArray(dataRows[idx]) ? dataRows[idx] : [];
    const errors = [];

    const allBlank = rawRow.length === 0 || rawRow.every((cell) => String(cell ?? "").trim() === "");
    if (allBlank) {
      previewRows.push({
        rowNumber,
        hl_course_id: "",
        hl_club_id: "",
        courseId: null,
        status: "error",
        label: "",
        changes: [],
        errors: ["Empty row is not allowed — remove blank rows before uploading."],
        patch: null,
      });
      continue;
    }

    const record = {};
    for (let c = 0; c < columnMap.length; c++) {
      const key = columnMap[c];
      if (!key) continue;
      record[key] = String(rawRow[c] ?? "").trim();
    }

    const hlCourseId = record.hl_course_id || "";
    if (!hlCourseId) {
      previewRows.push({
        rowNumber,
        hl_course_id: "",
        hl_club_id: record.hl_club_id || "",
        courseId: null,
        status: "error",
        label: "",
        changes: [],
        errors: ["Missing required hl_course_id."],
        patch: null,
      });
      continue;
    }

    const hlKey = hlCourseId.toLowerCase();
    if (seenInFile.has(hlKey)) {
      previewRows.push({
        rowNumber,
        hl_course_id: hlCourseId,
        hl_club_id: record.hl_club_id || "",
        courseId: null,
        status: "error",
        label: "",
        changes: [],
        errors: [`Duplicate hl_course_id "${hlCourseId}" in file (matches row #${seenInFile.get(hlKey)}).`],
        patch: null,
      });
      continue;
    }
    seenInFile.set(hlKey, rowNumber);

    // If file provides a country cell, it MUST match the selected country
    if (record.country && record.country.toLowerCase() !== targetCountry.toLowerCase()) {
      previewRows.push({
        rowNumber,
        hl_course_id: hlCourseId,
        hl_club_id: record.hl_club_id || "",
        courseId: null,
        status: "error",
        label: "",
        changes: [],
        errors: [`Row country "${record.country}" does not match selected country "${targetCountry}".`],
        patch: null,
      });
      continue;
    }

    const existing = byHlCourseId.get(hlKey);
    if (!existing) {
      previewRows.push({
        rowNumber,
        hl_course_id: hlCourseId,
        hl_club_id: record.hl_club_id || "",
        courseId: null,
        status: "not_found",
        label: record.club_name ? `${record.club_name} — ${record.name || ""}` : hlCourseId,
        changes: [],
        errors: [`Course "${hlCourseId}" not found in ${targetCountry} (bulk update never inserts new rows).`],
        patch: null,
      });
      continue;
    }

    // If both file and DB have hl_club_id, ensure they match
    if (
      record.hl_club_id &&
      existing.hl_club_id &&
      record.hl_club_id.toLowerCase() !== String(existing.hl_club_id).trim().toLowerCase()
    ) {
      errors.push(
        `hl_club_id mismatch: file has "${record.hl_club_id}" but DB has "${existing.hl_club_id}".`,
      );
    }

    // Formula injection guard on text fields
    for (const textKey of [
      "club_name",
      "name",
      "display_name",
      "city",
      "county",
      "region",
      "description",
      "min_fee_basis",
      "max_fee_basis",
      "fee_coverage_status",
      "fee_notes",
    ]) {
      if (record[textKey] && isFormulaInjection(record[textKey])) {
        errors.push(`Field "${textKey}" starts with a disallowed spreadsheet formula character.`);
      }
    }

    // Build patch strictly from non-empty cells (empty cell keeps existing value!)
    const candidate = {};
    for (const col of UPDATABLE_COLUMNS) {
      if (!dbCols.has(col)) continue;
      if (!(col in record) || record[col] === "") continue;
      const raw = record[col];

      if (col === "latitude") {
        const n = Number(raw);
        if (!Number.isFinite(n) || n < -90 || n > 90) {
          errors.push("Invalid latitude (must be between -90 and 90).");
        } else {
          candidate.latitude = n;
        }
      } else if (col === "longitude") {
        const n = Number(raw);
        if (!Number.isFinite(n) || n < -180 || n > 180) {
          errors.push("Invalid longitude (must be between -180 and 180).");
        } else {
          candidate.longitude = n;
        }
      } else if (col === "holes") {
        const n = Number(raw);
        if (!Number.isInteger(n) || n < 1 || n > 36) {
          errors.push("Holes must be a whole number between 1 and 36.");
        } else {
          candidate.holes = n;
        }
      } else if (col === "par") {
        const n = Number(raw);
        if (!Number.isInteger(n) || n < 27 || n > 90) {
          errors.push("Par must be a whole number between 27 and 90.");
        } else {
          candidate.par = n;
        }
      } else if (col === "course_type") {
        const normType = normalizeCourseType(raw);
        if (!VALID_COURSE_TYPES.has(normType)) {
          errors.push(`Unsupported course_type "${raw}".`);
        } else {
          candidate.course_type = normType;
        }
      } else if (col === "course_status") {
        if (!VALID_STATUSES.has(raw)) {
          errors.push(`Invalid course_status "${raw}".`);
        } else {
          candidate.course_status = raw;
        }
      } else if (["website", "course_image_url", "official_logo_url", "green_fee_source_url"].includes(col)) {
        if (!isValidHttpUrl(raw)) {
          errors.push(`Invalid URL in "${col}" (must start with http:// or https://).`);
        } else {
          candidate[col] = raw;
        }
      } else if (col === "green_fee_year") {
        const n = Number(raw);
        if (!Number.isInteger(n) || n < 1990 || n > 2100) {
          errors.push("green_fee_year must be a 4-digit year.");
        } else {
          candidate.green_fee_year = n;
        }
      } else if (col === "min_18h_green_fee" || col === "max_18h_green_fee") {
        const cleaned = raw.replace(/[£$€,\s]/g, "");
        const n = Number(cleaned);
        if (!Number.isFinite(n) || n < 0 || n > 100000) {
          errors.push(`Invalid numeric value in "${col}".`);
        } else {
          candidate[col] = Math.round(n * 100) / 100;
        }
      } else if (col === "green_fee_verified_at") {
        const dt = new Date(raw);
        if (Number.isNaN(dt.getTime())) {
          errors.push(`Invalid date/timestamp in "green_fee_verified_at".`);
        } else {
          candidate.green_fee_verified_at = dt.toISOString();
        }
      } else if (col === "green_fee_currency") {
        candidate.green_fee_currency = raw.toUpperCase().slice(0, 10);
      } else {
        candidate[col] = raw;
      }
    }

    // Recompute display_name if club_name/name/city/county changed and display_name wasn't explicitly provided
    if (
      !candidate.display_name &&
      (candidate.club_name || candidate.name || candidate.city || candidate.county)
    ) {
      candidate.display_name = formatAdminCourseLabel({
        club_name: candidate.club_name ?? existing.club_name,
        name: candidate.name ?? existing.name,
        city: candidate.city ?? existing.city,
        county: candidate.county ?? existing.county,
        country: existing.country,
      });
    }

    const patch = {};
    const changes = [];
    for (const [field, nextVal] of Object.entries(candidate)) {
      if (valuesDiffer(field, existing[field], nextVal)) {
        patch[field] = nextVal;
        changes.push({
          field,
          before: existing[field] ?? null,
          after: nextVal,
        });
      }
    }

    const status =
      errors.length > 0 ? "error" : changes.length > 0 ? "update" : "unchanged";

    previewRows.push({
      rowNumber,
      hl_course_id: existing.hl_course_id,
      hl_club_id: patch.hl_club_id ?? existing.hl_club_id ?? null,
      courseId: existing.id,
      status,
      label: formatAdminCourseLabel({
        club_name: patch.club_name ?? existing.club_name,
        name: patch.name ?? existing.name,
        city: patch.city ?? existing.city,
        county: patch.county ?? existing.county,
        country: existing.country,
      }),
      changes,
      errors,
      patch: status === "update" ? patch : null,
      beforeRow: existing,
    });
  }

  const toUpdate = previewRows.filter((r) => r.status === "update").length;
  const unchanged = previewRows.filter((r) => r.status === "unchanged").length;
  const notFound = previewRows.filter((r) => r.status === "not_found").length;
  const errorRows = previewRows.filter((r) => r.status === "error").length;

  return {
    ok: notFound === 0 && errorRows === 0 && toUpdate > 0,
    country: targetCountry,
    headerErrors: [],
    summary: {
      totalRows: previewRows.length,
      toUpdate,
      unchanged,
      notFound,
      errorRows,
    },
    rows: previewRows,
  };
}
