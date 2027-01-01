/**
 * Shared Explore map pieces — Heritage Golf Atlas map style,
 * Option C bespoke status pins with selected halo, and concentric clusters.
 */
import React, { useEffect, useState } from "react";
import { View, Text, Platform, PixelRatio } from "react-native";
import { Marker, PROVIDER_GOOGLE } from "react-native-maps";
import { Colors } from "@/constants/theme";
import { getClusterStyle } from "@/utils/mapClustering";

export const MAP_PROVIDER =
  process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY || Platform.OS === "android"
    ? PROVIDER_GOOGLE
    : undefined;

export const MARKER = {
  played: { bg: "#2C6E49", border: "#F5F1EB" },
  wishlisted: { bg: "#C9A84C", border: "#F5F1EB" },
  unplayed: { bg: "#1B3828", border: "#F5F1EB" },
};

export function getMarkerStyle(course) {
  if (course?.user_played) return MARKER.played;
  if (course?.user_wishlisted) return MARKER.wishlisted;
  return MARKER.unplayed;
}

/**
 * Curated Heathland Links "Heritage Golf Atlas" map palette:
 * warm parchment land (#F2EDE3), sage golf courses & parks (#DCE8D8),
 * muted coastal slate-blue water (#C4D7E0), subtle ivory roads, deep forest labels.
 */
export const MAP_STYLE = [
  { elementType: "geometry", stylers: [{ color: "#F2EDE3" }] },
  { elementType: "labels.icon", stylers: [{ visibility: "off" }] },
  { featureType: "poi", stylers: [{ visibility: "off" }] },
  {
    featureType: "poi.park",
    elementType: "geometry",
    stylers: [{ visibility: "on" }, { color: "#DCE8D8" }],
  },
  {
    featureType: "poi.sports_complex",
    elementType: "geometry",
    stylers: [{ visibility: "on" }, { color: "#D4E4CF" }],
  },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
  {
    featureType: "landscape.natural",
    elementType: "geometry",
    stylers: [{ color: "#E7EFE2" }],
  },
  {
    featureType: "landscape.man_made",
    elementType: "geometry",
    stylers: [{ color: "#EFEAE0" }],
  },
  {
    featureType: "water",
    elementType: "geometry",
    stylers: [{ color: "#C4D7E0" }],
  },
  {
    featureType: "water",
    elementType: "labels.text.fill",
    stylers: [{ color: "#5E7C8A" }],
  },
  {
    featureType: "road",
    elementType: "geometry",
    stylers: [{ color: "#FAF7F2" }],
  },
  {
    featureType: "road",
    elementType: "geometry.stroke",
    stylers: [{ color: "#E5DFD3" }],
  },
  {
    featureType: "road.highway",
    elementType: "geometry",
    stylers: [{ color: "#EFE8DA" }],
  },
  {
    featureType: "road.highway",
    elementType: "geometry.stroke",
    stylers: [{ color: "#DED5C3" }],
  },
  {
    featureType: "road",
    elementType: "labels.text.fill",
    stylers: [{ color: "#7A8570" }],
  },
  {
    featureType: "administrative.country",
    elementType: "geometry.stroke",
    stylers: [{ color: "#B8B0A0" }, { weight: 1 }],
  },
  {
    featureType: "administrative.province",
    elementType: "geometry.stroke",
    stylers: [{ color: "#D5CEC0" }],
  },
  {
    featureType: "administrative.country",
    elementType: "labels.text.fill",
    stylers: [{ color: "#1B3828" }],
  },
  {
    featureType: "administrative.locality",
    elementType: "labels.text.fill",
    stylers: [{ color: "#1B3828" }],
  },
  {
    featureType: "administrative.locality",
    elementType: "labels.text.stroke",
    stylers: [{ color: "#F5F1EB" }, { weight: 2.5 }],
  },
];

function courseMarkerPropsEqual(prev, next) {
  const pc = prev.course;
  const nc = next.course;
  return (
    pc?.id === nc?.id &&
    pc?.latitude === nc?.latitude &&
    pc?.longitude === nc?.longitude &&
    pc?.user_played === nc?.user_played &&
    pc?.user_wishlisted === nc?.user_wishlisted &&
    (Platform.OS === "ios" || prev.selected === next.selected) &&
    prev.onPress === next.onPress
  );
}

function clusterMarkerPropsEqual(prev, next) {
  const pf = prev.feature;
  const nf = next.feature;
  return (
    pf?.id === nf?.id &&
    pf?.properties?.point_count === nf?.properties?.point_count &&
    pf?.geometry?.coordinates?.[0] === nf?.geometry?.coordinates?.[0] &&
    pf?.geometry?.coordinates?.[1] === nf?.geometry?.coordinates?.[1] &&
    pf?.properties?.played === nf?.properties?.played &&
    pf?.properties?.wishlisted === nf?.properties?.wishlisted &&
    prev.onPress === next.onPress
  );
}

// Teardrop pins are ready-made images: nothing has to be snapshotted from a
// view, so they cannot be clipped, and the tip sits exactly on the course.
const PIN_IMAGES = {
  unplayed: require("../../assets/images/pins/pin-unplayed.png"),
  unplayedSelected: require("../../assets/images/pins/pin-unplayed-selected.png"),
  played: require("../../assets/images/pins/pin-played.png"),
  playedSelected: require("../../assets/images/pins/pin-played-selected.png"),
  saved: require("../../assets/images/pins/pin-saved.png"),
  savedSelected: require("../../assets/images/pins/pin-saved-selected.png"),
};
const PIN_HEIGHT = 36; // logical size of the images above
const PIN_HEIGHT_SELECTED = 49;

/**
 * Course pin used on the Explore map and list maps.
 * Played: fairway green with a tick. Saved: heritage gold with a heart.
 * Unplayed: deep forest with an ivory dot. Selected: the same pin, larger.
 */
export const CourseMarker = React.memo(function CourseMarker({
  course,
  selected = false,
  onPress,
}) {
  const lat = Number(course?.latitude);
  const lng = Number(course?.longitude);

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180
  ) {
    return null;
  }

  const isPlayed = !!course.user_played;
  const isSaved = !isPlayed && !!course.user_wishlisted;
  const status = isPlayed ? "played" : isSaved ? "saved" : "unplayed";
  // On iOS with react-native-maps 1.20.1 + RN 0.81 New Architecture, swapping the
  // pin image/centerOffset/zIndex on tap triggers a native Fabric annotation crash
  // on TestFlight production builds (#1). Keep the pin stable on iOS (the floating
  // MapCoursePreviewCard clearly shows the tapped course); Android keeps full swap.
  const useSelectedPin = selected && Platform.OS !== "ios";
  const height = useSelectedPin ? PIN_HEIGHT_SELECTED : PIN_HEIGHT;

  return (
    <Marker
      coordinate={{ latitude: lat, longitude: lng }}
      image={PIN_IMAGES[useSelectedPin ? `${status}Selected` : status]}
      onPress={(e) => {
        // iOS also fires MapView.onPress unless stopped — that races preview open/close and can crash.
        e?.stopPropagation?.();
        onPress?.(course);
      }}
      stopPropagation
      zIndex={useSelectedPin ? 999 : isPlayed ? 20 : isSaved ? 15 : 5}
      anchor={{ x: 0.5, y: 1 }} // Google Maps: the tip of the pin
      centerOffset={{ x: 0, y: -height / 2 }} // Apple Maps equivalent
    />
  );
}, courseMarkerPropsEqual);

// On Android with the new architecture react-native-maps draws a custom marker
// view into a 100 x 100 px bitmap. A larger view is cut off on the right and
// bottom, and a smaller one is placed off-centre, so the badge is laid out in a
// box of exactly that size.
const ANDROID_MARKER_BOX =
  Platform.OS === "android" ? Math.floor(100 / PixelRatio.get()) : null;

function clusterSize(pointCount) {
  const size =
    pointCount >= 100 ? 40 : pointCount >= 25 ? 36 : pointCount >= 10 ? 33 : 30;
  return ANDROID_MARKER_BOX ? Math.min(size, ANDROID_MARKER_BOX) : size;
}

/** Round number badge for grouped courses. */
export const ClusterMarker = React.memo(function ClusterMarker({
  feature,
  onPress,
}) {
  // Hooks run unconditionally (#3): an early return before useState /
  // useEffect changes the hook order when a feature loses its coordinates
  // between renders and crashes the map ("Rendered fewer hooks than expected").
  const [tracksViewChanges, setTracksViewChanges] = useState(true);
  const coords = feature?.geometry?.coordinates;
  const lng = Number(coords?.[0]);
  const lat = Number(coords?.[1]);
  const pointCount = feature?.properties?.point_count ?? 0;
  const playedCount = feature?.properties?.played ?? 0;
  const wishlistedCount = feature?.properties?.wishlisted ?? 0;

  useEffect(() => {
    setTracksViewChanges(true);
    const t = setTimeout(() => setTracksViewChanges(false), 450);
    return () => clearTimeout(t);
  }, [pointCount, lat, lng, playedCount, wishlistedCount]);

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180
  ) {
    return null;
  }

  const style = getClusterStyle(feature.properties);
  const size = clusterSize(pointCount);
  const box = ANDROID_MARKER_BOX ?? size;

  return (
    <Marker
      coordinate={{ latitude: lat, longitude: lng }}
      onPress={(e) => {
        e?.stopPropagation?.();
        onPress?.(feature);
      }}
      stopPropagation
      zIndex={30}
      tracksViewChanges={tracksViewChanges}
      anchor={{ x: 0.5, y: 0.5 }}
    >
      <View
        collapsable={false}
        style={{
          width: box,
          height: box,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <View
          collapsable={false}
          style={{
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: style.bg,
            borderWidth: 1.8,
            borderColor: Colors.ivory,
            justifyContent: "center",
            alignItems: "center",
          }}
        >
          <Text
            style={{
              fontSize: pointCount >= 100 ? 10 : 12,
              fontWeight: "700",
              color: Colors.ivory,
              textAlign: "center",
              includeFontPadding: false,
            }}
            numberOfLines={1}
            allowFontScaling={false}
          >
            {pointCount >= 1000 ? "999+" : pointCount}
          </Text>
        </View>
      </View>
    </Marker>
  );
}, clusterMarkerPropsEqual);
