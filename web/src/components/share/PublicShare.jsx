"use client";
import { useEffect, useState } from "react";
import { useParams } from "react-router";
import BrandedPage from "./BrandedPage";
import { IOS_APP_STORE_URL, ANDROID_PLAY_STORE_URL } from "./storeLinks";
export default function PublicShare({ kind }) {
  const params = useParams(),
    id = params.id || params.postId || params.userId;
  const [data, setData] = useState(null),
    [error, setError] = useState("");
  useEffect(() => {
    const c = new AbortController();
    setData(null);
    setError("");
    const api =
      kind === "course"
        ? `/api/courses/${id}`
        : kind === "passport"
          ? `/api/social/profile/${id}`
          : `/api/${kind}/${id}`;
    fetch(api, {
      signal: c.signal,
    })
      .then(async (r) => {
        if (!r.ok)
          throw Error(
            r.status === 401
              ? "Sign in to view this post."
              : "This page is unavailable or private.",
          );
        return r.json();
      })
      .then(setData)
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    return () => c.abort();
  }, [id, kind]);
  const item = data?.course || data?.post || data?.list || data?.profile;
  const passportLine =
    kind === "passport" && item && !item.private
      ? [
          item.home_club,
          item.courses_played != null && `${item.courses_played} courses played`,
          item.countries_played != null && `${item.countries_played} countries`,
        ]
          .filter(Boolean)
          .join(" · ")
      : "";
  const title =
    kind === "passport"
      ? item?.name
        ? `${item.name}'s Golf Passport`
        : "Golf Passport"
      : kind === "course"
      ? [item?.club_name, item?.name]
          .filter(Boolean)
          .filter((v, i, a) => a.indexOf(v) === i)
          .join(", ")
      : kind === "lists"
        ? item?.title
        : item?.author_name
          ? "A post from " + item.author_name
          : "Heathland Links";
  return (
    <BrandedPage>
        <h1 className="text-3xl mb-4">{title || "Heathland Links"}</h1>
        {error ? (
          <p role="status" className="mb-5">
            {error}
          </p>
        ) : !item ? (
          <p>Loading…</p>
        ) : (
          <>
            {kind === "course" && (
              <p className="mb-5">
                {[item.county, item.country].filter(Boolean).join(", ")}
              </p>
            )}
            {kind === "passport" && (
              <p className="mb-5">
                {item.private
                  ? "This passport is private. Open it in the app to send a friend request."
                  : passportLine}
              </p>
            )}
            <p className="whitespace-pre-wrap mb-6">
              {kind === "passport"
                ? item.bio || ""
                : item.caption || item.description || ""}
            </p>
          </>
        )}
        <a
          href={`heathlandlinks://${kind}/${id}`}
          className="inline-block rounded-lg bg-[#1B3828] text-white px-6 py-3 font-medium"
        >
          Open in Heathland Links
        </a>
        <div className="mt-6 pt-5 border-t border-[#E3DED5]">
          <p className="text-xs text-[#5a6e61] mb-3">
            Don&apos;t have the app yet? Download Heathland Links:
          </p>
          <div className="flex flex-wrap gap-3">
            <a
              href={IOS_APP_STORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center rounded-lg border border-[#1B3828] text-[#1B3828] px-4 py-2 text-sm font-semibold hover:bg-[#1B3828] hover:text-white transition-colors"
            >
              App Store
            </a>
            <a
              href={ANDROID_PLAY_STORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center rounded-lg border border-[#1B3828] text-[#1B3828] px-4 py-2 text-sm font-semibold hover:bg-[#1B3828] hover:text-white transition-colors"
            >
              Google Play
            </a>
          </div>
        </div>
        <a
          href={`/account/signin?callbackUrl=${encodeURIComponent(`/${kind}/${id}`)}`}
          className="block mt-5 underline text-sm"
        >
          Sign in
        </a>
    </BrandedPage>
  );
}
