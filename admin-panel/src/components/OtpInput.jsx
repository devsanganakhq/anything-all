import React, { useRef } from "react";

export function OtpInput({ value = "", onChange, disabled = false }) {
  const refs = useRef([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] || "");

  const updateAt = (index, char) => {
    const clean = char.replace(/\D/g, "");
    if (!clean) {
      const next = digits.slice();
      next[index] = "";
      onChange(next.join(""));
      return;
    }
    if (clean.length > 1) {
      const sliced = clean.slice(0, 6);
      onChange(sliced);
      const focusIdx = Math.min(5, sliced.length);
      refs.current[focusIdx]?.focus();
      return;
    }
    const next = digits.slice();
    next[index] = clean;
    onChange(next.join(""));
    if (index < 5) refs.current[index + 1]?.focus();
  };

  const handleKeyDown = (index, e) => {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      refs.current[index - 1]?.focus();
    }
  };

  return (
    <div className="flex items-center justify-center gap-2.5">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          maxLength={6}
          disabled={disabled}
          value={d}
          onChange={(e) => updateAt(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          aria-label={`Verification digit ${i + 1}`}
          className="h-13 w-11 rounded-xl border border-hl-border bg-hl-ivory/60 text-center font-mono text-xl font-semibold text-hl-ink focus:border-hl-green focus:bg-white focus:outline-none focus:ring-2 focus:ring-hl-green/20"
        />
      ))}
    </div>
  );
}
