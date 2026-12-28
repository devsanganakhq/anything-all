import React, { useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
} from "react-native";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { Camera, X } from "lucide-react-native";
import useUpload from "@/utils/useUpload";
import { Colors, Radius } from "@/constants/theme";
import { ReviewPhotoLightbox } from "@/components/PhotoViewer";

export function usePhotoAttachments({
  photos,
  onChange,
  disabled = false,
  onBusy,
}) {
  const [upload] = useUpload();
  const [busy, setBusy] = useState(false);

  async function pick() {
    if (busy || disabled || photos.length >= 3) return;
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        "Photo access required",
        "Allow photo access in Settings to attach pictures.",
      );
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      selectionLimit: 3 - photos.length,
      quality: 0.8,
      exif: false,
      preferredAssetRepresentationMode:
        ImagePicker.UIImagePickerPreferredAssetRepresentationMode?.Compatible ??
        "compatible",
    });
    if (result.canceled) return;
    setBusy(true);
    onBusy?.(true);
    const urls = [...photos];
    try {
      for (const asset of result.assets.slice(0, 3 - photos.length)) {
        const response = await upload({ reactNativeAsset: { uri: asset.uri } });
        if (response.error || !response.url)
          throw Error(response.error || "Upload failed");
        urls.push(response.url);
        onChange([...urls]);
      }
    } catch (e) {
      Alert.alert("Photo upload failed", e.message);
    } finally {
      setBusy(false);
      onBusy?.(false);
    }
  }

  return { pick, busy };
}

export function PhotoAttachments({
  photos,
  onChange,
  disabled = false,
  onBusy,
  hideTrigger = false,
}) {
  const { pick, busy } = usePhotoAttachments({
    photos,
    onChange,
    disabled,
    onBusy,
  });

  if (hideTrigger && photos.length === 0) return null;

  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 8,
        paddingVertical: 8,
      }}
    >
      {photos.map((uri, i) => (
        <TouchableOpacity
          disabled={busy || disabled}
          key={uri + i}
          onPress={() => onChange(photos.filter((_, j) => j !== i))}
          accessibilityLabel="Remove attachment"
          style={{ position: "relative" }}
        >
          <Image
            source={{ uri }}
            style={{
              width: 60,
              height: 60,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: Colors.border,
            }}
            contentFit="cover"
          />
          <View
            style={{
              position: "absolute",
              top: -5,
              right: -5,
              width: 20,
              height: 20,
              borderRadius: 10,
              backgroundColor: Colors.green,
              borderWidth: 1.5,
              borderColor: Colors.white,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <X color={Colors.ivory} size={11} strokeWidth={2.5} />
          </View>
        </TouchableOpacity>
      ))}
      {!hideTrigger && photos.length < 3 && (
        <TouchableOpacity
          disabled={busy || disabled}
          onPress={pick}
          activeOpacity={0.75}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingHorizontal: 14,
            paddingVertical: 10,
            backgroundColor: Colors.ivoryDeep,
            borderWidth: 1,
            borderColor: Colors.border,
            borderRadius: Radius.pill,
          }}
        >
          {busy ? (
            <ActivityIndicator size="small" color={Colors.green} />
          ) : (
            <>
              <Camera color={Colors.green} size={14} strokeWidth={2} />
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: "700",
                  color: Colors.green,
                }}
              >
                Photo ({photos.length}/3)
              </Text>
            </>
          )}
        </TouchableOpacity>
      )}
    </View>
  );
}

export function AttachedPhotos({ photos = [] }) {
  const [lightbox, setLightbox] = useState(null);
  const validPhotos = photos.filter(
    (uri) => typeof uri === "string" && uri.length > 0,
  );
  if (validPhotos.length === 0) return null;

  const isSingle = validPhotos.length === 1;

  return (
    <View>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 6,
          marginTop: 6,
        }}
      >
        {validPhotos.map((uri, i) => (
          <TouchableOpacity
            key={uri + i}
            activeOpacity={0.9}
            accessibilityRole="button"
            accessibilityLabel={`Open image ${i + 1} of ${validPhotos.length}`}
            onPress={() => setLightbox({ uri, index: i })}
            style={{
              borderRadius: 12,
              overflow: "hidden",
              borderWidth: 1,
              borderColor: "rgba(27, 46, 34, 0.08)",
            }}
          >
            <Image
              source={{ uri }}
              style={
                isSingle
                  ? { width: 214, height: 142 }
                  : { width: 96, height: 96 }
              }
              contentFit="cover"
            />
          </TouchableOpacity>
        ))}
      </View>
      <ReviewPhotoLightbox
        photos={validPhotos}
        lightbox={lightbox}
        onClose={() => setLightbox(null)}
      />
    </View>
  );
}
