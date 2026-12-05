const crypto = require("crypto");
const express = require("express");
const { AuditLog, User } = require("../models");
const { requireDatabase, getSystemConfig } = require("../config/db");
const {
  hashPassword,
  verifyPassword,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  createRateLimiter,
  authenticateOptional,
  requireAuth,
  generateTotpSecret,
  verifyTotpCode,
} = require("../utils/security");

function recordUserSession(user, req) {
  const ua = String(req.headers["user-agent"] || "Unknown Client").slice(0, 140);
  const ip = req.ip || "127.0.0.1";
  const isNewDevice = !(user.activeSessions || []).some((s) => s.userAgent === ua);
  const suspicious = Boolean(isNewDevice && (user.failedLoginAttempts || 0) >= 2);
  const sessionId = `SES-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const now = new Date().toISOString();
  const deviceLabel = /mobile|android|iphone/i.test(ua)
    ? "Mobile Device"
    : /edg/i.test(ua)
      ? "Microsoft Edge"
      : /chrome/i.test(ua)
        ? "Google Chrome"
        : /firefox/i.test(ua)
          ? "Mozilla Firefox"
          : "Desktop Client";

  user.activeSessions = [
    ...(user.activeSessions || []).slice(-5),
    { sessionId, device: deviceLabel, ip, userAgent: ua, loginAt: now, lastActiveAt: now, suspicious },
  ];
  return { sessionId, suspicious };
}

function serializeUserSummary(user) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    department: user.department,
    campusId: user.campusId || "MAIN-BLR",
    studentOrStaffId: user.studentOrStaffId,
    phone: user.phone,
    whatsapp: user.whatsapp,
    twoFactorEnabled: Boolean(user.twoFactorEnabled),
    ssoProvider: user.ssoProvider || "local",
  };
}

const router = express.Router();

const authRateLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 25,
  message: "Too many login attempts. Please wait a minute and try again.",
});

router.get("/demo-accounts", requireDatabase, async (_req, res) => {
  const users = await User.find(
    {
      email: {
        $in: [
          "student@campus.edu",
          "faculty@campus.edu",
          "coord@campus.edu",
          "hod@campus.edu",
          "admin@campus.edu",
        ],
      },
    },
    { name: 1, email: 1, role: 1, department: 1, studentOrStaffId: 1 }
  ).lean();
  res.json(users);
});

router.post("/register", authRateLimiter, requireDatabase, async (req, res) => {
  try {
    const { name, email, password, role, department, studentOrStaffId, phone, whatsapp } =
      req.body;

    if (!name || !email || !password) {
      return res
        .status(400)
        .json({ message: "Name, email, and password are required" });
    }
    if (String(password).length < 6) {
      return res
        .status(400)
        .json({ message: "Password must be at least 6 characters" });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ message: "Please provide a valid email address" });
    }
    const existing = await User.findOne({ email: normalizedEmail }).lean();
    if (existing) {
      return res.status(409).json({ message: "An account with this email already exists" });
    }

    const safeRole = ["Student", "Faculty"].includes(role) ? role : "Student";
    const user = await User.create({
      name: String(name).trim(),
      email: normalizedEmail,
      passwordHash: hashPassword(password),
      role: safeRole,
      department: department || "General",
      studentOrStaffId: studentOrStaffId || "",
      phone: phone || "",
      whatsapp: whatsapp || phone || "",
    });

    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    user.refreshTokens.push(refreshToken);
    await user.save();

    await AuditLog.create({
      actorId: String(user._id),
      actorEmail: user.email,
      actorRole: user.role,
      action: "USER_REGISTERED",
      targetType: "User",
      targetId: String(user._id),
      details: `Registered ${user.role} account`,
      ip: req.ip || "",
    });

    res.status(201).json({
      accessToken,
      refreshToken,
      user: {
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department,
        studentOrStaffId: user.studentOrStaffId,
        phone: user.phone,
        whatsapp: user.whatsapp,
      },
    });
  } catch (err) {
    res.status(500).json({ message: "Registration failed", error: err.message });
  }
});

router.post("/login", authRateLimiter, requireDatabase, async (req, res) => {
  try {
    const { email, password, otpCode } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required" });
    }

    const user = await User.findOne({
      email: String(email).trim().toLowerCase(),
    });
    if (!user) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    if (user.lockUntil && user.lockUntil.getTime() > Date.now()) {
      const mins = Math.ceil((user.lockUntil.getTime() - Date.now()) / 60_000);
      return res.status(423).json({
        message: `Account temporarily locked due to failed attempts. Try again in ${mins} minute(s).`,
      });
    }

    const valid = verifyPassword(password, user.passwordHash);
    if (!valid) {
      user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
      if (user.failedLoginAttempts >= 5) {
        user.lockUntil = new Date(Date.now() + 15 * 60_000);
        await AuditLog.create({
          actorId: String(user._id),
          actorEmail: user.email,
          actorRole: user.role,
          action: "ACCOUNT_LOCKED",
          targetType: "User",
          targetId: String(user._id),
          details: "Locked for 15 minutes after 5 failed login attempts.",
          ip: req.ip || "",
        });
      }
      await user.save();
      return res.status(401).json({ message: "Invalid email or password" });
    }

    if (user.twoFactorEnabled) {
      const code = String(otpCode || "").trim();
      if (!code) {
        return res.status(200).json({
          requires2fa: true,
          message: "2FA verification code required.",
        });
      }
      const backupIdx = (user.twoFactorBackupCodes || []).indexOf(code.toUpperCase());
      const totpOk = verifyTotpCode(user.twoFactorSecret, code);
      if (!totpOk && backupIdx === -1) {
        return res.status(401).json({ message: "Invalid 2FA authenticator or backup code" });
      }
      if (backupIdx !== -1) {
        user.twoFactorBackupCodes.splice(backupIdx, 1);
      }
    }

    const sessionMeta = recordUserSession(user, req);
    user.failedLoginAttempts = 0;
    user.lockUntil = null;
    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    user.refreshTokens = [...(user.refreshTokens || []).slice(-4), refreshToken];
    await user.save();

    await AuditLog.create({
      actorId: String(user._id),
      actorEmail: user.email,
      actorRole: user.role,
      action: sessionMeta.suspicious ? "SUSPICIOUS_LOGIN_DETECTED" : "USER_LOGIN",
      targetType: "User",
      targetId: String(user._id),
      details: `Signed in as ${user.role} (Session ${sessionMeta.sessionId})`,
      ip: req.ip || "",
    });

    res.json({
      accessToken,
      refreshToken,
      sessionId: sessionMeta.sessionId,
      suspiciousLoginAlert: sessionMeta.suspicious,
      user: serializeUserSummary(user),
    });
  } catch (err) {
    res.status(500).json({ message: "Login failed", error: err.message });
  }
});

router.post("/sso", authRateLimiter, requireDatabase, async (req, res) => {
  try {
    const { provider, email, name } = req.body || {};
    if (!["google", "microsoft"].includes(provider)) {
      return res.status(400).json({ message: "Unsupported SSO provider (use google or microsoft)" });
    }
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ message: "Valid institutional email is required for SSO" });
    }

    const cfg = await getSystemConfig().catch(() => null);
    const allowedDomain = String(cfg?.ssoSettings?.allowedDomain || "campus.edu").toLowerCase();
    if (!cleanEmail.endsWith(`@${allowedDomain}`) && !cleanEmail.endsWith(".edu")) {
      return res.status(403).json({
        message: `Institutional SSO requires a verified @${allowedDomain} or .edu domain email.`,
      });
    }

    let user = await User.findOne({ email: cleanEmail });
    if (!user) {
      user = await User.create({
        name: String(name || cleanEmail.split("@")[0]).trim(),
        email: cleanEmail,
        passwordHash: hashPassword(crypto.randomBytes(24).toString("hex")),
        role: "Student",
        department: "Computer Science",
        ssoProvider: provider,
      });
    }

    const sessionMeta = recordUserSession(user, req);
    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    user.ssoProvider = provider;
    user.refreshTokens = [...(user.refreshTokens || []).slice(-4), refreshToken];
    await user.save();

    await AuditLog.create({
      actorId: String(user._id),
      actorEmail: user.email,
      actorRole: user.role,
      action: "SSO_LOGIN",
      targetType: "User",
      targetId: String(user._id),
      details: `Authenticated via ${provider.toUpperCase()} SSO (${sessionMeta.sessionId})`,
      ip: req.ip || "",
    });

    res.json({
      accessToken,
      refreshToken,
      sessionId: sessionMeta.sessionId,
      user: serializeUserSummary(user),
    });
  } catch (err) {
    res.status(500).json({ message: "SSO login failed", error: err.message });
  }
});

router.post("/2fa/setup", requireAuth, requireDatabase, async (req, res) => {
  const user = await User.findById(req.user.sub);
  if (!user) return res.status(404).json({ message: "User not found" });

  const secret = generateTotpSecret();
  const backupCodes = Array.from({ length: 4 }, () =>
    crypto.randomBytes(4).toString("hex").toUpperCase()
  );
  user.twoFactorSecret = secret;
  user.twoFactorBackupCodes = backupCodes;
  await user.save();

  const otpauthUrl = `otpauth://totp/CampusCMS:${encodeURIComponent(user.email)}?secret=${secret}&issuer=CampusCMS`;
  res.json({ secret, otpauthUrl, backupCodes });
});

router.post("/2fa/verify", requireAuth, requireDatabase, async (req, res) => {
  const { code } = req.body || {};
  const user = await User.findById(req.user.sub);
  if (!user || !user.twoFactorSecret) {
    return res.status(400).json({ message: "Run 2FA setup first" });
  }
  if (!verifyTotpCode(user.twoFactorSecret, code)) {
    return res.status(400).json({ message: "Invalid 6-digit 2FA verification code" });
  }
  user.twoFactorEnabled = true;
  await user.save();

  await AuditLog.create({
    actorId: String(user._id),
    actorEmail: user.email,
    actorRole: user.role,
    action: "2FA_ENABLED",
    targetType: "User",
    targetId: String(user._id),
    details: "Enabled TOTP two-factor authentication",
    ip: req.ip || "",
  });

  res.json({ twoFactorEnabled: true, user: serializeUserSummary(user) });
});

router.post("/2fa/disable", requireAuth, requireDatabase, async (req, res) => {
  const user = await User.findById(req.user.sub);
  if (!user) return res.status(404).json({ message: "User not found" });
  user.twoFactorEnabled = false;
  user.twoFactorSecret = "";
  user.twoFactorBackupCodes = [];
  await user.save();
  res.json({ twoFactorEnabled: false, user: serializeUserSummary(user) });
});

router.get("/sessions", requireAuth, requireDatabase, async (req, res) => {
  const user = await User.findById(req.user.sub, { activeSessions: 1 }).lean();
  if (!user) return res.status(404).json({ message: "User not found" });
  res.json(user.activeSessions || []);
});

router.delete("/sessions/:sessionId", requireAuth, requireDatabase, async (req, res) => {
  const user = await User.findByIdAndUpdate(
    req.user.sub,
    { $pull: { activeSessions: { sessionId: req.params.sessionId } } },
    { returnDocument: "after", projection: { activeSessions: 1 } }
  );
  if (!user) return res.status(404).json({ message: "User not found" });
  res.json(user.activeSessions || []);
});

router.post("/refresh", authRateLimiter, requireDatabase, async (req, res) => {
  try {
    const { refreshToken } = req.body || {};
    if (!refreshToken) {
      return res.status(400).json({ message: "Refresh token required" });
    }
    const decoded = verifyRefreshToken(refreshToken);
    const user = await User.findById(decoded.sub);
    if (!user || !(user.refreshTokens || []).includes(refreshToken)) {
      return res.status(401).json({ message: "Invalid refresh token" });
    }
    const newAccessToken = signAccessToken(user);
    const newRefreshToken = signRefreshToken(user);
    user.refreshTokens = [
      ...(user.refreshTokens || []).filter((t) => t !== refreshToken).slice(-4),
      newRefreshToken,
    ];
    await user.save();
    res.json({ accessToken: newAccessToken, refreshToken: newRefreshToken });
  } catch {
    res.status(401).json({ message: "Expired or invalid refresh token" });
  }
});

router.post("/logout", requireDatabase, authenticateOptional, async (req, res) => {
  try {
    const { refreshToken } = req.body || {};
    if (req.user?.sub && refreshToken) {
      await User.findByIdAndUpdate(req.user.sub, {
        $pull: { refreshTokens: refreshToken },
      });
    }
    res.json({ message: "Logged out" });
  } catch {
    res.json({ message: "Logged out" });
  }
});

router.get("/me", requireAuth, requireDatabase, async (req, res) => {
  const user = await User.findById(req.user.sub, { passwordHash: 0, refreshTokens: 0 }).lean();
  if (!user) return res.status(404).json({ message: "User not found" });
  res.json({ ...user, id: String(user._id) });
});

module.exports = router;
