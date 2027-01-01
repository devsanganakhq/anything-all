import { AppState, Platform } from "react-native";
import {
  QueryClient,
  focusManager,
  onlineManager,
} from "@tanstack/react-query";
import NetInfo from "@react-native-community/netinfo";

/**
 * One cache for the whole app.
 *
 * - staleTime 30 s: screens that stay mounted (tabs, stack screens below the
 *   current one) refetch soon after other people's changes, not after 5 min.
 * - Returning the app to the foreground refetches stale active queries
 *   (React Native has no window focus; focusManager is wired to AppState).
 * - Coming back online refetches as well.
 * Mutations invalidate through utils/queryInvalidation.js.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30 * 1000,
      gcTime: 30 * 60 * 1000,
      retry: 1,
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
    },
  },
});

if (Platform.OS !== "web") {
  focusManager.setEventListener((handleFocus) => {
    const sub = AppState.addEventListener("change", (state) =>
      handleFocus(state === "active"),
    );
    return () => sub.remove();
  });
  onlineManager.setEventListener((setOnline) =>
    NetInfo.addEventListener((state) =>
      setOnline(state.isConnected !== false),
    ),
  );
}

export function resetAppCache() {
  queryClient.cancelQueries();
  queryClient.clear();
}
