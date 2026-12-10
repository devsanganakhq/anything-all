import React, { useCallback, useEffect, useRef, useState } from "react";
import { RotateCcw, Upload } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { formatDateTime } from "../lib/format.js";
import { useToast } from "../components/Toast.jsx";

const TYPES = ["image/jpeg", "image/png", "image/webp"];
const BUILT_IN = "/default-course-banner.jpg";

const src = (image) => (image ? `/api/branding/images/${image.id}` : BUILT_IN);
const describe = (image) =>
  image
    ? `${image.width} × ${image.height} · ${Math.round(image.byteSize / 1024)} KB · ${image.uploadedBy} · ${formatDateTime(image.createdAt)}`
    : "Original Heathland Links image (built in)";

// The three shapes the app crops this image to.
function Previews({ url }) {
  const frames = [
    ["Course card (Explore, Most played)", "w-[210px] h-[144px] rounded-2xl"],
    ["Club page header", "w-[320px] h-[220px]"],
    ["List thumbnail", "w-[52px] h-[52px] rounded-2xl"],
  ];
  return (
    <div className="flex flex-wrap items-end gap-6">
      {frames.map(([label, size]) => (
        <figure key={label}>
          <img src={url} alt={label} className={`${size} object-cover bg-hl-deep`} />
          <figcaption className="mt-1.5 text-[11px] text-hl-muted">{label}</figcaption>
        </figure>
      ))}
    </div>
  );
}

export function BrandingPage() {
  const toast = useToast();
  const input = useRef(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await apiRequest("/api/branding"));
      setError("");
    } catch (err) {
      setError(err.message || "Failed to load branding");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const clearPicked = () => {
    setPicked(null);
    if (input.current) input.current.value = "";
  };

  const choose = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const max = data?.limits.maxBytes ?? 2 * 1024 * 1024;
    if (!TYPES.includes(file.type) || file.size > max) {
      toast.push(
        !TYPES.includes(file.type) ? "Only JPEG, PNG and WebP images are allowed." : "The image is larger than 2 MB.",
        "error",
      );
      clearPicked();
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setPicked({ name: file.name, dataUrl: reader.result });
    reader.readAsDataURL(file);
  };

  const send = async (path, body, done) => {
    setBusy(true);
    try {
      setData(await apiRequest(path, { method: "POST", body }));
      clearPicked();
      toast.push(done, "success");
    } catch (err) {
      toast.push(err.message || "Something went wrong", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <h1 className="font-serif italic text-3xl font-semibold text-hl-ink">Branding</h1>
      <p className="mt-1 mb-6 text-sm text-hl-secondary">
        The image the app shows for a course that has no photo. A change appears in the app the next
        time it is opened. Every change is recorded in the Audit Log.
      </p>

      {error ? (
        <div className="hl-card p-5 text-sm text-hl-danger">{error}</div>
      ) : !data ? (
        <div className="hl-card p-10 text-center text-sm text-hl-secondary">Loading...</div>
      ) : (
        <div className="space-y-5">
          <section className="hl-card p-5">
            <h2 className="text-sm font-semibold text-hl-ink">Current default course image</h2>
            <p className="mt-1 mb-4 text-xs text-hl-muted">{describe(data.current)}</p>
            <Previews url={src(data.current)} />
            {data.canRestore && (
              <div className="mt-5 flex items-center gap-3 border-t border-hl-border pt-4">
                <img src={src(data.previous)} alt="Previous image" className="h-14 w-14 rounded-lg object-cover" />
                <div className="min-w-0 flex-1 text-xs text-hl-secondary">
                  <div className="font-semibold text-hl-ink">Previous image</div>
                  <div className="truncate">{describe(data.previous)}</div>
                </div>
                <button
                  type="button"
                  className="hl-btn-secondary text-xs"
                  disabled={busy}
                  onClick={() => send("/api/branding/default-course-image/restore", {}, "Previous image restored")}
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Restore previous
                </button>
              </div>
            )}
          </section>

          <section className="hl-card p-5">
            <h2 className="text-sm font-semibold text-hl-ink">Replace image</h2>
            <p className="mt-1 mb-3 text-xs text-hl-muted">
              JPEG, PNG or WebP, up to 2 MB, at least {data.limits.minSide} × {data.limits.minSide} pixels.
              A square image with the artwork in the middle works best, because screens trim the edges.
            </p>
            <input ref={input} type="file" accept={TYPES.join(",")} onChange={choose} className="text-xs" />
            {picked && (
              <div className="mt-4">
                <div className="mb-2 text-xs font-semibold text-hl-ink">Preview of {picked.name}</div>
                <Previews url={picked.dataUrl} />
                <div className="mt-4 flex gap-2">
                  <button
                    type="button"
                    className="hl-btn-primary text-xs"
                    disabled={busy}
                    onClick={() =>
                      send("/api/branding/default-course-image", { dataUrl: picked.dataUrl }, "Default image updated")
                    }
                  >
                    <Upload className="h-3.5 w-3.5" /> {busy ? "Saving..." : "Use this image"}
                  </button>
                  <button type="button" className="hl-btn-secondary text-xs" disabled={busy} onClick={clearPicked}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
