/**
 * Keeps a golfer signed in: the stored token lasts 30 days, so swap it for a
 * fresh one while the app is being used. Any failure leaves the current session
 * exactly as it was.
 */
import { useEffect } from "react";
import { AppState } from "react-native";
import * as SecureStore from "expo-secure-store";
import { authKey, secureStoreOptions, useAuthStore } from "./store";

const RENEW_AFTER_MS = 24 * 60 * 60 * 1000;

let renewing = false;

export async function renewSessionIfDue() {
  const { auth } = useAuthStore.getState();
  if (renewing || !auth?.jwt) return;
  if (auth.renewedAt && Date.now() - auth.renewedAt < RENEW_AFTER_MS) return;
  renewing = true;
  try {
    // The global fetch wrapper adds the server address and the Bearer token.
    const response = await fetch("/api/auth/renew", { method: "POST" });
    if (!response.ok) return;
    const { jwt } = await response.json();
    // The golfer may have signed out or in again while we were asking.
    const current = useAuthStore.getState().auth;
    if (!jwt || current?.jwt !== auth.jwt) return;
    const next = { ...current, jwt, renewedAt: Date.now() };
    // Published before it is written, so a sign-out from here on deletes it.
    // (setAuth writes first, which could bring a signed-out session back.)
    useAuthStore.setState({ auth: next });
    await SecureStore.setItemAsync(authKey, JSON.stringify(next), secureStoreOptions);
  } catch {
    // Offline or storage unavailable: try again next time.
  } finally {
    renewing = false;
  }
}

/** Renews on launch and whenever the app returns to the foreground. */
export function useSessionRenewal(isReady) {
  useEffect(() => {
    if (!isReady) return undefined;
    void renewSessionIfDue();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void renewSessionIfDue();
    });
    return () => subscription.remove();
  }, [isReady]);
}
