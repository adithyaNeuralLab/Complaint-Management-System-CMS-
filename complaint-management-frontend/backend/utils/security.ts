import crypto from "crypto";
import fs from "fs";
import path from "path";
import jwt, { type JwtPayload, type SignOptions } from "jsonwebtoken";
import type { NextFunction, Request, Response } from "express";

// CommonJS interop for error classes not yet migrated to TypeScript
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { AuthError, ForbiddenError, RateLimitError } = require("./errors") as {
  AuthError: new (message?: string) => Error;
  ForbiddenError: new (message?: string) => Error;
  RateLimitError: new (message?: string, retryAfterSeconds?: number) => Error;
};

export interface JwtSecretPair {
  accessSecret: string;
  refreshSecret: string;
}

export interface UserTokenSubject {
  _id: string | { toString(): string };
  email: string;
  name: string;
  role: string;
  department?: string;
}

export interface AccessTokenClaims extends JwtPayload {
  sub: string;
  email: string;
  name: string;
  role: string;
  department: string;
}

export interface RefreshTokenClaims extends JwtPayload {
  sub: string;
  type: "refresh";
  jti: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AccessTokenClaims | null;
}

export interface RateLimiterOptions {
  windowMs?: number;
  max?: number;
  message?: string;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

function resolveBackendRoot(): string {
  const parentDir = path.resolve(__dirname, "..");
  if (path.basename(parentDir) === "dist") {
    return path.resolve(parentDir, "..");
  }
  return parentDir;
}

const SECRETS_FILE = path.join(resolveBackendRoot(), ".jwt-secrets.json");

function loadOrCreateSecrets(): JwtSecretPair {
  if (process.env.JWT_SECRET && process.env.JWT_REFRESH_SECRET) {
    return {
      accessSecret: process.env.JWT_SECRET,
      refreshSecret: process.env.JWT_REFRESH_SECRET,
    };
  }
  try {
    if (fs.existsSync(SECRETS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SECRETS_FILE, "utf8")) as Partial<JwtSecretPair>;
      if (parsed.accessSecret && parsed.refreshSecret) {
        return {
          accessSecret: process.env.JWT_SECRET || parsed.accessSecret,
          refreshSecret: process.env.JWT_REFRESH_SECRET || parsed.refreshSecret,
        };
      }
    }
  } catch {
    // Regenerate below if unreadable
  }

  const generated: JwtSecretPair = {
    accessSecret: process.env.JWT_SECRET || crypto.randomBytes(48).toString("hex"),
    refreshSecret: process.env.JWT_REFRESH_SECRET || crypto.randomBytes(48).toString("hex"),
  };
  try {
    fs.writeFileSync(SECRETS_FILE, JSON.stringify(generated, null, 2), { mode: 0o600 });
  } catch {
    // Read-only filesystem fallback still keeps per-process strong random secrets
  }
  return generated;
}

const { accessSecret: JWT_SECRET, refreshSecret: JWT_REFRESH_SECRET } = loadOrCreateSecrets();

const ACCESS_EXPIRY = (process.env.JWT_ACCESS_EXPIRY || "4h") as SignOptions["expiresIn"];
const REFRESH_EXPIRY = (process.env.JWT_REFRESH_EXPIRY || "7d") as SignOptions["expiresIn"];

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(":")) return false;
  const [salt, key] = storedHash.split(":");
  if (!salt || !key) return false;
  const keyBuf = Buffer.from(key, "hex");
  const derivedBuf = crypto.scryptSync(String(password), salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function signAccessToken(user: UserTokenSubject): string {
  return jwt.sign(
    {
      sub: String(user._id),
      email: user.email,
      name: user.name,
      role: user.role,
      department: user.department || "",
    },
    JWT_SECRET,
    { expiresIn: ACCESS_EXPIRY }
  );
}

export function signRefreshToken(user: Pick<UserTokenSubject, "_id">): string {
  return jwt.sign(
    {
      sub: String(user._id),
      type: "refresh",
      jti: crypto.randomBytes(12).toString("hex"),
    },
    JWT_REFRESH_SECRET,
    { expiresIn: REFRESH_EXPIRY }
  );
}

export function verifyAccessToken(token: string): AccessTokenClaims {
  return jwt.verify(token, JWT_SECRET) as AccessTokenClaims;
}

export function verifyRefreshToken(token: string): RefreshTokenClaims {
  return jwt.verify(token, JWT_REFRESH_SECRET) as RefreshTokenClaims;
}

const FORBIDDEN_KEYS = new Set<string>(["__proto__", "constructor", "prototype"]);

export function sanitizeValue<T>(value: T): T {
  if (typeof value === "string") {
    return value
      .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, "")
      .replace(/\0/g, "") as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item)) as unknown as T;
  }
  if (value && typeof value === "object") {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(k) || k.startsWith("$") || k.includes(".")) continue;
      clean[k] = sanitizeValue(v);
    }
    return clean as T;
  }
  return value;
}

export function sanitizeMiddleware(req: Request, _res: Response, next: NextFunction): void {
  if (req.body && typeof req.body === "object") {
    req.body = sanitizeValue(req.body);
  }
  if (req.query && typeof req.query === "object") {
    const cleanQuery: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(req.query as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(k) || k.startsWith("$") || k.includes(".")) continue;
      cleanQuery[k] = sanitizeValue(v);
    }
    Object.defineProperty(req, "query", {
      value: cleanQuery,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
  next();
}

export function isPrivateOrLocalHost(hostname: string): boolean {
  const h = String(hostname || "").toLowerCase();
  if (!h) return true;
  if (h === "localhost" || h === "::1" || h.endsWith(".local") || h.endsWith(".internal")) {
    return true;
  }
  if (
    h.startsWith("127.") ||
    h.startsWith("10.") ||
    h.startsWith("192.168.") ||
    h.startsWith("169.254.") ||
    h === "0.0.0.0"
  ) {
    return true;
  }
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) {
    return true;
  }
  if (/^(fc|fd|fe80)/i.test(h)) {
    return true;
  }
  return false;
}

export function isSafeExternalUrl(rawUrl?: string | null): boolean {
  if (!rawUrl) return true; // empty optional URL is allowed
  try {
    const parsed = new URL(String(rawUrl).trim());
    if (parsed.protocol !== "https:") return false;
    if (isPrivateOrLocalHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

export function validateUploadMagicBytes(filePath: string, mimeType: string): boolean {
  try {
    const fd = fs.openSync(filePath, "r");
    const buf = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, buf, 0, 16, 0);
    fs.closeSync(fd);
    if (bytesRead === 0) return false;

    if (mimeType === "application/pdf") {
      return buf.subarray(0, 5).toString("ascii") === "%PDF-";
    }
    if (mimeType === "image/png") {
      return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    }
    if (mimeType === "image/jpeg") {
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    }
    if (mimeType === "image/gif") {
      const sig = buf.subarray(0, 4).toString("ascii");
      return sig === "GIF8";
    }
    if (mimeType === "image/webp") {
      return (
        buf.subarray(0, 4).toString("ascii") === "RIFF" &&
        buf.subarray(8, 12).toString("ascii") === "WEBP"
      );
    }
    if (mimeType === "video/mp4") {
      return buf.subarray(4, 8).toString("ascii") === "ftyp";
    }
    if (mimeType === "video/webm") {
      return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
    }
    if (mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
      return buf[0] === 0x50 && buf[1] === 0x4b; // ZIP container
    }
    if (mimeType === "application/msword") {
      return buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0;
    }
    if (mimeType === "text/plain") {
      return !buf.subarray(0, bytesRead).includes(0);
    }
    return false;
  } catch {
    return false;
  }
}

export function createRateLimiter({
  windowMs = 60_000,
  max = 120,
  message = "Too many requests",
}: RateLimiterOptions = {}) {
  const buckets = new Map<string, RateLimitBucket>();

  return (req: Request, _res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const now = Date.now();
    const entry = buckets.get(ip);

    if (!entry || now > entry.resetAt) {
      buckets.set(ip, { count: 1, resetAt: now + windowMs });
      return next();
    }

    entry.count += 1;
    if (entry.count > max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      return next(new RateLimitError(message, retryAfterSeconds));
    }
    return next();
  };
}

export function authenticateOptional(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): void {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : null;
  if (token) {
    try {
      req.user = verifyAccessToken(token);
    } catch {
      req.user = null;
    }
  }
  next();
}

export function requireAuth(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): void {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : null;
  if (!token) {
    return next(new AuthError("Authentication required"));
  }
  try {
    req.user = verifyAccessToken(token);
    return next();
  } catch {
    return next(new AuthError("Invalid or expired access token"));
  }
}

export function requireRoles(...allowedRoles: string[]) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new AuthError("Authentication required"));
    }
    const isSuperAdmin =
      req.user.role === "Super Administrator" && allowedRoles.includes("Administrator");
    if (!allowedRoles.includes(req.user.role) && !isSuperAdmin) {
      return next(
        new ForbiddenError(`Forbidden: requires role ${allowedRoles.join(" or ")}`)
      );
    }
    return next();
  };
}

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function toBase32(buffer: Buffer): string {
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

function fromBase32(str: string): Buffer {
  const cleaned = String(str || "")
    .toUpperCase()
    .replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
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

export function generateTotpSecret(): string {
  return toBase32(crypto.randomBytes(20));
}

export function generateTotpToken(secret: string, stepOffset = 0): string {
  const key = fromBase32(secret);
  const counter = Math.floor(Date.now() / 30_000) + stepOffset;
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac("sha1", key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, "0");
}

export function verifyTotpCode(secret: string, code: string): boolean {
  const clean = String(code || "").trim();
  if (!/^\d{6}$/.test(clean) || !secret) return false;
  for (const offset of [-1, 0, 1]) {
    const expected = generateTotpToken(secret, offset);
    if (crypto.timingSafeEqual(Buffer.from(clean), Buffer.from(expected))) {
      return true;
    }
  }
  return false;
}

export function computeSha256(data: crypto.BinaryLike): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}
