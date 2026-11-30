/**
 * Shared Explore map pieces — Heritage Golf Atlas map style,
 * Option C bespoke status pins with selected halo, and concentric clusters.
 */
import React, { useEffect, useState } from "react";
import { View, Text, Platform } from "react-native";
import { Marker, PROVIDER_GOOGLE } from "react-native-maps";
import { Check, Heart } from "lucide-react-native";
import { Colors } from "@/constants/theme";
import { getClusterStyle } from "@/utils/mapClustering";

export const MAP_PROVIDER =
  process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY || Platform.OS === "android"
    ? PROVIDER_GOOGLE
    : undefined;

export const MARKER = {
  played: {
    bg: "#2C6E49",
    border: "#F5F1EB",
    halo: "rgba(44, 110, 73, 0.28)",
    outerHalo: "rgba(44, 110, 73, 0.14)",
  },
  wishlisted: {
    bg: "#C9A84C",
    border: "#F5F1EB",
    halo: "rgba(201, 168, 76, 0.34)",
    outerHalo: "rgba(201, 168, 76, 0.16)",
  },
  unplayed: {
    bg: "#1B3828",
    border: "#F5F1EB",
    halo: "rgba(27, 56, 40, 0.26)",
    outerHalo: "rgba(27, 56, 40, 0.12)",
  },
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
    prev.selected === next.selected &&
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

/**
 * Bespoke Heathland Links heritage pin used on Explore map and list maps.
 * - Played: fairway green (#2C6E49) badge with ivory checkmark
 * - Saved/Wishlist: heritage gold (#C9A84C) badge with ivory heart
 * - Unplayed: deep forest (#1B3828) pin with crisp ivory core dot
 * - Selected: soft concentric double halo ring for clear active focus
 *
 * Android only snapshots custom marker views while tracksViewChanges is true.
 */
export const CourseMarker = React.memo(function CourseMarker({
  course,
  selected = false,
  onPress,
}) {
  const style = getMarkerStyle(course);
  const [tracksViewChanges, setTracksViewChanges] = useState(true);
  const isPlayed = !!course?.user_played;
  const isSaved = !isPlayed && !!course?.user_wishlisted;
  const lat = Number(course?.latitude);
  const lng = Number(course?.longitude);

  useEffect(() => {
    setTracksViewChanges(true);
    const t = setTimeout(() => setTracksViewChanges(false), 450);
    return () => clearTimeout(t);
  }, [isPlayed, isSaved, selected, course?.id]);

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180
  ) {
    return null;
  }

  const coreSize = selected
    ? isPlayed || isSaved
      ? 28
      : 22
    : isPlayed || isSaved
      ? 22
      : 14;
  const midRingSize = selected ? coreSize + 10 : 0;
  const outerRingSize = selected ? coreSize + 20 : coreSize + 8;

  return (
    <Marker
      coordinate={{ latitude: lat, longitude: lng }}
      onPress={(e) => {
        // iOS also fires MapView.onPress unless stopped — that races preview open/close and can crash.
        e?.stopPropagation?.();
        onPress?.(course);
      }}
      stopPropagation
      zIndex={selected ? 999 : isPlayed ? 20 : isSaved ? 15 : 5}
      tracksViewChanges={tracksViewChanges}
      anchor={{ x: 0.5, y: 0.5 }}
    >
      <View
        collapsable={false}
        style={{
          width: outerRingSize,
          height: outerRingSize,
          borderRadius: outerRingSize / 2,
          backgroundColor: selected ? style.outerHalo : "transparent",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <View
          collapsable={false}
          style={{
            width: selected ? midRingSize : coreSize,
            height: selected ? midRingSize : coreSize,
            borderRadius: (selected ? midRingSize : coreSize) / 2,
            backgroundColor: selected ? style.halo : "transparent",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <View
            collapsable={false}
            style={{
              width: coreSize,
              height: coreSize,
              borderRadius: coreSize / 2,
              backgroundColor: style.bg,
              borderWidth: selected ? 2.2 : 1.8,
              borderColor: style.border,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {isPlayed ? (
              <Check
                size={selected ? 14 : 11}
                color={Colors.ivory}
                strokeWidth={3}
              />
            ) : isSaved ? (
              <Heart
                size={selected ? 12 : 10}
                color={Colors.ivory}
                fill={Colors.ivory}
                strokeWidth={2}
              />
            ) : (
              <View
                style={{
                  width: selected ? 6 : 4,
                  height: selected ? 6 : 4,
                  borderRadius: 4,
                  backgroundColor: Colors.ivory,
                }}
              />
            )}
          </View>
        </View>
      </View>
    </Marker>
  );
}, courseMarkerPropsEqual);

function clusterSize(pointCount) {
  if (pointCount >= 100) return 44;
  if (pointCount >= 25) return 38;
  if (pointCount >= 10) return 34;
  return 30;
}

function clusterHaloColor(bg) {
  if (bg === "#2C6E49") return "rgba(44, 110, 73, 0.22)";
  if (bg === "#C9A84C") return "rgba(201, 168, 76, 0.26)";
  return "rgba(27, 56, 40, 0.22)";
}

/**
 * Concentric double-ring heritage cluster badge for grouped course pins.
 * Android marker bitmaps clip edge/border pixels unless the snapshot
 * view is larger than the circle and marked non-collapsable.
 */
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

  useEffect(() => {
    setTracksViewChanges(true);
    const t = setTimeout(() => setTracksViewChanges(false), 450);
    return () => clearTimeout(t);
  }, [pointCount, lat, lng]);

  if (!coords) return null;
  const style = getClusterStyle(feature.properties);
  const coreSize = clusterSize(pointCount);
  const haloSize = coreSize + 12;
  const outerPad = haloSize + 8;

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180
  ) {
    return null;
  }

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
          width: outerPad,
          height: outerPad,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "transparent",
        }}
      >
        <View
          collapsable={false}
          style={{
            width: haloSize,
            height: haloSize,
            borderRadius: haloSize / 2,
            backgroundColor: clusterHaloColor(style.bg),
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <View
            collapsable={false}
            style={{
              width: coreSize,
              height: coreSize,
              borderRadius: coreSize / 2,
              backgroundColor: style.bg,
              borderWidth: 1.8,
              borderColor: Colors.ivory,
              justifyContent: "center",
              alignItems: "center",
              overflow: "hidden",
            }}
          >
            <Text
              style={{
                fontSize: pointCount >= 100 ? 11 : 12,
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
      </View>
    </Marker>
  );
}, clusterMarkerPropsEqual);
