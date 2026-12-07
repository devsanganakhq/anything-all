import React, { useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
} from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { Colors, Spacing, Radius, Shadow } from "@/constants/theme";
import { CourseListRow } from "@/components/CourseListRow";
import { RatingStars } from "@/components/RatingStars";
import { ReviewPhotoLightbox } from "@/components/Home/ReviewPhotos";
export default function ListDetail() {
  const { id } = useLocalSearchParams(),
    router = useRouter(),
    insets = useSafeAreaInsets();
  const [reviewLimit, setReviewLimit] = useState(10);
  const [lightbox, setLightbox] = useState(null);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["curated-list", id],
    queryFn: async () => {
      const r = await fetch(`/api/lists/${id}`);
      const j = await r.json();
      if (!r.ok) throw Error(j.error);
      return j;
    },
  });
  return (
    <View
      style={{ flex: 1, backgroundColor: Colors.ivory, paddingTop: insets.top }}
    >
      <TouchableOpacity
        onPress={() => router.back()}
        style={{ padding: Spacing.screenH }}
      >
        <Text style={{ color: Colors.green }}>‹ Back</Text>
      </TouchableOpacity>
      <ScrollView
        contentContainerStyle={{
          padding: Spacing.screenH,
          paddingBottom: insets.bottom + 35,
        }}
      >
        {isLoading ? (
          <ActivityIndicator color={Colors.green} />
        ) : isError ? (
          <TouchableOpacity onPress={refetch}>
            <Text>Unable to load this list. Tap to retry.</Text>
          </TouchableOpacity>
        ) : (
          <>
            <Text
              style={{
                color: Colors.textPrimary,
                fontSize: 26,
                fontStyle: "italic",
              }}
            >
              {data.list.title}
            </Text>
            <Text
              style={{
                color: Colors.textSecondary,
                lineHeight: 22,
                marginVertical: 16,
              }}
            >
              {data.list.description}
            </Text>
            <Text style={{ color: Colors.textSecondary, marginBottom: 12 }}>
              {data.list.started} golfers started · {data.list.completed}{" "}
              completed
            </Text>
            {/*
             * #9 (Part 2) — Public list star summary matching the club-review
             * style card: fractional star fill + numeric score + total
             * review count.
             */}
            {data.rating ? (
              <View
                style={{
                  backgroundColor: Colors.white,
                  borderRadius: Radius.lg,
                  borderWidth: 1,
                  borderColor: Colors.border,
                  paddingVertical: 16,
                  paddingHorizontal: 18,
                  marginBottom: 18,
                  ...Shadow.card,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 14,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 40,
                      fontWeight: "800",
                      color: Colors.textPrimary,
                      lineHeight: 46,
                    }}
                  >
                    {Number(data.rating).toFixed(1)}
                  </Text>
                  <View style={{ flexShrink: 1 }}>
                    <RatingStars rating={Number(data.rating)} size={22} gap={3} />
                    <Text
                      style={{
                        fontSize: 12,
                        color: Colors.textSecondary,
                        marginTop: 4,
                      }}
                    >
                      Based on {data.reviewCount}{" "}
                      {data.reviewCount === 1 ? "review" : "reviews"}
                    </Text>
                  </View>
                </View>
              </View>
            ) : null}
            <Text style={{ color: Colors.green, marginBottom: 20 }}>
              {data.played} / {data.total} courses played
            </Text>
            {/*
             * #12 — Lists show Course + Club names cleanly. Per-card
             * "Yet to play" / price-rank subtext and historical blurbs have
             * been removed. A single green ✓ Played tick appears only for
             * courses the user has actually played, as a trailing badge.
             */}
            {data.courses.map((c) => (
              <View key={c.entry_id || c.id}>
                {c.id ? (
                  <CourseListRow
                    item={c}
                    badge={c.user_played ? "✓ PLAYED" : null}
                    namesOnly
                    onPress={() => router.push(`/course/${c.id}`)}
                  />
                ) : (
                  <Text
                    style={{
                      color: Colors.textPrimary,
                      fontSize: 16,
                      marginBottom: 12,
                    }}
                  >
                    {c.entry_display_name}
                  </Text>
                )}
              </View>
            ))}
            {data.canReview ? (
              <TouchableOpacity
                onPress={() =>
                  router.push({
                    pathname: "/activity/mark-played",
                    params: {
                      listId: id,
                      courseName: data.list.title,
                      mode: "review",
                    },
                  })
                }
                style={{
                  padding: 16,
                  backgroundColor: Colors.green,
                  borderRadius: Radius.sm,
                  marginVertical: 20,
                }}
              >
                <Text style={{ color: Colors.ivory, textAlign: "center" }}>
                  Review this list
                </Text>
              </TouchableOpacity>
            ) : data.canEditReview ? (
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() =>
                  router.push({
                    pathname: "/activity/mark-played",
                    params: {
                      listId: id,
                      courseName: data.list.title,
                      mode: "review",
                      editList: "1",
                    },
                  })
                }
                style={{
                  padding: 16,
                  borderWidth: 1,
                  borderColor: Colors.green,
                  backgroundColor: Colors.white,
                  borderRadius: Radius.sm,
                  marginVertical: 20,
                }}
              >
                <Text style={{ color: Colors.green, textAlign: "center", fontWeight: "700" }}>
                  Edit your review
                </Text>
              </TouchableOpacity>
            ) : !data.completed ? (
              <Text style={{ color: Colors.textSecondary, marginVertical: 20 }}>
                Complete every course to review the list.
              </Text>
            ) : null}
            {data.reviews.slice(0, reviewLimit).map((review) => (
              <View
                key={review.id}
                style={{
                  padding: 16,
                  backgroundColor: Colors.white,
                  borderRadius: Radius.md,
                  marginBottom: 12,
                }}
              >
                <Text style={{ color: Colors.textPrimary, fontWeight: "600" }}>
                  {review.name} · {Number(review.rating).toFixed(1)}/5
                </Text>
                <Text style={{ color: Colors.textSecondary, marginTop: 10 }}>
                  {review.review_text}
                </Text>
                <View style={{ flexDirection: "row", gap: 6, marginTop: 10 }}>
                  {review.photos.map((uri, index) => (
                    <TouchableOpacity
                      key={uri}
                      accessibilityRole="imagebutton"
                      accessibilityLabel={`View photo from ${review.name}'s review`}
                      onPress={() =>
                        setLightbox({ uri, index, photos: review.photos })
                      }
                    >
                      <Image
                        source={{ uri }}
                        style={{ width: 80, height: 80, borderRadius: 6 }}
                      />
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ))}
            {data.reviews.length > reviewLimit ? (
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setReviewLimit(reviewLimit + 10)}
                style={{ paddingVertical: 12 }}
              >
                <Text style={{ color: Colors.green, textAlign: "center", fontWeight: "700" }}>
                  See more reviews
                </Text>
              </TouchableOpacity>
            ) : null}
          </>
        )}
      </ScrollView>
      <ReviewPhotoLightbox
        lightbox={lightbox}
        photos={lightbox?.photos || []}
        onClose={() => setLightbox(null)}
      />
    </View>
  );
}
