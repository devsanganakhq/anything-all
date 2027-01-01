// Image controls for the course drawer: upload or paste a URL, preview, replace, remove.
import React, { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Image as ImageIcon, RefreshCw, Trash2, Upload } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { IMAGE_TYPES, prepareImage } from "../lib/imageUpload.js";
import { useToast } from "./Toast.jsx";
import { SafeAdminImage } from "./SafeAdminImage.jsx";

const uploadFile = async (kind, file) =>
  (await apiRequest(`/api/uploads/${kind}`, { method: "POST", body: { dataUrl: await prepareImage(file) } })).url;

export function useUploadReady(open) {
  const [ready, setReady] = useState(true);
  useEffect(() => {
    if (!open) return;
    apiRequest("/api/uploads/status")
      .then((d) => setReady(Boolean(d.ready)))
      .catch(() => {});
  }, [open]);
  return ready;
}

function FileButton({ children, onFiles, multiple, disabled, className = "hl-btn-secondary text-xs" }) {
  const input = useRef(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={IMAGE_TYPES.join(",")}
        multiple={multiple}
        className="hidden"
        onChange={(e) => {
          const files = [...e.target.files];
          e.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
      <button type="button" className={`${className} disabled:opacity-40`} disabled={disabled} onClick={() => input.current?.click()}>
        {children}
      </button>
    </>
  );
}

// False once the drawer has moved on, so a slow upload cannot fill another course.
function useMounted() {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}

/** Club logo or hero image. The change is stored when the course is saved. */
export function ImageField({ label, kind, value, onChange, uploadReady, onBusy }) {
  const toast = useToast();
  const mounted = useMounted();
  const [busy, setBusy] = useState(false);
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [value]);

  const upload = async ([file]) => {
    setBusy(true);
    onBusy(1);
    try {
      const url = await uploadFile(kind, file);
      if (mounted.current) {
        onChange(url);
        toast.push(`${label} uploaded. Save the course to keep it.`);
      }
    } catch (err) {
      toast.push(err.message || "Upload failed", "error");
    } finally {
      onBusy(-1);
      if (mounted.current) setBusy(false);
    }
  };

  return (
    <div>
      <label className="block text-xs font-medium text-hl-secondary mb-1">{label}</label>
      <div className="mb-2 flex h-28 items-center justify-center overflow-hidden rounded-lg border border-hl-border bg-hl-ivory">
        {value && !broken ? (
          <img src={value} alt={`${label} preview`} onError={() => setBroken(true)} className="h-full w-full object-contain" />
        ) : (
          <span className="px-2 text-center text-xs text-hl-muted">{value ? "This image could not be loaded." : "No image"}</span>
        )}
      </div>
      <div className="mb-2 flex gap-2">
        <FileButton onFiles={upload} disabled={busy || !uploadReady}>
          <Upload className="h-3.5 w-3.5" /> {busy ? "Uploading..." : value ? "Replace" : "Upload"}
        </FileButton>
        <button type="button" className="hl-btn-secondary text-xs disabled:opacity-40" disabled={!value || busy} onClick={() => onChange("")}>
          <Trash2 className="h-3.5 w-3.5" /> Remove
        </button>
      </div>
      <input type="url" value={value} onChange={(e) => onChange(e.target.value)} placeholder="or paste an image URL (https://...)" className="hl-input" />
    </div>
  );
}

/** Course photos. Every action here is saved straight away. */
export function CoursePhotos({ courseId, photos, setPhotos, uploadReady, onBusy }) {
  const toast = useToast();
  const mounted = useMounted();
  const [pending, setPending] = useState([]);
  const [url, setUrl] = useState("");
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);

  // Release the local previews when the drawer closes.
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  useEffect(() => () => pendingRef.current.forEach((p) => URL.revokeObjectURL(p.preview)), []);

  const run = async (action, done) => {
    setBusy(true);
    onBusy(1);
    try {
      await action();
      if (done) toast.push(done);
    } catch (err) {
      toast.push(err.message || "Something went wrong", "error");
    } finally {
      onBusy(-1);
      if (mounted.current) setBusy(false);
    }
  };

  const add = async (imageUrl, text) => {
    const { photo } = await apiRequest(`/api/courses/${courseId}/photos`, {
      method: "POST",
      body: { image_url: imageUrl, caption: text.trim() },
    });
    if (mounted.current) setPhotos((prev) => [...prev, photo]);
  };

  const choose = (files) =>
    setPending((prev) => [
      ...prev,
      ...files.map((file) => ({ key: `${file.name}-${Math.random()}`, file, preview: URL.createObjectURL(file), caption: "" })),
    ]);

  const drop = (item) => {
    URL.revokeObjectURL(item.preview);
    setPending((prev) => prev.filter((p) => p.key !== item.key));
  };

  // One at a time, so a refused file is reported and the rest still upload.
  const uploadAll = () =>
    run(async () => {
      let added = 0;
      for (const item of pending) {
        try {
          await add(await uploadFile("photo", item.file), item.caption);
          if (mounted.current) drop(item);
          added += 1;
        } catch (err) {
          toast.push(`${item.file.name}: ${err.message}`, "error");
        }
      }
      if (added) toast.push(added === 1 ? "1 photo added." : `${added} photos added.`);
    });

  const edit = (photo, body, done) =>
    run(async () => {
      const { photo: saved } = await apiRequest(`/api/courses/${courseId}/photos/${photo.id}`, { method: "PATCH", body });
      if (mounted.current) setPhotos((prev) => prev.map((p) => (p.id === photo.id ? { ...p, ...saved } : p)));
    }, done);

  const move = (index, step) => {
    const next = photos.slice();
    [next[index], next[index + step]] = [next[index + step], next[index]];
    run(async () => {
      await apiRequest(`/api/courses/${courseId}/photos/order`, { method: "PUT", body: { ids: next.map((p) => p.id) } });
      if (mounted.current) setPhotos(next);
    }, "Photo order saved.");
  };

  const remove = (photo) =>
    run(async () => {
      await apiRequest(`/api/courses/${courseId}/photos/${photo.id}`, { method: "DELETE" });
      if (mounted.current) setPhotos((prev) => prev.filter((p) => p.id !== photo.id));
    }, "Photo removed.");

  return (
    <div className="border-t border-hl-border pt-4">
      <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-hl-ink">
        <ImageIcon className="h-4 w-4 text-hl-green" /> Course Photos ({photos.length})
      </div>
      <p className="mb-2.5 text-xs text-hl-muted">
        Saved as you go. The app shows them in this order; a featured photo always comes first.
      </p>

      <ul className="mb-3 space-y-2">
        {photos.map((p, i) => (
          <li key={p.id} className="flex gap-3 rounded-lg border border-hl-border p-2">
            <SafeAdminImage src={p.image_url} alt={p.caption || ""} className="h-16 w-24 shrink-0 rounded-md bg-hl-ivory object-contain" />
            <div className="min-w-0 flex-1">
              {p.is_official ? (
                <input
                  type="text"
                  defaultValue={p.caption || ""}
                  maxLength={300}
                  placeholder="Caption"
                  aria-label={`Caption for photo ${i + 1}`}
                  className="hl-input text-xs"
                  onBlur={(e) => {
                    if (e.target.value.trim() !== (p.caption || "")) edit(p, { caption: e.target.value }, "Caption saved.");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      e.currentTarget.blur();
                    }
                  }}
                />
              ) : (
                <div className="truncate text-xs text-hl-secondary">{p.caption || "Member photo"}</div>
              )}
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <button type="button" title="Move up" aria-label={`Move photo ${i + 1} up`} disabled={busy || i === 0} onClick={() => move(i, -1)} className="rounded p-1 text-hl-secondary hover:bg-hl-ivory-deep disabled:opacity-30">
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button type="button" title="Move down" aria-label={`Move photo ${i + 1} down`} disabled={busy || i === photos.length - 1} onClick={() => move(i, 1)} className="rounded p-1 text-hl-secondary hover:bg-hl-ivory-deep disabled:opacity-30">
                  <ArrowDown className="h-4 w-4" />
                </button>
                {p.is_official && (
                  <FileButton
                    disabled={busy || !uploadReady}
                    onFiles={([file]) =>
                      run(async () => {
                        const image_url = await uploadFile("photo", file);
                        await edit(p, { image_url }, "Photo replaced.");
                      })
                    }
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Replace
                  </FileButton>
                )}
                <button type="button" disabled={busy} onClick={() => remove(p)} className="hl-btn-secondary text-xs disabled:opacity-40">
                  <Trash2 className="h-3.5 w-3.5" /> Remove
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>

      {pending.length > 0 && (
        <div className="mb-3 rounded-lg border border-dashed border-hl-border p-2">
          <ul className="space-y-2">
            {pending.map((item) => (
              <li key={item.key} className="flex items-center gap-3">
                <img src={item.preview} alt={item.file.name} className="h-14 w-20 shrink-0 rounded-md bg-hl-ivory object-contain" />
                <input
                  type="text"
                  value={item.caption}
                  maxLength={300}
                  placeholder={`Caption for ${item.file.name}`}
                  onChange={(e) => setPending((prev) => prev.map((p) => (p.key === item.key ? { ...p, caption: e.target.value } : p)))}
                  className="hl-input flex-1 text-xs"
                />
                <button type="button" disabled={busy} onClick={() => drop(item)} className="hl-btn-secondary text-xs">
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <button type="button" disabled={busy} onClick={uploadAll} className="hl-btn-primary mt-2 text-xs">
            <Upload className="h-3.5 w-3.5" /> {busy ? "Uploading..." : `Upload ${pending.length} ${pending.length === 1 ? "photo" : "photos"}`}
          </button>
        </div>
      )}

      <div className="mb-2">
        <FileButton multiple onFiles={choose} disabled={busy || !uploadReady}>
          <Upload className="h-3.5 w-3.5" /> Choose photos
        </FileButton>
      </div>
      <div className="flex gap-2">
        <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="or paste a photo URL (https://...)" className="hl-input flex-1" />
        <input type="text" value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Caption" className="hl-input w-40" />
        <button
          type="button"
          className="hl-btn-secondary shrink-0"
          disabled={busy || !url.trim()}
          onClick={() =>
            run(async () => {
              await add(url.trim(), caption);
              setUrl("");
              setCaption("");
            }, "Photo added.")
          }
        >
          Add
        </button>
      </div>
    </div>
  );
}
