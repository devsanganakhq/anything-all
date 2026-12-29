import React, { useEffect, useState } from "react";
import { ImageOff } from "lucide-react";

export function resolveAdminImageUrl(url) {
  if (!url) return url;
  if (String(url).startsWith("/api/moderation/media-proxy")) return url;
  if (/\.(heic|heif)(\?|#|$)/i.test(url)) {
    return `/api/moderation/media-proxy?url=${encodeURIComponent(url)}`;
  }
  return url;
}

export function SafeAdminImage({ src, alt = "", className = "", fallbackLabel = "Image unavailable" }) {
  const [failed, setFailed] = useState(false);
  const resolved = resolveAdminImageUrl(src);

  useEffect(() => {
    setFailed(false);
  }, [resolved]);

  if (!resolved || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-1 bg-hl-ivory text-hl-muted text-[10px] p-2 text-center ${className}`}
      >
        <ImageOff className="h-4 w-4 shrink-0 opacity-70" />
        <span className="leading-tight">{fallbackLabel}</span>
      </div>
    );
  }

  return (
    <img
      src={resolved}
      alt={alt}
      className={className}
      onError={() => setFailed(true)}
    />
  );
}
