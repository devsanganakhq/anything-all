/**
 * Notification Settings — dedicated screen (was an inline accordion on
 * the Profile tab). Toggles persist to users.notification_settings via
 * POST /api/user/privacy, mirroring the previous behaviour.
 */
import React, { useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Switch,
  Alert,
  ActivityIndicator,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChevronLeft, Bell } from "lucide-react-native";
import { useRouter } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Colors, Spacing, Radius } from "@/constants/theme";

const CATEGORIES = [
  ["friend_requests", "Friend Requests", "When someone sends you a friend request."],
  ["likes", "Likes", "When someone likes your post, review or round."],
  ["comments", "Comments", "When someone comments on your post or round."],
  ["follows", "Follows", "When another golfer starts following you."],
  ["reviews", "Reviews", "When a golfer reviews a course you've played."],
  ["achievements", "Achievements", "When you unlock a new achievement."],
  [
    "community_notifications",
    "Community Notifications",
    "Posts, invites and announcements in communities you joined.",
  ],
];

export default function NotificationSettingsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["user-profile"],
    queryFn: async () => {
      const r = await fetch("/api/user/profile");
      if (!r.ok) throw new Error("Failed to load profile");
      return r.json();
    },
  });

  const settings = data?.profile?.notification_settings ?? {};

  const mutation = useMutation({
    mutationFn: async ({ key, value }) => {
      const r = await fetch("/api/user/privacy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationSettings: { [key]: value } }),
      });
      if (!r.ok)
        throw new Error("Could not save notification preferences. Please try again.");
      return r.json();
    },
    onSuccess: (resp) =>
      queryClient.setQueryData(["user-profile"], (old) =>
        old
          ? {
              ...old,
              profile: {
                ...old.profile,
                notification_settings: resp.settings.notification_settings,
              },
            }
          : old,
      ),
    onError: (err) => Alert.alert("Notifications", err.message),
  });

  const isOn = useCallback(
    (key) =>
      (settings?.[key] ?? settings?.push_enabled ?? true) === true,
    [settings],
  );

  return (
    <View style={{ flex: 1, backgroundColor: Colors.ivory }}>
      <View
        style={{
          paddingTop: insets.top + 10,
          paddingHorizontal: Spacing.screenH,
          paddingBottom: 14,
          backgroundColor: Colors.white,
          borderBottomWidth: 1,
          borderBottomColor: Colors.border,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
        }}
      >
        <TouchableOpacity
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={{
            width: 36,
            height: 36,
            borderRadius: 18,
            backgroundColor: Colors.greenLight,
            justifyContent: "center",
            alignItems: "center",
          }}
        >
          <ChevronLeft color={Colors.green} size={20} strokeWidth={1.8} />
        </TouchableOpacity>
        <Text
          style={{
            fontSize: 18,
            fontStyle: "italic",
            fontWeight: "300",
            color: Colors.textPrimary,
          }}
        >
          Notification Settings
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={{
          padding: Spacing.screenH,
          paddingBottom: insets.bottom + 32,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "flex-start",
            gap: 12,
            padding: 14,
            backgroundColor: Colors.greenLight,
            borderRadius: Radius.md,
            marginBottom: 18,
          }}
        >
          <Bell color={Colors.green} size={18} strokeWidth={1.8} />
          <Text
            style={{
              flex: 1,
              color: Colors.textSecondary,
              fontSize: 12,
              lineHeight: 18,
            }}
          >
            These settings control phone push notifications. Your in-app
            notification bell stays active. Community chat messages appear
            only in the app.
          </Text>
        </View>

        {isLoading ? (
          <ActivityIndicator color={Colors.green} />
        ) : (
          <View
            style={{
              backgroundColor: Colors.white,
              borderRadius: Radius.md,
              borderWidth: 1,
              borderColor: Colors.border,
              overflow: "hidden",
            }}
          >
            {CATEGORIES.map(([key, label, description], idx) => (
              <View
                key={key}
                style={{
                  paddingVertical: 14,
                  paddingHorizontal: 16,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 14,
                  borderBottomWidth: idx === CATEGORIES.length - 1 ? 0 : 1,
                  borderBottomColor: Colors.border,
                  minHeight: 64,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      color: Colors.textPrimary,
                      fontSize: 14,
                      fontWeight: "600",
                    }}
                  >
                    {label}
                  </Text>
                  <Text
                    style={{
                      color: Colors.textSecondary,
                      fontSize: 12,
                      marginTop: 2,
                      lineHeight: 17,
                    }}
                  >
                    {description}
                  </Text>
                </View>
                <Switch
                  accessibilityLabel={`${label} push notifications`}
                  value={isOn(key)}
                  disabled={mutation.isPending}
                  onValueChange={(value) => mutation.mutate({ key, value })}
                  trackColor={{ false: Colors.border, true: Colors.green }}
                />
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}
