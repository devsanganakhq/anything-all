import React, { useRef, useState } from "react";
import { RotateCcw, Upload } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { IMAGE_TYPES, prepareImage } from "../lib/imageUpload.js";
import { useToast } from "./Toast.jsx";

/** The selected list's image. Saved straight away, separately from "Save List & Order". */
export function ListImage({ listId, imageId, onChange }) {
  const toast = useToast();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);

  const run = async (action, done) => {
    setBusy(true);
    try {
      const result = await action();
      onChange(listId, result.image_id);
      toast.push(done);
    } catch (err) {
      toast.push(err.message || "Could not change the image", "error");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  const upload = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    run(
      async () =>
        apiRequest(`/api/lists/${listId}/image`, { method: "POST", body: { dataUrl: await prepareImage(file) } }),
      "List image updated.",
    );
  };

  return (
    <div className="flex flex-wrap items-center gap-4 rounded-xl border border-hl-border p-3">
      <img
        // The query changes with the image, so the preview never shows a stale one.
        src={`/api/lists/${listId}/image?v=${imageId ?? "default"}`}
        alt="List image preview"
        className="h-28 w-40 rounded-lg bg-hl-deep object-contain"
      />
      <div className="min-w-[220px] flex-1">
        <div className="text-xs font-semibold text-hl-ink">List image</div>
        <p className="mt-0.5 text-xs text-hl-muted">
          {imageId ? "This list has its own image." : "Using the default image."} JPG, PNG or WebP, up to 5 MB
          (recommended: 1600 × 1000 pixels, under 2 MB). Saved as soon as you choose it.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <input ref={input} type="file" accept={IMAGE_TYPES.join(",")} onChange={upload} className="hidden" />
          <button type="button" className="hl-btn-secondary text-xs" disabled={busy} onClick={() => input.current?.click()}>
            <Upload className="h-3.5 w-3.5" /> {busy ? "Saving..." : imageId ? "Replace image" : "Upload image"}
          </button>
          <button
            type="button"
            className="hl-btn-secondary text-xs disabled:opacity-40"
            disabled={busy || !imageId}
            onClick={() => run(() => apiRequest(`/api/lists/${listId}/image`, { method: "DELETE" }), "Using the default image.")}
          >
            <RotateCcw className="h-3.5 w-3.5" /> Use default
          </button>
        </div>
      </div>
    </div>
  );
}
