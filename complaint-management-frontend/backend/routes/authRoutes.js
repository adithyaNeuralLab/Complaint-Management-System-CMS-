const express = require("express");
const { AuditLog, User } = require("../models");
const { requireDatabase } = require("../config/db");
const {
  hashPassword,
  verifyPassword,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  createRateLimiter,
  authenticateOptional,
  requireAuth,
} = require("../utils/security");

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
    const { email, password } = req.body;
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
      action: "USER_LOGIN",
      targetType: "User",
      targetId: String(user._id),
      details: `Signed in as ${user.role}`,
      ip: req.ip || "",
    });

    res.json({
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
    res.status(500).json({ message: "Login failed", error: err.message });
  }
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
