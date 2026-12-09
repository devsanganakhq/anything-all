import React, { useCallback, useEffect, useState } from "react";
import { Trash2, CheckCircle, Search, MessageSquare, Star, Image as ImageIcon, Download } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { formatRelativeDate } from "../lib/format.js";
import { Badge } from "../components/Badge.jsx";
import { Modal } from "../components/Modal.jsx";
import { useToast } from "../components/Toast.jsx";
import { Pagination, PAGE_SIZE } from "../components/Pagination.jsx";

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
      }
      await apiRequest(url, {
        method: "POST",
        body: { action: actionType, note },
      });
      toast.push(actionType === "remove" ? "Content removed & logged." : "Report dismissed.");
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
            { id: "review", label: "Reviews" },
            { id: "photo", label: "Photos" },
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
              return (
                <div
                  key={item.queue_key}
                  className="flex flex-wrap items-start justify-between gap-4 p-5 hover:bg-hl-ivory/40"
                >
                  <div className="flex gap-4 min-w-0 flex-1">
                    {item.image_url && (
                      <img
                        src={item.image_url}
                        alt=""
                        className="h-20 w-24 rounded-lg border border-hl-border object-cover shrink-0"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={item.kind === "review" ? "gold" : item.kind === "photo" ? "heather" : "neutral"}>
                          {item.kind === "review" ? (
                            <Star className="h-3 w-3" />
                          ) : item.kind === "photo" ? (
                            <ImageIcon className="h-3 w-3" />
                          ) : (
                            <MessageSquare className="h-3 w-3" />
                          )}
                          {item.kind.replace("_", " ")}
                        </Badge>
                        <Badge tone="danger">Reason: {item.reason}</Badge>
                        <Badge tone={isOpen ? "gold" : "green"}>{item.status}</Badge>
                        <span className="text-xs text-hl-muted">
                          {formatRelativeDate(item.created_at)}
                        </span>
                      </div>

                      {item.course_label && (
                        <div className="mt-1.5 text-xs font-medium text-hl-green">
                          {item.course_label}
                        </div>
                      )}

                      <p className="mt-1.5 text-sm text-hl-ink whitespace-pre-line">
                        {item.content_text}
                      </p>
                      {item.details && (
                        <p className="mt-1 text-xs text-hl-secondary">
                          Reporter details: &ldquo;{item.details}&rdquo;
                        </p>
                      )}
                      <div className="mt-2 text-xs text-hl-muted">
                        Author: <strong className="text-hl-ink">{item.author_name}</strong> ·
                        Reported by: {item.reporter_name}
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
                        <Trash2 className="h-3.5 w-3.5" /> Remove Content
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
        title={actionType === "remove" ? "Confirm Content Removal" : "Dismiss Report"}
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
                  ? "Remove Content"
                  : "Dismiss Report"}
            </button>
          </>
        }
      >
        <p className="text-sm text-hl-secondary mb-3">
          {actionType === "remove"
            ? "This content will be hidden/removed from Heathland Links immediately and logged to the Audit Log."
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
    </div>
  );
}
