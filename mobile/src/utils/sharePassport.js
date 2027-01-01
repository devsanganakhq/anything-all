import { Alert, Share } from "react-native";
import { shareLink } from "./shareLinks";
import { shareContent } from "./shareContent";

/**
 * Share a golfer's passport (#16). The link opens the passport in the app
 * (App/Universal Links, see app.config.js) and falls back to the public web
 * page at /passport/<id> for people without the app.
 */
export async function sharePassport({ userId, name, coursesPlayed, isOwn }) {
  let url;
  try {
    url = shareLink("passport", userId);
  } catch {
    Alert.alert("Unable to share", "This passport cannot be shared right now.");
    return;
  }
  const who = isOwn ? "My" : name ? `${name}'s` : "A";
  const stat =
    Number(coursesPlayed) > 0
      ? ` — ${coursesPlayed} ${Number(coursesPlayed) === 1 ? "course" : "courses"} played`
      : "";
  try {
    await Share.share(
      shareContent(
        `${who} golf passport on Heathland Links${stat}.`,
        url,
        `${who} golf passport on Heathland Links`,
      ),
    );
  } catch {
    // Dismissed share sheet or unsupported target: nothing to report.
  }
}
