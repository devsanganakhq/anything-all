// Sizing rules for post photos. Ratios are width / height.
export const TALLEST_RATIO = 4 / 5;
export const WIDEST_RATIO = 1.91;
// Shown until the first photo's real size is known.
export const PENDING_RATIO = 1;

export function frameRatio(firstPhotoRatio) {
  if (!(firstPhotoRatio > 0)) return PENDING_RATIO;
  return Math.min(WIDEST_RATIO, Math.max(TALLEST_RATIO, firstPhotoRatio));
}

/** True when a photo shown whole would leave empty space in the frame. */
export function needsBackdrop(photoRatio, frame) {
  if (!(photoRatio > 0)) return false;
  return Math.abs(photoRatio / frame - 1) > 0.01;
}
