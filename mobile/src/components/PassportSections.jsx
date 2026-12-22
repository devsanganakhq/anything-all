/**
 * Passport categories — one component for your own passport and for other
 * golfers' passports (#2, #6, #20, #27), so both behave identically:
 *
 *  - A horizontal sliding tab bar of categories.
 *  - Inline categories (Played, Wish List, Rounds, Reviews) show a compact
 *    preview capped at PREVIEW_LIMIT, then "See more" opens the full list.
 *  - Route categories (Achievements, Lists, Friends & Follows, …) open their
 *    dedicated full-list screen directly.
 *  - Reviews are compact rows (course, stars, date) — never full paragraphs —
 *    and open that exact review on the club page.
 */
import React, { useRef, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  useWindowDimensions,
  Alert,
} from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, PenLine, X } from "lucide-react-native";
import { invalidateAfter } from "@/utils/queryInvalidation";
import { Colors, Radius, Shadow } from "@/constants/theme";
import {
  courseDisplayName,
  formatCourseLocation,
} from "@/utils/courseDisplayName";
import { RatingStars } from "@/components/RatingStars";
import { PhotoCarousel } from "@/components/PhotoCarousel";

export const PREVIEW_LIMIT = { played: 10, wishlist: 10, rounds: 10, reviews: 3 };

const INLINE = {
  played: (page, uid) => `/api/user/played-courses?page=1&limit=${page}${uid}`,
  wishlist: (_page, uid) => `/api/user/wishlist?page=1${uid}`,
  rounds: (_page, uid) => `/api/activity/rounds?offset=0${uid}`,
  reviews: (_page, uid) => `/api/activity/reviews?offset=0${uid}`,
};

function fullListRoute(kind, userId) {
  const params = userId ? { userId: String(userId) } : {};
  if (kind === "played") return { pathname: "/passport/played", params };
  if (kind === "wishlist") return { pathname: "/passport/wishlist", params };
  return { pathname: "/passport/history", params: { ...params, kind } };
}

function formatDate(value) {
  if (!value) return "";
  const d = new Date(String(value).slice(0, 10) + "T12:00:00");
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function courseTitle(item) {
  return courseDisplayName({ ...item, name: item.course_name || item.name });
}

/**
 * tabs: [{ key, label, count, kind?: "played"|"wishlist"|"rounds"|"reviews", route? }]
 */
export function PassportSections({ userId, isOwn, tabs, initialTab = "played" }) {
  const router = useRouter();
  const [active, setActive] = useState(initialTab);
  const current = tabs.find((t) => t.key === active && t.kind) || tabs.find((t) => t.kind);
  const barRef = useRef(null);
  const [bar, setBar] = useState({ width: 0, content: 0, x: 0 });
  const hasMorePills = bar.content - bar.width - bar.x > 8;

  return (
    <View>
      <View>
      <ScrollView
        ref={barRef}
        scrollEventThrottle={32}
        onLayout={(e) => {
          const { width } = e.nativeEvent.layout;
          setBar((b) => ({ ...b, width }));
        }}
        onContentSizeChange={(content) => setBar((b) => ({ ...b, content }))}
        onScroll={(e) => {
          const { x } = e.nativeEvent.contentOffset;
          setBar((b) => ({ ...b, x }));
        }}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={{ gap: 8, paddingBottom: 10, paddingRight: 8 }}
        accessibilityRole="tablist"
      >
        {tabs.map((tab) => {
          const selected = tab.kind && current?.key === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: !!selected }}
              accessibilityLabel={`${tab.label}${tab.count != null ? `, ${tab.count}` : ""}`}
              onPress={() =>
                tab.kind ? setActive(tab.key) : tab.route && router.push(tab.route)
              }
              style={{
                minHeight: 38,
                paddingHorizontal: 14,
                borderRadius: Radius.pill,
                justifyContent: "center",
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                borderWidth: 1,
                borderColor: selected ? Colors.green : Colors.border,
                backgroundColor: selected ? Colors.green : Colors.white,
                ...(selected ? Shadow.card : {}),
              }}
            >
              <Text
                numberOfLines={1}
                style={{
                  fontSize: 11.5,
                  fontWeight: "700",
                  color: selected ? Colors.ivory : Colors.textPrimary,
                }}
              >
                {tab.label}
                {tab.count != null ? ` · ${tab.count}` : ""}
              </Text>
              {!tab.kind ? (
                <ChevronRight
                  size={13}
                  strokeWidth={2}
                  color={selected ? Colors.ivory : Colors.textMuted}
                />
              ) : null}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      {hasMorePills ? (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Show more categories"
          onPress={() => barRef.current?.scrollTo({ x: bar.x + bar.width * 0.7 })}
          style={{
            position: "absolute",
            right: 0,
            top: 4,
            width: 30,
            height: 30,
            borderRadius: 15,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: Colors.white,
            borderWidth: 1,
            borderColor: Colors.border,
            ...Shadow.card,
          }}
        >
          <ChevronRight size={16} strokeWidth={2.2} color={Colors.green} />
        </TouchableOpacity>
      ) : null}
      </View>
      {current ? (
        <InlinePreview
          key={current.key}
          kind={current.kind}
          label={current.label}
          count={current.count}
          userId={userId}
          isOwn={isOwn}
        />
      ) : null}
    </View>
  );
}

function InlinePreview({ kind, label, count, userId, isOwn }) {
  const router = useRouter();
  const limit = PREVIEW_LIMIT[kind];
  const uid = userId ? `&userId=${encodeURIComponent(userId)}` : "";
  const query = useQuery({
    queryKey: ["passport-inline", kind, userId ? String(userId) : "self"],
    queryFn: async () => {
      const response = await fetch(INLINE[kind](limit, uid));
      if (response.status === 403) return { rows: [], private: true };
      if (!response.ok) throw new Error("Unable to load passport section");
      const json = await response.json();
      const rows =
        kind === "rounds" ? json.rounds : kind === "reviews" ? json.reviews : json.courses;
      return { rows: rows || [], total: json.total };
    },
  });
  const rows = (query.data?.rows || []).slice(0, limit);
  const total = Number(count ?? query.data?.total ?? rows.length) || 0;
  const hasMore = total > rows.length || (query.data?.rows?.length || 0) > limit;

  return (
    <View style={{ marginBottom: 8 }}>
      {query.isLoading ? (
        <ActivityIndicator color={Colors.green} style={{ paddingVertical: 16 }} />
      ) : query.isError ? (
        <TouchableOpacity onPress={() => query.refetch()} style={{ paddingVertical: 12 }}>
          <Text style={{ color: Colors.textSecondary }}>
            Unable to load. Tap to retry.
          </Text>
        </TouchableOpacity>
      ) : query.data?.private ? (
        <Text style={{ color: Colors.textSecondary, fontSize: 13, paddingVertical: 8 }}>
          This passport is private.
        </Text>
      ) : rows.length === 0 ? (
        <Text style={{ color: Colors.textSecondary, fontSize: 13, paddingVertical: 8 }}>
          No {label.toLowerCase()} yet.
        </Text>
      ) : (
        <View
          style={{
            backgroundColor: Colors.white,
            borderRadius: Radius.md,
            borderWidth: 1,
            borderColor: Colors.border,
            overflow: "hidden",
            ...Shadow.card,
          }}
        >
          {rows.map((item, index) => (
            <PassportRow
              key={`${kind}-${item.id ?? item.course_id}`}
              kind={kind}
              item={item}
              isOwn={isOwn}
              last={index === rows.length - 1}
            />
          ))}
        </View>
      )}
      {hasMore && !query.isLoading ? (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`See all ${label}`}
          onPress={() => router.push(fullListRoute(kind, userId))}
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 4,
            paddingVertical: 12,
            minHeight: 44,
          }}
        >
          <Text style={{ color: Colors.green, fontWeight: "700", fontSize: 13 }}>
            See more{total ? ` (${total})` : ""}
          </Text>
          <ChevronRight size={14} color={Colors.green} strokeWidth={2} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

/**
 * Recently Played / Played row metadata — four labeled lines, in order:
 *   Course, Club, Location, Country.  (#24)
 */
function MetaLine({ label, value }) {
  const { fontScale } = useWindowDimensions();
  if (!value) return null;
  return (
    <View style={{ flexDirection: "row", marginTop: 2 }}>
      <Text style={{ width: 68 * Math.min(Math.max(fontScale, 1), 1.8), fontSize: 11, color: Colors.textMuted, fontWeight: "600" }}>
        {label}
      </Text>
      <Text
        numberOfLines={2}
        ellipsizeMode="tail"
        style={{ flex: 1, fontSize: 13, color: Colors.textSecondary }}
      >
        {value}
      </Text>
    </View>
  );
}

function PassportRow({ kind, item, isOwn, last }) {
  const router = useRouter();
  const { title, subtitle } = courseTitle(item);
  const courseId = item.course_id;
  const isReview = kind === "reviews";
  const isRound = kind === "rounds";
  const isPlayed = kind === "played";
  const location = formatCourseLocation(item);

  const open = () => {
    if (!courseId) return;
    if (isReview)
      router.push({
        pathname: "/course/[id]",
        params: { id: String(courseId), tab: "REVIEWS", reviewId: String(item.id) },
      });
    else if (isRound)
      router.push({
        pathname: "/course/[id]",
        params: { id: String(courseId), tab: "ROUNDS" },
      });
    else router.push(`/course/${courseId}`);
  };
  // A review's round is edited through its review.
  const edit = () =>
    router.push({
      pathname: "/activity/mark-played",
      params: {
        courseId: String(courseId),
        courseName: subtitle ? `${title} — ${subtitle}` : title,
        mode: isReview || item.review_id ? "review" : "round",
        activityId: String(isRound && item.review_id ? item.review_id : item.id),
      },
    });

  return (
    <View
      style={{
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: Colors.border,
      }}
    >
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <TouchableOpacity
        accessibilityRole="button"
        onPress={open}
        style={{ flex: 1, paddingVertical: 11, paddingHorizontal: 12, minHeight: 52 }}
      >
        {isPlayed ? (
          // #24 — strict 4-line format for Recently Played, both on the
          // current user's passport and on other golfers' passports.
          <View>
            {/* The title is the club's name; the subtitle, when there is
                one, is the course. */}
            <MetaLine label="Course" value={subtitle || title} />
            <MetaLine label="Club" value={item.club_name?.trim() || null} />
            <MetaLine
              label="Location"
              value={item.city || item.county || null}
            />
            <MetaLine label="Country" value={item.country} />
          </View>
        ) : (
          <>
            <Text
              numberOfLines={2}
              ellipsizeMode="tail"
              style={{ color: Colors.textPrimary, fontSize: 14, fontWeight: "600" }}
            >
              {title}
            </Text>
            {subtitle ? (
              <Text numberOfLines={2} ellipsizeMode="tail" style={{ color: Colors.textSecondary, fontSize: 12, marginTop: 1 }}>
                {subtitle}
              </Text>
            ) : null}
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3, flexWrap: "wrap" }}>
              {isReview ? <RatingStars rating={item.rating} size={11} /> : null}
              <Text numberOfLines={2} style={{ color: Colors.textMuted, fontSize: 12, flexShrink: 1 }}>
                {[formatDate(item.date_played), item.country].filter(Boolean).join(" · ")}
              </Text>
              {isRound && item.review_id ? (
                <Text style={{ color: Colors.green, fontSize: 11, fontWeight: "700" }}>· Reviewed</Text>
              ) : null}
              {isRound && item.is_tagged ? (
                <Text style={{ color: Colors.green, fontSize: 11, fontWeight: "700" }}>
                  · Tagged by {item.tagged_by_name || "a friend"}
                </Text>
              ) : isRound && Array.isArray(item.tagged_friends) && item.tagged_friends.length > 0 ? (
                <Text style={{ color: Colors.green, fontSize: 11, fontWeight: "600" }}>
                  · with {item.tagged_friends.map((f) => f.name).join(", ")}
                </Text>
              ) : null}
            </View>
          </>
        )}
      </TouchableOpacity>
      {isOwn && isRound && item.is_tagged ? (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Remove tag"
          onPress={() =>
            Alert.alert(
              "Remove tag?",
              "This round will no longer appear on your Passport or feed.",
              [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Remove tag",
                  style: "destructive",
                  onPress: async () => {
                    const r = await fetch(`/api/activity/rounds/${item.id}/tags`, {
                      method: "DELETE",
                    });
                    if (r.ok) invalidateAfter("activity", "feed");
                  },
                },
              ],
            )
          }
          hitSlop={8}
          style={{ padding: 12 }}
        >
          <X size={15} color={Colors.error} strokeWidth={2} />
        </TouchableOpacity>
      ) : isOwn && (isReview || isRound) ? (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`Edit ${isReview || item.review_id ? "review" : "round"}`}
          onPress={edit}
          hitSlop={8}
          style={{ padding: 12 }}
        >
          <PenLine size={15} color={Colors.green} strokeWidth={1.8} />
        </TouchableOpacity>
      ) : (
        <ChevronRight size={16} color={Colors.textMuted} strokeWidth={1.8} style={{ marginRight: 10 }} />
      )}
    </View>
    {isReview ? <PhotoCarousel urls={item.photos} style={{ marginBottom: 8 }} /> : null}
    </View>
  );
}
