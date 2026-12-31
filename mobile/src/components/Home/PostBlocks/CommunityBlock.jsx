import React from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { useRouter } from "expo-router";
import { Users, ChevronRight } from "lucide-react-native";
import { Colors } from "@/constants/theme";

/**
 * Community posts, including "X joined community Y" events (#23).
 * The community name opens that community's page (its join screen for
 * non-members), the same way course names open course pages.
 */
export function CommunityBlock({ post, md }) {
  const router = useRouter();
  const communityName = post.community_name || md.community_name;
  const communityId = Number(post.community_id);
  const canOpen = Number.isSafeInteger(communityId) && communityId > 0;
  const openCommunity = () => {
    if (!canOpen) return;
    const postId = Number(md?.community_post_id);
    if (Number.isSafeInteger(postId) && postId > 0) {
      router.push(`/communities/${communityId}?postId=${postId}`);
    } else {
      router.push(`/communities/${communityId}`);
    }
  };

  // Render the community name inside the caption as a link.
  let caption = post.caption ? String(post.caption) : "";
  let captionNode = caption;
  if (caption && communityName && canOpen) {
    const at = caption.indexOf(communityName);
    if (at >= 0) {
      captionNode = (
        <>
          {caption.slice(0, at)}
          <Text
            onPress={openCommunity}
            accessibilityRole="link"
            style={{ color: Colors.purple, fontWeight: "700" }}
          >
            {communityName}
          </Text>
          {caption.slice(at + communityName.length)}
        </>
      );
    }
  }

  return (
    <TouchableOpacity
      disabled={!canOpen}
      onPress={openCommunity}
      activeOpacity={0.75}
      accessibilityRole={canOpen ? "link" : undefined}
      accessibilityLabel={communityName ? `Open community ${communityName}` : undefined}
      style={{ paddingHorizontal: 16, paddingBottom: 14 }}
    >
      {communityName ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            marginBottom: 8,
            alignSelf: "flex-start",
            maxWidth: "100%",
          }}
        >
          <Users color={Colors.purple} size={13} strokeWidth={1.8} />
          <Text
            numberOfLines={2}
            style={{
              flexShrink: 1,
              fontSize: 10,
              fontWeight: "800",
              letterSpacing: 0.8,
              color: Colors.purple,
            }}
          >
            {communityName.toUpperCase()}
          </Text>
          {canOpen ? (
            <ChevronRight color={Colors.purple} size={12} strokeWidth={2} />
          ) : null}
        </View>
      ) : null}
      {md.title ? (
        <Text
          style={{
            fontSize: 17,
            fontWeight: "800",
            color: Colors.textPrimary,
            marginBottom: 6,
          }}
        >
          {md.title}
        </Text>
      ) : null}
      {caption ? (
        <Text
          style={{ fontSize: 14, color: Colors.textPrimary, lineHeight: 22 }}
        >
          {captionNode}
        </Text>
      ) : null}
    </TouchableOpacity>
  );
}
