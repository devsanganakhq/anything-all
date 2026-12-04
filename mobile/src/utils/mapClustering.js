import { Dimensions } from "react-native";
import Supercluster from "supercluster";

export const UK_OVERVIEW_REGION = {
  latitude: 54.0,
  longitude: -2.5,
  latitudeDelta: 9.0,
  longitudeDelta: 9.0,
};

const CLUSTER_OPTIONS = {
  radius: 60,
  maxZoom: 18,
  minPoints: 2,
  map: (props) => ({
    played: props.user_played ? 1 : 0,
    wishlisted: props.user_wishlisted ? 1 : 0,
  }),
  reduce: (acc, props) => {
    acc.played = (acc.played || 0) + (props.played || 0);
    acc.wishlisted = (acc.wishlisted || 0) + (props.wishlisted || 0);
  },
};

function hasValidCoords(course) {
  const lat = Number(course?.latitude);
  const lng = Number(course?.longitude);
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    !(lat === 0 && lng === 0)
  );
}

export function coursesToGeoJSON(courses) {
  return (courses ?? [])
    .filter(hasValidCoords)
    .map((course) => ({
      type: "Feature",
      properties: {
        courseId: course.id,
        user_played: !!course.user_played,
        user_wishlisted: !!course.user_wishlisted,
      },
      geometry: {
        type: "Point",
        coordinates: [Number(course.longitude), Number(course.latitude)],
      },
    }));
}

export function createCourseClusterIndex(courses) {
  const index = new Supercluster(CLUSTER_OPTIONS);
  index.load(coursesToGeoJSON(courses));
  return index;
}

export function normalizeMapRegion(region) {
  const fallback = UK_OVERVIEW_REGION;
  const latitude = Number(region?.latitude);
  const longitude = Number(region?.longitude);
  const latitudeDelta = Number(region?.latitudeDelta);
  const longitudeDelta = Number(region?.longitudeDelta);

  return {
    latitude: Number.isFinite(latitude) ? latitude : fallback.latitude,
    longitude: Number.isFinite(longitude) ? longitude : fallback.longitude,
    latitudeDelta:
      Number.isFinite(latitudeDelta) && latitudeDelta > 0
        ? latitudeDelta
        : fallback.latitudeDelta,
    longitudeDelta:
      Number.isFinite(longitudeDelta) && longitudeDelta > 0
        ? longitudeDelta
        : fallback.longitudeDelta,
  };
}

/** Round region values so tiny map gestures do not trigger full reclustering. */
export function quantizeMapRegion(region, precision = 4) {
  const normalized = normalizeMapRegion(region);
  const factor = 10 ** precision;
  return {
    latitude: Math.round(normalized.latitude * factor) / factor,
    longitude: Math.round(normalized.longitude * factor) / factor,
    latitudeDelta: Math.round(normalized.latitudeDelta * factor) / factor,
    longitudeDelta: Math.round(normalized.longitudeDelta * factor) / factor,
  };
}

export function regionsEqual(a, b, precision = 4) {
  const qa = quantizeMapRegion(a, precision);
  const qb = quantizeMapRegion(b, precision);
  return (
    qa.latitude === qb.latitude &&
    qa.longitude === qb.longitude &&
    qa.latitudeDelta === qb.latitudeDelta &&
    qa.longitudeDelta === qb.longitudeDelta
  );
}

export function regionToBBox(region) {
  const normalized = normalizeMapRegion(region);
  return [
    normalized.longitude - normalized.longitudeDelta / 2,
    normalized.latitude - normalized.latitudeDelta / 2,
    normalized.longitude + normalized.longitudeDelta / 2,
    normalized.latitude + normalized.latitudeDelta / 2,
  ];
}

export function regionToZoom(
  region,
  mapWidth = Dimensions.get("window").width,
) {
  const normalized = normalizeMapRegion(region);
  const width = Number.isFinite(mapWidth) && mapWidth > 0 ? mapWidth : 360;
  const zoom = Math.floor(
    Math.log((360 * width) / (256 * normalized.longitudeDelta)) / Math.LN2,
  );
  if (!Number.isFinite(zoom)) return 10;
  return Math.max(0, Math.min(20, zoom));
}

// A hard cap on the number of markers (clusters + leaves) we hand to the
// native map at once. Both react-native-maps on iOS and the Google Maps SDK
// on Android start dropping frames — and, past ~800 annotations, outright
// crashing the view — when an ultra-dense viewport returns every leaf. Because
// supercluster already aggregates dense areas, this ceiling only ever trims
// pathologically zoomed-in regions.
export const MAX_RENDERED_MARKERS = 400;

export function getMapClusters(index, region) {
  if (!index) return [];
  try {
    const bbox = regionToBBox(region);
    const zoom = regionToZoom(region);
    if (!Number.isFinite(zoom)) return [];
    // Supercluster already reduces dense areas to aggregate markers. Slicing
    // the remaining leaves here made valid courses disappear at wide zooms,
    // so we only trim when the result exceeds the native-map safety ceiling
    // (ultra-dense zoom-ins) — otherwise we return everything.
    const features = index.getClusters(bbox, zoom);
    if (features.length <= MAX_RENDERED_MARKERS) return features;
    // Prefer clusters (which represent multiple courses) over bare leaves so
    // information loss on trim is minimal.
    const clusters = features.filter((f) => f?.properties?.cluster);
    const leaves = features.filter((f) => !f?.properties?.cluster);
    const remaining = Math.max(0, MAX_RENDERED_MARKERS - clusters.length);
    return clusters.concat(leaves.slice(0, remaining));
  } catch {
    return [];
  }
}

export function getClusterStyle(clusterProperties) {
  if (clusterProperties?.played > 0) {
    return { bg: "#2C6E49", border: "#1B4D35" };
  }
  if (clusterProperties?.wishlisted > 0) {
    return { bg: "#C9A84C", border: "#A8843A" };
  }
  return { bg: "#1B3828", border: "#0E1E15" };
}

/** Region to zoom into when a cluster badge is tapped. */
export function getClusterZoomRegion(index, clusterFeature) {
  const clusterId = clusterFeature?.properties?.cluster_id;
  const [lng, lat] = clusterFeature?.geometry?.coordinates ?? [0, 0];
  if (!index || clusterId == null) {
    return {
      latitude: lat,
      longitude: lng,
      latitudeDelta: 2,
      longitudeDelta: 2,
    };
  }
  try {
    const expansionZoom = Math.min(
      index.getClusterExpansionZoom(clusterId),
      18,
    );
    const delta = 360 / Math.pow(2, expansionZoom);
    return normalizeMapRegion({
      latitude: lat,
      longitude: lng,
      latitudeDelta: delta,
      longitudeDelta: delta,
    });
  } catch {
    return normalizeMapRegion({
      latitude: lat,
      longitude: lng,
      latitudeDelta: 2,
      longitudeDelta: 2,
    });
  }
}

// Courses this close together (≈150 m) are one place on screen at any zoom:
// multi-course clubs share their coordinates (817 such groups in the data).
const SAME_PLACE_DEGREES = 0.0015;

/**
 * A cluster that zooming can never split (#29) — e.g. a club's several
 * courses at identical coordinates. Tapping it used to zoom to the maximum
 * and stop there, so the gold/green pin never opened a course. Returns the
 * course ids to choose from, or null when zooming in will separate them.
 */
export function inseparableClusterCourseIds(index, clusterFeature) {
  const clusterId = clusterFeature?.properties?.cluster_id;
  if (!index || clusterId == null) return null;
  try {
    const leaves = index.getLeaves(clusterId, 50);
    if (!leaves.length) return null;
    const [lng0, lat0] = leaves[0].geometry.coordinates;
    const samePlace = leaves.every(
      (leaf) =>
        Math.abs(leaf.geometry.coordinates[0] - lng0) < SAME_PLACE_DEGREES &&
        Math.abs(leaf.geometry.coordinates[1] - lat0) < SAME_PLACE_DEGREES,
    );
    const expansionZoom = index.getClusterExpansionZoom(clusterId);
    if (samePlace || expansionZoom > CLUSTER_OPTIONS.maxZoom)
      return leaves.map((leaf) => leaf.properties.courseId);
    return null;
  } catch {
    return null;
  }
}
