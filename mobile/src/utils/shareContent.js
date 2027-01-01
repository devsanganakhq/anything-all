import { Platform } from "react-native";

/**
 * Content for Share.share() with the link appearing once. iOS adds `url` to the
 * message itself, so repeating it in the text showed the link twice. Android
 * ignores `url`, so there it has to be part of the message.
 */
export function shareContent(text, url, title) {
  const content =
    !url || Platform.OS === "ios"
      ? { message: text, ...(url ? { url } : {}) }
      : { message: `${text}\n${url}` };
  return title ? { ...content, title } : content;
}
