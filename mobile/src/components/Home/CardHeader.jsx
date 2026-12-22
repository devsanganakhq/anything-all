import React from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { MoreHorizontal } from "lucide-react-native";
import { Colors, Radius } from "@/constants/theme";
import { UserAvatar } from "@/components/UserAvatar";
import { PressableUser } from "@/components/PressableUser";

export function CardHeader({ post, meta, onMenu }) {
  const TypeIcon = meta.icon;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 14,
        paddingTop: 14,
        paddingBottom: 8,
      }}
    >
      <PressableUser
        userId={post.author_id}
        style={{ flex: 1, flexDirection: "row", alignItems: "center" }}
      >
        <UserAvatar
          uri={post.author_avatar}
          name={post.author_name}
          size={42}
          borderWidth={1.75}
          borderColor="rgba(201, 168, 76, 0.65)"
        />

        <View style={{ flex: 1, marginLeft: 11 }}>
          <Text
            numberOfLines={1}
            style={{
              fontSize: 14.5,
              fontWeight: "700",
              color: Colors.textPrimary,
              lineHeight: 19,
            }}
          >
            {post.author_name}
          </Text>
          <Text
            numberOfLines={1}
            style={{
              fontSize: 11.5,
              color: Colors.textSecondary,
              marginTop: 1,
            }}
          >
            {post.author_home_club
              ? `${post.author_home_club} · ${post.time_ago}`
              : post.time_ago}
          </Text>
        </View>
      </PressableUser>

      {/* Refined type badge */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          backgroundColor: meta.bg,
          paddingHorizontal: 9,
          paddingVertical: 4.5,
          borderRadius: Radius.pill,
          marginRight: 6,
        }}
      >
        <TypeIcon color={meta.color} size={11} strokeWidth={2.1} />
        <Text
          style={{
            fontSize: 9,
            fontWeight: "800",
            letterSpacing: 0.7,
            color: meta.color,
          }}
        >
          {meta.label.toUpperCase()}
        </Text>
      </View>

      <TouchableOpacity
        onPress={() => onMenu?.(post)}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        accessibilityRole="button"
        accessibilityLabel="Post options"
        style={{
          width: 30,
          height: 30,
          borderRadius: 15,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: Colors.ivory,
        }}
      >
        <MoreHorizontal color={Colors.textSecondary} size={17} strokeWidth={1.9} />
      </TouchableOpacity>
    </View>
  );
}
