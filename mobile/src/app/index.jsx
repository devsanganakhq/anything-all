import React, { useEffect } from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { Image } from "expo-image";
import { useRouter, usePathname } from "expo-router";
import { useIsFocused } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScreenStatusBar } from "@/components/ScreenStatusBar";
import { useAuth } from "@/utils/auth/useAuth";
import { claimInitialDeepLinkTarget } from "@/utils/pendingDeepLink";

// ── Official Welcome Screen artwork — do NOT regenerate or replace ──
const ARTWORK = require("../../assets/images/welcome-original.png");

export default function WelcomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isAuthenticated, isReady, signUp, signIn } = useAuth();
  const pathname = usePathname();
  const isFocused = useIsFocused();

  // Authenticated users bypass this screen entirely — but only when it is the
  // screen being shown. When the app is opened from a shared link
  // (/course/12, /feed/34, /passport/5) this screen is mounted *underneath*
  // the linked screen as the stack's initial route; replacing here used to
  // throw the golfer onto Home instead of the shared content (#17, #18).
  useEffect(() => {
    if (!isReady || !isAuthenticated || !isFocused || pathname !== "/") return;
    let active = true;
    claimInitialDeepLinkTarget().then(({ target, alreadyConsumed }) => {
      if (!active) return;
      if (target) {
        if (!alreadyConsumed) router.replace(target);
        return;
      }
      router.replace("/(tabs)/home");
    });
    return () => {
      active = false;
    };
  }, [isReady, isAuthenticated, isFocused, pathname, router]);

  if (!isReady || isAuthenticated) return null;

  // The artwork has "THE DIGITAL GOLF PASSPORT" baked in at the very bottom.
  // Push buttons up enough to sit evenly above that footer text.
  const footerReserve = Math.max(insets.bottom, 16) + 80;

  return (
    <View style={{ flex: 1, backgroundColor: "#0e1e15" }}>
      <ScreenStatusBar style="light" />

      {/* Production artwork — fills screen edge-to-edge, nothing cropped */}
      <Image
        source={ARTWORK}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
        contentFit="cover"
        transition={200}
      />

      {/* ── Two real interactive buttons, sitting above the footer text ── */}
      <View
        style={{
          position: "absolute",
          left: 28,
          right: 28,
          bottom: footerReserve,
        }}
      >
        {/* CREATE ACCOUNT — dark green fill, gold border */}
        <TouchableOpacity
          onPress={() => signUp()}
          accessibilityRole="button"
          accessibilityLabel="Create a Heathland Links account"
          activeOpacity={0.82}
          style={{
            backgroundColor: "#1B3828",
            borderWidth: 1.5,
            borderColor: "#C9A84C",
            borderRadius: 6,
            paddingVertical: 16,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text
            style={{
              color: "#F5F1EB",
              fontSize: 11,
              fontWeight: "700",
              letterSpacing: 2.6,
            }}
          >
            CREATE ACCOUNT
          </Text>
        </TouchableOpacity>

        <View style={{ height: 14 }} />

        {/* LOG IN — transparent, cream outline */}
        <TouchableOpacity
          onPress={() => signIn()}
          accessibilityRole="button"
          accessibilityLabel="Log in to Heathland Links"
          activeOpacity={0.75}
          style={{
            backgroundColor: "transparent",
            borderWidth: 1.5,
            borderColor: "rgba(245,241,235,0.65)",
            borderRadius: 6,
            paddingVertical: 16,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text
            style={{
              color: "#F5F1EB",
              fontSize: 11,
              fontWeight: "700",
              letterSpacing: 2.6,
            }}
          >
            LOG IN
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
