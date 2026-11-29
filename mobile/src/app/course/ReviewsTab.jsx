import { RatingStars } from "@/components/RatingStars";
import { COURSE_CATEGORIES } from "@/utils/reviewCriteria";
import React, { useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Modal,
  Pressable,
} from "react-native";
import { Star, PenLine, CalendarDays, X } from "lucide-react-native";
import { useRouter } from "expo-router";
import { Image } from "expo-image";
import { Colors, Radius, Shadow } from "@/constants/theme";
import { SectionLabel, EmptySection } from "./SharedComponents";
import { formatDate } from "./utils";
import { UserAvatar } from "@/components/UserAvatar";
import { PressableUser } from "@/components/PressableUser";
import { useAuthStore } from "@/utils/auth/store";

function photosForReview(rev) {
  const raw = rev?.photos;
  if (Array.isArray(raw))
    return raw.filter((p) => p?.image_url || p?.thumbnail_url);
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((p) => p?.image_url || p?.thumbnail_url)
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function ReviewsTab({
  reviews,
  rating,
  alreadyPlayed,
  handleMarkPlayed,
  canReview,
  courseId,
  courseName,
  categoryAverages = [],
  reviewCount,
  focusReviewId,
  onReviewLayout,
}) {
  const router = useRouter();
  const currentUserId = useAuthStore((state) => state.auth?.user?.id);
  const [lightbox, setLightbox] = useState(null);
  return (
    <>
      {/* Rating summary (#25/#26): score, fractional stars, review count. */}
      {reviews.length > 0 && (
        <View
          style={{
            backgroundColor: Colors.white,
            borderRadius: Radius.lg,
            borderWidth: 1,
            borderColor: Colors.border,
            paddingVertical: 18,
            paddingHorizontal: 20,
            marginBottom: 16,
            ...Shadow.card,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
            <Text
              style={{
                fontSize: 48,
                fontWeight: "800",
                color: Colors.textPrimary,
                lineHeight: 54,
              }}
            >
              {rating > 0 ? rating.toFixed(1) : "—"}
            </Text>
            <View style={{ flexShrink: 1 }}>
              <RatingStars rating={rating} size={26} gap={4} />
            </View>
          </View>
          <Text
            style={{
              fontSize: 13,
              color: Colors.textSecondary,
              marginTop: 6,
            }}
          >
            Based on {reviewCount ?? reviews.length}{" "}
            {(reviewCount ?? reviews.length) === 1 ? "review" : "reviews"}
          </Text>
        </View>
      )}

      {categoryAverages.length > 0 && (
        <View
          style={{
            padding: 16,
            backgroundColor: Colors.white,
            borderRadius: Radius.md,
            borderWidth: 1,
            borderColor: Colors.border,
            marginBottom: 20,
          }}
        >
          {/* #25 — Five category scores as real filled progress bars
              alongside the numeric X.X / 10 score. Bars are clamped to [0, 1]
              against the 10-point rating scale. */}
          {COURSE_CATEGORIES.map((category) => {
            const row = categoryAverages.find((a) => a.key === category.key);
            if (!row) return null;
            const score = Math.max(0, Math.min(10, Number(row.average) || 0));
            const pct = score / 10;
            return (
              <View key={category.key} style={{ marginBottom: 14 }}>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    marginBottom: 6,
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={{
                      flex: 1,
                      color: Colors.textPrimary,
                      fontSize: 13,
                      fontWeight: "600",
                    }}
                  >
                    {category.title}
                  </Text>
                  <Text
                    style={{
                      color: Colors.green,
                      fontSize: 13,
                      fontWeight: "700",
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    {score.toFixed(1)}
                    <Text style={{ color: Colors.textMuted, fontWeight: "500" }}>
                      {" "}/ 10
                    </Text>
                  </Text>
                </View>
                <View
                  accessibilityRole="progressbar"
                  accessibilityLabel={`${category.title} ${score.toFixed(1)} out of 10`}
                  style={{
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: Colors.ivoryDeep,
                    overflow: "hidden",
                  }}
                >
                  <View
                    style={{
                      width: `${Math.round(pct * 100)}%`,
                      height: "100%",
                      backgroundColor: Colors.green,
                      borderRadius: 4,
                    }}
                  />
                </View>
              </View>
            );
          })}
        </View>
      )}
      <SectionLabel icon={Star} label="MEMBER REVIEWS" />

      {reviews.length > 0 ? (
        <View
          onLayout={(e) => onReviewLayout?.(null, e.nativeEvent.layout.y)}
          style={{ gap: 12, marginBottom: 24 }}
        >
          {reviews.map((rev) => {
            const photos = photosForReview(rev);
            return (
              <View
                key={rev.id}
                onLayout={
                  String(rev.id) === String(focusReviewId)
                    ? (e) => onReviewLayout?.(e.nativeEvent.layout.y)
                    : undefined
                }
                style={{
                  backgroundColor: Colors.white,
                  borderRadius: Radius.lg,
                  padding: 15,
                  borderWidth: String(rev.id) === String(focusReviewId) ? 2 : 1,
                  borderColor:
                    String(rev.id) === String(focusReviewId)
                      ? Colors.gold
                      : Colors.border,
                  ...Shadow.card,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    marginBottom: 10,
                  }}
                >
                  <PressableUser
                    userId={rev.user_id}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                      flex: 1,
                    }}
                  >
                    <UserAvatar
                      uri={rev.profile_photo_url}
                      name={`${rev.first_name || ""} ${rev.last_name || ""}`.trim()}
                      size={38}
                    />
                    <View style={{ flex: 1 }}>
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: "700",
                          color: Colors.textPrimary,
                        }}
                      >
                        {`${rev.first_name || ""} ${rev.last_name || ""}`.trim() ||
                          "Golfer"}
                      </Text>
                      <View
                        style={{ flexDirection: "row", gap: 2, marginTop: 2 }}
                      >
                        <RatingStars rating={rev.rating} size={11} />
                        <Text
                          style={{ fontSize: 11, color: Colors.textSecondary }}
                        >
                          {Number(rev.rating).toFixed(1)}/5
                        </Text>
                      </View>
                    </View>
                  </PressableUser>
                  <Text style={{ fontSize: 10, color: Colors.textMuted }}>
                    {formatDate(rev.created_at)}
                  </Text>
                </View>
                {rev.date_played && (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 5,
                      marginBottom: 8,
                    }}
                  >
                    <CalendarDays
                      size={11}
                      color={Colors.textMuted}
                      strokeWidth={1.8}
                    />
                    <Text
                      style={{
                        fontSize: 11,
                        color: Colors.textSecondary,
                      }}
                    >
                      Played {formatDate(rev.date_played)}
                    </Text>
                  </View>
                )}
                {rev.review_text ? (
                  <Text
                    style={{
                      fontSize: 13,
                      color: Colors.textSecondary,
                      lineHeight: 20,
                    }}
                  >
                    {rev.review_text}
                  </Text>
                ) : null}
                {String(rev.user_id) === String(currentUserId) ? (
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel="Edit your review"
                    onPress={() =>
                      router.push({
                        pathname: "/activity/mark-played",
                        params: {
                          courseId: String(courseId),
                          courseName,
                          mode: "review",
                          activityId: String(rev.id),
                        },
                      })
                    }
                    style={{ alignSelf: "flex-start", paddingVertical: 10 }}
                  >
                    <Text
                      style={{
                        color: Colors.green,
                        fontSize: 12,
                        fontWeight: "700",
                      }}
                    >
                      Edit review
                    </Text>
                  </TouchableOpacity>
                ) : null}
                {photos.length > 0 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={{ flexGrow: 0, marginTop: rev.review_text ? 12 : 4 }}
                    contentContainerStyle={{ gap: 8 }}
                  >
                    {photos.map((photo) => {
                      const uri = photo.thumbnail_url || photo.image_url;
                      return (
                        <TouchableOpacity
                          key={photo.id || uri}
                          onPress={() =>
                            setLightbox({
                              uri: photo.image_url || uri,
                              caption: photo.caption,
                            })
                          }
                          activeOpacity={0.85}
                        >
                          <Image
                            source={{ uri }}
                            style={{
                              width: 88,
                              height: 88,
                              borderRadius: Radius.sm,
                              backgroundColor: Colors.ivoryDeep,
                            }}
                            contentFit="cover"
                          />
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : (
        <EmptySection
          icon={Star}
          title="No reviews yet"
          body="Be the first to share your experience of this course."
        />
      )}

      {/* CTA to add own review */}
      {canReview && (
        <TouchableOpacity
          onPress={() =>
            router.push({
              pathname: "/activity/mark-played",
              params: { courseId, courseName, mode: "review" },
            })
          }
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            backgroundColor: Colors.green,
            borderRadius: 8,
            paddingVertical: 14,
            marginBottom: 24,
          }}
        >
          <PenLine size={15} color={Colors.ivory} strokeWidth={2} />
          <Text
            style={{
              fontSize: 11,
              fontWeight: "700",
              letterSpacing: 1,
              color: Colors.ivory,
            }}
          >
            LEAVE A REVIEW
          </Text>
        </TouchableOpacity>
      )}

      <Modal
        visible={!!lightbox}
        transparent
        animationType="fade"
        onRequestClose={() => setLightbox(null)}
      >
        <Pressable
          onPress={() => setLightbox(null)}
          style={{
            flex: 1,
            backgroundColor: "rgba(0,0,0,0.92)",
            justifyContent: "center",
            alignItems: "center",
            padding: 20,
          }}
        >
          <TouchableOpacity
            onPress={() => setLightbox(null)}
            style={{ position: "absolute", top: 56, right: 20, zIndex: 2 }}
          >
            <X color="#fff" size={24} strokeWidth={2} />
          </TouchableOpacity>
          {lightbox?.uri ? (
            <Image
              source={{ uri: lightbox.uri }}
              style={{ width: "100%", height: "70%" }}
              contentFit="contain"
            />
          ) : null}
          {lightbox?.caption ? (
            <Text
              style={{
                color: "#fff",
                fontSize: 13,
                marginTop: 16,
                textAlign: "center",
              }}
            >
              {lightbox.caption}
            </Text>
          ) : null}
        </Pressable>
      </Modal>
    </>
  );
}
