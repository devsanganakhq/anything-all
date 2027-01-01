/**
 * CourseImagePlaceholder — Heathland Links
 *
 * Default club/course banner when no approved photo is available.
 * Real club banners always win; this only renders when those are missing.
 * The image is the one set in the admin panel's Branding page, else built in.
 * The course name is not drawn here; every screen already shows it alongside.
 *
 * Props:
 *   courseName  string   — read out by screen readers
 *   height      number   — container height (default 220)
 *   style       object?  — additional View style overrides
 *   slot        string   — "course_card" (default) or "club_header"
 */
import React from "react";
import { BrandImage, DEFAULT_BRAND_IMAGE } from "@/components/BrandImage";

export const DEFAULT_COURSE_BANNER = DEFAULT_BRAND_IMAGE;

export function CourseImagePlaceholder({
  courseName = "Golf Course",
  height = 220,
  style,
  slot = "course_card",
}) {
  return <BrandImage slot={slot} label={courseName} style={[{ height }, style]} />;
}

export default CourseImagePlaceholder;
