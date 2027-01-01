// File storage for admin uploads: the same S3 settings the app server uses for
// member photos. Returns null when they are not set, and the panel says so.
import { randomUUID } from "node:crypto";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

const EXTENSIONS = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export function createStorage(env = process.env, { client } = {}) {
  const bucket = env.S3_BUCKET;
  const publicBase = (env.S3_PUBLIC_BASE_URL || "").replace(/\/$/, "");
  const accessKeyId = env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = env.AWS_SECRET_ACCESS_KEY;
  if (!bucket || !publicBase || !accessKeyId || !secretAccessKey) return null;
  const s3 = client || new S3Client({ region: env.S3_REGION || "us-east-1", credentials: { accessKeyId, secretAccessKey } });
  return {
    /** Stores a checked image and returns its public URL. */
    async upload({ buf, type }, folder) {
      const key = `uploads/admin/${folder}/${randomUUID()}.${EXTENSIONS[type]}`;
      await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: buf, ContentType: type }));
      return `${publicBase}/${key}`;
    },
  };
}
