// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import XLSX from "xlsx";
import { test, expect } from "vitest";
import {
  BOUNDS,
  NEW_COUNTRY_WORKBOOKS,
  normalizeNewCountryRow,
  statusOf,
  terrainOf,
} from "../../../../../../scripts/lib/newCountryCourses.js";
import { COUNTRY_FLAGS, countryFlag } from "../../../../../../../mobile/src/utils/countryFlags.js";

const A = NEW_COUNTRY_WORKBOOKS.find((s) => s.key === "isle_of_man");
const B = NEW_COUNTRY_WORKBOOKS.find((s) => s.key === "south_korea");
const row = (extra) => ({ hl_course_id: "X-1", club_name: "Club", course_name: "Old", country: "Isle of Man", latitude: 54.2, longitude: -4.5, holes: 18, par: 72, ...extra });

test("a good row keeps everything and is ready for the map", () => {
  const { course, issues } = normalizeNewCountryRow(row({}), A);
  expect(issues).toEqual([]);
  expect(course).toMatchObject({ hl_course_id: "X-1", name: "Old", club_name: "Club", country: "Isle of Man", holes: 18, par: 72, mvp_data_status: "ready" });
});

test("no row is dropped for a bad coordinate: the pin is removed or corrected and reported", () => {
  const swapped = normalizeNewCountryRow(row({ latitude: -4.5, longitude: 54.2 }), A);
  expect(swapped.course).toMatchObject({ latitude: 54.2, longitude: -4.5 });
  expect(swapped.issues[0]).toMatch(/swapped/);
  const outside = normalizeNewCountryRow(row({ latitude: 40, longitude: 10 }), A);
  expect(outside.course).toMatchObject({ latitude: null, longitude: null, mvp_data_status: "needs_coords" });
  expect(outside.coordinateRemoved).toBe(true);
  const none = normalizeNewCountryRow(row({ latitude: "", longitude: "" }), A);
  expect(none.course.name).toBe("Old");
  expect(none.noCoordinates).toBe(true);
  expect(normalizeNewCountryRow(row({ latitude: 0, longitude: 0 }), A).noCoordinates).toBe(true);
});

test("names fall back from course to club, and local-language sheets prefer English", () => {
  expect(normalizeNewCountryRow(row({ course_name: "" }), A).course.name).toBe("Club");
  const korea = normalizeNewCountryRow(
    { course_id: "KR-1", venue_name: "오크힐스", venue_name_en: "Oak Hills", course_name: "", province: "경기도", country: "South Korea", latitude: 37.5, longitude: 127 }, B);
  expect(korea.course).toMatchObject({ hl_course_id: "KR-1", name: "Oak Hills", club_name: "Oak Hills", county: "경기도" });
  expect(normalizeNewCountryRow({ course_id: "", club_name: "x" }, B).course).toBeNull();
  expect(normalizeNewCountryRow({ course_id: "KR-2" }, B).course).toBeNull();
});

test("holes and par are kept when plausible; 27-hole par 108 is valid", () => {
  expect(normalizeNewCountryRow(row({ holes: 27, par: 108 }), A).course).toMatchObject({ holes: 27, par: 108 });
  expect(normalizeNewCountryRow(row({ holes: 18, par: 108 }), A).course.par).toBeNull();
  expect(normalizeNewCountryRow(row({ holes: "", par: "" }), A).course).toMatchObject({ holes: null, par: null });
});

test("status and terrain are read from the sheets' free text", () => {
  expect(statusOf("Open")).toBe("active");
  expect(statusOf("Temporarily closed")).toBe("temporarily_closed");
  expect(statusOf("Listed in current directory; opening not independently confirmed")).toBe("active");
  expect(statusOf("Permanently closed")).toBe("permanently_closed");
  expect(terrainOf("Heathland links")).toBe("Links");
  expect(terrainOf("Coastal parkland")).toBe("Parkland");
  expect(terrainOf("Handicap")).toBeNull();
  expect(terrainOf("Pitch & Putt")).toBeNull();
});

test("every new country has a flag and map bounds", () => {
  for (const spec of NEW_COUNTRY_WORKBOOKS) {
    expect(BOUNDS[spec.country], spec.country).toBeTruthy();
    expect(countryFlag(spec.country), spec.country).not.toBe("🌍");
  }
  expect(COUNTRY_FLAGS.india).toBe("🇮🇳");
});

const masters = "../Heathland_Links_Master_Course_Database_COMPLETE/";
test.skipIf(!NEW_COUNTRY_WORKBOOKS.every((s) => existsSync(masters + s.file)))(
  "every row of every workbook becomes a course, with a unique id and a name",
  () => {
    const ids = new Set();
    let rows = 0;
    for (const spec of NEW_COUNTRY_WORKBOOKS) {
      const wb = XLSX.readFile(masters + spec.file);
      for (const sheet of [spec.sheet, ...(spec.extraSheets || [])])
        for (const raw of XLSX.utils.sheet_to_json(wb.Sheets[sheet], { defval: "" })) {
          rows++;
          const { course } = normalizeNewCountryRow(raw, spec, sheet);
          expect(course, `${spec.key} ${raw[spec.idCol]}`).toBeTruthy();
          expect(ids.has(course.hl_course_id), course.hl_course_id).toBe(false);
          ids.add(course.hl_course_id);
          if (course.latitude != null) expect(course.country).toBe(spec.country);
        }
    }
    expect(ids.size).toBe(rows);
    expect(rows).toBeGreaterThan(10000);
  },
  120000,
);
