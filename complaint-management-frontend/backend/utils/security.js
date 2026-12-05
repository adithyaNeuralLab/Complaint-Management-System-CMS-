const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const jwt = require("jsonwebtoken");

const SECRETS_FILE = path.join(__dirname, "..", ".jwt-secrets.json");

function loadOrCreateSecrets() {
  if (process.env.JWT_SECRET && process.env.JWT_REFRESH_SECRET) {
    return {
      accessSecret: process.env.JWT_SECRET,
      refreshSecret: process.env.JWT_REFRESH_SECRET,
    };
  }
  try {
    if (fs.existsSync(SECRETS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SECRETS_FILE, "utf8"));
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

  const generated = {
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

const ACCESS_EXPIRY = process.env.JWT_ACCESS_EXPIRY || "4h";
const REFRESH_EXPIRY = process.env.JWT_REFRESH_EXPIRY || "7d";

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(":")) return false;
  const [salt, key] = storedHash.split(":");
  const keyBuf = Buffer.from(key, "hex");
  const derivedBuf = crypto.scryptSync(String(password), salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function signAccessToken(user) {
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

function signRefreshToken(user) {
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

function verifyAccessToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

function verifyRefreshToken(token) {
  return jwt.verify(token, JWT_REFRESH_SECRET);
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function sanitizeValue(value) {
  if (typeof value === "string") {
    return value
      .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, "")
      .replace(/\0/g, "");
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeValue);
  }
  if (value && typeof value === "object") {
    const clean = {};
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(k) || k.startsWith("$") || k.includes(".")) continue;
      clean[k] = sanitizeValue(v);
    }
    return clean;
  }
  return value;
}

function sanitizeMiddleware(req, _res, next) {
  if (req.body && typeof req.body === "object") {
    req.body = sanitizeValue(req.body);
  }
  if (req.query && typeof req.query === "object") {
    for (const [k, v] of Object.entries(req.query)) {
      if (typeof v === "string") {
        req.query[k] = sanitizeValue(v);
      }
    }
  }
  next();
}

function isPrivateOrLocalHost(hostname) {
  const h = String(hostname || "").toLowerCase();
  if (!h) return true;
  if (h === "localhost" || h === "::1" || h.endsWith(".local") || h.endsWith(".internal")) {
    return true;
  }
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h) || h === "0.0.0.0") {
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

function isSafeExternalUrl(rawUrl) {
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

function validateUploadMagicBytes(filePath, mimeType) {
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
      return buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP";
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

function createRateLimiter({ windowMs = 60_000, max = 120, message = "Too many requests" } = {}) {
  const buckets = new Map();

  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const now = Date.now();
    const entry = buckets.get(ip);

    if (!entry || now > entry.resetAt) {
      buckets.set(ip, { count: 1, resetAt: now + windowMs });
      return next();
    }

    entry.count += 1;
    if (entry.count > max) {
      return res.status(429).json({
        message,
        retryAfterSeconds: Math.ceil((entry.resetAt - now) / 1000),
      });
    }
    return next();
  };
}

function authenticateOptional(req, _res, next) {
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

function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : null;
  if (!token) {
    return res.status(401).json({ message: "Authentication required" });
  }
  try {
    req.user = verifyAccessToken(token);
    return next();
  } catch {
    return res.status(401).json({ message: "Invalid or expired access token" });
  }
}

function requireRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: "Authentication required" });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        message: `Forbidden: requires role ${allowedRoles.join(" or ")}`,
      });
    }
    return next();
  };
}

module.exports = {
  hashPassword,
  verifyPassword,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  sanitizeValue,
  sanitizeMiddleware,
  isSafeExternalUrl,
  validateUploadMagicBytes,
  createRateLimiter,
  authenticateOptional,
  requireAuth,
  requireRoles,
};
