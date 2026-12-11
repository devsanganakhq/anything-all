import { toCalendarDate } from "@/utils/calendarDate";
import { RatingStars } from "@/components/RatingStars";
import React, { useState } from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { Calendar, Star, Trophy } from "lucide-react-native";
import { Colors, Radius, TIGHT_FONT_SCALE } from "@/constants/theme";
import { countryFlag } from "@/components/Home/utils";
import { THUMB_H } from "@/components/Home/constants";
import { formatCourseHolesPar } from "@/utils/courseDisplayName";
import { SHOW_RANKINGS } from "@/constants/courseConstants";

export function CourseBlock({ post, onCoursePress, hasPhotos = false }) {
  const router = useRouter();
  // A review post opens that exact review on the club page.
  const reviewId = Number(post.metadata?.course_review_id);
  const openReview = () => {
    if (post.post_type === "review" && post.course_id && Number.isSafeInteger(reviewId) && reviewId > 0) {
      router.push({
        pathname: "/course/[id]",
        params: { id: String(post.course_id), tab: "REVIEWS", reviewId: String(reviewId) },
      });
    } else {
      onCoursePress?.();
    }
  };
  const [expanded, setExpanded] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const flag = countryFlag(post.course_country);
  const hasRanking =
    SHOW_RANKINGS && post.top_ranking_name && post.top_ranking_position;
  const holesPar = formatCourseHolesPar(
    { holes: post.course_holes, par: post.course_par },
    { compact: true },
  );
  const locationLine = [post.course_county, post.course_country]
    .filter(Boolean)
    .join(", ");

  return (
    <>
      {/* Editorial Course Title & Location */}
      <TouchableOpacity
        onPress={onCoursePress}
        activeOpacity={0.75}
        style={{
          paddingHorizontal: 14,
          paddingBottom: 10,
          flexDirection: "row",
          alignItems: "flex-start",
          gap: 12,
        }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          style={{
            fontSize: 20,
            fontWeight: "400",
            fontStyle: "italic",
            color: Colors.textPrimary,
            lineHeight: 26,
          }}
          numberOfLines={3}
        >
          {post.course_name}
        </Text>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 6,
            marginTop: 4,
          }}
        >
          <Text style={{ fontSize: 13 }}>{flag}</Text>
          {locationLine ? (
            <Text style={{ fontSize: 12, color: Colors.textSecondary }}>
              {locationLine}
            </Text>
          ) : null}
          {holesPar ? (
            <Text style={{ fontSize: 11.5, color: Colors.textMuted }}>
              · {holesPar}
            </Text>
          ) : null}
        </View>
        </View>
        {hasPhotos && post.rating != null ? (
          <View
            accessible
            accessibilityLabel={`Rated ${Number(post.rating).toFixed(1)} out of 5`}
            style={{ alignItems: "flex-end" }}
          >
            <Text
              maxFontSizeMultiplier={TIGHT_FONT_SCALE}
              style={{ fontSize: 30, fontWeight: "800", color: Colors.green, lineHeight: 34 }}
            >
              {Number(post.rating).toFixed(1)}
            </Text>
            <RatingStars rating={post.rating} size={11} />
          </View>
        ) : null}
      </TouchableOpacity>

      {/* Inset Rounded Course Image with Frosted Forest Overlay Pills */}
      {!hasPhotos && post.course_image_url && (
        <View style={{ paddingHorizontal: 12, marginBottom: 10 }}>
          <TouchableOpacity
            activeOpacity={0.92}
            onPress={onCoursePress}
            style={{
              borderRadius: 15,
              overflow: "hidden",
              backgroundColor: Colors.ivoryDeep,
              borderWidth: 1,
              borderColor: Colors.borderLight,
            }}
          >
            <Image
              source={{ uri: post.course_image_url }}
              style={{ width: "100%", height: THUMB_H }}
              contentFit="cover"
            />
            <View
              style={{
                position: "absolute",
                bottom: 10,
                left: 10,
                right: 10,
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                gap: 6,
              }}
            >
              {post.rating != null && (
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 4,
                    backgroundColor: "rgba(20, 40, 29, 0.86)",
                    borderWidth: 1,
                    borderColor: "rgba(201, 168, 76, 0.45)",
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: Radius.pill,
                  }}
                >
                  <Star size={11} color={Colors.gold} fill={Colors.gold} />
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: "800",
                      color: Colors.ivory,
                    }}
                  >
                    {Number(post.rating).toFixed(1)}
                  </Text>
                </View>
              )}
              {hasRanking && (
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 5,
                    backgroundColor: "rgba(20, 40, 29, 0.82)",
                    borderWidth: 1,
                    borderColor: "rgba(201, 168, 76, 0.35)",
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: Radius.pill,
                  }}
                >
                  <Trophy size={11} color={Colors.gold} strokeWidth={2} />
                  <Text
                    style={{
                      fontSize: 10,
                      fontWeight: "800",
                      color: Colors.ivory,
                    }}
                  >
                    #{post.top_ranking_position} {post.top_ranking_name}
                  </Text>
                </View>
              )}
            </View>
          </TouchableOpacity>
        </View>
      )}

      {/* Rating stars row — only without a hero image, which carries the rating pill */}
      {!hasPhotos && post.rating != null && !post.course_image_url && (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            paddingHorizontal: 14,
            paddingBottom: 6,
          }}
        >
          <RatingStars rating={post.rating} />
          <Text
            style={{
              fontSize: 12.5,
              fontWeight: "800",
              color: Colors.gold,
              marginLeft: 4,
            }}
          >
            {post.rating}/5
          </Text>
        </View>
      )}

      {/* Editorial Pull-Quote Review Excerpt */}
      {post.review_text && (
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={openReview}
          accessibilityRole="button"
          accessibilityLabel="Open this review"
          style={{
            marginHorizontal: 14,
            marginBottom: 12,
            marginTop: 2,
            paddingLeft: 12,
            paddingVertical: 2,
            borderLeftWidth: 2.5,
            borderLeftColor: Colors.gold,
          }}
        >
          <Text
            style={{
              fontSize: 13.5,
              color: Colors.textPrimary,
              lineHeight: 21,
              fontStyle: "italic",
            }}
            numberOfLines={expanded ? undefined : 3}
            onTextLayout={(event) => {
              if (!expanded && event.nativeEvent.lines.length > 3)
                setTruncated(true);
            }}
          >
            “{post.review_text}”
          </Text>
          {(truncated || expanded || post.review_text.length > 120) && (
            <TouchableOpacity
              onPress={() => setExpanded(!expanded)}
              accessibilityRole="button"
              accessibilityState={{ expanded }}
            >
              <Text
                style={{
                  color: Colors.green,
                  fontSize: 12.5,
                  fontWeight: "700",
                  marginTop: 6,
                }}
              >
                {expanded ? "Show less" : "Read more"}
              </Text>
            </TouchableOpacity>
          )}
        </TouchableOpacity>
      )}

      {/* Date played chip */}
      {post.date_played && (
        <View
          style={{
            paddingHorizontal: 14,
            paddingBottom: 12,
            flexDirection: "row",
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 5,
              backgroundColor: Colors.ivory,
              borderWidth: 1,
              borderColor: Colors.borderLight,
              borderRadius: Radius.pill,
              paddingHorizontal: 10,
              paddingVertical: 4,
            }}
          >
            <Calendar size={11} color={Colors.textSecondary} strokeWidth={2} />
            <Text
              style={{
                fontSize: 11,
                fontWeight: "600",
                color: Colors.textSecondary,
              }}
            >
              Played{" "}
              {toCalendarDate(post.date_played)?.toLocaleDateString("en-GB", {
                day: "numeric",
                month: "short",
                year: "numeric",
              })}
            </Text>
          </View>
        </View>
      )}
    </>
  );
}
