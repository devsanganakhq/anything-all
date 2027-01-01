import { invalidateAfter } from "@/utils/queryInvalidation";
import React, { useState, useRef } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChevronLeft, Search, Award } from "lucide-react-native";
import { useRouter } from "expo-router";
import { useQuery, useMutation } from "@tanstack/react-query";

export default function EditClubScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const debounceRef = useRef(null);
  const [selectedClub, setSelectedClub] = useState(null);
  const [memberSince, setMemberSince] = useState("");

  const handleSearchChange = (text) => {
    setSearchQuery(text);
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setDebouncedQ(text.trim()), 300);
  };

  const { data: searchData, isFetching } = useQuery({
    queryKey: ["club-search", "edit-club", debouncedQ],
    queryFn: async () => {
      const r = await fetch(
        `/api/clubs/search?q=${encodeURIComponent(debouncedQ)}&limit=25`,
      );
      if (!r.ok) throw new Error("Search failed");
      return r.json();
    },
    enabled: debouncedQ.length >= 2,
  });

  const clubs = searchData?.clubs ?? [];

  const updateMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch("/api/user/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          homeClubId: selectedClub?.club_id ?? null,
          homeHlClubId: selectedClub?.hl_club_id ?? null,
          homeClubName: selectedClub?.club_name ?? null,
          memberSince: memberSince ? parseInt(memberSince, 10) : null,
        }),
      });
      if (!response.ok) throw new Error("Failed to update");
      return response.json();
    },
    onSuccess: () => {
      invalidateAfter("profile", "memberships");
      router.back();
    },
    onError: (err) => {
      Alert.alert("Error", err?.message || "Could not update home club.");
    },
  });

  return (
    <View style={{ flex: 1, backgroundColor: "#F5F2EA" }}>
      {/* Header */}
      <View
        style={{
          paddingTop: insets.top + 10,
          paddingHorizontal: 20,
          paddingBottom: 15,
          backgroundColor: "#F5F2EA",
          borderBottomWidth: 1,
          borderBottomColor: "#E5E7EB",
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <TouchableOpacity
            onPress={() => router.back()}
            style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              backgroundColor: "#FFFFFF",
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <ChevronLeft color="#1A3C34" size={24} />
          </TouchableOpacity>
          <Text style={{ fontSize: 20, fontWeight: "700", color: "#1A3C34" }}>
            Home Club
          </Text>
          <TouchableOpacity
            onPress={() => updateMutation.mutate()}
            disabled={!selectedClub || updateMutation.isPending}
          >
            <Text
              style={{
                fontSize: 16,
                color: selectedClub ? "#1A3C34" : "#8E918B",
                fontWeight: "700",
              }}
            >
              {updateMutation.isPending ? "Saving…" : "Save"}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 20,
          paddingBottom: insets.bottom + 100,
        }}
      >
        {/* Search */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            backgroundColor: "#FFFFFF",
            borderRadius: 12,
            paddingHorizontal: 15,
            paddingVertical: 12,
            borderWidth: 1,
            borderColor: "#E5E7EB",
            marginBottom: 20,
          }}
        >
          <Search color="#8E918B" size={20} />
          <TextInput
            style={{
              flex: 1,
              marginLeft: 10,
              fontSize: 16,
              color: "#1A3C34",
            }}
            placeholder="Search for your club..."
            placeholderTextColor="#8E918B"
            value={searchQuery}
            onChangeText={handleSearchChange}
          />
          {isFetching ? <ActivityIndicator size="small" color="#1A3C34" /> : null}
        </View>

        {/* Member Since */}
        {selectedClub && (
          <View
            style={{
              backgroundColor: "#FFFFFF",
              borderRadius: 12,
              padding: 20,
              borderWidth: 1,
              borderColor: "#E5E7EB",
              marginBottom: 20,
            }}
          >
            <Text style={{ fontSize: 14, color: "#8E918B", marginBottom: 10 }}>
              Member Since (Year)
            </Text>
            <TextInput
              style={{
                fontSize: 16,
                color: "#1A3C34",
                borderBottomWidth: 1,
                borderBottomColor: "#E5E7EB",
                paddingVertical: 8,
              }}
              placeholder="e.g., 2015"
              placeholderTextColor="#8E918B"
              keyboardType="number-pad"
              value={memberSince}
              onChangeText={setMemberSince}
              maxLength={4}
            />
          </View>
        )}

        {/* Club List — one entry per club by hl_club_id */}
        <View style={{ gap: 12 }}>
          {clubs.map((club) => {
            const key = club.hl_club_id || `club-${club.club_id}`;
            const isSelected =
              selectedClub &&
              ((club.hl_club_id && selectedClub.hl_club_id === club.hl_club_id) ||
                selectedClub.club_id === club.club_id);
            const location = [club.city, club.county, club.country]
              .filter(Boolean)
              .join(", ");
            return (
              <TouchableOpacity
                key={key}
                onPress={() => setSelectedClub(club)}
                style={{
                  backgroundColor: "#FFFFFF",
                  borderRadius: 12,
                  padding: 16,
                  borderWidth: 2,
                  borderColor: isSelected ? "#1A3C34" : "#E5E7EB",
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    flex: 1,
                  }}
                >
                  <View
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 22,
                      backgroundColor: isSelected
                        ? "rgba(26, 60, 52, 0.1)"
                        : "#F5F2EA",
                      justifyContent: "center",
                      alignItems: "center",
                    }}
                  >
                    <Award
                      color={isSelected ? "#1A3C34" : "#8E918B"}
                      size={20}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontSize: 15,
                        fontWeight: isSelected ? "700" : "500",
                        color: "#1A3C34",
                      }}
                    >
                      {club.club_name}
                    </Text>
                    {location ? (
                      <Text style={{ fontSize: 12, color: "#8E918B", marginTop: 2 }}>
                        {location}
                      </Text>
                    ) : null}
                  </View>
                </View>
                {isSelected && (
                  <View
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 12,
                      backgroundColor: "#1A3C34",
                      justifyContent: "center",
                      alignItems: "center",
                    }}
                  >
                    <Text style={{ color: "#F5F2EA", fontSize: 14 }}>✓</Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </View>

        {debouncedQ.length < 2 ? (
          <View
            style={{
              padding: 32,
              alignItems: "center",
              backgroundColor: "#FFFFFF",
              borderRadius: 16,
              borderWidth: 1,
              borderColor: "#E5E7EB",
            }}
          >
            <Text style={{ fontSize: 14, color: "#8E918B", textAlign: "center" }}>
              Type at least 2 characters to search for your home club.
            </Text>
          </View>
        ) : !isFetching && clubs.length === 0 ? (
          <View
            style={{
              padding: 40,
              alignItems: "center",
              backgroundColor: "#FFFFFF",
              borderRadius: 16,
              borderWidth: 1,
              borderColor: "#E5E7EB",
            }}
          >
            <Text
              style={{
                fontSize: 16,
                color: "#8E918B",
                textAlign: "center",
              }}
            >
              No clubs found. Try a different search.
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}
