import crypto from "node:crypto";

const SCRYPT_PARAMS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEYLEN = 64;

// Precomputed valid dummy hash for constant-time missing-user password checks
const DUMMY_HASH =
  "$scrypt$ln=15,r=8,p=1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==";

export function validatePasswordPolicy(password) {
  if (typeof password !== "string" || password.length < 12 || password.length > 128) {
    return "Password must be between 12 and 128 characters.";
  }
  if (!/[A-Z]/.test(password)) return "Password must contain at least one uppercase letter.";
  if (!/[a-z]/.test(password)) return "Password must contain at least one lowercase letter.";
  if (!/[0-9]/.test(password)) return "Password must contain at least one digit.";
  if (!/[^A-Za-z0-9]/.test(password)) return "Password must contain at least one symbol.";
  return null;
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = await new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, KEYLEN, SCRYPT_PARAMS, (err, buf) =>
      err ? reject(err) : resolve(buf),
    );
  });
  return `$scrypt$ln=15,r=${SCRYPT_PARAMS.r},p=${SCRYPT_PARAMS.p}$${salt.toString("base64")}$${derived.toString("base64")}`;
}

export async function verifyPassword(password, storedHash) {
  const target = storedHash || DUMMY_HASH;
  const parts = String(target).split("$");
  if (parts.length !== 5 || parts[1] !== "scrypt") {
    return false;
  }
  const paramMap = Object.fromEntries(
    parts[2].split(",").map((kv) => kv.split("=").map((x) => x.trim())),
  );
  const ln = Number(paramMap.ln) || 15;
  const r = Number(paramMap.r) || 8;
  const p = Number(paramMap.p) || 1;
  const salt = Buffer.from(parts[3], "base64");
  const expected = Buffer.from(parts[4], "base64");

  const derived = await new Promise((resolve, reject) => {
    crypto.scrypt(
      String(password ?? ""),
      salt,
      expected.length,
      { N: 2 ** ln, r, p, maxmem: 128 * 1024 * 1024 },
      (err, buf) => (err ? reject(err) : resolve(buf)),
    );
  });

  if (!storedHash || derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function generateToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function sha256Hex(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

export function parseEncryptionKey(hexKey) {
  const clean = String(hexKey || "").trim();
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) {
    throw new Error("ADMIN_ENCRYPTION_KEY must be a 64-character hex string (32 bytes).");
  }
  return Buffer.from(clean, "hex");
}

/**
 * AES-256-GCM encryption bound to adminAccountId via AAD.
 */
export function encryptSecret(plaintext, keyBuffer, aadText) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyBuffer, iv);
  cipher.setAAD(Buffer.from(String(aadText), "utf8"));
  const encrypted = Buffer.concat([cipher.update(String(plaintext), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptSecret(encoded, keyBuffer, aadText) {
  const parts = String(encoded || "").split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Invalid encrypted secret format");
  }
  const iv = Buffer.from(parts[1], "base64");
  const tag = Buffer.from(parts[2], "base64");
  const ciphertext = Buffer.from(parts[3], "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", keyBuffer, iv);
  decipher.setAAD(Buffer.from(String(aadText), "utf8"));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
