/**
 * The image for a list, or for a course without a photo.
 *
 * `slot` is the place it appears (list_card, course_card, club_header). Each can
 * have its own default and be set to Fit (whole image, with a soft copy of itself
 * around it) or Fill (edge to edge) in the admin panel. Without a slot the image
 * is shown whole.
 *
 * With `list` (from the lists API), shows that list's own image or the default.
 */
import React, { useState } from "react";
import { View } from "react-native";
import { Image } from "expo-image";
import { resolveImageUrl, useDefaultCourseImage, useImageSlot } from "@/utils/branding";
export const DEFAULT_BRAND_IMAGE = require("../../assets/images/default-course-banner.jpg");

const FILL = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 };

export function BrandImage({ list, slot, style, label }) {
  const cachedDefault = useDefaultCourseImage();
  const place = useImageSlot(slot);
  const fill = place.fit === "cover";
  const [failed, setFailed] = useState([]);

  let candidates = [place.url, cachedDefault];
  if (list?.image_url) {
    // Uploaded images are served by the API; anything else is the built-in one.
    candidates = list.image_url.startsWith("/api/")
      ? [resolveImageUrl(list.image_url), place.url, cachedDefault]
      : [];
  }
  const url = candidates.find((u) => u && !failed.includes(u)) || null;
  const source = url ? { uri: url } : DEFAULT_BRAND_IMAGE;

  return (
    <View style={[{ overflow: "hidden", backgroundColor: "#0b160f" }, style]}>
      {fill ? null : (
        <Image source={source} style={FILL} contentFit="cover" blurRadius={30} cachePolicy="memory-disk" />
      )}
      <Image
        testID="brand-image"
        source={source}
        accessibilityLabel={label}
        style={{ width: "100%", height: "100%" }}
        contentFit={fill ? "cover" : "contain"}
        cachePolicy="memory-disk"
        transition={150}
        onError={() => url && setFailed((f) => (f.includes(url) ? f : [...f, url]))}
      />
    </View>
  );
}
