/**
 * Shared upload helper — stores files in Amazon S3 and returns a public URL.
 * Accepts: { url }, { base64 }, { buffer }, or a File/Blob-like object.
 */
import {
  DeleteObjectsCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { createHash, createHmac, randomUUID } from "crypto";
import { getSessionUserId } from "@/app/api/utils/getUserId";

const MAX_ATTEMPTS = 3;
const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);

function guessMimeFromBase64(base64) {
  if (!base64 || typeof base64 !== "string") return "image/jpeg";
  if (base64.startsWith("data:")) {
    const m = base64.match(/^data:([^;]+);/);
    return m?.[1] || "image/jpeg";
  }
  if (base64.startsWith("iVBOR")) return "image/png";
  if (base64.startsWith("/9j/")) return "image/jpeg";
  if (base64.startsWith("R0lGOD")) return "image/gif";
  if (base64.startsWith("UklGR")) return "image/webp";
  return "image/jpeg";
}

function extForMime(mime) {
  const map = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/gif": "gif",
    "image/webp": "webp",
    "image/heic": "heic",
    "image/heif": "heif",
  };
  return map[mime] || "bin";
}

function stripDataUri(base64) {
  if (!base64 || typeof base64 !== "string") return base64;
  const idx = base64.indexOf("base64,");
  return idx >= 0 ? base64.slice(idx + "base64,".length) : base64;
}

function getS3Config() {
  const bucket = process.env.S3_BUCKET;
  const region = process.env.S3_REGION || "us-east-1";
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;
  const publicBase = (process.env.S3_PUBLIC_BASE_URL || "").replace(/\/$/, "");

  if (!bucket || !accessKeyId || !secretAccessKey || !publicBase) {
    const err = new Error(
      "S3 upload is not configured. Set S3_BUCKET, S3_REGION, S3_PUBLIC_BASE_URL, AWS_ACCESS_KEY_ID, and AWS_SECRET_ACCESS_KEY.",
    );
    err.status = 500;
    throw err;
  }

  return { bucket, region, accessKeyId, secretAccessKey, publicBase };
}

let s3Client;
function getS3Client() {
  if (s3Client) return s3Client;
  const { region, accessKeyId, secretAccessKey } = getS3Config();
  s3Client = new S3Client({
    region,
    credentials: { accessKeyId, secretAccessKey },
  });
  return s3Client;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function putObjectWithRetry({ key, body, contentType }) {
  const { bucket, publicBase } = getS3Config();
  const client = getS3Client();
  let lastError;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
        }),
      );
      return {
        url: `${publicBase}/${key}`,
        mimeType: contentType || null,
      };
    } catch (error) {
      lastError = error;
      const status =
        error.$metadata?.httpStatusCode ||
        (error.name === "TimeoutError" ? 408 : 500);
      const retryable =
        RETRYABLE.has(status) ||
        error.name === "SlowDown" ||
        error.name === "TimeoutError" ||
        error.name === "NetworkingError";

      if (!retryable || attempt === MAX_ATTEMPTS) {
        const err = new Error(
          status === 413
            ? "Upload failed: File too large."
            : status === 429
              ? "Too many uploads right now. Please wait a moment and try again."
              : `Upload failed (${status}): ${error.message || "S3 error"}`,
        );
        err.status = status === 429 ? 429 : status === 413 ? 413 : 500;
        throw err;
      }

      await sleep(400 * attempt);
    }
  }

  const err = new Error(lastError?.message || "Upload failed");
  err.status = 500;
  throw err;
}

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const ALLOWED_PRESIGN_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
]);

function hmacSha256(key, data) {
  return createHmac("sha256", key).update(data, "utf8").digest();
}

function sha256Hex(data) {
  return createHash("sha256").update(data, "utf8").digest("hex");
}

function encodeS3Key(key) {
  return key.split("/").map((seg) => encodeURIComponent(seg)).join("/");
}

/**
 * Generates an AWS Signature Version 4 presigned PUT URL so mobile clients can
 * upload high-resolution photos directly to S3 (bypassing Vercel's 4.5 MB body cap).
 */
export function createPresignedImageUpload({
  contentType = "image/jpeg",
  fileSize = null,
  expiresIn = 300,
} = {}) {
  const rawMime = String(contentType || "image/jpeg").trim().toLowerCase();
  const mime = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  if (!ALLOWED_PRESIGN_MIMES.has(mime)) {
    const err = new Error("Only JPEG, PNG, WebP, GIF, and HEIC/HEIF images are supported.");
    err.status = 400;
    throw err;
  }
  if (fileSize != null) {
    const size = Number(fileSize);
    if (!Number.isFinite(size) || size <= 0 || size > MAX_UPLOAD_BYTES) {
      const err = new Error("Upload failed: File too large (max 15 MB).");
      err.status = 413;
      throw err;
    }
  }

  const { bucket, region, accessKeyId, secretAccessKey, publicBase } = getS3Config();
  const ext = extForMime(mime);
  const key = `uploads/${randomUUID()}.${ext}`;

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const host = `${bucket}.s3.${region}.amazonaws.com`;
  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const canonicalUri = `/${encodeS3Key(key)}`;

  const queryParams = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${accessKeyId}/${credentialScope}`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(Math.min(900, Math.max(60, Number(expiresIn) || 300)))],
    ["X-Amz-SignedHeaders", "content-type;host"],
  ];
  const canonicalQuery = queryParams
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .sort()
    .join("&");

  const canonicalHeaders = `content-type:${mime}\nhost:${host}\n`;
  const canonicalRequest = [
    "PUT",
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    "content-type;host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");

  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");

  return {
    uploadUrl: `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`,
    url: `${publicBase}/${key}`,
    key,
    contentType: mime,
    expiresIn: Math.min(900, Math.max(60, Number(expiresIn) || 300)),
  };
}

function detectImageMime(buf) {
  if (!buf || buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return "image/png";
  }
  // GIF: GIF87a / GIF89a
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return "image/gif";
  }
  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return "image/webp";
  }
  // ISO BMFF / HEIC / HEIF: ....ftyp<brand>
  if (buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) {
    const brand = buf.subarray(8, 12).toString("ascii").toLowerCase();
    if (["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(brand)) {
      return brand.startsWith("he") ? "image/heic" : "image/heif";
    }
  }
  return null;
}

function validateImageBuffer(buf) {
  if (!buf || !buf.length) {
    const err = new Error("Empty upload body");
    err.status = 400;
    throw err;
  }
  if (buf.length > MAX_UPLOAD_BYTES) {
    const err = new Error("File is too large (15 MB max)");
    err.status = 413;
    throw err;
  }
  const detected = detectImageMime(buf);
  if (!detected) {
    const err = new Error("Only JPEG, PNG, WebP, GIF, and HEIC images are allowed");
    err.status = 415;
    throw err;
  }
  return detected;
}

async function resolvePayload({ url, buffer, base64, contentType }) {
  if (buffer) {
    const body = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    const detected = validateImageBuffer(body);
    return { body, contentType: detected };
  }

  if (base64) {
    const raw = stripDataUri(base64);
    if (raw.length > Math.ceil((MAX_UPLOAD_BYTES * 4) / 3) + 64) {
      const err = new Error("File is too large (15 MB max)");
      err.status = 413;
      throw err;
    }
    const body = Buffer.from(raw, "base64");
    const detected = validateImageBuffer(body);
    return { body, contentType: detected };
  }

  if (url) {
    let parsed;
    try {
      parsed = new URL(String(url));
    } catch {
      const err = new Error("Invalid source URL");
      err.status = 400;
      throw err;
    }
    const host = parsed.hostname.toLowerCase();
    const isPrivateOrLocal =
      host === "localhost" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host === "::1" ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^0\./.test(host);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || isPrivateOrLocal) {
      const err = new Error("Source URL is not allowed");
      err.status = 400;
      throw err;
    }
    const response = await fetch(parsed.toString(), {
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      const err = new Error(`Failed to fetch source URL (${response.status})`);
      err.status = 400;
      throw err;
    }
    const declaredLen = Number(response.headers.get("content-length") || 0);
    if (declaredLen > MAX_UPLOAD_BYTES) {
      const err = new Error("Source file is too large (15 MB max)");
      err.status = 413;
      throw err;
    }
    const arrayBuffer = await response.arrayBuffer();
    const body = Buffer.from(arrayBuffer);
    const detected = validateImageBuffer(body);
    return { body, contentType: detected };
  }

  const err = new Error("No upload payload provided");
  err.status = 400;
  throw err;
}

async function uploadToS3(opts) {
  const { body, contentType } = await resolvePayload(opts);
  const key = `uploads/${randomUUID()}.${extForMime(contentType)}`;
  return putObjectWithRetry({ key, body, contentType });
}

/** @deprecated Use upload / uploadToS3 — kept for import compatibility. */
async function uploadToAnything(opts) {
  return uploadToS3(opts);
}

/**
 * Handle an incoming Request (multipart, JSON, or raw bytes) and upload.
 */
async function handleUploadRequest(request) {
  try {
    await getSessionUserId(request);
  } catch (error) {
    const authError = new Error("Authentication required");
    authError.status = error.code === "ACCOUNT_SUSPENDED" ? 403 : 401;
    throw authError;
  }
  const contentType = request.headers.get("content-type") || "";

  if (contentType.includes("multipart/form-data")) {
    const formData = await request.formData();
    const file =
      formData.get("file") || formData.get("image") || formData.get("photo");
    if (!file || typeof file === "string") {
      return Response.json({ error: "No file provided" }, { status: 400 });
    }
    const arrayBuffer = await file.arrayBuffer();
    const result = await uploadToS3({
      buffer: Buffer.from(arrayBuffer),
      contentType: file.type || "image/jpeg",
    });
    return Response.json(result);
  }

  if (contentType.includes("application/json")) {
    const body = await request.json();
    if (body.url) {
      const result = await uploadToS3({
        url: body.url,
        contentType: body.mimeType || body.mime_type || undefined,
      });
      return Response.json(result);
    }
    if (body.base64) {
      const result = await uploadToS3({
        base64: body.base64,
        contentType:
          body.mimeType || body.mime_type || guessMimeFromBase64(body.base64),
      });
      return Response.json(result);
    }
    return Response.json(
      { error: "Provide url or base64 in JSON body" },
      { status: 400 },
    );
  }

  const arrayBuffer = await request.arrayBuffer();
  if (!arrayBuffer.byteLength) {
    return Response.json({ error: "Empty upload body" }, { status: 400 });
  }
  const result = await uploadToS3({
    buffer: Buffer.from(arrayBuffer),
    contentType: contentType || "image/jpeg",
  });
  return Response.json(result);
}

async function upload(opts) {
  return uploadToS3(opts);
}

/**
 * Best-effort removal of files this app uploaded (`<S3_PUBLIC_BASE_URL>/uploads/…`).
 * Foreign URLs are ignored. Never throws: the database row is the source of
 * truth and has already been cleared by the caller.
 */
async function deleteUploadedObjects(urls = []) {
  try {
    const { bucket, publicBase } = getS3Config();
    const prefix = `${publicBase}/`;
    const keys = [...new Set(urls)]
      .filter((u) => typeof u === "string" && u.startsWith(prefix))
      .map((u) => u.slice(prefix.length))
      .filter((key) => /^uploads\/(?:\d{4}-\d{2}-\d{2}\/)?[A-Za-z0-9-]+\.[a-z]+$/.test(key));
    if (!keys.length) return 0;
    await getS3Client().send(
      new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
      }),
    );
    return keys.length;
  } catch (error) {
    console.error("Upload cleanup failed", { name: error?.name });
    return 0;
  }
}

function uploadErrorStatus(error) {
  const status = error?.status;
  if ([400, 401, 403, 413, 429].includes(status)) return status;
  return 500;
}

export {
  upload,
  uploadToS3,
  uploadToAnything,
  handleUploadRequest,
  uploadErrorStatus,
  deleteUploadedObjects,
};
export default upload;
