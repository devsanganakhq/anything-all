/**
 * Another golfer's Friends & Follows (#2/#6/#20, #28).
 * "Follows" covers both directions, so it shows Followers and Following.
 * The API applies the same privacy rule as the rest of their passport.
 */
import React, { useState } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react-native";
import { Colors, Spacing, Radius } from "@/constants/theme";
import { UserAvatar } from "@/components/UserAvatar";
import { useOpenUserProfile } from "@/utils/openUserProfile";

const TABS = [
  { key: "friends", label: "FRIENDS" },
  { key: "follows", label: "FOLLOWS" },
];

async function fetchConnections(userId, type) {
  const response = await fetch(
    `/api/social/connections?userId=${encodeURIComponent(userId)}&type=${type}`,
  );
  if (response.status === 403) return { private: true, users: [] };
  if (!response.ok) throw new Error("Unable to load connections");
  return response.json();
}

export default function PassportConnections() {
  const { userId, name, tab: openOn } = useLocalSearchParams();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const openUserProfile = useOpenUserProfile();
  const [tab, setTab] = useState(openOn === "follows" ? "follows" : "friends");
  const id = String(userId || "");

  const friends = useQuery({
    queryKey: ["social", "connections", "friends", id],
    queryFn: () => fetchConnections(id, "friends"),
    enabled: !!id,
  });
  const followers = useQuery({
    queryKey: ["social", "connections", "followers", id],
    queryFn: () => fetchConnections(id, "followers"),
    enabled: !!id && tab === "follows",
  });
  const following = useQuery({
    queryKey: ["social", "connections", "following", id],
    queryFn: () => fetchConnections(id, "following"),
    enabled: !!id && tab === "follows",
  });

  const isPrivate = friends.data?.private;
  const rows =
    tab === "friends"
      ? (friends.data?.users || []).map((u) => ({ ...u, __type: "user" }))
      : [
          ...((followers.data?.users || []).length
            ? [
                { __type: "header", label: `FOLLOWERS (${followers.data.users.length})` },
                ...followers.data.users.map((u) => ({ ...u, __type: "user", __k: "f" })),
              ]
            : []),
          ...((following.data?.users || []).length
            ? [
                { __type: "header", label: `FOLLOWING (${following.data.users.length})` },
                ...following.data.users.map((u) => ({ ...u, __type: "user", __k: "g" })),
              ]
            : []),
        ];
  const loading =
    tab === "friends" ? friends.isLoading : followers.isLoading || following.isLoading;
  const failed =
    tab === "friends" ? friends.isError : followers.isError || following.isError;

  return (
    <View style={{ flex: 1, backgroundColor: Colors.ivory, paddingTop: insets.top }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          paddingHorizontal: Spacing.screenH,
          paddingVertical: 12,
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
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <ChevronLeft color={Colors.green} size={20} strokeWidth={1.8} />
        </TouchableOpacity>
        <Text
          numberOfLines={2}
          style={{ flex: 1, fontSize: 18, fontWeight: "700", color: Colors.textPrimary }}
        >
          {name ? `${name}'s friends & follows` : "Friends & follows"}
        </Text>
      </View>

      <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: Spacing.screenH, marginBottom: 12 }}>
        {TABS.map((t) => (
          <TouchableOpacity
            key={t.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t.key }}
            onPress={() => setTab(t.key)}
            style={{
              flex: 1,
              minHeight: 40,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: Radius.pill,
              borderWidth: 1,
              borderColor: tab === t.key ? Colors.green : Colors.border,
              backgroundColor: tab === t.key ? Colors.green : Colors.white,
            }}
          >
            <Text
              style={{
                fontSize: 11,
                fontWeight: "700",
                letterSpacing: 1,
                color: tab === t.key ? Colors.ivory : Colors.textPrimary,
              }}
            >
              {t.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {isPrivate ? (
        <Text style={{ padding: Spacing.screenH, color: Colors.textSecondary }}>
          This passport is private.
        </Text>
      ) : loading ? (
        <ActivityIndicator color={Colors.green} style={{ marginTop: 24 }} />
      ) : failed ? (
        <Text style={{ padding: Spacing.screenH, color: Colors.textSecondary }}>
          Unable to load. Pull back and try again.
        </Text>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item, i) =>
            item.__type === "header" ? `h-${item.label}` : `${item.__k || "u"}-${item.id}-${i}`
          }
          contentContainerStyle={{ paddingHorizontal: Spacing.screenH, paddingBottom: insets.bottom + 40 }}
          ListEmptyComponent={
            <Text style={{ color: Colors.textSecondary, paddingVertical: 16 }}>
              {tab === "friends" ? "No friends yet." : "No follows yet."}
            </Text>
          }
          renderItem={({ item }) =>
            item.__type === "header" ? (
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: "700",
                  letterSpacing: 1.2,
                  color: Colors.textMuted,
                  marginTop: 14,
                  marginBottom: 6,
                }}
              >
                {item.label}
              </Text>
            ) : (
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => openUserProfile(item.id)}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  paddingVertical: 10,
                  borderBottomWidth: 1,
                  borderBottomColor: Colors.border,
                }}
              >
                <UserAvatar uri={item.avatar} name={item.name} size={40} />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={2} style={{ fontSize: 14, fontWeight: "600", color: Colors.textPrimary }}>
                    {item.name || "Golfer"}
                  </Text>
                  {item.home_club ? (
                    <Text numberOfLines={2} style={{ fontSize: 12, color: Colors.textSecondary, marginTop: 1 }}>
                      {item.home_club}
                    </Text>
                  ) : null}
                </View>
              </TouchableOpacity>
            )
          }
        />
      )}
    </View>
  );
}
