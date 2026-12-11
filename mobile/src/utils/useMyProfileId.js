import { useQuery } from "@tanstack/react-query";

/**
 * The signed-in golfer's profile id (users.id), the id used on rounds, reviews
 * and passport links. The auth store's user.id is the login account's UUID and
 * never matches these.
 */
export function useMyProfileId() {
  const { data } = useQuery({
    queryKey: ["user-profile"],
    queryFn: async () => {
      const r = await fetch("/api/user/profile");
      if (!r.ok) throw new Error("Failed to load profile");
      return r.json();
    },
  });
  return data?.profile?.id;
}
