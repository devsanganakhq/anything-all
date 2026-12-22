/**
 * Full-screen photo viewer: whole photo on black, swipe between photos with a
 * counter, pinch / double-tap zoom, swipe down or X to close. `onClose` gets
 * the index of the photo that was showing.
 */
import React, { useEffect, useRef, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { X } from "lucide-react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { ZoomablePhoto } from "@/components/ZoomablePhoto";

const CLOSE_DISTANCE = 110;
const CLOSE_VELOCITY = 900;

export function ReviewPhotoLightbox({ lightbox, photos, onClose }) {
  const { width, height } = useWindowDimensions();
  const startIndex = lightbox?.index || 0;
  const [activeIdx, setActiveIdx] = useState(startIndex);
  const [zoomed, setZoomed] = useState(false);
  const strip = useRef(null);
  const positioned = useRef(false);
  const dragY = useSharedValue(0);
  const photoHeight = height * 0.78;
  const many = photos.length > 1;

  useEffect(() => {
    if (lightbox) {
      setActiveIdx(lightbox.index || 0);
      setZoomed(false);
      positioned.current = false;
      dragY.value = 0;
    }
  }, [lightbox, dragY]);

  const close = () => onClose(many ? activeIdx : startIndex);

  // Downward drag only; sideways drags fail it so the photos still page.
  const swipeDown = Gesture.Pan()
    .withTestId("viewer-swipe-down")
    .enabled(!zoomed)
    .maxPointers(1)
    .activeOffsetY(15)
    .failOffsetX([-20, 20])
    .onUpdate((e) => {
      dragY.value = Math.max(0, e.translationY);
    })
    .onEnd((e) => {
      if (e.translationY > CLOSE_DISTANCE || e.velocityY > CLOSE_VELOCITY) runOnJS(close)();
      else dragY.value = withTiming(0);
    });

  const dragStyle = useAnimatedStyle(() => ({ transform: [{ translateY: dragY.value }] }));
  const shown = many ? activeIdx : startIndex;
  const caption = lightbox?.captions?.[shown];

  return (
    <Modal
      visible={!!lightbox}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={close}
    >
      {/* Modals render outside the app root, so gestures need their own root. */}
      <GestureHandlerRootView style={{ flex: 1 }}>
        <View style={{ flex: 1, backgroundColor: "#000" }}>
          <GestureDetector gesture={swipeDown}>
            <Animated.View style={[{ flex: 1, justifyContent: "center", alignItems: "center" }, dragStyle]}>
              <Pressable
                onPress={close}
                accessible={false}
                style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }}
              />
              {many ? (
                <ScrollView
                  key={startIndex}
                  ref={strip}
                  testID="viewer-strip"
                  horizontal
                  pagingEnabled
                  scrollEnabled={!zoomed}
                  showsHorizontalScrollIndicator={false}
                  contentOffset={{ x: startIndex * width, y: 0 }}
                  // Some Android versions ignore contentOffset on first layout.
                  onContentSizeChange={() => {
                    if (positioned.current) return;
                    positioned.current = true;
                    strip.current?.scrollTo?.({ x: startIndex * width, animated: false });
                  }}
                  scrollEventThrottle={16}
                  onScroll={(event) => {
                    const i = Math.round(event.nativeEvent.contentOffset.x / width);
                    if (i !== activeIdx && i >= 0 && i < photos.length) setActiveIdx(i);
                  }}
                  style={{ flexGrow: 0, width, height: photoHeight }}
                >
                  {photos.map((uri, index) =>
                    Math.abs(index - activeIdx) <= 1 ? (
                      <ZoomablePhoto
                        key={`${uri}-${index}`}
                        uri={uri}
                        width={width}
                        height={photoHeight}
                        onZoomChange={setZoomed}
                      />
                    ) : (
                      <View key={`${uri}-${index}`} style={{ width, height: photoHeight }} />
                    ),
                  )}
                </ScrollView>
              ) : lightbox?.uri ? (
                <ZoomablePhoto uri={lightbox.uri} width={width} height={photoHeight} onZoomChange={setZoomed} />
              ) : null}
            </Animated.View>
          </GestureDetector>

          <TouchableOpacity
            onPress={close}
            accessibilityRole="button"
            accessibilityLabel="Close photo"
            hitSlop={12}
            style={{ position: "absolute", top: 56, right: 20, zIndex: 2 }}
          >
            <X color="#fff" size={26} strokeWidth={2} />
          </TouchableOpacity>
          {caption ? (
            <Text style={{ position: "absolute", bottom: 80, left: 24, right: 24, textAlign: "center", color: "#fff", fontSize: 13 }}>
              {caption}
            </Text>
          ) : null}
          {many ? (
            <Text
              pointerEvents="none"
              style={{ position: "absolute", bottom: 48, left: 0, right: 0, textAlign: "center", color: "#fff", fontSize: 14, fontWeight: "700" }}
            >
              {activeIdx + 1} / {photos.length}
            </Text>
          ) : null}
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}
