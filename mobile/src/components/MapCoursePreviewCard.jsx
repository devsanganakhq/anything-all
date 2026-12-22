/**
 * Option C — Compact Editorial Floating Course Card
 * Shared by Explore Map and filtered list maps.
 * Preserves Heathland Links Ivory / Deep Forest / Heritage Gold / Italic Serif identity.
 */
import React from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from "react-native";
import { Image } from "expo-image";
import {
  Star,
  Heart,
  CheckCircle,
  X,
  ChevronRight,
} from "lucide-react-native";
import { Colors, Radius, Shadow } from "@/constants/theme";
import { CourseImagePlaceholder } from "@/components/CourseImagePlaceholder";
import { MARKER } from "@/components/ExploreMapShared";
import {
  courseDisplayName,
  formatCourseHolesPar,
  formatCourseLocation,
  formatCourseShareLabel,
} from "@/utils/courseDisplayName";

export function MapCoursePreviewCard({
  course,
  onClose,
  onWishlist,
  wishlistPending = false,
  onMarkPlayed,
  playedPending = false,
  onViewCourse,
  style,
}) {
  if (!course) return null;

  const identity = courseDisplayName(course);
  const location = formatCourseLocation(course);
  const holesPar = formatCourseHolesPar(course, { compact: true });
  const isPlayed = !!course.user_played;
  const isSaved = !isPlayed && !!course.user_wishlisted;

  const subtitleParts = [
    location,
    course.course_type
      ? course.course_type.charAt(0).toUpperCase() +
        course.course_type.slice(1).toLowerCase()
      : null,
    holesPar,
  ].filter(Boolean);

  return (
    <TouchableOpacity
      activeOpacity={0.95}
      onPress={() => onViewCourse?.(course)}
      style={[
        {
          backgroundColor: Colors.white,
          borderRadius: Radius.xl,
          borderWidth: 1,
          borderColor: Colors.border,
          padding: 12,
          ...Shadow.float,
        },
        style,
      ]}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        {/* Left square heritage thumbnail */}
        <View
          style={{
            width: 78,
            height: 78,
            borderRadius: 14,
            overflow: "hidden",
            backgroundColor: Colors.ivoryDeep,
            borderWidth: 1,
            borderColor: Colors.borderLight,
          }}
        >
          {course.resolved_thumbnail_url ? (
            <Image
              source={{ uri: course.resolved_thumbnail_url }}
              style={{ width: "100%", height: "100%" }}
              contentFit={
                course.media_display_type === "club_logo" ? "contain" : "cover"
              }
            />
          ) : (
            <CourseImagePlaceholder
              courseName={identity.title}
              county={course.county}
              country={course.country}
              height={78}
              compact
              logoOnly
            />
          )}
        </View>

        {/* Middle/Right editorial content */}
        <View style={{ flex: 1, minWidth: 0 }}>
          {/* Top badge row + close */}
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 6,
              marginBottom: 4,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                flexShrink: 1,
              }}
            >
              {isPlayed ? (
                <View
                  style={{
                    backgroundColor: MARKER.played.bg,
                    borderRadius: Radius.pill,
                    paddingHorizontal: 9,
                    paddingVertical: 3,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 4,
                  }}
                >
                  <CheckCircle size={10} color={Colors.ivory} strokeWidth={2.5} />
                  <Text
                    style={{
                      fontSize: 9,
                      fontWeight: "800",
                      color: Colors.ivory,
                      letterSpacing: 0.7,
                    }}
                  >
                    PLAYED
                  </Text>
                </View>
              ) : isSaved ? (
                <View
                  style={{
                    backgroundColor: MARKER.wishlisted.bg,
                    borderRadius: Radius.pill,
                    paddingHorizontal: 9,
                    paddingVertical: 3,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 4,
                  }}
                >
                  <Heart
                    size={10}
                    color={Colors.ivory}
                    fill={Colors.ivory}
                    strokeWidth={2}
                  />
                  <Text
                    style={{
                      fontSize: 9,
                      fontWeight: "800",
                      color: Colors.ivory,
                      letterSpacing: 0.7,
                    }}
                  >
                    SAVED
                  </Text>
                </View>
              ) : course.course_type ? (
                <View
                  style={{
                    backgroundColor: Colors.ivoryDeep,
                    borderRadius: Radius.pill,
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 9,
                      fontWeight: "700",
                      color: Colors.textSecondary,
                      letterSpacing: 0.6,
                    }}
                  >
                    {course.course_type.toUpperCase()}
                  </Text>
                </View>
              ) : null}

              {Number(course.community_rating) > 0 ? (
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 3,
                    backgroundColor: Colors.goldLight,
                    borderRadius: Radius.pill,
                    paddingHorizontal: 7,
                    paddingVertical: 2.5,
                  }}
                >
                  <Star size={10} color={Colors.gold} fill={Colors.gold} />
                  <Text
                    style={{
                      fontSize: 10,
                      fontWeight: "700",
                      color: Colors.textPrimary,
                    }}
                  >
                    {Number(course.community_rating).toFixed(1)}
                  </Text>
                </View>
              ) : null}
            </View>

            <TouchableOpacity
              onPress={(e) => {
                e?.stopPropagation?.();
                onClose?.();
              }}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Close course preview"
              style={{
                width: 24,
                height: 24,
                borderRadius: 12,
                backgroundColor: Colors.ivory,
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              <X size={13} color={Colors.textSecondary} strokeWidth={2.2} />
            </TouchableOpacity>
          </View>

          {/* Editorial Italic Serif Course Title */}
          <Text
            style={{
              fontSize: 18,
              fontWeight: "400",
              fontStyle: "italic",
              color: Colors.textPrimary,
              lineHeight: 22,
            }}
            numberOfLines={2}
            ellipsizeMode="tail"
          >
            {identity.subtitle
              ? `${identity.title} — ${identity.subtitle}`
              : identity.title}
          </Text>

          {/* Clean Sage Subtitle + Inline CTA Row */}
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              marginTop: 6,
            }}
          >
            <Text
              style={{
                flex: 1,
                fontSize: 11.5,
                color: Colors.textSecondary,
              }}
              numberOfLines={2}
              ellipsizeMode="tail"
            >
              {subtitleParts.join(" · ") || "View club details"}
            </Text>

            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              {!isPlayed && (
                <TouchableOpacity
                  onPress={(e) => {
                    e?.stopPropagation?.();
                    onWishlist?.(course.id);
                  }}
                  disabled={wishlistPending}
                  accessibilityRole="button"
                  accessibilityLabel={isSaved ? "Remove from saved" : "Save course"}
                  style={{
                    width: 32,
                    height: 30,
                    borderRadius: Radius.pill,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: isSaved
                      ? Colors.goldLight
                      : Colors.purpleLight,
                    borderWidth: 1,
                    borderColor: isSaved ? Colors.gold : Colors.purpleBorder,
                  }}
                >
                  {wishlistPending ? (
                    <ActivityIndicator
                      size="small"
                      color={isSaved ? Colors.gold : Colors.purple}
                    />
                  ) : (
                    <Heart
                      size={13}
                      color={isSaved ? Colors.gold : Colors.purple}
                      fill={isSaved ? Colors.gold : "transparent"}
                      strokeWidth={2}
                    />
                  )}
                </TouchableOpacity>
              )}

              <TouchableOpacity
                onPress={(e) => {
                  e?.stopPropagation?.();
                  if (isPlayed) {
                    onViewCourse?.(course);
                    return;
                  }
                  onMarkPlayed?.(course);
                }}
                disabled={playedPending}
                accessibilityRole="button"
                style={{
                  paddingHorizontal: 13,
                  minHeight: 30,
                  borderRadius: Radius.pill,
                  backgroundColor: Colors.green,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 4,
                  opacity: playedPending ? 0.6 : 1,
                }}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: "700",
                    color: Colors.ivory,
                    letterSpacing: 0.3,
                  }}
                >
                  {isPlayed ? "View Club" : "Log Round"}
                </Text>
                <ChevronRight size={13} color={Colors.ivory} strokeWidth={2.2} />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );
}

export function markPlayedHref(course) {
  return `/activity/mark-played?courseId=${course.id}&courseName=${encodeURIComponent(formatCourseShareLabel(course))}`;
}

export default MapCoursePreviewCard;
