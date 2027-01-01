import React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

export const PAGE_SIZE = 50;

export function Pagination({ page, total, onPage, disabled = false }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (total <= PAGE_SIZE && page === 1) return null;
  const first = (page - 1) * PAGE_SIZE + 1;
  const last = Math.min(page * PAGE_SIZE, total);

  return (
    <nav
      aria-label="Pages"
      className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-hl-secondary"
    >
      <span>
        {first.toLocaleString("en-GB")}–{last.toLocaleString("en-GB")} of {total.toLocaleString("en-GB")}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="hl-btn-secondary text-xs disabled:opacity-40"
          onClick={() => onPage(page - 1)}
          disabled={disabled || page <= 1}
        >
          <ChevronLeft className="h-3.5 w-3.5" /> Previous
        </button>
        <span>
          Page {page.toLocaleString("en-GB")} of {pages.toLocaleString("en-GB")}
        </span>
        <button
          type="button"
          className="hl-btn-secondary text-xs disabled:opacity-40"
          onClick={() => onPage(page + 1)}
          disabled={disabled || page >= pages}
        >
          Next <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </nav>
  );
}
