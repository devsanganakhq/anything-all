import React, { useCallback, useEffect, useRef, useState } from "react";
import { RotateCcw, Upload } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { formatDateTime } from "../lib/format.js";
import { useToast } from "../components/Toast.jsx";
import { IMAGE_TYPES, prepareImage } from "../lib/imageUpload.js";

const BUILT_IN = "/default-course-banner.jpg";

const src = (image) => (image ? `/api/branding/images/${image.id}` : BUILT_IN);
const describe = (image) =>
  image
    ? `${image.width} × ${image.height} · ${Math.round(image.byteSize / 1024)} KB · ${image.uploadedBy} · ${formatDateTime(image.createdAt)}`
    : "Original Heathland Links image (built in)";

// The shapes the app shows this image in. It is always shown whole.
function Previews({ url }) {
  const frames = [
    ["List card", "w-[260px] h-[150px] rounded-2xl"],
    ["Course card (Explore, Most played)", "w-[210px] h-[144px] rounded-2xl"],
    ["Club page header", "w-[320px] h-[220px]"],
    ["Course row thumbnail", "w-[52px] h-[52px] rounded-2xl"],
  ];
  return (
    <div className="flex flex-wrap items-end gap-6">
      {frames.map(([label, size]) => (
        <figure key={label}>
          <img src={url} alt={label} className={`${size} object-contain bg-hl-deep`} />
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

  const choose = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      setPicked({ name: file.name, dataUrl: await prepareImage(file) });
    } catch (err) {
      toast.push(err.message, "error");
      clearPicked();
    }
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
        The image the app shows for every list and course that has no image of its own. A change appears
        in the app after a refresh or reopen. Every change is recorded in the Audit Log.
      </p>

      {error ? (
        <div className="hl-card p-5 text-sm text-hl-danger">{error}</div>
      ) : !data ? (
        <div className="hl-card p-10 text-center text-sm text-hl-secondary">Loading...</div>
      ) : (
        <div className="space-y-5">
          <section className="hl-card p-5">
            <h2 className="text-sm font-semibold text-hl-ink">Current default image</h2>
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
              JPG, PNG or WebP, up to 5 MB, at least {data.limits.minSide} × {data.limits.minSide} pixels.
              Recommended: 1600 × 1000 pixels or larger, under 2 MB. The app shows the whole image.
            </p>
            <input ref={input} type="file" accept={IMAGE_TYPES.join(",")} onChange={choose} className="text-xs" />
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
