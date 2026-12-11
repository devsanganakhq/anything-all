import React from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { MapPin } from "lucide-react-native";
import { Colors } from "@/constants/theme";
import { countryFlag } from "@/components/Home/utils";
import { PhotoCarousel } from "@/components/PhotoCarousel";

export function PhotosBlock({ post, onCoursePress }) {
  const photos = post.photo_urls?.length
    ? post.photo_urls
    : post.primary_photo
      ? [post.primary_photo]
      : [];

  if (!photos.length) return null;

  return (
    <>
      <PhotoCarousel urls={photos} />

      {/* Course tag under photos */}
      {post.course_name && (
        <TouchableOpacity
          onPress={onCoursePress}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            padding: 12,
            paddingHorizontal: 16,
          }}
        >
          <MapPin size={13} color={Colors.textMuted} strokeWidth={1.8} />
          <Text
            style={{
              fontSize: 13,
              color: Colors.textSecondary,
              fontWeight: "600",
              flexShrink: 1,
            }}
          >
            {[post.course_name, post.course_county, post.course_country].filter(Boolean).join(", ")}
          </Text>
          {post.course_country && (
            <Text style={{ fontSize: 13 }}>
              {countryFlag(post.course_country)}
            </Text>
          )}
        </TouchableOpacity>
      )}

      {/* Caption */}
      {post.caption && (
        <View style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
          <Text
            style={{
              fontSize: 14,
              color: Colors.textSecondary,
              lineHeight: 21,
              fontStyle: "italic",
            }}
          >
            "{post.caption}"
          </Text>
        </View>
      )}
    </>
  );
}
