import crypto from "crypto";

const CAPTCHA_TTL_MS = 10 * 60_000;
const usedCaptchaNonces = new Map<string, number>();

function getCaptchaSigningSecret(): Buffer {
  const secret =
    process.env.CAPTCHA_HMAC_SECRET ||
    process.env.JWT_SECRET ||
    "campus-cms-ephemeral-captcha-secret";
  return crypto.createHash("sha256").update(secret).digest();
}

function getContactEncryptionKey(): Buffer {
  const raw =
    process.env.ANON_CONTACT_ENCRYPTION_KEY ||
    process.env.JWT_REFRESH_SECRET ||
    process.env.JWT_SECRET ||
    "campus-cms-ephemeral-anon-contact-key";
  return crypto.createHash("sha256").update(raw).digest(); // 32 bytes for AES-256-GCM
}

function pruneExpiredNonces(nowMs: number): void {
  for (const [nonce, exp] of usedCaptchaNonces.entries()) {
    if (exp <= nowMs) usedCaptchaNonces.delete(nonce);
  }
}

export interface CaptchaChallenge {
  question: string;
  challengeToken: string;
  expiresAt: string;
}

/**
 * Generates a stateless, HMAC-SHA256-signed arithmetic CAPTCHA challenge
 * with a single-use nonce and 10-minute expiration to block automated spam
 * without storing any client IP or user identity.
 */
export function generateCaptchaChallenge(nowMs = Date.now()): CaptchaChallenge {
  const a = crypto.randomInt(3, 18);
  const b = crypto.randomInt(2, 15);
  const useSubtraction = a > b + 2 && crypto.randomInt(0, 2) === 1;
  const answer = useSubtraction ? a - b : a + b;
  const operator = useSubtraction ? "−" : "+";
  const nonce = crypto.randomBytes(10).toString("hex");
  const exp = nowMs + CAPTCHA_TTL_MS;

  const payload = Buffer.from(JSON.stringify({ nonce, answer, exp })).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getCaptchaSigningSecret())
    .update(payload)
    .digest("base64url");

  return {
    question: `What is ${a} ${operator} ${b}?`,
    challengeToken: `${payload}.${sig}`,
    expiresAt: new Date(exp).toISOString(),
  };
}

export function verifyCaptchaChallenge(
  challengeToken: string,
  providedAnswer: string | number,
  nowMs = Date.now()
): { valid: boolean; reason?: string } {
  pruneExpiredNonces(nowMs);

  const parts = String(challengeToken || "").split(".");
  if (parts.length !== 2) return { valid: false, reason: "Malformed CAPTCHA token" };

  const [payloadB64, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", getCaptchaSigningSecret())
    .update(payloadB64)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, reason: "Invalid CAPTCHA signature" };
  }

  let parsed: { nonce?: string; answer?: number; exp?: number };
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as {
      nonce?: string;
      answer?: number;
      exp?: number;
    };
  } catch {
    return { valid: false, reason: "Corrupted CAPTCHA payload" };
  }

  if (!parsed.nonce || typeof parsed.answer !== "number" || typeof parsed.exp !== "number") {
    return { valid: false, reason: "Incomplete CAPTCHA challenge" };
  }

  if (nowMs > parsed.exp) {
    return { valid: false, reason: "CAPTCHA challenge has expired; please request a new one" };
  }

  if (usedCaptchaNonces.has(parsed.nonce)) {
    return { valid: false, reason: "CAPTCHA challenge already used; please refresh" };
  }

  const numericAnswer = Number(String(providedAnswer ?? "").trim());
  if (!Number.isFinite(numericAnswer) || numericAnswer !== parsed.answer) {
    return { valid: false, reason: "Incorrect CAPTCHA answer" };
  }

  usedCaptchaNonces.set(parsed.nonce, parsed.exp);
  return { valid: true };
}

/**
 * Generates a high-entropy one-time anonymous tracking token (`ANON-XXXX-XXXX-XXXX`)
 * and its SHA-256 digest. Only the hash is stored in MongoDB so reporter identity and
 * tracking credentials remain unrecoverable from the database.
 */
export function generateAnonymousTrackingToken(): {
  plainToken: string;
  tokenHash: string;
} {
  const rawHex = crypto.randomBytes(6).toString("hex").toUpperCase(); // 12 hex chars
  const plainToken = `ANON-${rawHex.slice(0, 4)}-${rawHex.slice(4, 8)}-${rawHex.slice(8, 12)}`;
  return {
    plainToken,
    tokenHash: hashTrackingToken(plainToken),
  };
}

export function hashTrackingToken(plainToken: string): string {
  return crypto
    .createHash("sha256")
    .update(String(plainToken || "").trim().toUpperCase())
    .digest("hex");
}

/**
 * Encrypts an optional anonymous contact channel (e.g. burner email or alias) using AES-256-GCM.
 * Format: v1:<iv_b64url>:<authTag_b64url>:<ciphertext_b64url>
 */
export function encryptAnonymousContact(plaintext: string): string {
  const clean = String(plaintext || "").trim();
  if (!clean) return "";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getContactEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(clean, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

export function decryptAnonymousContact(sealed: string): string {
  if (!sealed || !sealed.startsWith("v1:")) return "";
  const parts = sealed.split(":");
  if (parts.length !== 4) return "";
  try {
    const iv = Buffer.from(parts[1], "base64url");
    const tag = Buffer.from(parts[2], "base64url");
    const ciphertext = Buffer.from(parts[3], "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", getContactEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}
