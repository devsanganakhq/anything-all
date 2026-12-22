import { shareContent } from "@/utils/shareContent";
import { invalidateAfter, useRefreshKeysOnFocus } from "@/utils/queryInvalidation";
import { shareLink } from "@/utils/shareLinks";
import { RoundsTab } from "./RoundsTab";
/**
 * Course Details — Heathland Links
 *
 * Premium course profile page. Opened from search, map, rankings,
 * passport played/wishlist lists, and feed cards.
 */

import React, { useState, useRef, useCallback, useEffect } from "react";
import {
  View,
  Text,
  Animated,
  Alert,
  Share,
  Linking,
  TouchableOpacity,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AlertTriangle } from "lucide-react-native";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ScreenStatusBar } from "@/components/ScreenStatusBar";
import { Colors, Spacing } from "@/constants/theme";
import {
  HERO_HEIGHT,
  FALLBACK_IMAGES,
  RANKING_ACCENTS,
  RANKING_DEFAULT,
  SHOW_RANKINGS,
  STATUS_CONFIG,
  STICKY_HEADER_H,
} from "@/constants/courseConstants";
import { FloatingControls } from "./FloatingControls";
import { StickyHeader } from "./StickyHeader";
import { CourseHero } from "./CourseHero";
import { StatusBanner } from "./StatusBanner";
import { CourseIdentity } from "./CourseIdentity";
import { TabBar } from "./TabBar";
import { OverviewTab } from "./OverviewTab";
import { RankingsTab } from "./RankingsTab";
import { ReviewsTab } from "./ReviewsTab";
import { PhotosTab } from "./PhotosTab";
import { InfoTab } from "./InfoTab";
import { ClaimClubModal } from "./ClaimClubModal";
import { BottomActionBar } from "./BottomActionBar";
import {
  courseDisplayName,
  formatCourseShareLabel,
} from "@/utils/courseDisplayName";
import { capture } from "@/utils/posthog";
import { AnalyticsEvents } from "@/utils/analyticsEvents";

function isLikelyLogoUrl(url) {
  const value = String(url || "").toLowerCase();
  return (
    value.includes("logo") ||
    value.includes("crest") ||
    value.includes("badge") ||
    value.endsWith(".svg")
  );
}

function resolveCourseHero(course) {
  if (
    course.official_profile_status === "paid" &&
    course.official_hero_image_url
  ) {
    return { uri: course.official_hero_image_url, fit: "cover" };
  }

  const photoUrl = course.course_image_url || null;
  const logoUrl = course.official_logo_url || null;
  if (photoUrl && photoUrl !== logoUrl && !isLikelyLogoUrl(photoUrl)) {
    return { uri: photoUrl, fit: "cover" };
  }
  if (logoUrl) {
    return { uri: logoUrl, fit: "contain" };
  }
  return { uri: null, fit: "cover" };
}

function uniqueRankingsByName(rows = []) {
  const byName = new Map();
  for (const row of rows) {
    const name = row?.ranking_name;
    if (!name) continue;
    const prev = byName.get(name);
    if (
      !prev ||
      (Number(row.ranking_year) || 0) > (Number(prev.ranking_year) || 0)
    ) {
      byName.set(name, row);
    }
  }
  return [...byName.values()];
}

// ─────────────────────────────────────────────────────────────────────────────
export default function CourseDetailScreen() {
  useRefreshKeysOnFocus(["course", "course-photos"]);
  const { id, tab: initialTab, reviewId: focusReviewId } = useLocalSearchParams();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();

  const goBackSafe = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/home");
  }, [router]);

  // ?tab=REVIEWS&reviewId=12 opens that review directly (#27).
  const [activeTab, setActiveTab] = useState(
    ["REVIEWS", "ROUNDS", "PHOTOS", "INFO"].includes(String(initialTab))
      ? String(initialTab)
      : "OVERVIEW",
  );
  const reviewListY = useRef(0);
  const scrolledToReview = useRef(null);
  const reviewScrollStarted = useRef(0);
  const [wishlisted, setWishlisted] = useState(false);
  const [alreadyPlayed, setAlreadyPlayed] = useState(false);
  const [following, setFollowing] = useState(false);
  const [showFullDesc, setShowFullDesc] = useState(false);
  const [claimModalVisible, setClaimModalVisible] = useState(false);

  // Animated scroll value — drives parallax, sticky header, controls opacity
  const scrollY = useRef(new Animated.Value(0)).current;
  const scrollRef = useRef(null);
  const tabBarOffsetY = useRef(0);
  const tabContentOffsetY = useRef(0);
  const claimCardOffsetY = useRef(0);

  // ── Derived animated values ────────────────────────────────────────────
  const heroParallax = scrollY.interpolate({
    inputRange: [-HERO_HEIGHT, 0, HERO_HEIGHT * 1.5],
    outputRange: [HERO_HEIGHT * 0.4, 0, -HERO_HEIGHT * 0.35],
    extrapolate: "clamp",
  });
  const heroOverlayOpacity = scrollY.interpolate({
    inputRange: [0, HERO_HEIGHT * 0.8],
    outputRange: [0.35, 0.72],
    extrapolate: "clamp",
  });
  const floatingCtrlOpacity = scrollY.interpolate({
    inputRange: [0, HERO_HEIGHT - 110],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });
  const stickyHeaderOpacity = scrollY.interpolate({
    inputRange: [HERO_HEIGHT - 70, HERO_HEIGHT - 20],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const [stickyActive, setStickyActive] = useState(false);
  useEffect(() => {
    const id = scrollY.addListener(({ value }) => {
      const next = value >= HERO_HEIGHT - 70;
      setStickyActive((prev) => (prev === next ? prev : next));
    });
    return () => scrollY.removeListener(id);
  }, [scrollY]);

  // ── Data fetch ────────────────────────────────────────────────────────
  const { data, isLoading, isError } = useQuery({
    queryKey: ["course", id],
    queryFn: async () => {
      const res = await fetch(`/api/courses/${id}`);
      if (!res.ok) throw new Error("Failed to fetch course");
      return res.json();
    },
  });

  // Sync user status from server on first load
  React.useEffect(() => {
    if (data?.userStatus) {
      setWishlisted(data.userStatus.wishlisted);
      setAlreadyPlayed(data.userStatus.played);
      setFollowing(data.userStatus.following);
    }
  }, [data]);

  // Track course profile views once data is available
  React.useEffect(() => {
    if (!data?.course) return;
    const { title } = courseDisplayName(data.course);
    capture(AnalyticsEvents.COURSE_VIEWED, {
      course_id: id,
      course_name: title,
    });
  }, [data?.course?.id, id]);

  // ── Mutations ─────────────────────────────────────────────────────────
  const wishlistMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/activity/add-wishlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courseId: id }),
      });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    onSuccess: (result) => {
      const next = result.wishlisted ?? !wishlisted;
      setWishlisted(next);
      const { title } = courseDisplayName(data?.course);
      capture(AnalyticsEvents.WISHLIST_TOGGLED, {
        course_id: id,
        course_name: title,
        wishlisted: next,
      });
      invalidateAfter("wishlist");
    },
  });

  const followMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/social/follow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          followeeId: parseInt(id),
          followeeType: "course",
          following: !following,
        }),
      });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    onSuccess: (result) => {
      setFollowing(result.following);
      const { title } = courseDisplayName(data?.course);
      capture(AnalyticsEvents.COURSE_FOLLOWED, {
        course_id: id,
        course_name: title,
        following: result.following,
      });
      invalidateAfter("follow");
    },
  });

  // ── Handlers ──────────────────────────────────────────────────────────
  const handleShare = useCallback(async () => {
    if (!data?.course) return;
    try {
      await Share.share(
        shareContent(
          `${formatCourseShareLabel(data.course)}. Discover it on Heathland Links.`,
          shareLink("course", id),
          formatCourseShareLabel(data.course),
        ),
      );
      const { title } = courseDisplayName(data.course);
      capture(AnalyticsEvents.COURSE_SHARED, {
        course_id: id,
        course_name: title,
      });
    } catch {}
  }, [data, id]);

  const handleMap = useCallback(() => {
    if (!data?.course) return;
    const { latitude, longitude } = data.course;
    const q = formatCourseShareLabel(data.course);
    const url = `https://maps.apple.com/?ll=${latitude},${longitude}&q=${encodeURIComponent(q)}`;
    Linking.openURL(url).catch(() => {
      const gUrl = `https://www.google.com/maps?q=${latitude},${longitude}`;
      Linking.openURL(gUrl);
    });
  }, [data]);

  const goToReviews = useCallback(() => {
    setActiveTab("REVIEWS");
    const y = Math.max(tabBarOffsetY.current - insets.top - STICKY_HEADER_H, 0);
    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ y, animated: true });
    });
  }, [insets.top]);

  // Scroll to the review a passport row pointed at, once it has laid out.
  const handleReviewLayout = useCallback(
    (reviewY, listY) => {
      if (listY != null) {
        reviewListY.current = listY;
        return;
      }
      if (!focusReviewId) return;
      // Photos above can still be sizing, so follow the review for a moment.
      if (scrolledToReview.current !== focusReviewId) {
        scrolledToReview.current = focusReviewId;
        reviewScrollStarted.current = Date.now();
      } else if (Date.now() - reviewScrollStarted.current > 2500) return;
      const y =
        tabContentOffsetY.current +
        reviewListY.current +
        reviewY -
        insets.top -
        STICKY_HEADER_H -
        56;
      requestAnimationFrame(() =>
        scrollRef.current?.scrollTo({ y: Math.max(0, y), animated: true }),
      );
    },
    [focusReviewId, insets.top],
  );

  const goToClaimClub = useCallback(() => {
    const { title } = courseDisplayName(data?.course);
    capture(AnalyticsEvents.CLAIM_CLUB_CTA_TAPPED, {
      course_id: id,
      course_name: title,
      source: "hero",
    });
    setActiveTab("INFO");
    const scrollToClaim = (tries = 0) => {
      const tabY = Math.max(
        tabBarOffsetY.current - insets.top - STICKY_HEADER_H,
        0,
      );
      const claimAbsolute = claimCardOffsetY.current;
      const claimY =
        claimAbsolute > 0
          ? Math.max(claimAbsolute - insets.top - STICKY_HEADER_H - 12, tabY)
          : tabY;
      scrollRef.current?.scrollTo({ y: claimY, animated: true });
      if (claimAbsolute <= 0 && tries < 6) {
        setTimeout(() => scrollToClaim(tries + 1), 50);
      }
    };
    requestAnimationFrame(() => {
      requestAnimationFrame(() => scrollToClaim());
    });
  }, [insets.top, data?.course, id]);

  const openClaimModal = useCallback(() => {
    const { title } = courseDisplayName(data?.course);
    capture(AnalyticsEvents.CLAIM_CLUB_CTA_TAPPED, {
      course_id: id,
      course_name: title,
      source: "info_tab",
    });
    capture(AnalyticsEvents.CLAIM_CLUB_MODAL_OPENED, {
      course_id: id,
      course_name: title,
    });
    setClaimModalVisible(true);
  }, [data?.course, id]);

  const handleMarkPlayed = useCallback((mode = "round") => {
    const { title } = courseDisplayName(data?.course);
    capture(AnalyticsEvents.MARK_PLAYED_STARTED, {
      course_id: id,
      course_name: title,
    });
    router.push({
      pathname: "/activity/mark-played",
      params: {
        courseId: id,
        courseName: formatCourseShareLabel(data?.course),
        mode,
      },
    });
  }, [id, data, router]);

  // ── Loading / error states ─────────────────────────────────────────────
  if (isLoading || !data?.course) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: Colors.ivory,
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        <ScreenStatusBar style="dark" />
        <Text style={{ color: Colors.textSecondary, fontSize: 13 }}>
          Loading course…
        </Text>
      </View>
    );
  }

  if (isError) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: Colors.ivory,
          justifyContent: "center",
          alignItems: "center",
          paddingHorizontal: 32,
        }}
      >
        <ScreenStatusBar style="dark" />
        <AlertTriangle color={Colors.textMuted} size={32} strokeWidth={1.5} />
        <Text
          style={{
            color: Colors.textPrimary,
            fontSize: 16,
            fontWeight: "600",
            marginTop: 16,
            textAlign: "center",
          }}
        >
          Couldn't load course
        </Text>
        <Text
          style={{
            color: Colors.textSecondary,
            fontSize: 13,
            marginTop: 6,
            textAlign: "center",
          }}
        >
          Check your connection and try again.
        </Text>
        <TouchableOpacity
          onPress={goBackSafe}
          style={{ marginTop: 24 }}
        >
          <Text
            style={{ color: Colors.green, fontWeight: "700", fontSize: 13 }}
          >
            ← Go back
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  const course = data.course;
  const { title: displayTitle } = courseDisplayName(course);
  const rankings = uniqueRankingsByName(data.rankings);
  const reviews = data.reviews ?? [];
  const activity = data.recentActivity ?? [];
  const followerCount = data.followerCount ?? 0;
  const statusConfig = STATUS_CONFIG[course.course_status] || null;
  const hasRankings = SHOW_RANKINGS && rankings.length > 0;

  // ── Hero image — photos cover the banner; logos sit contained ───────────
  // A. Paid official profile with official_hero_image_url
  // B. course_image_url when it is a real photo (not the club crest)
  // C. official logo, contained so it is not stretched
  // D. null → CourseHero renders the branded placeholder
  const { uri: heroImage, fit: heroFit } = resolveCourseHero(course);

  const description = course.description?.trim() ||
    "Course information has not yet been added by the club or an administrator.";

  const rating = Number(course.community_rating || 0);

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <View style={{ flex: 1, backgroundColor: Colors.ivory }}>
      <ScreenStatusBar style="light" />

      {/* ── Floating controls (fade out as hero scrolls away) ─────────────── */}
      <FloatingControls
        insets={insets}
        floatingCtrlOpacity={floatingCtrlOpacity}
        pointerEvents={stickyActive ? "none" : "box-none"}
        onBack={goBackSafe}
        onShare={handleShare}
        onWishlist={() => wishlistMutation.mutate()}
        wishlisted={wishlisted}
        alreadyPlayed={alreadyPlayed}
      />

      {/* ── Sticky animated header (course name) ──────────────────────────── */}
      <StickyHeader
        insets={insets}
        stickyHeaderOpacity={stickyHeaderOpacity}
        pointerEvents={stickyActive ? "box-none" : "none"}
        courseName={displayTitle}
        onBack={goBackSafe}
        onShare={handleShare}
      />

      {/* ── Main scroll ───────────────────────────────────────────────────── */}
      <Animated.ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          { useNativeDriver: true },
        )}
        scrollEventThrottle={16}
        stickyHeaderIndices={[2]}
        contentContainerStyle={{ paddingBottom: insets.bottom + 210 }}
      >
        {/* ── [0] Hero ─────────────────────────────────────────────────────── */}
        <CourseHero
          heroImage={heroImage}
          heroFit={heroFit}
          heroParallax={heroParallax}
          heroOverlayOpacity={heroOverlayOpacity}
          courseType={course.course_type}
          hasRankings={hasRankings}
          rankings={rankings}
          RANKING_ACCENTS={RANKING_ACCENTS}
          RANKING_DEFAULT={RANKING_DEFAULT}
          courseName={displayTitle}
          county={course.county}
          country={course.country}
          isClaimed={!!course.is_claimed}
          onClaimPress={goToClaimClub}
        />

        {/* ── [1] Course identity + stats ───────────────────────────────────── */}
        <View style={{ backgroundColor: Colors.ivory }}>
          <StatusBanner statusConfig={statusConfig} />
          <CourseIdentity
            course={course}
            rating={rating}
            reviews={reviews}
            followerCount={followerCount}
            reviewCount={data.reviewStats?.total}
            listCount={
              (data.curatedLists?.length || 0) +
              (SHOW_RANKINGS ? rankings.length : 0)
            }
            onPressLists={() =>
              router.push({ pathname: "/course-lists/[id]", params: { id } })
            }
            onPressReviews={goToReviews}
          />
        </View>

        {/* ── [2] Tab bar (STICKY) ─────────────────────────────────────────── */}
        <View
          onLayout={(e) => {
            tabBarOffsetY.current = e.nativeEvent.layout.y;
          }}
          style={{ backgroundColor: Colors.white }}
        >
          <TabBar
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            hasRankings={hasRankings}
            rankings={rankings}
          />
        </View>

        {/* ── [3] Tab content ───────────────────────────────────────────────── */}
        <View
          onLayout={(e) => {
            tabContentOffsetY.current = e.nativeEvent.layout.y;
          }}
          style={{ paddingHorizontal: Spacing.screenH, paddingTop: 22 }}
        >
          {activeTab === "OVERVIEW" && (
            <OverviewTab
              description={description}
              showFullDesc={showFullDesc}
              setShowFullDesc={setShowFullDesc}
              course={course}
              hasRankings={hasRankings}
              rankings={rankings}
              RANKING_ACCENTS={RANKING_ACCENTS}
              RANKING_DEFAULT={RANKING_DEFAULT}
              activity={activity}
            />
          )}

          {SHOW_RANKINGS && activeTab === "RANKINGS" && (
            <RankingsTab
              hasRankings={hasRankings}
              rankings={rankings}
              RANKING_ACCENTS={RANKING_ACCENTS}
              RANKING_DEFAULT={RANKING_DEFAULT}
            />
          )}

          {activeTab === "REVIEWS" && (
            <ReviewsTab
              courseId={id}
              courseName={formatCourseShareLabel(course)}
              reviews={reviews}
              categoryAverages={data.categoryAverages}
              reviewCount={data.reviewStats?.total}
              focusReviewId={focusReviewId}
              onReviewLayout={handleReviewLayout}
              rating={rating}
              alreadyPlayed={alreadyPlayed}
              handleMarkPlayed={handleMarkPlayed}
              canReview={data.userStatus?.canReview}
            />
          )}

          {activeTab === "ROUNDS" && (
            <RoundsTab
              onOpenReview={(reviewId) => {
                scrolledToReview.current = null;
                router.setParams({ reviewId: String(reviewId) });
                setActiveTab("REVIEWS");
              }}
              rounds={data.rounds}
              courseId={id}
              courseName={formatCourseShareLabel(course)}
            />
          )}
          {activeTab === "PHOTOS" && (
            <PhotosTab
              courseId={id}
              alreadyPlayed={alreadyPlayed}
              course={{
                name: displayTitle,
                county: course.county,
                country: course.country,
              }}
            />
          )}

          {activeTab === "INFO" && (
            <InfoTab
              course={course}
              handleMap={handleMap}
              onClaimCardLayout={(e) => {
                claimCardOffsetY.current =
                  tabContentOffsetY.current + e.nativeEvent.layout.y;
              }}
              onOpenClaimModal={openClaimModal}
            />
          )}
        </View>
      </Animated.ScrollView>

      {/* ── Bottom action bar ────────────────────────────────────────────────── */}
      <BottomActionBar
        insets={insets}
        handleMarkPlayed={handleMarkPlayed}
        hasReviewed={data.userStatus?.hasReviewed}
        canReview={data.userStatus?.canReview}
        alreadyPlayed={alreadyPlayed}
        wishlisted={wishlisted}
        wishlistMutation={wishlistMutation}
        handleShare={handleShare}
        following={following}
        followMutation={followMutation}
        handleMap={handleMap}
        course={course}
      />

      {!course.is_claimed && (
        <ClaimClubModal
          visible={claimModalVisible}
          onClose={() => setClaimModalVisible(false)}
          course={course}
        />
      )}
    </View>
  );
}
