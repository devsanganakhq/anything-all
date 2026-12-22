const PRODUCTION_SHARE_ORIGIN = "https://anything-all.vercel.app";
const configured =
  process.env.EXPO_PUBLIC_SHARE_BASE_URL || PRODUCTION_SHARE_ORIGIN;

// Each kind has a web fallback page (web/src/app/<kind>/[id]) and an in-app
// route of the same path, claimed by app.config.js for App/Universal Links.
const KINDS = ["course", "feed", "lists", "passport"];

export function shareLink(kind, id) {
  const base = new URL(configured).origin;
  // Universal Link routers can hand `id` back as an array (`["12", "1"]`) on
  // edge cases. Accept the first numeric entry rather than throwing from
  // deep inside a Share handler, which the callers swallow silently.
  const raw = Array.isArray(id) ? id[0] : id;
  if (!KINDS.includes(kind) || !/^\d+$/.test(String(raw)))
    throw Error("Invalid share link");
  return `${base}/${kind}/${raw}`;
}
