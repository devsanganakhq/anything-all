import { StatusBar } from "expo-status-bar";
import { usePushNotifications } from "@/utils/usePushNotifications";
import { useAuth } from "@/utils/auth/useAuth";
import { useSessionRenewal } from "@/utils/auth/renewSession";
import { AuthModal } from "@/utils/auth/useAuthModal";
import { Stack, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { Linking, Text, TextInput } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import {
  SafeAreaProvider,
  initialWindowMetrics,
} from "react-native-safe-area-context";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/utils/queryClient";
import { PostHogAppShell } from "@/utils/PostHogAppShell";
import { SplashFade } from "@/components/SplashFade";
import { AppAlertHost } from "@/components/AppAlertHost";

// Global accessibility font-scale ceiling so large Android/iOS system fonts
// remain readable without clipping buttons, cards, or tab bars (client #16).
if (Text.defaultProps == null) Text.defaultProps = {};
Text.defaultProps.maxFontSizeMultiplier = 1.5;
if (TextInput.defaultProps == null) TextInput.defaultProps = {};
TextInput.defaultProps.maxFontSizeMultiplier = 1.5;

SplashScreen.preventAutoHideAsync();

function parseSharedDeepLink(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  try {
    const parsed = new URL(rawUrl);
    let segments = parsed.pathname.split("/").filter(Boolean);
    if (parsed.protocol === "heathlandlinks:" && parsed.hostname) {
      segments = [parsed.hostname, ...segments];
    }
    if (segments.length >= 2) {
      const [kind, id] = segments;
      if (["course", "feed", "lists", "passport"].includes(kind) && /^\d+$/.test(id)) {
        return `/${kind}/${id}`;
      }
    }
  } catch {}
  return null;
}

export default function RootLayout() {
  usePushNotifications();
  const router = useRouter();
  const { initiate, isReady, isAuthenticated } = useAuth();
  useSessionRenewal(isReady);

  useEffect(() => {
    initiate();
  }, [initiate]);

  useEffect(() => {
    if (!isReady || !isAuthenticated) return;
    const sub = Linking.addEventListener("url", ({ url }) => {
      const target = parseSharedDeepLink(url);
      if (target) router.push(target);
    });
    return () => sub.remove();
  }, [isReady, isAuthenticated, router]);

  // The native splash is hidden by <SplashFade> once it is drawn on top (#1).
  if (!isReady) {
    return null;
  }

  return (
    <QueryClientProvider client={queryClient}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <GestureHandlerRootView style={{ flex: 1 }}>
          <PostHogAppShell>
            {/* Default for light screens; dark screens use ScreenStatusBar. */}
            <StatusBar style="dark" />
            <Stack
              screenOptions={{ headerShown: false }}
              initialRouteName="index"
            >
              <Stack.Screen name="index" />
              <Stack.Screen name="auth/signup" />
              <Stack.Screen name="auth/personalize" />
              <Stack.Screen name="auth/intro" />
              <Stack.Screen name="(tabs)" />
              <Stack.Screen
                name="explore/list"
                options={{ presentation: "card" }}
              />

              <Stack.Screen
                name="activity/mark-played"
                options={{ presentation: "modal" }}
              />
              <Stack.Screen name="communities/index" />
              <Stack.Screen name="communities/[id]" />
              <Stack.Screen name="communities/[id]/invite" />
              <Stack.Screen
                name="communities/create"
                options={{ presentation: "modal" }}
              />
              <Stack.Screen
                name="communities/premium"
                options={{ presentation: "modal" }}
              />
              <Stack.Screen name="friends/index" />
              <Stack.Screen name="friends/discover" />
              <Stack.Screen name="notifications/index" />
              <Stack.Screen
                name="feed/[postId]"
                options={{ presentation: "card" }}
              />
              <Stack.Screen
                name="course/[id]"
                options={{ presentation: "card" }}
              />
              <Stack.Screen
                name="lists/[id]"
                options={{ presentation: "card" }}
              />
              <Stack.Screen name="passport/[userId]" />
              <Stack.Screen name="profile/edit-club" />
              <Stack.Screen name="profile/edit" />
              <Stack.Screen name="profile/notifications" />
              <Stack.Screen name="profile/privacy" />
              <Stack.Screen name="profile/support" />
              <Stack.Screen
                name="passport/played"
                options={{ presentation: "card" }}
              />
              <Stack.Screen
                name="passport/wishlist"
                options={{ presentation: "card" }}
              />
              <Stack.Screen
                name="profile/edit-memberships"
                options={{ presentation: "modal" }}
              />
              <Stack.Screen
                name="social/[userId]"
                options={{ presentation: "card" }}
              />
            </Stack>
            <AuthModal />
            <AppAlertHost />
            <SplashFade />
          </PostHogAppShell>
        </GestureHandlerRootView>
      </SafeAreaProvider>
    </QueryClientProvider>
  );
}
