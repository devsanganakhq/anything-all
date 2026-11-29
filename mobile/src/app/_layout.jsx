import { usePushNotifications } from "@/utils/usePushNotifications";
import { useAuth } from "@/utils/auth/useAuth";
import { AuthModal } from "@/utils/auth/useAuthModal";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { Text, TextInput } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";

// #21 — cap Android system-font scaling (Largest setting) so tight tiles,
// badges, chips, and fixed-height buttons stay legible without clipping or
// overlapping. Individual screens can still opt out with their own prop.
Text.defaultProps = Text.defaultProps || {};
if (Text.defaultProps.maxFontSizeMultiplier == null) {
  Text.defaultProps.maxFontSizeMultiplier = 1.35;
}
TextInput.defaultProps = TextInput.defaultProps || {};
if (TextInput.defaultProps.maxFontSizeMultiplier == null) {
  TextInput.defaultProps.maxFontSizeMultiplier = 1.35;
}
import {
  SafeAreaProvider,
  initialWindowMetrics,
} from "react-native-safe-area-context";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/utils/queryClient";
import { PostHogAppShell } from "@/utils/PostHogAppShell";
import { SplashFade } from "@/components/SplashFade";
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  usePushNotifications();
  const { initiate, isReady } = useAuth();

  useEffect(() => {
    initiate();
  }, [initiate]);

  // The native splash is hidden by <SplashFade> once it is drawn on top (#1).
  if (!isReady) {
    return null;
  }

  return (
    <QueryClientProvider client={queryClient}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <GestureHandlerRootView style={{ flex: 1 }}>
          <PostHogAppShell>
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
              <Stack.Screen name="friends/index" />
              <Stack.Screen name="friends/discover" />
              <Stack.Screen name="notifications/index" />
              <Stack.Screen
                name="feed/[postId]"
                options={{ presentation: "card" }}
              />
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
            <SplashFade />
          </PostHogAppShell>
        </GestureHandlerRootView>
      </SafeAreaProvider>
    </QueryClientProvider>
  );
}
