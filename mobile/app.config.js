/**
 * Dynamic Expo config on top of app.json.
 *
 * 1. EAS project (unchanged): opt-in build target owned by the client. The
 *    default retains the legacy EAS project until release ownership/signing is
 *    reconciled. Both native update configurations disable OTA updates; this
 *    does not redirect installed apps.
 *
 * 2. Shared links (#16–#18) use the backend the build talks to
 *    (EXPO_PUBLIC_BASE_URL, see src/utils/shareLinks.js). Client test builds
 *    point at the Vercel preview, so the app must also claim that host —
 *    otherwise a link shared from a test build can never open the app.
 *    Android App Links / iOS Universal Links only open hosts listed here and
 *    verified by /.well-known/assetlinks.json and apple-app-site-association.
 */
const CANONICAL_HOST = "anything-all.vercel.app";
const LINK_PATHS = ["/course/", "/feed/", "/lists/", "/passport/"];

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

function withClientProject(config) {
  if (process.env.HEATHLAND_CLIENT_PROJECT !== "1") return config;
  return {
    ...config,
    owner: "heathlandlinkss-team",
    slug: "heathland-links",
    extra: {
      ...config.extra,
      eas: {
        ...config.extra?.eas,
        projectId: "e0fb8315-39d2-4caa-98b3-194111bb0d1e",
      },
    },
  };
}

function withSharedLinks(config) {
  const hosts = [
    ...new Set(
      [CANONICAL_HOST, hostOf(process.env.EXPO_PUBLIC_BASE_URL)].filter(Boolean),
    ),
  ];
  return {
    ...config,
    ios: {
      ...config.ios,
      associatedDomains: hosts.map((host) => `applinks:${host}`),
    },
    android: {
      ...config.android,
      intentFilters: [
        {
          action: "VIEW",
          autoVerify: true,
          data: hosts.flatMap((host) =>
            LINK_PATHS.map((pathPrefix) => ({ scheme: "https", host, pathPrefix })),
          ),
          category: ["BROWSABLE", "DEFAULT"],
        },
      ],
    },
  };
}

module.exports = ({ config }) => withSharedLinks(withClientProject(config));
