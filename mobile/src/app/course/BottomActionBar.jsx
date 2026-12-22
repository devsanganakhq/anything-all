import React from "react";
import { View, Text, TouchableOpacity, Linking } from "react-native";
import {
  CheckCircle,
  Heart,
  Share2,
  Bell,
  BellOff,
  MapPin,
  Globe,
} from "lucide-react-native";
import { Colors, Spacing } from "@/constants/theme";

export function SecondaryAction({
  icon: Icon,
  label,
  onPress,
  active,
  color,
  disabled,
}) {
  const c = color || Colors.green;
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      style={{ flex: 1, alignItems: "center", gap: 3 }}
      activeOpacity={0.7}
    >
      <View
        style={{
          width: 34,
          height: 34,
          borderRadius: 17,
          backgroundColor: active ? c + "18" : Colors.ivoryDeep,
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        <Icon
          size={16}
          color={active ? c : Colors.textSecondary}
          strokeWidth={1.8}
        />
      </View>
      <Text
        numberOfLines={2}
        style={{
          fontSize: 9,
          fontWeight: "700",
          color: active ? c : Colors.textSecondary,
          letterSpacing: 0.3,
          textAlign: "center",
        }}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
}

export function BottomActionBar({
  insets,
  handleMarkPlayed,
  hasReviewed,
  canReview,
  alreadyPlayed,
  wishlisted,
  wishlistMutation,
  handleShare,
  following,
  followMutation,
  handleMap,
  course,
}) {
  return (
    <View
      style={{
        position: "absolute",
        bottom: 0,
        left: 0,
        right: 0,
        backgroundColor: Colors.white,
        borderTopWidth: 1,
        borderTopColor: Colors.border,
        paddingHorizontal: Spacing.screenH,
        paddingTop: 12,
        paddingBottom: insets.bottom + 12,
      }}
    >
      {/* Activity row: review + round. Wishlist gets its own row so no label is
          clipped on narrow screens or with larger system fonts (client B15). */}
      <View style={{ flexDirection: "row", gap: 10, marginBottom: 10 }}>
        {(canReview || !hasReviewed) && <TouchableOpacity
          onPress={() => handleMarkPlayed("review")}
          style={{
            flex: 1,
            backgroundColor: Colors.green,
            paddingVertical: 14,
            borderRadius: 8,
            alignItems: "center",
            flexDirection: "row",
            justifyContent: "center",
            gap: 7,
            opacity: 1,
          }}
          activeOpacity={0.8}
        >
          <CheckCircle color={Colors.ivory} size={16} strokeWidth={2} />
          <Text
            style={{
              flexShrink: 1,
              textAlign: "center",
              fontSize: 10,
              fontWeight: "700",
              letterSpacing: 1.2,
              color: Colors.ivory,
            }}
            numberOfLines={2}
          >
            REVIEW COURSE
          </Text>
        </TouchableOpacity>}

        {/* Rounds are always available, including during the review cooldown. */}
        <TouchableOpacity
          onPress={() => handleMarkPlayed("round")}
          style={{ flex: 1, backgroundColor: Colors.success, paddingVertical: 14, borderRadius: 8, alignItems: "center", justifyContent: "center" }}
        >
          <Text style={{ fontSize: 10, fontWeight: "700", color: Colors.ivory, letterSpacing: 1, textAlign: "center" }}
            numberOfLines={2}>
            RECORD ROUND
          </Text>
        </TouchableOpacity>
      </View>

      <View style={{ flexDirection: "row", marginBottom: 10 }}>
        <TouchableOpacity
          onPress={() => !alreadyPlayed && wishlistMutation.mutate()}
          disabled={alreadyPlayed || wishlistMutation.isPending}
          style={{
            flex: 1,
            backgroundColor: wishlisted ? Colors.purple : Colors.white,
            paddingVertical: 11,
            borderRadius: 8,
            alignItems: "center",
            flexDirection: "row",
            justifyContent: "center",
            gap: 7,
            borderWidth: 1.5,
            borderColor: wishlisted ? Colors.purple : Colors.purpleBorder,
            opacity: alreadyPlayed ? 0.4 : 1,
          }}
          activeOpacity={0.8}
        >
          <Heart
            color={wishlisted ? Colors.ivory : Colors.purple}
            size={16}
            strokeWidth={2}
            fill={wishlisted ? Colors.ivory : "transparent"}
          />
          <Text
            style={{
              flexShrink: 1,
              textAlign: "center",
              fontSize: 10,
              fontWeight: "700",
              letterSpacing: 1.2,
              color: wishlisted ? Colors.ivory : Colors.purple,
            }}
            numberOfLines={2}
          >
            {wishlisted ? "SAVED" : "ADD TO WISHLIST"}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Secondary icon row */}
      <View style={{ flexDirection: "row" }}>
        <SecondaryAction icon={Share2} label="Share" onPress={handleShare} />
        <SecondaryAction
          icon={following ? BellOff : Bell}
          label={following ? "Following" : "Follow"}
          onPress={() => followMutation.mutate()}
          disabled={followMutation.isPending}
          active={following}
          color={following ? Colors.purple : Colors.green}
        />
        <SecondaryAction icon={MapPin} label="Map" onPress={handleMap} />
        {course.website && (
          <SecondaryAction
            icon={Globe}
            label="Website"
            onPress={() => {
              const url = course.website.startsWith("http")
                ? course.website
                : `https://${course.website}`;
              Linking.openURL(url);
            }}
          />
        )}
      </View>
    </View>
  );
}
