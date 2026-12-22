import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, RotateCcw, Upload, Undo2 } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { formatDateTime } from "../lib/format.js";
import { useToast } from "../components/Toast.jsx";
import { IMAGE_TYPES, prepareImage } from "../lib/imageUpload.js";

const BUILT_IN = "/default-course-banner.jpg";

// The frames the app uses, so previews and advice match what golfers see.
const PLACES = [
  {
    key: "list_card",
    title: "List card",
    where: "Heathland Links Lists and each list's page. A list with its own image keeps it.",
    size: [1200, 600],
    shape: "2:1, wide",
    frame: "w-[320px] h-[160px] rounded-xl",
  },
  {
    key: "course_card",
    title: "Course card",
    where: "Explore, Most played and map cards, for courses with no photo.",
    size: [900, 600],
    shape: "3:2",
    frame: "w-[240px] h-[160px] rounded-xl",
  },
  {
    key: "club_header",
    title: "Club page header",
    where: "The top of a club page with no photo.",
    size: [1200, 1050],
    shape: "about 8:7, nearly square",
    frame: "w-[240px] h-[210px]",
  },
];

const src = (image) => (image ? `/api/branding/images/${image.id}` : BUILT_IN);
const describe = (image, fallback) =>
  image
    ? `${image.width} × ${image.height} · ${Math.round(image.byteSize / 1024)} KB · ${image.uploadedBy} · ${formatDateTime(image.createdAt)}`
    : fallback;

// "Fit" shows the whole image over a blurred copy; "Fill" trims it to the frame.
function Frame({ url, fit, className, label }) {
  return (
    <div className={`relative shrink-0 overflow-hidden bg-hl-deep ${className}`}>
      {fit === "contain" && (
        <img src={url} alt="" className="absolute inset-0 h-full w-full scale-110 object-cover opacity-70 blur-xl" />
      )}
      <img src={url} alt={label} className={`relative h-full w-full ${fit === "cover" ? "object-cover" : "object-contain"}`} />
    </div>
  );
}

function FilePick({ label, busy, onFile }) {
  const input = useRef(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={IMAGE_TYPES.join(",")}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
      <button type="button" className="hl-btn-secondary text-xs" disabled={busy} onClick={() => input.current?.click()}>
        <Upload className="h-3.5 w-3.5" /> {busy ? "Saving..." : label}
      </button>
    </>
  );
}

function Place({ place, state, general, busy, run }) {
  const { current, previous, canRestore, fit } = state;
  const [w, h] = place.size;
  // How much of the picture "Fill" would trim, from the difference in shape.
  const shape = current ? current.width / current.height : w / h;
  const off = 1 - Math.min(shape, w / h) / Math.max(shape, w / h);
  const base = `/api/branding/slots/${place.key}`;
  return (
    <section className="hl-card p-5" data-place={place.key}>
      <h2 className="text-sm font-semibold text-hl-ink">{place.title}</h2>
      <p className="mt-0.5 text-xs text-hl-muted">{place.where}</p>
      <p className="mt-0.5 mb-3 text-xs text-hl-secondary">
        Shape {place.shape}. Best size <strong>{w} × {h}</strong> pixels.
      </p>
      <div className="flex flex-wrap items-start gap-4">
        <Frame url={src(current || general)} fit={fit} className={place.frame} label={`${place.title} preview`} />
        <div className="min-w-[240px] flex-1 space-y-3">
          <p className="text-xs text-hl-muted">{describe(current, "Using the general default image.")}</p>
          {off > 0.12 && (
            <p className="flex gap-1.5 text-xs text-hl-danger">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              This image is a different shape. Fill would trim about {Math.round(off * 100)}% of it; Fit shows it all with
              soft edges.
            </p>
          )}
          <div className="flex items-center gap-2" role="radiogroup" aria-label={`${place.title}: how to show the image`}>
            {[
              ["contain", "Fit (whole image)"],
              ["cover", "Fill (edge to edge)"],
            ].map(([value, text]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={fit === value}
                disabled={busy}
                onClick={() =>
                  fit !== value && run(() => apiRequest(`${base}/fit`, { method: "PUT", body: { fit: value } }), "Saved.")
                }
                className={`rounded-lg px-3 py-1.5 text-xs font-medium ${fit === value ? "bg-hl-green text-white" : "bg-hl-ivory text-hl-secondary hover:bg-hl-ivory-deep"}`}
              >
                {text}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <FilePick
              label={current ? "Replace image" : "Upload image"}
              busy={busy}
              onFile={(file) =>
                run(
                  async () => apiRequest(`${base}/image`, { method: "POST", body: { dataUrl: await prepareImage(file) } }),
                  `${place.title} image updated.`,
                )
              }
            />
            {current && (
              <button
                type="button"
                className="hl-btn-secondary text-xs"
                disabled={busy}
                onClick={() => run(() => apiRequest(`${base}/image`, { method: "DELETE" }), "Using the general default.")}
              >
                <Undo2 className="h-3.5 w-3.5" /> Use general default
              </button>
            )}
            {canRestore && (
              <button
                type="button"
                className="hl-btn-secondary text-xs"
                disabled={busy}
                onClick={() => run(() => apiRequest(`${base}/restore`, { method: "POST", body: {} }), "Previous image restored.")}
              >
                <RotateCcw className="h-3.5 w-3.5" /> Restore previous
              </button>
            )}
          </div>
          {canRestore && (
            <p className="flex items-center gap-2 text-xs text-hl-muted">
              Previous: <img src={src(previous || general)} alt="Previous" className="h-8 w-8 rounded object-cover" />
              {previous ? "" : "general default"}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

export function BrandingPage() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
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

  const run = async (action, done) => {
    setBusy(true);
    try {
      setData(await action());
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
        Images the app shows when a list or course has none of its own. Changes appear after a refresh or reopen, and are
        recorded in the Audit Log. JPG, PNG or WebP, up to 5 MB (best under 2 MB).
      </p>

      {error ? (
        <div className="hl-card p-5 text-sm text-hl-danger">{error}</div>
      ) : !data ? (
        <div className="hl-card p-10 text-center text-sm text-hl-secondary">Loading...</div>
      ) : (
        <div className="space-y-5">
          <section className="hl-card p-5" data-place="general">
            <h2 className="text-sm font-semibold text-hl-ink">General default image</h2>
            <p className="mt-0.5 mb-3 text-xs text-hl-muted">
              Used by any place below that has no image of its own, and by small thumbnails.
            </p>
            <div className="flex flex-wrap items-start gap-4">
              <Frame url={src(data.current)} fit="contain" className="h-28 w-28 rounded-xl" label="General default preview" />
              <div className="min-w-[240px] flex-1 space-y-3">
                <p className="text-xs text-hl-muted">{describe(data.current, "Original Heathland Links image (built in)")}</p>
                <div className="flex flex-wrap gap-2">
                  <FilePick
                    label="Replace image"
                    busy={busy}
                    onFile={(file) =>
                      run(
                        async () =>
                          apiRequest("/api/branding/default-course-image", {
                            method: "POST",
                            body: { dataUrl: await prepareImage(file) },
                          }),
                        "Default image updated",
                      )
                    }
                  />
                  {data.canRestore && (
                    <button
                      type="button"
                      className="hl-btn-secondary text-xs"
                      disabled={busy}
                      onClick={() =>
                        run(
                          () => apiRequest("/api/branding/default-course-image/restore", { method: "POST", body: {} }),
                          "Previous image restored",
                        )
                      }
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Restore previous
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          {PLACES.map((place) => (
            <Place key={place.key} place={place} state={data.slots[place.key]} general={data.current} busy={busy} run={run} />
          ))}
        </div>
      )}
    </div>
  );
}
