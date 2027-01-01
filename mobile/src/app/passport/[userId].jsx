/**
 * Shared passport link: https://<host>/passport/<userId> (#16).
 * Opens the golfer's passport in the app — your own Passport tab when the
 * link is yours, otherwise their passport (privacy rules apply there).
 * Static siblings (achievements, history, played, wishlist) take precedence.
 */
import { Redirect, useLocalSearchParams } from "expo-router";
import { useMyProfileIdState } from "@/utils/useMyProfileId";

export default function SharedPassportLink() {
  const { userId } = useLocalSearchParams();
  const { myId, isLoading, isAuthenticated } = useMyProfileIdState();
  const id = String(userId || "");
  if (!/^\d+$/.test(id)) return <Redirect href={isAuthenticated ? "/(tabs)/home" : "/"} />;
  if (isLoading) return null;
  if (myId != null && String(myId) === id)
    return <Redirect href="/(tabs)/passport" />;
  return <Redirect href={{ pathname: "/social/[userId]", params: { userId: id } }} />;
}
