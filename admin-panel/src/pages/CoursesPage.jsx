import React, { useCallback, useEffect, useState, useRef } from "react";
import {
  Search,
  Plus,
  Pencil,
  EyeOff,
  Eye,
  Download } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { formatCourseLabel } from "../lib/format.js";
import { Badge } from "../components/Badge.jsx";
import { SlideOverDrawer, Modal } from "../components/Modal.jsx";
import { useToast } from "../components/Toast.jsx";
import { Pagination, PAGE_SIZE } from "../components/Pagination.jsx";
import { CoursePhotos, ImageField, useUploadReady } from "../components/CourseImages.jsx";

const EMPTY_FORM = {
  club_name: "",
  name: "",
  city: "",
  county: "",
  region: "",
  country: "",
  latitude: "",
  longitude: "",
  course_type: "Links",
  holes: "18",
  par: "72",
  website: "",
  official_logo_url: "",
  course_image_url: "",
  description: "",
};

export function CoursesPage() {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [visibility, setVisibility] = useState("all");
  const [courses, setCourses] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  // Only the newest request may fill the table.
  const latest = useRef(0);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const uploadReady = useUploadReady(drawerOpen);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [photos, setPhotos] = useState([]);
  // Save waits for uploads in progress, so their URLs are not left behind.
  const [uploads, setUploads] = useState(0);
  const countUploads = useCallback((n) => setUploads((u) => u + n), []);
  const [saving, setSaving] = useState(false);

  const [hideTarget, setHideTarget] = useState(null);
  const [hideReason, setHideReason] = useState("");
  const [togglingVisibility, setTogglingVisibility] = useState(false);

  const loadCourses = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    try {
      const qs = new URLSearchParams({ visibility, page: String(page), limit: String(PAGE_SIZE) });
      if (q.trim()) qs.set("q", q.trim());
      const data = await apiRequest(`/api/courses?${qs.toString()}`);
      if (request !== latest.current) return;
      const lastPage = Math.max(1, Math.ceil((data.total || 0) / PAGE_SIZE));
      if (page > lastPage) setPage(lastPage);
      setCourses(data.courses || []);
      setTotal(data.total || 0);
    } catch (err) {
      toast.push(err.message || "Failed to load courses", "error");
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [q, visibility, page, toast]);

  const exportQuery = new URLSearchParams({ visibility, ...(q.trim() ? { q: q.trim() } : {}) });

  useEffect(() => {
    const t = setTimeout(loadCourses, 180);
    return () => clearTimeout(t);
  }, [loadCourses]);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setPhotos([]);
    setDrawerOpen(true);
  };

  const openEdit = async (courseId) => {
    try {
      const data = await apiRequest(`/api/courses/${courseId}`);
      const c = data.course;
      setEditingId(c.id);
      setForm({
        club_name: c.club_name || "",
        name: c.name || "",
        city: c.city || "",
        county: c.county || "",
        region: c.region || "",
        country: c.country || "",
        latitude: c.latitude != null ? String(c.latitude) : "",
        longitude: c.longitude != null ? String(c.longitude) : "",
        course_type: String(c.course_type || "").trim(),
        holes: c.holes != null ? String(c.holes) : "18",
        par: c.par != null ? String(c.par) : "",
        website: c.website || "",
        official_logo_url: c.official_logo_url || "",
        course_image_url: c.course_image_url || "",
        description: c.description || "",
      });
      setPhotos(data.photos || []);
      setDrawerOpen(true);
    } catch (err) {
      toast.push(err.message || "Failed to load course details", "error");
    }
  };

  const handleSave = async (e) => {
    e?.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        latitude: form.latitude === "" ? null : Number(form.latitude),
        longitude: form.longitude === "" ? null : Number(form.longitude),
        holes: form.holes === "" ? null : Number(form.holes),
        par: form.par === "" ? null : Number(form.par),
      };
      if (editingId) {
        await apiRequest(`/api/courses/${editingId}`, { method: "PATCH", body: payload });
        toast.push("Course updated.");
      } else {
        await apiRequest("/api/courses", { method: "POST", body: payload });
        toast.push("Course added to catalogue.");
      }
      setDrawerOpen(false);
      loadCourses();
    } catch (err) {
      toast.push(err.message || "Failed to save course", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleVisibility = async () => {
    if (!hideTarget || togglingVisibility) return;
    setTogglingVisibility(true);
    try {
      await apiRequest(`/api/courses/${hideTarget.id}/visibility`, {
        method: "PATCH",
        body: { is_hidden: !hideTarget.is_hidden, reason: hideReason },
      });
      toast.push(hideTarget.is_hidden ? "Course restored to visible." : "Course hidden from app.");
      setHideTarget(null);
      setHideReason("");
      loadCourses();
    } catch (err) {
      toast.push(err.message || "Failed to update visibility", "error");
    } finally {
      setTogglingVisibility(false);
    }
  };

  const previewLabel = formatCourseLabel(form);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-serif italic text-3xl font-semibold text-hl-ink">Courses & Clubs</h1>
          <p className="mt-1 text-sm text-hl-secondary">
            Manage courses, club descriptions, logos, photos, and app visibility. Every entry follows{" "}
            <span className="font-medium text-hl-ink">Club Name — Course Name — Location</span>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={`/api/courses/export?${exportQuery}`} className="hl-btn-secondary" download>
            <Download className="h-4 w-4" /> Export CSV
          </a>
          <button type="button" onClick={openCreate} className="hl-btn-primary">
            <Plus className="h-4 w-4" /> Add Course / Club
          </button>
        </div>
      </div>

      {/* Toolbar */}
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
            placeholder="Search by club, course, city, county, or country..."
            className="hl-input pl-9"
          />
        </div>
        <div className="flex items-center gap-2">
          {[
            { id: "all", label: `All (${total})` },
            { id: "visible", label: "Visible" },
            { id: "hidden", label: "Hidden" },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setVisibility(f.id);
                setPage(1);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                visibility === f.id
                  ? "bg-hl-green text-white"
                  : "bg-hl-ivory text-hl-secondary hover:bg-hl-ivory-deep"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="hl-card overflow-x-auto">
        {loading ? (
          <div className="p-10 text-center text-sm text-hl-secondary">Loading catalogue...</div>
        ) : courses.length === 0 ? (
          <div className="p-10 text-center text-sm text-hl-muted">No matching courses found.</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-hl-border bg-hl-ivory/70 text-[11px] uppercase tracking-wider text-hl-secondary">
              <tr>
                <th className="px-5 py-3 font-semibold">Club Name — Course Name — Location</th>
                <th className="px-4 py-3 font-semibold">Type</th>
                <th className="px-4 py-3 font-semibold">Holes / Par</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-5 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hl-border">
              {courses.map((c) => (
                <tr key={c.id} className="hover:bg-hl-ivory/40 transition">
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-3">
                      {c.official_logo_url ? (
                        <img
                          src={c.official_logo_url}
                          alt=""
                          className="h-9 w-9 rounded-lg border border-hl-border object-contain bg-white p-0.5 shrink-0"
                        />
                      ) : (
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-hl-border bg-hl-ivory text-xs font-serif italic text-hl-green shrink-0">
                          HL
                        </div>
                      )}
                      <div>
                        <div className="font-medium text-hl-ink">{formatCourseLabel(c)}</div>
                        <div className="font-mono text-[11px] text-hl-muted">
                          ID #{c.id}
                          {c.is_claimed ? " · Verified Claimed Club" : ""}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3.5 capitalize text-xs text-hl-secondary">
                    {c.course_type || "—"}
                  </td>
                  <td className="px-4 py-3.5 font-mono text-xs text-hl-secondary">
                    {c.holes || "—"} / {c.par || "—"}
                  </td>
                  <td className="px-4 py-3.5">
                    {c.is_hidden ? (
                      <Badge tone="danger">Hidden</Badge>
                    ) : (
                      <Badge tone="green">Visible</Badge>
                    )}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEdit(c.id)}
                        className="hl-btn-ghost text-xs"
                      >
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setHideTarget(c);
                          setHideReason("");
                        }}
                        className="hl-btn-ghost text-xs"
                      >
                        {c.is_hidden ? (
                          <>
                            <Eye className="h-3.5 w-3.5" /> Unhide
                          </>
                        ) : (
                          <>
                            <EyeOff className="h-3.5 w-3.5" /> Hide
                          </>
                        )}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <Pagination page={page} total={total} onPage={setPage} disabled={loading} />

      {/* Add / Edit Slide-Over Drawer */}
      <SlideOverDrawer
        open={drawerOpen}
        onClose={() => !saving && setDrawerOpen(false)}
        title={editingId ? "Edit Course & Club" : "Add New Course / Club"}
        subtitle={`Display label: ${previewLabel}`}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              disabled={saving}
              className="hl-btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" form="admin-course-form" disabled={saving || uploads > 0} className="hl-btn-primary">
              {uploads > 0 ? "Uploading..." : saving ? "Saving..." : editingId ? "Save Changes" : "Create Course"}
            </button>
          </>
        }
      >
        <form id="admin-course-form" onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-hl-secondary mb-1">Club Name *</label>
              <input
                type="text"
                required
                value={form.club_name}
                onChange={(e) => setForm({ ...form, club_name: e.target.value })}
                placeholder="Royal Portrush Golf Club"
                className="hl-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-hl-secondary mb-1">Course Name *</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Dunluce"
                className="hl-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-hl-secondary mb-1">City / Town</label>
              <input
                type="text"
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="hl-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-hl-secondary mb-1">County / Region</label>
              <input
                type="text"
                value={form.county}
                onChange={(e) => setForm({ ...form, county: e.target.value })}
                className="hl-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-hl-secondary mb-1">Country *</label>
              <input
                type="text"
                required
                value={form.country}
                onChange={(e) => setForm({ ...form, country: e.target.value })}
                className="hl-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-hl-secondary mb-1">Latitude</label>
              <input
                type="number"
                step="any"
                value={form.latitude}
                onChange={(e) => setForm({ ...form, latitude: e.target.value })}
                className="hl-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-hl-secondary mb-1">Longitude</label>
              <input
                type="number"
                step="any"
                value={form.longitude}
                onChange={(e) => setForm({ ...form, longitude: e.target.value })}
                className="hl-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-hl-secondary mb-1">Holes</label>
              <input
                type="number"
                value={form.holes}
                onChange={(e) => setForm({ ...form, holes: e.target.value })}
                className="hl-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-hl-secondary mb-1">Par</label>
              <input
                type="number"
                value={form.par}
                onChange={(e) => setForm({ ...form, par: e.target.value })}
                className="hl-input font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-hl-secondary mb-1">Course Type</label>
              <select
                value={form.course_type}
                onChange={(e) => setForm({ ...form, course_type: e.target.value })}
                className="hl-input"
              >
                <option value="">— Select —</option>
                {[
                  "Links",
                  "Inland links",
                  "Heathland",
                  "Parkland",
                  "Parkland/forest",
                  "Polder/parkland",
                  "Forest",
                  "Woodland",
                  "Moorland",
                  "Downland",
                  "Clifftop",
                  "Cliff/Coastal",
                  "Mountain",
                  "Desert",
                  "Resort",
                  "Compact",
                  "Pitch and putt",
                  "Academy course",
                  "Executive",
                  "Par 3",
                  "Other",
                  ...(form.course_type &&
                  ![
                    "Links",
                    "Inland links",
                    "Heathland",
                    "Parkland",
                    "Parkland/forest",
                    "Polder/parkland",
                    "Forest",
                    "Woodland",
                    "Moorland",
                    "Downland",
                    "Clifftop",
                    "Cliff/Coastal",
                    "Mountain",
                    "Desert",
                    "Resort",
                    "Compact",
                    "Pitch and putt",
                    "Academy course",
                    "Executive",
                    "Par 3",
                    "Other",
                  ].includes(form.course_type)
                    ? [form.course_type]
                    : []),
                ].map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-hl-secondary mb-1">Club Website</label>
              <input
                type="url"
                value={form.website}
                onChange={(e) => setForm({ ...form, website: e.target.value })}
                placeholder="https://..."
                className="hl-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <ImageField
              key={`logo-${editingId}`}
              label="Club Logo"
              kind="logo"
              value={form.official_logo_url}
              onChange={(url) => setForm((f) => ({ ...f, official_logo_url: url }))}
              uploadReady={uploadReady}
              onBusy={countUploads}
            />
            <ImageField
              key={`hero-${editingId}`}
              label="Hero Image"
              kind="hero"
              value={form.course_image_url}
              onChange={(url) => setForm((f) => ({ ...f, course_image_url: url }))}
              uploadReady={uploadReady}
              onBusy={countUploads}
            />
          </div>
          {!uploadReady && (
            <p className="text-xs text-hl-danger">
              File upload isn't set up on this admin site yet, so only image URLs can be used.
            </p>
          )}

          <div>
            <label className="block text-xs font-medium text-hl-secondary mb-1">Club & Course Description</label>
            <textarea
              rows={4}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Editorial description displayed on the club/course page..."
              className="hl-input"
            />
          </div>

          {/* Course Photos Manager (when editing) */}
          {editingId && (
            <CoursePhotos
              key={editingId}
              courseId={editingId}
              photos={photos}
              setPhotos={setPhotos}
              uploadReady={uploadReady}
              onBusy={countUploads}
            />
          )}
        </form>
      </SlideOverDrawer>

      {/* Hide / Unhide Modal */}
      <Modal
        open={Boolean(hideTarget)}
        onClose={() => setHideTarget(null)}
        title={hideTarget?.is_hidden ? "Restore Course Visibility" : "Hide Course From App"}
        subtitle={hideTarget ? formatCourseLabel(hideTarget) : ""}
        footer={
          <>
            <button type="button" onClick={() => setHideTarget(null)} className="hl-btn-secondary">
              Cancel
            </button>
            <button
              type="button"
              disabled={togglingVisibility}
              onClick={handleToggleVisibility}
              className={hideTarget?.is_hidden ? "hl-btn-primary" : "hl-btn-danger"}
            >
              {togglingVisibility ? "Saving..." : hideTarget?.is_hidden ? "Make Visible" : "Hide Course"}
            </button>
          </>
        }
      >
        <p className="text-sm text-hl-secondary mb-3">
          {hideTarget?.is_hidden
            ? "This course will immediately reappear in map pins, search, and lists."
            : "Hiding a course removes it from public search and map views without deleting historical user rounds or reviews."}
        </p>
        <input
          type="text"
          value={hideReason}
          onChange={(e) => setHideReason(e.target.value)}
          placeholder="Reason (recorded in Audit Log)..."
          className="hl-input"
        />
      </Modal>
    </div>
  );
}
