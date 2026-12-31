import { ScreenStatusBar } from "@/components/ScreenStatusBar";
import { invalidateAfter, useRefreshKeysOnFocus } from "@/utils/queryInvalidation";
import {
  PhotoAttachments,
  AttachedPhotos,
  usePhotoAttachments,
} from "@/components/PhotoAttachments";
/**
 * Community detail screen
 * Tabs: DISCUSSION | CHAT | MEMBERS | ABOUT
 * Heathland Links premium visual system
 */
import React, { useState, useRef, useCallback, useEffect } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  ScrollView,
  Alert,
  Platform,
  KeyboardAvoidingView,
  Animated,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ChevronLeft,
  Users,
  Globe,
  Lock,
  Send,
  MoreHorizontal,
  Pin,
  Heart,
  MessageCircle,
  Camera,
  Plus,
  UserPlus,
  Trash2,
  Flag,
  CheckCircle,
  Award,
  MapPin,
  ThumbsUp,
  Bell,
  BellOff,
  Image as ImageIcon,
} from "lucide-react-native";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Colors, Spacing, Radius, Shadow } from "@/constants/theme";
import { communityCategoryLabel } from "@/utils/communityCategory";
import { UserAvatar } from "@/components/UserAvatar";
import { PressableUser } from "@/components/PressableUser";
import { useOpenUserProfile } from "@/utils/openUserProfile";

const BASE_TABS = ["DISCUSSION", "CHAT", "MEMBERS", "ABOUT"];
const REACTION_TYPES = [
  { key: "like", emoji: "👍", label: "Like" },
  { key: "love", emoji: "❤️", label: "Love" },
  { key: "insightful", emoji: "💡", label: "Insightful" },
  { key: "funny", emoji: "😄", label: "Funny" },
];
const POST_TYPES = [
  { key: "discussion", emoji: "💬", label: "Discussion" },
  { key: "course_question", emoji: "❓", label: "Course Question" },
  { key: "trip", emoji: "✈️", label: "Trip" },
];

function formatChatDayLabel(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay = (a, b) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const datePart = d
    .toLocaleDateString("en-GB", { day: "numeric", month: "short" })
    .toUpperCase();
  if (sameDay(d, now)) return `TODAY · ${datePart}`;
  if (sameDay(d, yesterday)) return `YESTERDAY · ${datePart}`;
  return d
    .toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
    })
    .toUpperCase();
}

function communityInitials(name) {
  const words = String(name || "HL")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return String(words[0] || "HL")
    .slice(0, 2)
    .toUpperCase();
}

export default function CommunityDetailScreen() {
  useRefreshKeysOnFocus(["community-detail", "community-posts", "community-members", "community-chat"]);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const openUserProfile = useOpenUserProfile();
  const {
    id,
    postId: focusPostId,
    openComments,
    tab: tabParam,
  } = useLocalSearchParams();
  const qc = useQueryClient();
  const commId = parseInt(id, 10);
  const focusPostIdNum = parseInt(
    Array.isArray(focusPostId) ? focusPostId[0] : focusPostId,
    10,
  );
  const shouldOpenComments = openComments === "1" || openComments === "true";
  const focusedPostOnce = useRef(false);

  const [tab, setTab] = useState("DISCUSSION");
  const [postText, setPostText] = useState("");
  const [postTitle, setPostTitle] = useState("");
  const [postType, setPostType] = useState("discussion");
  const [chatPhotos, setChatPhotos] = useState([]),
    [commentPhotos, setCommentPhotos] = useState([]),
    [postPhotos, setPostPhotos] = useState([]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [chatText, setChatText] = useState("");
  const chatPhotoPicker = usePhotoAttachments({
    photos: chatPhotos,
    onChange: setChatPhotos,
    onBusy: setPhotoBusy,
  });
  const [composerOpen, setComposerOpen] = useState(false);
  const [expandedPost, setExpandedPost] = useState(null); // postId with comments open
  const [commentText, setCommentText] = useState("");
  const [reactionTarget, setReactionTarget] = useState(null); // postId for reaction picker
  const chatListRef = useRef(null);
  const lastMsgId = useRef(null);

  // ── Data ──────────────────────────────────────────────────────────────────
  const { data: detailData, isLoading: loadingDetail } = useQuery({
    queryKey: ["community-detail", commId],
    queryFn: async () => {
      const r = await fetch(`/api/communities/${commId}`);
      if (!r.ok) throw new Error("Failed");
      return r.json();
    },
  });

  const { data: postsData, isLoading: loadingPosts } = useQuery({
    queryKey: ["community-posts", commId],
    queryFn: async () => {
      const r = await fetch(`/api/communities/${commId}/posts`);
      if (!r.ok) throw new Error("Failed");
      return r.json();
    },
    enabled: tab === "DISCUSSION" || tab === "DISCUSSION",
  });

  // Deep-link from community post notifications or News Feed
  const discussionListRef = useRef(null);
  useEffect(() => {
    if (focusedPostOnce.current) return;
    if (!Number.isFinite(focusPostIdNum) || focusPostIdNum <= 0) return;
    const list = postsData?.posts ?? [];
    const idx = list.findIndex((p) => p.id === focusPostIdNum);
    if (idx < 0) return;
    focusedPostOnce.current = true;
    setTab("DISCUSSION");
    if (shouldOpenComments) setExpandedPost(focusPostIdNum);
    setTimeout(() => {
      try {
        discussionListRef.current?.scrollToIndex?.({
          index: idx,
          animated: true,
          viewPosition: 0.1,
        });
      } catch {}
    }, 180);
  }, [postsData, focusPostIdNum, shouldOpenComments]);

  const { data: chatData } = useQuery({
    queryKey: ["community-chat", commId],
    queryFn: async () => {
      const r = await fetch(`/api/communities/${commId}/chat?limit=50`);
      if (!r.ok) throw new Error("Failed");
      return r.json();
    },
    refetchInterval: tab === "CHAT" ? 8000 : false,
    enabled: tab === "CHAT",
  });

  const { data: membersData } = useQuery({
    queryKey: ["community-members", commId],
    queryFn: async () => {
      const r = await fetch(`/api/communities/${commId}/members`);
      if (!r.ok) throw new Error("Failed");
      return r.json();
    },
    enabled: tab === "MEMBERS",
  });

  const { data: commentsData } = useQuery({
    queryKey: ["community-comments", commId, expandedPost],
    queryFn: async () => {
      const r = await fetch(
        `/api/communities/${commId}/comments?postId=${expandedPost}`,
      );
      if (!r.ok) throw new Error("Failed");
      return r.json();
    },
    enabled: !!expandedPost,
  });

  const { data: meData } = useQuery({
    queryKey: ["user-profile"],
    queryFn: async () => {
      const r = await fetch("/api/user/profile");
      if (!r.ok) throw new Error("Failed");
      return r.json();
    },
  });

  const community = detailData?.community ?? null;
  const moderators = detailData?.moderators ?? [];
  const locked = detailData?.locked ?? false;
  const posts = postsData?.posts ?? [];
  const messages = chatData?.messages ?? [];
  const members = membersData?.members ?? [];
  const comments = commentsData?.comments ?? [];

  const isMember = community?.is_member ?? false;
  const myRole = community?.my_role ?? null;
  const isMod = ["admin", "moderator"].includes(myRole);
  const joinRequestPending = community?.join_request_pending ?? false;
  const invitePending = community?.invite_pending ?? false;
  const pendingInviteId = community?.pending_invite_id ?? null;

  const { data: joinRequestsData, isLoading: loadingJoinRequests } = useQuery({
    queryKey: ["community-join-requests", commId],
    queryFn: async () => {
      const r = await fetch(`/api/communities/${commId}/join-requests`);
      if (!r.ok) throw new Error("Failed");
      return r.json();
    },
    enabled: myRole === "admin",
  });

  const pendingCount =
    joinRequestsData?.pending_count ?? detailData?.pending_count ?? 0;
  const joinRequests = joinRequestsData?.requests ?? [];
  const visibleTabs =
    myRole === "admin"
      ? ["DISCUSSION", "CHAT", "MEMBERS", "REQUESTS", "ABOUT"]
      : BASE_TABS;
  const myUserId =
    Number(meData?.profile?.id ?? chatData?.currentUserId ?? 0) || null;
  const isMine = (userId) => myUserId != null && Number(userId) === myUserId;

  // Track last message id for polling
  useEffect(() => {
    if (messages.length > 0) {
      lastMsgId.current = messages[messages.length - 1].id;
    }
  }, [messages]);

  // Auto-scroll chat to bottom when new messages arrive
  useEffect(() => {
    if (tab === "CHAT" && chatListRef.current && messages.length > 0) {
      setTimeout(() => {
        chatListRef.current?.scrollToEnd?.({ animated: true });
      }, 100);
    }
  }, [messages.length, tab]);

  useEffect(() => {
    const t = Array.isArray(tabParam) ? tabParam[0] : tabParam;
    if (["CHAT", "DISCUSSION", "ABOUT", "MEMBERS"].includes(t)) setTab(t);
    if (t === "REQUESTS" && myRole === "admin") setTab("REQUESTS");
  }, [tabParam, myRole]);

  // ── Mutations ─────────────────────────────────────────────────────────────
  const joinMutation = useMutation({
    mutationFn: async (action) => {
      const r = await fetch("/api/communities/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ communityId: commId, action }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data?.error || "Could not update membership");
      return data;
    },
    onSuccess: () => {
      invalidateAfter("community");
    },
    onError: (e) => {
      Alert.alert("Unable to Update", e?.message || "Please try again.");
    },
  });

  const respondJoinRequestMutation = useMutation({
    mutationFn: async ({ requestId, action }) => {
      const r = await fetch(`/api/communities/${commId}/join-requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId, action }),
      });
      if (!r.ok) throw new Error("Failed");
      return r.json();
    },
    onSuccess: () => {
      invalidateAfter("community");
    },
  });

  const respondInviteMutation = useMutation({
    mutationFn: async ({ inviteId, action }) => {
      const r = await fetch(`/api/communities/${commId}/invites/respond`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inviteId, action }),
      });
      if (!r.ok) throw new Error("Failed");
      return r.json();
    },
    onSuccess: () => {
      invalidateAfter("community");
    },
  });

  const postMutation = useMutation({
    mutationFn: async () => {
      const r = await fetch(`/api/communities/${commId}/posts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: postTitle.trim() || null,
          body: postText.trim(),
          postType,
          photoUrls: postPhotos,
        }),
      });
      if (!r.ok) throw new Error("Failed");
      return r.json();
    },
    onSuccess: () => {
      setPostText("");
      setPostPhotos([]);
      setPostTitle("");
      setComposerOpen(false);
      invalidateAfter("community");
    },
  });

  const reactMutation = useMutation({
    mutationFn: async ({ postId, reactionType }) => {
      const r = await fetch(`/api/communities/${commId}/react`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId, reactionType }),
      });
      if (!r.ok) throw new Error("Failed");
      return r.json();
    },
    onSuccess: () => {
      setReactionTarget(null);
      invalidateAfter("community");
    },
  });

  const commentMutation = useMutation({
    mutationFn: async ({ postId, text }) => {
      const r = await fetch(`/api/communities/${commId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId, text, imageUrls: commentPhotos }),
      });
      if (!r.ok) throw new Error("Failed");
      return r.json();
    },
    onSuccess: () => {
      setCommentText("");
      setCommentPhotos([]);
      invalidateAfter("community");
    },
  });

  const [editingCommentId, setEditingCommentId] = useState(null);
  const [editingCommentText, setEditingCommentText] = useState("");

  const editCommentMutation = useMutation({
    mutationFn: async ({ commentId, text }) => {
      const r = await fetch(`/api/communities/${commId}/comments`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commentId, text }),
      });
      if (!r.ok) throw new Error("Failed to edit comment");
      return r.json();
    },
    onSuccess: () => {
      setEditingCommentId(null);
      setEditingCommentText("");
      invalidateAfter("community");
    },
    onError: (e) => Alert.alert("Error", e?.message || "Could not edit comment."),
  });

  const deleteCommentMutation = useMutation({
    mutationFn: async (commentId) => {
      const r = await fetch(`/api/communities/${commId}/comments`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commentId }),
      });
      if (!r.ok) throw new Error("Failed to delete comment");
      return r.json();
    },
    onSuccess: () => invalidateAfter("community"),
    onError: (e) => Alert.alert("Error", e?.message || "Could not delete comment."),
  });

  const reportCommunityComment = useCallback(
    async (commentId, reason) => {
      try {
        const r = await fetch(`/api/communities/${commId}/comments/report`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ commentId, reason }),
        });
        if (!r.ok) {
          const d = await r.json().catch(() => ({}));
          throw new Error(d?.error || "Could not report comment");
        }
        Alert.alert("Reported", "Thank you. Our team will review this comment.");
      } catch (e) {
        Alert.alert("Report Failed", e?.message || "Please try again.");
      }
    },
    [commId],
  );

  const openCommunityCommentMenu = useCallback(
    (c) => {
      const own = isMine(c.user_id);
      const buttons = [];
      if (own) {
        buttons.push({
          text: "Edit Comment",
          onPress: () => {
            setEditingCommentId(c.id);
            setEditingCommentText(c.comment_text || "");
          },
        });
      }
      if (own || isMod) {
        buttons.push({
          text: "Delete Comment",
          style: "destructive",
          onPress: () =>
            Alert.alert("Delete Comment", "Remove this comment?", [
              { text: "Cancel", style: "cancel" },
              {
                text: "Delete",
                style: "destructive",
                onPress: () => deleteCommentMutation.mutate(c.id),
              },
            ]),
        });
      }
      if (!own) {
        buttons.push({
          text: "Report Comment",
          style: "destructive",
          onPress: () =>
            Alert.alert("Report Comment", "Why are you reporting this comment?", [
              { text: "Spam", onPress: () => reportCommunityComment(c.id, "spam") },
              {
                text: "Inappropriate Content",
                onPress: () => reportCommunityComment(c.id, "inappropriate"),
              },
              {
                text: "Misinformation",
                onPress: () => reportCommunityComment(c.id, "misinformation"),
              },
              {
                text: "Harassment",
                onPress: () => reportCommunityComment(c.id, "harassment"),
              },
              { text: "Other", onPress: () => reportCommunityComment(c.id, "other") },
              { text: "Cancel", style: "cancel" },
            ]),
        });
      }
      buttons.push({ text: "Cancel", style: "cancel" });
      Alert.alert("Comment Options", undefined, buttons);
    },
    [isMine, isMod, deleteCommentMutation, reportCommunityComment],
  );

  // #9 — mute as a real mutation with optimistic-style invalidation so the
  // "Mute" / "Unmute" label updates the instant the server confirms.
  const muteMutation = useMutation({
    mutationFn: async (nextMuted) => {
      const r = await fetch(`/api/communities/${commId}/mute`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ muted: nextMuted }),
      });
      if (!r.ok) throw new Error("Unable to update notifications");
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["community-detail", commId] });
      invalidateAfter("community");
    },
    onError: (e) => Alert.alert("Unable to update", e.message),
  });

  const sendChatMutation = useMutation({
    mutationFn: async (text) => {
      const r = await fetch(`/api/communities/${commId}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, imageUrls: chatPhotos }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data?.error || "Could not send message");
      return data;
    },
    onSuccess: () => {
      setChatText("");
      setChatPhotos([]);
      invalidateAfter("community");
    },
    onError: (e) => {
      Alert.alert("Could Not Send", e?.message || "Please try again.");
    },
  });

  const deleteChatMutation = useMutation({
    mutationFn: async (messageId) => {
      const r = await fetch(`/api/communities/${commId}/chat`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId }),
      });
      if (!r.ok) throw new Error("Unable to delete message");
      return r.json();
    },
    onSuccess: () => invalidateAfter("community"),
    onError: (e) => Alert.alert("Unable to delete", e.message),
  });

  const deletePostMutation = useMutation({
    mutationFn: async (postId) => {
      const r = await fetch(`/api/communities/${commId}/posts`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId }),
      });
      if (!r.ok) throw new Error("Unable to delete post");
      return r.json();
    },
    onSuccess: () => invalidateAfter("community"),
    onError: (e) => Alert.alert("Unable to delete", e.message),
  });

  // #8: deleting your own message or post (and its images) is confirmed first.
  const confirmDelete = (what, onConfirm) =>
    Alert.alert(
      `Delete ${what}?`,
      `This removes the ${what} and any photos in it for everyone. This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: onConfirm },
      ],
    );

  const reportMutation = useMutation({
    mutationFn: async ({ postId, reportedUserId, reason }) => {
      const res = await fetch("/api/communities/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          communityId: commId,
          postId,
          reportedUserId,
          reason,
        }),
      });
      // A 4xx or 5xx used to still trigger the success alert, hiding failed
      // reports from moderators.
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || "Could not send the report.");
      }
    },
    onSuccess: () =>
      Alert.alert("Reported", "Thank you — our moderators will review this."),
    onError: (err) =>
      Alert.alert(
        "Couldn't report this",
        err.message || "Please try again in a moment.",
      ),
  });

  // ── Actions ───────────────────────────────────────────────────────────────
  const handleJoin = () => {
    if (joinRequestPending) return;
    if (isMember) {
      Alert.alert("Leave Community", `Leave ${community?.name}?`, [
        { text: "Cancel", style: "cancel" },
        {
          text: "Leave",
          style: "destructive",
          onPress: () => joinMutation.mutate("leave"),
        },
      ]);
    } else {
      joinMutation.mutate(
        community?.community_type === "private" ? "request_access" : "join",
      );
    }
  };

  const handleChatLongPress = (msg) => {
    const isOwn = isMine(msg.user_id);
    const opts = [];
    if (isOwn || isMod) {
      opts.push({
        text: "Delete Message",
        style: "destructive",
        onPress: () =>
          confirmDelete("message", () => deleteChatMutation.mutate(msg.id)),
      });
    }
    opts.push({ text: "Cancel", style: "cancel" });
    Alert.alert(
      isOwn ? "Your Message" : msg.sender_name,
      msg.message_text?.slice(0, 60),
      opts,
    );
  };

  const handlePostMenu = (post) => {
    const isOwn = isMine(post.user_id);
    const opts = [];
    if (isOwn || isMod) {
      opts.push({
        text: "Delete Post",
        style: "destructive",
        onPress: () =>
          confirmDelete("post", () => deletePostMutation.mutate(post.id)),
      });
    }
    opts.push({
      text: "Report Post",
      onPress: () =>
        Alert.alert("Report Post", "Select a reason:", [
          {
            text: "Spam",
            onPress: () =>
              reportMutation.mutate({ postId: post.id, reason: "spam" }),
          },
          {
            text: "Inappropriate",
            onPress: () =>
              reportMutation.mutate({
                postId: post.id,
                reason: "inappropriate",
              }),
          },
          {
            text: "Misinformation",
            onPress: () =>
              reportMutation.mutate({
                postId: post.id,
                reason: "misinformation",
              }),
          },
          {
            text: "Harassment",
            onPress: () =>
              reportMutation.mutate({ postId: post.id, reason: "harassment" }),
          },
          { text: "Cancel", style: "cancel" },
        ]),
    });
    opts.push({ text: "Cancel", style: "cancel" });
    Alert.alert("Post Options", undefined, opts);
  };

  // ── Loading ───────────────────────────────────────────────────────────────
  if (loadingDetail) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: Colors.ivory,
          justifyContent: "center",
          alignItems: "center",
          paddingTop: insets.top,
        }}
      >
        <ActivityIndicator color={Colors.green} />
      </View>
    );
  }

  if (!community) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: Colors.ivory,
          justifyContent: "center",
          alignItems: "center",
          padding: 32,
          paddingTop: insets.top,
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
          Community not found
        </Text>
        <TouchableOpacity
          onPress={() => router.back()}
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
              color: Colors.ivory,
              letterSpacing: 1.2,
            }}
          >
            GO BACK
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ── Tab content ───────────────────────────────────────────────────────────
  const renderDiscussion = () => (
    <FlatList
      ref={discussionListRef}
      data={posts}
      keyExtractor={(p) => `post-${p.id}`}
      onScrollToIndexFailed={({ index }) => {
        setTimeout(() => {
          try {
            discussionListRef.current?.scrollToOffset?.({
              offset: Math.max(0, index * 320),
              animated: true,
            });
          } catch {}
        }, 200);
      }}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        paddingHorizontal: Spacing.screenH,
        paddingTop: 14,
        paddingBottom: insets.bottom + 140,
      }}
      ListEmptyComponent={
        <View style={{ padding: 48, alignItems: "center" }}>
          <MessageCircle color={Colors.textMuted} size={40} strokeWidth={1.4} />
          <Text
            style={{
              fontSize: 16,
              fontWeight: "700",
              color: Colors.textPrimary,
              marginTop: 14,
            }}
          >
            No posts yet
          </Text>
          <Text
            style={{
              fontSize: 13,
              color: Colors.textSecondary,
              marginTop: 6,
              textAlign: "center",
            }}
          >
            {isMember
              ? "Be the first to start a discussion."
              : "Join to see and create posts."}
          </Text>
        </View>
      }
      renderItem={({ item: post }) => (
        <View
          key={post.id}
          style={{
            backgroundColor: Colors.white,
            borderRadius: Radius.lg,
            marginBottom: 12,
            borderWidth: 1,
            borderColor: Colors.border,
            ...Shadow.card,
            overflow: "hidden",
          }}
        >
          {/* Pinned badge */}
          {post.is_pinned && (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                backgroundColor: Colors.goldLight,
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderBottomWidth: 1,
                borderBottomColor: "rgba(201,168,76,0.2)",
              }}
            >
              <Pin color={Colors.gold} size={11} strokeWidth={2} />
              <Text
                style={{
                  fontSize: 9,
                  fontWeight: "700",
                  letterSpacing: 1,
                  color: Colors.gold,
                }}
              >
                PINNED
              </Text>
            </View>
          )}
          <View style={{ padding: 14 }}>
            {/* Author row */}
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                marginBottom: 10,
              }}
            >
              <PressableUser
                userId={post.user_id}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  flex: 1,
                }}
              >
                <UserAvatar
                  uri={post.author_photo}
                  name={post.author_name}
                  size={36}
                />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: "700",
                      color: Colors.textPrimary,
                    }}
                  >
                    {post.author_name}
                  </Text>
                  <Text style={{ fontSize: 11, color: Colors.textSecondary }}>
                    {post.author_club ? `${post.author_club} · ` : ""}
                    {post.time_ago}
                  </Text>
                </View>
              </PressableUser>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
              >
                {/* Post type badge */}
                {post.post_type !== "discussion" && (
                  <View
                    style={{
                      backgroundColor: Colors.purpleLight,
                      borderRadius: Radius.pill,
                      paddingHorizontal: 8,
                      paddingVertical: 3,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 8,
                        fontWeight: "700",
                        color: Colors.purple,
                        letterSpacing: 0.6,
                      }}
                    >
                      {post.post_type === "course_question"
                        ? "QUESTION"
                        : "TRIP"}
                    </Text>
                  </View>
                )}
                <TouchableOpacity
                  onPress={() => handlePostMenu(post)}
                  style={{ padding: 4 }}
                >
                  <MoreHorizontal
                    color={Colors.textMuted}
                    size={15}
                    strokeWidth={1.8}
                  />
                </TouchableOpacity>
              </View>
            </View>

            {/* Title */}
            {post.title && (
              <Text
                style={{
                  fontSize: 15,
                  fontWeight: "700",
                  color: Colors.textPrimary,
                  marginBottom: 6,
                  lineHeight: 21,
                }}
              >
                {post.title}
              </Text>
            )}

            {/* Body */}
            <Text
              style={{
                fontSize: 14,
                color: Colors.textPrimary,
                lineHeight: 22,
                marginBottom: post.photo_urls?.length ? 10 : 0,
              }}
            >
              {post.body}
            </Text>

            {/* Photos */}
            {post.photo_urls?.length > 0 && (
              <View
                style={{
                  borderRadius: Radius.md,
                  overflow: "hidden",
                  marginTop: 10,
                  marginBottom: 4,
                }}
              >
                <AttachedPhotos photos={post.photo_urls} />
              </View>
            )}

            {/* Course tag */}
            {post.course_name && (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 5,
                  backgroundColor: Colors.greenLight,
                  borderRadius: Radius.pill,
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  alignSelf: "flex-start",
                  marginTop: 8,
                  borderWidth: 1,
                  borderColor: Colors.greenBorder,
                }}
              >
                <MapPin color={Colors.green} size={10} strokeWidth={2} />
                <Text
                  style={{
                    fontSize: 10,
                    fontWeight: "700",
                    color: Colors.green,
                  }}
                >
                  {post.course_name}
                </Text>
              </View>
            )}
          </View>

          {/* Reaction + comment bar */}
          <View
            style={{
              flexDirection: "row",
              borderTopWidth: 1,
              borderTopColor: Colors.divider,
              paddingHorizontal: 14,
              paddingVertical: 10,
              gap: 6,
            }}
          >
            {/* Reactions summary */}
            {post.reactions?.map((r) => {
              const rt = REACTION_TYPES.find((x) => x.key === r.type);
              return (
                <TouchableOpacity
                  key={r.type}
                  onPress={() =>
                    isMember &&
                    reactMutation.mutate({
                      postId: post.id,
                      reactionType: r.type,
                    })
                  }
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 3,
                    paddingHorizontal: 8,
                    paddingVertical: 4,
                    borderRadius: Radius.pill,
                    backgroundColor:
                      post.my_reaction === r.type
                        ? Colors.greenLight
                        : Colors.ivoryDeep,
                    borderWidth: 1,
                    borderColor:
                      post.my_reaction === r.type
                        ? Colors.greenBorder
                        : Colors.border,
                  }}
                >
                  <Text style={{ fontSize: 11 }}>{rt?.emoji ?? "👍"}</Text>
                  <Text
                    style={{
                      fontSize: 10,
                      fontWeight: "700",
                      color:
                        post.my_reaction === r.type
                          ? Colors.green
                          : Colors.textSecondary,
                    }}
                  >
                    {r.count}
                  </Text>
                </TouchableOpacity>
              );
            })}

            {/* Add reaction — always a plain "+" so it never mirrors the
                user's current reaction emoji (which looked like a duplicate
                of the summary chip, #10). Picker opens on tap. */}
            {isMember && (
              <TouchableOpacity
                onPress={() =>
                  setReactionTarget(reactionTarget === post.id ? null : post.id)
                }
                accessibilityLabel={
                  post.my_reaction ? "Change your reaction" : "Add a reaction"
                }
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 3,
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  borderRadius: Radius.pill,
                  borderWidth: 1,
                  borderColor: Colors.border,
                }}
              >
                <Text
                  style={{
                    fontSize: 14,
                    lineHeight: 16,
                    color: Colors.textSecondary,
                  }}
                >
                  +
                </Text>
              </TouchableOpacity>
            )}

            {/* Spacer */}
            <View style={{ flex: 1 }} />

            {/* Comment count */}
            <TouchableOpacity
              onPress={() =>
                setExpandedPost(expandedPost === post.id ? null : post.id)
              }
              style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
            >
              <MessageCircle
                color={
                  expandedPost === post.id ? Colors.green : Colors.textMuted
                }
                size={14}
                strokeWidth={1.8}
              />
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: "600",
                  color:
                    expandedPost === post.id
                      ? Colors.green
                      : Colors.textSecondary,
                }}
              >
                {post.comment_count || 0}{" "}
                {post.comment_count === 1 ? "reply" : "replies"}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Reaction picker */}
          {reactionTarget === post.id && (
            <View
              style={{
                flexDirection: "row",
                gap: 6,
                paddingHorizontal: 14,
                paddingBottom: 10,
                flexWrap: "wrap",
              }}
            >
              {REACTION_TYPES.map((rt) => (
                <TouchableOpacity
                  key={rt.key}
                  onPress={() =>
                    reactMutation.mutate({
                      postId: post.id,
                      reactionType: rt.key,
                    })
                  }
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 4,
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    borderRadius: Radius.pill,
                    backgroundColor:
                      post.my_reaction === rt.key
                        ? Colors.greenLight
                        : Colors.ivoryDeep,
                    borderWidth: 1,
                    borderColor:
                      post.my_reaction === rt.key
                        ? Colors.greenBorder
                        : Colors.border,
                  }}
                >
                  <Text style={{ fontSize: 14 }}>{rt.emoji}</Text>
                  <Text
                    style={{
                      fontSize: 10,
                      fontWeight: "600",
                      color: Colors.textSecondary,
                    }}
                  >
                    {rt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* Comments expanded */}
          {expandedPost === post.id && (
            <View
              style={{
                borderTopWidth: 1,
                borderTopColor: Colors.divider,
                padding: 12,
              }}
            >
              {comments.length === 0 && (
                <Text
                  style={{
                    fontSize: 12,
                    color: Colors.textMuted,
                    textAlign: "center",
                    paddingVertical: 8,
                  }}
                >
                  No replies yet
                </Text>
              )}
              {comments.map((c) => (
                <View
                  key={c.id}
                  style={{ flexDirection: "row", marginBottom: 10 }}
                >
                  <PressableUser userId={c.user_id}>
                    <UserAvatar
                      uri={c.author_avatar}
                      name={c.author_name}
                      size={28}
                    />
                  </PressableUser>
                  <View
                    style={{
                      flex: 1,
                      marginLeft: 8,
                      backgroundColor: Colors.ivoryDeep,
                      borderRadius: Radius.md,
                      padding: 10,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        marginBottom: 2,
                      }}
                    >
                      <PressableUser userId={c.user_id}>
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: "700",
                            color: Colors.textPrimary,
                          }}
                        >
                          {c.author_name}
                        </Text>
                      </PressableUser>
                      <TouchableOpacity
                        onPress={() => openCommunityCommentMenu(c)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        accessibilityRole="button"
                        accessibilityLabel="Comment options"
                        style={{ padding: 2 }}
                      >
                        <MoreHorizontal size={14} color={Colors.textMuted} strokeWidth={2} />
                      </TouchableOpacity>
                    </View>
                    {editingCommentId === c.id ? (
                      <View style={{ gap: 6, marginTop: 4 }}>
                        <TextInput
                          value={editingCommentText}
                          onChangeText={setEditingCommentText}
                          multiline
                          autoFocus
                          style={{
                            backgroundColor: Colors.white,
                            borderRadius: Radius.sm,
                            paddingHorizontal: 10,
                            paddingVertical: 7,
                            fontSize: 13,
                            color: Colors.textPrimary,
                            borderWidth: 1,
                            borderColor: Colors.border,
                          }}
                        />
                        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
                          <TouchableOpacity
                            onPress={() => {
                              setEditingCommentId(null);
                              setEditingCommentText("");
                            }}
                            style={{ paddingHorizontal: 8, paddingVertical: 5 }}
                          >
                            <Text style={{ fontSize: 11.5, color: Colors.textSecondary, fontWeight: "600" }}>
                              Cancel
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            disabled={!editingCommentText.trim() || editCommentMutation.isPending}
                            onPress={() =>
                              editCommentMutation.mutate({
                                commentId: c.id,
                                text: editingCommentText.trim(),
                              })
                            }
                            style={{
                              backgroundColor: Colors.green,
                              paddingHorizontal: 10,
                              paddingVertical: 5,
                              borderRadius: Radius.sm,
                            }}
                          >
                            <Text style={{ fontSize: 11.5, color: Colors.ivory, fontWeight: "700" }}>
                              {editCommentMutation.isPending ? "Saving…" : "Save"}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    ) : (
                      <Text
                        style={{
                          fontSize: 13,
                          color: Colors.textPrimary,
                          lineHeight: 19,
                        }}
                      >
                        {c.comment_text}
                      </Text>
                    )}
                    <AttachedPhotos photos={c.image_urls || []} />
                    <Text
                      style={{
                        fontSize: 10,
                        color: Colors.textMuted,
                        marginTop: 3,
                      }}
                    >
                      {c.time_ago}
                      {c.edited_at ? " · edited" : ""}
                    </Text>
                  </View>
                </View>
              ))}
              {isMember && (
                <PhotoAttachments
                  photos={commentPhotos}
                  onChange={setCommentPhotos}
                  onBusy={setPhotoBusy}
                  disabled={commentMutation.isPending}
                />
              )}
              {/* Comment input */}
              {isMember && (
                <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
                  <TextInput
                    style={{
                      flex: 1,
                      backgroundColor: Colors.ivoryDeep,
                      borderRadius: Radius.md,
                      paddingHorizontal: 12,
                      paddingVertical: 9,
                      fontSize: 13,
                      color: Colors.textPrimary,
                      borderWidth: 1,
                      borderColor: Colors.border,
                    }}
                    placeholder="Write a reply…"
                    placeholderTextColor={Colors.textMuted}
                    value={commentText}
                    onChangeText={setCommentText}
                  />
                  <TouchableOpacity
                    onPress={() =>
                      (commentText.trim() || commentPhotos.length) &&
                      commentMutation.mutate({
                        postId: post.id,
                        text: commentText,
                      })
                    }
                    disabled={
                      photoBusy ||
                      commentMutation.isPending ||
                      (!commentText.trim() && !commentPhotos.length)
                    }
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 18,
                      backgroundColor: commentText.trim()
                        ? Colors.green
                        : Colors.border,
                      justifyContent: "center",
                      alignItems: "center",
                    }}
                  >
                    <Send color={Colors.ivory} size={15} strokeWidth={2} />
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}
        </View>
      )}
    />
  );

  const renderChat = () => {
    // The detail query already lists the hosts and moderators. The full member
    // list is only loaded on the MEMBERS tab, so it cannot drive these badges.
    const memberRoles = new Map(
      moderators.map((m) => [Number(m.id), m.role]),
    );
    const canSendChat = Boolean(chatText.trim() || chatPhotos.length > 0);

    return (
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: Colors.ivory }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 130 : 100}
      >
        <ScrollView
          ref={chatListRef}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            paddingHorizontal: 14,
            paddingTop: 12,
            paddingBottom: 18,
          }}
          onContentSizeChange={() =>
            chatListRef.current?.scrollToEnd?.({ animated: false })
          }
        >
          {messages.map((msg, idx) => {
            const isOwn = isMine(msg.user_id);
            const prevMsg = messages[idx - 1];
            const nextMsg = messages[idx + 1];
            const dayLabel = formatChatDayLabel(msg.created_at);
            const prevDayLabel = prevMsg
              ? formatChatDayLabel(prevMsg.created_at)
              : "";
            const showDateDivider = dayLabel && dayLabel !== prevDayLabel;
            const sameSenderAsPrev =
              !showDateDivider && prevMsg?.user_id === msg.user_id;
            const sameSenderAsNext =
              nextMsg &&
              formatChatDayLabel(nextMsg.created_at) === dayLabel &&
              nextMsg.user_id === msg.user_id;
            const showName = !isOwn && !sameSenderAsPrev;
            const showAvatar = !isOwn && !sameSenderAsNext;
            const senderRole = memberRoles.get(Number(msg.user_id));
            const isLeader =
              !isOwn && (senderRole === "admin" || senderRole === "moderator");
            const photos = msg.image_urls?.length
              ? msg.image_urls
              : msg.image_url
                ? [msg.image_url]
                : [];
            const timeLabel = new Date(msg.created_at).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            });

            return (
              <React.Fragment key={msg.id}>
                {showDateDivider && (
                  <View
                    style={{
                      alignItems: "center",
                      marginTop: idx === 0 ? 2 : 14,
                      marginBottom: 12,
                    }}
                  >
                    <View
                      style={{
                        backgroundColor: "#EAE4DA",
                        borderRadius: Radius.pill,
                        paddingHorizontal: 12,
                        paddingVertical: 4,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 9.5,
                          fontWeight: "700",
                          letterSpacing: 1.3,
                          color: Colors.textSecondary,
                        }}
                      >
                        {dayLabel}
                      </Text>
                    </View>
                  </View>
                )}

                <TouchableOpacity
                  activeOpacity={0.88}
                  onLongPress={() => handleChatLongPress(msg)}
                  style={{
                    width: "100%",
                    flexDirection: isOwn ? "row-reverse" : "row",
                    alignItems: "flex-end",
                    marginBottom: sameSenderAsNext ? 4 : 12,
                    gap: 8,
                  }}
                >
                  {!isOwn && (
                    <View style={{ width: 30, height: 30 }}>
                      {showAvatar ? (
                        <PressableUser userId={msg.user_id}>
                          <UserAvatar
                            uri={msg.sender_avatar}
                            name={msg.sender_name}
                            size={30}
                            borderWidth={isLeader ? 1.5 : 0}
                            borderColor={Colors.gold}
                          />
                        </PressableUser>
                      ) : null}
                    </View>
                  )}

                  <View style={{ maxWidth: "78%" }}>
                    {showName && (
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 6,
                          marginBottom: 4,
                          marginLeft: 4,
                        }}
                      >
                        <PressableUser userId={msg.user_id}>
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: "700",
                              color: Colors.textSecondary,
                            }}
                          >
                            {msg.sender_name}
                          </Text>
                        </PressableUser>
                        {isLeader && (
                          <View
                            style={{
                              backgroundColor: "rgba(201, 168, 76, 0.18)",
                              borderRadius: Radius.pill,
                              paddingHorizontal: 6,
                              paddingVertical: 1.5,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 8,
                                fontWeight: "800",
                                letterSpacing: 0.8,
                                color: "#9B7A26",
                              }}
                            >
                              {senderRole === "admin" ? "HOST" : "MOD"}
                            </Text>
                          </View>
                        )}
                      </View>
                    )}

                    <View
                      style={{
                        backgroundColor: isOwn ? Colors.green : Colors.white,
                        borderRadius: 18,
                        borderBottomRightRadius: isOwn
                          ? sameSenderAsNext
                            ? 14
                            : 5
                          : 18,
                        borderBottomLeftRadius: isOwn
                          ? 18
                          : sameSenderAsNext
                            ? 14
                            : 5,
                        paddingHorizontal: photos.length ? 8 : 13,
                        paddingTop: photos.length ? 8 : 10,
                        paddingBottom: 8,
                        borderWidth: isOwn ? 0 : 1,
                        borderColor: Colors.border,
                        borderLeftWidth: isLeader ? 2.5 : isOwn ? 0 : 1,
                        borderLeftColor: isLeader ? Colors.gold : Colors.border,
                        ...Shadow.card,
                      }}
                    >
                      {photos.length > 0 && (
                        <View style={{ marginBottom: msg.message_text ? 6 : 2 }}>
                          <AttachedPhotos photos={photos} />
                        </View>
                      )}
                      {msg.message_text ? (
                        <Text
                          style={{
                            fontSize: 14,
                            color: isOwn ? Colors.ivory : Colors.textPrimary,
                            lineHeight: 20,
                            paddingHorizontal: photos.length ? 4 : 0,
                          }}
                        >
                          {msg.message_text}
                        </Text>
                      ) : null}
                      <Text
                        style={{
                          fontSize: 9.5,
                          fontWeight: "600",
                          color: isOwn
                            ? "rgba(229, 198, 117, 0.85)"
                            : Colors.textMuted,
                          marginTop: 4,
                          paddingHorizontal: photos.length ? 4 : 0,
                          alignSelf: "flex-end",
                        }}
                      >
                        {timeLabel}
                      </Text>
                    </View>
                  </View>
                </TouchableOpacity>
              </React.Fragment>
            );
          })}

          {messages.length === 0 && (
            <View
              style={{
                paddingTop: 56,
                paddingHorizontal: 28,
                alignItems: "center",
              }}
            >
              <View
                style={{
                  width: 60,
                  height: 60,
                  borderRadius: 30,
                  backgroundColor: Colors.green,
                  borderWidth: 1.5,
                  borderColor: "rgba(201, 168, 76, 0.55)",
                  alignItems: "center",
                  justifyContent: "center",
                  marginBottom: 14,
                }}
              >
                <MessageCircle
                  color={Colors.gold}
                  size={24}
                  strokeWidth={1.7}
                />
              </View>
              <Text
                style={{
                  fontSize: 20,
                  fontWeight: "300",
                  fontStyle: "italic",
                  color: Colors.textPrimary,
                  textAlign: "center",
                }}
              >
                Welcome to the Lounge
              </Text>
              <Text
                style={{
                  fontSize: 13,
                  color: Colors.textSecondary,
                  marginTop: 6,
                  textAlign: "center",
                  lineHeight: 20,
                }}
              >
                {isMember
                  ? "Start the conversation — share tee times, course conditions, or trip plans."
                  : "Join this community to participate in the clubhouse chat."}
              </Text>
            </View>
          )}
        </ScrollView>

        {/* Floating attachment preview tray */}
        {isMember && chatPhotos.length > 0 && (
          <View style={{ paddingHorizontal: 16 }}>
            <PhotoAttachments
              photos={chatPhotos}
              onChange={setChatPhotos}
              onBusy={setPhotoBusy}
              disabled={sendChatMutation.isPending}
              hideTrigger
            />
          </View>
        )}

        {/* Elevated Floating Capsule Composer */}
        {isMember && (
          <View
            style={{
              paddingHorizontal: 14,
              paddingTop: 6,
              paddingBottom: Math.max(insets.bottom, 10) + 8,
              backgroundColor: Colors.ivory,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "flex-end",
                gap: 8,
                backgroundColor: Colors.white,
                borderRadius: 28,
                borderWidth: 1,
                borderColor: "#DDD6C9",
                paddingHorizontal: 8,
                paddingVertical: 6,
                ...Shadow.float,
              }}
            >
              <TouchableOpacity
                onPress={chatPhotoPicker.pick}
                disabled={
                  chatPhotoPicker.busy ||
                  sendChatMutation.isPending ||
                  chatPhotos.length >= 3
                }
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel="Attach photo"
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 19,
                  backgroundColor: Colors.ivory,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: chatPhotos.length >= 3 ? 0.45 : 1,
                }}
              >
                {chatPhotoPicker.busy ? (
                  <ActivityIndicator size="small" color={Colors.green} />
                ) : (
                  <ImageIcon color={Colors.green} size={18} strokeWidth={1.9} />
                )}
              </TouchableOpacity>

              <TextInput
                style={{
                  flex: 1,
                  paddingHorizontal: 4,
                  paddingVertical: Platform.OS === "ios" ? 9 : 7,
                  fontSize: 14,
                  color: Colors.textPrimary,
                  maxHeight: 108,
                }}
                placeholder={`Message ${community?.name || "the lounge"}…`}
                placeholderTextColor={Colors.textMuted}
                value={chatText}
                onChangeText={setChatText}
                multiline
              />

              <TouchableOpacity
                onPress={() =>
                  canSendChat && sendChatMutation.mutate(chatText.trim())
                }
                disabled={
                  photoBusy || sendChatMutation.isPending || !canSendChat
                }
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Send message"
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 19,
                  backgroundColor: canSendChat
                    ? Colors.green
                    : Colors.ivoryDeep,
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                {sendChatMutation.isPending ? (
                  <ActivityIndicator size="small" color={Colors.gold} />
                ) : (
                  <Send
                    color={canSendChat ? Colors.gold : Colors.textMuted}
                    size={16}
                    strokeWidth={2.1}
                  />
                )}
              </TouchableOpacity>
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
    );
  };

  const renderJoinRequests = () => {
    if (loadingJoinRequests) {
      return (
        <View
          style={{ flex: 1, justifyContent: "center", alignItems: "center" }}
        >
          <ActivityIndicator color={Colors.green} />
        </View>
      );
    }

    if (!joinRequests.length) {
      return (
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            alignItems: "center",
            paddingHorizontal: Spacing.screenH,
          }}
        >
          <Users color={Colors.textMuted} size={32} strokeWidth={1.5} />
          <Text
            style={{
              fontSize: 14,
              fontWeight: "600",
              color: Colors.textSecondary,
              marginTop: 12,
              textAlign: "center",
            }}
          >
            No pending join requests
          </Text>
        </View>
      );
    }

    return (
      <FlatList
        data={joinRequests}
        keyExtractor={(item) => `req-${item.id}`}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: Spacing.screenH,
          paddingTop: 14,
          paddingBottom: insets.bottom + 100,
        }}
        renderItem={({ item }) => (
          <View
            style={{
              backgroundColor: Colors.white,
              borderRadius: Radius.lg,
              padding: 14,
              marginBottom: 10,
              borderWidth: 1,
              borderColor: Colors.border,
              ...Shadow.card,
            }}
          >
            <TouchableOpacity
              onPress={() => openUserProfile(item.user_id)}
              style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
            >
              <UserAvatar uri={item.avatar} name={item.name} size={44} />
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: "700",
                    color: Colors.textPrimary,
                  }}
                >
                  {item.name}
                </Text>
                {item.home_club ? (
                  <Text
                    style={{
                      fontSize: 11,
                      color: Colors.textMuted,
                      marginTop: 2,
                    }}
                  >
                    {item.home_club}
                  </Text>
                ) : null}
              </View>
            </TouchableOpacity>
            <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
              <TouchableOpacity
                onPress={() =>
                  respondJoinRequestMutation.mutate({
                    requestId: item.id,
                    action: "accept",
                  })
                }
                disabled={respondJoinRequestMutation.isPending}
                style={{
                  flex: 1,
                  backgroundColor: Colors.green,
                  borderRadius: Radius.sm,
                  paddingVertical: 9,
                  alignItems: "center",
                }}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: "700",
                    color: Colors.ivory,
                    letterSpacing: 0.5,
                  }}
                >
                  ACCEPT
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() =>
                  respondJoinRequestMutation.mutate({
                    requestId: item.id,
                    action: "decline",
                  })
                }
                disabled={respondJoinRequestMutation.isPending}
                style={{
                  flex: 1,
                  borderWidth: 1,
                  borderColor: Colors.border,
                  borderRadius: Radius.sm,
                  paddingVertical: 9,
                  alignItems: "center",
                }}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: "700",
                    color: Colors.textSecondary,
                    letterSpacing: 0.5,
                  }}
                >
                  DECLINE
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      />
    );
  };

  const renderMembers = () => {
    const admins = members.filter((m) => m.role === "admin");
    const mods = members.filter((m) => m.role === "moderator");
    const regular = members.filter((m) => m.role === "member");
    const sections = [
      { title: "ADMIN & OWNER", data: admins },
      { title: "MODERATORS", data: mods },
      { title: `MEMBERS (${regular.length})`, data: regular },
    ].filter((s) => s.data.length > 0);

    return (
      <FlatList
        data={sections.flatMap((s) => [{ __header: s.title }, ...s.data])}
        keyExtractor={(item, i) =>
          item.__header ? `hdr-${i}` : `member-${item.id}`
        }
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: Spacing.screenH,
          paddingTop: 14,
          paddingBottom: insets.bottom + 100,
        }}
        renderItem={({ item }) => {
          if (item.__header) {
            return (
              <Text
                style={{
                  fontSize: 9,
                  fontWeight: "700",
                  letterSpacing: 1.5,
                  color: Colors.textMuted,
                  marginBottom: 8,
                  marginTop: 4,
                }}
              >
                {item.__header}
              </Text>
            );
          }
          return (
            <TouchableOpacity
              onPress={() => openUserProfile(item.id)}
              style={{
                backgroundColor: Colors.white,
                borderRadius: Radius.md,
                padding: 12,
                marginBottom: 8,
                flexDirection: "row",
                alignItems: "center",
                borderWidth: 1,
                borderColor: Colors.border,
                ...Shadow.card,
              }}
            >
              <UserAvatar uri={item.avatar} name={item.name} size={44} />
              <View style={{ flex: 1, marginLeft: 10 }}>
                <View
                  style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
                >
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: "700",
                      color: Colors.textPrimary,
                    }}
                  >
                    {item.name}
                  </Text>
                  {item.is_owner && (
                    <View
                      style={{
                        backgroundColor: Colors.green,
                        borderRadius: Radius.pill,
                        paddingHorizontal: 6,
                        paddingVertical: 2,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 7,
                          fontWeight: "700",
                          color: Colors.ivory,
                          letterSpacing: 0.8,
                        }}
                      >
                        OWNER
                      </Text>
                    </View>
                  )}
                  {item.role === "moderator" && (
                    <View
                      style={{
                        backgroundColor: Colors.purpleLight,
                        borderRadius: Radius.pill,
                        paddingHorizontal: 6,
                        paddingVertical: 2,
                        borderWidth: 1,
                        borderColor: Colors.purpleBorder,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 7,
                          fontWeight: "700",
                          color: Colors.purple,
                          letterSpacing: 0.8,
                        }}
                      >
                        MOD
                      </Text>
                    </View>
                  )}
                </View>
                {item.home_club && (
                  <Text
                    style={{
                      fontSize: 11,
                      color: Colors.textSecondary,
                      marginTop: 1,
                    }}
                  >
                    {item.home_club}
                  </Text>
                )}
              </View>
              {item.courses_played > 0 && (
                <View style={{ alignItems: "center" }}>
                  <Text
                    style={{
                      fontSize: 16,
                      fontWeight: "700",
                      color: Colors.green,
                    }}
                  >
                    {item.courses_played}
                  </Text>
                  <Text
                    style={{
                      fontSize: 7,
                      fontWeight: "700",
                      color: Colors.textMuted,
                      letterSpacing: 0.8,
                    }}
                  >
                    COURSES
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          );
        }}
      />
    );
  };

  const renderAbout = () => (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        paddingHorizontal: Spacing.screenH,
        paddingTop: 16,
        paddingBottom: insets.bottom + 100,
      }}
    >
      {/* Description */}
      <View
        style={{
          backgroundColor: Colors.white,
          borderRadius: Radius.lg,
          padding: 16,
          borderWidth: 1,
          borderColor: Colors.border,
          marginBottom: 14,
          ...Shadow.card,
        }}
      >
        <Text
          style={{
            fontSize: 9,
            fontWeight: "700",
            letterSpacing: 1.5,
            color: Colors.textMuted,
            marginBottom: 10,
          }}
        >
          ABOUT
        </Text>
        <Text
          style={{ fontSize: 14, color: Colors.textPrimary, lineHeight: 22 }}
        >
          {community.description}
        </Text>
      </View>

      {/* Badges */}
      <View
        style={{
          flexDirection: "row",
          gap: 8,
          marginBottom: 14,
          flexWrap: "wrap",
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
            backgroundColor: Colors.greenLight,
            borderRadius: Radius.pill,
            paddingHorizontal: 12,
            paddingVertical: 7,
            borderWidth: 1,
            borderColor: Colors.greenBorder,
          }}
        >
          {community.community_type === "private" ? (
            <Lock color={Colors.green} size={11} strokeWidth={2} />
          ) : (
            <Globe color={Colors.green} size={11} strokeWidth={1.8} />
          )}
          <Text
            style={{ fontSize: 10, fontWeight: "700", color: Colors.green }}
          >
            {community.community_type === "private" ? "PRIVATE" : "PUBLIC"}
          </Text>
        </View>
        {community.category && (
          <View
            style={{
              backgroundColor: Colors.purpleLight,
              borderRadius: Radius.pill,
              paddingHorizontal: 12,
              paddingVertical: 7,
              borderWidth: 1,
              borderColor: Colors.purpleBorder,
            }}
          >
            <Text
              style={{ fontSize: 10, fontWeight: "700", color: Colors.purple }}
            >
              {communityCategoryLabel(community.category).toUpperCase()}
            </Text>
          </View>
        )}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
            backgroundColor: Colors.ivoryDeep,
            borderRadius: Radius.pill,
            paddingHorizontal: 12,
            paddingVertical: 7,
            borderWidth: 1,
            borderColor: Colors.border,
          }}
        >
          <Users color={Colors.textSecondary} size={11} strokeWidth={1.8} />
          <Text
            style={{
              fontSize: 10,
              fontWeight: "700",
              color: Colors.textSecondary,
            }}
          >
            {community.member_count} MEMBERS
          </Text>
        </View>
      </View>

      {/* Rules */}
      {community.rules?.length > 0 && (
        <View
          style={{
            backgroundColor: Colors.white,
            borderRadius: Radius.lg,
            padding: 16,
            borderWidth: 1,
            borderColor: Colors.border,
            marginBottom: 14,
            ...Shadow.card,
          }}
        >
          <Text
            style={{
              fontSize: 9,
              fontWeight: "700",
              letterSpacing: 1.5,
              color: Colors.textMuted,
              marginBottom: 12,
            }}
          >
            COMMUNITY RULES
          </Text>
          {community.rules.map((rule, i) => (
            <View
              key={i}
              style={{ flexDirection: "row", gap: 10, marginBottom: 10 }}
            >
              <View
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 11,
                  backgroundColor: Colors.green,
                  justifyContent: "center",
                  alignItems: "center",
                  flexShrink: 0,
                  marginTop: 1,
                }}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: "700",
                    color: Colors.ivory,
                  }}
                >
                  {i + 1}
                </Text>
              </View>
              <Text
                style={{
                  flex: 1,
                  fontSize: 13,
                  color: Colors.textPrimary,
                  lineHeight: 20,
                }}
              >
                {rule}
              </Text>
            </View>
          ))}
        </View>
      )}

      {/* Tags */}
      {community.tags?.length > 0 && (
        <View
          style={{
            backgroundColor: Colors.white,
            borderRadius: Radius.lg,
            padding: 16,
            borderWidth: 1,
            borderColor: Colors.border,
            marginBottom: 14,
            ...Shadow.card,
          }}
        >
          <Text
            style={{
              fontSize: 9,
              fontWeight: "700",
              letterSpacing: 1.5,
              color: Colors.textMuted,
              marginBottom: 10,
            }}
          >
            TAGS
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {community.tags.map((tag) => (
              <View
                key={tag}
                style={{
                  backgroundColor: Colors.ivoryDeep,
                  borderRadius: Radius.pill,
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderWidth: 1,
                  borderColor: Colors.border,
                }}
              >
                <Text
                  style={{
                    fontSize: 11,
                    color: Colors.textSecondary,
                    fontWeight: "600",
                  }}
                >
                  #{tag}
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}

      {/* Moderators */}
      {moderators.length > 0 && (
        <View
          style={{
            backgroundColor: Colors.white,
            borderRadius: Radius.lg,
            padding: 16,
            borderWidth: 1,
            borderColor: Colors.border,
            marginBottom: 14,
            ...Shadow.card,
          }}
        >
          <Text
            style={{
              fontSize: 9,
              fontWeight: "700",
              letterSpacing: 1.5,
              color: Colors.textMuted,
              marginBottom: 12,
            }}
          >
            MODERATION TEAM
          </Text>
          {moderators.map((mod) => (
            <PressableUser
              key={mod.id}
              userId={mod.id}
              style={{
                flexDirection: "row",
                alignItems: "center",
                marginBottom: 10,
              }}
            >
              <UserAvatar uri={mod.avatar} name={mod.name} size={36} />
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: "700",
                    color: Colors.textPrimary,
                  }}
                >
                  {mod.name}
                </Text>
                {mod.home_club && (
                  <Text style={{ fontSize: 11, color: Colors.textSecondary }}>
                    {mod.home_club}
                  </Text>
                )}
              </View>
              <View
                style={{
                  backgroundColor:
                    mod.role === "admin"
                      ? Colors.greenLight
                      : Colors.purpleLight,
                  borderRadius: Radius.pill,
                  paddingHorizontal: 8,
                  paddingVertical: 4,
                  borderWidth: 1,
                  borderColor:
                    mod.role === "admin"
                      ? Colors.greenBorder
                      : Colors.purpleBorder,
                }}
              >
                <Text
                  style={{
                    fontSize: 8,
                    fontWeight: "700",
                    color: mod.role === "admin" ? Colors.green : Colors.purple,
                  }}
                >
                  {mod.role === "admin" ? "OWNER" : "MOD"}
                </Text>
              </View>
            </PressableUser>
          ))}
        </View>
      )}
    </ScrollView>
  );

  // ── Main render ───────────────────────────────────────────────────────────
  const isChatTab = tab === "CHAT";

  return (
    <View style={{ flex: 1, backgroundColor: Colors.ivory }}>
      <ScreenStatusBar style="light" />
      {/* ── Header: Compact Clubhouse Lounge bar on CHAT; full cover elsewhere ── */}
      {isChatTab ? (
        <View
          style={{
            backgroundColor: Colors.green,
            paddingTop: insets.top + 8,
            paddingBottom: 14,
            paddingHorizontal: 14,
            borderBottomLeftRadius: 24,
            borderBottomRightRadius: 24,
            ...Shadow.float,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
            }}
          >
            <TouchableOpacity
              onPress={() => router.back()}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Back"
              style={{
                width: 36,
                height: 36,
                borderRadius: 18,
                backgroundColor: "rgba(245, 241, 235, 0.12)",
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              <ChevronLeft color={Colors.ivory} size={20} strokeWidth={2} />
            </TouchableOpacity>

            <View
              style={{
                width: 38,
                height: 38,
                borderRadius: 12,
                overflow: "hidden",
                backgroundColor: "rgba(201, 168, 76, 0.18)",
                borderWidth: 1,
                borderColor: "rgba(201, 168, 76, 0.45)",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {community.cover_photo_url ? (
                <Image
                  source={{ uri: community.cover_photo_url }}
                  style={{ width: 38, height: 38 }}
                  contentFit="cover"
                />
              ) : (
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: "800",
                    color: Colors.gold,
                  }}
                >
                  {communityInitials(community.name)}
                </Text>
              )}
            </View>

            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                numberOfLines={1}
                style={{
                  fontSize: 18,
                  fontWeight: "400",
                  fontStyle: "italic",
                  color: Colors.ivory,
                  lineHeight: 22,
                }}
              >
                {community.name}
              </Text>
              <Text
                numberOfLines={1}
                style={{
                  fontSize: 11,
                  fontWeight: "600",
                  color: "rgba(229, 198, 117, 0.9)",
                  marginTop: 1,
                }}
              >
                {community.member_count?.toLocaleString() || 0} Members ·{" "}
                {community.community_type === "private"
                  ? "Private Club"
                  : "Open Club"}
              </Text>
            </View>

            {isMember && (
              <TouchableOpacity
                onPress={() => muteMutation.mutate(!community.muted)}
                disabled={muteMutation.isPending}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel={
                  community.muted
                    ? "Unmute community notifications"
                    : "Mute community notifications"
                }
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 18,
                  backgroundColor: community.muted
                    ? "rgba(201, 168, 76, 0.22)"
                    : "rgba(245, 241, 235, 0.12)",
                  borderWidth: community.muted ? 1 : 0,
                  borderColor: "rgba(201, 168, 76, 0.45)",
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                {community.muted ? (
                  <BellOff color={Colors.gold} size={16} strokeWidth={2} />
                ) : (
                  <Bell color={Colors.ivory} size={16} strokeWidth={1.9} />
                )}
              </TouchableOpacity>
            )}

            {/* Members only: a "..." button must never join a visitor. */}
            {isMember && (
            <TouchableOpacity
              onPress={handleJoin}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Community options"
              style={{
                width: 36,
                height: 36,
                borderRadius: 18,
                backgroundColor: "rgba(245, 241, 235, 0.12)",
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              <MoreHorizontal color={Colors.ivory} size={18} strokeWidth={1.9} />
            </TouchableOpacity>
            )}
          </View>
        </View>
      ) : (
      <View
        style={{
          minHeight: 180 + insets.top,
          paddingTop: insets.top + 54,
          justifyContent: "flex-end",
          backgroundColor: Colors.green,
        }}
      >
        {community.cover_photo_url && (
          <Image
            source={{ uri: community.cover_photo_url }}
            style={{ ...fill, top: 0 }}
            contentFit="cover"
          />
        )}
        {/* Dark overlay */}
        <View style={{ ...fill, backgroundColor: "rgba(27,40,34,0.55)" }} />

        {/* Back + menu */}
        <View
          style={{
            position: "absolute",
            top: insets.top + 10,
            left: Spacing.screenH,
            right: Spacing.screenH,
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <TouchableOpacity
            onPress={() => router.back()}
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              backgroundColor: "rgba(0,0,0,0.4)",
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <ChevronLeft color={Colors.ivory} size={20} strokeWidth={1.8} />
          </TouchableOpacity>
          {isMember && (
          <TouchableOpacity
            onPress={handleJoin}
            accessibilityRole="button"
            accessibilityLabel="Community options"
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              backgroundColor: "rgba(0,0,0,0.4)",
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <MoreHorizontal color={Colors.ivory} size={18} strokeWidth={1.8} />
          </TouchableOpacity>
          )}
        </View>

        {/* Community name + info on cover */}
        <View
          style={{ paddingHorizontal: Spacing.screenH, paddingBottom: 16 }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              marginBottom: 4,
            }}
          >
            {community.community_type === "private" ? (
              <Lock color="rgba(245,241,235,0.75)" size={11} strokeWidth={2} />
            ) : (
              <Globe
                color="rgba(245,241,235,0.75)"
                size={11}
                strokeWidth={1.8}
              />
            )}
            <Text
              style={{
                fontSize: 10,
                fontWeight: "700",
                letterSpacing: 1.2,
                color: "rgba(245,241,235,0.75)",
              }}
            >
              {communityCategoryLabel(community.category)?.toUpperCase() ?? "COMMUNITY"}
            </Text>
          </View>
          <Text
            style={{
              fontSize: 20,
              fontWeight: "700",
              color: Colors.ivory,
              lineHeight: 26,
            }}
            numberOfLines={2}
          >
            {community.name}
          </Text>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              marginTop: 6,
            }}
          >
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
            >
              <Users
                color="rgba(245,241,235,0.75)"
                size={12}
                strokeWidth={1.8}
              />
              <Text
                style={{
                  fontSize: 11,
                  color: "rgba(245,241,235,0.85)",
                  fontWeight: "600",
                }}
              >
                {community.member_count?.toLocaleString()} members
              </Text>
            </View>
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
            >
              <MessageCircle
                color="rgba(245,241,235,0.75)"
                size={12}
                strokeWidth={1.8}
              />
              <Text
                style={{
                  fontSize: 11,
                  color: "rgba(245,241,235,0.85)",
                  fontWeight: "600",
                }}
              >
                {community.post_count || 0} posts
              </Text>
            </View>
          </View>
        </View>
      </View>
      )}

      {/* ── Info bar: join + floating segmented tabs ─────────────────────── */}
      <View
        style={{
          backgroundColor: isChatTab ? Colors.ivory : Colors.white,
          borderBottomWidth: isChatTab ? 0 : 1,
          borderBottomColor: Colors.border,
        }}
      >
        {/* Join / member row (hidden on compact CHAT tab when already a member) */}
        {(!isChatTab || !isMember) && (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            paddingHorizontal: Spacing.screenH,
            paddingTop: 12,
            paddingBottom: 10,
            gap: 10,
          }}
        >
          <View style={{ flex: 1 }}>
            {myRole && (
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 5 }}
              >
                <CheckCircle color={Colors.green} size={13} strokeWidth={2} />
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: "700",
                    color: Colors.green,
                  }}
                >
                  {myRole === "admin"
                    ? "Owner"
                    : myRole === "moderator"
                      ? "Moderator"
                      : "Member"}
                </Text>
              </View>
            )}
          </View>

          {isMember && (
            <TouchableOpacity
              onPress={() => muteMutation.mutate(!community.muted)}
              disabled={muteMutation.isPending}
              accessibilityRole="button"
              accessibilityLabel={
                community.muted
                  ? "Unmute community notifications"
                  : "Mute community notifications"
              }
              style={{
                paddingHorizontal: 14,
                paddingVertical: 8,
                borderRadius: Radius.pill,
                borderWidth: 1,
                borderColor: community.muted ? Colors.green : Colors.border,
                backgroundColor: community.muted
                  ? Colors.greenLight
                  : Colors.white,
                opacity: muteMutation.isPending ? 0.6 : 1,
              }}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: "700",
                  letterSpacing: 1,
                  color: community.muted ? Colors.green : Colors.textSecondary,
                }}
              >
                {community.muted ? "MUTED" : "MUTE"}
              </Text>
            </TouchableOpacity>
          )}
          {myRole === "admin" && community.community_type === "private" ? (
            <TouchableOpacity
              onPress={() => router.push(`/communities/${commId}/invite`)}
              style={{
                paddingHorizontal: 16,
                paddingVertical: 9,
                borderRadius: Radius.pill,
                backgroundColor: Colors.greenLight,
                borderWidth: 1,
                borderColor: Colors.greenBorder,
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
              }}
            >
              <UserPlus color={Colors.green} size={12} strokeWidth={2} />
              <Text
                style={{
                  fontSize: 10,
                  fontWeight: "700",
                  letterSpacing: 1,
                  color: Colors.green,
                }}
              >
                INVITE
              </Text>
            </TouchableOpacity>
          ) : null}

          {invitePending && !isMember && pendingInviteId ? (
            <View style={{ flexDirection: "row", gap: 8 }}>
              <TouchableOpacity
                onPress={() =>
                  respondInviteMutation.mutate({
                    inviteId: pendingInviteId,
                    action: "accept",
                  })
                }
                disabled={respondInviteMutation.isPending}
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 9,
                  borderRadius: Radius.pill,
                  backgroundColor: Colors.green,
                  minWidth: 90,
                  alignItems: "center",
                }}
              >
                <Text
                  style={{
                    fontSize: 10,
                    fontWeight: "700",
                    letterSpacing: 1,
                    color: Colors.ivory,
                  }}
                >
                  ACCEPT
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() =>
                  respondInviteMutation.mutate({
                    inviteId: pendingInviteId,
                    action: "decline",
                  })
                }
                disabled={respondInviteMutation.isPending}
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 9,
                  borderRadius: Radius.pill,
                  borderWidth: 1,
                  borderColor: Colors.border,
                  minWidth: 90,
                  alignItems: "center",
                }}
              >
                <Text
                  style={{
                    fontSize: 10,
                    fontWeight: "700",
                    letterSpacing: 1,
                    color: Colors.textSecondary,
                  }}
                >
                  DECLINE
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              onPress={handleJoin}
              disabled={joinMutation.isPending || joinRequestPending}
              style={{
                paddingHorizontal: 20,
                paddingVertical: 9,
                borderRadius: Radius.pill,
                backgroundColor:
                  isMember || joinRequestPending ? "transparent" : Colors.green,
                borderWidth: 1,
                borderColor:
                  isMember || joinRequestPending ? Colors.border : Colors.green,
                minWidth: 120,
                minHeight: 34,
                alignItems: "center",
                justifyContent: "center",
                opacity: joinRequestPending ? 0.7 : 1,
              }}
            >
              {joinMutation.isPending ? (
                <ActivityIndicator
                  size="small"
                  color={isMember ? Colors.green : Colors.ivory}
                />
              ) : (
                <Text
                  style={{
                    fontSize: 10,
                    fontWeight: "700",
                    letterSpacing: 1,
                    color:
                      isMember || joinRequestPending
                        ? Colors.textSecondary
                        : Colors.ivory,
                  }}
                >
                  {isMember
                    ? "LEAVE"
                    : joinRequestPending
                      ? "REQUESTED"
                      : community.community_type === "private"
                        ? "REQUEST TO JOIN"
                        : "JOIN COMMUNITY"}
                </Text>
              )}
            </TouchableOpacity>
          )}
        </View>
        )}

        {/* Segmented pill tab bar */}
        <View
          style={{
            paddingHorizontal: 14,
            paddingTop: isChatTab && isMember ? 10 : 4,
            paddingBottom: 10,
          }}
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0 }}
            contentContainerStyle={{
              backgroundColor: "#EAE4DA",
              borderRadius: Radius.pill,
              borderWidth: 1,
              borderColor: "#DFD8CC",
              padding: 4,
              gap: 4,
              flexGrow: 1,
            }}
          >
            {visibleTabs.map((t) => {
              const active = tab === t;
              return (
                <TouchableOpacity
                  key={t}
                  onPress={() => setTab(t)}
                  activeOpacity={0.78}
                  style={{
                    flex: 1,
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: Radius.pill,
                    backgroundColor: active ? Colors.green : "transparent",
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 5,
                    ...(active ? Shadow.card : {}),
                  }}
                >
                  <Text
                    style={{
                      fontSize: 10,
                      fontWeight: "700",
                      letterSpacing: 1,
                      color: active ? Colors.ivory : Colors.textSecondary,
                    }}
                  >
                    {t}
                  </Text>
                  {t === "REQUESTS" && pendingCount > 0 ? (
                    <View
                      style={{
                        minWidth: 16,
                        minHeight: 16,
                        borderRadius: 9,
                        backgroundColor: Colors.error,
                        paddingHorizontal: 5,
                        paddingVertical: 1,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text
                        maxFontSizeMultiplier={1.2}
                        style={{
                          fontSize: 9,
                          fontWeight: "700",
                          color: Colors.white,
                        }}
                      >
                        {pendingCount > 99 ? "99+" : pendingCount}
                      </Text>
                    </View>
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      </View>

      {/* ── Tab content ──────────────────────────────────────────────────── */}
      <View style={{ flex: 1 }}>
        {tab === "DISCUSSION" && (
          <>
            {loadingPosts ? (
              <View
                style={{
                  flex: 1,
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                <ActivityIndicator color={Colors.green} />
              </View>
            ) : (
              renderDiscussion()
            )}

            {/* Post composer */}
            {isMember && (
              <View
                style={{
                  backgroundColor: Colors.white,
                  borderTopWidth: 1,
                  borderTopColor: Colors.border,
                }}
              >
                {composerOpen ? (
                  <View
                    style={{ padding: 14, paddingBottom: insets.bottom + 14 }}
                  >
                    {/* Post type chips */}
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      style={{ flexGrow: 0, marginBottom: 10 }}
                    >
                      <View style={{ flexDirection: "row", gap: 6 }}>
                        {POST_TYPES.map((pt) => (
                          <TouchableOpacity
                            key={pt.key}
                            onPress={() => setPostType(pt.key)}
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 4,
                              paddingHorizontal: 10,
                              paddingVertical: 5,
                              borderRadius: Radius.pill,
                              backgroundColor:
                                postType === pt.key
                                  ? Colors.green
                                  : Colors.ivoryDeep,
                              borderWidth: 1,
                              borderColor:
                                postType === pt.key
                                  ? Colors.green
                                  : Colors.border,
                            }}
                          >
                            <Text style={{ fontSize: 11 }}>{pt.emoji}</Text>
                            <Text
                              style={{
                                fontSize: 10,
                                fontWeight: "700",
                                color:
                                  postType === pt.key
                                    ? Colors.ivory
                                    : Colors.textSecondary,
                              }}
                            >
                              {pt.label}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </ScrollView>
                    <TextInput
                      style={{
                        backgroundColor: Colors.ivory,
                        borderRadius: Radius.md,
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                        fontSize: 14,
                        color: Colors.textPrimary,
                        borderWidth: 1,
                        borderColor: Colors.border,
                        marginBottom: 8,
                      }}
                      placeholder="Title (optional)"
                      placeholderTextColor={Colors.textMuted}
                      value={postTitle}
                      onChangeText={setPostTitle}
                    />
                    <TextInput
                      style={{
                        backgroundColor: Colors.ivory,
                        borderRadius: Radius.md,
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                        fontSize: 14,
                        color: Colors.textPrimary,
                        borderWidth: 1,
                        borderColor: Colors.border,
                        minHeight: 90,
                        textAlignVertical: "top",
                      }}
                      placeholder="What's on your mind?"
                      placeholderTextColor={Colors.textMuted}
                      value={postText}
                      onChangeText={setPostText}
                      multiline
                    />
                    <PhotoAttachments
                      photos={postPhotos}
                      onChange={setPostPhotos}
                      onBusy={setPhotoBusy}
                      disabled={postMutation.isPending}
                    />
                    <View
                      style={{ flexDirection: "row", gap: 8, marginTop: 10 }}
                    >
                      <TouchableOpacity
                        onPress={() => setComposerOpen(false)}
                        style={{
                          flex: 1,
                          paddingVertical: 11,
                          borderRadius: Radius.sm,
                          borderWidth: 1,
                          borderColor: Colors.border,
                          alignItems: "center",
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: "700",
                            color: Colors.textSecondary,
                          }}
                        >
                          CANCEL
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() =>
                          (postText.trim() || postPhotos.length) &&
                          postMutation.mutate()
                        }
                        disabled={
                          photoBusy ||
                          postMutation.isPending ||
                          (!postText.trim() && !postPhotos.length)
                        }
                        style={{
                          flex: 2,
                          paddingVertical: 11,
                          borderRadius: Radius.sm,
                          backgroundColor: postText.trim()
                            ? Colors.green
                            : Colors.border,
                          alignItems: "center",
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: "700",
                            color: Colors.ivory,
                            letterSpacing: 0.5,
                          }}
                        >
                          POST TO COMMUNITY
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <TouchableOpacity
                    onPress={() => setComposerOpen(true)}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                      paddingHorizontal: Spacing.screenH,
                      paddingVertical: 12,
                      paddingBottom: insets.bottom + 12,
                    }}
                  >
                    <View
                      style={{
                        flex: 1,
                        backgroundColor: Colors.ivory,
                        borderRadius: Radius.pill,
                        paddingHorizontal: 14,
                        paddingVertical: 10,
                        borderWidth: 1,
                        borderColor: Colors.border,
                      }}
                    >
                      <Text style={{ fontSize: 14, color: Colors.textMuted }}>
                        Share something with the community…
                      </Text>
                    </View>
                    <View
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 19,
                        backgroundColor: Colors.green,
                        justifyContent: "center",
                        alignItems: "center",
                      }}
                    >
                      <Plus color={Colors.ivory} size={17} strokeWidth={2} />
                    </View>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </>
        )}

        {tab === "CHAT" && renderChat()}
        {tab === "MEMBERS" && renderMembers()}
        {tab === "REQUESTS" && renderJoinRequests()}
        {tab === "ABOUT" && renderAbout()}
      </View>
    </View>
  );
}

const fill = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 };
