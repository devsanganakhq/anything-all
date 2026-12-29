import React, { useCallback, useEffect, useState } from "react";
import {
  LayoutGrid,
  Eye,
  EyeOff,
  ArrowUp,
  ArrowDown,
  Pencil,
  Check,
  X,
  Info,
} from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { useToast } from "../components/Toast.jsx";

export function ExploreGridsPage() {
  const toast = useToast();
  const [grids, setGrids] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState(null);
  const [editingKey, setEditingKey] = useState(null);
  const [editLabel, setEditLabel] = useState("");
  const [editSubtitle, setEditSubtitle] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest("/api/explore-grids");
      setGrids(data.grids || []);
    } catch (err) {
      toast.push(err.message || "Failed to load Explore browse grids", "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleVisibility = async (grid) => {
    const nextVisible = !grid.is_visible;
    setBusyKey(grid.grid_key);
    try {
      const data = await apiRequest(`/api/explore-grids/${grid.grid_key}`, {
        method: "PATCH",
        body: { is_visible: nextVisible },
      });
      setGrids(data.grids || []);
      toast.push(
        nextVisible
          ? `"${grid.label}" is now visible on the app Explore page.`
          : `"${grid.label}" is now hidden from the app Explore page.`,
      );
    } catch (err) {
      toast.push(err.message || "Could not update visibility", "error");
    } finally {
      setBusyKey(null);
    }
  };

  const moveGrid = async (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= grids.length) return;
    const next = [...grids];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setGrids(next);
    setBusyKey(moved.grid_key);
    try {
      const data = await apiRequest("/api/explore-grids/reorder", {
        method: "PUT",
        body: { order: next.map((g) => g.grid_key) },
      });
      setGrids(data.grids || next);
      toast.push("Explore grid order updated.");
    } catch (err) {
      toast.push(err.message || "Could not reorder grids", "error");
      load();
    } finally {
      setBusyKey(null);
    }
  };

  const startEdit = (grid) => {
    setEditingKey(grid.grid_key);
    setEditLabel(grid.label || "");
    setEditSubtitle(grid.subtitle || "");
  };

  const saveEdit = async (grid) => {
    if (!editLabel.trim() || !editSubtitle.trim()) {
      toast.push("Both heading and subtitle are required.", "error");
      return;
    }
    setBusyKey(grid.grid_key);
    try {
      const data = await apiRequest(`/api/explore-grids/${grid.grid_key}`, {
        method: "PATCH",
        body: {
          label: editLabel.trim(),
          subtitle: editSubtitle.trim(),
        },
      });
      setGrids(data.grids || []);
      setEditingKey(null);
      toast.push("Explore grid wording saved.");
    } catch (err) {
      toast.push(err.message || "Could not save changes", "error");
    } finally {
      setBusyKey(null);
    }
  };

  const visibleCount = grids.filter((g) => g.is_visible).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-hl-gold">
            <LayoutGrid className="h-3.5 w-3.5" /> Catalogue · Explore Screen
          </div>
          <h1 className="mt-1 font-serif italic text-3xl text-hl-ink">
            Explore Browse Grids
          </h1>
          <p className="mt-1 text-sm text-hl-muted max-w-2xl">
            Control which browse-by sections appear on the mobile app&apos;s Explore tab,
            edit their headings, and set their display order. Changes take effect immediately
            in the app without requiring an app update.
          </p>
        </div>

        <div className="rounded-xl border border-hl-border bg-white px-4 py-2.5 text-right shadow-sm">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-hl-muted">
            Active on App
          </div>
          <div className="mt-0.5 font-mono text-lg font-bold text-hl-green">
            {visibleCount} / {grids.length} grids
          </div>
        </div>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-hl-green/20 bg-hl-green/5 px-4 py-3 text-xs text-hl-ink">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-hl-green" />
        <p className="leading-relaxed">
          Hiding a grid removes it from the app&apos;s Explore screen immediately without
          modifying any course records. Any grid with <strong>0 matching courses</strong> (for
          example, Green Fee Guide before green fees are imported) stays hidden in the app
          automatically until matching course data exists.
        </p>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-hl-border bg-white p-10 text-center text-sm text-hl-muted">
          Loading Explore browse grids...
        </div>
      ) : (
        <div className="space-y-3">
          {grids.map((grid, idx) => {
            const isBusy = busyKey === grid.grid_key;
            const isEditing = editingKey === grid.grid_key;
            return (
              <div
                key={grid.grid_key}
                className={`rounded-2xl border bg-white p-5 shadow-sm transition ${
                  grid.is_visible
                    ? "border-hl-border"
                    : "border-hl-border/70 bg-stone-50/70 opacity-85"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-hl-ivory font-mono text-xs font-bold text-hl-muted border border-hl-border">
                        {idx + 1}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          grid.is_visible
                            ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                            : "bg-stone-200/80 text-stone-700 border border-stone-300"
                        }`}
                      >
                        {grid.is_visible ? (
                          <>
                            <Eye className="h-3 w-3" /> Visible in App
                          </>
                        ) : (
                          <>
                            <EyeOff className="h-3 w-3" /> Hidden
                          </>
                        )}
                      </span>
                      <span className="rounded-full bg-hl-ivory px-2.5 py-0.5 font-mono text-[11px] text-hl-muted border border-hl-border">
                        {grid.tileCount} {grid.tileCount === 1 ? "tile" : "tiles"} ·{" "}
                        {grid.courseCount.toLocaleString()} courses
                      </span>
                      {grid.is_visible && grid.tileCount === 0 && (
                        <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-800 border border-amber-200">
                          Awaiting course data
                        </span>
                      )}
                    </div>

                    {isEditing ? (
                      <div className="mt-3 grid gap-2 sm:grid-cols-2 max-w-xl">
                        <div>
                          <label className="block text-[10px] font-semibold uppercase tracking-wider text-hl-muted mb-1">
                            Section Label
                          </label>
                          <input
                            type="text"
                            value={editLabel}
                            onChange={(e) => setEditLabel(e.target.value)}
                            maxLength={60}
                            className="w-full rounded-lg border border-hl-border bg-white px-3 py-1.5 text-sm font-semibold text-hl-ink focus:border-hl-green focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold uppercase tracking-wider text-hl-muted mb-1">
                            Subtitle
                          </label>
                          <input
                            type="text"
                            value={editSubtitle}
                            onChange={(e) => setEditSubtitle(e.target.value)}
                            maxLength={100}
                            className="w-full rounded-lg border border-hl-border bg-white px-3 py-1.5 text-sm text-hl-ink focus:border-hl-green focus:outline-none"
                          />
                        </div>
                        <div className="sm:col-span-2 flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => saveEdit(grid)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-hl-green px-3 py-1.5 text-xs font-semibold text-white hover:bg-hl-green/90 disabled:opacity-50"
                          >
                            <Check className="h-3.5 w-3.5" /> Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingKey(null)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-hl-border bg-white px-3 py-1.5 text-xs font-medium text-hl-muted hover:text-hl-ink"
                          >
                            <X className="h-3.5 w-3.5" /> Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-2.5">
                        <div className="text-xs font-bold uppercase tracking-[0.14em] text-hl-green">
                          {grid.label}
                        </div>
                        <div className="font-serif italic text-lg text-hl-ink">
                          {grid.subtitle}
                        </div>
                        <p className="mt-0.5 text-xs text-hl-muted">
                          {grid.description}
                        </p>
                      </div>
                    )}

                    {grid.preview && grid.preview.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {grid.preview.map((item) => (
                          <span
                            key={item.title}
                            className="inline-flex items-center gap-1 rounded-md border border-hl-border/80 bg-hl-ivory/70 px-2 py-0.5 text-[11px] text-hl-ink"
                          >
                            <span className="font-medium">{item.title}</span>
                            <span className="font-mono text-[10px] text-hl-muted">
                              ({item.count})
                            </span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Controls */}
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="flex items-center rounded-lg border border-hl-border bg-hl-ivory/50 p-0.5">
                      <button
                        type="button"
                        title="Move up"
                        disabled={idx === 0 || isBusy}
                        onClick={() => moveGrid(idx, -1)}
                        className="rounded-md p-1.5 text-hl-muted hover:bg-white hover:text-hl-ink disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Move down"
                        disabled={idx === grids.length - 1 || isBusy}
                        onClick={() => moveGrid(idx, 1)}
                        className="rounded-md p-1.5 text-hl-muted hover:bg-white hover:text-hl-ink disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {!isEditing && (
                      <button
                        type="button"
                        title="Edit heading"
                        disabled={isBusy}
                        onClick={() => startEdit(grid)}
                        className="inline-flex items-center gap-1 rounded-lg border border-hl-border bg-white px-2.5 py-2 text-xs font-medium text-hl-ink hover:bg-hl-ivory disabled:opacity-50"
                      >
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => toggleVisibility(grid)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition disabled:opacity-50 ${
                        grid.is_visible
                          ? "border border-stone-300 bg-white text-stone-700 hover:bg-stone-100"
                          : "bg-hl-green text-white hover:bg-hl-green/90"
                      }`}
                    >
                      {grid.is_visible ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" /> Hide
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" /> Unhide
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
