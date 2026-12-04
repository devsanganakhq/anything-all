/**
 * Entry loading screen (#1). The native splash covers the screen with the
 * Heathland Links brand image (HL monogram + wordmark + tagline) on #091811
 * (app.json → expo-splash-screen). This overlay matches it pixel-for-pixel,
 * so hiding the native splash is invisible, then fades gently into the app.
 */
import React, { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet } from "react-native";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";

const SPLASH = require("../../assets/images/splash-logo.png");
const BACKGROUND = "#091811";

export function SplashFade() {
  const opacity = useRef(new Animated.Value(1)).current;
  const scale = useRef(new Animated.Value(1)).current;
  const [done, setDone] = useState(false);

  useEffect(() => {
    // The overlay is on screen now — swap out the native splash under it.
    SplashScreen.hideAsync().catch(() => {});
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 0,
        duration: 420,
        delay: 220,
        useNativeDriver: true,
      }),
      Animated.timing(scale, {
        toValue: 1.04,
        duration: 600,
        useNativeDriver: true,
      }),
    ]).start(() => setDone(true));
  }, [opacity, scale]);

  if (done) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        {
          backgroundColor: BACKGROUND,
          opacity,
          zIndex: 1000,
          elevation: 1000,
        },
      ]}
    >
      <StatusBar style="light" />
      <Animated.Image
        source={SPLASH}
        resizeMode="cover"
        style={[
          StyleSheet.absoluteFill,
          { transform: [{ scale }] },
        ]}
      />
    </Animated.View>
  );
}
