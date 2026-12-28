import React, { useCallback, useEffect, useState } from "react";
import { Trash2, CheckCircle, Search, MessageSquare, Star, Image as ImageIcon, UserX, Download } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { formatRelativeDate } from "../lib/format.js";
import { Badge } from "../components/Badge.jsx";
import { Modal } from "../components/Modal.jsx";
import { useToast } from "../components/Toast.jsx";
import { Pagination, PAGE_SIZE } from "../components/Pagination.jsx";

function resolveAdminImageUrl(url) {
  if (!url) return url;
  if (/\.(heic|heif)(\?|#|$)/i.test(url)) {
    return `/api/moderation/media-proxy?url=${encodeURIComponent(url)}`;
  }
  return url;
}

export function ModerationPage({ onCountsChanged }) {
  const toast = useToast();
  const [status, setStatus] = useState("open");
  const [type, setType] = useState("all");
  const [q, setQ] = useState("");
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const [actionItem, setActionItem] = useState(null);
  const [actionType, setActionType] = useState("remove");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [previewImage, setPreviewImage] = useState(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ status, type, page: String(page), limit: String(PAGE_SIZE) });
      if (q.trim()) qs.set("q", q.trim());
      const data = await apiRequest(`/api/moderation?${qs.toString()}`);
      const lastPage = Math.max(1, Math.ceil((data.total || 0) / PAGE_SIZE));
      if (page > lastPage) {
        setPage(lastPage);
        return;
      }
      setTotal(data.total || 0);
      setItems(data.items || []);
    } catch (err) {
      toast.push(err.message || "Failed to load moderation queue", "error");
    } finally {
      setLoading(false);
    }
  }, [status, type, q, page, toast]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const executeAction = async () => {
    if (!actionItem) return;
    setSubmitting(true);
    try {
      let url = "";
      if (actionItem.kind === "feed_post") {
        url = `/api/moderation/feed-posts/${actionItem.report_id}/action`;
      } else if (actionItem.kind === "community_post") {
        url = `/api/moderation/community-posts/${actionItem.report_id}/action`;
      } else if (actionItem.kind === "review") {
        url = `/api/moderation/reviews/${actionItem.report_id}/action`;
      } else if (actionItem.kind === "photo") {
        url = `/api/moderation/photos/${actionItem.target_id}/action`;
      } else if (actionItem.kind === "comment") {
        url = `/api/moderation/comments/${actionItem.report_id}/action`;
      } else if (actionItem.kind === "user_profile") {
        url = `/api/moderation/profiles/${actionItem.report_id}/action`;
      }
      await apiRequest(url, {
        method: "POST",
        body: { action: actionType, note },
      });
      toast.push(
        actionType === "remove"
          ? actionItem.kind === "user_profile"
            ? "User suspended & logged."
            : "Content removed & logged."
          : "Report dismissed.",
      );
      setActionItem(null);
      setNote("");
      loadQueue();
      onCountsChanged?.();
    } catch (err) {
      toast.push(err.message || "Moderation action failed", "error");
      if (err.status === 409) {
        // Someone else handled it: close the dialog and show the current queue.
        setActionItem(null);
        setNote("");
        loadQueue();
        onCountsChanged?.();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-serif italic text-3xl font-semibold text-hl-ink">Moderation Queue</h1>
          <p className="mt-1 text-sm text-hl-secondary">
            Review reported posts, course reviews, and course photos. Every removal or dismissal is
            permanently recorded in the Audit Log.
          </p>
        </div>
        <a href={`/api/moderation/export?${new URLSearchParams({ status, type, ...(q.trim() ? { q: q.trim() } : {}) })}`} className="hl-btn-secondary text-xs" download>
          <Download className="h-3.5 w-3.5" /> Export CSV
        </a>
      </div>

      <div className="hl-card p-4 mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {["open", "resolved", "all"].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setStatus(s);
                setPage(1);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition ${
                status === s
                  ? "bg-hl-green text-white"
                  : "bg-hl-ivory text-hl-secondary hover:bg-hl-ivory-deep"
              }`}
            >
              {s}
            </button>
          ))}
          <span className="mx-1 h-5 w-px bg-hl-border" />
          {[
            { id: "all", label: "All Content" },
            { id: "post", label: "Posts" },
            { id: "comment", label: "Comments" },
            { id: "review", label: "Reviews" },
            { id: "photo", label: "Photos" },
            { id: "profile", label: "Profiles" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setType(t.id);
                setPage(1);
              }}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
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
            placeholder="Search reported content..."
            className="hl-input pl-9"
          />
        </div>
      </div>

      <div className="hl-card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-hl-secondary">Loading queue...</div>
        ) : items.length === 0 ? (
          <div className="p-12 text-center">
            <div className="font-serif italic text-xl text-hl-ink">Queue clear</div>
            <p className="mt-1 text-xs text-hl-muted">No reported items match your filter.</p>
          </div>
        ) : (
          <div className="divide-y divide-hl-border">
            {items.map((item) => {
              const isOpen = item.status === "open";
              const mediaList =
                Array.isArray(item.media_urls) && item.media_urls.length > 0
                  ? item.media_urls
                  : item.image_url
                    ? [item.image_url]
                    : [];
              return (
                <div
                  key={item.queue_key}
                  className="flex flex-wrap items-start justify-between gap-4 p-5 hover:bg-hl-ivory/40"
                >
                  <div className="flex gap-4 min-w-0 flex-1">
                    {mediaList.length > 0 && (
                      <div className="flex flex-col gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setPreviewImage({ url: resolveAdminImageUrl(mediaList[0]), caption: item.content_text, title: item.course_label || item.community_name || item.content_title || "Reported Image" })}
                          title="Click to enlarge image"
                          className="group relative block overflow-hidden rounded-lg border border-hl-border focus:outline-none focus:ring-2 focus:ring-hl-green"
                        >
                          <img
                            src={resolveAdminImageUrl(mediaList[0])}
                            alt="Reported content"
                            className="h-24 w-28 object-cover transition group-hover:scale-105"
                          />
                          {mediaList.length > 1 && (
                            <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                              +{mediaList.length - 1} more
                            </span>
                          )}
                        </button>
                        {mediaList.length > 1 && (
                          <div className="flex gap-1 max-w-[112px] overflow-x-auto">
                            {mediaList.slice(1, 4).map((url, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => setPreviewImage({ url: resolveAdminImageUrl(url), caption: item.content_text, title: item.course_label || item.community_name || "Reported Image" })}
                                className="h-7 w-7 shrink-0 overflow-hidden rounded border border-hl-border"
                              >
                                <img src={resolveAdminImageUrl(url)} alt="" className="h-full w-full object-cover" />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={item.kind === "review" ? "gold" : item.kind === "photo" ? "heather" : item.kind === "user_profile" ? "danger" : "neutral"}>
                          {item.kind === "review" ? (
                            <Star className="h-3 w-3" />
                          ) : item.kind === "photo" ? (
                            <ImageIcon className="h-3 w-3" />
                          ) : item.kind === "user_profile" ? (
                            <UserX className="h-3 w-3" />
                          ) : (
                            <MessageSquare className="h-3 w-3" />
                          )}
                          {item.kind.replace("_", " ")}
                        </Badge>
                        {item.rating != null && (
                          <Badge tone="gold">★ {Number(item.rating).toFixed(1)} / 5</Badge>
                        )}
                        <Badge tone="danger">Reason: {item.reason}</Badge>
                        <Badge tone={isOpen ? "gold" : "green"}>{item.status}</Badge>
                        <span className="text-xs text-hl-muted">
                          {formatRelativeDate(item.created_at)}
                        </span>
                      </div>

                      {(item.course_label || item.community_name) && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs font-medium text-hl-green">
                          {item.course_label && <span>Club / Course: {item.course_label}</span>}
                          {item.community_name && <span>Community: {item.community_name}</span>}
                        </div>
                      )}

                      <div className="mt-2 rounded-lg border border-hl-border bg-hl-ivory/60 px-3 py-2">
                        {item.content_title && (
                          <div className="text-xs font-semibold text-hl-ink mb-0.5">
                            {item.content_title}
                          </div>
                        )}
                        <p className="text-sm text-hl-ink whitespace-pre-line">
                          {item.content_text}
                        </p>
                      </div>

                      {item.details && (
                        <p className="mt-1.5 text-xs text-hl-secondary">
                          <span className="font-semibold text-hl-ink">Reporter note:</span> &ldquo;{item.details}&rdquo;
                        </p>
                      )}
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-hl-muted">
                        <span>
                          Posted by: <strong className="text-hl-ink">{item.author_name}</strong>
                          {item.author_email ? ` (${item.author_email})` : ""}
                        </span>
                        <span>·</span>
                        <span>
                          Reported by: <strong className="text-hl-ink">{item.reporter_name}</strong>
                          {item.reporter_email ? ` (${item.reporter_email})` : ""}
                        </span>
                      </div>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setActionItem(item);
                          setActionType("remove");
                          setNote("");
                        }}
                        className="hl-btn-danger text-xs px-3 py-1.5"
                      >
                        {item.kind === "user_profile" ? (
                          <>
                            <UserX className="h-3.5 w-3.5" /> Suspend User
                          </>
                        ) : (
                          <>
                            <Trash2 className="h-3.5 w-3.5" /> Remove Content
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActionItem(item);
                          setActionType("dismiss");
                          setNote("");
                        }}
                        className="hl-btn-secondary text-xs px-3 py-1.5"
                      >
                        <CheckCircle className="h-3.5 w-3.5" /> Dismiss
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <Pagination page={page} total={total} onPage={setPage} disabled={loading} />

      <Modal
        open={Boolean(actionItem)}
        onClose={() => !submitting && setActionItem(null)}
        title={
          actionType === "remove"
            ? actionItem?.kind === "user_profile"
              ? "Confirm User Suspension"
              : "Confirm Content Removal"
            : "Dismiss Report"
        }
        subtitle={actionItem ? `${actionItem.kind.replace("_", " ")} · Report #${actionItem.report_id}` : ""}
        footer={
          <>
            <button
              type="button"
              onClick={() => setActionItem(null)}
              disabled={submitting}
              className="hl-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={executeAction}
              disabled={submitting}
              className={actionType === "remove" ? "hl-btn-danger" : "hl-btn-primary"}
            >
              {submitting
                ? "Processing..."
                : actionType === "remove"
                  ? actionItem?.kind === "user_profile"
                    ? "Suspend User"
                    : "Remove Content"
                  : "Dismiss Report"}
            </button>
          </>
        }
      >
        <p className="text-sm text-hl-secondary mb-3">
          {actionType === "remove"
            ? actionItem?.kind === "user_profile"
              ? "This user's account will be suspended immediately and logged to the Audit Log."
              : "This content will be hidden/removed from Heathland Links immediately and logged to the Audit Log."
            : "The content will remain visible and this report will be marked dismissed."}
        </p>
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Moderation note (optional)..."
          className="hl-input"
        />
      </Modal>

      <Modal
        open={Boolean(previewImage)}
        onClose={() => setPreviewImage(null)}
        title={previewImage?.title || "Reported Image"}
        maxWidth="max-w-3xl"
      >
        {previewImage && (
          <div className="space-y-3">
            <img
              src={previewImage.url}
              alt="Full-size reported content"
              className="max-h-[70vh] w-full rounded-lg border border-hl-border object-contain bg-black/5"
            />
            {previewImage.caption && (
              <p className="text-sm text-hl-secondary whitespace-pre-line">{previewImage.caption}</p>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
