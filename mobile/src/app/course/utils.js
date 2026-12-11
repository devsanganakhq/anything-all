import { toCalendarDate } from "@/utils/calendarDate";
// ─── Helpers ──────────────────────────────────────────────────────────────────

export function timeAgo(dateStr) {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);
  if (mins < 60) return `${mins}m`;
  if (hours < 24) return `${hours}h`;
  if (days < 30) return `${days}d`;
  return formatDate(dateStr);
}

export function formatDate(dateStr) {
  if (!dateStr) return "";
  try {
    return toCalendarDate(dateStr).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "";
  }
}
