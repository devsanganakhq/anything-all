import React, { useCallback, useEffect, useRef, useState } from "react";
import { Plus, ArrowUp, ArrowDown, Trash2, Save, Search, Download } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { Pagination, PAGE_SIZE } from "../components/Pagination.jsx";
import { formatCourseLabel, formatDateTime } from "../lib/format.js";
import { Modal } from "../components/Modal.jsx";
import { ListImage } from "../components/ListImage.jsx";
import { useToast } from "../components/Toast.jsx";

export function ListsPage({ admin }) {
  const toast = useToast();
  const isOwner = admin?.role === "owner";
  const [deleting, setDeleting] = useState(null); // what the confirmation shows
  const [deletedLists, setDeletedLists] = useState([]);
  const [purging, setPurging] = useState(null); // saved copy awaiting confirmation
  const [keepDays, setKeepDays] = useState(30);
  // One request per click, however slow the server is.
  const creating = useRef(false);
  const [creatingList, setCreatingList] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [purgeBusy, setPurgeBusy] = useState(false);
  const [restoringId, setRestoringId] = useState(null);
  const [lists, setLists] = useState([]);
  const [listPage, setListPage] = useState(1);
  const [selectedId, setSelectedId] = useState(null);
  const selectedIdRef = useRef(null);
  selectedIdRef.current = selectedId;
  const [loading, setLoading] = useState(true);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [entries, setEntries] = useState([]);
  const [saving, setSaving] = useState(false);

  const [courseSearch, setCourseSearch] = useState("");
  const [courseMatches, setCourseMatches] = useState([]);

  const [newModal, setNewModal] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");

  const [isPublished, setIsPublished] = useState(true);

  const selectList = useCallback((list) => {
    setSelectedId(list?.id || null);
    setTitle(list?.title || "");
    setDescription(list?.description || "");
    setEntries(list?.courses || []);
    // Carry the draft/published state through on Save; otherwise the server
    // defaulted a missing flag to true and silently published drafts.
    setIsPublished(
      list?.is_published != null ? !!list.is_published : list?.status !== "draft",
    );
  }, []);

  const loadLists = useCallback(async (preferredId = null) => {
    setLoading(true);
    try {
      const data = await apiRequest("/api/lists");
      const all = data.lists || [];
      setLists(all);
      if (all.length) {
        const targetId = preferredId ?? selectedIdRef.current;
        const current = all.find((l) => l.id === targetId) || all[0];
        selectList(current);
      }
    } catch (err) {
      toast.push(err.message || "Failed to load lists", "error");
    } finally {
      setLoading(false);
    }
  }, [selectList, toast]);

  useEffect(() => {
    loadLists();
  }, [loadLists]);

  const loadDeleted = useCallback(() => {
    if (!isOwner) return;
    apiRequest("/api/lists/deleted")
      .then((d) => {
        setDeletedLists(d.lists || []);
        if (d.keepDays) setKeepDays(d.keepDays);
      })
      .catch(() => {});
  }, [isOwner]);

  useEffect(() => {
    loadDeleted();
  }, [loadDeleted]);

  const handlePurge = async () => {
    if (!purging || purgeBusy) return;
    setPurgeBusy(true);
    try {
      await apiRequest(`/api/lists/deleted/${purging.id}`, { method: "DELETE" });
      toast.push(`"${purging.title}" permanently deleted.`);
    } catch (err) {
      toast.push(err.message || "Could not delete the copy", "error");
    } finally {
      setPurgeBusy(false);
    }
    setPurging(null);
    loadDeleted();
  };

  const handleRestore = async (record) => {
    if (restoringId) return;
    setRestoringId(record.id);
    try {
      const { list_id } = await apiRequest(`/api/lists/deleted/${record.id}/restore`, { method: "POST", body: {} });
      toast.push(`"${record.title}" restored.`);
      loadDeleted();
      await loadLists(list_id);
    } catch (err) {
      toast.push(err.message || "Could not restore the list", "error");
    } finally {
      setRestoringId(null);
    }
  };

  useEffect(() => {
    if (!courseSearch.trim()) {
      setCourseMatches([]);
      return;
    }
    let active = true;
    const t = setTimeout(() => {
      apiRequest(`/api/courses?limit=10&q=${encodeURIComponent(courseSearch.trim())}`)
        .then((d) => {
          if (active) setCourseMatches(d.courses || []);
        })
        .catch(() => {});
    }, 200);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [courseSearch]);

  // Only the image changes: unsaved title or course edits stay on screen.
  const setListImage = (id, imageId) =>
    setLists((prev) => prev.map((l) => (l.id === id ? { ...l, image_id: imageId } : l)));

  const moveItem = (idx, dir) => {
    const next = entries.slice();
    const swap = idx + dir;
    if (swap < 0 || swap >= next.length) return;
    [next[idx], next[swap]] = [next[swap], next[idx]];
    setEntries(next);
  };

  const addCourse = (course) => {
    if (entries.some((e) => e.course_id === course.id)) {
      toast.push("Course is already in this list.", "info");
      return;
    }
    setEntries((prev) => [
      ...prev,
      { course_id: course.id, position: prev.length + 1, formatted_label: formatCourseLabel(course) },
    ]);
    setCourseSearch("");
    setCourseMatches([]);
  };

  const removeCourse = (courseId) => {
    setEntries((prev) => prev.filter((e) => e.course_id !== courseId));
  };

  const handleSave = async () => {
    if (!selectedId) return;
    setSaving(true);
    try {
      await apiRequest(`/api/lists/${selectedId}`, {
        method: "PUT",
        body: {
          title,
          description,
          course_ids: entries.map((e) => e.course_id),
          is_published: isPublished,
          status: isPublished ? "published" : "draft",
        },
      });
      toast.push("List & rankings saved.");
      loadLists();
    } catch (err) {
      toast.push(err.message || "Failed to save list", "error");
    } finally {
      setSaving(false);
    }
  };

  const askDelete = async () => {
    try {
      const id = selectedId;
      setDeleting({ id, ...(await apiRequest(`/api/lists/${id}/usage`)) });
    } catch (err) {
      toast.push(err.message || "Could not check the list", "error");
    }
  };

  const handleDelete = async () => {
    setDeleteBusy(true);
    try {
      await apiRequest(`/api/lists/${deleting.id}`, { method: "DELETE" });
      toast.push(`"${deleting.title}" deleted. You can restore it under Deleted lists.`);
      setDeleting(null);
      loadDeleted();
      selectList(null); // reloads and opens the first remaining list
    } catch (err) {
      toast.push(err.message || "Could not delete the list", "error");
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleCreateList = async (e) => {
    e.preventDefault();
    if (creating.current) return;
    creating.current = true;
    setCreatingList(true);
    try {
      const res = await apiRequest("/api/lists", {
        method: "POST",
        body: { title: newTitle, description: newDesc },
      });
      setNewModal(false);
      setNewTitle("");
      setNewDesc("");
      toast.push("List created as a draft. Add courses, tick Published and save.");
      // Changing the selection reloads the lists and opens the new one.
      setSelectedId(res.list.id);
    } catch (err) {
      toast.push(err.message || "Could not create list", "error");
    } finally {
      creating.current = false;
      setCreatingList(false);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-serif italic text-3xl font-semibold text-hl-ink">Lists & Rankings</h1>
          <p className="mt-1 text-sm text-hl-secondary">
            Create curated lists, edit list descriptions, assign courses, and manage exact ranking order.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={"/api/lists/export"} className="hl-btn-secondary text-xs" download>
          <Download className="h-3.5 w-3.5" /> Export CSV
        </a>
          <button type="button" onClick={() => setNewModal(true)} className="hl-btn-primary">
            <Plus className="h-4 w-4" /> New List
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left List Selector */}
        <div className="lg:col-span-4 hl-card overflow-hidden">
          <div className="border-b border-hl-border bg-hl-ivory/70 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-hl-secondary">
            Curated Lists ({lists.length})
          </div>
          {loading ? (
            <div className="p-6 text-xs text-hl-muted">Loading...</div>
          ) : lists.length === 0 ? (
            <div className="p-6 text-xs text-hl-muted">No lists yet. Create one to get started.</div>
          ) : (
            <div className="divide-y divide-hl-border">
              {lists.slice((listPage - 1) * PAGE_SIZE, listPage * PAGE_SIZE).map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => selectList(l)}
                  className={`w-full px-4 py-3.5 text-left transition ${
                    selectedId === l.id
                      ? "bg-hl-green text-white"
                      : "hover:bg-hl-ivory text-hl-ink"
                  }`}
                >
                  <div className="text-sm font-medium">{l.title}</div>
                  <div
                    className={`mt-0.5 text-xs ${
                      selectedId === l.id ? "text-white/75" : "text-hl-muted"
                    }`}
                  >
                    {l.courses?.length || 0} courses
                  </div>
                </button>
              ))}
            </div>
          )}
          <div className="px-3 pb-3 empty:hidden">
            <Pagination page={listPage} total={lists.length} onPage={setListPage} />
          </div>
          {isOwner && deletedLists.length > 0 && (
            <div className="border-t border-hl-border">
              <div className="bg-hl-ivory/70 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-hl-secondary">
                Deleted lists ({deletedLists.length})
              </div>
              <ul className="divide-y divide-hl-border">
                {deletedLists.map((d) => (
                  <li key={d.id} className="px-4 py-3">
                    <div className="truncate text-sm text-hl-ink">{d.title}</div>
                    <div className="text-xs text-hl-muted">
                      Deleted {formatDateTime(d.deleted_at)} · {d.days_left} {d.days_left === 1 ? "day" : "days"} left
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" onClick={() => handleRestore(d)} className="hl-btn-secondary text-xs">
                        Restore
                      </button>
                      <button type="button" onClick={() => setPurging(d)} className="hl-btn-secondary text-xs text-hl-danger">
                        Delete permanently
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Right List Detail & Order Editor */}
        <div className="lg:col-span-8 hl-card p-6">
          {!selectedId ? (
            <div className="py-12 text-center text-sm text-hl-muted">
              Select a list on the left to edit courses and rankings.
            </div>
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="block text-xs font-medium text-hl-secondary mb-1">List Title</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="hl-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-hl-secondary mb-1">
                    List Description
                  </label>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="hl-input"
                  />
                </div>
              </div>

              <ListImage
                key={selectedId}
                listId={selectedId}
                imageId={lists.find((l) => l.id === selectedId)?.image_id ?? null}
                onChange={setListImage}
              />

              {isOwner && (
                <div className="flex justify-end">
                  <button type="button" onClick={askDelete} className="hl-btn-secondary text-xs text-hl-danger">
                    <Trash2 className="h-3.5 w-3.5" /> Delete list
                  </button>
                </div>
              )}

              {/* Add Course Inline Search */}
              <div className="relative">
                <label className="block text-xs font-medium text-hl-secondary mb-1">
                  Add Course to List
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-hl-muted" />
                  <input
                    type="text"
                    value={courseSearch}
                    onChange={(e) => setCourseSearch(e.target.value)}
                    placeholder="Search club, course, or location to append..."
                    className="hl-input pl-9"
                  />
                </div>
                {courseMatches.length > 0 && (
                  <div className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-hl-border bg-white shadow-card divide-y divide-hl-border">
                    {courseMatches.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => addCourse(c)}
                        className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-hl-ivory"
                      >
                        <span>{formatCourseLabel(c)}</span>
                        <span className="text-hl-green font-medium">+ Add</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Ranked Courses */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-hl-secondary">
                    Ranked Courses ({entries.length})
                  </span>
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5 text-xs text-hl-secondary select-none">
                      <input
                        type="checkbox"
                        checked={isPublished}
                        onChange={(e) => setIsPublished(e.target.checked)}
                      />
                      Published
                    </label>
                    <button
                      type="button"
                      onClick={handleSave}
                      disabled={saving}
                      className="hl-btn-primary text-xs px-3.5 py-1.5"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {saving ? "Saving..." : "Save List & Order"}
                    </button>
                  </div>
                </div>

                {entries.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-hl-border p-8 text-center text-xs text-hl-muted">
                    No courses assigned yet. Search above to add courses.
                  </div>
                ) : (
                  <div className="divide-y divide-hl-border rounded-xl border border-hl-border overflow-hidden">
                    {entries.map((entry, idx) => (
                      <div
                        key={entry.course_id}
                        className="flex items-center justify-between gap-3 bg-white px-4 py-2.5 hover:bg-hl-ivory/50"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-7 text-center font-mono text-xs font-semibold text-hl-gold">
                            #{idx + 1}
                          </span>
                          <span className="truncate text-sm text-hl-ink">
                            {entry.formatted_label}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveItem(idx, -1)}
                            className="rounded p-1 text-hl-secondary hover:bg-hl-ivory-deep disabled:opacity-30"
                            title="Move up"
                          >
                            <ArrowUp className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === entries.length - 1}
                            onClick={() => moveItem(idx, 1)}
                            className="rounded p-1 text-hl-secondary hover:bg-hl-ivory-deep disabled:opacity-30"
                            title="Move down"
                          >
                            <ArrowDown className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeCourse(entry.course_id)}
                            className="rounded p-1 text-hl-danger hover:bg-red-50"
                            title="Remove from list"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <Modal
        open={Boolean(deleting)}
        onClose={() => !deleteBusy && setDeleting(null)}
        title="Delete this list?"
        footer={
          <>
            <button type="button" onClick={() => setDeleting(null)} disabled={deleteBusy} className="hl-btn-secondary">
              Cancel
            </button>
            <button type="button" onClick={handleDelete} disabled={deleteBusy} className="hl-btn-danger">
              {deleteBusy ? "Deleting..." : "Delete list"}
            </button>
          </>
        }
      >
        {deleting && (
          <div className="space-y-2 text-sm text-hl-secondary">
            <p>
              <strong className="text-hl-ink">{deleting.title}</strong> ({deleting.courses} courses) will be removed from
              the app. You can restore it for {keepDays} days under Deleted lists.
            </p>
            <p>
              Golfers who have started it: <strong>{deleting.started}</strong>. Completed it:{" "}
              <strong>{deleting.completed}</strong>. List reviews that will be deleted: <strong>{deleting.reviews}</strong>.
            </p>
            <p>Their completion achievement and post for this list are removed. Their rounds and course reviews are kept.</p>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(purging)}
        onClose={() => setPurging(null)}
        title="Delete permanently?"
        footer={
          <>
            <button type="button" onClick={() => setPurging(null)} className="hl-btn-secondary">
              Cancel
            </button>
            <button type="button" onClick={handlePurge} disabled={purgeBusy} className="hl-btn-danger">
              {purgeBusy ? "Deleting..." : "Delete permanently"}
            </button>
          </>
        }
      >
        <p className="text-sm text-hl-secondary">
          <strong className="text-hl-ink">{purging?.title}</strong> can no longer be restored after this. This cannot be
          undone.
        </p>
      </Modal>

      {/* Create New List Modal */}
      <Modal
        open={newModal}
        onClose={() => setNewModal(false)}
        title="Create New Curated List"
        footer={
          <>
            <button type="button" onClick={() => setNewModal(false)} className="hl-btn-secondary">
              Cancel
            </button>
            <button type="submit" form="new-list-form" disabled={creatingList} className="hl-btn-primary">
              {creatingList ? "Creating..." : "Create List"}
            </button>
          </>
        }
      >
        <form id="new-list-form" onSubmit={handleCreateList} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-hl-secondary mb-1">List Title *</label>
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g., Top 100 GB&I Links"
              className="hl-input"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-hl-secondary mb-1">Description</label>
            <textarea
              rows={3}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              className="hl-input"
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
