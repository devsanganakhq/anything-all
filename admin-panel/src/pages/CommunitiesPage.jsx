import React, { useCallback, useEffect, useRef, useState } from "react";
import { Search, Eye, EyeOff, Pencil, Trash2, MessagesSquare, ShieldAlert } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { formatDateTime } from "../lib/format.js";
import { Badge } from "../components/Badge.jsx";
import { Modal, SlideOverDrawer } from "../components/Modal.jsx";
import { useToast } from "../components/Toast.jsx";
import { Pagination, PAGE_SIZE } from "../components/Pagination.jsx";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "visible", label: "Visible" },
  { id: "hidden", label: "Hidden" },
];

const asList = (value) => (Array.isArray(value) ? value.filter(Boolean) : []);
const imagesOf = (item) => [
  ...new Set([...asList(item.photo_urls), ...asList(item.image_urls), item.image_url].filter(Boolean)),
];

export function CommunitiesPage({ admin }) {
  const toast = useToast();
  const isOwner = admin?.role === "owner";

  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  // Only the newest request may fill the table.
  const latest = useRef(0);

  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [confirmName, setConfirmName] = useState("");
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(null);
  // Owner only: communities ticked to keep, across pages.
  const [selected, setSelected] = useState(() => new Set());
  const [bulkOpen, setBulkOpen] = useState(false);

  const toggleSelected = (id) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    try {
      const qs = new URLSearchParams({ filter, page: String(page) });
      if (q.trim()) qs.set("q", q.trim());
      const data = await apiRequest(`/api/communities?${qs}`);
      if (request !== latest.current) return;
      const lastPage = Math.max(1, Math.ceil((data.total || 0) / PAGE_SIZE));
      if (page > lastPage) setPage(lastPage);
      setRows(data.communities || []);
      setTotal(data.total || 0);
      setCategories(data.categories || []);
    } catch (err) {
      toast.push(err.message || "Failed to load communities", "error");
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [q, filter, page, toast]);

  useEffect(() => {
    const t = setTimeout(load, 180);
    return () => clearTimeout(t);
  }, [load]);

  const run = async (path, options, done) => {
    setSubmitting(true);
    try {
      await apiRequest(path, options);
      toast.push(done);
      await load();
      return true;
    } catch (err) {
      toast.push(err.message || "Action failed", "error");
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const toggleHidden = (row) =>
    run(
      `/api/communities/${row.id}/visibility`,
      { method: "POST", body: { hidden: !row.is_hidden } },
      row.is_hidden ? `"${row.name}" is visible in the app again.` : `"${row.name}" is now hidden.`,
    );

  const saveEdit = async () => {
    const ok = await run(
      `/api/communities/${editing.id}`,
      {
        method: "PATCH",
        body: {
          name: editing.name,
          description: editing.description,
          category: editing.category,
        },
      },
      "Community updated.",
    );
    if (ok) setEditing(null);
  };

  const removeCover = async () => {
    const ok = await run(
      `/api/communities/${editing.id}/cover/remove`,
      { method: "POST" },
      "Cover photo removed.",
    );
    if (ok) setEditing((e) => ({ ...e, cover_photo_url: null }));
  };

  const confirmBulkHide = async () => {
    setSubmitting(true);
    try {
      const result = await apiRequest("/api/communities/hide-except", {
        method: "POST",
        body: { keepIds: [...selected] },
      });
      toast.push(
        `${result.hidden} hidden, ${result.shown} made visible, ${result.kept} kept visible.`,
      );
      setSelected(new Set());
      setBulkOpen(false);
      await load();
    } catch (err) {
      toast.push(err.message || "Action failed", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const confirmDelete = async () => {
    const ok = await run(
      `/api/communities/${deleting.id}`,
      { method: "DELETE", body: { confirmName, reason } },
      `"${deleting.name}" permanently deleted.`,
    );
    if (ok) setDeleting(null);
  };

  return (
    <div>
      <div className="mb-6">
        <h1 className="font-serif italic text-3xl font-semibold text-hl-ink">Communities</h1>
        <p className="mt-1 text-sm text-hl-secondary">
          Edit or hide communities, remove their posts, chat messages and images, and permanently
          delete a community (Owner only).
        </p>
      </div>

      <div className="hl-card p-4 mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[260px] max-w-md">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-hl-muted" />
          <input
            type="text"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Search by name or description..."
            className="hl-input pl-9"
          />
        </div>
        <div className="flex items-center gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setFilter(f.id);
                setPage(1);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                filter === f.id
                  ? "bg-hl-green text-white"
                  : "bg-hl-ivory text-hl-secondary hover:bg-hl-ivory-deep"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {isOwner && (
        <div className="hl-card p-3 mb-5 flex flex-wrap items-center justify-between gap-3 text-xs text-hl-secondary">
          <span>
            Tick the communities to keep, then hide all the others in one step.{" "}
            <strong className="text-hl-ink">{selected.size} selected</strong>
          </span>
          <span className="flex items-center gap-2">
            <button
              type="button"
              className="hl-btn-ghost text-xs"
              disabled={!selected.size}
              onClick={() => setSelected(new Set())}
            >
              Clear selection
            </button>
            <button
              type="button"
              className="hl-btn-danger text-xs"
              disabled={!selected.size}
              onClick={() => setBulkOpen(true)}
            >
              <EyeOff className="h-3.5 w-3.5" /> Hide all except selected
            </button>
          </span>
        </div>
      )}

      <div className="hl-card overflow-x-auto">
        {loading ? (
          <div className="p-10 text-center text-sm text-hl-secondary">Loading communities...</div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center text-sm text-hl-muted">No matching communities.</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-hl-border bg-hl-ivory/70 text-[11px] uppercase tracking-wider text-hl-secondary">
              <tr>
                {isOwner && (
                  <th className="pl-5 py-3 font-semibold w-8">
                    <input
                      type="checkbox"
                      aria-label="Keep every community on this page"
                      checked={rows.length > 0 && rows.every((r) => selected.has(r.id))}
                      onChange={(e) =>
                        setSelected((prev) => {
                          const next = new Set(prev);
                          rows.forEach((r) => (e.target.checked ? next.add(r.id) : next.delete(r.id)));
                          return next;
                        })
                      }
                    />
                  </th>
                )}
                <th className="px-5 py-3 font-semibold">Community</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Members / Posts</th>
                <th className="px-4 py-3 font-semibold">Created</th>
                <th className="px-5 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hl-border">
              {rows.map((row) => (
                <tr key={row.id} className="hover:bg-hl-ivory/40">
                  {isOwner && (
                    <td className="pl-5 py-3.5">
                      <input
                        type="checkbox"
                        aria-label={`Keep ${row.name}`}
                        checked={selected.has(row.id)}
                        onChange={() => toggleSelected(row.id)}
                      />
                    </td>
                  )}
                  <td className="px-5 py-3.5">
                    <div className="font-medium text-hl-ink">{row.name}</div>
                    <div className="text-xs text-hl-muted">
                      {row.category || "No category"} · {row.community_type} · by {row.creator_name}
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    {row.is_hidden ? (
                      <Badge tone="gold">Hidden</Badge>
                    ) : (
                      <Badge tone="green">Visible</Badge>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-xs text-hl-secondary">
                    {row.member_count} / {row.post_count}
                  </td>
                  <td className="px-4 py-3.5 text-xs text-hl-secondary">
                    {formatDateTime(row.created_at)}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      <button type="button" className="hl-btn-ghost text-xs" onClick={() => setOpen(row)}>
                        <MessagesSquare className="h-3.5 w-3.5" /> Content
                      </button>
                      <button
                        type="button"
                        className="hl-btn-ghost text-xs"
                        onClick={() => setEditing({ ...row, description: row.description || "" })}
                      >
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </button>
                      <button
                        type="button"
                        className="hl-btn-ghost text-xs"
                        disabled={submitting}
                        onClick={() => toggleHidden(row)}
                      >
                        {row.is_hidden ? (
                          <>
                            <Eye className="h-3.5 w-3.5" /> Unhide
                          </>
                        ) : (
                          <>
                            <EyeOff className="h-3.5 w-3.5" /> Hide
                          </>
                        )}
                      </button>
                      {isOwner && (
                        <button
                          type="button"
                          className="hl-btn-ghost text-xs text-hl-danger hover:bg-red-50"
                          onClick={() => {
                            setDeleting(row);
                            setConfirmName("");
                            setReason("");
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Delete
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <Pagination page={page} total={total} onPage={setPage} disabled={loading} />

      <Modal
        open={Boolean(editing)}
        onClose={() => !submitting && setEditing(null)}
        title="Edit Community"
        footer={
          <>
            <button type="button" className="hl-btn-secondary" disabled={submitting} onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button type="button" className="hl-btn-primary" disabled={submitting} onClick={saveEdit}>
              {submitting ? "Saving..." : "Save Changes"}
            </button>
          </>
        }
      >
        {editing && (
          <div className="space-y-4">
            <label className="block text-xs font-medium text-hl-secondary">
              Name
              <input
                className="hl-input mt-1"
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              />
            </label>
            <label className="block text-xs font-medium text-hl-secondary">
              Description
              <textarea
                className="hl-input mt-1"
                rows={4}
                value={editing.description}
                onChange={(e) => setEditing({ ...editing, description: e.target.value })}
              />
            </label>
            <label className="block text-xs font-medium text-hl-secondary">
              Category
              <select
                className="hl-input mt-1"
                value={editing.category || ""}
                onChange={(e) => setEditing({ ...editing, category: e.target.value })}
              >
                {!categories.includes(editing.category) && (
                  <option value={editing.category || ""}>{editing.category || "No category"}</option>
                )}
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            {editing.cover_photo_url && (
              <div>
                <div className="text-xs font-medium text-hl-secondary mb-1">Cover photo</div>
                <img src={editing.cover_photo_url} alt="Cover" className="h-28 rounded-lg object-cover" />
                <button
                  type="button"
                  className="hl-btn-ghost text-xs text-hl-danger mt-1"
                  disabled={submitting}
                  onClick={removeCover}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Remove cover photo
                </button>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={bulkOpen}
        onClose={() => !submitting && setBulkOpen(false)}
        title="Hide all except selected"
        footer={
          <>
            <button type="button" className="hl-btn-secondary" disabled={submitting} onClick={() => setBulkOpen(false)}>
              Cancel
            </button>
            <button type="button" className="hl-btn-danger" disabled={submitting} onClick={confirmBulkHide}>
              <EyeOff className="h-4 w-4" /> {submitting ? "Hiding..." : "Hide the others"}
            </button>
          </>
        }
      >
        <p className="text-sm text-hl-secondary">
          The <strong className="text-hl-ink">{selected.size}</strong> selected{" "}
          {selected.size === 1 ? "community stays" : "communities stay"} visible in the app. Every other
          community is hidden from the app: its members, posts and chat are kept, and you can show it again
          with Unhide. Each change is recorded in the Audit Log.
        </p>
      </Modal>

      <Modal
        open={Boolean(deleting)}
        onClose={() => !submitting && setDeleting(null)}
        title="Permanently Delete Community"
        subtitle={deleting ? `${deleting.name} · ${deleting.member_count} members` : ""}
        footer={
          <>
            <button type="button" className="hl-btn-secondary" disabled={submitting} onClick={() => setDeleting(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="hl-btn-danger"
              disabled={submitting || confirmName.trim() !== (deleting?.name || "").trim()}
              onClick={confirmDelete}
            >
              <Trash2 className="h-4 w-4" /> {submitting ? "Deleting..." : "Delete Community"}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-hl-danger">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              This removes the community with all its members, posts, comments and chat. It cannot be
              undone. To take it out of the app but keep it, use Hide instead.
            </span>
          </div>
          <label className="block text-xs font-medium text-hl-secondary">
            Type <span className="font-mono font-semibold text-hl-ink">{deleting?.name}</span> to confirm
            <input className="hl-input mt-1" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} />
          </label>
          <label className="block text-xs font-medium text-hl-secondary">
            Reason (recorded in Audit Log)
            <input className="hl-input mt-1" value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        </div>
      </Modal>

      <SlideOverDrawer
        open={Boolean(open)}
        onClose={() => {
          setOpen(null);
          load();
        }}
        title={open?.name || ""}
        subtitle="Posts, comments and chat"
      >
        {open && <CommunityContent key={open.id} communityId={open.id} />}
      </SlideOverDrawer>
    </div>
  );
}

function CommunityContent({ communityId }) {
  const toast = useToast();
  const [type, setType] = useState("posts");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    try {
      const data = await apiRequest(`/api/communities/${communityId}/content?type=${type}&page=${page}`);
      if (request !== latest.current) return;
      const lastPage = Math.max(1, Math.ceil((data.total || 0) / PAGE_SIZE));
      if (page > lastPage) setPage(lastPage);
      setItems(data.items || []);
      setTotal(data.total || 0);
    } catch (err) {
      toast.push(err.message || "Failed to load content", "error");
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [communityId, type, page, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const remove = async (kind, id) => {
    if (!window.confirm("Remove this from the app?")) return;
    setBusy(`${kind}-${id}`);
    try {
      await apiRequest(`/api/communities/${communityId}/${kind}/${id}/remove`, { method: "POST" });
      toast.push("Removed.");
      await load();
    } catch (err) {
      toast.push(err.message || "Could not remove it", "error");
    } finally {
      setBusy(null);
    }
  };

  const RemoveButton = ({ kind, id }) => (
    <button
      type="button"
      className="hl-btn-ghost text-xs text-hl-danger shrink-0"
      disabled={busy === `${kind}-${id}`}
      onClick={() => remove(kind, id)}
    >
      <Trash2 className="h-3.5 w-3.5" /> Remove
    </button>
  );

  const Images = ({ item }) =>
    imagesOf(item).length ? (
      <div className="mt-2 flex flex-wrap gap-2">
        {imagesOf(item).map((url) => (
          <a key={url} href={url} target="_blank" rel="noreferrer">
            <img src={url} alt="Attached" className="h-24 w-24 rounded-lg border border-hl-border object-cover" />
          </a>
        ))}
      </div>
    ) : null;

  return (
    <div>
      <div className="mb-4 flex gap-2">
        {[
          { id: "posts", label: "Posts" },
          { id: "chat", label: "Chat" },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setType(t.id);
              setPage(1);
              setItems([]);
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              type === t.id ? "bg-hl-green text-white" : "bg-hl-ivory text-hl-secondary"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="py-10 text-center text-sm text-hl-secondary">Loading...</div>
      ) : items.length === 0 ? (
        <div className="py-10 text-center text-sm text-hl-muted">Nothing here.</div>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => (
            <li key={item.id} className="rounded-xl border border-hl-border p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs text-hl-muted">
                    {item.author_name} · {formatDateTime(item.created_at)}
                  </div>
                  {item.title && <div className="mt-1 font-medium text-hl-ink">{item.title}</div>}
                  <div className="mt-1 whitespace-pre-wrap break-words text-sm text-hl-ink">
                    {item.body || item.message_text}
                  </div>
                  <Images item={item} />
                </div>
                <RemoveButton kind={type === "chat" ? "chat" : "posts"} id={item.id} />
              </div>
              {item.comments?.length > 0 && (
                <ul className="mt-3 space-y-2 border-l-2 border-hl-border pl-3">
                  {item.comments.map((comment) => (
                    <li key={comment.id} className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs text-hl-muted">{comment.author_name}</div>
                        <div className="break-words text-sm text-hl-ink">{comment.comment_text}</div>
                        <Images item={comment} />
                      </div>
                      <RemoveButton kind="comments" id={comment.id} />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      <Pagination page={page} total={total} onPage={setPage} disabled={loading} />
    </div>
  );
}
