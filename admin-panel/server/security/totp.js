import crypto from "node:crypto";
import QRCode from "qrcode";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const PERIOD_SECONDS = 30;
const DIGITS = 6;

export function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(str) {
  const clean = String(str || "")
    .toUpperCase()
    .replace(/=+$/, "")
    .replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret() {
  return base32Encode(crypto.randomBytes(20));
}

export function hotpAtStep(base32Secret, step) {
  const key = base32Decode(base32Secret);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = crypto.createHmac("sha1", key).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const codeInt =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(codeInt % 10 ** DIGITS).padStart(DIGITS, "0");
}

export function currentTimeStep(nowMs = Date.now()) {
  return Math.floor(nowMs / 1000 / PERIOD_SECONDS);
}

/**
 * Verifies a 6-digit TOTP code across [-1, 0, +1] steps using constant-time comparison.
 * Returns the matched integer `timeStep`, or `null` if invalid.
 */
export function verifyTotpCode(base32Secret, code, nowMs = Date.now()) {
  const clean = String(code || "").trim();
  if (!/^\d{6}$/.test(clean)) return null;
  const current = currentTimeStep(nowMs);
  const inputBuf = Buffer.from(clean, "utf8");

  for (const offset of [-1, 0, 1]) {
    const step = current + offset;
    if (step < 0) continue;
    const expected = hotpAtStep(base32Secret, step);
    const expBuf = Buffer.from(expected, "utf8");
    if (crypto.timingSafeEqual(inputBuf, expBuf)) {
      return step;
    }
  }
  return null;
}

export function buildOtpAuthUri({ secret, email, issuer = "Heathland Links Admin" }) {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(email)}`;
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${PERIOD_SECONDS}`;
}

export async function buildQrDataUrl(otpauthUri) {
  return QRCode.toDataURL(otpauthUri, { width: 220, margin: 1 });
}
