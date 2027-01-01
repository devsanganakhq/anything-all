import React from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { useRouter } from "expo-router";
import { Shadow, Colors } from "@/constants/theme";
import { POST_TYPE_META } from "./constants";
import { CardHeader } from "./CardHeader";
import { ActivityHeadline } from "./ActivityHeadline";
import { ReactionBar } from "./ReactionBar";
import { CardPhoto } from "./CardPhoto";
import { PhotoCarousel } from "@/components/PhotoCarousel";
import { CourseBlock } from "./PostBlocks/CourseBlock";
import { WishlistBlock } from "./PostBlocks/WishlistBlock";
import { PhotosBlock } from "./PostBlocks/PhotosBlock";
import { AchievementBlock } from "./PostBlocks/AchievementBlock";
import { MilestoneBlock } from "./PostBlocks/MilestoneBlock";
import { RankingProgressBlock } from "./PostBlocks/RankingProgressBlock";
import { CompletionBlock } from "./PostBlocks/CompletionBlock";
import { ClubUpdateBlock } from "./PostBlocks/ClubUpdateBlock";
import { CommunityBlock } from "./PostBlocks/CommunityBlock";
import { GolfTripBlock } from "./PostBlocks/GolfTripBlock";
import { SHOW_RANKINGS } from "@/constants/courseConstants";

export function FeedCard({
  post,
  onReact,
  onLongReact,
  onComment,
  onShare,
  onMenu,
  onCoursePress,
}) {
  const router = useRouter();
  const meta = POST_TYPE_META[post.post_type] || POST_TYPE_META.played_course;
  const md = post.metadata || {};
  const isClub = post.post_type === "club_update";
  const isActivity = post.post_type === "review" || post.post_type === "played_course";
  const isCommunity = post.post_type === "community_discussion";
  // The golfer's own photos. Posts that have them run edge to edge.
  const userPhotos = (
    isActivity || isCommunity || post.post_type === "photos"
      ? post.photo_urls?.length
        ? post.photo_urls
        : [post.primary_photo]
      : []
  ).filter(Boolean);
  const fullBleed = userPhotos.length > 0;
  const openCommunityPost = () => {
    const cid = Number(post.community_id);
    if (!Number.isSafeInteger(cid) || cid <= 0) return;
    const postId = Number(md.community_post_id);
    if (Number.isSafeInteger(postId) && postId > 0) {
      router.push(`/communities/${cid}?postId=${postId}`);
    } else {
      router.push(`/communities/${cid}`);
    }
  };

  if (
    !SHOW_RANKINGS &&
    (post.post_type === "ranking_progress" ||
      post.post_type === "ranking_complete")
  ) {
    return null;
  }

  return (
    <View
      style={{
        backgroundColor: Colors.white,
        marginHorizontal: fullBleed ? 0 : 14,
        marginBottom: 14,
        borderRadius: fullBleed ? 0 : 20,
        borderWidth: 1,
        borderLeftWidth: fullBleed ? 0 : 1,
        borderRightWidth: fullBleed ? 0 : 1,
        borderColor: Colors.border,
        ...Shadow.card,
        overflow: "hidden",
      }}
    >
      {/* Club accent stripe */}
      {isClub && <View style={{ height: 3, backgroundColor: Colors.gold }} />}

      {/* Header */}
      <CardHeader post={post} meta={meta} onMenu={onMenu} />

      {/* Activity headline */}
      <ActivityHeadline post={post} meta={meta} md={md} />

      {/* ── Type-specific bodies ── */}
      {isActivity && fullBleed && (
        <PhotoCarousel urls={userPhotos} style={{ marginBottom: 8 }} />
      )}
      {isActivity && (
        <CourseBlock post={post} onCoursePress={onCoursePress} hasPhotos={fullBleed} />
      )}
      {post.post_type === "wishlist" && (
        <WishlistBlock post={post} onCoursePress={onCoursePress} />
      )}
      {post.post_type === "photos" && (
        <PhotosBlock post={post} onCoursePress={onCoursePress} />
      )}
      {post.post_type === "achievement" && (
        <AchievementBlock post={post} md={md} />
      )}
      {post.post_type === "milestone" && <MilestoneBlock post={post} md={md} />}
      {SHOW_RANKINGS && post.post_type === "ranking_progress" && (
        <RankingProgressBlock post={post} md={md} />
      )}
      {((SHOW_RANKINGS && post.post_type === "ranking_complete") ||
        post.post_type === "passport_complete" || post.post_type === "list_complete") && (
        post.post_type === "list_complete" && Number.isSafeInteger(Number(md.list_id)) ?
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={`View ${md.list_name || "completed list"}`}
            onPress={() => router.push(`/lists/${Number(md.list_id)}`)}>
            <CompletionBlock post={post} md={md} />
          </TouchableOpacity> : <CompletionBlock post={post} md={md} />
      )}
      {post.post_type === "club_update" && (
        <ClubUpdateBlock post={post} md={md} />
      )}
      {post.post_type === "community_discussion" && (
        <>
          <CommunityBlock post={post} md={md} />
          {fullBleed && (
            <PhotoCarousel
              urls={userPhotos}
              style={{ marginBottom: 8 }}
              onPhotoPress={openCommunityPost}
            />
          )}
        </>
      )}
      {post.post_type === "golf_trip" && <GolfTripBlock post={post} md={md} />}

      {/* Caption (for types that don't embed it) */}
      {post.caption &&
        post.post_type !== "wishlist" &&
        !(["review", "played_course"].includes(post.post_type) && post.review_text) &&
        ![
          "club_update",
          "community_discussion",
          "golf_trip",
          "photos",
        ].includes(post.post_type) && (
          <View
            style={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 12 }}
          >
            <Text
              style={{
                fontSize: 14,
                color: Colors.textSecondary,
                lineHeight: 22,
                fontStyle: "italic",
              }}
            >
              {post.caption}
            </Text>
          </View>
        )}

      {/* Primary photo (for other non-photo types that have one) */}
      {post.primary_photo &&
        !["photos", "golf_trip", "review", "played_course", "community_discussion"].includes(
          post.post_type,
        ) && <CardPhoto url={post.primary_photo} count={post.photo_count} />}

      {/* Reaction bar */}
      <ReactionBar
        post={post}
        onReact={() => onReact(post)}
        onLongReact={() => onLongReact(post.id)}
        onComment={onComment}
        onShare={() => onShare(post)}
      />
    </View>
  );
}
