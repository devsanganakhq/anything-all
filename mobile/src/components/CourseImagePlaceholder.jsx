/**
 * CourseImagePlaceholder — Heathland Links
 *
 * Default club/course banner when no approved photo is available.
 * Real club banners always win; this only renders when those are missing.
 *
 * The image is square: the banner artwork in the middle with plain background
 * around it. "cover" fills any container edge to edge and only ever trims that
 * background, so the artwork is whole for width/height ratios from 0.7 to 5.
 * The course name is not drawn here; every screen already shows it alongside.
 *
 * Props:
 *   courseName  string   — read out by screen readers
 *   height      number   — container height (default 220)
 *   style       object?  — additional View style overrides
 */
import React, { useState } from "react";
import { View } from "react-native";
import { Image } from "expo-image";
import { useDefaultCourseImage } from "@/utils/branding";

export const DEFAULT_COURSE_BANNER = require("../../assets/images/default-course-banner.jpg");

export function CourseImagePlaceholder({
  courseName = "Golf Course",
  height = 220,
  style,
}) {
  // The owner's image from the admin panel, else the one built into the app.
  const custom = useDefaultCourseImage();
  const [failedUrl, setFailedUrl] = useState(null);
  const remote = custom && custom !== failedUrl ? custom : null;
  return (
    <View
      style={[{ height, overflow: "hidden", backgroundColor: "#0b160f" }, style]}
    >
      <Image
        source={remote ? { uri: remote } : DEFAULT_COURSE_BANNER}
        onError={() => remote && setFailedUrl(remote)}
        cachePolicy="memory-disk"
        accessibilityLabel={courseName}
        style={{ width: "100%", height: "100%" }}
        contentFit="cover"
        contentPosition="center"
        transition={200}
      />
    </View>
  );
}

export default CourseImagePlaceholder;
