/**
 * Add the new-country workbooks to the course database without touching any
 * existing course. Only courses whose hl_course_id is not already present are
 * inserted; nothing is updated, wiped or re-ranked.
 *
 * Usage (from web/):
 *   node scripts/add-countries.mjs --dry-run   read the workbooks and write the report only
 *   node scripts/add-countries.mjs --apply     insert the missing courses (needs DATABASE_URL)
 *   node scripts/add-countries.mjs --verify    compare the database with the workbooks
 *
 * The workbooks live in ../Heathland_Links_Master_Course_Database_COMPLETE/.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import XLSX from "xlsx";
import {
  NEW_COUNTRY_WORKBOOKS,
  duplicateGroups,
  normalizeNewCountryRow,
} from "./lib/newCountryCourses.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(__dirname, "..");
const mastersDir = resolve(webRoot, "..", "Heathland_Links_Master_Course_Database_COMPLETE");
const outDir = resolve(__dirname, "output");
const BATCH = 50;

const flags = new Set(process.argv.slice(2));
if (!["--dry-run", "--apply", "--verify"].some((f) => flags.has(f))) {
  console.error("Specify --dry-run, --apply or --verify");
  process.exit(1);
}

export function loadAll() {
  const courses = [];
  const perCountry = [];
  const attention = [];
  for (const spec of NEW_COUNTRY_WORKBOOKS) {
    const file = resolve(mastersDir, spec.file);
    if (!existsSync(file)) throw new Error(`Missing workbook: ${file}`);
    const wb = XLSX.readFile(file);
    const sheets = [spec.sheet, ...(spec.extraSheets || [])];
    const stats = { country: spec.country, file: spec.file, source_rows: 0, imported: 0, with_coordinates: 0,
      without_coordinates: 0, coordinates_removed: 0, unusable_rows: 0, duplicate_ids: 0, fixed_or_flagged: 0 };
    const seen = new Set();
    const mine = [];
    for (const sheetName of sheets) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { defval: "" });
      for (const raw of rows) {
        stats.source_rows++;
        const r = normalizeNewCountryRow(raw, spec, sheetName);
        if (!r.course) {
          stats.unusable_rows++;
          attention.push({ country: spec.country, id: raw[spec.idCol] || "", name: "", problem: r.issues.join("; "), sheet: sheetName });
          continue;
        }
        if (seen.has(r.course.hl_course_id)) {
          stats.duplicate_ids++;
          attention.push({ country: spec.country, id: r.course.hl_course_id, name: r.course.name, problem: "course id appears twice; second copy not added", sheet: sheetName });
          continue;
        }
        seen.add(r.course.hl_course_id);
        mine.push(r.course);
        if (r.course.latitude != null) stats.with_coordinates++;
        else if (r.coordinateRemoved) stats.coordinates_removed++;
        else stats.without_coordinates++;
        if (r.issues.length) stats.fixed_or_flagged++;
        if (r.issues.length || r.course.latitude == null)
          attention.push({ country: spec.country, id: r.course.hl_course_id, name: r.course.display_name,
            problem: [r.course.latitude == null && !r.coordinateRemoved ? "no coordinates in the workbook (listed and searchable, no map pin)" : null, ...r.issues].filter(Boolean).join("; "), sheet: sheetName });
      }
    }
    stats.imported = mine.length;
    stats.same_club_course_place_twice = duplicateGroups(mine).length;
    perCountry.push(stats);
    courses.push(...mine);
  }
  const ids = new Map();
  for (const c of courses) ids.set(c.hl_course_id, (ids.get(c.hl_course_id) || 0) + 1);
  return { courses, perCountry, attention, crossCountryDuplicateIds: [...ids].filter(([, n]) => n > 1).map(([id]) => id) };
}

const csvCell = (v) => (/[",\n]/.test(String(v ?? "")) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ""));
function writeReport(report, attention) {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(resolve(outDir, "new-countries-report.json"), JSON.stringify(report, null, 2));
  writeFileSync(resolve(outDir, "new-countries-attention.csv"),
    ["country,hl_course_id,name,problem,sheet", ...attention.map((a) => [a.country, a.id, a.name, a.problem, a.sheet].map(csvCell).join(","))].join("\n"));
}

function loadEnv() {
  for (const name of [".env", "env"]) {
    const p = resolve(webRoot, name);
    if (!existsSync(p)) continue;
    for (const line of readFileSync(p, "utf8").split("\n")) {
      const t = line.trim();
      if (!t || t.startsWith("#") || !t.includes("=")) continue;
      const k = t.slice(0, t.indexOf("=")).trim();
      let v = t.slice(t.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "");
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

const COLUMNS = ["name", "club_name", "display_name", "hl_course_id", "hl_club_id", "city", "county", "region",
  "country", "latitude", "longitude", "course_type", "holes", "par", "website", "course_status",
  "mvp_data_status", "mvp_missing_fields"];

async function main() {
  const { courses, perCountry, attention, crossCountryDuplicateIds } = loadAll();
  const total = (key) => perCountry.reduce((n, c) => n + c[key], 0);
  const report = { generated_at: new Date().toISOString(), mode: [...flags][0], perCountry,
    totals: { source_rows: total("source_rows"), imported: courses.length, with_coordinates: total("with_coordinates"),
      without_coordinates: total("without_coordinates"), coordinates_removed: total("coordinates_removed") },
    cross_country_duplicate_ids: crossCountryDuplicateIds };
  console.table(perCountry.map(({ country, source_rows, imported, with_coordinates, without_coordinates, coordinates_removed, fixed_or_flagged, same_club_course_place_twice }) =>
    ({ country, source_rows, imported, with_coordinates, without_coordinates, coordinates_removed, fixed_or_flagged, same_club_course_place_twice })));
  console.log("TOTAL", report.totals);

  if (flags.has("--dry-run")) {
    writeReport(report, attention);
    console.log(`Report written to scripts/output/ (${attention.length} rows need attention)`);
    return;
  }

  loadEnv();
  if (!process.env.DATABASE_URL) { console.error("DATABASE_URL is not set"); process.exit(1); }
  const { neon } = await import("@neondatabase/serverless");
  const sql = neon(process.env.DATABASE_URL);

  const retry = async (fn) => {
    for (let attempt = 0; ; attempt++) {
      try { return await fn(); } catch (err) {
        if (attempt >= 5 || !/fetch failed|timeout|ECONN|ETIMEDOUT|503|429/i.test(String(err?.message))) throw err;
        await new Promise((r) => setTimeout(r, 1500 * 2 ** attempt));
      }
    }
  };
  const existing = new Set((await retry(() => sql`SELECT hl_course_id FROM courses WHERE hl_course_id IS NOT NULL`)).map((r) => r.hl_course_id));

  if (flags.has("--verify")) {
    const missing = courses.filter((c) => !existing.has(c.hl_course_id));
    const rows = await retry(() => sql`SELECT country, COUNT(*)::int AS n, COUNT(latitude)::int AS coords FROM courses
      WHERE country = ANY(${perCountry.map((p) => p.country)}) GROUP BY country`);
    console.table(rows);
    console.log(`Workbook courses missing from the database: ${missing.length}`);
    process.exitCode = missing.length ? 1 : 0;
    return;
  }

  const todo = courses.filter((c) => !existing.has(c.hl_course_id));
  console.log(`Already present: ${courses.length - todo.length}. Inserting: ${todo.length}`);
  let done = 0;
  for (let i = 0; i < todo.length; i += BATCH) {
    const batch = todo.slice(i, i + BATCH);
    const placeholders = batch.map((_, r) => `(${COLUMNS.map((_, c) => `$${r * COLUMNS.length + c + 1}`).join(",")})`).join(",");
    const values = batch.flatMap((row) => COLUMNS.map((col) => (col === "mvp_missing_fields" ? JSON.stringify(row[col]) : row[col] ?? null)));
    await retry(() => sql(`INSERT INTO courses (${COLUMNS.join(", ")}) VALUES ${placeholders} ON CONFLICT (hl_course_id) DO NOTHING`, values));
    done += batch.length;
    process.stdout.write(`\rInserted ${done}/${todo.length}`);
  }
  process.stdout.write("\n");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(resolve(outDir, "new-countries-inserted-ids.json"), JSON.stringify(todo.map((c) => c.hl_course_id)));
  report.inserted_now = todo.length;
  writeReport(report, attention);
}

main().catch((err) => { console.error(err); process.exit(1); });
