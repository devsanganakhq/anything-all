import React, { useRef } from "react";
import { View, Text, TouchableOpacity, Animated } from "react-native";
import { Heart, MessageCircle, Share2 } from "lucide-react-native";
import { Colors, Radius } from "@/constants/theme";

export function ReactionBar({
  post,
  onReact,
  onLongReact,
  onComment,
  onShare,
}) {
  const reacted = post.user_reaction;
  const total = post.reaction_count || 0;
  const commentCount = post.comment_count || 0;
  const heartScale = useRef(new Animated.Value(1)).current;

  const handleReact = () => {
    Animated.sequence([
      Animated.timing(heartScale, {
        toValue: 1.3,
        duration: 100,
        useNativeDriver: true,
      }),
      Animated.timing(heartScale, {
        toValue: 1,
        duration: 120,
        useNativeDriver: true,
      }),
    ]).start();
    onReact();
  };

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 14,
        paddingVertical: 11,
        borderTopWidth: 1,
        borderTopColor: Colors.divider,
        gap: 8,
      }}
    >
      {/* Like pill */}
      <TouchableOpacity
        onPress={handleReact}
        onLongPress={onLongReact}
        delayLongPress={380}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel="Like post"
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingVertical: 7,
          paddingHorizontal: 13,
          borderRadius: Radius.pill,
          backgroundColor: reacted
            ? "rgba(192, 57, 43, 0.10)"
            : Colors.greenLight,
          borderWidth: 1,
          borderColor: reacted
            ? "rgba(192, 57, 43, 0.25)"
            : Colors.greenBorder,
        }}
      >
        <Animated.View style={{ transform: [{ scale: heartScale }] }}>
          <Heart
            size={16}
            color={reacted ? Colors.error : Colors.green}
            fill={reacted ? Colors.error : "transparent"}
            strokeWidth={2}
          />
        </Animated.View>
        <Text
          style={{
            fontSize: 12.5,
            fontWeight: "700",
            color: reacted ? Colors.error : Colors.green,
          }}
        >
          {total > 0 ? total : "Like"}
        </Text>
      </TouchableOpacity>

      {/* Comment pill */}
      <TouchableOpacity
        onPress={onComment}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel="Comments"
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingVertical: 7,
          paddingHorizontal: 13,
          borderRadius: Radius.pill,
          backgroundColor: Colors.ivory,
          borderWidth: 1,
          borderColor: Colors.borderLight,
        }}
      >
        <MessageCircle
          size={16}
          color={Colors.textSecondary}
          strokeWidth={1.9}
        />
        <Text
          style={{
            fontSize: 12.5,
            fontWeight: "600",
            color: Colors.textSecondary,
          }}
        >
          {commentCount > 0 ? commentCount : "Comment"}
        </Text>
      </TouchableOpacity>

      <View style={{ flex: 1 }} />

      {/* Share circular button */}
      <TouchableOpacity
        onPress={onShare}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel="Share post"
        style={{
          width: 34,
          height: 34,
          borderRadius: 17,
          backgroundColor: Colors.ivory,
          borderWidth: 1,
          borderColor: Colors.borderLight,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Share2 size={15} color={Colors.textSecondary} strokeWidth={1.9} />
      </TouchableOpacity>
    </View>
  );
}
