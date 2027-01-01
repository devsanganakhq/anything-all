import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/utils/auth/useAuth";

/**
 * The signed-in golfer's profile id (users.id), the id used on rounds, reviews
 * and passport links. The auth store's user.id is the login account's UUID and
 * never matches these.
 */
export function useMyProfileId() {
  const { isAuthenticated } = useAuth();
  const { data } = useQuery({
    queryKey: ["user-profile"],
    enabled: Boolean(isAuthenticated),
    queryFn: async () => {
      const r = await fetch("/api/user/profile");
      if (!r.ok) throw new Error("Failed to load profile");
      return r.json();
    },
  });
  return data?.profile?.id;
}

export function useMyProfileIdState() {
  const { isAuthenticated, isReady } = useAuth();
  const { data, isLoading } = useQuery({
    queryKey: ["user-profile"],
    enabled: Boolean(isReady && isAuthenticated),
    queryFn: async () => {
      const r = await fetch("/api/user/profile");
      if (!r.ok) throw new Error("Failed to load profile");
      return r.json();
    },
  });
  return {
    myId: data?.profile?.id,
    isLoading: !isReady || (Boolean(isAuthenticated) && isLoading),
    isAuthenticated: Boolean(isAuthenticated),
  };
}
