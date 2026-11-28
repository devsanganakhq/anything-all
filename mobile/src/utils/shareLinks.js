const configured =
  process.env.EXPO_PUBLIC_BASE_URL || "https://anything-all.vercel.app";

// Each kind has a web fallback page (web/src/app/<kind>/[id]) and an in-app
// route of the same path, claimed by app.config.js for App/Universal Links.
const KINDS = ["course", "feed", "lists", "passport"];

export function shareLink(kind, id) {
  const base = new URL(configured).origin;
  if (!KINDS.includes(kind) || !/^\d+$/.test(String(id)))
    throw Error("Invalid share link");
  return `${base}/${kind}/${id}`;
}
