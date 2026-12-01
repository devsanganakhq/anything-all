import { useEffect, useState } from "react";
import { Keyboard, Platform } from "react-native";

/**
 * Android only: how many points of the referenced view the keyboard covers.
 * Zero when the window already resized for the keyboard, and always zero once
 * it closes. iOS is handled by KeyboardAvoidingView.
 */
export function useKeyboardOverlap(ref) {
  const [overlap, setOverlap] = useState(0);
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const shown = Keyboard.addListener("keyboardDidShow", (event) => {
      ref.current?.measureInWindow((_x, y, _width, height) => {
        setOverlap(Math.max(0, y + height - event.endCoordinates.screenY));
      });
    });
    const hidden = Keyboard.addListener("keyboardDidHide", () => setOverlap(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, [ref]);
  return overlap;
}
