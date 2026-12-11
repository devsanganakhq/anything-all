// Browser side of an image upload: check type and size, and shrink large files so
// the request stays under the host's body limit (about 4.5 MB).
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const SEND_AS_IS_BYTES = 2 * 1024 * 1024;
const TARGET_SIDE = 2000;

const read = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("The file could not be read."));
    reader.readAsDataURL(blob);
  });

const decode = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("The file is not a readable image."));
    img.src = src;
  });

/** Returns a data URL ready to send, or throws an Error with a message to show. */
export async function prepareImage(file) {
  if (!IMAGE_TYPES.includes(file.type)) throw new Error("Only JPG, PNG and WebP images are allowed.");
  if (file.size > MAX_FILE_BYTES) throw new Error("The image is larger than 5 MB.");
  const original = await read(file);
  if (file.size <= SEND_AS_IS_BYTES) return original;

  const img = await decode(original);
  const scale = Math.min(1, TARGET_SIDE / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  // WebP keeps transparency; browsers that cannot write it return PNG.
  for (const quality of [0.92, 0.8, 0.65]) {
    const out = canvas.toDataURL("image/webp", quality);
    if (out.length < SEND_AS_IS_BYTES * 1.4) return out;
  }
  return canvas.toDataURL("image/jpeg", 0.8);
}
