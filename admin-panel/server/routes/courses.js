import crypto from "node:crypto";
import { Hono } from "hono";
import { getClientIp, getUserAgent, requireAdmin } from "../security/session.js";
import { writeAuditLog } from "../security/audit.js";
import { formatAdminCourseLabel } from "../utils/formatCourse.js";
import { normalizeCourseType, resolveCourseAndClubIds } from "../utils/courseIds.js";
import {
  buildCsvTemplate,
  buildXlsxTemplateBuffer,
  validateBulkCourses,
  TEMPLATE_HEADERS,
} from "../utils/bulkImport.js";
import { validateBulkCourseUpdates, UPDATABLE_COLUMNS } from "../utils/bulkUpdate.js";
import { csvDownload, toCsv } from "../utils/csv.js";

function cleanUrl(v) {
  const s = String(v ?? "").trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "__INVALID__";
    return s;
  } catch {
    return "__INVALID__";
  }
}

/** WHERE clause shared by the course list and its CSV export. */
function courseFilter(c) {
  const q = String(c.req.query("q") || "").trim();
  const visibility = String(c.req.query("visibility") || "all").toLowerCase();
  const country = String(c.req.query("country") || "").trim();
  const where = [];
  const params = [];
  const push = (v) => {
    params.push(v);
    return `$${params.length}`;
  };

  if (q) {
    const p = push(`%${q}%`);
    where.push(
      `(COALESCE(c.club_name,'') ILIKE ${p} OR c.name ILIKE ${p} OR COALESCE(c.city,'') ILIKE ${p} OR COALESCE(c.county,'') ILIKE ${p} OR COALESCE(c.country,'') ILIKE ${p})`,
    );
  }
  if (visibility === "visible") where.push(`COALESCE(c.is_hidden, false) = false`);
  if (visibility === "hidden") where.push(`COALESCE(c.is_hidden, false) = true`);
  if (country) where.push(`c.country = ${push(country)}`);

  return { clause: where.length ? `WHERE ${where.join(" AND ")}` : "", params, push };
}

export function createCoursesRoutes({ sql }) {
  const app = new Hono();
  app.use("*", requireAdmin(sql));

  // GET /api/courses/import/template?format=csv|xlsx
  app.get("/import/template", (c) => {
    const format = String(c.req.query("format") || "csv").toLowerCase();
    if (format === "xlsx") {
      const buf = buildXlsxTemplateBuffer();
      return new Response(buf, {
        status: 200,
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": 'attachment; filename="heathland-courses-template.xlsx"',
        },
      });
    }
    return new Response(buildCsvTemplate(), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="heathland-courses-template.csv"',
      },
    });
  });

  // Helper to extract CSV text or XLSX buffer from JSON or multipart form
  async function extractImportInput(c) {
    const ct = c.req.header("content-type") || "";
    if (ct.includes("multipart/form-data")) {
      const fd = await c.req.formData();
      const file = fd.get("file");
      if (!file || typeof file.arrayBuffer !== "function") {
        return { error: "File upload is required." };
      }
      const buf = Buffer.from(await file.arrayBuffer());
      return {
        filename: file.name || "upload.csv",
        fileBuffer: buf,
        country: String(fd.get("country") || "").trim(),
      };
    }
    const body = await c.req.json().catch(() => ({}));
    if (body.fileBase64) {
      return {
        filename: body.filename || "upload.xlsx",
        fileBuffer: Buffer.from(String(body.fileBase64), "base64"),
        country: String(body.country || "").trim(),
      };
    }
    return {
      filename: body.filename || "upload.csv",
      csvText: body.csv ?? "",
      country: String(body.country || "").trim(),
    };
  }

  // POST /api/courses/import/validate — zero DB writes, strict row-by-row errors
  app.post("/import/validate", async (c) => {
    const extracted = await extractImportInput(c);
    if (extracted.error) {
      return c.json({ ok: false, headerErrors: [extracted.error], rows: [] }, 400);
    }
    const report = await validateBulkCourses(sql, extracted);
    // Strip heavy normalized payloads to stay well below Vercel's 4.5 MB response cap
    const safeRows = report.rows.map(({ normalized, ...rest }) => ({
      ...rest,
      latitude: normalized?.latitude ?? null,
      longitude: normalized?.longitude ?? null,
    }));
    return c.json({ ...report, rows: safeRows }, report.ok ? 200 : 422);
  });

  // POST /api/courses/import/commit — re-validates strictly & inserts atomically in batched chunks
  app.post("/import/commit", async (c) => {
    const admin = c.get("admin");
    const extracted = await extractImportInput(c);
    if (extracted.error) {
      return c.json({ ok: false, error: extracted.error }, 400);
    }

    const report = await validateBulkCourses(sql, extracted);
    if (!report.ok) {
      return c.json(
        {
          ok: false,
          error: "VALIDATION_FAILED",
          message: "Import rejected: fix all validation errors before publishing.",
          headerErrors: report.headerErrors,
          summary: report.summary,
          rows: report.rows.filter((r) => !r.valid).map(({ normalized: _omit, ...rest }) => rest),
        },
        422,
      );
    }

    const rawBytes = extracted.fileBuffer || Buffer.from(String(extracted.csvText || ""), "utf8");
    const fileSha256 = crypto.createHash("sha256").update(rawBytes).digest("hex");

    const insertedIds = await sql.transaction(async (tx) => {
      const allocated = {
        courseIds: new Set(),
        clubIds: new Set(),
        clubByKey: new Map(),
      };
      const prepared = [];
      for (const row of report.rows) {
        const d = row.normalized;
        const { hlCourseId, hlClubId } = await resolveCourseAndClubIds(tx, {
          clubName: d.club_name,
          country: d.country,
          existingHlCourseId: d.hl_course_id,
          existingHlClubId: d.hl_club_id,
          allocated,
        });
        prepared.push({ ...d, hlCourseId, hlClubId });
      }

      const ids = [];
      const CHUNK = 100;
      for (let start = 0; start < prepared.length; start += CHUNK) {
        const slice = prepared.slice(start, start + CHUNK);
        const params = [];
        const valueGroups = [];
        for (const d of slice) {
          const base = params.length;
          params.push(
            d.club_name,
            d.name,
            d.display_name,
            d.city,
            d.county,
            d.country,
            d.region,
            d.latitude,
            d.longitude,
            normalizeCourseType(d.course_type),
            d.holes,
            d.par,
            d.description,
            d.website,
            d.course_image_url,
            d.official_logo_url,
            d.hlCourseId,
            d.hlClubId,
            d.course_status,
          );
          const ph = [];
          for (let i = 1; i <= 19; i++) ph.push(`$${base + i}`);
          ph.push("false");
          valueGroups.push(`(${ph.join(",")})`);
        }
        const rows = await tx(
          `INSERT INTO courses (
             club_name, name, display_name, city, county, country, region,
             latitude, longitude, course_type, holes, par, description,
             website, course_image_url, official_logo_url, hl_course_id, hl_club_id,
             course_status, is_hidden
           ) VALUES ${valueGroups.join(", ")}
           RETURNING id`,
          params,
        );
        for (const r of rows) ids.push(r.id);
      }

      await writeAuditLog(tx, {
        admin,
        action: "courses_bulk_imported",
        targetType: "course_import",
        targetId: fileSha256.slice(0, 16),
        newValue: {
          filename: extracted.filename,
          file_sha256: fileSha256,
          imported_count: ids.length,
          new_countries: report.summary.newCountries,
          course_ids: ids.slice(0, 50),
        },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });

      return ids;
    });

    return c.json(
      {
        ok: true,
        importedCount: insertedIds.length,
        newCountries: report.summary.newCountries,
        courseIds: insertedIds,
      },
      201,
    );
  });

  // POST /api/courses/bulk-update/validate — country-scoped dry-run diff preview (0 DB writes)
  app.post("/bulk-update/validate", async (c) => {
    const extracted = await extractImportInput(c);
    if (extracted.error) {
      return c.json({ ok: false, headerErrors: [extracted.error], rows: [] }, 400);
    }
    const report = await validateBulkCourseUpdates(sql, extracted);
    // Strip heavy internal payloads (beforeRow, patch, insertData) so large spreadsheets stay under Vercel's 4.5 MB limit
    const safeRows = report.rows.map(
      ({ beforeRow: _b, patch: _p, insertData: _i, ...rest }) => rest,
    );
    return c.json({ ...report, rows: safeRows }, report.ok ? 200 : 422);
  });

  // POST /api/courses/bulk-update/commit — backup snapshot + single-transaction batched UPDATE & INSERT
  app.post("/bulk-update/commit", async (c) => {
    const admin = c.get("admin");
    const extracted = await extractImportInput(c);
    if (extracted.error) {
      return c.json({ ok: false, error: extracted.error }, 400);
    }

    const report = await validateBulkCourseUpdates(sql, extracted);
    if (!report.ok) {
      const safeRows = report.rows
        .filter((r) => r.status === "error")
        .map(({ beforeRow: _b, patch: _p, insertData: _i, ...rest }) => rest);
      return c.json(
        {
          ok: false,
          error: "VALIDATION_FAILED",
          message: "Bulk update rejected: fix all error rows before applying.",
          headerErrors: report.headerErrors,
          summary: report.summary,
          rows: safeRows,
        },
        422,
      );
    }

    const toUpdateRows = report.rows.filter((r) => r.status === "update" && r.patch && r.courseId);
    const toAddRows = report.rows.filter((r) => r.status === "add" && r.insertData);
    const rawBytes = extracted.fileBuffer || Buffer.from(String(extracted.csvText || ""), "utf8");
    const fileSha256 = crypto.createHash("sha256").update(rawBytes).digest("hex");
    const allowedSet = new Set(UPDATABLE_COLUMNS);
    const insertAllowedCols = new Set(["hl_course_id", "country", ...UPDATABLE_COLUMNS]);
    const COL_SQL_CAST = {
      latitude: "numeric",
      longitude: "numeric",
      holes: "integer",
      par: "integer",
      green_fee_year: "integer",
      min_18h_green_fee: "numeric",
      max_18h_green_fee: "numeric",
      green_fee_verified_at: "timestamptz",
    };

    const [hasBackupTablePre] = await sql(
      `SELECT to_regclass('public.course_bulk_update_backups') IS NOT NULL AS exists`,
    );
    if (toUpdateRows.length > 0 && !hasBackupTablePre?.exists) {
      return c.json(
        {
          ok: false,
          error: "MIGRATION_REQUIRED",
          message: "Bulk update backup table is not initialized. Apply migrations before running bulk update.",
        },
        503,
      );
    }

    const { backupId, updatedIds, addedIds } = await sql.transaction(async (tx) => {
      // 1. Save full pre-update backup snapshot before modifying any row
      const snapshot = toUpdateRows.map((r) => r.beforeRow);
      let bId = null;
      if (hasBackupTablePre?.exists) {
        const [bRow] = await tx(
          `INSERT INTO course_bulk_update_backups (country, filename, file_sha256, admin_id, admin_email, row_count, snapshot)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
           RETURNING id`,
          [
            report.country,
            extracted.filename,
            fileSha256,
            admin.id,
            admin.email,
            snapshot.length,
            JSON.stringify(snapshot),
          ],
        );
        bId = bRow?.id ?? null;
      }

      // 2. Apply batched in-place UPDATEs (100 rows per query, preserving internal course.id & all FKs!)
      const ids = [];
      const CHUNK = 100;
      for (let start = 0; start < toUpdateRows.length; start += CHUNK) {
        const slice = toUpdateRows.slice(start, start + CHUNK);
        const chunkCols = [];
        const seenCol = new Set();
        for (const row of slice) {
          for (const col of Object.keys(row.patch)) {
            if (allowedSet.has(col) && !seenCol.has(col)) {
              seenCol.add(col);
              chunkCols.push(col);
            }
          }
        }
        if (!chunkCols.length) continue;

        const params = [];
        const valueRows = [];
        for (const row of slice) {
          const rowPh = [];
          params.push(row.courseId);
          rowPh.push(`$${params.length}::int`);
          for (const col of chunkCols) {
            const val = Object.prototype.hasOwnProperty.call(row.patch, col)
              ? row.patch[col]
              : (row.beforeRow?.[col] ?? null);
            params.push(val);
            const cast = COL_SQL_CAST[col] || "text";
            rowPh.push(`$${params.length}::${cast}`);
          }
          valueRows.push(`(${rowPh.join(", ")})`);
        }
        params.push(report.country);
        const countryIdx = params.length;
        const setClause = chunkCols.map((col) => `${col} = v.${col}`).concat("updated_at = NOW()");
        const colNames = ["id", ...chunkCols].join(", ");
        const updated = await tx(
          `UPDATE courses AS c
              SET ${setClause.join(", ")}
             FROM (VALUES ${valueRows.join(", ")}) AS v(${colNames})
            WHERE c.id = v.id
              AND LOWER(TRIM(COALESCE(c.country, ''))) = LOWER(TRIM($${countryIdx}))
            RETURNING c.id`,
          params,
        );
        for (const u of updated) ids.push(u.id);
      }

      // 3. Insert any new IDs in batched multi-row chunks in the same country transaction
      const newIds = [];
      for (let start = 0; start < toAddRows.length; start += CHUNK) {
        const slice = toAddRows.slice(start, start + CHUNK);
        const cols = [];
        const seenCol = new Set();
        for (const row of slice) {
          for (const [col, val] of Object.entries(row.insertData)) {
            if (insertAllowedCols.has(col) && val !== undefined && !seenCol.has(col)) {
              seenCol.add(col);
              cols.push(col);
            }
          }
        }
        if (!cols.length) continue;

        const params = [];
        const valueRows = [];
        for (const row of slice) {
          const rowPh = [];
          for (const col of cols) {
            params.push(row.insertData[col] ?? null);
            rowPh.push(`$${params.length}`);
          }
          rowPh.push("false");
          valueRows.push(`(${rowPh.join(", ")})`);
        }
        const inserted = await tx(
          `INSERT INTO courses (${[...cols, "is_hidden"].join(", ")})
           VALUES ${valueRows.join(", ")}
           RETURNING id`,
          params,
        );
        for (const ins of inserted) newIds.push(ins.id);
      }

      await writeAuditLog(tx, {
        admin,
        action: "courses_bulk_updated",
        targetType: "course_bulk_update",
        targetId: bId ? String(bId) : fileSha256.slice(0, 16),
        newValue: {
          country: report.country,
          filename: extracted.filename,
          file_sha256: fileSha256,
          backup_id: bId,
          updated_count: ids.length,
          added_count: newIds.length,
          unchanged_count: report.summary.unchanged,
          course_ids: ids.slice(0, 50),
          added_course_ids: newIds.slice(0, 50),
        },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });

      return { backupId: bId, updatedIds: ids, addedIds: newIds };
    });

    return c.json({
      ok: true,
      country: report.country,
      backupId,
      updatedCount: updatedIds.length,
      addedCount: addedIds.length,
      unchangedCount: report.summary.unchanged,
      courseIds: updatedIds,
      addedIds,
    });
  });

  // GET /api/courses — searchable/filterable list formatted as "Club Name — Course Name — Location"
  // GET /api/courses/export — every course matching the current search and filter.
  app.get("/export", async (c) => {
    const admin = c.get("admin");
    const { clause, params } = courseFilter(c);
    const rows = await sql(
      `SELECT c.club_name, c.name AS course_name, c.city, c.county, c.country, c.region,
              c.latitude, c.longitude, c.course_type, c.holes, c.par, c.description, c.website,
              c.course_image_url, c.official_logo_url, c.hl_course_id, c.hl_club_id, c.course_status,
              c.id, CASE WHEN COALESCE(c.is_hidden, false) THEN 'hidden' ELSE 'visible' END AS app_visibility
       FROM courses c
       ${clause}
       ORDER BY c.club_name ASC NULLS LAST, c.name ASC, c.id ASC`,
      params,
    );
    await writeAuditLog(sql, {
      admin,
      action: "courses_exported",
      targetType: "course",
      newValue: { exported_rows: rows.length },
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });
    return csvDownload(
      c,
      "heathland-courses",
      toCsv([...TEMPLATE_HEADERS, "id", "app_visibility"], rows),
    );
  });

  app.get("/", async (c) => {
    const page = Math.max(1, Number(c.req.query("page") || 1) || 1);
    const limit = Math.min(50, Math.max(1, Number(c.req.query("limit") || 50) || 50));
    const offset = (page - 1) * limit;
    const { clause, params, push } = courseFilter(c);

    const [{ total }] = await sql(`SELECT COUNT(*)::int AS total FROM courses c ${clause}`, params);

    const rows = await sql(
      `SELECT c.id, c.club_name, c.name, c.display_name, c.city, c.county, c.country, c.region,
              c.latitude, c.longitude, c.course_type, c.holes, c.par, c.description, c.website,
              c.course_image_url, c.official_logo_url, c.course_status, c.is_claimed,
              COALESCE(c.is_hidden, false) AS is_hidden, c.hidden_reason,
              (SELECT COUNT(*)::int FROM course_photos cp WHERE cp.course_id = c.id AND cp.deleted_at IS NULL) AS photo_count
       FROM courses c
       ${clause}
       ORDER BY c.club_name ASC NULLS LAST, c.name ASC, c.id ASC
       LIMIT ${push(limit)} OFFSET ${push(offset)}`,
      params,
    );

    const countries = await sql(
      `SELECT DISTINCT country FROM courses WHERE country IS NOT NULL AND TRIM(country) <> '' ORDER BY country ASC`,
    );

    return c.json({
      courses: rows.map((r) => ({ ...r, formatted_label: formatAdminCourseLabel(r) })),
      total,
      page,
      limit,
      countries: countries.map((r) => r.country),
    });
  });

  // GET /api/courses/:id — course details + photos
  app.get("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id < 1) return c.json({ error: "INVALID_ID" }, 400);

    const rows = await sql(`SELECT * FROM courses WHERE id = $1 LIMIT 1`, [id]);
    if (!rows.length) return c.json({ error: "NOT_FOUND" }, 404);
    const course = rows[0];
    const photos = await sql(
      // Same order as the app's Photos tab.
      `SELECT id, image_url, caption, moderation_status, is_featured, is_official, uploaded_at
       FROM course_photos WHERE course_id = $1 AND deleted_at IS NULL
       ORDER BY is_featured DESC, NULLIF(display_order, 0) ASC NULLS LAST, uploaded_at DESC, id DESC`,
      [id],
    );
    return c.json({
      course: { ...course, formatted_label: formatAdminCourseLabel(course) },
      photos,
    });
  });

  // POST /api/courses — add new course/club
  app.post("/", async (c) => {
    const admin = c.get("admin");
    const body = await c.req.json().catch(() => ({}));
    const clubName = String(body.club_name || "").trim();
    const name = String(body.name || "").trim();
    const country = String(body.country || "").trim();
    const lat = body.latitude !== "" && body.latitude != null ? Number(body.latitude) : null;
    const lng = body.longitude !== "" && body.longitude != null ? Number(body.longitude) : null;

    if (!clubName || !name || !country) {
      return c.json(
        { error: "INVALID_INPUT", message: "Club name, course name, and country are required." },
        400,
      );
    }
    if (lat != null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) {
      return c.json({ error: "INVALID_COORDS", message: "Invalid latitude." }, 400);
    }
    if (lng != null && (!Number.isFinite(lng) || lng < -180 || lng > 180)) {
      return c.json({ error: "INVALID_COORDS", message: "Invalid longitude." }, 400);
    }

    const website = cleanUrl(body.website);
    const imageUrl = cleanUrl(body.course_image_url);
    const logoUrl = cleanUrl(body.official_logo_url);
    if (website === "__INVALID__" || imageUrl === "__INVALID__" || logoUrl === "__INVALID__") {
      return c.json({ error: "INVALID_URL", message: "URLs must start with http:// or https://." }, 400);
    }

    const displayName = formatAdminCourseLabel({
      club_name: clubName,
      name,
      city: body.city,
      county: body.county,
      country,
    });

    const created = await sql.transaction(async (tx) => {
      const { hlCourseId, hlClubId } = await resolveCourseAndClubIds(tx, {
        clubName,
        country,
        existingHlCourseId: body.hl_course_id,
        existingHlClubId: body.hl_club_id,
      });

      const [row] = await tx(
        `INSERT INTO courses (
           club_name, name, display_name, city, county, country, region,
           latitude, longitude, course_type, holes, par, description,
           website, course_image_url, official_logo_url, hl_course_id, hl_club_id, is_hidden
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,false)
         RETURNING *`,
        [
          clubName,
          name,
          displayName,
          String(body.city || "").trim() || null,
          String(body.county || "").trim() || null,
          country,
          String(body.region || "").trim() || null,
          lat,
          lng,
          normalizeCourseType(body.course_type),
          body.holes ? Number(body.holes) : null,
          body.par ? Number(body.par) : null,
          String(body.description || "").trim() || null,
          website,
          imageUrl,
          logoUrl,
          hlCourseId,
          hlClubId,
        ],
      );

      await writeAuditLog(tx, {
        admin,
        action: "course_created",
        targetType: "course",
        targetId: row.id,
        newValue: {
          formatted_label: formatAdminCourseLabel(row),
          club_name: row.club_name,
          name: row.name,
          country: row.country,
          hl_course_id: row.hl_course_id,
          hl_club_id: row.hl_club_id,
        },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });

      return row;
    });

    return c.json({ course: { ...created, formatted_label: formatAdminCourseLabel(created) } }, 201);
  });

  // PATCH /api/courses/:id — edit course/club details, description, photos, logo
  app.patch("/:id", async (c) => {
    const admin = c.get("admin");
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id < 1) return c.json({ error: "INVALID_ID" }, 400);

    const existingRows = await sql(`SELECT * FROM courses WHERE id = $1 LIMIT 1`, [id]);
    if (!existingRows.length) return c.json({ error: "NOT_FOUND" }, 404);
    const prev = existingRows[0];

    const body = await c.req.json().catch(() => ({}));
    const fields = [
      "club_name",
      "name",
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
      "course_status",
    ];

    const next = { ...prev };
    for (const f of fields) {
      if (!(f in body)) continue;
      if (["website", "course_image_url", "official_logo_url"].includes(f)) {
        const u = cleanUrl(body[f]);
        if (u === "__INVALID__") {
          return c.json({ error: "INVALID_URL", message: `Invalid URL for ${f}.` }, 400);
        }
        next[f] = u;
      } else if (["latitude", "longitude", "holes", "par"].includes(f)) {
        if (body[f] === "" || body[f] == null) {
          next[f] = null;
        } else {
          const n = Number(body[f]);
          if (
            !Number.isFinite(n) ||
            (f === "latitude" && (n < -90 || n > 90)) ||
            (f === "longitude" && (n < -180 || n > 180)) ||
            ((f === "holes" || f === "par") && (!Number.isInteger(n) || n < 1 || n > 200))
          ) {
            return c.json({ error: "INVALID_NUMBER", message: `Invalid value for ${f}.` }, 400);
          }
          next[f] = n;
        }
      } else if (f === "course_type") {
        next[f] = normalizeCourseType(body[f]);
      } else {
        next[f] = String(body[f] ?? "").trim() || null;
      }
    }
    if (!next.club_name || !next.name || !next.country) {
      return c.json(
        { error: "MISSING_REQUIRED", message: "Club name, course name, and country are required." },
        400,
      );
    }

    const displayName = formatAdminCourseLabel(next);
    const [updated] = await sql(
      `UPDATE courses
       SET club_name=$1, name=$2, display_name=$3, city=$4, county=$5, country=$6, region=$7,
           latitude=$8, longitude=$9, course_type=$10, holes=$11, par=$12, description=$13,
           website=$14, course_image_url=$15, official_logo_url=$16, course_status=$17, updated_at=NOW()
       WHERE id = $18
       RETURNING *`,
      [
        next.club_name,
        next.name,
        displayName,
        next.city,
        next.county,
        next.country,
        next.region,
        next.latitude,
        next.longitude,
        next.course_type,
        next.holes,
        next.par,
        next.description,
        next.website,
        next.course_image_url,
        next.official_logo_url,
        next.course_status || "active",
        id,
      ],
    );

    const diffPrev = {};
    const diffNext = {};
    for (const f of fields) {
      if (prev[f] !== updated[f]) {
        diffPrev[f] = prev[f];
        diffNext[f] = updated[f];
      }
    }

    await writeAuditLog(sql, {
      admin,
      action: "course_updated",
      targetType: "course",
      targetId: id,
      previousValue: diffPrev,
      newValue: { ...diffNext, formatted_label: displayName },
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });

    return c.json({ course: { ...updated, formatted_label: displayName } });
  });

  // PATCH /api/courses/:id/visibility — hide / unhide course
  app.patch("/:id/visibility", async (c) => {
    const admin = c.get("admin");
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id < 1) return c.json({ error: "INVALID_ID" }, 400);

    const body = await c.req.json().catch(() => ({}));
    const isHidden = Boolean(body.is_hidden);
    const reason = String(body.reason || "").trim() || null;

    const existing = await sql(
      `SELECT id, club_name, name, city, county, country, COALESCE(is_hidden,false) AS is_hidden FROM courses WHERE id = $1`,
      [id],
    );
    if (!existing.length) return c.json({ error: "NOT_FOUND" }, 404);

    const [updated] = await sql(
      `UPDATE courses
       SET is_hidden = $1,
           hidden_at = CASE WHEN $1 THEN NOW() ELSE NULL END,
           hidden_by_admin_id = CASE WHEN $1 THEN $2::uuid ELSE NULL END,
           hidden_reason = CASE WHEN $1 THEN $3 ELSE NULL END,
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [isHidden, admin.id, reason, id],
    );

    await writeAuditLog(sql, {
      admin,
      action: isHidden ? "course_hidden" : "course_unhidden",
      targetType: "course",
      targetId: id,
      reason,
      previousValue: { is_hidden: existing[0].is_hidden },
      newValue: { is_hidden: isHidden, formatted_label: formatAdminCourseLabel(updated) },
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });

    return c.json({ course: { ...updated, formatted_label: formatAdminCourseLabel(updated) } });
  });

  // POST /api/courses/:id/photos — add a course photo by URL (uploads go to /api/uploads first)
  app.post("/:id/photos", async (c) => {
    const admin = c.get("admin");
    const id = Number(c.req.param("id"));
    const body = await c.req.json().catch(() => ({}));
    const imageUrl = cleanUrl(body.image_url);
    if (!imageUrl || imageUrl === "__INVALID__") {
      return c.json({ error: "INVALID_URL", message: "A valid image URL or file is required." }, 400);
    }
    const caption = String(body.caption || "").trim() || null;

    const [photo] = await sql(
      // New photos go to the end of the admin's order.
      `INSERT INTO course_photos (course_id, image_url, caption, photo_type, is_official, moderation_status, moderated_by_admin_id, display_order)
       VALUES ($1, $2, $3, 'official', true, 'approved', $4,
               (SELECT COALESCE(MAX(display_order), 0) + 1 FROM course_photos WHERE course_id = $1 AND deleted_at IS NULL))
       RETURNING *`,
      [id, imageUrl, caption, admin.id],
    );
    await writeAuditLog(sql, {
      admin,
      action: "course_photo_uploaded",
      targetType: "course_photo",
      targetId: photo.id,
      newValue: { course_id: id, image_url: imageUrl, caption },
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });
    return c.json({ photo }, 201);
  });

  // PUT /api/courses/:id/photos/order — { ids } in the order to show them
  app.put("/:id/photos/order", async (c) => {
    const id = Number(c.req.param("id"));
    const body = await c.req.json().catch(() => ({}));
    const ids = Array.isArray(body.ids) ? body.ids.map(Number) : [];
    const current = Number.isInteger(id) && id > 0
      ? await sql(
          `SELECT id FROM course_photos WHERE course_id = $1 AND deleted_at IS NULL
           ORDER BY is_featured DESC, NULLIF(display_order, 0) ASC NULLS LAST, uploaded_at DESC, id DESC`,
          [id],
        )
      : [];
    const known = new Set(current.map((p) => p.id));
    if (!ids.length || ids.length !== known.size || new Set(ids).size !== ids.length || !ids.every((p) => known.has(p)))
      return c.json({ error: "INVALID_INPUT", message: "The photos have changed. Close and reopen the course." }, 409);

    await sql.transaction(async (tx) => {
      for (let i = 0; i < ids.length; i++)
        await tx(`UPDATE course_photos SET display_order = $1 WHERE id = $2`, [i + 1, ids[i]]);
      await writeAuditLog(tx, {
        admin: c.get("admin"),
        action: "course_photos_reordered",
        targetType: "course",
        targetId: id,
        previousValue: { photo_ids: current.map((p) => p.id) },
        newValue: { photo_ids: ids },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });
    });
    return c.json({ ok: true });
  });

  // PATCH /api/courses/:id/photos/:photoId — caption or replacement image of an official photo
  app.patch("/:id/photos/:photoId", async (c) => {
    const id = Number(c.req.param("id"));
    const photoId = Number(c.req.param("photoId"));
    const body = await c.req.json().catch(() => ({}));
    const [prev] = Number.isInteger(id) && Number.isInteger(photoId)
      ? await sql(
          `SELECT id, image_url, caption, is_official FROM course_photos
           WHERE id = $1 AND course_id = $2 AND deleted_at IS NULL`,
          [photoId, id],
        )
      : [];
    if (!prev) return c.json({ error: "NOT_FOUND" }, 404);
    // A member's own photo and words are never rewritten; it can only be removed.
    if (!prev.is_official)
      return c.json({ error: "NOT_OFFICIAL", message: "Members' photos can be removed but not edited." }, 403);

    const imageUrl = "image_url" in body ? cleanUrl(body.image_url) : prev.image_url;
    if (!imageUrl || imageUrl === "__INVALID__")
      return c.json({ error: "INVALID_URL", message: "A valid image URL is required." }, 400);
    const caption = "caption" in body ? String(body.caption || "").trim().slice(0, 300) || null : prev.caption;
    const [photo] = await sql(
      `UPDATE course_photos
         SET image_url = $1, caption = $2,
             thumbnail_url = CASE WHEN image_url = $1 THEN thumbnail_url ELSE NULL END
       WHERE id = $3 RETURNING *`,
      [imageUrl, caption, photoId],
    );
    if (imageUrl !== prev.image_url || caption !== prev.caption)
      await writeAuditLog(sql, {
        admin: c.get("admin"),
        action: "course_photo_updated",
        targetType: "course_photo",
        targetId: photoId,
        previousValue: { image_url: prev.image_url, caption: prev.caption },
        newValue: { course_id: id, image_url: imageUrl, caption },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });
    return c.json({ photo });
  });

  // DELETE /api/courses/:id/photos/:photoId
  app.delete("/:id/photos/:photoId", async (c) => {
    const admin = c.get("admin");
    const courseId = Number(c.req.param("id"));
    const photoId = Number(c.req.param("photoId"));
    if (!Number.isInteger(courseId) || courseId < 1 || !Number.isInteger(photoId) || photoId < 1) {
      return c.json({ error: "INVALID_ID" }, 400);
    }
    const rows = await sql(
      `UPDATE course_photos
          SET deleted_at = NOW(), moderated_by_admin_id = $1
        WHERE id = $2 AND course_id = $3 AND deleted_at IS NULL
        RETURNING id, course_id, image_url`,
      [admin.id, photoId, courseId],
    );
    if (!rows.length) return c.json({ error: "NOT_FOUND" }, 404);
    await writeAuditLog(sql, {
      admin,
      action: "course_photo_removed",
      targetType: "course_photo",
      targetId: photoId,
      previousValue: rows[0],
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });
    return c.json({ ok: true });
  });

  // DELETE /api/courses/:id — Owner-only hard delete (blocked if rounds/reviews exist)
  app.delete("/:id", requireAdmin(sql, { ownerOnly: true }), async (c) => {
    const admin = c.get("admin");
    const id = Number(c.req.param("id"));
    const existing = await sql(`SELECT id, club_name, name, country FROM courses WHERE id = $1`, [id]);
    if (!existing.length) return c.json({ error: "NOT_FOUND" }, 404);

    const [{ refs }] = await sql(
      `SELECT (
         (SELECT COUNT(*) FROM played_courses WHERE course_id = $1) +
         (SELECT COUNT(*) FROM course_reviews WHERE course_id = $1)
       )::int AS refs`,
      [id],
    );
    if (refs > 0) {
      return c.json(
        {
          error: "COURSE_HAS_ACTIVITY",
          message: "This course has recorded rounds or reviews. Hide it instead of deleting.",
        },
        409,
      );
    }

    await sql(`DELETE FROM courses WHERE id = $1`, [id]);
    await writeAuditLog(sql, {
      admin,
      action: "course_deleted",
      targetType: "course",
      targetId: id,
      previousValue: existing[0],
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });
    return c.json({ ok: true });
  });

  return app;
}
