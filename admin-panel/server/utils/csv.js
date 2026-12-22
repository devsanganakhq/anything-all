import { gzipSync } from "node:zlib";
import Papa from "papaparse";

/**
 * A cell that a spreadsheet would run as a formula is prefixed with a quote.
 * Plain numbers (such as a negative longitude) are left as they are.
 */
function safeCell(value) {
  if (value == null) return "";
  if (value instanceof Date) return value.toISOString();
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  return /^[=+\-@\t\r]/.test(text) && !/^[+-]?\d+(\.\d+)?$/.test(text) ? `'${text}` : text;
}

export function toCsv(headers, rows) {
  const data = rows.map((row) => headers.map((h) => safeCell(row[h])));
  return Papa.unparse([headers, ...data]) + "\r\n";
}

/**
 * CSV file download. Compressed when the browser accepts it, because the full
 * course catalogue is too large to send plain from a serverless function.
 */
export function csvDownload(c, name, csv) {
  // The byte-order mark makes Excel read the file as UTF-8.
  let body = Buffer.from(`\uFEFF${csv}`, "utf8");
  const headers = {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.csv"`,
    "Cache-Control": "no-store",
    Vary: "Accept-Encoding",
  };
  if (/\bgzip\b/.test(c.req.header("accept-encoding") || "")) {
    body = gzipSync(body);
    headers["Content-Encoding"] = "gzip";
  }
  return c.body(body, 200, headers);
}
