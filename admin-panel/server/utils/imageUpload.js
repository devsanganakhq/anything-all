// Shared checks and storage for uploaded list and default images.
import { imageInfo } from "./imageInfo.js";

export const MAX_BYTES = 5 * 1024 * 1024;
export const MIN_SIDE = 200;
const MAX_SIDE = 6000;

/** Reads a { dataUrl } body. Returns { image } or { message } explaining the refusal. */
export async function readImageUpload(c, { minSide = MIN_SIDE } = {}) {
  const tooBig = { message: "The image is larger than 5 MB." };
  const wrongType = { message: "Only JPG, PNG and WebP images are allowed." };
  // Base64 is 4/3 of the file; refuse oversized bodies before parsing them.
  if (Number(c.req.header("content-length") || 0) > MAX_BYTES * 1.4 + 1024) return tooBig;
  const body = await c.req.json().catch(() => null);
  const match = /^data:[^;,]*;base64,([A-Za-z0-9+/]+={0,2})$/.exec(body?.dataUrl || "");
  if (!match) return wrongType;
  const buf = Buffer.from(match[1], "base64");
  if (buf.length > MAX_BYTES) return tooBig;
  const info = imageInfo(buf); // from the bytes, never the declared type
  if (!info) return wrongType;
  if (Math.min(info.width, info.height) < minSide)
    return { message: `The image is too small. Both sides must be at least ${minSide} pixels.` };
  if (Math.max(info.width, info.height) > MAX_SIDE)
    return { message: `The image is too large. Neither side may exceed ${MAX_SIDE} pixels.` };
  return { image: { ...info, buf } };
}

export async function storeImage(tx, kind, image, uploadedBy) {
  const [row] = await tx(
    `INSERT INTO branding_images(kind,content_type,data,byte_size,width,height,uploaded_by)
     VALUES($1,$2,decode($3,'base64'),$4,$5,$6,$7) RETURNING id`,
    [kind, image.type, image.buf.toString("base64"), image.buf.length, image.width, image.height, uploadedBy],
  );
  return row.id;
}

export const describeImage = (image) => ({
  contentType: image.type,
  byteSize: image.buf.length,
  width: image.width,
  height: image.height,
});

export const MIGRATION_NEEDED = {
  error: "MIGRATION_REQUIRED",
  message: "Images are not set up on this database yet (migrations 20261210_branding, 20261211_list_images and 20261212_image_slots).",
};
// 42P01 = missing table, 42703 = missing column.
// Used by the list routes too (deleting needs 20261213_deleted_lists).
export const isMissingSchema = (err) => err?.code === "42P01" || err?.code === "42703";
