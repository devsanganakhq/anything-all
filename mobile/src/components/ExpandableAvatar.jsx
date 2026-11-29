/**
 * Passport avatar that opens full screen when tapped (#19).
 * Pinch / double-tap zoom via ZoomablePhoto; initials-only avatars are not
 * tappable (there is nothing larger to show).
 */
import React, { useState } from "react";
import {
  Modal,
  Pressable,
  StatusBar,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { X } from "lucide-react-native";
import { UserAvatar, isRealPhotoUrl } from "./UserAvatar";
import { ZoomablePhoto } from "./ZoomablePhoto";

export function ExpandableAvatar({ uri, name, ...avatarProps }) {
  const [open, setOpen] = useState(false);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const hasPhoto = isRealPhotoUrl(uri);

  const avatar = <UserAvatar uri={uri} name={name} {...avatarProps} />;
  if (!hasPhoto) return avatar;

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="imagebutton"
        accessibilityLabel={`View ${name ? `${name}'s` : "profile"} photo`}
        accessibilityHint="Opens the photo full screen"
        hitSlop={6}
      >
        {avatar}
      </Pressable>
      <Modal
        visible={open}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setOpen(false)}
      >
        <GestureHandlerRootView style={{ flex: 1 }}>
          <StatusBar barStyle="light-content" />
          <View style={{ flex: 1, backgroundColor: "#000", justifyContent: "center" }}>
            <ZoomablePhoto uri={uri} width={width} height={height} />
            {name ? (
              <Text
                numberOfLines={1}
                style={{
                  position: "absolute",
                  bottom: insets.bottom + 24,
                  left: 24,
                  right: 24,
                  textAlign: "center",
                  color: "#fff",
                  fontSize: 15,
                  fontWeight: "600",
                }}
              >
                {name}
              </Text>
            ) : null}
            <TouchableOpacity
              onPress={() => setOpen(false)}
              accessibilityRole="button"
              accessibilityLabel="Close photo"
              hitSlop={12}
              style={{
                position: "absolute",
                top: insets.top + 12,
                right: 16,
                width: 40,
                height: 40,
                borderRadius: 20,
                backgroundColor: "rgba(255,255,255,0.16)",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <X color="#fff" size={22} strokeWidth={2} />
            </TouchableOpacity>
          </View>
        </GestureHandlerRootView>
      </Modal>
    </>
  );
}
