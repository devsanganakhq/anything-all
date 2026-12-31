import React, { useEffect, useMemo, useState } from "react";
import { Download, Upload, CheckCircle2, AlertTriangle, FileSpreadsheet, Lock, RefreshCw, ChevronLeft, ChevronRight } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { Badge } from "../components/Badge.jsx";
import { useToast } from "../components/Toast.jsx";

export function BulkUploadPage() {
  const toast = useToast();
  const [mode, setMode] = useState("upload"); // 'upload' | 'update'
  const [countries, setCountries] = useState([]);
  const [selectedCountry, setSelectedCountry] = useState("");
  const [file, setFile] = useState(null);
  const [report, setReport] = useState(null);
  const [rowFilter, setRowFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [validating, setValidating] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [commitResult, setCommitResult] = useState(null);

  const downloadErrorsCsv = () => {
    if (!report) return;
    const escapeCsv = (val) => {
      const s = String(val ?? "");
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const errRows =
      mode === "update"
        ? (report.rows || []).filter((r) => r.status === "error")
        : (report.rows || []).filter((r) => !r.valid);
    const lines = ["row_number,hl_course_id,hl_club_id,club_name,reason"];
    for (const h of report.headerErrors || []) {
      lines.push(`1,,,,${escapeCsv(h)}`);
    }
    for (const r of errRows) {
      lines.push(
        [
          r.rowNumber,
          r.hl_course_id || "",
          r.hl_club_id || "",
          r.club_name || r.label || r.preview || "",
          (r.errors || []).join(" | "),
        ]
          .map(escapeCsv)
          .join(","),
      );
    }
    const blob = new Blob([lines.join("\n") + "\n"], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(file?.name || "bulk").replace(/\.[^.]+$/, "")}-errors.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    apiRequest("/api/courses?limit=1")
      .then((d) => setCountries(d?.countries || []))
      .catch(() => {});
  }, []);

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setFile(null);
    setReport(null);
    setRowFilter("all");
    setPage(1);
    setCommitResult(null);
  };

  const runValidation = async (selectedFile, overrideCountry) => {
    setFile(selectedFile);
    setReport(null);
    setCommitResult(null);
    if (!selectedFile) return;

    const targetCountry = overrideCountry ?? selectedCountry;
    if (mode === "update" && !targetCountry) {
      toast.push("Select a country before uploading a bulk update file.", "error");
      return;
    }

    setValidating(true);
    try {
      const fd = new FormData();
      fd.append("file", selectedFile);
      if (mode === "update") fd.append("country", targetCountry);
      const endpoint =
        mode === "update"
          ? "/api/courses/bulk-update/validate"
          : "/api/courses/import/validate";
      const res = await fetch(endpoint, {
        method: "POST",
        credentials: "include",
        headers: { "X-Admin-Requested-With": "1" },
        body: fd,
      });
      const ct = res.headers.get("content-type") || "";
      if (!ct.includes("application/json")) {
        const msg =
          res.status === 413
            ? "File is too large for upload (4.5 MB limit). Save as CSV or split by region."
            : `Validation request failed (HTTP ${res.status}).`;
        toast.push(msg, "error");
        return;
      }
      const data = await res.json();
      if (!res.ok && res.status !== 422) {
        toast.push(data?.message || data?.error || `Validation failed (HTTP ${res.status})`, "error");
        return;
      }
      setReport(data);
      setRowFilter("all");
      setPage(1);
    } catch (err) {
      toast.push(err.message || "Validation failed", "error");
    } finally {
      setValidating(false);
    }
  };

  const filteredRows = useMemo(() => {
    const rows = report?.rows || [];
    if (mode === "update") {
      return rowFilter === "all" ? rows : rows.filter((r) => r.status === rowFilter);
    }
    if (rowFilter === "valid") return rows.filter((r) => r.valid);
    if (rowFilter === "error") return rows.filter((r) => !r.valid);
    if (rowFilter === "nomap") return rows.filter((r) => r.noMapLocation);
    return rows;
  }, [report, mode, rowFilter]);

  const totalFiltered = filteredRows.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * pageSize;
  const pageEnd = Math.min(pageStart + pageSize, totalFiltered);
  const visibleRows = useMemo(
    () => filteredRows.slice(pageStart, pageStart + pageSize),
    [filteredRows, pageStart, pageSize],
  );

  const handleFilterChange = (nextFilter) => {
    setRowFilter(nextFilter);
    setPage(1);
  };

  const renderPaginationBar = () => {
    if (!report?.rows?.length) return null;
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hl-border bg-hl-ivory/60 px-6 py-3 text-xs text-hl-secondary">
        <div className="font-mono">
          {totalFiltered === 0
            ? "Showing 0 rows"
            : `Showing ${(pageStart + 1).toLocaleString()}–${pageEnd.toLocaleString()} of ${totalFiltered.toLocaleString()} rows`}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-[11px] text-hl-muted">
            <span>Per page</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="rounded-md border border-hl-border bg-white px-2 py-1 text-xs text-hl-ink"
            >
              {[50, 100, 250, 500].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPage(1)}
              disabled={safePage <= 1}
              className="hl-btn-secondary px-2 py-1 text-[11px] disabled:opacity-40"
            >
              First
            </button>
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={safePage <= 1}
              className="hl-btn-secondary px-2 py-1 text-[11px] disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Prev
            </button>
            <span className="px-2 font-mono text-[11px] text-hl-ink">
              Page {safePage} of {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={safePage >= totalPages}
              className="hl-btn-secondary px-2 py-1 text-[11px] disabled:opacity-40"
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setPage(totalPages)}
              disabled={safePage >= totalPages}
              className="hl-btn-secondary px-2 py-1 text-[11px] disabled:opacity-40"
            >
              Last
            </button>
          </div>
        </div>
      </div>
    );
  };

  const handlePublish = async () => {
    if (!file || !report?.ok) return;
    setPublishing(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      if (mode === "update") fd.append("country", selectedCountry);
      const endpoint =
        mode === "update"
          ? "/api/courses/bulk-update/commit"
          : "/api/courses/import/commit";
      const data = await apiRequest(endpoint, {
        method: "POST",
        body: fd,
        isFormData: true,
      });
      setCommitResult(data);
      if (mode === "update") {
        toast.push(
          `Applied in ${data.country}: updated ${data.updatedCount}, added ${data.addedCount || 0} (backup #${data.backupId ?? "saved"}).`,
        );
      } else {
        const count = data.importedCount ?? data.insertedCount ?? 0;
        toast.push(`Published ${count} courses atomically.`);
      }
    } catch (err) {
      toast.push(err.message || "Apply failed", "error");
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif italic text-3xl font-semibold text-hl-ink">
            {mode === "update"
              ? "Bulk Update — Existing Courses by Country"
              : "Bulk Upload — Courses & New Countries"}
          </h1>
          <p className="mt-1 text-sm text-hl-secondary">
            {mode === "update" ? (
              <>
                Match existing courses by <code className="font-mono text-hl-ink">hl_course_id</code>{" "}
                within a single country and update rows in place (preserving all reviews, photos,
                and rounds). Empty cells keep old values; a backup snapshot is saved automatically.
              </>
            ) : (
              <>
                Upload CSV or Excel (.xlsx) spreadsheets with strict dry-run validation. Empty rows,
                wrong columns, invalid coordinates, formula payloads, and duplicates are rejected
                with <strong className="font-medium text-hl-ink">zero partial writes</strong>.
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-xl border border-hl-border bg-white p-1">
          <button
            type="button"
            onClick={() => switchMode("upload")}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              mode === "upload"
                ? "bg-hl-green text-white"
                : "text-hl-secondary hover:bg-hl-ivory"
            }`}
          >
            <Upload className="inline h-3.5 w-3.5 mr-1.5" />
            Bulk Upload (New)
          </button>
          <button
            type="button"
            onClick={() => switchMode("update")}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              mode === "update"
                ? "bg-hl-green text-white"
                : "text-hl-secondary hover:bg-hl-ivory"
            }`}
          >
            <RefreshCw className="inline h-3.5 w-3.5 mr-1.5" />
            Bulk Update (In Place)
          </button>
        </div>
      </div>

      {/* Step 1: Template & File Drop */}
      <div className="hl-card p-6 mb-5">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-hl-gold">
              Step 1 · {mode === "update" ? "Select Country & Spreadsheet" : "Template & Upload"}
            </div>
            <h2 className="font-serif italic text-xl font-semibold text-hl-ink">
              {mode === "update"
                ? "Choose Country & Upload Update File"
                : "Download Template & Select Spreadsheet"}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <a
              href="/api/courses/import/template?format=csv"
              className="hl-btn-secondary text-xs"
              download
            >
              <Download className="h-3.5 w-3.5" /> CSV Template
            </a>
            <a
              href="/api/courses/import/template?format=xlsx"
              className="hl-btn-secondary text-xs"
              download
            >
              <FileSpreadsheet className="h-3.5 w-3.5" /> Excel (.xlsx) Template
            </a>
          </div>
        </div>

        {mode === "update" && (
          <div className="mb-4 max-w-sm">
            <label className="block text-xs font-semibold text-hl-ink mb-1.5">
              Target Country (required — updates are strictly scoped to this country)
            </label>
            <select
              value={selectedCountry}
              onChange={(e) => {
                const next = e.target.value;
                setSelectedCountry(next);
                if (!next) {
                  setReport(null);
                  setCommitResult(null);
                  return;
                }
                if (file) runValidation(file, next);
              }}
              className="hl-input"
            >
              <option value="">Select a country...</option>
              {countries.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-hl-muted">
              Adding a brand-new country? Switch to <strong>Bulk Upload (New)</strong> above.
            </p>
          </div>
        )}

        <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-hl-border bg-hl-ivory/60 px-6 py-10 text-center hover:border-hl-green transition">
          <Upload className="h-8 w-8 text-hl-green mb-2" />
          <span className="text-sm font-medium text-hl-ink">
            {file
              ? file.name
              : mode === "update"
                ? "Click to select a .csv or .xlsx update file for dry-run diff preview"
                : "Click to select a .csv or .xlsx file for dry-run validation"}
          </span>
          <span className="mt-1 text-xs text-hl-muted">
            {mode === "update"
              ? "Required key: hl_course_id · Optional: hl_club_id, standard course columns, and green fee columns (green_fee_currency, green_fee_year, min_18h_green_fee, max_18h_green_fee, etc.). Blank cells preserve existing values."
              : "Required columns: club_name, course_name, country, latitude, longitude (leave both coordinates blank if unknown) · Optional: city, county, region, course_type, holes, par, description, website, course_image_url, official_logo_url"}
          </span>
          <input
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const picked = e.target.files?.[0] || null;
              e.target.value = "";
              runValidation(picked);
            }}
          />
        </label>
      </div>

      {/* Step 2: Dry-Run Validation Report */}
      {validating && (
        <div className="hl-card p-8 text-center text-sm text-hl-secondary">
          Running strict dry-run validation (0 database writes)...
        </div>
      )}

      {report && !validating && (
        <div className="hl-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hl-border bg-hl-ivory/60 px-6 py-4">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-hl-gold">
                Step 2 · {mode === "update" ? "Dry-Run Diff Preview" : "Dry-Run Validation Result"}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                {report.ok ? (
                  <Badge tone="green">
                    <CheckCircle2 className="h-3.5 w-3.5" />{" "}
                    {mode === "update"
                      ? `Ready to Update (${report.country})`
                      : "0 Errors — Ready to Publish"}
                  </Badge>
                ) : mode === "update" &&
                  !report.headerErrors?.length &&
                  (report.summary?.errorRows || 0) === 0 ? (
                  <Badge tone="neutral">No Changes to Apply</Badge>
                ) : (
                  <Badge tone="danger">
                    <AlertTriangle className="h-3.5 w-3.5" /> Validation Failed — Apply Locked
                  </Badge>
                )}
                {report.summary && mode === "update" ? (
                  <span className="font-mono text-xs text-hl-secondary">
                    Rows: {report.summary.totalRows} · Will Update: {report.summary.toUpdate} ·
                    Will Add: {report.summary.toAdd || 0} · Unchanged: {report.summary.unchanged} ·
                    Errors: {report.summary.errorRows}
                    {report.summary.skippedEmptyRows > 0
                      ? ` · Empty skipped: ${report.summary.skippedEmptyRows}`
                      : ""}
                  </span>
                ) : report.summary ? (
                  <span className="font-mono text-xs text-hl-secondary">
                    Rows: {report.summary.totalRows} · Valid: {report.summary.validRows} · Errors:{" "}
                    {report.summary.errorRows} · No map location:{" "}
                    {report.summary.noMapLocationRows || 0}
                    {report.summary.skippedEmptyRows > 0
                      ? ` · Empty skipped: ${report.summary.skippedEmptyRows}`
                      : ""}
                  </span>
                ) : null}
              </div>
              {report.ignoredColumns?.length > 0 && (
                <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-1.5 text-[11px] text-amber-900">
                  Ignored {report.ignoredColumns.length} extra column
                  {report.ignoredColumns.length === 1 ? "" : "s"} not used by Heathland Links:{" "}
                  <span className="font-mono">
                    {report.ignoredColumns.slice(0, 8).join(", ")}
                    {report.ignoredColumns.length > 8
                      ? ` (+${report.ignoredColumns.length - 8} more)`
                      : ""}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              {((report.summary?.errorRows || 0) > 0 || (report.headerErrors?.length || 0) > 0) && (
                <button
                  type="button"
                  onClick={downloadErrorsCsv}
                  className="hl-btn-secondary text-xs"
                >
                  <Download className="h-3.5 w-3.5" /> Download Errors (.csv)
                </button>
              )}
              <button
                type="button"
                onClick={handlePublish}
                disabled={!report.ok || publishing || Boolean(commitResult)}
                className="hl-btn-primary"
              >
                {!report.ok ? <Lock className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
                {publishing
                  ? "Applying atomically..."
                  : commitResult
                    ? mode === "update"
                      ? `Applied (${commitResult.updatedCount} updated, ${commitResult.addedCount || 0} added)`
                      : `Published (${commitResult.importedCount ?? commitResult.insertedCount ?? 0})`
                    : mode === "update"
                      ? `Backup & Apply (${report.summary?.toUpdate || 0} Update, ${report.summary?.toAdd || 0} Add)`
                      : `Publish ${report.summary?.validRows || 0} Courses`}
              </button>
            </div>
          </div>

          {report.headerErrors?.length > 0 && (
            <div className="border-b border-red-200 bg-red-50 px-6 py-4 text-xs text-hl-danger space-y-1">
              <div className="font-semibold">Header / File Structure Errors:</div>
              {report.headerErrors.map((err, i) => (
                <div key={i}>• {err}</div>
              ))}
            </div>
          )}

          {commitResult && (
            <div className="border-b border-emerald-200 bg-emerald-50 px-6 py-4 text-xs text-hl-success">
              {mode === "update" ? (
                <>
                  Successfully updated <strong>{commitResult.updatedCount}</strong> and added{" "}
                  <strong>{commitResult.addedCount || 0}</strong> courses in{" "}
                  <strong>{commitResult.country}</strong> in a single transaction (backup snapshot
                  #{commitResult.backupId ?? "saved"}). All existing reviews, photos, and rounds
                  were preserved intact.
                </>
              ) : (
                <>
                  Successfully inserted{" "}
                  <strong>{commitResult.importedCount ?? commitResult.insertedCount ?? 0}</strong>{" "}
                  courses in a single atomic transaction and recorded the batch in the immutable
                  Audit Log.
                </>
              )}
            </div>
          )}

          {report.rows?.length > 0 && mode === "update" && (
            <>
              <div className="flex flex-wrap items-center gap-1.5 border-b border-hl-border bg-white px-6 py-2.5 text-xs">
                {[
                  { key: "all", label: `All (${report.rows.length})` },
                  { key: "update", label: `Will Update (${report.summary?.toUpdate || 0})` },
                  { key: "add", label: `Will Add (${report.summary?.toAdd || 0})` },
                  { key: "unchanged", label: `Unchanged (${report.summary?.unchanged || 0})` },
                  { key: "error", label: `Errors (${report.summary?.errorRows || 0})` },
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => handleFilterChange(f.key)}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                      rowFilter === f.key
                        ? "bg-hl-green text-white"
                        : "bg-hl-ivory text-hl-secondary hover:text-hl-ink"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="max-h-[460px] overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-hl-border bg-hl-ivory text-[11px] uppercase text-hl-secondary">
                    <tr>
                      <th className="px-4 py-2.5">Row</th>
                      <th className="px-4 py-2.5">hl_course_id</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">Course</th>
                      <th className="px-4 py-2.5">Field Changes / Errors</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hl-border">
                    {visibleRows.map((r) => (
                        <tr
                          key={r.rowNumber}
                          className={r.status === "error" ? "bg-red-50/50" : ""}
                        >
                          <td className="px-4 py-2.5 font-mono text-hl-muted">#{r.rowNumber}</td>
                          <td className="px-4 py-2.5 font-mono text-hl-ink">{r.hl_course_id || "—"}</td>
                          <td className="px-4 py-2.5">
                            {r.status === "update" ? (
                              <Badge tone="green">Update ({r.changes.length})</Badge>
                            ) : r.status === "add" ? (
                              <Badge tone="gold">Will Add</Badge>
                            ) : r.status === "unchanged" ? (
                              <Badge tone="neutral">Unchanged</Badge>
                            ) : (
                              <Badge tone="danger">Error</Badge>
                            )}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-hl-ink">{r.label || "—"}</td>
                          <td className="px-4 py-2.5">
                            {r.errors?.length ? (
                              <span className="text-hl-danger">{r.errors.join(" · ")}</span>
                            ) : r.status === "add" ? (
                              <span className="text-hl-green font-medium">
                                {r.addKind === "course_under_existing_club"
                                  ? "New course under existing club"
                                  : "New club & course"}
                              </span>
                            ) : r.changes?.length ? (
                              <div className="space-y-0.5">
                                {r.changes.map((ch, idx) => (
                                  <div key={idx} className="font-mono text-[11px]">
                                    <span className="font-semibold text-hl-ink">{ch.field}:</span>{" "}
                                    <span className="text-hl-muted line-through">
                                      {ch.before ?? "∅"}
                                    </span>{" "}
                                    → <span className="text-hl-green font-semibold">{String(ch.after)}</span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <span className="text-hl-muted">No changes</span>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              {renderPaginationBar()}
            </>
          )}

          {report.rows?.length > 0 && mode === "upload" && (
            <>
              <div className="flex flex-wrap items-center gap-1.5 border-b border-hl-border bg-white px-6 py-2.5 text-xs">
                {[
                  { key: "all", label: `All (${report.rows.length})` },
                  { key: "valid", label: `Valid (${report.summary?.validRows || 0})` },
                  { key: "error", label: `Errors (${report.summary?.errorRows || 0})` },
                  { key: "nomap", label: `No map location (${report.summary?.noMapLocationRows || 0})` },
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => handleFilterChange(f.key)}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                      rowFilter === f.key
                        ? "bg-hl-green text-white"
                        : "bg-hl-ivory text-hl-secondary hover:text-hl-ink"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="max-h-[420px] overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-hl-border bg-hl-ivory text-[11px] uppercase text-hl-secondary">
                    <tr>
                      <th className="px-4 py-2.5">Row</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">Formatted Label</th>
                      <th className="px-4 py-2.5">Coordinates</th>
                      <th className="px-4 py-2.5">Validation Messages</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hl-border">
                    {visibleRows.map((r) => (
                    <tr key={r.rowNumber} className={r.valid ? "" : "bg-red-50/50"}>
                      <td className="px-4 py-2.5 font-mono text-hl-muted">#{r.rowNumber}</td>
                      <td className="px-4 py-2.5">
                        {r.valid ? (
                          <Badge tone="green">Valid</Badge>
                        ) : (
                          <Badge tone="danger">Error</Badge>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-hl-ink">
                        {r.formattedLabel || r.preview || "—"}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-hl-secondary">
                        {r.noMapLocation ? (
                          <Badge tone="gold">No map location</Badge>
                        ) : (
                          `${r.latitude ?? r.normalized?.latitude ?? "—"}, ${r.longitude ?? r.normalized?.longitude ?? "—"}`
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-hl-danger">
                        {r.errors?.length ? (
                          r.errors.join(" · ")
                        ) : (
                          <span className="text-hl-success">OK</span>
                        )}
                      </td>
                    </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {renderPaginationBar()}
            </>
          )}
        </div>
      )}
    </div>
  );
}
