import React, { useState } from "react";
import { Download, Upload, CheckCircle2, AlertTriangle, FileSpreadsheet, Lock } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { Badge } from "../components/Badge.jsx";
import { useToast } from "../components/Toast.jsx";

export function BulkUploadPage() {
  const toast = useToast();
  const [file, setFile] = useState(null);
  const [report, setReport] = useState(null);
  const [validating, setValidating] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [commitResult, setCommitResult] = useState(null);

  const runValidation = async (selectedFile) => {
    setFile(selectedFile);
    setReport(null);
    setCommitResult(null);
    if (!selectedFile) return;

    setValidating(true);
    try {
      const fd = new FormData();
      fd.append("file", selectedFile);
      const res = await fetch("/api/courses/import/validate", {
        method: "POST",
        credentials: "include",
        headers: { "X-Admin-Requested-With": "1" },
        body: fd,
      });
      const data = await res.json();
      setReport(data);
    } catch (err) {
      toast.push(err.message || "Validation failed", "error");
    } finally {
      setValidating(false);
    }
  };

  const handlePublish = async () => {
    if (!file || !report?.ok) return;
    setPublishing(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const data = await apiRequest("/api/courses/import/commit", {
        method: "POST",
        body: fd,
        isFormData: true,
      });
      setCommitResult(data);
      const count = data.importedCount ?? data.insertedCount ?? 0;
      toast.push(`Published ${count} courses atomically.`);
    } catch (err) {
      toast.push(err.message || "Publish failed", "error");
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div>
      <div className="mb-6">
        <h1 className="font-serif italic text-3xl font-semibold text-hl-ink">
          Bulk Upload — Courses & New Countries
        </h1>
        <p className="mt-1 text-sm text-hl-secondary">
          Upload CSV or Excel (.xlsx) spreadsheets with strict dry-run validation. Empty rows,
          wrong columns, invalid coordinates, formula payloads, and duplicates are rejected with{" "}
          <strong className="font-medium text-hl-ink">zero partial writes</strong>.
        </p>
      </div>

      {/* Step 1: Template & File Drop */}
      <div className="hl-card p-6 mb-5">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-hl-gold">
              Step 1 · Template & Upload
            </div>
            <h2 className="font-serif italic text-xl font-semibold text-hl-ink">
              Download Template & Select Spreadsheet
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

        <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-hl-border bg-hl-ivory/60 px-6 py-10 text-center hover:border-hl-green transition">
          <Upload className="h-8 w-8 text-hl-green mb-2" />
          <span className="text-sm font-medium text-hl-ink">
            {file ? file.name : "Click to select a .csv or .xlsx file for dry-run validation"}
          </span>
          <span className="mt-1 text-xs text-hl-muted">
            Required columns: club_name, course_name, country, latitude, longitude (leave both
            coordinates blank if unknown) · Optional: city, county, region, course_type, holes, par,
            description, website, course_image_url, official_logo_url
          </span>
          <input
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={(e) => runValidation(e.target.files?.[0] || null)}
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
                Step 2 · Dry-Run Validation Result
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                {report.ok ? (
                  <Badge tone="green">
                    <CheckCircle2 className="h-3.5 w-3.5" /> 0 Errors — Ready to Publish
                  </Badge>
                ) : (
                  <Badge tone="danger">
                    <AlertTriangle className="h-3.5 w-3.5" /> Validation Failed — Publish Locked
                  </Badge>
                )}
                {report.summary && (
                  <span className="font-mono text-xs text-hl-secondary">
                    Rows: {report.summary.totalRows} · Valid: {report.summary.validRows} · Errors:{" "}
                    {report.summary.errorRows} · No map location: {report.summary.noMapLocationRows || 0}
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={handlePublish}
              disabled={!report.ok || publishing || Boolean(commitResult)}
              className="hl-btn-primary"
            >
              {!report.ok ? <Lock className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
              {publishing
                ? "Publishing atomically..."
                : commitResult
                  ? `Published (${commitResult.importedCount ?? commitResult.insertedCount ?? 0})`
                  : `Publish ${report.summary?.validRows || 0} Courses`}
            </button>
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
              Successfully inserted{" "}
              <strong>{commitResult.importedCount ?? commitResult.insertedCount ?? 0}</strong>{" "}
              courses in a single atomic transaction and recorded the batch in the immutable Audit
              Log.
            </div>
          )}

          {report.rows?.length > 0 && (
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
                  {report.rows.map((r) => (
                    <tr key={r.rowNumber} className={r.valid ? "" : "bg-red-50/50"}>
                      <td className="px-4 py-2.5 font-mono text-hl-muted">#{r.rowNumber}</td>
                      <td className="px-4 py-2.5">
                        {r.valid ? <Badge tone="green">Valid</Badge> : <Badge tone="danger">Error</Badge>}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-hl-ink">
                        {r.formattedLabel || r.preview || "—"}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-hl-secondary">
                        {r.noMapLocation ? (
                          <Badge tone="gold">No map location</Badge>
                        ) : (
                          `${r.normalized?.latitude ?? "—"}, ${r.normalized?.longitude ?? "—"}`
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-hl-danger">
                        {r.errors?.length ? r.errors.join(" · ") : <span className="text-hl-success">OK</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
