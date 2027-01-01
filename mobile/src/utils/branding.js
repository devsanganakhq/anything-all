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
const SLOTS_KEY = "hl.imageSlots";
const NO_SLOT = { url: null, fit: "contain" };
const useBranding = create(() => ({ url: null, slots: {} }));
let started = false;
let fresh = false;

/** Server paths are relative to the API. */
export const resolveImageUrl = (path) => {
  if (!path?.startsWith("/")) return path;
  const base =
    process.env.EXPO_PUBLIC_BASE_URL ||
    process.env.EXPO_PUBLIC_PROXY_BASE_URL ||
    "";
  return base ? `${base}${path}` : path;
};

export async function refreshBranding() {
  try {
    const response = await fetch("/api/branding");
    if (!response.ok) return; // keep the cached image
    const body = await response.json();
    const path = (body?.defaultListingImage || body?.defaultCourseImage)?.url;
    const url = path ? resolveImageUrl(path) : null;
    const slots = Object.fromEntries(
      Object.entries(body?.slots || {}).map(([key, slot]) => [
        key,
        { url: slot?.url ? resolveImageUrl(slot.url) : null, fit: slot?.fit === "cover" ? "cover" : "contain" },
      ]),
    );
    fresh = true;
    useBranding.setState({ url, slots });
    await AsyncStorage.setItem(SLOTS_KEY, JSON.stringify(slots));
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
  AsyncStorage.getItem(SLOTS_KEY)
    .then((slots) => {
      if (slots && !fresh) useBranding.setState({ slots: JSON.parse(slots) });
    })
    .catch(() => {});
  refreshBranding();
  AppState.addEventListener("change", (state) => {
    if (state === "active") refreshBranding();
  });
}

/** A place's own default image (url null = the general one) and how to fit it. */
export function useImageSlot(slot) {
  useEffect(start, []);
  return useBranding((state) => state.slots[slot] || NO_SLOT);
}

export function useDefaultCourseImage() {
  useEffect(start, []);
  return useBranding((state) => state.url);
}
