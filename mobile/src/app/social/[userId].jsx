import { invalidateAfter, useRefreshKeysOnFocus } from "@/utils/queryInvalidation";
import { PassportSections } from "@/components/PassportSections";
import { PassportHero } from "@/components/PassportHero";
import { ExpandableAvatar } from "@/components/ExpandableAvatar";
import { sharePassport } from "@/utils/sharePassport";
import { PassportFavourites } from "@/components/PassportFavourites";
/**
 * Public golfer profile
 * Route: /social/:userId
 * Shows profile, stats, recent courses, achievements, mutual friends.
 * Handles all connection states: stranger, pending, friend, following, blocked.
 * Never exposes email or precise location.
 */
import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ChevronLeft,
  MapPin,
  Award,
  UserPlus,
  UserCheck,
  UserMinus,
  Rss,
  MoreHorizontal,
  Star,
  Lock,
  Users,
  Check,
  CheckCircle,
  Trophy,
  Flag,
  Map as MapIcon,
  ChevronRight,
  Share2,
} from "lucide-react-native";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Colors, Spacing, Radius, Shadow, TIGHT_FONT_SCALE } from "@/constants/theme";
import { HomeClubIcon, MemberClubIcon } from "@/components/ClubIcons";
import { UserAvatar } from "@/components/UserAvatar";
import { useOpenUserProfile } from "@/utils/openUserProfile";
import { useAuth } from "@/utils/auth/useAuth";

export default function GolferProfileScreen() {
  useRefreshKeysOnFocus(["social", "passport-inline", "curated-lists", "passport-favourites", "passport-achievements"]);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const openUserProfile = useOpenUserProfile();
  const { userId } = useLocalSearchParams();
  const targetId = parseInt(userId, 10);
  const qc = useQueryClient();

  // ── Fetch profile ─────────────────────────────────────────────────────────
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["social", "profile", targetId],
    queryFn: async () => {
      const r = await fetch(`/api/social/profile/${targetId}`);
      if (!r.ok) throw new Error("Failed to load profile");
      return r.json();
    },
    enabled: !!targetId && !isNaN(targetId),
  });

  const profile = data?.profile ?? null;
  const isSelf = profile?.is_self === true;
  const achievements = data?.achievements ?? [];
  const recentCourses = data?.recentCourses ?? [];
  const passportCounts = data?.passportCounts ?? null;
  const firstName = (profile?.name || "Golfer").split(" ")[0];
  const openConnections = (tab) =>
    router.push({
      pathname: "/passport/connections",
      params: { userId: String(targetId), name: firstName, tab },
    });
  const mutualFriends = data?.mutualFriends ?? [];
  const clubMemberships = data?.clubMemberships ?? [];
  const homeClub = clubMemberships.find((m) => m.membership_type === "home");
  const additionals = clubMemberships
    .filter((m) => m.membership_type === "additional")
    .sort((a, b) => a.display_order - b.display_order);

  const { isAuthenticated } = useAuth();
  const goBackSafe = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace(isAuthenticated ? "/(tabs)/home" : "/");
  }, [router, isAuthenticated]);

  // ── Mutations ─────────────────────────────────────────────────────────────
  const requestMutation = useMutation({
    mutationFn: async (friendId) => {
      const r = await fetch("/api/friends/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ friendId }),
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(json?.error || "Could not send friend request");
      return json;
    },
    onMutate: async () => {
      const key = ["social", "profile", targetId];
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData(key);
      qc.setQueryData(key, (old) =>
        old?.profile
          ? {
              ...old,
              profile: {
                ...old.profile,
                friendship_status: "pending",
                request_initiator_id: -1,
              },
            }
          : old,
      );
      return { prev, key };
    },
    onError: (err, _friendId, ctx) => {
      if (ctx?.prev) qc.setQueryData(ctx.key, ctx.prev);
      invalidateAfter("friendship");
      Alert.alert(
        "Friend Request Failed",
        err?.message || "Could not send friend request. Please try again.",
      );
    },
    onSuccess: () => {
      invalidateAfter("friendship");
    },
  });

  const cancelRequestMutation = useMutation({
    mutationFn: async (friendId) => {
      const r = await fetch("/api/friends/request", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ friendId }),
      });
      if (!r.ok) throw new Error("Could not cancel friend request");
    },
    onMutate: async () => {
      const key = ["social", "profile", targetId];
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData(key);
      qc.setQueryData(key, (old) =>
        old?.profile
          ? {
              ...old,
              profile: {
                ...old.profile,
                friendship_status: null,
                request_initiator_id: null,
              },
            }
          : old,
      );
      return { prev, key };
    },
    onError: (err, _friendId, ctx) => {
      if (ctx?.prev) qc.setQueryData(ctx.key, ctx.prev);
      Alert.alert("Error", err?.message || "Could not cancel request.");
    },
    onSuccess: () =>
      invalidateAfter("friendship", "follow"),
  });

  const removeMutation = useMutation({
    mutationFn: async (friendId) => {
      const r = await fetch("/api/friends/remove", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ friendId }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw new Error(d?.error || "Could not remove friend");
      }
    },
    onError: (err) => {
      Alert.alert("Error", err?.message || "Could not remove friend.");
    },
    onSuccess: () =>
      invalidateAfter("friendship", "follow"),
  });

  const followMutation = useMutation({
    // Send the state we want, so a double tap cannot undo itself.
    mutationFn: async ({ followeeId, following }) => {
      const r = await fetch("/api/social/follow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ followeeId, followeeType: "user", following }),
      });
      if (!r.ok) throw new Error("Failed");
      return r.json();
    },
    onSuccess: () =>
      invalidateAfter("friendship", "follow"),
  });

  const blockMutation = useMutation({
    mutationFn: async (targetUserId) => {
      const r = await fetch("/api/social/block", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUserId }),
      });
      if (!r.ok) throw new Error("Failed");
      return r.json();
    },
    onSuccess: () => {
      invalidateAfter("friendship");
      router.back();
    },
  });

  const reportUserMutation = useMutation({
    mutationFn: async ({ targetUserId, reason }) => {
      const r = await fetch(`/api/social/profile/${targetUserId}/report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(json?.error || "Could not submit report");
      return json;
    },
    onSuccess: (res) => {
      Alert.alert(
        "User Reported",
        res?.duplicate
          ? "You have already reported this profile. Our moderation team is reviewing it."
          : "Thank you. Our moderation team will review this profile.",
      );
    },
    onError: (err) => {
      Alert.alert(
        "Report Failed",
        err?.message || "Could not submit report. Please try again.",
      );
    },
  });

  // ── Action menu ───────────────────────────────────────────────────────────
  const handleMenu = useCallback(() => {
    const submitProfileReport = (reason) =>
      reportUserMutation.mutate({ targetUserId: targetId, reason });
    Alert.alert(profile?.name ?? "Options", undefined, [
      {
        text: "Report User",
        style: "destructive",
        onPress: () =>
          Alert.alert(
            "Report User",
            `Why are you reporting ${profile?.name ?? "this user"}?`,
            [
              {
                text: "Inappropriate profile",
                onPress: () => submitProfileReport("inappropriate"),
              },
              {
                text: "Harassment or abuse",
                onPress: () => submitProfileReport("harassment"),
              },
              {
                text: "Spam or fake account",
                onPress: () => submitProfileReport("spam"),
              },
              {
                text: "Impersonation",
                onPress: () => submitProfileReport("impersonation"),
              },
              { text: "Cancel", style: "cancel" },
            ],
          ),
      },
      {
        text: "Block User",
        style: "destructive",
        onPress: () =>
          Alert.alert(
            "Block User",
            `Block ${profile?.name}? They won't be able to see your profile or contact you.`,
            [
              { text: "Cancel", style: "cancel" },
              {
                text: "Block",
                style: "destructive",
                onPress: () => blockMutation.mutate(targetId),
              },
            ],
          ),
      },
      { text: "Cancel", style: "cancel" },
    ]);
  }, [profile, blockMutation, reportUserMutation, targetId]);

  // ── Loading / error ───────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: Colors.ivory,
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        <ActivityIndicator color={Colors.green} />
      </View>
    );
  }

  if (isError || !profile) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: Colors.ivory,
          justifyContent: "center",
          alignItems: "center",
          padding: 32,
        }}
      >
        <Text
          style={{
            fontSize: 16,
            color: Colors.textPrimary,
            fontWeight: "700",
            textAlign: "center",
          }}
        >
          Profile unavailable
        </Text>
        <Text
          style={{
            fontSize: 13,
            color: Colors.textSecondary,
            marginTop: 8,
            textAlign: "center",
          }}
        >
          This profile may be private or the user may have blocked you.
        </Text>
        <TouchableOpacity
          onPress={goBackSafe}
          style={{
            marginTop: 20,
            backgroundColor: Colors.green,
            paddingHorizontal: 24,
            paddingVertical: 12,
            borderRadius: Radius.pill,
          }}
        >
          <Text
            style={{
              fontSize: 10,
              fontWeight: "700",
              letterSpacing: 1.2,
              color: Colors.ivory,
            }}
          >
            GO BACK
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ── Private profile (non-friend) ─────────────────────────────────────────
  if (profile.private) {
    const privPending = profile.friendship_status === "pending";
    const privOutbound = privPending && profile.request_initiator_id !== targetId;
    const privInbound = privPending && profile.request_initiator_id === targetId;

    return (
      <View style={{ flex: 1, backgroundColor: Colors.ivory }}>
        <ProfileHeader
          onBack={goBackSafe}
          onMenu={!isSelf ? handleMenu : undefined}
        />
        <View
          style={{
            alignItems: "center",
            paddingTop: 60,
            paddingHorizontal: 32,
          }}
        >
          <UserAvatar
            uri={profile.avatar}
            name={profile.name}
            size={80}
            style={{ marginBottom: 14 }}
          />
          <Text
            style={{
              fontSize: 20,
              fontWeight: "300",
              fontStyle: "italic",
              color: Colors.textPrimary,
            }}
          >
            {profile.name}
          </Text>
          <View
            style={{
              marginTop: 12,
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              backgroundColor: Colors.ivoryDeep,
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: Radius.pill,
            }}
          >
            <Lock color={Colors.textMuted} size={13} strokeWidth={1.8} />
            <Text style={{ fontSize: 12, color: Colors.textSecondary }}>
              Private profile
            </Text>
          </View>
          <Text
            style={{
              fontSize: 14,
              color: Colors.textSecondary,
              marginTop: 14,
              textAlign: "center",
              lineHeight: 21,
            }}
          >
            Send a friend request to see {profile.name}'s rounds, reviews and
            achievements.
          </Text>
          {profile.friendship_status !== "accepted" &&
            (privOutbound ? (
              <TouchableOpacity
                onPress={() => cancelRequestMutation.mutate(targetId)}
                disabled={cancelRequestMutation.isPending}
                style={{
                  marginTop: 20,
                  backgroundColor: Colors.white,
                  borderWidth: 1,
                  borderColor: Colors.border,
                  paddingHorizontal: 28,
                  paddingVertical: 13,
                  borderRadius: Radius.pill,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <Check color={Colors.green} size={15} strokeWidth={2.5} />
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: "700",
                    letterSpacing: 1,
                    color: Colors.textSecondary,
                  }}
                >
                  REQUEST SENT
                </Text>
              </TouchableOpacity>
            ) : privInbound ? (
              <TouchableOpacity
                onPress={() => router.push("/friends")}
                style={{
                  marginTop: 20,
                  backgroundColor: Colors.green,
                  paddingHorizontal: 28,
                  paddingVertical: 13,
                  borderRadius: Radius.pill,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <UserPlus color={Colors.ivory} size={15} strokeWidth={2} />
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: "700",
                    letterSpacing: 1,
                    color: Colors.ivory,
                  }}
                >
                  RESPOND TO REQUEST
                </Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPress={() => requestMutation.mutate(targetId)}
                disabled={requestMutation.isPending}
                style={{
                  marginTop: 20,
                  backgroundColor: Colors.green,
                  paddingHorizontal: 28,
                  paddingVertical: 13,
                  borderRadius: Radius.pill,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <UserPlus color={Colors.ivory} size={15} strokeWidth={2} />
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: "700",
                    letterSpacing: 1,
                    color: Colors.ivory,
                  }}
                >
                  ADD FRIEND
                </Text>
              </TouchableOpacity>
            ))}
        </View>
      </View>
    );
  }

  // ── Connection state ──────────────────────────────────────────────────────
  const fs = profile.friendship_status;
  const isFriend = fs === "accepted";
  const isPending = fs === "pending";
  const outbound = isPending && profile.request_initiator_id !== targetId;
  const inbound = isPending && profile.request_initiator_id === targetId;
  const isFollowing = profile.is_following;

  return (
    <View style={{ flex: 1, backgroundColor: Colors.ivory }}>
      <ProfileHeader
        onBack={goBackSafe}
        onMenu={!isSelf ? handleMenu : undefined}
        onShare={() =>
          sharePassport({
            userId: targetId,
            name: profile.name,
            coursesPlayed: profile.courses_played,
            isOwn: isSelf,
          })
        }
      />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 100 }}
      >
        {/* ── Same passport card as your own screen ─────────────────────── */}
        <View style={{ paddingTop: 14, backgroundColor: Colors.ivory }}>
          <PassportHero
            avatar={
              <ExpandableAvatar
                uri={profile.avatar}
                name={profile.name}
                size={66}
                borderWidth={2.25}
                borderColor={Colors.gold}
              />
            }
            name={profile.name}
            homeClubName={homeClub?.club_name || profile.home_club}
            profile={profile}
            played={profile.courses_played}
            rounds={passportCounts?.rounds_count}
            reviews={passportCounts?.reviews_count}
            countries={profile.countries_played}
            listsCompleted={passportCounts?.lists_completed}
            listsTotal={passportCounts?.lists_total}
            badges={achievements.length}
          />
        </View>

        {/* ── Profile card ──────────────────────────────────────────────── */}
        <View
          style={{
            backgroundColor: Colors.white,
            borderTopWidth: 1,
            borderTopColor: Colors.border,
            borderBottomWidth: 1,
            borderBottomColor: Colors.border,
            paddingHorizontal: Spacing.screenH,
            paddingTop: 14,
            paddingBottom: 20,
            alignItems: "center",
          }}
        >          {profile.location && (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                marginTop: 5,
              }}
            >
              <MapPin
                color={Colors.textSecondary}
                size={12}
                strokeWidth={1.8}
              />
              <Text style={{ fontSize: 13, color: Colors.textSecondary }}>
                {profile.location}
              </Text>
            </View>
          )}

          {profile.handicap != null && (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                marginTop: 6,
              }}
            >
              <Text
                style={{
                  fontSize: 10,
                  fontWeight: "700",
                  letterSpacing: 1,
                  color: Colors.textMuted,
                }}
              >
                HCP
              </Text>
              <Text
                style={{ fontSize: 16, fontWeight: "700", color: Colors.green }}
              >
                {profile.handicap}
              </Text>
            </View>
          )}

          {/* ── Club memberships ────────────────────────────────────────── */}
          {(homeClub || additionals.length > 0) && (
            <View style={{ width: "100%", marginTop: 12, gap: 7 }}>
              {homeClub && (
                <TouchableOpacity
                  onPress={() =>
                    homeClub.course_id &&
                    router.push(`/course/${homeClub.course_id}`)
                  }
                  activeOpacity={homeClub.course_id ? 0.75 : 1}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 9,
                    paddingHorizontal: 14,
                    paddingVertical: 9,
                    borderRadius: Radius.md,
                    borderWidth: 1,
                    borderColor: Colors.greenBorder,
                    backgroundColor: Colors.greenLight,
                  }}
                >
                  <HomeClubIcon size={17} color={Colors.green} />
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontSize: 13,
                        fontWeight: "700",
                        color: Colors.green,
                      }}
                      numberOfLines={2}
                    >
                      {homeClub.club_name}
                    </Text>
                    <Text
                      style={{
                        fontSize: 10,
                        color: Colors.textSecondary,
                        marginTop: 1,
                      }}
                    >
                      Home Club
                      {homeClub.joined_year
                        ? ` · since ${homeClub.joined_year}`
                        : ""}
                    </Text>
                  </View>
                  {homeClub.verified_status && (
                    <CheckCircle
                      size={12}
                      color={Colors.green}
                      strokeWidth={2}
                    />
                  )}
                </TouchableOpacity>
              )}
              {additionals.map((m) => (
                <TouchableOpacity
                  key={m.id}
                  onPress={() =>
                    m.course_id && router.push(`/course/${m.course_id}`)
                  }
                  activeOpacity={m.course_id ? 0.75 : 1}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 9,
                    paddingHorizontal: 14,
                    paddingVertical: 9,
                    borderRadius: Radius.md,
                    borderWidth: 1,
                    borderColor: Colors.border,
                    backgroundColor: Colors.white,
                  }}
                >
                  <MemberClubIcon size={17} color={Colors.textSecondary} />
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontSize: 13,
                        fontWeight: "600",
                        color: Colors.textPrimary,
                      }}
                      numberOfLines={2}
                    >
                      {m.club_name}
                    </Text>
                    <Text
                      style={{
                        fontSize: 10,
                        color: Colors.textMuted,
                        marginTop: 1,
                      }}
                    >
                      Member Club
                      {m.joined_year ? ` · since ${m.joined_year}` : ""}
                    </Text>
                  </View>
                  {m.verified_status && (
                    <CheckCircle
                      size={12}
                      color={Colors.green}
                      strokeWidth={2}
                    />
                  )}
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* Fall back to legacy home_club field if no structured memberships */}
          {!homeClub && !additionals.length && profile.home_club && (
            <View
              style={{
                marginTop: 10,
                paddingHorizontal: 14,
                paddingVertical: 7,
                borderRadius: Radius.pill,
                borderWidth: 1,
                borderColor: Colors.greenBorder,
                backgroundColor: Colors.greenLight,
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
              }}
            >
              <HomeClubIcon size={14} color={Colors.green} />
              <Text
                style={{ fontSize: 12, fontWeight: "700", color: Colors.green }}
              >
                {profile.home_club}
              </Text>
              {profile.member_since && (
                <Text style={{ fontSize: 11, color: Colors.textSecondary }}>
                  · {profile.member_since}
                </Text>
              )}
            </View>
          )}

          {profile.bio && (
            <Text
              style={{
                fontSize: 14,
                color: Colors.textSecondary,
                textAlign: "center",
                marginTop: 12,
                lineHeight: 21,
                paddingHorizontal: 16,
              }}
            >
              {profile.bio}
            </Text>
          )}

          {/* Stats row — courses and countries are on the card above */}
          {profile.follower_count != null && (
            <View
              style={{
                flexDirection: "row",
                width: "100%",
                // The divider only makes sense when something sits above it.
                ...((profile.location ||
                  profile.handicap != null ||
                  homeClub ||
                  additionals.length > 0 ||
                  profile.home_club ||
                  profile.bio) && {
                  marginTop: 18,
                  borderTopWidth: 1,
                  borderTopColor: Colors.divider,
                  paddingTop: 16,
                }),
              }}
            >
              <StatPill
                label="FRIENDS"
                value={profile.friend_count ?? 0}
                onPress={() => openConnections("friends")}
              />
              <StatPill
                label="FOLLOWERS"
                value={profile.follower_count ?? 0}
                onPress={() => openConnections("follows")}
              />
            </View>
          )}

          {/* Connection actions */}
          {!isSelf && (
            <View
              style={{
                flexDirection: "row",
                gap: 8,
                marginTop: 16,
                width: "100%",
              }}
            >
              {/* Friend button */}
              {isFriend ? (
                <TouchableOpacity
                  onPress={() =>
                    Alert.alert(
                      "Remove Friend",
                      `Remove ${profile.name} from your friends?`,
                      [
                        { text: "Cancel", style: "cancel" },
                        {
                          text: "Remove",
                          style: "destructive",
                          onPress: () => removeMutation.mutate(targetId),
                        },
                      ],
                    )
                  }
                  style={{
                    flex: 1,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 7,
                    backgroundColor: Colors.greenLight,
                    borderRadius: Radius.sm,
                    paddingVertical: 12,
                    borderWidth: 1,
                    borderColor: Colors.greenBorder,
                  }}
                >
                  <UserCheck color={Colors.green} size={15} strokeWidth={2} />
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: "700",
                      color: Colors.green,
                      letterSpacing: 0.5,
                    }}
                  >
                    FRIENDS
                  </Text>
                </TouchableOpacity>
              ) : outbound ? (
                <TouchableOpacity
                  onPress={() => cancelRequestMutation.mutate(targetId)}
                  disabled={
                    cancelRequestMutation.isPending || requestMutation.isPending
                  }
                  style={{
                    flex: 1,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 7,
                    backgroundColor: Colors.ivoryDeep,
                    borderRadius: Radius.sm,
                    paddingVertical: 12,
                    borderWidth: 1,
                    borderColor: Colors.border,
                  }}
                >
                  <CheckCircle color={Colors.green} size={15} strokeWidth={2} />
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: "700",
                      color: Colors.textSecondary,
                      letterSpacing: 0.5,
                    }}
                  >
                    REQUEST SENT
                  </Text>
                </TouchableOpacity>
              ) : inbound ? (
                <TouchableOpacity
                  onPress={() => router.push("/friends")}
                  style={{
                    flex: 1,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 7,
                    backgroundColor: Colors.green,
                    borderRadius: Radius.sm,
                    paddingVertical: 12,
                  }}
                >
                  <UserPlus color={Colors.ivory} size={15} strokeWidth={2} />
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: "700",
                      color: Colors.ivory,
                      letterSpacing: 0.5,
                    }}
                  >
                    RESPOND TO REQUEST
                  </Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  onPress={() => requestMutation.mutate(targetId)}
                  disabled={requestMutation.isPending}
                  style={{
                    flex: 1,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 7,
                    backgroundColor: Colors.green,
                    borderRadius: Radius.sm,
                    paddingVertical: 12,
                  }}
                >
                  <UserPlus color={Colors.ivory} size={15} strokeWidth={2} />
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: "700",
                      color: Colors.ivory,
                      letterSpacing: 0.5,
                    }}
                  >
                    ADD FRIEND
                  </Text>
                </TouchableOpacity>
              )}

              {/* Follow / unfollow */}
              <TouchableOpacity
                onPress={() =>
                  followMutation.mutate({
                    followeeId: targetId,
                    following: !isFollowing,
                  })
                }
                disabled={followMutation.isPending}
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 12,
                  borderRadius: Radius.sm,
                  borderWidth: 1,
                  borderColor: isFollowing ? Colors.green : Colors.border,
                  backgroundColor: isFollowing
                    ? Colors.greenLight
                    : "transparent",
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <Rss
                  color={isFollowing ? Colors.green : Colors.textSecondary}
                  size={14}
                  strokeWidth={1.8}
                />
                <Text
                  style={{
                    fontSize: 10,
                    fontWeight: "700",
                    letterSpacing: 0.5,
                    color: isFollowing ? Colors.green : Colors.textSecondary,
                  }}
                >
                  {isFollowing ? "FOLLOWING" : "FOLLOW"}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* ── Mutual friends ───────────────────────────────────────────────── */}
        {mutualFriends.length > 0 && !isSelf && (
          <Section label={`MUTUAL FRIENDS (${profile.mutual_friends_count})`}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ flexGrow: 0 }}
            >
              <View
                style={{
                  flexDirection: "row",
                  gap: 12,
                  paddingHorizontal: Spacing.screenH,
                  paddingVertical: 4,
                }}
              >
                {mutualFriends.map((mf) => (
                  <TouchableOpacity
                    key={mf.id}
                    onPress={() => openUserProfile(mf.id)}
                    style={{ alignItems: "center", width: 60 }}
                  >
                    <UserAvatar
                      uri={mf.avatar}
                      name={mf.name}
                      size={48}
                      style={{ marginBottom: 5 }}
                    />
                    <Text
                      style={{
                        fontSize: 10,
                        color: Colors.textSecondary,
                        textAlign: "center",
                      }}
                      numberOfLines={2}
                    >
                      {(mf.name || "").split(" ")[0]}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>
          </Section>
        )}

        {/* ── Recently played (#24): Course · Club · Location · Country ──── */}
        {recentCourses.length > 0 && (
          <Section label="RECENTLY PLAYED">
            <View
              style={{
                marginHorizontal: Spacing.screenH,
                backgroundColor: Colors.white,
                borderRadius: Radius.md,
                borderWidth: 1,
                borderColor: Colors.border,
                overflow: "hidden",
                ...Shadow.card,
              }}
            >
              {recentCourses.map((c, i) => (
                <RecentCourseRow
                  key={c.id}
                  course={c}
                  last={i === recentCourses.length - 1}
                  onPress={() => router.push(`/course/${c.id}`)}
                />
              ))}
            </View>
          </Section>
        )}

        {/* ── Golf map (#7) ───────────────────────────────────────────────── */}
        {passportCounts && (
          <View style={{ paddingHorizontal: Spacing.screenH, marginTop: 20 }}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`Open ${firstName}'s golf map`}
              onPress={() =>
                router.push({
                  pathname: "/(tabs)/explore",
                  params: {
                    view: "MAP",
                    filter: "MINE",
                    userId: String(targetId),
                    userName: firstName,
                    open: String(Date.now()),
                  },
                })
              }
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                backgroundColor: Colors.white,
                borderRadius: Radius.md,
                borderWidth: 1,
                borderColor: Colors.border,
                padding: 14,
                ...Shadow.card,
              }}
            >
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 18,
                  backgroundColor: Colors.greenLight,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <MapIcon color={Colors.green} size={17} strokeWidth={1.8} />
              </View>
              <View style={{ flex: 1 }}>
                <Text
                  numberOfLines={2}
                  style={{ fontSize: 14, fontWeight: "700", color: Colors.textPrimary }}
                >
                  {firstName}'s Golf Map
                </Text>
                <Text
                  numberOfLines={2}
                  style={{ fontSize: 12, color: Colors.textSecondary, marginTop: 2 }}
                >
                  Played and saved courses on the map
                </Text>
              </View>
              <ChevronRight color={Colors.textMuted} size={18} strokeWidth={1.8} />
            </TouchableOpacity>
          </View>
        )}

        <PassportFavourites userId={targetId} marginTop={22} />

        {/* ── Passport categories — same layout as your own (#2/#6/#20/#27) ── */}
        {passportCounts && (
          <Section label="PASSPORT">
            <View style={{ paddingHorizontal: Spacing.screenH }}>
              <PassportSections
                userId={targetId}
                isOwn={isSelf}
                tabs={[
                  { key: "played", label: "Played Courses", count: passportCounts.played_count, kind: "played" },
                  { key: "wishlist", label: "Wish List", count: passportCounts.wishlist_count, kind: "wishlist" },
                  { key: "rounds", label: "Rounds", count: passportCounts.rounds_count, kind: "rounds" },
                  { key: "reviews", label: "Reviews", count: passportCounts.reviews_count, kind: "reviews" },
                  {
                    key: "achievements",
                    label: "Achievements",
                    count: achievements.length,
                    route: { pathname: "/passport/achievements", params: { userId: String(targetId) } },
                  },
                  {
                    key: "lists",
                    label: "Lists",
                    count: passportCounts.lists_total
                      ? `${passportCounts.lists_completed || 0}/${passportCounts.lists_total}`
                      : passportCounts.lists_completed,
                    route: { pathname: "/lists", params: { userId: String(targetId), name: firstName } },
                  },
                  {
                    key: "connections",
                    // The connections screen has FRIENDS / REQUESTS / FOLLOWS
                    // tabs — the chip must count all three relationship kinds,
                    // not just accepted friendships (otherwise a golfer with
                    // followers but no friends looked connection-less).
                    label: "Friends & Follows",
                    count:
                      (profile.friend_count ?? 0) +
                      (profile.follower_count ?? 0) +
                      (profile.following_count ?? 0),
                    route: { pathname: "/passport/connections", params: { userId: String(targetId), name: firstName } },
                  },
                ]}
              />
            </View>
          </Section>
        )}

        {/* Empty state when no activity */}
        {recentCourses.length === 0 &&
          achievements.length === 0 &&
          mutualFriends.length === 0 && (
            <View
              style={{
                alignItems: "center",
                paddingTop: 40,
                paddingHorizontal: 32,
              }}
            >
              <Text
                style={{
                  fontSize: 13,
                  color: Colors.textMuted,
                  textAlign: "center",
                }}
              >
                {profile.name}'s activity will appear here once visible.
              </Text>
            </View>
          )}
      </ScrollView>
    </View>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────
function MetaLine({ label, value }) {
  const { fontScale } = useWindowDimensions();
  if (!value) return null;
  return (
    <View style={{ flexDirection: "row", marginTop: 2 }}>
      <Text style={{ width: 68 * Math.min(Math.max(fontScale, 1), 1.8), fontSize: 11, color: Colors.textMuted, fontWeight: "600" }}>
        {label}
      </Text>
      <Text numberOfLines={2} style={{ flex: 1, fontSize: 12, color: Colors.textSecondary }}>
        {value}
      </Text>
    </View>
  );
}

/** Recently played (#24): Course, Club, Location (city/town), Country. */
function RecentCourseRow({ course: c, last, onPress }) {
  const club = c.club_name && c.club_name.trim() ? c.club_name.trim() : null;
  return (
    <TouchableOpacity
      accessibilityRole="button"
      onPress={onPress}
      style={{
        paddingHorizontal: 14,
        paddingVertical: 12,
        flexDirection: "row",
        alignItems: "center",
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: Colors.border,
      }}
    >
      <View style={{ flex: 1 }}>
        <MetaLine label="Course" value={c.name} />
        <MetaLine label="Club" value={club} />
        <MetaLine label="Location" value={c.city || c.county} />
        <MetaLine label="Country" value={c.country} />
      </View>
      <ChevronRight color={Colors.textMuted} size={16} strokeWidth={1.8} />
    </TouchableOpacity>
  );
}

function ProfileHeader({ onBack, onMenu, onShare }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        paddingTop: insets.top + 10,
        paddingHorizontal: Spacing.screenH,
        paddingBottom: 12,
        backgroundColor: Colors.white,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
      }}
    >
      <TouchableOpacity
        onPress={onBack}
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
          fontSize: 12,
          fontWeight: "700",
          letterSpacing: 1.5,
          color: Colors.textSecondary,
        }}
      >
        PROFILE
      </Text>
      <View style={{ flexDirection: "row", alignItems: "center", minWidth: 36, justifyContent: "flex-end" }}>
        {onShare ? (
          <TouchableOpacity
            onPress={onShare}
            accessibilityRole="button"
            accessibilityLabel="Share passport"
            style={{ padding: 6 }}
          >
            <Share2 color={Colors.textSecondary} size={19} strokeWidth={1.8} />
          </TouchableOpacity>
        ) : null}
        {onMenu ? (
          <TouchableOpacity
            onPress={onMenu}
            accessibilityRole="button"
            accessibilityLabel="More options"
            style={{ padding: 6 }}
          >
            <MoreHorizontal
              color={Colors.textSecondary}
              size={20}
              strokeWidth={1.8}
            />
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

function StatPill({ label, value, onPress }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${value} ${label.toLowerCase()}`}
      style={{ flex: 1, alignItems: "center" }}
    >
      <Text
        style={{ fontSize: 20, fontWeight: "700", color: Colors.textPrimary }}
      >
        {value}
      </Text>
      <Text
        // One line, shrunk to fit: a word must never split across lines.
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={TIGHT_FONT_SCALE}
        style={{
          fontSize: 8,
          fontWeight: "700",
          letterSpacing: 1,
          color: Colors.textMuted,
          marginTop: 2,
        }}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
}

function Section({ label, children }) {
  return (
    <View style={{ marginTop: 22 }}>
      <Text
        style={{
          fontSize: 9,
          fontWeight: "700",
          letterSpacing: 1.5,
          color: Colors.textSecondary,
          paddingHorizontal: Spacing.screenH,
          marginBottom: 12,
        }}
      >
        {label}
      </Text>
      {children}
    </View>
  );
}
