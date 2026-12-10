/**
 * The image for a list, or for a course without a photo. Shown whole (never
 * cropped), with a soft copy of itself filling any space around it.
 *
 * Without `list`, shows the owner's default image, else the built-in one.
 * With `list` (from the lists API), shows that list's own image or the default.
 */
import React, { useState } from "react";
import { View } from "react-native";
import { Image } from "expo-image";
import { resolveImageUrl, useDefaultCourseImage } from "@/utils/branding";

export const DEFAULT_BRAND_IMAGE = require("../../assets/images/default-course-banner.jpg");

const FILL = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 };

export function BrandImage({ list, style, label }) {
  const cachedDefault = useDefaultCourseImage();
  const [failed, setFailed] = useState([]);

  let candidates = [cachedDefault];
  if (list?.image_url) {
    // Uploaded images are served by the API; anything else is the built-in one.
    candidates = list.image_url.startsWith("/api/")
      ? [resolveImageUrl(list.image_url), cachedDefault]
      : [];
  }
  const url = candidates.find((u) => u && !failed.includes(u)) || null;
  const source = url ? { uri: url } : DEFAULT_BRAND_IMAGE;

  return (
    <View style={[{ overflow: "hidden", backgroundColor: "#0b160f" }, style]}>
      <Image source={source} style={FILL} contentFit="cover" blurRadius={30} cachePolicy="memory-disk" />
      <Image
        testID="brand-image"
        source={source}
        accessibilityLabel={label}
        style={{ width: "100%", height: "100%" }}
        contentFit="contain"
        cachePolicy="memory-disk"
        transition={150}
        onError={() => url && setFailed((f) => (f.includes(url) ? f : [...f, url]))}
      />
    </View>
  );
}
