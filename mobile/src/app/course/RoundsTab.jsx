import React, { useState } from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { Colors, Radius } from "@/constants/theme";
import { UserAvatar } from "@/components/UserAvatar";
import { ReviewPhotoLightbox } from "@/components/PhotoViewer";
import { useMyProfileId } from "@/utils/useMyProfileId";
export function RoundsTab({ rounds = [], courseId, courseName, onOpenReview }) {
  const router = useRouter();
  const currentUserId = useMyProfileId();
  const [lightbox, setLightbox] = useState(null);
  return (
    <View>
      {rounds.map((r) => (
        <View
          key={r.id}
          style={{
            backgroundColor: Colors.white,
            padding: 16,
            borderRadius: Radius.md,
            marginBottom: 12,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <UserAvatar
              uri={r.profile_photo_url}
              name={`${r.first_name || ""} ${r.last_name || ""}`}
              size={34}
            />
            <View style={{ flex: 1 }}>
              <Text style={{ color: Colors.textPrimary }}>
                {`${r.first_name || ""} ${r.last_name || ""}`.trim() ||
                  "Golfer"}
              </Text>
              <Text
                style={{ color: Colors.textMuted, fontSize: 11, marginTop: 4 }}
              >
                {String(r.date_played).slice(0, 10)}
              </Text>
            </View>
          </View>
          {r.comments ? (
            <Text
              style={{
                color: Colors.textSecondary,
                marginTop: 10,
                lineHeight: 20,
              }}
            >
              {r.comments}
            </Text>
          ) : null}
          {/* A review is also a round (#13): link the round to its review. */}
          {r.review_id ? (
            <TouchableOpacity
              accessibilityRole="link"
              onPress={() => onOpenReview?.(r.review_id)}
              hitSlop={8}
              style={{ marginTop: 10, alignSelf: "flex-start" }}
            >
              <Text style={{ color: Colors.green, fontSize: 12, fontWeight: "700" }}>
                ★ Reviewed — see review
              </Text>
            </TouchableOpacity>
          ) : null}
          {/* Own rounds can be edited or deleted, like reviews (N18). A review's
              round is managed through its review. */}
          {String(r.user_id) === String(currentUserId) && !r.review_id ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Edit or delete your round"
              onPress={() =>
                router.push({
                  pathname: "/activity/mark-played",
                  params: {
                    courseId: String(courseId),
                    courseName,
                    mode: "round",
                    activityId: String(r.id),
                  },
                })
              }
              style={{ alignSelf: "flex-start", paddingVertical: 10 }}
            >
              <Text
                style={{ color: Colors.green, fontSize: 12, fontWeight: "700" }}
              >
                Edit / delete round
              </Text>
            </TouchableOpacity>
          ) : null}
          {Array.isArray(r.photos) && r.photos.length > 0 ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
              {r.photos.map((uri, i) => (
                <TouchableOpacity
                  key={`${uri}-${i}`}
                  activeOpacity={0.85}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={`View photo ${i + 1} of ${r.photos.length}`}
                  onPress={() => setLightbox({ uri, index: i, photos: r.photos })}
                >
                  <Image
                    source={{ uri }}
                    style={{ width: 80, height: 80, borderRadius: 6 }}
                    contentFit="cover"
                  />
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
        </View>
      ))}
      {!rounds.length && (
        <Text style={{ color: Colors.textSecondary, marginBottom: 20 }}>
          No visible rounds recorded yet.
        </Text>
      )}
      <TouchableOpacity
        onPress={() =>
          router.push({
            pathname: "/activity/mark-played",
            params: { courseId, courseName, mode: "round" },
          })
        }
        style={{
          padding: 16,
          backgroundColor: Colors.green,
          borderRadius: Radius.sm,
          marginBottom: 20,
        }}
      >
        <Text style={{ color: Colors.ivory, textAlign: "center" }}>
          Record a round
        </Text>
      </TouchableOpacity>
      {lightbox ? (
        <ReviewPhotoLightbox
          lightbox={lightbox}
          photos={lightbox.photos || []}
          onClose={() => setLightbox(null)}
        />
      ) : null}
    </View>
  );
}
