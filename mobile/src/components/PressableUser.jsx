import React, { useRef } from "react";
import { TouchableOpacity, View } from "react-native";
import { useIsSelfUser, useOpenUserProfile } from "@/utils/openUserProfile";

// Global short debounce so rapid taps on a commenter/author never stack
// duplicate passport screens (client #17).
let lastProfileNavAt = 0;

/**
 * Tapping another golfer opens their social profile (request / follow).
 * Tapping your own avatar or name does nothing.
 * Optional `onBeforeNavigate` closes modals (such as the comment sheet) before
 * pushing the passport screen so the profile opens on top cleanly.
 */
export function PressableUser({
  userId,
  children,
  style,
  disabled,
  onBeforeNavigate,
  ...rest
}) {
  const openProfile = useOpenUserProfile();
  const isSelf = useIsSelfUser(userId);
  const timerRef = useRef(null);
  const id = Number(userId);
  const canOpen = Number.isFinite(id) && id > 0 && !isSelf && !disabled;

  if (!canOpen) {
    return <View style={style}>{children}</View>;
  }

  const handlePress = () => {
    const now = Date.now();
    if (now - lastProfileNavAt < 650) return;
    lastProfileNavAt = now;
    if (typeof onBeforeNavigate === "function") {
      onBeforeNavigate();
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        openProfile(id);
      }, 60);
      return;
    }
    openProfile(id);
  };

  return (
    <TouchableOpacity
      onPress={handlePress}
      activeOpacity={0.75}
      style={style}
      accessibilityRole="button"
      accessibilityLabel="View golfer profile"
      {...rest}
    >
      {children}
    </TouchableOpacity>
  );
}
