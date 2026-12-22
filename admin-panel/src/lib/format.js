export function formatCourseLabel(course) {
  if (!course) return "—";
  if (course.formatted_label) return course.formatted_label;
  const club = String(course.club_name || course.name || "").trim();
  const name = String(course.name || "").trim();
  const location = [course.city, course.county, course.country]
    .map((v) => String(v || "").trim())
    .filter(Boolean)
    .filter((v, i, arr) => arr.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === i)
    .join(", ");

  const parts = [];
  if (club) parts.push(club);
  if (name && name.toLowerCase() !== club.toLowerCase()) parts.push(name);
  else if (!parts.length && name) parts.push(name);
  if (location) parts.push(location);
  return parts.join(" — ") || "Unnamed Course";
}

export function formatDateTime(val) {
  if (!val) return "—";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatRelativeDate(val) {
  if (!val) return "—";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "—";
  const diffMs = Date.now() - d.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 14) return `${days}d ago`;
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}
