import { todayDateString } from "@/utils/calendarDate";
import { DateField } from "@/components/DateField";
import { invalidateAfter } from "@/utils/queryInvalidation";
import React, { useState, useCallback, useEffect, useRef } from "react";
import { ACTIVITY_ACTIONS } from "@/constants/courseConstants";
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { X, Star, Camera, ImageIcon, CheckCircle, Users } from "lucide-react-native";
import { useMutation, useQueryClient, useQuery } from "@tanstack/react-query";
import * as ImagePickerLib from "expo-image-picker";
import { Image } from "expo-image";
import { StatusBar } from "expo-status-bar";
import { Colors, Spacing, Radius, Shadow } from "@/constants/theme";
import useUpload from "@/utils/useUpload";

import Slider from "@react-native-community/slider";
import {
  COURSE_CATEGORIES,
  LIST_CATEGORIES,
  FEE_BANDS,
} from "@/utils/reviewCriteria";
const MAX_PHOTOS = 3;
const TERMS_VERSION = "1.0";
const TERMS_TEXT =
  "I confirm that I took these photos or have permission to upload them, and I grant " +
  "Heathland Links permission to display them within the app and related promotional " +
  "services under the platform terms.";

export default function MarkPlayedScreen() {
  const {
    courseId,
    courseName,
    mode: initialMode,
    activityId,
    listId,
    editList,
  } = useLocalSearchParams();
  const [mode, setMode] = useState(
    initialMode === "review" || listId ? "review" : "round",
  );
  const isList = !!listId;
  const isEdit = !!activityId;
  // A completed list's review stays editable (#9); saving upserts it.
  const isListEdit = isList && editList === "1";
  const categories = isList ? LIST_CATEGORIES : COURSE_CATEGORIES;
  const { data: courseStatus, isLoading: checkingEligibility, isError: eligibilityError } = useQuery({
    queryKey: ["course", courseId],
    enabled: !isList && !isEdit && !!courseId,
    queryFn: async () => {
      const response = await fetch(`/api/courses/${courseId}`);
      if (!response.ok) throw Error("Unable to check review eligibility");
      return response.json();
    },
    staleTime: 0,
  });
  const hasReviewed = courseStatus?.userStatus?.hasReviewed === true;
  const canReview = courseStatus?.userStatus?.canReview === true;
  // Client rule: the first review OR the first round creates the played course,
  // and rounds stay available during the 30-day review cooldown. Only a new
  // review is gated (the server enforces the same rule).
  useEffect(() => {
    if (!isEdit && !isList && courseStatus && !canReview) setMode("round");
  }, [courseStatus, canReview, isEdit, isList]);
  const [scores, setScores] = useState(
    Object.fromEntries(categories.map((c) => [c.key, 5])),
  );
  const [feeBand, setFeeBand] = useState("");
  const requestId = useRef(
    `activity-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  const endpoint = isList
    ? `/api/lists/${listId}/reviews`
    : `/api/activity/${mode === "review" ? "reviews" : "rounds"}${isEdit ? `/${activityId}` : ""}`;
  const {
    data: existing,
    isLoading: loadingExisting,
    isError: existingError,
  } = useQuery({
    queryKey: ["activity-edit", mode, activityId, isListEdit ? listId : null],
    enabled: isEdit || isListEdit,
    queryFn: async () => {
      const r = await fetch(isListEdit ? `/api/lists/${listId}` : endpoint);
      const data = await r.json();
      if (!r.ok) throw Error(data.error || "Unable to load activity");
      if (isListEdit) {
        if (!data.myReview) throw Error("Your list review was not found");
        return data.myReview;
      }
      return data.review || data.round || data;
    },
  });
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();

  const [rating, setRating] = useState(0);
  const [reviewText, setReviewText] = useState("");
  const [datePlayed, setDatePlayed] = useState(() => todayDateString());

  // Photo upload state
  const [selectedPhotos, setSelectedPhotos] = useState([]); // [{uri, caption}]
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [photoError, setPhotoError] = useState(null);
  const [upload, { loading: uploading }] = useUpload();

  // Addition A (Dec 28) — Tag friends OR any public golfer with Friends / All tabs + search
  const [taggedPartners, setTaggedPartners] = useState([]); // [{ id, name }]
  const [tagTab, setTagTab] = useState("friends"); // "friends" | "all"
  const [friendFilter, setFriendFilter] = useState("");
  const [tagVisibleCount, setTagVisibleCount] = useState(10);
  useEffect(() => {
    setTagVisibleCount(10);
  }, [tagTab, friendFilter]);
  const taggedFriendIds = taggedPartners.map((p) => p.id);
  const tagFetchLimit = Math.min(200, Math.max(50, tagVisibleCount + 20));
  const { data: taggableData, isFetching: loadingTaggable } = useQuery({
    queryKey: ["round-taggable", tagTab, friendFilter.trim(), tagFetchLimit],
    enabled: !isList && !isEdit && mode === "round",
    queryFn: async () => {
      const qs = new URLSearchParams({
        tab: tagTab,
        limit: String(tagFetchLimit),
      });
      if (friendFilter.trim()) qs.set("q", friendFilter.trim());
      const r = await fetch(`/api/activity/rounds/taggable?${qs.toString()}`);
      if (!r.ok) return { users: [], total: 0 };
      return r.json();
    },
  });
  const taggableUsers = taggableData?.users ?? [];
  const taggableTotal = taggableData?.total ?? taggableUsers.length;
  const shownTaggableUsers = taggableUsers.slice(0, tagVisibleCount);
  const remainingTaggable = Math.max(0, taggableTotal - shownTaggableUsers.length);
  const toggleTaggedFriend = useCallback((userObj) => {
    setTaggedPartners((prev) => {
      const exists = prev.some((p) => p.id === userObj.id);
      if (exists) return prev.filter((p) => p.id !== userObj.id);
      if (prev.length >= 10) return prev;
      return [...prev, { id: userObj.id, name: userObj.name || "Golfer" }];
    });
  }, []);

  useEffect(() => {
    if (!existing) return;
    setRating(Number(existing.rating) || 0);
    setReviewText(existing.review_text ?? existing.comments ?? "");
    if (existing.date_played)
      setDatePlayed(String(existing.date_played).slice(0, 10));
    if (existing.scores) setScores(existing.scores);
    setFeeBand(existing.fee_band || "");
    setSelectedPhotos(
      (existing.photos || []).map((url) => ({
        uri: typeof url === "string" ? url : url.image_url,
        remote: true,
      })),
    );
    setTermsAccepted(true);
  }, [existing]);

  const pickPhotos = useCallback(async () => {
    const { status } =
      await ImagePickerLib.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      Alert.alert(
        "Permission required",
        "Allow photo library access in Settings.",
      );
      return;
    }
    const result = await ImagePickerLib.launchImageLibraryAsync({
      mediaTypes: ImagePickerLib.MediaTypeOptions.Images,
      allowsMultipleSelection: true,
      quality: 0.8,
      exif: false,
      selectionLimit: MAX_PHOTOS - selectedPhotos.length,
      preferredAssetRepresentationMode:
        ImagePickerLib.UIImagePickerPreferredAssetRepresentationMode
          ?.Compatible ?? "compatible",
    });
    if (!result.canceled) {
      setSelectedPhotos((p) =>
        [
          ...p,
          ...result.assets.map((a) => ({ uri: a.uri, caption: "" })),
        ].slice(0, MAX_PHOTOS),
      );
    }
  }, [selectedPhotos.length]);

  const removePhoto = (i) =>
    setSelectedPhotos((p) => p.filter((_, j) => j !== i));

  const mutation = useMutation({
    mutationFn: async () => {
      setPhotoError(null);

      if (isEdit && !existing)
        throw Error("Wait for the saved activity to load");
      const photos = [];
      for (const p of selectedPhotos) {
        if (p.remote) {
          photos.push(p.uri);
          continue;
        }
        if (!p.uploadedUrl) {
          const r = await upload({ reactNativeAsset: { uri: p.uri } });
          if (r.error || !r.url) throw Error(r.error || "Photo upload failed");
          p.uploadedUrl = r.url;
        }
        photos.push(p.uploadedUrl);
      }
      const response = await fetch(endpoint, {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId,
          datePlayed,
          reviewText,
          photos,
          termsAccepted,
          scores:
            mode === "review" && !(isEdit && existing?.scores == null)
              ? scores
              : undefined,
          rating,
          feeBand,
          taggedFriendIds:
            mode === "round" && !isList && !isEdit && taggedFriendIds.length > 0
              ? taggedFriendIds
              : undefined,
          requestId: requestId.current,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Unable to save activity");
      return result;
    },
    onSuccess: (result) => {
      invalidateAfter("activity", "notifications", ...(isList ? ["listReview"] : []));
      // #9 (Part 2) — if this save completed the final unplayed course of a
      // curated list, prompt the golfer to write the list-level review right
      // away ("Do it now") or dismiss ("Do it later").
      const completed = Array.isArray(result?.round?.completedLists)
        ? result.round.completedLists
        : Array.isArray(result?.review?.completedLists)
          ? result.review.completedLists
          : Array.isArray(result?.completedLists)
            ? result.completedLists
            : [];
      const [firstList] = completed;
      if (firstList?.id) {
        Alert.alert(
          "List completed!",
          `You've finished every course in "${firstList.title}". Would you like to write your review of the list now?`,
          [
            {
              text: "Do it later",
              style: "cancel",
              onPress: () => router.back(),
            },
            {
              text: "Do it now",
              onPress: () =>
                router.replace({
                  pathname: "/activity/mark-played",
                  params: {
                    listId: String(firstList.id),
                    courseName: firstList.title,
                    mode: "review",
                  },
                }),
            },
          ],
        );
        return;
      }
      Alert.alert(
        isEdit || isListEdit
          ? "Changes saved"
          : mode === "review"
            ? "Review saved"
            : "Round recorded",
        `${courseName || "Your activity"} has been saved.`,
        [{ text: "Done", onPress: () => router.back() }],
      );
    },
    onError: (err) => {
      setPhotoError(err.message || "Something went wrong. Please try again.");
    },
  });

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: Colors.ivory }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <StatusBar style="dark" />
      <View style={{ flex: 1, paddingTop: insets.top }}>
        {/* Header */}
        <View
          style={{
            paddingHorizontal: Spacing.screenH,
            paddingVertical: 16,
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
            borderBottomWidth: 1,
            borderBottomColor: Colors.border,
          }}
        >
          <Text
            style={{
              fontSize: 10,
              fontWeight: "700",
              letterSpacing: 2,
              color: Colors.textSecondary,
            }}
          >
            {isEdit
              ? "EDIT ACTIVITY"
              : isListEdit
                ? "EDIT LIST REVIEW"
                : isList
                ? "REVIEW LIST"
                : "RECORD ACTIVITY"}
          </Text>
          <TouchableOpacity onPress={() => router.back()}>
            <X color={Colors.textSecondary} size={20} strokeWidth={1.8} />
          </TouchableOpacity>
        </View>

        <ScrollView
          contentContainerStyle={{
            padding: Spacing.screenH + 8,
            paddingBottom: insets.bottom + 40,
          }}
        >
          {/* Course name */}
          <Text
            style={{
              fontSize: 24,
              fontWeight: "300",
              fontStyle: "italic",
              color: Colors.textPrimary,
              marginBottom: 6,
              marginTop: 8,
            }}
          >
            {courseName}
          </Text>
          <Text
            style={{
              fontSize: 13,
              color: Colors.textSecondary,
              marginBottom: 30,
            }}
          >
            {isList
              ? "Review the experience of completing this list."
              : "Record a round or share a course review in your Passport."}
          </Text>

          {!isEdit && !isList && (checkingEligibility || eligibilityError) && (
            <Text style={{ color: Colors.textSecondary, marginBottom: 16 }}>
              {eligibilityError ? "Unable to check eligibility. Reopen this course and try again." : "Checking review eligibility…"}
            </Text>
          )}
          {!isEdit && !isList && courseStatus && !canReview && hasReviewed && (
            <Text style={{ color: Colors.textSecondary, marginBottom: 16 }}>
              You reviewed this course in the last 30 days. You can record another round now and review it again after the 30 days.
            </Text>
          )}
          {!isEdit && !isList && courseStatus && canReview && (
            <View style={{ flexDirection: "row", gap: 10, marginBottom: 24 }}>
              {ACTIVITY_ACTIONS.map(({ mode: value, label }) => (
                <TouchableOpacity
                  key={value}
                  onPress={() => setMode(value)}
                  style={{
                    flex: 1,
                    padding: 14,
                    borderRadius: Radius.sm,
                    backgroundColor:
                      mode === value ? Colors.green : Colors.white,
                  }}
                >
                  <Text
                    style={{
                      textAlign: "center",
                      color: mode === value ? Colors.ivory : Colors.green,
                    }}
                  >
                    {label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
          {(isEdit || isListEdit) && loadingExisting && (
            <ActivityIndicator color={Colors.green} />
          )}
          {existingError && (
            <Text style={{ color: Colors.error }}>
              Unable to load this activity. Please reopen it.
            </Text>
          )}
          {mode === "review" && !(isEdit && existing?.scores == null) && (
            <>
              {categories.map((category) => (
                <View key={category.key} style={{ marginBottom: 22 }}>
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: "600",
                      color: Colors.textPrimary,
                    }}
                  >
                    {category.title}
                  </Text>
                  {!!category.caption && (
                    <Text
                      style={{
                        fontSize: 12,
                        lineHeight: 18,
                        color: Colors.textSecondary,
                        marginTop: 5,
                      }}
                    >
                      {category.caption}
                    </Text>
                  )}
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <Slider
                      style={{ flex: 1, height: 44 }}
                      minimumValue={1}
                      maximumValue={10}
                      step={1}
                      value={scores[category.key]}
                      onValueChange={(v) =>
                        setScores((p) => ({ ...p, [category.key]: v }))
                      }
                      minimumTrackTintColor={Colors.green}
                      thumbTintColor={Colors.green}
                      accessibilityLabel={category.title}
                      accessibilityValue={{
                        min: 1,
                        max: 10,
                        now: scores[category.key],
                      }}
                    />
                    <Text style={{ color: Colors.green, minWidth: 38 }}>
                      {scores[category.key]}/10
                    </Text>
                  </View>
                </View>
              ))}
              <Text style={{ color: Colors.green, marginBottom: 20 }}>
                Overall score:{" "}
                {(
                  Object.values(scores).reduce((a, b) => a + b, 0) / 10
                ).toFixed(1)}{" "}
                / 5
              </Text>
              {!isList && (
                <View style={{ marginBottom: 24 }}>
                  <Text style={{ color: Colors.textPrimary, marginBottom: 12 }}>
                    Full advertised green fee
                  </Text>
                  <View
                    style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
                  >
                    {FEE_BANDS.map((band) => (
                      <TouchableOpacity
                        key={band}
                        onPress={() => setFeeBand(band)}
                        style={{
                          padding: 12,
                          borderRadius: Radius.sm,
                          backgroundColor:
                            feeBand === band ? Colors.green : Colors.white,
                        }}
                      >
                        <Text
                          style={{
                            color:
                              feeBand === band
                                ? Colors.ivory
                                : Colors.textPrimary,
                          }}
                        >
                          {band}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}
            </>
          )}
          {isEdit && existing?.scores == null && mode === "review" && (
            <Text style={{ color: Colors.textSecondary, marginBottom: 20 }}>
              Original rating: {rating}/5
            </Text>
          )}
          {!isList && (
            <>
              {/* Date Played */}
              <Text
                style={{
                  fontSize: 9,
                  fontWeight: "700",
                  letterSpacing: 1.5,
                  color: Colors.textSecondary,
                  marginBottom: 10,
                }}
              >
                DATE PLAYED
              </Text>
              <DateField value={datePlayed} onChange={setDatePlayed} />
            </>
          )}
          {/* Review */}
          <Text
            style={{
              fontSize: 9,
              fontWeight: "700",
              letterSpacing: 1.5,
              color: Colors.textSecondary,
              marginBottom: 10,
            }}
          >
            {mode === "round" ? "ROUND COMMENTS" : "PERSONAL REVIEW"}
          </Text>
          <TextInput
            style={{
              backgroundColor: Colors.white,
              padding: 14,
              borderRadius: Radius.md,
              borderWidth: 1,
              borderColor: Colors.border,
              color: Colors.textPrimary,
              minHeight: 110,
              textAlignVertical: "top",
              fontSize: 14,
              marginBottom: 28,
              lineHeight: 21,
            }}
            multiline
            numberOfLines={4}
            placeholder="How were the conditions? Any standout holes or moments?"
            placeholderTextColor={Colors.textMuted}
            value={reviewText}
            onChangeText={setReviewText}
          />

          {/* Tag friends played with (Addition A — new rounds only) */}
          {mode === "round" && !isList && !isEdit && (
            <View style={{ marginBottom: 26 }}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 8,
                }}
              >
                <Text
                  style={{
                    fontSize: 9,
                    fontWeight: "700",
                    letterSpacing: 1.5,
                    color: Colors.textSecondary,
                  }}
                >
                  PLAYED WITH (OPTIONAL)
                </Text>
                {taggedFriendIds.length > 0 && (
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: "600",
                      color: Colors.green,
                    }}
                  >
                    {taggedFriendIds.length} tagged
                  </Text>
                )}
              </View>
              <Text
                style={{
                  fontSize: 12,
                  color: Colors.textSecondary,
                  marginBottom: 12,
                  lineHeight: 18,
                }}
              >
                Tag friends or public golfers you played this round with. They will get a notification and can accept to show it on their passport and feed.
              </Text>

              {/* Friends / All segmented tabs */}
              <View
                style={{
                  flexDirection: "row",
                  backgroundColor: Colors.ivoryDeep,
                  borderRadius: Radius.pill,
                  padding: 3,
                  marginBottom: 10,
                }}
              >
                {[
                  { key: "friends", label: "Friends" },
                  { key: "all", label: "All Golfers" },
                ].map((t) => {
                  const active = tagTab === t.key;
                  return (
                    <TouchableOpacity
                      key={t.key}
                      onPress={() => setTagTab(t.key)}
                      style={{
                        flex: 1,
                        paddingVertical: 7,
                        borderRadius: Radius.pill,
                        alignItems: "center",
                        backgroundColor: active ? Colors.green : "transparent",
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: "700",
                          color: active ? Colors.ivory : Colors.textSecondary,
                        }}
                      >
                        {t.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Selected partner chips (persist across tab & search changes) */}
              {taggedPartners.length > 0 && (
                <View
                  style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    gap: 6,
                    marginBottom: 10,
                  }}
                >
                  {taggedPartners.map((p) => (
                    <TouchableOpacity
                      key={`sel-${p.id}`}
                      onPress={() => toggleTaggedFriend(p)}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 5,
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: Radius.pill,
                        backgroundColor: Colors.green,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: "600",
                          color: Colors.ivory,
                        }}
                      >
                        ✓ {p.name}
                      </Text>
                      <X size={11} color={Colors.ivory} strokeWidth={2.5} />
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {/* Search input */}
              <TextInput
                style={{
                  backgroundColor: Colors.white,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  borderRadius: Radius.sm,
                  borderWidth: 1,
                  borderColor: Colors.border,
                  color: Colors.textPrimary,
                  fontSize: 13,
                  marginBottom: 10,
                }}
                placeholder={
                  tagTab === "friends"
                    ? "Search your friends…"
                    : "Search public golfers by name…"
                }
                placeholderTextColor={Colors.textMuted}
                value={friendFilter}
                onChangeText={setFriendFilter}
              />

              {loadingTaggable && taggableUsers.length === 0 ? (
                <View style={{ paddingVertical: 12, alignItems: "center" }}>
                  <ActivityIndicator size="small" color={Colors.green} />
                </View>
              ) : taggableUsers.length === 0 ? (
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    padding: 12,
                    borderRadius: Radius.sm,
                    backgroundColor: Colors.white,
                    borderWidth: 1,
                    borderColor: Colors.border,
                  }}
                >
                  <Users size={15} color={Colors.textMuted} strokeWidth={1.8} />
                  <Text style={{ fontSize: 12, color: Colors.textMuted, flex: 1 }}>
                    {friendFilter.trim()
                      ? `No matching ${tagTab === "friends" ? "friends" : "public golfers"} found.`
                      : tagTab === "friends"
                        ? "No friends yet — switch to All Golfers to search public accounts."
                        : "Type a name to search public golfers."}
                  </Text>
                </View>
              ) : (
                <View>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                    {shownTaggableUsers.map((u) => {
                      const selected = taggedFriendIds.includes(u.id);
                      return (
                        <TouchableOpacity
                          key={u.id}
                          onPress={() => toggleTaggedFriend(u)}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: selected }}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 6,
                            paddingHorizontal: 12,
                            paddingVertical: 8,
                            borderRadius: Radius.pill,
                            backgroundColor: selected ? Colors.green : Colors.white,
                            borderWidth: 1,
                            borderColor: selected ? Colors.green : Colors.border,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: "600",
                              color: selected ? Colors.ivory : Colors.textPrimary,
                            }}
                          >
                            {selected ? `✓ ${u.name}` : u.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  {remainingTaggable > 0 && shownTaggableUsers.length < 200 ? (
                    <TouchableOpacity
                      onPress={() => setTagVisibleCount((c) => c + 20)}
                      accessibilityRole="button"
                      style={{
                        marginTop: 10,
                        alignSelf: "flex-start",
                        paddingHorizontal: 14,
                        paddingVertical: 8,
                        borderRadius: Radius.pill,
                        backgroundColor: Colors.ivoryDeep,
                        borderWidth: 1,
                        borderColor: Colors.border,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: "700",
                          color: Colors.green,
                        }}
                      >
                        {remainingTaggable >= 50
                          ? "Show more (50+)"
                          : remainingTaggable >= 20
                            ? "Show more (20+)"
                            : `Show more (${remainingTaggable})`}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              )}
            </View>
          )}

          {/* Photos section */}
          <Text
            style={{
              fontSize: 9,
              fontWeight: "700",
              letterSpacing: 1.5,
              color: Colors.textSecondary,
              marginBottom: 12,
            }}
          >
            ADD PHOTOS (OPTIONAL)
          </Text>
          <Text
            style={{
              fontSize: 12,
              color: Colors.textSecondary,
              marginBottom: 14,
              lineHeight: 18,
            }}
          >
            Share your photos from this round. Up to {MAX_PHOTOS} photos.
            {isList
              ? "They appear with your list review."
              : "They appear on the course page as soon as you save."}
          </Text>

          {/* Photo previews + picker */}
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              gap: 8,
              marginBottom: 16,
            }}
          >
            {selectedPhotos.map((p, i) => (
              <View key={i} style={{ position: "relative" }}>
                <Image
                  source={{ uri: p.uri }}
                  style={{
                    width: 80,
                    height: 80,
                    borderRadius: Radius.sm,
                    backgroundColor: Colors.ivoryDeep,
                  }}
                  contentFit="cover"
                />
                <TouchableOpacity
                  onPress={() => removePhoto(i)}
                  style={{
                    position: "absolute",
                    top: 3,
                    right: 3,
                    width: 20,
                    height: 20,
                    borderRadius: 10,
                    backgroundColor: "rgba(0,0,0,0.55)",
                    justifyContent: "center",
                    alignItems: "center",
                  }}
                >
                  <X size={11} color="#FFF" strokeWidth={2.5} />
                </TouchableOpacity>
              </View>
            ))}
            {!isEdit && selectedPhotos.length < MAX_PHOTOS && (
              <TouchableOpacity
                onPress={pickPhotos}
                style={{
                  width: 80,
                  height: 80,
                  borderRadius: Radius.sm,
                  backgroundColor: Colors.white,
                  borderStyle: "dashed",
                  borderWidth: 1.5,
                  borderColor: Colors.border,
                  justifyContent: "center",
                  alignItems: "center",
                  gap: 4,
                }}
              >
                <Camera color={Colors.textMuted} size={20} strokeWidth={1.5} />
                <Text
                  style={{
                    fontSize: 8,
                    color: Colors.textMuted,
                    fontWeight: "700",
                    letterSpacing: 0.8,
                  }}
                >
                  ADD
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Terms consent — only shown if photos are selected */}
          {!isEdit && selectedPhotos.length > 0 && (
            <TouchableOpacity
              onPress={() => setTermsAccepted((v) => !v)}
              style={{
                flexDirection: "row",
                alignItems: "flex-start",
                gap: 12,
                backgroundColor: Colors.white,
                borderWidth: 1,
                borderColor: Colors.border,
                borderRadius: Radius.md,
                padding: 14,
                marginBottom: 20,
                ...Shadow.card,
              }}
            >
              <View
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 5,
                  marginTop: 1,
                  flexShrink: 0,
                  borderWidth: 1.5,
                  borderColor: termsAccepted ? Colors.green : Colors.border,
                  backgroundColor: termsAccepted ? Colors.green : "transparent",
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                {termsAccepted && (
                  <Text
                    style={{
                      color: Colors.ivory,
                      fontSize: 12,
                      fontWeight: "800",
                    }}
                  >
                    ✓
                  </Text>
                )}
              </View>
              <Text
                style={{
                  flex: 1,
                  fontSize: 11,
                  color: Colors.textSecondary,
                  lineHeight: 17,
                }}
              >
                {TERMS_TEXT}
              </Text>
            </TouchableOpacity>
          )}

          {/* Error */}
          {photoError && (
            <Text
              style={{
                fontSize: 12,
                color: Colors.error,
                marginBottom: 14,
                lineHeight: 18,
              }}
            >
              {photoError}
            </Text>
          )}

          {/* Photos-will-be-reviewed note */}
          {selectedPhotos.length > 0 && termsAccepted && (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                backgroundColor: Colors.greenLight,
                borderRadius: Radius.sm,
                padding: 10,
                marginBottom: 20,
                borderWidth: 1,
                borderColor: Colors.greenBorder,
              }}
            >
              <CheckCircle size={13} color={Colors.green} strokeWidth={2} />
              <Text
                style={{
                  flex: 1,
                  fontSize: 11,
                  color: Colors.green,
                  lineHeight: 16,
                }}
              >
                {selectedPhotos.length} photo
                {selectedPhotos.length !== 1 ? "s" : ""} will be published on
                the course page when this round is recorded.
              </Text>
            </View>
          )}

          {isEdit && !isList && (
            <TouchableOpacity
              onPress={() =>
                Alert.alert(
                  mode === "review" ? "Delete this review?" : "Delete this round?",
                  "This can't be undone. It may change your Passport totals, played courses and list progress.",
                  [
                    { text: "Cancel", style: "cancel" },
                    {
                      text: "Delete",
                      style: "destructive",
                      onPress: async () => {
                        try {
                          const r = await fetch(endpoint, { method: "DELETE" });
                          if (!r.ok) {
                            const result = await r.json();
                            throw Error(result.error || "Unable to delete activity");
                          }
                          // Leave first: refetching the deleted activity while
                          // this screen is still mounted showed "Unable to load".
                          queryClient.removeQueries({ queryKey: ["activity-edit", mode, activityId] });
                          router.back();
                          invalidateAfter("activity");
                        } catch (e) {
                          Alert.alert("Unable to delete", e.message);
                        }
                      },
                    },
                  ],
                )
              }
              style={{ padding: 14, marginBottom: 15 }}
            >
              <Text style={{ color: Colors.error, textAlign: "center" }}>
                Delete {mode === "review" ? "review" : "round"}
              </Text>
            </TouchableOpacity>
          )}
          {/* Submit */}
          <TouchableOpacity
            style={{
              backgroundColor: Colors.green,
              paddingVertical: 17,
              borderRadius: 6,
              alignItems: "center",
              flexDirection: "row",
              justifyContent: "center",
              gap: 8,
              opacity: mutation.isPending || uploading ? 0.6 : 1,
            }}
            disabled={mutation.isPending || uploading || ((isEdit || isListEdit) && !existing) || (!isEdit && !isList && (!courseStatus || (mode === "review" && !canReview)))}
            onPress={() => {
              if (selectedPhotos.length > 0 && !termsAccepted) {
                Alert.alert(
                  "Terms required",
                  "Please accept the photo contribution terms before submitting.",
                );
                return;
              }
              mutation.mutate();
            }}
          >
            {(mutation.isPending || uploading) && (
              <ActivityIndicator color={Colors.ivory} size="small" />
            )}
            <Text
              style={{
                fontSize: 11,
                fontWeight: "700",
                letterSpacing: 2,
                color: Colors.ivory,
              }}
            >
              {mutation.isPending || uploading
                ? "SAVING…"
                : isEdit || isListEdit
                  ? "SAVE CHANGES"
                  : mode === "review"
                    ? "SAVE REVIEW"
                    : "CONFIRM ROUND"}
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}
