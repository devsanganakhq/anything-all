import React, { useEffect } from "react";
import { X } from "lucide-react";

export function Modal({ open, onClose, title, subtitle, children, footer, maxWidth = "max-w-lg" }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-hl-deep/50 p-4 backdrop-blur-[2px]">
      <div
        className={`w-full ${maxWidth} rounded-2xl border border-hl-border bg-white shadow-modal overflow-hidden`}
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-start justify-between border-b border-hl-border px-6 py-4 bg-hl-ivory/50">
          <div>
            <h2 className="font-serif italic text-2xl font-semibold text-hl-ink leading-tight">
              {title}
            </h2>
            {subtitle && <p className="mt-1 text-xs text-hl-secondary">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-hl-muted hover:bg-hl-ivory-deep hover:text-hl-ink"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-[72vh] overflow-y-auto px-6 py-5">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2.5 border-t border-hl-border bg-hl-ivory/40 px-6 py-3.5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function SlideOverDrawer({ open, onClose, title, subtitle, children, footer }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-hl-deep/45 backdrop-blur-[2px]">
      <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-drawer border-l border-hl-border">
        <div className="flex items-start justify-between border-b border-hl-border bg-hl-ivory/60 px-6 py-4">
          <div>
            <h2 className="font-serif italic text-2xl font-semibold text-hl-ink">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-hl-secondary">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-hl-muted hover:bg-hl-ivory-deep hover:text-hl-ink"
            aria-label="Close drawer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2.5 border-t border-hl-border bg-hl-ivory/40 px-6 py-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
