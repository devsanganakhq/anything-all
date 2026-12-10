/**
 * The owner-managed default image for lists and courses without their own. The
 * last value is cached on the device, and refreshed on every app open, return to
 * the foreground and visit to the lists. null = use the image built into the app.
 */
import { useEffect } from "react";
import { AppState } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";

const STORAGE_KEY = "hl.defaultCourseImage";
const useBranding = create(() => ({ url: null }));
let started = false;
let fresh = false;

/** Server paths are relative to the API. */
export const resolveImageUrl = (path) =>
  path?.startsWith("/") ? `${process.env.EXPO_PUBLIC_BASE_URL}${path}` : path;

export async function refreshBranding() {
  try {
    const response = await fetch("/api/branding");
    if (!response.ok) return; // keep the cached image
    const body = await response.json();
    const path = (body?.defaultListingImage || body?.defaultCourseImage)?.url;
    const url = path ? resolveImageUrl(path) : null;
    fresh = true;
    useBranding.setState({ url });
    if (url) await AsyncStorage.setItem(STORAGE_KEY, url);
    else await AsyncStorage.removeItem(STORAGE_KEY);
  } catch {
    // Offline: keep the cached image.
  }
}

function start() {
  if (started) return;
  started = true;
  AsyncStorage.getItem(STORAGE_KEY)
    .then((url) => {
      if (url && !fresh) useBranding.setState({ url });
    })
    .catch(() => {});
  refreshBranding();
  AppState.addEventListener("change", (state) => {
    if (state === "active") refreshBranding();
  });
}

export function useDefaultCourseImage() {
  useEffect(start, []);
  return useBranding((state) => state.url);
}
