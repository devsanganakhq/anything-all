import { invalidateAfter } from "@/utils/queryInvalidation";
import React, { useState, useRef } from "react";
import {
  View,
  Text,
  Modal,
  TextInput,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  Platform,
  Alert,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { X, Send, MoreHorizontal } from "lucide-react-native";
import KeyboardAvoidingAnimatedView from "@/components/KeyboardAvoidingAnimatedView";
import { Colors, Radius } from "@/constants/theme";
import { UserAvatar } from "@/components/UserAvatar";
import { PressableUser } from "@/components/PressableUser";
import { useKeyboardOverlap } from "@/utils/useKeyboardOverlap";
import { useMyProfileId } from "@/utils/useMyProfileId";

export function CommentsModal({ post, onClose, queryClient, filter }) {
  const insets = useSafeAreaInsets();
  const currentUserId = useMyProfileId();
  const containerRef = useRef(null);
  const keyboardOverlap = useKeyboardOverlap(containerRef);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editingText, setEditingText] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const flatRef = useRef(null);

  const { data: commentData, isLoading, refetch } = useQuery({
    queryKey: ["comments", post.id],
    queryFn: async () => {
      const res = await fetch(`/api/feed/comment?postId=${post.id}`);
      if (!res.ok) throw new Error("Failed to fetch comments");
      return res.json();
    },
  });

  const comments = commentData?.comments ?? [];

  const submitComment = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      const res = await fetch("/api/feed/comment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId: post.id, text: text.trim() }),
      });
      if (res.ok) {
        setText("");
        invalidateAfter("feed");
        setTimeout(() => flatRef.current?.scrollToEnd({ animated: true }), 300);
      } else {
        const errData = await res.json().catch(() => ({}));
        Alert.alert(
          "Could not post comment",
          errData?.error || "Please try again.",
        );
      }
    } catch (e) {
      console.error("Comment error", e);
      Alert.alert("Could not post comment", "Please check your connection and try again.");
    } finally {
      setSending(false);
    }
  };

  const saveEdit = async () => {
    if (!editingId || !editingText.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      const res = await fetch("/api/feed/comment", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commentId: editingId, text: editingText.trim() }),
      });
      if (!res.ok) throw new Error("Could not update comment");
      setEditingId(null);
      setEditingText("");
      await refetch();
      invalidateAfter("feed");
    } catch (e) {
      Alert.alert("Error", e?.message || "Could not update comment.");
    } finally {
      setSavingEdit(false);
    }
  };

  const deleteComment = async (commentId) => {
    try {
      const res = await fetch("/api/feed/comment", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commentId }),
      });
      if (!res.ok) throw new Error("Could not delete comment");
      await refetch();
      invalidateAfter("feed");
    } catch (e) {
      Alert.alert("Error", e?.message || "Could not delete comment.");
    }
  };

  const reportComment = async (commentId, reason) => {
    try {
      const res = await fetch("/api/feed/comment/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commentId, reason }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d?.error || "Could not report comment");
      }
      Alert.alert("Reported", "Thank you. Our team will review this comment.");
    } catch (e) {
      Alert.alert("Report Failed", e?.message || "Please try again.");
    }
  };

  const openCommentMenu = (item) => {
    const isOwn = currentUserId != null && String(item.user_id) === String(currentUserId);
    if (isOwn) {
      Alert.alert("Comment Options", undefined, [
        {
          text: "Edit Comment",
          onPress: () => {
            setEditingId(item.id);
            setEditingText(item.comment_text || "");
          },
        },
        {
          text: "Delete Comment",
          style: "destructive",
          onPress: () =>
            Alert.alert("Delete Comment", "Remove this comment?", [
              { text: "Cancel", style: "cancel" },
              {
                text: "Delete",
                style: "destructive",
                onPress: () => deleteComment(item.id),
              },
            ]),
        },
        { text: "Cancel", style: "cancel" },
      ]);
      return;
    }

    Alert.alert("Comment Options", undefined, [
      {
        text: "Report Comment",
        style: "destructive",
        onPress: () =>
          Alert.alert("Report Comment", "Why are you reporting this comment?", [
            { text: "Spam", onPress: () => reportComment(item.id, "spam") },
            {
              text: "Inappropriate Content",
              onPress: () => reportComment(item.id, "inappropriate"),
            },
            {
              text: "Misinformation",
              onPress: () => reportComment(item.id, "misinformation"),
            },
            {
              text: "Harassment",
              onPress: () => reportComment(item.id, "harassment"),
            },
            { text: "Other", onPress: () => reportComment(item.id, "other") },
            { text: "Cancel", style: "cancel" },
          ]),
      },
      { text: "Cancel", style: "cancel" },
    ]);
  };

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingAnimatedView
        style={{ flex: 1, backgroundColor: Colors.white }}
        // Android handles the keyboard below: KeyboardAvoidingView leaves its
        // padding behind after the keyboard closes in an edge-to-edge modal.
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View
          ref={containerRef}
          collapsable={false}
          style={{ flex: 1, paddingBottom: keyboardOverlap }}
        >
        {/* Header */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingHorizontal: 16,
            // Android draws this modal under the status bar; iOS shows a sheet.
            paddingTop: Platform.OS === "android" ? insets.top + 12 : 16,
            paddingBottom: 12,
            borderBottomWidth: 1,
            borderBottomColor: Colors.border,
          }}
        >
          <Text
            style={{
              fontSize: 17,
              fontWeight: "700",
              color: Colors.textPrimary,
            }}
          >
            Comments
          </Text>
          <TouchableOpacity onPress={onClose} style={{ padding: 4 }}>
            <X color={Colors.textSecondary} size={20} strokeWidth={2} />
          </TouchableOpacity>
        </View>

        {/* Post mini-summary */}
        <View
          style={{
            paddingHorizontal: 16,
            paddingVertical: 10,
            borderBottomWidth: 1,
            borderBottomColor: Colors.divider,
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
          }}
        >
          <PressableUser
            userId={post.author_id}
            onBeforeNavigate={onClose}
            style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }}
          >
            <UserAvatar
              uri={post.author_avatar}
              name={post.author_name}
              size={32}
            />
            <View style={{ flex: 1 }}>
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: "700",
                  color: Colors.textPrimary,
                }}
              >
                {post.author_name}
              </Text>
            {post.caption && (
              <Text
                style={{
                  fontSize: 12,
                  color: Colors.textSecondary,
                  marginTop: 1,
                }}
                numberOfLines={1}
              >
                {post.caption}
              </Text>
            )}
            </View>
          </PressableUser>
          <Text style={{ fontSize: 11, color: Colors.textMuted }}>
            {post.time_ago}
          </Text>
        </View>

        {/* Comments list */}
        <FlatList
          ref={flatRef}
          data={comments}
          keyExtractor={(item) => `comment-${item.id}`}
          contentContainerStyle={{ paddingBottom: 8, flexGrow: 1 }}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            isLoading ? (
              <ActivityIndicator
                color={Colors.green}
                style={{ marginTop: 36 }}
              />
            ) : (
              <Text
                style={{
                  textAlign: "center",
                  color: Colors.textMuted,
                  marginTop: 36,
                  fontSize: 13,
                }}
              >
                No comments yet. Be the first!
              </Text>
            )
          }
          renderItem={({ item }) => (
            <View
              style={{
                flexDirection: "row",
                paddingHorizontal: 16,
                paddingVertical: 12,
                gap: 10,
              }}
            >
              <PressableUser
                userId={item.user_id}
                onBeforeNavigate={onClose}
              >
                <UserAvatar
                  uri={item.author_avatar}
                  name={item.author_name}
                  size={36}
                />
              </PressableUser>
              <View style={{ flex: 1 }}>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    marginBottom: 3,
                  }}
                >
                  <PressableUser
                    userId={item.user_id}
                    onBeforeNavigate={onClose}
                  >
                    <Text
                      style={{
                        fontSize: 13,
                        fontWeight: "700",
                        color: Colors.textPrimary,
                      }}
                    >
                      {item.author_name}
                    </Text>
                  </PressableUser>
                  <Text style={{ fontSize: 10, color: Colors.textMuted }}>
                    {item.time_ago}
                    {item.edited_at ? " · edited" : ""}
                  </Text>
                  <TouchableOpacity
                    onPress={() => openCommentMenu(item)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel="Comment options"
                    style={{ marginLeft: "auto", padding: 2 }}
                  >
                    <MoreHorizontal size={15} color={Colors.textMuted} strokeWidth={2} />
                  </TouchableOpacity>
                </View>
                {editingId === item.id ? (
                  <View
                    style={{
                      backgroundColor: Colors.ivoryDeep,
                      borderRadius: Radius.md,
                      padding: 8,
                      gap: 8,
                    }}
                  >
                    <TextInput
                      value={editingText}
                      onChangeText={setEditingText}
                      multiline
                      autoFocus
                      style={{
                        backgroundColor: Colors.white,
                        borderRadius: Radius.sm,
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                        fontSize: 14,
                        color: Colors.textPrimary,
                        borderWidth: 1,
                        borderColor: Colors.border,
                      }}
                    />
                    <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
                      <TouchableOpacity
                        onPress={() => {
                          setEditingId(null);
                          setEditingText("");
                        }}
                        style={{ paddingHorizontal: 10, paddingVertical: 6 }}
                      >
                        <Text style={{ fontSize: 12, color: Colors.textSecondary, fontWeight: "600" }}>
                          Cancel
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={saveEdit}
                        disabled={!editingText.trim() || savingEdit}
                        style={{
                          backgroundColor: Colors.green,
                          paddingHorizontal: 12,
                          paddingVertical: 6,
                          borderRadius: Radius.sm,
                        }}
                      >
                        <Text style={{ fontSize: 12, color: Colors.ivory, fontWeight: "700" }}>
                          {savingEdit ? "Saving…" : "Save"}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <View
                    style={{
                      backgroundColor: Colors.ivoryDeep,
                      borderRadius: Radius.md,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 14,
                        color: Colors.textPrimary,
                        lineHeight: 20,
                      }}
                    >
                      {item.comment_text}
                    </Text>
                  </View>
                )}
              </View>
            </View>
          )}
        />

        {/* Input */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "flex-end",
            gap: 10,
            paddingHorizontal: 14,
            paddingVertical: 10,
            paddingBottom: keyboardOverlap > 0 ? 10 : insets.bottom + 10,
            borderTopWidth: 1,
            borderTopColor: Colors.border,
            backgroundColor: Colors.white,
          }}
        >
          <TextInput
            style={{
              flex: 1,
              backgroundColor: Colors.ivoryDeep,
              borderRadius: Radius.xl,
              paddingHorizontal: 14,
              paddingVertical: 10,
              fontSize: 14,
              color: Colors.textPrimary,
              maxHeight: 90,
            }}
            placeholder="Add a comment…"
            placeholderTextColor={Colors.textMuted}
            value={text}
            onChangeText={setText}
            multiline
            returnKeyType="send"
            onSubmitEditing={submitComment}
            blurOnSubmit={false}
          />
          <TouchableOpacity
            onPress={submitComment}
            disabled={!text.trim() || sending}
            style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              backgroundColor: text.trim() ? Colors.green : Colors.border,
              justifyContent: "center",
              alignItems: "center",
              marginBottom: 2,
            }}
          >
            {sending ? (
              <ActivityIndicator size="small" color={Colors.ivory} />
            ) : (
              <Send size={16} color={Colors.ivory} strokeWidth={2} />
            )}
          </TouchableOpacity>
        </View>
        </View>
      </KeyboardAvoidingAnimatedView>
    </Modal>
  );
}
