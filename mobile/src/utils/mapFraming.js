// Beyond this spread a "fit everything" view is useless: the camera cannot zoom
// out far enough, so it settles between the continents with no pin on screen.
const WIDE_LAT = 35;
const WIDE_LNG = 50;
// Half-size of the area treated as "the same part of the world".
const NEAR_LAT = 10;
const NEAR_LNG = 14;

const span = (values) => Math.max(...values) - Math.min(...values);

/**
 * Coordinates the camera should frame: all of them when they are reasonably
 * close together, otherwise the busiest area (e.g. a golfer's home courses).
 * Pins elsewhere stay on the map and are reached by zooming out.
 */
export function pickFramingCoords(coords) {
  if (coords.length < 2) return coords;
  if (
    span(coords.map((c) => c.latitude)) <= WIDE_LAT &&
    span(coords.map((c) => c.longitude)) <= WIDE_LNG
  )
    return coords;
  let best = [];
  for (const centre of coords) {
    const group = coords.filter(
      (c) =>
        Math.abs(c.latitude - centre.latitude) <= NEAR_LAT &&
        Math.abs(c.longitude - centre.longitude) <= NEAR_LNG,
    );
    if (group.length > best.length) best = group;
  }
  return best;
}

/** Valid map coordinates for a list of courses. */
export function courseCoords(courses) {
  return (courses ?? [])
    .map((c) => ({
      latitude: c.latitude == null ? NaN : Number(c.latitude),
      longitude: c.longitude == null ? NaN : Number(c.longitude),
    }))
    .filter((c) => Number.isFinite(c.latitude) && Number.isFinite(c.longitude));
}

/**
 * Totals shown on a golf map and in its share message. `courses` must be the
 * golfer's whole map (played and saved), never a filtered view. The server
 * summary also counts courses that have no map location, so it wins.
 */
export function golfMapStats(courses, summary) {
  if (summary) return summary;
  let played = 0;
  let saved = 0;
  const countries = new Set();
  for (const c of courses ?? []) {
    if (c.user_played) {
      played += 1;
      if (c.country) countries.add(String(c.country).trim());
    } else if (c.user_wishlisted) saved += 1;
  }
  return { played, saved, countries: countries.size };
}
