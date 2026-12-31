/**
 * Post photos: one frame sized from the first photo (4:5 to 1.91:1), every
 * photo shown whole, a blurred copy behind any photo that does not fill the
 * frame, swipe with dots, tap for the full-screen viewer.
 */
import React, { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { Image } from "expo-image";
import { ReviewPhotoLightbox } from "@/components/PhotoViewer";
import { Colors } from "@/constants/theme";
import { SCREEN_W } from "@/components/Home/constants";
import { frameRatio, needsBackdrop } from "@/utils/photoFrame";

// Sizes survive list recycling, so a card keeps its height when it scrolls back.
const knownRatios = new Map();

function Slide({ uri, width, height, ratio, onRatio, onPress, label }) {
  const [failed, setFailed] = useState(false);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="imagebutton"
      accessibilityLabel={label}
      style={{ width, height, overflow: "hidden", backgroundColor: Colors.ivoryDeep }}
    >
      {needsBackdrop(ratio, width / height) ? (
        <View
          testID="photo-backdrop"
          pointerEvents="none"
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
        >
          <Image
            source={{ uri }}
            style={{ width: "100%", height: "100%" }}
            contentFit="cover"
            blurRadius={25}
            cachePolicy="memory-disk"
          />
          <View
            style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.3)" }}
          />
        </View>
      ) : null}
      <Image
        testID="photo"
        source={{ uri }}
        style={{ width: "100%", height: "100%" }}
        contentFit="contain"
        cachePolicy="memory-disk"
        recyclingKey={uri}
        transition={120}
        onLoad={(event) => {
          const { width: w, height: h } = event?.source || {};
          if (w > 0 && h > 0) onRatio(uri, w / h);
        }}
        onError={() => setFailed(true)}
      />
      {failed ? (
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: Colors.textSecondary, fontSize: 13 }}>Photo unavailable</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export function PhotoCarousel({ urls = [], captions, style, onPhotoPress }) {
  const photos = (urls || []).filter(Boolean);
  const [width, setWidth] = useState(SCREEN_W);
  const [index, setIndex] = useState(0);
  const [, setLoaded] = useState(0);
  const [lightbox, setLightbox] = useState(null);
  const strip = useRef(null);

  const first = photos[0];
  useEffect(() => {
    // A different post's photos in the same card: start from the beginning.
    setIndex(0);
    strip.current?.scrollTo?.({ x: 0, animated: false });
  }, [first]);

  if (!photos.length) return null;

  const height = Math.round(width / frameRatio(knownRatios.get(first)));
  const current = Math.min(index, photos.length - 1);

  const onRatio = (uri, ratio) => {
    if (knownRatios.get(uri) === ratio) return;
    knownRatios.set(uri, ratio);
    setLoaded((n) => n + 1);
  };

  const showPhoto = (i) => {
    setIndex(i);
    strip.current?.scrollTo?.({ x: i * width, animated: false });
  };

  return (
    <View
      style={style}
      onLayout={(event) => {
        const next = event.nativeEvent.layout.width;
        if (next > 0 && next !== width) setWidth(next);
      }}
    >
      <ScrollView
        ref={strip}
        testID="photo-strip"
        horizontal
        pagingEnabled
        scrollEnabled={photos.length > 1}
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0, height }}
        scrollEventThrottle={16}
        onScroll={(event) => {
          const i = Math.round(event.nativeEvent.contentOffset.x / width);
          if (i !== current && i >= 0 && i < photos.length) setIndex(i);
        }}
      >
        {photos.map((uri, i) =>
          // Only the visible photo and its neighbours are loaded.
          Math.abs(i - current) <= 1 ? (
            <Slide
              key={`${uri}-${i}`}
              uri={uri}
              width={width}
              height={height}
              ratio={knownRatios.get(uri)}
              onRatio={onRatio}
              label={photos.length > 1 ? `Open photo ${i + 1} of ${photos.length}` : "Open photo"}
              onPress={() =>
                onPhotoPress
                  ? onPhotoPress(uri, i)
                  : setLightbox({ uri, index: i, captions })
              }
            />
          ) : (
            <View key={`${uri}-${i}`} style={{ width, height }} />
          ),
        )}
      </ScrollView>

      {photos.length > 1 ? (
        <View
          accessible
          accessibilityLabel={`Photo ${current + 1} of ${photos.length}`}
          style={{ flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 6, paddingTop: 9, paddingBottom: 3 }}
        >
          {photos.map((_, i) => (
            <View
              key={i}
              testID={i === current ? "dot-active" : "dot"}
              style={{
                width: i === current ? 16 : 6,
                height: 6,
                borderRadius: 3,
                backgroundColor: i === current ? Colors.green : Colors.border,
              }}
            />
          ))}
        </View>
      ) : null}

      {lightbox ? (
        <ReviewPhotoLightbox
          lightbox={lightbox}
          photos={photos}
          onClose={(i) => {
            setLightbox(null);
            if (Number.isInteger(i)) showPhoto(i);
          }}
        />
      ) : null}
    </View>
  );
}
