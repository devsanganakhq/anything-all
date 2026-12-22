/**
 * Choose a course from a map pin that holds several courses at one place
 * (#29) — e.g. a club with several courses. Tapping a course opens its page,
 * the same as tapping a single played or wishlist pin.
 */
import React from "react";
import { Modal, Pressable, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChevronRight } from "lucide-react-native";
import { Colors, Radius, Spacing } from "@/constants/theme";
import { courseDisplayName } from "@/utils/courseDisplayName";
import { getMarkerStyle } from "./ExploreMapShared";

export function ClusterCoursePicker({ courses, onSelect, onClose }) {
  const insets = useSafeAreaInsets();
  const visible = Array.isArray(courses) && courses.length > 0;
  const club =
    visible && courses.every((c) => c.club_name && c.club_name === courses[0].club_name)
      ? courses[0].club_name
      : null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable
        accessibilityLabel="Close"
        onPress={onClose}
        style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.35)" }}
      />
      <View
        style={{
          backgroundColor: Colors.white,
          borderTopLeftRadius: Radius.lg,
          borderTopRightRadius: Radius.lg,
          paddingTop: 14,
          paddingBottom: insets.bottom + 12,
          maxHeight: "60%",
        }}
      >
        <Text
          numberOfLines={2}
          style={{
            paddingHorizontal: Spacing.screenH,
            fontSize: 16,
            fontWeight: "700",
            color: Colors.textPrimary,
          }}
        >
          {club || "Courses here"}
        </Text>
        <Text
          style={{
            paddingHorizontal: Spacing.screenH,
            fontSize: 12,
            color: Colors.textSecondary,
            marginTop: 2,
            marginBottom: 8,
          }}
        >
          {visible ? `${courses.length} courses at this location` : ""}
        </Text>
        <ScrollView>
          {(courses || []).map((course) => {
            const { title, subtitle } = courseDisplayName(course);
            const style = getMarkerStyle(course);
            return (
              <TouchableOpacity
                key={course.id}
                accessibilityRole="button"
                onPress={() => onSelect(course)}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  minHeight: 52,
                  paddingHorizontal: Spacing.screenH,
                  paddingVertical: 10,
                  borderTopWidth: 1,
                  borderTopColor: Colors.border,
                }}
              >
                <View
                  style={{
                    width: 12,
                    height: 12,
                    borderRadius: 6,
                    backgroundColor: style.bg,
                    borderWidth: 2,
                    borderColor: style.border,
                  }}
                />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={2} style={{ fontSize: 14, fontWeight: "600", color: Colors.textPrimary }}>
                    {club && subtitle ? subtitle : title}
                  </Text>
                  <Text numberOfLines={2} style={{ fontSize: 12, color: Colors.textSecondary, marginTop: 1 }}>
                    {course.user_played ? "Played" : course.user_wishlisted ? "On your wish list" : [course.city, course.country].filter(Boolean).join(", ")}
                  </Text>
                </View>
                <ChevronRight size={16} color={Colors.textMuted} strokeWidth={1.8} />
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>
    </Modal>
  );
}
