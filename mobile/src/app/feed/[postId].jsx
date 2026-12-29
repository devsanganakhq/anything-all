import { shareContent } from "@/utils/shareContent";
import { invalidateAfter } from "@/utils/queryInvalidation";
import { shareLink } from "@/utils/shareLinks";
/**
 * Feed post detail — opened from like/comment notifications.
 * Shows the post and optionally opens comments.
 */
import React, { useState, useRef, useCallback, useEffect } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Animated,
  Alert,
  Share,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react-native";
import { Colors, Spacing } from "@/constants/theme";
import { FeedCard } from "@/components/Home/FeedCard";
import { ReactionPicker } from "@/components/Home/ReactionPicker";
import { CommentsModal } from "@/components/Home/CommentsModal";

export default function FeedPostScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const { postId, openComments } = useLocalSearchParams();
  const id = parseInt(Array.isArray(postId) ? postId[0] : postId, 10);
  const shouldOpenComments = openComments === "1" || openComments === "true";

  const [commentOpen, setCommentOpen] = useState(false);
  const [reactionPost, setReactionPost] = useState(null);
  const reactionAnim = useRef(new Animated.Value(0)).current;
  const openedOnce = useRef(false);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["feed-post", id],
    queryFn: async () => {
      const r = await fetch(`/api/feed/${id}`);
      if (!r.ok) throw new Error("Post not found");
      return r.json();
    },
    enabled: Number.isFinite(id) && id > 0,
  });

  const post = data?.post ?? null;

  // Current viewer, to show the right menu (Delete for own posts, Hide/Report
  // for others). Matches the pattern in (tabs)/home.jsx.
  const { data: profileData } = useQuery({
    queryKey: ["profile"],
    queryFn: async () => {
      const r = await fetch("/api/user/profile");
      if (!r.ok) throw new Error("Profile fetch failed");
      return r.json();
    },
    staleTime: 5 * 60 * 1000,
  });

  const goBackSafe = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/home");
  }, [router]);

  const hideMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/feed/hide", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId: id }),
      });
      if (!res.ok) throw new Error("Could not hide post.");
    },
    onSuccess: () => {
      invalidateAfter("feed");
      goBackSafe();
    },
    onError: (err) => Alert.alert("Error", err?.message || "Could not hide post."),
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/feed/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed");
    },
    onSuccess: () => {
      invalidateAfter("feed");
      goBackSafe();
    },
    onError: (err) => Alert.alert("Error", err.message || "Could not delete."),
  });

  const submitReport = useCallback(async (reason) => {
    try {
      const res = await fetch("/api/feed/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId: id, reason }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        Alert.alert("Report Failed", d?.error || "Could not submit report.");
        return;
      }
      Alert.alert("Reported", "Thank you. Our team will review this.");
    } catch {
      Alert.alert("Report Failed", "Network error. Please try again.");
    }
  }, [id]);

  const handleMenu = useCallback(() => {
    if (!post) return;
    const viewerId = profileData?.profile?.id;
    const isOwn = post.author_id === viewerId;
    Alert.alert("Post Options", undefined, [
      isOwn
        ? {
            text: "Delete Post",
            style: "destructive",
            onPress: () =>
              Alert.alert("Delete Post", "Remove this from your feed?", [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Delete",
                  style: "destructive",
                  onPress: () => deleteMutation.mutate(),
                },
              ]),
          }
        : { text: "Hide Post", onPress: () => hideMutation.mutate() },
      {
        text: "Report",
        style: "destructive",
        onPress: () =>
          Alert.alert("Report Post", "Why are you reporting this?", [
            { text: "Spam", onPress: () => submitReport("spam") },
            { text: "Inappropriate", onPress: () => submitReport("inappropriate") },
            { text: "Harassment", onPress: () => submitReport("harassment") },
            { text: "Cancel", style: "cancel" },
          ]),
      },
      { text: "Cancel", style: "cancel" },
    ]);
  }, [post, profileData, deleteMutation, hideMutation, submitReport]);

  useEffect(() => {
    if (post && shouldOpenComments && !openedOnce.current) {
      openedOnce.current = true;
      setCommentOpen(true);
    }
  }, [post, shouldOpenComments]);

  const openReactionPicker = useCallback(() => {
    setReactionPost(id);
    Animated.spring(reactionAnim, {
      toValue: 1,
      useNativeDriver: true,
      tension: 200,
      friction: 12,
    }).start();
  }, [id, reactionAnim]);

  const closeReactionPicker = useCallback(() => {
    Animated.timing(reactionAnim, {
      toValue: 0,
      duration: 150,
      useNativeDriver: true,
    }).start(() => setReactionPost(null));
  }, [reactionAnim]);

  const reactMutation = useMutation({
    mutationFn: async ({ reaction }) => {
      const res = await fetch("/api/feed/react", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId: id, reaction }),
      });
      if (!res.ok) throw new Error("React failed");
      return res.json();
    },
    onSuccess: () => {
      invalidateAfter("feed");
      closeReactionPicker();
    },
    onError: () => closeReactionPicker(),
  });

  const handleQuickReact = useCallback(() => {
    if (!post) return;
    if (post.user_reaction) {
      reactMutation.mutate({ reaction: post.user_reaction });
    } else {
      reactMutation.mutate({ reaction: "like" });
    }
  }, [post, reactMutation]);

  const handleShare = useCallback(async () => {
    if (!post) return;
    try {
      const coursePart = post.course_name ? ` at ${post.course_name}` : "";
      await Share.share(
        shareContent(
          `${post.author_name} on Heathland Links${coursePart}`,
          shareLink("feed", post.id),
        ),
      );
    } catch {}
  }, [post]);

  return (
    <View style={{ flex: 1, backgroundColor: "#F0EDE7" }}>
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
          gap: 10,
        }}
      >
        <TouchableOpacity
          onPress={goBackSafe}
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
            fontWeight: "300",
            fontStyle: "italic",
            color: Colors.textPrimary,
          }}
        >
          Post
        </Text>
      </View>

      {isLoading ? (
        <View
          style={{ flex: 1, justifyContent: "center", alignItems: "center" }}
        >
          <ActivityIndicator color={Colors.green} />
        </View>
      ) : isError || !post ? (
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            alignItems: "center",
            paddingHorizontal: 32,
          }}
        >
          <Text
            style={{
              fontSize: 17,
              fontWeight: "700",
              color: Colors.textPrimary,
              textAlign: "center",
            }}
          >
            Post unavailable
          </Text>
          <Text
            style={{
              fontSize: 13,
              color: Colors.textSecondary,
              marginTop: 8,
              textAlign: "center",
            }}
          >
            This post may have been deleted or hidden.
          </Text>
          <TouchableOpacity onPress={() => refetch()} style={{ marginTop: 20 }}>
            <Text style={{ color: Colors.green, fontWeight: "600" }}>
              Try again
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{
            paddingTop: 10,
            paddingBottom: insets.bottom + 40,
          }}
          showsVerticalScrollIndicator={false}
        >
          <FeedCard
            post={post}
            onReact={handleQuickReact}
            onLongReact={openReactionPicker}
            onComment={() => setCommentOpen(true)}
            onShare={handleShare}
            onMenu={handleMenu}
            onCoursePress={() =>
              post.course_id && router.push(`/course/${post.course_id}`)
            }
          />
        </ScrollView>
      )}

      <ReactionPicker
        postId={reactionPost}
        onReact={(_postId, reaction) => reactMutation.mutate({ reaction })}
        onClose={closeReactionPicker}
        reactionAnim={reactionAnim}
      />

      {commentOpen && post && (
        <CommentsModal
          post={post}
          onClose={() => setCommentOpen(false)}
          queryClient={qc}
          filter="all"
        />
      )}
    </View>
  );
}
