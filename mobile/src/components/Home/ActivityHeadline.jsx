import React from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { Users } from "lucide-react-native";
import { Colors, Radius } from "@/constants/theme";
import { SHOW_RANKINGS } from "@/constants/courseConstants";
import { useOpenUserProfile } from "@/utils/openUserProfile";

export function ActivityHeadline({ post, meta, md }) {
  const openUserProfile = useOpenUserProfile();
  const first =
    post.author_first_name || (post.author_name || "").split(" ")[0];

  let headline = null;
  const name = post.course_name || md.course_name;
  const taggedList =
    post.post_type === "played_course" && Array.isArray(post.tagged_friends)
      ? post.tagged_friends.filter((f) => f && (f.name || f.first_name))
      : [];

  if (post.post_type === "played_course") {
    const tagged = taggedList
      .map((f) => f?.first_name || (f?.name || "").split(" ")[0])
      .filter(Boolean);
    const withPartners =
      tagged.length === 1
        ? ` with ${tagged[0]}`
        : tagged.length === 2
          ? ` with ${tagged[0]} & ${tagged[1]}`
          : tagged.length > 2
            ? ` with ${tagged[0]}, ${tagged[1]} +${tagged.length - 2}`
            : "";
    headline = `${first} played ${name || "a new course"}${withPartners}.`;
  }
  else if (post.post_type === "wishlist")
    headline = `${first} added ${name || "a course"} to their wish list.`;
  else if (post.post_type === "review")
    headline = `${first} reviewed ${name || "a course"}.`;
  else if (post.post_type === "photos")
    headline = `${first} uploaded ${post.photo_count > 1 ? `${post.photo_count} photos` : "a photo"}${name ? ` from ${name}` : ""}.`;
  else if (post.post_type === "achievement")
    headline = `${first} unlocked ${md.achievement_name || "a new achievement"}.`;
  else if (post.post_type === "milestone")
    headline = `${first} ${md.headline || "reached a milestone"}`;
  else if (SHOW_RANKINGS && post.post_type === "ranking_progress")
    headline = `${first} is making progress through ${md.list_name || "a ranking list"}.`;
  else if (SHOW_RANKINGS && post.post_type === "ranking_complete")
    headline = `${first} completed ${md.list_name || "a ranking list"}!`;
  else if (post.post_type === "list_complete")
    headline = `${first} completed ${md.list_name || "a Heathland Links list"}!`;
  else if (post.post_type === "passport_complete")
    headline = `${first} completed the ${md.passport_name || "Passport Challenge"}!`;
  else if (post.post_type === "club_update")
    return null; // Club has its own header
  else if (post.post_type === "community_discussion") return null;
  else if (post.post_type === "golf_trip")
    headline = `${first} is planning a golf trip.`;

  if (!headline) return null;
  return (
    <View style={{ paddingHorizontal: 14, paddingBottom: 10 }}>
      <Text
        style={{
          fontSize: 14,
          fontWeight: "500",
          color: Colors.textSecondary,
          lineHeight: 20,
        }}
      >
        {headline}
      </Text>
      {taggedList.length > 0 && (
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 6,
            marginTop: 6,
          }}
        >
          <Users size={12} color={Colors.green} strokeWidth={2} />
          {taggedList.map((partner) => (
            <TouchableOpacity
              key={partner.id || partner.name}
              onPress={() => {
                if (partner.id) openUserProfile(partner.id);
              }}
              style={{
                backgroundColor: Colors.greenLight,
                borderWidth: 1,
                borderColor: Colors.greenBorder,
                borderRadius: Radius.pill,
                paddingHorizontal: 8,
                paddingVertical: 2,
              }}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: "600",
                  color: Colors.green,
                }}
              >
                With {partner.name || partner.first_name}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}
