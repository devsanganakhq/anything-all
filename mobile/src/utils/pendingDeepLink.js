import { Linking } from "react-native";

/**
 * Parse a Heathland Links Universal Link, App Link, or custom-scheme URL into
 * an internal Expo Router path (`/course/:id`, `/feed/:id`, `/lists/:id`, `/passport/:id`).
 */
export function parseSharedDeepLink(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  try {
    const parsed = new URL(rawUrl);
    let segments = parsed.pathname.split("/").filter(Boolean);
    if (parsed.protocol === "heathlandlinks:" && parsed.hostname) {
      segments = [parsed.hostname, ...segments];
    }
    if (segments.length >= 2) {
      const [kind, id] = segments;
      if (
        ["course", "feed", "lists", "passport"].includes(kind) &&
        /^\d+$/.test(id)
      ) {
        return `/${kind}/${id}`;
      }
    }
  } catch {}
  return null;
}

let initialCheckPromise = null;
let initialConsumed = false;

export function getInitialDeepLinkTarget() {
  if (!initialCheckPromise) {
    initialCheckPromise = Linking.getInitialURL()
      .then((url) => parseSharedDeepLink(url))
      .catch(() => null);
  }
  return initialCheckPromise;
}

/**
 * Returns `{ target, alreadyConsumed }` so neither `_layout.jsx` nor `index.jsx`
 * can race and overwrite an initial deep link with `/(tabs)/home`.
 */
export async function claimInitialDeepLinkTarget() {
  const target = await getInitialDeepLinkTarget();
  if (!target) return { target: null, alreadyConsumed: false };
  if (initialConsumed) return { target, alreadyConsumed: true };
  initialConsumed = true;
  return { target, alreadyConsumed: false };
}
