import React, { useCallback, useEffect, useState } from "react";
import {
  CheckSquare,
  Square,
  Search,
  Bell,
  ExternalLink,
  XCircle,
  MapPin,
  Building2,
  Bug,
  Download,
} from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { formatCourseLabel, formatDateTime, formatRelativeDate } from "../lib/format.js";
import { Badge } from "../components/Badge.jsx";
import { Modal } from "../components/Modal.jsx";
import { useToast } from "../components/Toast.jsx";
import { Pagination, PAGE_SIZE } from "../components/Pagination.jsx";
import { SafeAdminImage, resolveAdminImageUrl } from "../components/SafeAdminImage.jsx";

function safeHttpHref(url) {
  const s = String(url || "").trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  return null;
}

const TYPE_META = {
  missing_course: { label: "Missing Course", tone: "green", icon: MapPin },
  missing_club: { label: "Missing Club", tone: "gold", icon: Building2 },
  app_issue: { label: "App Issue", tone: "heather", icon: Bug },
};

export function ReportsPage({ onCountsChanged }) {
  const toast = useToast();
  const [status, setStatus] = useState("open");
  const [type, setType] = useState("all");
  const [q, setQ] = useState("");
  const [reports, setReports] = useState([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [openCounts, setOpenCounts] = useState({ total: 0, missing_course: 0, missing_club: 0, app_issue: 0 });
  const [loading, setLoading] = useState(true);

  // Resolution Modal State
  const [resolving, setResolving] = useState(null);
  const [courseSearch, setCourseSearch] = useState("");
  const [courseOptions, setCourseOptions] = useState([]);
  const [selectedCourse, setSelectedCourse] = useState(null);
  const [resolutionNote, setResolutionNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [previewImg, setPreviewImg] = useState(null);
  const [retryingId, setRetryingId] = useState(null);
  const [dismissingId, setDismissingId] = useState(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ status, type, page: String(page), limit: String(PAGE_SIZE) });
      if (q.trim()) params.set("q", q.trim());
      const data = await apiRequest(`/api/reports?${params.toString()}`);
      const lastPage = Math.max(1, Math.ceil((data.total || 0) / PAGE_SIZE));
      if (page > lastPage) {
        setPage(lastPage);
        return;
      }
      setTotal(data.total || 0);
      setReports(data.reports || []);
      setOpenCounts(data.openCounts || { total: 0, missing_course: 0, missing_club: 0, app_issue: 0 });
    } catch (err) {
      toast.push(err.message || "Failed to load reports", "error");
    } finally {
      setLoading(false);
    }
  }, [status, type, q, page, toast]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  useEffect(() => {
    if (!resolving || resolving.report_type !== "missing_course") return;
    let active = true;
    const timer = setTimeout(() => {
      const qs = new URLSearchParams({ limit: "12" });
      if (courseSearch.trim()) qs.set("q", courseSearch.trim());
      apiRequest(`/api/courses?${qs.toString()}`)
        .then((d) => {
          if (active) setCourseOptions(d.courses || []);
        })
        .catch(() => {});
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [resolving, courseSearch]);

  const openResolveModal = (report) => {
    setResolving(report);
    setSelectedCourse(null);
    setCourseSearch(report.club_name || report.course_name || "");
    setResolutionNote("");
  };

  const handleConfirmResolve = async () => {
    if (!resolving) return;
    if (resolving.report_type === "missing_course" && !selectedCourse) {
      toast.push("Select the newly added course to link the user's notification button.", "error");
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest(`/api/reports/${resolving.id}/resolve`, {
        method: "POST",
        body: {
          resolvedCourseId: selectedCourse?.id || null,
          resolutionNote,
        },
      });
      const d = res?.delivery;
      if (d && !d.inAppCreated) {
        toast.push(
          d.skippedReason === "no_reporter_account"
            ? "Report marked as Done. No user account linked to this report."
            : "Report marked as Done.",
          "info",
        );
      } else if (d && d.pushSent > 0) {
        toast.push(
          `Report marked as Done. In-app notification & push sent (${d.pushSent} device${d.pushSent > 1 ? "s" : ""}).`,
        );
      } else if (d && d.tokenCount === 0) {
        toast.push(
          "Report marked as Done. In-app notification sent (reporter has no registered push device).",
          "info",
        );
      } else {
        toast.push("Report marked as Done and in-app notification sent.");
      }
      setResolving(null);
      loadReports();
      onCountsChanged?.();
    } catch (err) {
      toast.push(err.message || "Could not resolve report", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryNotify = async (report) => {
    setRetryingId(report.id);
    try {
      const res = await apiRequest(`/api/reports/${report.id}/notify`, {
        method: "POST",
        body: { resolvedCourseId: report.resolved_course_id || null },
      });
      const d = res?.delivery;
      if (d?.pushSent > 0) {
        toast.push(`Notification sent (in-app + ${d.pushSent} push device${d.pushSent > 1 ? "s" : ""}).`);
      } else if (d?.tokenCount === 0) {
        toast.push("In-app notification verified (reporter has no push token registered).", "info");
      } else if (d?.pushErrors?.length) {
        toast.push(`In-app notification verified; push failed (${d.pushErrors[0]}).`, "error");
      } else {
        toast.push("In-app notification verified.");
      }
    } catch (err) {
      toast.push(err.message || "Could not send notification", "error");
    } finally {
      setRetryingId(null);
    }
  };

  const handleDismiss = async (report) => {
    if (dismissingId) return;
    const note = window.prompt("Optional note for dismissing this report (no user notification will be sent):");
    if (note === null) return;
    setDismissingId(report.id);
    try {
      await apiRequest(`/api/reports/${report.id}/dismiss`, {
        method: "POST",
        body: { resolutionNote: note },
      });
      toast.push("Report dismissed.", "info");
      loadReports();
      onCountsChanged?.();
    } catch (err) {
      toast.push(err.message || "Could not dismiss report", "error");
    } finally {
      setDismissingId(null);
    }
  };

  return (
    <div>
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-serif italic text-3xl font-semibold text-hl-ink">Reports Inbox</h1>
          <p className="mt-1 text-sm text-hl-secondary">
            Review missing courses, missing clubs, and app issue reports. Checking{" "}
            <strong className="font-medium text-hl-ink">Mark as Done</strong> dispatches the
            automated resolution notification directly to the reporting user.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={`/api/reports/export?${new URLSearchParams({ status, type, ...(q.trim() ? { q: q.trim() } : {}) })}`} className="hl-btn-secondary text-xs" download>
          <Download className="h-3.5 w-3.5" /> Export CSV
        </a>
          <Badge tone="green">Missing Courses: {openCounts.missing_course}</Badge>
          <Badge tone="gold">Missing Clubs: {openCounts.missing_club}</Badge>
          <Badge tone="heather">App Issues: {openCounts.app_issue}</Badge>
        </div>
      </div>

      {/* Filters */}
      <div className="hl-card p-4 mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: "open", label: "Open" },
            { id: "resolved", label: "Resolved & Dismissed" },
            { id: "all", label: "All" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setStatus(tab.id);
                setPage(1);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                status === tab.id
                  ? "bg-hl-green text-white"
                  : "bg-hl-ivory text-hl-secondary hover:bg-hl-ivory-deep"
              }`}
            >
              {tab.label}
            </button>
          ))}

          <span className="mx-1 h-5 w-px bg-hl-border" />

          {[
            { id: "all", label: "All Types" },
            { id: "missing_course", label: "Missing Course" },
            { id: "missing_club", label: "Missing Club" },
            { id: "app_issue", label: "App Issue" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setType(t.id);
                setPage(1);
              }}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-medium border transition ${
                type === t.id
                  ? "border-hl-green bg-hl-green/10 text-hl-green"
                  : "border-hl-border bg-white text-hl-secondary hover:bg-hl-ivory"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="relative w-64">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-hl-muted" />
          <input
            type="text"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Search club, course, reporter..."
            className="hl-input pl-9"
          />
        </div>
      </div>

      {/* Reports List */}
      <div className="hl-card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-hl-secondary">Loading reports inbox...</div>
        ) : reports.length === 0 ? (
          <div className="p-12 text-center">
            <div className="font-serif italic text-xl text-hl-ink">Inbox clear</div>
            <p className="mt-1 text-xs text-hl-muted">
              No reports match the current status and category filter.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-hl-border">
            {reports.map((report) => {
              const meta = TYPE_META[report.report_type] || TYPE_META.app_issue;
              const Icon = meta.icon;
              const isOpen = report.status === "open" || report.status === "in_review";
              const headline =
                report.report_type === "app_issue"
                  ? report.title || report.app_section || "App Issue Report"
                  : [report.club_name, report.course_name, report.location_text || report.country]
                      .filter(Boolean)
                      .join(" — ") || "Unnamed Submission";

              return (
                <div
                  key={report.id}
                  className="flex flex-wrap items-start justify-between gap-4 p-5 hover:bg-hl-ivory/40 transition"
                >
                  <div className="flex items-start gap-3.5 min-w-0 flex-1">
                    {/* Mark as Done Checkbox */}
                    <button
                      type="button"
                      disabled={!isOpen}
                      onClick={() => openResolveModal(report)}
                      title={isOpen ? "Mark as Done / Resolved" : "Already resolved"}
                      className={`mt-0.5 rounded-md p-0.5 transition ${
                        isOpen
                          ? "text-hl-green hover:bg-hl-green/10"
                          : "text-hl-success cursor-default"
                      }`}
                    >
                      {isOpen ? (
                        <Square className="h-5 w-5" />
                      ) : (
                        <CheckSquare className="h-5 w-5" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={meta.tone}>
                          <Icon className="h-3 w-3" /> {meta.label}
                        </Badge>
                        <Badge
                          tone={
                            report.status === "resolved"
                              ? "green"
                              : report.status === "dismissed"
                                ? "neutral"
                                : "gold"
                          }
                        >
                          {report.status.replace("_", " ")}
                        </Badge>
                        <span className="font-mono text-[11px] text-hl-muted">#{report.id}</span>
                        <span className="text-xs text-hl-muted">
                          · {formatRelativeDate(report.created_at)}
                        </span>
                      </div>

                      <h3 className="mt-2 text-sm font-semibold text-hl-ink">{headline}</h3>

                      {report.description && (
                        <p className="mt-1 text-sm text-hl-secondary whitespace-pre-line">
                          {report.description}
                        </p>
                      )}

                      {Array.isArray(report.screenshots) && report.screenshots.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-2">
                          {report.screenshots.filter(Boolean).map((url, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setPreviewImg({ url: resolveAdminImageUrl(url), title: headline })}
                              className="overflow-hidden rounded-lg border border-hl-border hover:opacity-90"
                              title="Click to enlarge screenshot"
                            >
                              <SafeAdminImage src={url} alt={`Screenshot ${idx + 1}`} className="h-16 w-20 object-cover" />
                            </button>
                          ))}
                        </div>
                      )}

                      {report.device_info && typeof report.device_info === "object" && Object.keys(report.device_info).length > 0 && (
                        <div className="mt-1.5 text-[11px] font-mono text-hl-muted">
                          Device:{" "}
                          {Object.entries(report.device_info)
                            .filter(([, v]) => v != null && v !== "")
                            .map(([k, v]) => `${k}=${v}`)
                            .join(" · ")}
                        </div>
                      )}

                      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-hl-muted">
                        <span>
                          Reporter:{" "}
                          <strong className="font-medium text-hl-ink">
                            {report.reporter_display_name}
                          </strong>
                          {report.reporter_display_email ? ` (${report.reporter_display_email})` : ""}
                        </span>
                        {report.country && <span>Country: {report.country}</span>}
                        {safeHttpHref(report.website) && (
                          <a
                            href={safeHttpHref(report.website)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-hl-green underline"
                          >
                            Website <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                        {report.resolved_course_label && (
                          <span className="text-hl-success font-medium">
                            Linked: {report.resolved_course_label}
                          </span>
                        )}
                        {report.resolved_at && (
                          <span>
                            Resolved {formatDateTime(report.resolved_at)}
                            {report.resolved_by_name ? ` by ${report.resolved_by_name}` : ""}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {isOpen ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openResolveModal(report)}
                        className="hl-btn-primary text-xs px-3 py-1.5"
                      >
                        <CheckSquare className="h-3.5 w-3.5" /> Mark as Done
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDismiss(report)}
                        className="hl-btn-ghost text-xs"
                        title="Dismiss without notifying user"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Dismiss
                      </button>
                    </div>
                  ) : report.status === "resolved" && report.reporter_user_id ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={retryingId === report.id}
                        onClick={() => handleRetryNotify(report)}
                        className="hl-btn-secondary text-xs px-3 py-1.5"
                        title="Resend in-app & push notification to the reporter"
                      >
                        <Bell className="h-3.5 w-3.5" />
                        {retryingId === report.id ? "Sending..." : "Notify Reporter"}
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <Pagination page={page} total={total} onPage={setPage} disabled={loading} />

      {/* Resolution & Exact Automated Notification Preview Modal */}
      <Modal
        open={Boolean(resolving)}
        onClose={() => !submitting && setResolving(null)}
        title="Mark Report as Done & Notify User"
        subtitle={
          resolving
            ? `Report #${resolving.id} · ${TYPE_META[resolving.report_type]?.label || resolving.report_type}`
            : ""
        }
        maxWidth="max-w-xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setResolving(null)}
              disabled={submitting}
              className="hl-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmResolve}
              disabled={
                submitting ||
                (resolving?.report_type === "missing_course" && !selectedCourse)
              }
              className="hl-btn-primary"
            >
              <Bell className="h-4 w-4" />
              {submitting ? "Sending notification..." : "Confirm Done & Send Notification"}
            </button>
          </>
        }
      >
        {resolving && (
          <div className="space-y-5">
            {resolving.report_type === "missing_course" && (
              <div>
                <label className="block text-xs font-semibold text-hl-ink mb-1.5">
                  Link Added Course (Required for &ldquo;Go to club/course now&rdquo; CTA)
                </label>
                <input
                  type="text"
                  value={courseSearch}
                  onChange={(e) => setCourseSearch(e.target.value)}
                  placeholder="Search added course by club, course name, or location..."
                  className="hl-input mb-2"
                />
                {selectedCourse && (
                  <div className="mb-2 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-hl-success">
                    <span className="font-medium">Selected: {formatCourseLabel(selectedCourse)}</span>
                    <button
                      type="button"
                      onClick={() => setSelectedCourse(null)}
                      className="underline"
                    >
                      Change
                    </button>
                  </div>
                )}
                <div className="max-h-40 overflow-y-auto rounded-lg border border-hl-border divide-y divide-hl-border">
                  {courseOptions.map((course) => {
                    const label = formatCourseLabel(course);
                    const active = selectedCourse?.id === course.id;
                    return (
                      <button
                        key={course.id}
                        type="button"
                        onClick={() => setSelectedCourse(course)}
                        className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs transition ${
                          active ? "bg-hl-green text-white" : "hover:bg-hl-ivory"
                        }`}
                      >
                        <span className="truncate">{label}</span>
                        <span className="ml-2 font-mono text-[10px] opacity-75">#{course.id}</span>
                      </button>
                    );
                  })}
                  {courseOptions.length === 0 && (
                    <div className="p-3 text-xs text-hl-muted text-center">
                      No matching courses found. Add the course first in Courses & Clubs.
                    </div>
                  )}
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-hl-ink mb-1.5">
                Internal Resolution Note (optional, saved in Audit Log)
              </label>
              <input
                type="text"
                value={resolutionNote}
                onChange={(e) => setResolutionNote(e.target.value)}
                placeholder="e.g., Added via Bulk Upload batch / fixed in v2.1.4"
                className="hl-input"
              />
            </div>

            {/* Exact Automated Notification Preview */}
            <div className="rounded-xl border border-hl-gold/40 bg-hl-ivory/70 p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-hl-gold mb-2">
                <Bell className="h-3.5 w-3.5" /> Exact Automated User Notification Preview
              </div>
              <p className="text-xs leading-relaxed text-hl-ink">
                &ldquo;{resolving.notification_preview?.message}&rdquo;
              </p>
              {resolving.notification_preview?.ctaLabel && (
                <div className="mt-3 flex items-center gap-2 text-xs">
                  <span className="rounded-md bg-hl-green px-2.5 py-1 font-medium text-white">
                    {resolving.notification_preview.ctaLabel}
                  </span>
                  <span className="font-mono text-[11px] text-hl-muted">
                    →{" "}
                    {resolving.report_type === "missing_course"
                      ? selectedCourse
                        ? `/course/${selectedCourse.id}`
                        : "/course/<select course>"
                      : resolving.notification_preview.targetPath}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(previewImg)}
        onClose={() => setPreviewImg(null)}
        title={previewImg?.title || "Report Screenshot"}
        maxWidth="max-w-3xl"
      >
        {previewImg && (
          <SafeAdminImage
            src={previewImg.url}
            alt="Report screenshot"
            className="max-h-[70vh] w-full rounded-lg border border-hl-border object-contain bg-black/5 min-h-[160px]"
          />
        )}
      </Modal>
    </div>
  );
}
