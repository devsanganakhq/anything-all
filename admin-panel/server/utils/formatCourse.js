/**
 * Canonical Admin Panel course display label:
 *   Club Name — Course Name — Location
 * Deduplicates identical Club/Course names and identical location parts.
 */
export function formatAdminCourseLabel(course) {
  if (!course) return "";
  const norm = (v) => String(v ?? "").trim().replace(/\s+/g, " ");
  const club = norm(course.club_name);
  const name = norm(course.name);

  const locParts = [];
  for (const part of [course.city, course.county, course.country].map(norm).filter(Boolean)) {
    if (!locParts.some((p) => p.toLowerCase() === part.toLowerCase())) {
      locParts.push(part);
    }
  }
  const location = locParts.join(", ");

  const segments = [];
  if (club && name && club.toLowerCase() !== name.toLowerCase()) {
    segments.push(club, name);
  } else if (club || name) {
    segments.push(club || name);
  } else if (norm(course.display_name)) {
    segments.push(norm(course.display_name));
  }
  if (location) segments.push(location);

  return segments.join(" — ");
}
