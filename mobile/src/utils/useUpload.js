import * as React from "react";
import { useAuthStore } from "@/utils/auth/store";

function useUpload() {
  const [loading, setLoading] = React.useState(false);
  const upload = React.useCallback(async (input) => {
    try {
      setLoading(true);
      let response;

      if ("reactNativeAsset" in input && input.reactNativeAsset) {
        const asset = input.reactNativeAsset;

        if (asset.file) {
          const proxyBaseUrl =
            process.env.EXPO_PUBLIC_BASE_URL ||
            process.env.EXPO_PUBLIC_PROXY_BASE_URL;
          if (!proxyBaseUrl) {
            throw new Error("Upload service URL is not configured");
          }
          const formData = new FormData();
          formData.append("file", asset.file);
          response = await globalThis.fetch(
            `${proxyBaseUrl}/api/upload`,
            {
              method: "POST",
              body: formData,
            },
          );
        } else {
          const FileSystem = require("expo-file-system/legacy");

          const proxyBaseUrl =
            process.env.EXPO_PUBLIC_BASE_URL ||
            process.env.EXPO_PUBLIC_PROXY_BASE_URL;
          if (!proxyBaseUrl) {
            throw new Error("Upload service URL is not configured");
          }
          // Let the native HTTP client derive Host from the upload URL.
          // Empty or stale proxy host headers can route Vercel to a missing deployment.
          const headers = {};

          try {
            const auth = useAuthStore.getState().auth;
            if (auth?.jwt) headers.authorization = `Bearer ${auth.jwt}`;
          } catch {}

          // Convert iPhone HEIC/HEIF or ultra-high-res photos to crisp JPEG so they
          // render everywhere (iOS, Android, Web, Admin Panel) at high visual quality.
          let uploadUri = asset.uri;
          let uploadMime = asset.mimeType || "image/jpeg";
          try {
            const ImageManipulator = require("expo-image-manipulator");
            const lowerUri = String(asset.uri || "").toLowerCase();
            const lowerMime = String(asset.mimeType || "").toLowerCase();
            const isHeic =
              lowerUri.endsWith(".heic") ||
              lowerUri.endsWith(".heif") ||
              lowerMime.includes("heic") ||
              lowerMime.includes("heif");
            const isHuge =
              (asset.fileSize && asset.fileSize > 6 * 1024 * 1024) ||
              (asset.width && asset.width > 2400);
            if ((isHeic || isHuge) && ImageManipulator?.manipulateAsync) {
              const actions =
                asset.width && asset.width > 2400
                  ? [{ resize: { width: 2400 } }]
                  : [];
              const manipulated = await ImageManipulator.manipulateAsync(
                asset.uri,
                actions,
                {
                  compress: 0.88,
                  format: ImageManipulator.SaveFormat.JPEG,
                },
              );
              if (manipulated?.uri) {
                uploadUri = manipulated.uri;
                uploadMime = "image/jpeg";
              }
            }
          } catch {}

          // Prefer direct-to-S3 presigned PUT upload so high-quality photos up to 15 MB
          // bypass Vercel's 4.5 MB serverless function request body limit completely.
          let fileSize = null;
          try {
            const info = await FileSystem.getInfoAsync(uploadUri);
            if (info?.exists && typeof info.size === "number") fileSize = info.size;
          } catch {}

          try {
            const presignRes = await globalThis.fetch(
              `${proxyBaseUrl}/api/upload/presign`,
              {
                method: "POST",
                headers: {
                  ...headers,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  contentType: uploadMime,
                  fileSize,
                }),
              },
            );
            if (presignRes.ok) {
              const presign = await presignRes.json();
              if (presign?.uploadUrl && presign?.url) {
                const putResult = await FileSystem.uploadAsync(
                  presign.uploadUrl,
                  uploadUri,
                  {
                    httpMethod: "PUT",
                    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
                    headers: {
                      "Content-Type": presign.contentType || uploadMime,
                    },
                  },
                );
                if (putResult.status >= 200 && putResult.status < 300) {
                  return {
                    url: presign.url,
                    mimeType: presign.contentType || uploadMime,
                  };
                }
              }
            }
          } catch {}

          // Fallback to /api/upload: compress down if near Vercel's 4.5 MB cap
          if (!fileSize || fileSize > 3.5 * 1024 * 1024) {
            try {
              const ImageManipulator = require("expo-image-manipulator");
              if (ImageManipulator?.manipulateAsync) {
                const fallback = await ImageManipulator.manipulateAsync(
                  uploadUri,
                  [{ resize: { width: 1600 } }],
                  {
                    compress: 0.78,
                    format: ImageManipulator.SaveFormat.JPEG,
                  },
                );
                if (fallback?.uri) uploadUri = fallback.uri;
              }
            } catch {}
          }

          const uploadResult = await FileSystem.uploadAsync(
            `${proxyBaseUrl}/api/upload`,
            uploadUri,
            {
              uploadType: FileSystem.FileSystemUploadType.MULTIPART,
              fieldName: "file",
              headers,
            },
          );

          if (uploadResult.status < 200 || uploadResult.status >= 300) {
            if (uploadResult.status === 413) {
              throw new Error(
                "Upload failed: Photo is too large. Please try a smaller photo.",
              );
            }
            throw new Error(
              `Upload failed (${uploadResult.status}): ${uploadResult.body}`,
            );
          }

          let data;
          try {
            data = JSON.parse(uploadResult.body);
          } catch (parseError) {
            throw new Error(
              "Upload failed: invalid response from upload service",
            );
          }

          return { url: data.url, mimeType: data.mimeType || null };
        }
      } else if ("url" in input) {
        response = await fetch("/api/upload", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ url: input.url }),
        });
      } else if ("base64" in input) {
        response = await fetch("/api/upload", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ base64: input.base64 }),
        });
      } else {
        response = await fetch("/api/upload", {
          method: "POST",
          headers: {
            "Content-Type": "application/octet-stream",
          },
          body: input.buffer,
        });
      }
      if (!response || !response.ok) {
        if (response?.status === 413) {
          throw new Error("Upload failed: File too large.");
        }
        const body = await response?.text().catch(() => "");
        throw new Error(
          `Upload failed (${response?.status ?? "no response"}): ${body}`,
        );
      }
      const data = await response.json();
      return { url: data.url, mimeType: data.mimeType || null };
    } catch (uploadError) {
      if (uploadError instanceof Error) {
        return { error: uploadError.message };
      }
      if (typeof uploadError === "string") {
        return { error: uploadError };
      }
      return { error: "Upload failed" };
    } finally {
      setLoading(false);
    }
  }, []);

  return [upload, { loading }];
}

export { useUpload };
export default useUpload;
