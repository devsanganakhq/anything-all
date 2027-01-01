import { invalidateAfter } from "@/utils/queryInvalidation";
import React, { useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  FlatList,
  TextInput,
  Alert,
} from "react-native";
import { useRouter } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PenLine, Plus, Search, X } from "lucide-react-native";
import { Colors, Radius, Shadow, Spacing } from "@/constants/theme";
import { countryFlag } from "@/utils/countryFlags";

const PODIUM_RANK_COLORS = {
  1: Colors.gold,
  2: "#8E969F",
  3: "#B48854",
};

// `marginTop` applies only when the block is shown, so a golfer with no
// signature courses does not get an empty gap.
export function PassportFavourites({ userId, editable = false, marginTop = 0 }) {
  const router = useRouter(),
    qc = useQueryClient(),
    insets = useSafeAreaInsets(),
    [slot, setSlot] = useState(null),
    [search, setSearch] = useState("");
  const { data } = useQuery({
    queryKey: ["passport-favourites", userId],
    queryFn: async () => {
      const r = await fetch(
        `/api/user/favourites${userId ? `?userId=${userId}` : ""}`,
      );
      if (!r.ok) throw Error();
      return r.json();
    },
  });
  const { data: played } = useQuery({
    queryKey: ["favourite-choices", search],
    enabled: editable && slot !== null,
    queryFn: async () => {
      const r = await fetch(
        `/api/user/played-courses?limit=50&q=${encodeURIComponent(search)}`,
      );
      if (!r.ok) throw Error();
      return r.json();
    },
  });
  const favourites = data?.favourites || [];
  const mutation = useMutation({
    mutationFn: async (courseId) => {
      const items = favourites
        .filter((i) => i.position !== slot && i.id !== courseId)
        .map((i) => ({ position: i.position, courseId: i.id }));
      if (courseId) items.push({ position: slot, courseId });
      const r = await fetch("/api/user/favourites", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ favourites: items }),
      });
      const j = await r.json();
      if (!r.ok) throw Error(j.error);
    },
    onSuccess: () => {
      invalidateAfter("favourites");
      setSlot(null);
    },
    onError: (e) => Alert.alert("Unable to save", e.message),
  });
  if (!editable && !favourites.length) return null;

  return (
    <View
      style={{ marginHorizontal: Spacing.screenH, marginTop, marginBottom: 18 }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 10,
        }}
      >
        <Text
          style={{
            color: Colors.textSecondary,
            fontSize: 10,
            fontWeight: "700",
            letterSpacing: 1.8,
          }}
        >
          SIGNATURE COURSES
        </Text>
        {editable && (
          <Text
            style={{
              fontSize: 10.5,
              color: Colors.textMuted,
              fontWeight: "600",
            }}
          >
            Tap card to view · icon to edit
          </Text>
        )}
      </View>

      <View style={{ flexDirection: "row", gap: 8 }}>
        {[1, 2, 3].map((position) => {
          const f = favourites.find((i) => i.position === position);
          const label = f
            ? [f.club_name, f.name]
                .filter(Boolean)
                .filter((x, i, a) => a.indexOf(x) === i)
                .join(", ")
            : null;
          const rankColor = PODIUM_RANK_COLORS[position] || Colors.gold;

          return (
            <View
              key={position}
              style={{
                flex: 1,
                backgroundColor: Colors.white,
                borderRadius: 16,
                borderWidth: 1,
                borderColor: f ? Colors.border : Colors.borderLight,
                padding: 11,
                minHeight: 96,
                justifyContent: "space-between",
                ...Shadow.card,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: "700",
                    fontStyle: "italic",
                    color: rankColor,
                    // Android can cut off the lean of the last italic digit.
                    paddingRight: 4,
                  }}
                >
                  0{position}
                </Text>
                {f?.country ? (
                  <Text style={{ fontSize: 13 }}>{countryFlag(f.country)}</Text>
                ) : editable ? (
                  <TouchableOpacity
                    onPress={() => {
                      setSearch("");
                      setSlot(position);
                    }}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel={`Choose favourite ${position}`}
                  >
                    <Plus size={14} color={Colors.green} strokeWidth={2.2} />
                  </TouchableOpacity>
                ) : null}
              </View>

              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() =>
                  f
                    ? router.push(`/course/${f.id}`)
                    : editable && (setSearch(""), setSlot(position))
                }
                style={{ marginTop: 8, flex: 1, justifyContent: "center" }}
              >
                <Text
                  numberOfLines={2}
                  style={{
                    fontSize: 11.5,
                    fontWeight: f ? "700" : "500",
                    color: f ? Colors.textPrimary : Colors.textMuted,
                    lineHeight: 15.5,
                  }}
                >
                  {label || (editable ? "Select course" : "Not selected")}
                </Text>
              </TouchableOpacity>

              {editable && f && (
                <TouchableOpacity
                  onPress={() => {
                    setSearch("");
                    setSlot(position);
                  }}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit favourite ${position}`}
                  style={{
                    marginTop: 6,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 3,
                    alignSelf: "flex-start",
                  }}
                >
                  <PenLine size={10} color={Colors.green} strokeWidth={2} />
                  <Text
                    style={{
                      fontSize: 10,
                      fontWeight: "700",
                      color: Colors.green,
                    }}
                  >
                    Edit
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          );
        })}
      </View>

      <Modal
        visible={slot !== null}
        animationType="slide"
        onRequestClose={() => setSlot(null)}
      >
        <View
          style={{
            flex: 1,
            paddingTop: insets.top + 8,
            paddingHorizontal: Spacing.screenH,
            backgroundColor: Colors.ivory,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingVertical: 10,
            }}
          >
            <View>
              <Text
                style={{
                  fontSize: 9.5,
                  fontWeight: "700",
                  letterSpacing: 1.8,
                  color: Colors.gold,
                }}
              >
                SIGNATURE COURSES
              </Text>
              <Text
                style={{
                  fontSize: 22,
                  fontWeight: "300",
                  fontStyle: "italic",
                  color: Colors.textPrimary,
                  marginTop: 2,
                }}
              >
                Favourite #{slot}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => setSlot(null)}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={{
                width: 36,
                height: 36,
                borderRadius: 18,
                backgroundColor: Colors.white,
                borderWidth: 1,
                borderColor: Colors.border,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <X color={Colors.green} size={18} strokeWidth={2} />
            </TouchableOpacity>
          </View>

          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              backgroundColor: Colors.white,
              borderRadius: Radius.pill,
              borderWidth: 1,
              borderColor: Colors.border,
              paddingHorizontal: 14,
              marginTop: 10,
              marginBottom: 8,
            }}
          >
            <Search size={16} color={Colors.textMuted} strokeWidth={2} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search your played courses…"
              placeholderTextColor={Colors.textMuted}
              style={{
                flex: 1,
                paddingVertical: 12,
                fontSize: 14,
                color: Colors.textPrimary,
              }}
            />
          </View>

          <TouchableOpacity
            disabled={mutation.isPending}
            onPress={() => mutation.mutate(null)}
            style={{
              alignSelf: "flex-start",
              paddingVertical: 10,
              marginBottom: 4,
            }}
          >
            <Text
              style={{
                color: Colors.error,
                fontSize: 12.5,
                fontWeight: "700",
              }}
            >
              Clear this position
            </Text>
          </TouchableOpacity>

          <FlatList
            data={played?.courses || []}
            keyExtractor={(i) => String(i.course_id)}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
            renderItem={({ item }) => (
              <TouchableOpacity
                disabled={mutation.isPending}
                onPress={() => mutation.mutate(item.course_id)}
                activeOpacity={0.75}
                style={{
                  backgroundColor: Colors.white,
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: Colors.border,
                  paddingHorizontal: 14,
                  paddingVertical: 14,
                  marginBottom: 8,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                }}
              >
                <Text style={{ fontSize: 16 }}>
                  {countryFlag(item.country)}
                </Text>
                <Text
                  style={{
                    flex: 1,
                    fontSize: 14,
                    fontWeight: "600",
                    color: Colors.textPrimary,
                  }}
                >
                  {[item.club_name, item.course_name]
                    .filter(Boolean)
                    .filter((x, i, a) => a.indexOf(x) === i)
                    .join(", ")}
                </Text>
              </TouchableOpacity>
            )}
          />
        </View>
      </Modal>
    </View>
  );
}
