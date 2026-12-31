/**
 * Country-scoped Bulk Update (In Place + Add New IDs in Same Run) — 11-point spec.
 *
 * 1. Existing IDs in selected country are updated in place (reviews, photos, rounds untouched).
 * 2. New IDs in the same file are added in the same run (new club ID -> new club;
 *    new course ID under existing club ID -> adds course to that club).
 * 3. Fully empty rows are skipped (not counted as rows or errors).
 * 4. Empty cell keeps existing value; existing short display_name is never rebuilt unless supplied.
 * 5. Blank course_name is allowed (single-course clubs default name to club_name).
 * 6. *CLOSED* in website is ignored; course_status = 'closed' is applied.
 * 7. Club ID with no course ID, duplicate ID in file, or ID from another country -> error with clear reason.
 * 8. Only one of latitude or longitude blank -> error; both blank -> allowed.
 * 9. Clubs & courses not in the file are never touched or deleted.
 * 10. Structured errors returned for CSV download with row number & reason.
 * 11. Backup first, single transaction, strictly scoped to selected country.
 */
import {
  parseSpreadsheetInput,
  MAX_IMPORT_ROWS,
  VALID_COURSE_STATUSES,
  normalizeCourseStatus,
  normalizeRegionForCountry,
  isClosedWebsiteMarker,
} from "./bulkImport.js";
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

function shortDisplayName(clubName, courseName) {
  const club = String(clubName || "").trim();
  const course = String(courseName || "").trim();
  if (!course || course.toLowerCase() === club.toLowerCase()) return club || course;
  return `${club} (${course})`;
}

export async function validateBulkCourseUpdates(sql, { filename, csvText, fileBuffer, country }) {
  const targetCountry = String(country || "").trim();
  const emptySummary = {
    totalRows: 0,
    toUpdate: 0,
    toAdd: 0,
    unchanged: 0,
    errorRows: 0,
    skippedEmptyRows: 0,
  };

  if (!targetCountry) {
    return {
      ok: false,
      country: "",
      headerErrors: ["Select a target country before validating a bulk update."],
      rows: [],
      summary: emptySummary,
    };
  }

  const { rows, parseError } = parseSpreadsheetInput({ filename, csvText, fileBuffer });
  if (parseError) {
    return {
      ok: false,
      country: targetCountry,
      headerErrors: [parseError],
      rows: [],
      summary: emptySummary,
    };
  }
  if (!rows || rows.length < 2) {
    return {
      ok: false,
      country: targetCountry,
      headerErrors: ["File must include a header row and at least one course row."],
      rows: [],
      summary: emptySummary,
    };
  }

  // Trim trailing empty formatted header columns from Excel sheets
  const rawHeaders = rows[0].map((h) => String(h ?? "").trim());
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
      country: targetCountry,
      headerErrors: [`File has ${nonEmptyCount} rows; maximum allowed is ${MAX_IMPORT_ROWS}.`],
      rows: [],
      summary: { ...emptySummary, totalRows: nonEmptyCount, errorRows: nonEmptyCount },
    };
  }

  const headerErrors = [];
  const ignoredColumns = [];
  const columnMap = [];
  const seenCanonical = new Set();

  for (let i = 0; i < rawHeaders.length; i++) {
    const raw = rawHeaders[i];
    const norm = raw.toLowerCase().replace(/\s+/g, "_");
    if (!norm) {
      columnMap.push(null);
      continue;
    }
    const canonical = UPDATE_HEADER_ALIASES[norm];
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

  if (!seenCanonical.has("hl_course_id")) {
    headerErrors.push('Missing required key column "hl_course_id".');
  }

  if (headerErrors.length > 0) {
    return {
      ok: false,
      country: targetCountry,
      headerErrors,
      ignoredColumns,
      rows: [],
      summary: { ...emptySummary, totalRows: nonEmptyCount, errorRows: nonEmptyCount },
    };
  }

  // Detect available columns (including green fee columns) gracefully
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

  // Load ALL hl_course_id & hl_club_id country ownership so cross-country IDs are caught clearly!
  const allIdOwnership = await sql(
    `SELECT hl_course_id, hl_club_id, country
       FROM courses
      WHERE NULLIF(TRIM(COALESCE(hl_course_id, '')), '') IS NOT NULL
         OR NULLIF(TRIM(COALESCE(hl_club_id, '')), '') IS NOT NULL`,
  );
  const courseCountryById = new Map();
  const clubCountryById = new Map();
  for (const r of allIdOwnership) {
    const ctry = String(r.country || "").trim();
    if (r.hl_course_id) {
      courseCountryById.set(String(r.hl_course_id).trim().toLowerCase(), ctry);
    }
    if (r.hl_club_id) {
      const clubKey = String(r.hl_club_id).trim().toLowerCase();
      if (!clubCountryById.has(clubKey)) clubCountryById.set(clubKey, ctry);
    }
  }

  // Load full details ONLY for existing courses in the selected target country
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
  let skippedEmptyRows = 0;

  for (let idx = 0; idx < dataRows.length; idx++) {
    const rowNumber = idx + 2;
    const rawRow = Array.isArray(dataRows[idx]) ? dataRows[idx] : [];

    // Rule 3: Fully empty rows are skipped cleanly (not counted as rows or errors)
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

    // Rule 6: Ignore *CLOSED* marker in website column
    if (record.website && isClosedWebsiteMarker(record.website)) {
      record.website = "";
    }

    const hlCourseId = record.hl_course_id || "";
    const hlClubId = record.hl_club_id || "";

    // Rule 7: Missing hl_course_id (especially when hl_club_id is present) is an error
    if (!hlCourseId) {
      previewRows.push({
        rowNumber,
        hl_course_id: "",
        hl_club_id: hlClubId,
        club_name: record.club_name || "",
        courseId: null,
        status: "error",
        label: record.club_name || "",
        changes: [],
        errors: [
          hlClubId
            ? `Row has hl_club_id "${hlClubId}" but is missing hl_course_id.`
            : "Missing required hl_course_id.",
        ],
        patch: null,
        insertData: null,
      });
      continue;
    }

    // Rule 7: Duplicate hl_course_id in the same file
    const hlKey = hlCourseId.toLowerCase();
    if (seenInFile.has(hlKey)) {
      previewRows.push({
        rowNumber,
        hl_course_id: hlCourseId,
        hl_club_id: hlClubId,
        club_name: record.club_name || "",
        courseId: null,
        status: "error",
        label: record.club_name || hlCourseId,
        changes: [],
        errors: [`Duplicate hl_course_id "${hlCourseId}" in file (matches row #${seenInFile.get(hlKey)}).`],
        patch: null,
        insertData: null,
      });
      continue;
    }
    seenInFile.set(hlKey, rowNumber);

    // Rule 7: Row's country column (if provided) must match targetCountry
    if (record.country && record.country.toLowerCase() !== targetCountry.toLowerCase()) {
      errors.push(`Row country "${record.country}" does not match selected country "${targetCountry}".`);
    }

    // Rule 7: ID belonging to another country in DB is an error
    const ownerCountry = courseCountryById.get(hlKey);
    if (ownerCountry && ownerCountry.toLowerCase() !== targetCountry.toLowerCase()) {
      errors.push(
        `hl_course_id "${hlCourseId}" belongs to "${ownerCountry}", not selected country "${targetCountry}".`,
      );
    }
    if (hlClubId) {
      const clubOwnerCountry = clubCountryById.get(hlClubId.toLowerCase());
      if (clubOwnerCountry && clubOwnerCountry.toLowerCase() !== targetCountry.toLowerCase()) {
        errors.push(
          `hl_club_id "${hlClubId}" belongs to "${clubOwnerCountry}", not selected country "${targetCountry}".`,
        );
      }
    }

    // Formula injection guard on text fields
    for (const textKey of [
      "hl_course_id",
      "hl_club_id",
      "club_name",
      "name",
      "display_name",
      "city",
      "county",
      "region",
      "description",
      "green_fee_currency",
      "min_fee_basis",
      "max_fee_basis",
      "fee_coverage_status",
      "fee_notes",
    ]) {
      if (record[textKey] && isFormulaInjection(record[textKey])) {
        errors.push(`Field "${textKey}" starts with a disallowed spreadsheet formula character.`);
      }
    }

    // Rule 8: Only one of latitude or longitude blank is an error; both blank is allowed
    const hasLat = Boolean(record.latitude);
    const hasLng = Boolean(record.longitude);
    if (hasLat !== hasLng) {
      errors.push("Only one of latitude or longitude is provided — supply both or leave both blank.");
    }

    // Parse & validate all non-empty candidate fields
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
        if (!Number.isInteger(n) || n < 12 || n > 90) {
          errors.push("Par must be a whole number between 12 and 90.");
        } else {
          candidate.par = n;
        }
      } else if (col === "course_type") {
        if (isFormulaInjection(raw)) {
          errors.push('Field "course_type" starts with a disallowed spreadsheet formula character.');
        } else if (raw.length > 60) {
          errors.push("course_type must be 60 characters or fewer.");
        } else {
          const normType = normalizeCourseType(raw);
          candidate.course_type = VALID_COURSE_TYPES.has(normType) ? normType : raw.trim();
        }
      } else if (col === "course_status") {
        const normStatus = normalizeCourseStatus(raw);
        if (!normStatus || !VALID_COURSE_STATUSES.has(normStatus)) {
          errors.push(`Invalid course_status "${raw}".`);
        } else {
          candidate.course_status = normStatus;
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
        if (!cleaned || !Number.isFinite(n) || n < 0 || n > 100000) {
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
      } else if (col === "region") {
        candidate.region = normalizeRegionForCountry(raw, targetCountry);
      } else {
        candidate[col] = raw;
      }
    }

    if (
      candidate.latitude === 0 &&
      candidate.longitude === 0 &&
      hasLat &&
      hasLng
    ) {
      errors.push("Coordinates (0, 0) are invalid.");
    }

    const existing = byHlCourseId.get(hlKey);

    if (existing) {
      // ── EXISTING COURSE: UPDATE IN PLACE (Rule 1 & Rule 4) ─────────────────
      // Rule 4: Empty cell keeps old value; NEVER rebuild existing short display_name!
      // Same-country hl_club_id reassignment (e.g. consolidating a multi-course club)
      // is allowed and surfaced in the preview diff; cross-country hl_club_id is already blocked above.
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
        club_name: patch.club_name ?? existing.club_name ?? "",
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
        insertData: null,
        beforeRow: existing,
      });
    } else {
      // ── NEW COURSE / CLUB IN SAME COUNTRY RUN (Rule 2 & Rule 5) ────────────
      if (!record.club_name) {
        errors.push("New course row is missing required club_name.");
      }
      const effectiveName = record.name || record.club_name || "";
      const insertData = {
        hl_course_id: hlCourseId,
        hl_club_id: hlClubId || null,
        club_name: record.club_name || "",
        name: effectiveName,
        display_name: candidate.display_name || shortDisplayName(record.club_name, effectiveName),
        country: targetCountry,
        course_status: candidate.course_status || "active",
        ...candidate,
        // Ensure effectiveName / display_name are preserved cleanly
        name: effectiveName,
        display_name: candidate.display_name || shortDisplayName(record.club_name, effectiveName),
      };

      const clubExists =
        hlClubId && clubCountryById.get(hlClubId.toLowerCase())?.toLowerCase() === targetCountry.toLowerCase();
      const status = errors.length > 0 ? "error" : "add";

      previewRows.push({
        rowNumber,
        hl_course_id: hlCourseId,
        hl_club_id: hlClubId || null,
        club_name: record.club_name || "",
        courseId: null,
        status,
        addKind: clubExists ? "course_under_existing_club" : "new_club_and_course",
        label: formatAdminCourseLabel({
          club_name: insertData.club_name,
          name: insertData.name,
          city: insertData.city,
          county: insertData.county,
          country: targetCountry,
        }),
        changes: [],
        errors,
        patch: null,
        insertData: status === "add" ? insertData : null,
        beforeRow: null,
      });
    }
  }

  const toUpdate = previewRows.filter((r) => r.status === "update").length;
  const toAdd = previewRows.filter((r) => r.status === "add").length;
  const unchanged = previewRows.filter((r) => r.status === "unchanged").length;
  const errorRows = previewRows.filter((r) => r.status === "error").length;

  return {
    ok: errorRows === 0 && (toUpdate > 0 || toAdd > 0),
    country: targetCountry,
    headerErrors: [],
    ignoredColumns,
    summary: {
      totalRows: previewRows.length,
      toUpdate,
      toAdd,
      unchanged,
      errorRows,
      skippedEmptyRows,
    },
    rows: previewRows,
  };
}
