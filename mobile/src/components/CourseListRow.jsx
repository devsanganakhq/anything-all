/**
 * Course list row — course logo on the left, name + location beside it.
 */
import React, { useState } from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { Image } from "expo-image";
import { Colors, Radius, Shadow, TIGHT_FONT_SCALE } from "@/constants/theme";
import {
  courseDisplayName,
  formatCourseHolesPar,
  formatCourseLocation,
} from "@/utils/courseDisplayName";
import { SHOW_RANKINGS } from "@/constants/courseConstants";
import { useDefaultCourseImage } from "@/utils/branding";

const LOGO_SIZE = 52;

export const DEFAULT_COURSE_LOGO = require("../../assets/images/defaultCourseLogo.jpeg");

/** Prefer the club's own logo; never the Heathland Links app icon. */
export function resolveCourseLogoUrl(item) {
  if (!item) return null;
  if (item.official_logo_url) return item.official_logo_url;
  if (
    item.media_display_type === "club_logo" &&
    item.resolved_thumbnail_url
  ) {
    return item.resolved_thumbnail_url;
  }
  return null;
}

export function CourseListLogo({ url, label, size = LOGO_SIZE }) {
  const [failed, setFailed] = useState(false);
  const showRemote = Boolean(url) && !failed;
  const custom = useDefaultCourseImage();
  const [failedDefault, setFailedDefault] = useState(null);
  const customDefault = custom && custom !== failedDefault ? { uri: custom } : null;
  const radius = Math.round(size * 0.28);

  return (
    <View
      accessibilityLabel={label ? `${label} logo` : "Course logo"}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        backgroundColor: !showRemote && customDefault ? "#0b160f" : Colors.ivoryDeep,
        overflow: "hidden",
        flexShrink: 0,
      }}
    >
      <Image
        source={showRemote ? { uri: url } : customDefault || DEFAULT_COURSE_LOGO}
        style={{ width: size, height: size, borderRadius: radius }}
        // A default image is shown whole; a club logo fills its square.
        contentFit={showRemote ? "cover" : "contain"}
        onError={() => {
          if (showRemote) setFailed(true);
          else if (customDefault) setFailedDefault(custom);
        }}
      />
    </View>
  );
}

/**
 * Ranked community lists (#30) carry rank_metric / rank_value:
 *   rating         → "#1 · 4.9/5"
 *   rounds         → "#1 · 142 rounds"
 *   recent_rounds  → "#1 · 18 rounds" (last 7 days)
 */
export function formatRankMetric(item) {
  if (!item?.rank_metric || item.position == null) return null;
  const value = Number(item.rank_value);
  if (!Number.isFinite(value)) return null;
  const n = Math.round(value);
  const metric =
    item.rank_metric === "rating"
      ? `${value.toFixed(1)}/5`
      : item.rank_metric === "recent_rounds"
        ? `${n} ${n === 1 ? "round" : "rounds"} · 7 days`
        : `${n} ${n === 1 ? "round" : "rounds"}`;
  return { position: Number(item.position), metric };
}

export function CourseListRow({ item, onPress, showRating = false, badge, namesOnly = false }) {
  const rank = formatRankMetric(item);
  const { title, subtitle } = courseDisplayName(item);
  const location =
    [item.county, item.country].filter(Boolean).join(", ") ||
    formatCourseLocation(item, { includeCounty: true });
  const logoUrl = resolveCourseLogoUrl(item);
  const holesPar = formatCourseHolesPar(item);

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.75}
      style={{
        backgroundColor: Colors.white,
        borderRadius: 14,
        marginBottom: 10,
        borderWidth: 1,
        borderColor: Colors.border,
        paddingVertical: 12,
        paddingHorizontal: 12,
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        ...Shadow.card,
      }}
    >
      <View>
        <CourseListLogo url={logoUrl} label={title} />
        {SHOW_RANKINGS && item.position ? (
          <View
            style={{
              position: "absolute",
              top: -4,
              left: -4,
              backgroundColor: Colors.green,
              borderRadius: 8,
              minWidth: 22,
              paddingHorizontal: 5,
              paddingVertical: 2,
              alignItems: "center",
            }}
          >
            <Text
              maxFontSizeMultiplier={TIGHT_FONT_SCALE}
              style={{
                fontSize: 9,
                fontWeight: "800",
                color: Colors.ivory,
              }}
            >
              #{item.position}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          style={{
            fontSize: 16,
            fontWeight: "700",
            color: Colors.green,
            letterSpacing: -0.2,
          }}
          numberOfLines={2}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            style={{
              fontSize: 12,
              color: Colors.textSecondary,
              marginTop: 2,
            }}
            numberOfLines={2}
          >
            {subtitle}
          </Text>
        ) : null}
        {location && !namesOnly ? (
          <Text
            style={{
              fontSize: 13,
              color: Colors.textSecondary,
              marginTop: 3,
            }}
            numberOfLines={2}
          >
            {location}
          </Text>
        ) : null}
        {namesOnly ? null : (
          <Text
            style={{
              fontSize: 12,
              fontWeight: "600",
              color: Colors.textMuted,
              marginTop: 3,
            }}
            numberOfLines={2}
          >
            {holesPar}
          </Text>
        )}
        {badge ? (
          <View
            style={{
              alignSelf: "flex-start",
              backgroundColor: Colors.green,
              borderRadius: 999,
              paddingHorizontal: 8,
              paddingVertical: 2,
              marginTop: 5,
            }}
          >
            <Text
              style={{
                color: Colors.ivory,
                fontSize: 10,
                fontWeight: "700",
                letterSpacing: 0.4,
              }}
            >
              {badge}
            </Text>
          </View>
        ) : null}
      </View>

      {rank ? (
        <View
          accessibilityLabel={`Ranked ${rank.position}, ${rank.metric}`}
          style={{ alignItems: "flex-end", flexShrink: 0, maxWidth: 96 }}
        >
          <Text style={{ fontSize: 15, fontWeight: "800", color: Colors.green }}>
            #{rank.position}
          </Text>
          <Text
            numberOfLines={2}
            style={{
              fontSize: 11,
              fontWeight: "600",
              color: Colors.textSecondary,
              textAlign: "right",
              marginTop: 1,
            }}
          >
            {rank.metric}
          </Text>
        </View>
      ) : showRating && item.community_rating > 0 ? (
        <Text
          style={{
            fontSize: 13,
            fontWeight: "700",
            color: Colors.textPrimary,
            flexShrink: 0,
          }}
        >
          {Number(item.community_rating).toFixed(1)}
        </Text>
      ) : null}
    </TouchableOpacity>
  );
}

export default CourseListRow;
