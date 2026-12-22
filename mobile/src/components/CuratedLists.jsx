import React, { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator, RefreshControl } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Colors, Spacing, Radius } from "@/constants/theme";
import { RatingStars } from "@/components/RatingStars";
import { BrandImage } from "@/components/BrandImage";
import { refreshBranding } from "@/utils/branding";
export function CuratedLists({ userId, passport = false, scrollable = false }) {
  const router = useRouter();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["curated-lists", userId],
    // Opening the page again picks up an image changed in the admin panel.
    refetchOnMount: "always",
    queryFn: async () => {
      const r = await fetch(`/api/lists${userId ? `?userId=${userId}` : ""}`);
      if (!r.ok) throw Error();
      return r.json();
    },
  });
  const [pulling, setPulling] = useState(false);
  useEffect(() => {
    refreshBranding();
  }, []);
  const pullToRefresh = async () => {
    setPulling(true);
    await Promise.all([refetch(), refreshBranding()]);
    setPulling(false);
  };
  if (isError)
    return (
      <TouchableOpacity onPress={refetch} style={{ padding: Spacing.screenH }}>
        <Text style={{ color: Colors.textSecondary }}>
          Unable to load lists. Tap to retry.
        </Text>
      </TouchableOpacity>
    );
  if (isLoading && scrollable) return <ActivityIndicator color={Colors.green} accessibilityLabel="Loading lists" />;
  if (!data?.lists?.length) return scrollable ? <Text style={{ padding: Spacing.screenH, color: Colors.textSecondary }}>No lists are available yet.</Text> : null;
  const content = (
    <View style={{ paddingHorizontal: Spacing.screenH, marginBottom: 22 }}>
      <Text
        style={{
          color: Colors.textSecondary,
          fontSize: 10,
          letterSpacing: 1.5,
          marginBottom: 12,
        }}
      >
        {passport ? "HEATHLAND LINKS LISTS" : "MOST GOLFERS STARTED"}
      </Text>
      {data.lists.map((list) => (
        <TouchableOpacity
          key={list.id}
          onPress={() => router.push(`/lists/${list.id}`)}
          style={{
            backgroundColor: Colors.white,
            borderRadius: Radius.md,
            borderWidth: 1,
            borderColor: Colors.border,
            marginBottom: 10,
            overflow: "hidden",
          }}
        >
          <BrandImage list={list} slot="list_card" label={`${list.title} image`} style={{ height: passport ? 110 : 160 }} />
          <View style={{ padding: passport ? 12 : 14 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <Text style={{ flex: 1, color: Colors.textPrimary, fontSize: passport ? 13 : 15, fontWeight: passport ? "600" : "400" }}>
              {list.title}
            </Text>
          </View>
          {/* S30: the same score as the list's own page (average list review),
              or "No score yet". */}
          {list.rating ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
              <Text style={{ fontSize: passport ? 18 : 22, fontWeight: "800", color: Colors.textPrimary }}>
                {Number(list.rating).toFixed(1)}
              </Text>
              <RatingStars rating={Number(list.rating)} size={passport ? 14 : 16} gap={2} />
              {list.review_count ? (
                <Text style={{ fontSize: 11, color: Colors.textSecondary }}>
                  {list.review_count} {list.review_count === 1 ? "review" : "reviews"}
                </Text>
              ) : null}
            </View>
          ) : (
            <Text style={{ marginTop: 8, fontSize: 12, color: Colors.textMuted }}>No score yet</Text>
          )}
          <Text style={{ color: Colors.textSecondary, marginTop: 6, fontSize: passport ? 11 : 12 }}>
            {list.played} / {list.total} courses played
          </Text>
          {!passport && <Text style={{ color: Colors.green, marginTop: 6, fontSize: 11 }}>
            {list.started} golfers started
          </Text>}
          </View>
        </TouchableOpacity>
      ))}
    </View>
  );
  return scrollable ? (
    <ScrollView
      contentContainerStyle={{ paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={pullToRefresh} tintColor={Colors.green} />}
    >
      {content}
    </ScrollView>
  ) : (
    content
  );
}
