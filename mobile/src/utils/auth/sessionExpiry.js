/**
 * A stored sign-in token can stop working: it expires, or it was issued by a
 * different server (for example after moving from the App Store build to a
 * TestFlight build). Without this the app stays "signed in" and every screen
 * fails with "Couldn't load".
 *
 * Several routes answer 401 for their own internal errors, so one 401 is not
 * enough. The profile endpoint answers 401 UNAUTHENTICATED only when the token
 * itself is rejected; sign out only when it says so.
 */
import { Alert } from "react-native";
import { useAuthStore } from "./store";

let checking = false;

export async function expireSessionIfRejected(jwt, request, baseURL) {
  if (checking || useAuthStore.getState().auth?.jwt !== jwt) return;
  checking = true;
  try {
    const response = await request(`${baseURL}/api/user/profile`, {
      headers: { authorization: `Bearer ${jwt}` },
    });
    if (response.status !== 401) return;
    const body = await response.json();
    if (body?.error !== "UNAUTHENTICATED") return;

    // The golfer may have signed out or in again while we were asking.
    const state = useAuthStore.getState();
    if (state.auth?.jwt !== jwt) return;
    state.setAuth(null);

    // Required here, not imported at the top: this module is loaded by the
    // global fetch wrapper, before the router and query cache exist.
    require("@/utils/posthog").resetUser();
    require("@/utils/queryClient").resetAppCache();
    require("expo-router").router.replace("/");
    Alert.alert("Signed out", "Your session has expired. Please sign in again.");
  } catch {
    // Offline or an unreadable answer: keep the session.
  } finally {
    checking = false;
  }
}
