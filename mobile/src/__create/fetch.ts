import * as SecureStore from "expo-secure-store";
import { fetch as expoFetch } from "expo/fetch";
import { authKey, secureStoreOptions, useAuthStore } from "@/utils/auth/store";
import { expireSessionIfRejected } from "@/utils/auth/sessionExpiry";

const originalFetch = fetch;

const getURLFromArgs = (...args: Parameters<typeof fetch>) => {
  const [urlArg] = args;
  let url: string | null;
  if (typeof urlArg === "string") {
    url = urlArg;
  } else if (urlArg instanceof URL) {
    url = urlArg.href;
  } else if (typeof urlArg === "object" && urlArg !== null) {
    url = urlArg.url;
  } else {
    url = null;
  }
  return url;
};

const isFileURL = (url: string) => {
  return url.startsWith("file://") || url.startsWith("data:");
};

const isFirstPartyURL = (url: string) => {
  if (url.startsWith("/") && !url.startsWith("//")) return true;
  try {
    return (
      !!process.env.EXPO_PUBLIC_BASE_URL &&
      new URL(url).origin === new URL(process.env.EXPO_PUBLIC_BASE_URL).origin
    );
  } catch {
    return false;
  }
};

const isSecondPartyURL = (url: string) => {
  return url.startsWith("/_create/");
};

type Params = Parameters<typeof expoFetch>;
const fetchToWeb = async function fetchWithHeaders(...args: Params) {
  const firstPartyURL = process.env.EXPO_PUBLIC_BASE_URL;
  const secondPartyURL = process.env.EXPO_PUBLIC_PROXY_BASE_URL;
  const [input, init] = args;
  const url = getURLFromArgs(input, init);
  if (!url) {
    return expoFetch(input, init);
  }

  if (isFileURL(url)) {
    return originalFetch(input, init);
  }

  const isExternalFetch = !isFirstPartyURL(url);
  // we should not add headers to requests that don't go to our own server
  if (isExternalFetch) {
    return expoFetch(input, init);
  }

  let finalInput = input;
  const baseURL = isSecondPartyURL(url) ? secondPartyURL : firstPartyURL;
  if (typeof input === "string") {
    finalInput = input.startsWith("/") ? `${baseURL}${input}` : input;
  } else {
    return expoFetch(input, init);
  }

  const initHeaders = init?.headers ?? {};
  const finalHeaders = new Headers(initHeaders);

  const headers = {
    "x-createxyz-project-group-id": process.env.EXPO_PUBLIC_PROJECT_GROUP_ID,
    "x-createxyz-host": process.env.EXPO_PUBLIC_HOST,
  };

  for (const [key, value] of Object.entries(headers)) {
    if (value) {
      finalHeaders.set(key, value);
    }
  }

  // In-memory auth is the source of truth after hydrate. Falling back to
  // Keychain after logout races deleteItemAsync and re-attaches the old JWT.
  const authState = useAuthStore.getState();
  let auth = authState.auth;
  if (!auth && !authState.isReady) {
    auth = await SecureStore.getItemAsync(authKey, secureStoreOptions)
      .then((stored) => {
        return stored ? JSON.parse(stored) : null;
      })
      .catch(() => {
        return null;
      });
  }

  if (auth) {
    finalHeaders.set("authorization", `Bearer ${auth.jwt}`);
  }

  const response = await expoFetch(finalInput, {
    ...init,
    headers: finalHeaders,
  });
  if (response.status === 401 && auth && firstPartyURL) {
    // Not awaited: the caller still gets its response straight away.
    void expireSessionIfRejected(auth.jwt, expoFetch, firstPartyURL);
  }
  return response;
};

export default fetchToWeb;
