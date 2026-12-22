import { useCallback, useRef } from "react";
import { useFocusEffect } from "expo-router";
import { queryClient } from "./queryClient";

/**
 * Single source of truth for "what must refresh after X changed" (#5, #10).
 *
 * Mutations name the domain that changed; this map owns every screen/query
 * that shows data derived from it. Keys are query-key roots, so
 * ["social", "profile", id], ["feed", filter] etc. are all covered.
 * Add new query keys here, not in individual screens.
 */
const DEPENDENTS = {
  // A round or review was recorded, edited or deleted.
  activity: [
    "course", "course-photos", "courses-map", "explore-list", "ranking-collections",
    "passport-stats", "passport-played", "passport-inline", "passport-achievements",
    "passport-favourites", "activity-history", "activity-edit", "curated-lists",
    "curated-list", "feed", "feed-post", "user-profile", "social", "leaderboard",
  ],
  wishlist: [
    "course", "courses-map", "explore-list", "passport-stats", "passport-wishlist",
    "passport-inline", "feed", "social",
  ],
  // Friend request sent / accepted / declined / removed, block / unblock.
  friendship: [
    "friends", "notifications", "social", "social-profile", "passport-stats",
    "feed", "feed-post", "leaderboard", "user-profile", "community-members",
  ],
  follow: ["social", "friends", "passport-stats", "feed", "course"],
  // Name, photo, bio, privacy, home club.
  profile: [
    "user-profile", "social", "social-profile", "feed", "feed-post", "comments",
    "friends", "leaderboard", "communities", "community-detail", "community-members",
    "community-posts", "community-chat", "notifications", "user-memberships",
    "passport-stats",
  ],
  memberships: ["user-memberships", "user-profile", "passport-stats", "social", "feed"],
  community: [
    "communities", "community-detail", "community-members", "community-posts",
    "community-chat", "community-comments", "community-join-requests",
    "community-invites", "notifications", "feed",
  ],
  notifications: ["notifications"],
  listReview: ["curated-lists", "curated-list", "passport-stats", "social", "feed"],
  feed: ["feed", "feed-post", "comments"],
  photos: ["course-photos", "course", "feed", "feed-post"],
  favourites: ["passport-favourites", "social"],
};

export function invalidateAfter(...domains) {
  const roots = new Set(domains.flatMap((d) => DEPENDENTS[d] || []));
  return Promise.all(
    [...roots].map((root) =>
      queryClient.invalidateQueries({ queryKey: [root] }),
    ),
  );
}

/**
 * Refetch when a screen regains focus. Tabs and stack screens stay mounted,
 * so returning to them never remounts their queries. Skips the first focus
 * (the mount already fetched) and only refetches stale active queries, so
 * quick back-and-forth navigation does not spam the API.
 */
export function useRefreshKeysOnFocus(roots) {
  const first = useRef(true);
  const key = roots.join("|");
  useFocusEffect(
    useCallback(() => {
      if (first.current) {
        first.current = false;
        return;
      }
      for (const root of roots)
        queryClient.refetchQueries({
          queryKey: [root],
          type: "active",
          stale: true,
        });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]),
  );
}
