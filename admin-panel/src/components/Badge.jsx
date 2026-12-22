import React from "react";

const TONES = {
  neutral: "bg-hl-ivory-deep text-hl-secondary border-hl-border",
  green: "bg-emerald-50 text-hl-success border-emerald-200",
  gold: "bg-amber-50 text-hl-warning border-amber-200",
  danger: "bg-red-50 text-hl-danger border-red-200",
  heather: "bg-purple-50 text-hl-heather border-purple-200",
  forest: "bg-hl-green text-white border-hl-green",
};

export function Badge({ tone = "neutral", children, className = "" }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${TONES[tone] || TONES.neutral} ${className}`}
    >
      {children}
    </span>
  );
}
